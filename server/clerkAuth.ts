import { Request } from 'express';
import { clerkClient, getAuth, verifyToken } from '@clerk/express';
import { supabaseAdmin, isSupabaseConfigured } from './supabaseClient.js';

export function isClerkBackendEnabled(): boolean {
  const pubKey = process.env.CLERK_PUBLISHABLE_KEY || process.env.VITE_CLERK_PUBLISHABLE_KEY;
  return Boolean(pubKey && process.env.CLERK_SECRET_KEY);
}

export async function resolveVerifiedClerkEmail(clerkUserId: string): Promise<string | null> {
  if (!isClerkBackendEnabled() || !clerkUserId) return null;
  try {
    const user = await clerkClient.users.getUser(clerkUserId);
    const primary = user.emailAddresses.find((e) => e.id === user.primaryEmailAddressId);
    if (primary?.verification?.status === 'verified' && primary.emailAddress) {
      return primary.emailAddress.trim().toLowerCase();
    }
    const anyVerified = user.emailAddresses.find(
      (e) => e.verification?.status === 'verified' && Boolean(e.emailAddress)
    );
    return anyVerified?.emailAddress ? anyVerified.emailAddress.trim().toLowerCase() : null;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn('[Clerk] Unable to fetch verified user email:', msg);
    return null;
  }
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || typeof authHeader !== 'string') return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || null;
}

export async function resolveVerifiedClerkUserId(req: Request): Promise<string | null> {
  if (!isClerkBackendEnabled()) return null;

  try {
    const auth = getAuth(req);
    if (auth?.userId) return auth.userId;
  } catch {
    // Fall through to direct JWT verification
  }

  const bearerToken = extractBearerToken(req);
  const secretKey = process.env.CLERK_SECRET_KEY;
  if (bearerToken && secretKey) {
    try {
      const verified = await verifyToken(bearerToken, { secretKey, clockSkewInMs: 15_000 });
      if (verified?.sub) {
        return verified.sub;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.toLowerCase().includes('jwt is expired')) {
        console.warn('[Clerk] Bearer token verification failed:', msg);
      }
    }
  }

  return null;
}

export function isMissingTableError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const msg = (error.message || '').toLowerCase();
  return (
    error.code === 'PGRST205' ||
    error.code === '42P01' ||
    msg.includes('could not find the table') ||
    msg.includes('schema cache') ||
    msg.includes('does not exist')
  );
}

export async function lookupSupabaseProfileId(clerkUserId: string): Promise<{
  profileId: string | null;
  schemaMissing: boolean;
}> {
  if (!isSupabaseConfigured()) {
    return { profileId: null, schemaMissing: false };
  }

  const { data, error } = await supabaseAdmin
    .from('user_profiles')
    .select('id')
    .eq('clerk_user_id', clerkUserId)
    .maybeSingle();

  if (error) {
    if (isMissingTableError(error)) {
      return { profileId: null, schemaMissing: true };
    }
    throw new Error(error.message);
  }

  return { profileId: data?.id || null, schemaMissing: false };
}

const DEFAULT_FOUNDER_EMAILS = ['mularn622@gmail.com'];

export function getFounderAdminEmails(): string[] {
  const configured = (process.env.FOUNDER_ADMIN_EMAILS || '')
    .split(/[\s,;]+/)
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return Array.from(new Set([...DEFAULT_FOUNDER_EMAILS, ...configured]));
}

export function isFounderEmail(email?: string | null): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  return getFounderAdminEmails().includes(normalized);
}

export async function verifyFounderRequest(
  req: Request
): Promise<
  | { ok: true; email: string; clerkUserId: string }
  | { ok: false; status: 401 | 403; error: string }
> {
  if (!isClerkBackendEnabled()) {
    return {
      ok: false,
      status: 403,
      error: 'Founder analytics requires Clerk authentication to be configured on the server.',
    };
  }

  const clerkUserId = await resolveVerifiedClerkUserId(req);
  if (!clerkUserId) {
    return {
      ok: false,
      status: 401,
      error: 'Authentication required.',
    };
  }

  const verifiedEmail = await resolveVerifiedClerkEmail(clerkUserId);
  if (!verifiedEmail || !isFounderEmail(verifiedEmail)) {
    return {
      ok: false,
      status: 403,
      error: 'Forbidden: founder access required.',
    };
  }

  return {
    ok: true,
    email: verifiedEmail,
    clerkUserId,
  };
}
