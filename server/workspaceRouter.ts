import { Request, Response } from 'express';
import { supabaseAdmin, isSupabaseConfigured } from './supabaseClient.js';
import {
  isClerkBackendEnabled,
  isMissingTableError,
  lookupSupabaseProfileId,
  resolveVerifiedClerkEmail,
  resolveVerifiedClerkUserId,
} from './clerkAuth.js';
import { checkQuotaAllowance } from './usageLedger.js';

interface StoredWorkspaceRecord {
  id: string;
  ownerId: string;
  title: string;
  courseCode?: string;
  updatedAt?: string;
  [key: string]: unknown;
}

const SNAPSHOT_EVENT_TYPE = 'WORKSPACES_SNAPSHOT';

// In-memory fallback only when Supabase itself is not configured
const fallbackWorkspacesByUser = new Map<string, StoredWorkspaceRecord[]>();

function normalizeWorkspace(ws: StoredWorkspaceRecord, canonicalOwnerId: string): StoredWorkspaceRecord {
  return {
    ...ws,
    ownerId: canonicalOwnerId,
    updatedAt: ws.updatedAt || new Date().toISOString(),
  };
}

function mergeWorkspaceLists(
  primary: StoredWorkspaceRecord[],
  secondary: StoredWorkspaceRecord[],
  canonicalOwnerId: string
): StoredWorkspaceRecord[] {
  const byId = new Map<string, StoredWorkspaceRecord>();

  for (const item of [...secondary, ...primary]) {
    if (!item || typeof item.id !== 'string' || !item.id.trim()) continue;
    const normalized = normalizeWorkspace(item, canonicalOwnerId);
    const existing = byId.get(normalized.id);
    if (!existing) {
      byId.set(normalized.id, normalized);
      continue;
    }
    const existingTime = Date.parse(existing.updatedAt || '') || 0;
    const nextTime = Date.parse(normalized.updatedAt || '') || 0;
    if (nextTime >= existingTime) {
      byId.set(normalized.id, normalized);
    }
  }

  return Array.from(byId.values()).sort((a, b) => {
    const tA = Date.parse(a.updatedAt || '') || 0;
    const tB = Date.parse(b.updatedAt || '') || 0;
    return tB - tA;
  });
}

async function resolveWorkspaceContext(req: Request): Promise<{
  ok: true;
  clerkUserId: string;
  profileId: string | null;
  siblingProfileIds: string[];
} | {
  ok: false;
  status: number;
  error: string;
}> {
  const verifiedClerkUserId = await resolveVerifiedClerkUserId(req);
  if (isClerkBackendEnabled() && !verifiedClerkUserId) {
    return { ok: false, status: 401, error: 'Authentication required for study space access.' };
  }

  const clerkUserId =
    verifiedClerkUserId ||
    (typeof req.headers['x-clerk-user-id'] === 'string' ? req.headers['x-clerk-user-id'] : '');

  if (!clerkUserId) {
    return { ok: false, status: 401, error: 'Authenticated user identity required.' };
  }

  if (!isSupabaseConfigured()) {
    return { ok: true, clerkUserId, profileId: null, siblingProfileIds: [] };
  }

  const { profileId, schemaMissing } = await lookupSupabaseProfileId(clerkUserId);
  if (schemaMissing) {
    return { ok: true, clerkUserId, profileId: null, siblingProfileIds: [] };
  }

  // Also check if this Clerk-verified email has any older sibling profile rows (e.g. from pre-dedup accounts)
  let siblingProfileIds: string[] = [];
  if (verifiedClerkUserId) {
    const verifiedEmail = await resolveVerifiedClerkEmail(verifiedClerkUserId);
    if (verifiedEmail) {
      const { data: emailRows } = await supabaseAdmin
        .from('user_profiles')
        .select('id')
        .ilike('email', verifiedEmail);
      if (Array.isArray(emailRows)) {
        siblingProfileIds = emailRows
          .map((r) => r.id as string)
          .filter((id) => Boolean(id) && id !== profileId);
      }
    }
  }

  return { ok: true, clerkUserId, profileId, siblingProfileIds };
}

async function readSnapshotFallback(profileId: string): Promise<StoredWorkspaceRecord[]> {
  const { data, error } = await supabaseAdmin
    .from('subscription_history')
    .select('id, details, created_at')
    .eq('user_id', profileId)
    .eq('event_type', SNAPSHOT_EVENT_TYPE)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    if (isMissingTableError(error)) return [];
    throw new Error(error.message);
  }

  const details = data?.details as { workspaces?: StoredWorkspaceRecord[] } | null | undefined;
  const list = Array.isArray(details?.workspaces) ? details.workspaces : [];
  return list.map((ws) => normalizeWorkspace(ws, profileId));
}

async function writeSnapshotFallback(profileId: string, workspaces: StoredWorkspaceRecord[]): Promise<void> {
  const normalized = workspaces.map((ws) => normalizeWorkspace(ws, profileId));
  const { data: existingRows, error: selectErr } = await supabaseAdmin
    .from('subscription_history')
    .select('id')
    .eq('user_id', profileId)
    .eq('event_type', SNAPSHOT_EVENT_TYPE)
    .order('created_at', { ascending: false });

  if (selectErr) {
    if (isMissingTableError(selectErr)) return;
    throw new Error(selectErr.message);
  }

  if (existingRows && existingRows.length > 0) {
    const primaryId = existingRows[0].id;
    const { error: updateErr } = await supabaseAdmin
      .from('subscription_history')
      .update({
        details: { workspaces: normalized, updatedAt: new Date().toISOString() },
      })
      .eq('id', primaryId);

    if (updateErr) throw new Error(updateErr.message);

    if (existingRows.length > 1) {
      const staleIds = existingRows.slice(1).map((r) => r.id);
      await supabaseAdmin.from('subscription_history').delete().in('id', staleIds);
    }
  } else {
    const { error: insertErr } = await supabaseAdmin.from('subscription_history').insert({
      user_id: profileId,
      event_type: SNAPSHOT_EVENT_TYPE,
      details: { workspaces: normalized, updatedAt: new Date().toISOString() },
    });
    if (insertErr) throw new Error(insertErr.message);
  }
}

export async function handleListWorkspaces(req: Request, res: Response) {
  try {
    const ctx = await resolveWorkspaceContext(req);
    if (!ctx.ok) {
      return res.status(ctx.status).json({ error: ctx.error });
    }

    const { clerkUserId, profileId, siblingProfileIds } = ctx;

    if (!isSupabaseConfigured() || !profileId) {
      const localList = fallbackWorkspacesByUser.get(profileId || clerkUserId) || [];
      return res.json({
        ok: true,
        storage: 'memory',
        workspaces: localList,
      });
    }

    const allProfileIds = [profileId, ...siblingProfileIds];
    const readAllSnapshots = async (): Promise<StoredWorkspaceRecord[]> => {
      const lists = await Promise.all(allProfileIds.map((pid) => readSnapshotFallback(pid)));
      return lists.flat();
    };

    const { data, error } = await supabaseAdmin
      .from('user_workspaces')
      .select('id, data, updated_at')
      .in('user_id', allProfileIds)
      .order('updated_at', { ascending: false });

    if (error) {
      if (isMissingTableError(error)) {
        const snapshotWorkspaces = mergeWorkspaceLists(await readAllSnapshots(), [], profileId);
        return res.json({
          ok: true,
          storage: 'supabase_snapshot',
          workspaces: snapshotWorkspaces,
        });
      }
      throw new Error(error.message);
    }

    const tableWorkspaces = mergeWorkspaceLists(
      (data || [])
        .map((row) => row.data as StoredWorkspaceRecord)
        .filter((ws) => ws && typeof ws.id === 'string'),
      [],
      profileId
    );

    // If user_workspaces table was newly added after snapshot usage, smoothly merge & migrate snapshot rows
    const snapshotWorkspaces = await readAllSnapshots();
    if (snapshotWorkspaces.length > 0 && tableWorkspaces.length === 0) {
      const merged = mergeWorkspaceLists(tableWorkspaces, snapshotWorkspaces, profileId);
      const rowsToUpsert = merged.map((ws) => ({
        id: ws.id,
        user_id: profileId,
        clerk_user_id: clerkUserId,
        title: String(ws.title || 'Course Study Space'),
        course_code: ws.courseCode ? String(ws.courseCode) : null,
        data: ws,
        updated_at: ws.updatedAt || new Date().toISOString(),
      }));
      if (rowsToUpsert.length > 0) {
        await supabaseAdmin.from('user_workspaces').upsert(rowsToUpsert, { onConflict: 'id' });
      }
      return res.json({ ok: true, storage: 'supabase_table', workspaces: merged });
    }

    return res.json({
      ok: true,
      storage: 'supabase_table',
      workspaces: tableWorkspaces,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ error: msg });
  }
}

export async function handleSyncAllWorkspaces(req: Request, res: Response) {
  try {
    const ctx = await resolveWorkspaceContext(req);
    if (!ctx.ok) {
      return res.status(ctx.status).json({ error: ctx.error });
    }

    const { clerkUserId, profileId, siblingProfileIds } = ctx;
    const incoming = Array.isArray(req.body?.workspaces)
      ? (req.body.workspaces as StoredWorkspaceRecord[])
      : [];

    const canonicalOwnerId = profileId || clerkUserId;

    if (!isSupabaseConfigured() || !profileId) {
      const existing = fallbackWorkspacesByUser.get(canonicalOwnerId) || [];
      const merged = mergeWorkspaceLists(incoming, existing, canonicalOwnerId);
      fallbackWorkspacesByUser.set(canonicalOwnerId, merged);
      return res.json({ ok: true, storage: 'memory', workspaces: merged });
    }

    const allProfileIds = [profileId, ...siblingProfileIds];
    const readAllSnapshots = async (): Promise<StoredWorkspaceRecord[]> => {
      const lists = await Promise.all(allProfileIds.map((pid) => readSnapshotFallback(pid)));
      return lists.flat();
    };

    const { data: existingRows, error: selectErr } = await supabaseAdmin
      .from('user_workspaces')
      .select('id, data')
      .in('user_id', allProfileIds);

    if (selectErr) {
      if (isMissingTableError(selectErr)) {
        const snapshotExisting = await readAllSnapshots();
        const merged = mergeWorkspaceLists(incoming, snapshotExisting, profileId);
        await writeSnapshotFallback(profileId, merged);
        return res.json({ ok: true, storage: 'supabase_snapshot', workspaces: merged });
      }
      throw new Error(selectErr.message);
    }

    const existingList = (existingRows || [])
      .map((r) => r.data as StoredWorkspaceRecord)
      .filter((ws) => ws && typeof ws.id === 'string');

    const snapshotExisting = await readAllSnapshots();
    const merged = mergeWorkspaceLists(incoming, [...existingList, ...snapshotExisting], profileId);

    if (merged.length > 0) {
      const rows = merged.map((ws) => ({
        id: ws.id,
        user_id: profileId,
        clerk_user_id: clerkUserId,
        title: String(ws.title || 'Course Study Space'),
        course_code: ws.courseCode ? String(ws.courseCode) : null,
        data: ws,
        updated_at: ws.updatedAt || new Date().toISOString(),
      }));

      const { error: upsertErr } = await supabaseAdmin
        .from('user_workspaces')
        .upsert(rows, { onConflict: 'id' });

      if (upsertErr) throw new Error(upsertErr.message);
    }

    return res.json({ ok: true, storage: 'supabase_table', workspaces: merged });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ error: msg });
  }
}

export async function handleUpsertWorkspace(req: Request, res: Response) {
  try {
    const ctx = await resolveWorkspaceContext(req);
    if (!ctx.ok) {
      return res.status(ctx.status).json({ error: ctx.error });
    }

    const { clerkUserId, profileId } = ctx;
    const workspaceId = req.params.id;
    const bodyWorkspace = req.body?.workspace as StoredWorkspaceRecord | undefined;

    if (!workspaceId || !bodyWorkspace || bodyWorkspace.id !== workspaceId) {
      return res.status(400).json({ error: 'Valid workspace payload matching URL id is required.' });
    }

    const canonicalOwnerId = profileId || clerkUserId;
    const normalized = normalizeWorkspace(bodyWorkspace, canonicalOwnerId);

    if (!isSupabaseConfigured() || !profileId) {
      const current = fallbackWorkspacesByUser.get(canonicalOwnerId) || [];
      const isExisting = current.some((w) => w.id === workspaceId);
      if (!isExisting) {
        const quota = await checkQuotaAllowance(req, {
          kind: 'create_workspace',
          currentWorkspaceCount: current.length,
        });
        if (!quota.allowed) {
          return res.status(quota.status).json({
            error: quota.message,
            code: quota.code,
            limitType: quota.limitType,
            usage: quota.usage,
          });
        }
      }
      const next = mergeWorkspaceLists([normalized], current, canonicalOwnerId);
      fallbackWorkspacesByUser.set(canonicalOwnerId, next);
      return res.json({ ok: true, storage: 'memory', workspace: normalized });
    }

    // Ownership check if row already exists for another user
    const { data: existingOwner, error: checkErr } = await supabaseAdmin
      .from('user_workspaces')
      .select('user_id')
      .eq('id', workspaceId)
      .maybeSingle();

    if (checkErr) {
      if (isMissingTableError(checkErr)) {
        const snapshotExisting = await readSnapshotFallback(profileId);
        const isExisting = snapshotExisting.some((w) => w.id === workspaceId);
        if (!isExisting) {
          const quota = await checkQuotaAllowance(req, {
            kind: 'create_workspace',
            currentWorkspaceCount: snapshotExisting.length,
          });
          if (!quota.allowed) {
            return res.status(quota.status).json({
              error: quota.message,
              code: quota.code,
              limitType: quota.limitType,
              usage: quota.usage,
            });
          }
        }
        const next = mergeWorkspaceLists([normalized], snapshotExisting, profileId);
        await writeSnapshotFallback(profileId, next);
        return res.json({ ok: true, storage: 'supabase_snapshot', workspace: normalized });
      }
      throw new Error(checkErr.message);
    }

    if (existingOwner && existingOwner.user_id !== profileId) {
      return res.status(403).json({ error: 'Forbidden: workspace belongs to another account.' });
    }

    // Enforce Study Space limit ONLY when creating a brand-new workspace
    if (!existingOwner) {
      const { count } = await supabaseAdmin
        .from('user_workspaces')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', profileId);
      const quota = await checkQuotaAllowance(req, {
        kind: 'create_workspace',
        currentWorkspaceCount: count || 0,
      });
      if (!quota.allowed) {
        return res.status(quota.status).json({
          error: quota.message,
          code: quota.code,
          limitType: quota.limitType,
          usage: quota.usage,
        });
      }
    }

    const { error: upsertErr } = await supabaseAdmin.from('user_workspaces').upsert(
      {
        id: normalized.id,
        user_id: profileId,
        clerk_user_id: clerkUserId,
        title: String(normalized.title || 'Course Workspace'),
        course_code: normalized.courseCode ? String(normalized.courseCode) : null,
        data: normalized,
        updated_at: normalized.updatedAt || new Date().toISOString(),
      },
      { onConflict: 'id' }
    );

    if (upsertErr) throw new Error(upsertErr.message);

    return res.json({ ok: true, storage: 'supabase_table', workspace: normalized });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ error: msg });
  }
}

export async function handleDeleteWorkspace(req: Request, res: Response) {
  try {
    const ctx = await resolveWorkspaceContext(req);
    if (!ctx.ok) {
      return res.status(ctx.status).json({ error: ctx.error });
    }

    const { clerkUserId, profileId, siblingProfileIds } = ctx;
    const workspaceId = req.params.id;
    if (!workspaceId) {
      return res.status(400).json({ error: 'Study space id is required.' });
    }

    const canonicalOwnerId = profileId || clerkUserId;

    if (!isSupabaseConfigured() || !profileId) {
      const current = fallbackWorkspacesByUser.get(canonicalOwnerId) || [];
      fallbackWorkspacesByUser.set(
        canonicalOwnerId,
        current.filter((w) => w.id !== workspaceId)
      );
      return res.json({ ok: true, storage: 'memory' });
    }

    const allProfileIds = [profileId, ...siblingProfileIds];

    const { error } = await supabaseAdmin
      .from('user_workspaces')
      .delete()
      .eq('id', workspaceId)
      .in('user_id', allProfileIds);

    if (error) {
      if (isMissingTableError(error)) {
        for (const pid of allProfileIds) {
          const snapshotExisting = await readSnapshotFallback(pid);
          if (snapshotExisting.some((w) => w.id === workspaceId)) {
            await writeSnapshotFallback(
              pid,
              snapshotExisting.filter((w) => w.id !== workspaceId)
            );
          }
        }
        return res.json({ ok: true, storage: 'supabase_snapshot' });
      }
      throw new Error(error.message);
    }

    // Also remove from snapshots across primary & sibling profiles so deleted spaces don't resurrect
    for (const pid of allProfileIds) {
      const snapshotExisting = await readSnapshotFallback(pid);
      if (snapshotExisting.some((w) => w.id === workspaceId)) {
        await writeSnapshotFallback(
          pid,
          snapshotExisting.filter((w) => w.id !== workspaceId)
        );
      }
    }

    return res.json({ ok: true, storage: 'supabase_table' });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ error: msg });
  }
}
