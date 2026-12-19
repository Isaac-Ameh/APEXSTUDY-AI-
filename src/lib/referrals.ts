const REFERRAL_STORAGE_KEY = 'apexstudy_pending_referral_v1';
const REFERRAL_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const CODE_RE = /^[A-Z0-9][A-Z0-9_-]{2,23}$/;

interface StoredReferral {
  code: string;
  capturedAt: number;
}

export function normalizeClientReferralCode(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, '');
  if (!CODE_RE.test(cleaned)) return null;
  return cleaned;
}

/**
 * Checks the current URL for `?ref=CODE` (or `?referral=CODE`), stores it for 30 days,
 * and returns the active pending code if valid.
 */
export function captureReferralFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('ref') || params.get('referral');
    const valid = normalizeClientReferralCode(raw);
    if (valid) {
      const record: StoredReferral = { code: valid, capturedAt: Date.now() };
      window.localStorage.setItem(REFERRAL_STORAGE_KEY, JSON.stringify(record));
      return valid;
    }
  } catch {
    // Ignore storage or URL parse errors
  }
  return getPendingReferralCode();
}

export function getPendingReferralCode(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(REFERRAL_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredReferral>;
    if (!parsed.code || typeof parsed.capturedAt !== 'number') {
      window.localStorage.removeItem(REFERRAL_STORAGE_KEY);
      return null;
    }
    if (Date.now() - parsed.capturedAt > REFERRAL_TTL_MS) {
      window.localStorage.removeItem(REFERRAL_STORAGE_KEY);
      return null;
    }
    return normalizeClientReferralCode(parsed.code);
  } catch {
    return null;
  }
}

export function clearPendingReferralCode(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(REFERRAL_STORAGE_KEY);
  } catch {
    // Non-fatal
  }
}

export function buildPartnerReferralLink(code: string): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://apexstudyai.com.ng';
  return `${origin}/?ref=${encodeURIComponent(code.trim().toUpperCase())}`;
}
