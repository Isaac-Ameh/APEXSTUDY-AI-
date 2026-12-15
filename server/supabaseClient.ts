import { createClient, SupabaseClient } from '@supabase/supabase-js';

function sanitizeEnvValue(raw: string | undefined, expectedPrefix?: string): string {
  if (!raw) return '';
  let value = raw.trim().replace(/^["']+|["']+$/g, '').trim();
  const eqIndex = value.indexOf('=');
  if (eqIndex > 0) {
    const keyPart = value.slice(0, eqIndex).trim();
    if (/^(VITE_)?SUPABASE_[A-Z_]+$/.test(keyPart)) {
      value = value.slice(eqIndex + 1).trim().replace(/^["']+|["']+$/g, '').trim();
    }
  }
  if (!value || value.startsWith('MY_')) return '';
  if (expectedPrefix && !value.startsWith(expectedPrefix)) return '';
  return value;
}

const supabaseUrl = sanitizeEnvValue(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL, 'http');
const supabaseServiceRoleKey = sanitizeEnvValue(
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SERVICE_KEY ||
    process.env.SUPABASE_SECRET_KEY
);
const supabaseAnonKey = sanitizeEnvValue(
  process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY
);
const activeSupabaseKey = supabaseServiceRoleKey || supabaseAnonKey;

if (!supabaseUrl || !activeSupabaseKey) {
  console.warn(
    '[Supabase] Warning: SUPABASE_URL (or VITE_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY are not configured. User sync will run in temporary local memory until configured.'
  );
} else if (!supabaseServiceRoleKey) {
  console.warn(
    '[Supabase] Warning: SUPABASE_SERVICE_ROLE_KEY is missing (using anon key). Server-side inserts into RLS-protected tables may fail without the service role key.'
  );
}

export const supabaseAdmin: SupabaseClient = createClient(
  supabaseUrl || 'https://placeholder.supabase.co',
  activeSupabaseKey || 'placeholder-key',
  {
    auth: { persistSession: false, autoRefreshToken: false },
  }
);

export function hasSupabaseServiceRole(): boolean {
  return Boolean(supabaseUrl && supabaseServiceRoleKey);
}

export function getSupabaseKeyRole(): 'service_role' | 'secret' | 'anon' | 'publishable' | 'missing' | 'unknown' {
  if (!activeSupabaseKey) return 'missing';
  if (activeSupabaseKey.startsWith('sb_secret_')) return 'secret';
  if (activeSupabaseKey.startsWith('sb_publishable_')) return 'publishable';
  const parts = activeSupabaseKey.split('.');
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as { role?: string };
      if (payload.role === 'service_role') return 'service_role';
      if (payload.role === 'anon') return 'anon';
    } catch {
      return 'unknown';
    }
  }
  return 'unknown';
}

export function isSupabaseConfigured(): boolean {
  return Boolean(supabaseUrl && activeSupabaseKey);
}
