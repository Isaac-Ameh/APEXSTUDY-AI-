import { Request, Response } from 'express';
import { supabaseAdmin, isSupabaseConfigured } from './supabaseClient';
import {
  isClerkBackendEnabled,
  isMissingTableError,
  lookupSupabaseProfileId,
  resolveVerifiedClerkUserId,
} from './clerkAuth';
import { checkQuotaAllowance } from './usageLedger';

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
} | {
  ok: false;
  status: number;
  error: string;
}> {
  const verifiedClerkUserId = await resolveVerifiedClerkUserId(req);
  if (isClerkBackendEnabled() && !verifiedClerkUserId) {
    return { ok: false, status: 401, error: 'Authentication required for workspace access.' };
  }

  const clerkUserId =
    verifiedClerkUserId ||
    (typeof req.headers['x-clerk-user-id'] === 'string' ? req.headers['x-clerk-user-id'] : '');

  if (!clerkUserId) {
    return { ok: false, status: 401, error: 'Authenticated user identity required.' };
  }

  if (!isSupabaseConfigured()) {
    return { ok: true, clerkUserId, profileId: null };
  }

  const { profileId, schemaMissing } = await lookupSupabaseProfileId(clerkUserId);
  if (schemaMissing) {
    return { ok: true, clerkUserId, profileId: null };
  }

  return { ok: true, clerkUserId, profileId };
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

    const { clerkUserId, profileId } = ctx;

    if (!isSupabaseConfigured() || !profileId) {
      const localList = fallbackWorkspacesByUser.get(profileId || clerkUserId) || [];
      return res.json({
        ok: true,
        storage: 'memory',
        workspaces: localList,
      });
    }

    const { data, error } = await supabaseAdmin
      .from('user_workspaces')
      .select('id, data, updated_at')
      .eq('user_id', profileId)
      .order('updated_at', { ascending: false });

    if (error) {
      if (isMissingTableError(error)) {
        const snapshotWorkspaces = await readSnapshotFallback(profileId);
        return res.json({
          ok: true,
          storage: 'supabase_snapshot',
          workspaces: snapshotWorkspaces,
        });
      }
      throw new Error(error.message);
    }

    const tableWorkspaces = (data || [])
      .map((row) => row.data as StoredWorkspaceRecord)
      .filter((ws) => ws && typeof ws.id === 'string')
      .map((ws) => normalizeWorkspace(ws, profileId));

    // If user_workspaces table was newly added after snapshot usage, smoothly merge & migrate snapshot rows
    const snapshotWorkspaces = await readSnapshotFallback(profileId);
    if (snapshotWorkspaces.length > 0 && tableWorkspaces.length === 0) {
      const merged = mergeWorkspaceLists(tableWorkspaces, snapshotWorkspaces, profileId);
      const rowsToUpsert = merged.map((ws) => ({
        id: ws.id,
        user_id: profileId,
        clerk_user_id: clerkUserId,
        title: String(ws.title || 'Course Workspace'),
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

    const { clerkUserId, profileId } = ctx;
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

    const { data: existingRows, error: selectErr } = await supabaseAdmin
      .from('user_workspaces')
      .select('id, data')
      .eq('user_id', profileId);

    if (selectErr) {
      if (isMissingTableError(selectErr)) {
        const snapshotExisting = await readSnapshotFallback(profileId);
        const merged = mergeWorkspaceLists(incoming, snapshotExisting, profileId);
        await writeSnapshotFallback(profileId, merged);
        return res.json({ ok: true, storage: 'supabase_snapshot', workspaces: merged });
      }
      throw new Error(selectErr.message);
    }

    const existingList = (existingRows || [])
      .map((r) => r.data as StoredWorkspaceRecord)
      .filter((ws) => ws && typeof ws.id === 'string');

    const snapshotExisting = await readSnapshotFallback(profileId);
    const merged = mergeWorkspaceLists(incoming, [...existingList, ...snapshotExisting], profileId);

    if (merged.length > 0) {
      const rows = merged.map((ws) => ({
        id: ws.id,
        user_id: profileId,
        clerk_user_id: clerkUserId,
        title: String(ws.title || 'Course Workspace'),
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

    const { clerkUserId, profileId } = ctx;
    const workspaceId = req.params.id;
    if (!workspaceId) {
      return res.status(400).json({ error: 'Workspace id is required.' });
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

    const { error } = await supabaseAdmin
      .from('user_workspaces')
      .delete()
      .eq('id', workspaceId)
      .eq('user_id', profileId);

    if (error) {
      if (isMissingTableError(error)) {
        const snapshotExisting = await readSnapshotFallback(profileId);
        const filtered = snapshotExisting.filter((w) => w.id !== workspaceId);
        await writeSnapshotFallback(profileId, filtered);
        return res.json({ ok: true, storage: 'supabase_snapshot' });
      }
      throw new Error(error.message);
    }

    // Also remove from snapshot if an earlier fallback existed so deleted items don't resurrect
    const snapshotExisting = await readSnapshotFallback(profileId);
    if (snapshotExisting.some((w) => w.id === workspaceId)) {
      await writeSnapshotFallback(
        profileId,
        snapshotExisting.filter((w) => w.id !== workspaceId)
      );
    }

    return res.json({ ok: true, storage: 'supabase_table' });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ error: msg });
  }
}
