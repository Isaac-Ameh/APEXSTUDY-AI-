import { CredentialRecord } from './types.js';

export const GROQ_CONFIG = {
  baseUrl: (process.env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1').replace(/\/+$/, ''),
  primaryModel: (() => {
    const raw = (process.env.GROQ_PRIMARY_MODEL || 'openai/gpt-oss-120b').trim();
    if (!raw || raw.startsWith('gsk_') || raw.startsWith('xai-') || raw.startsWith('sk-') || raw.startsWith('AIza')) {
      return 'openai/gpt-oss-120b';
    }
    return raw;
  })(),
  secondaryModel: (() => {
    const raw = (process.env.GROQ_SECONDARY_MODEL || 'openai/gpt-oss-20b').trim();
    if (!raw || raw.startsWith('gsk_') || raw.startsWith('xai-') || raw.startsWith('sk-') || raw.startsWith('AIza')) {
      return 'openai/gpt-oss-20b';
    }
    return raw;
  })(),
  visionModel: (() => {
    const raw = (process.env.GROQ_VISION_MODEL || 'meta-llama/llama-4-scout-17b-16e-instruct').trim();
    if (!raw || raw.startsWith('gsk_') || raw.startsWith('xai-') || raw.startsWith('sk-') || raw.startsWith('AIza')) {
      return 'meta-llama/llama-4-scout-17b-16e-instruct';
    }
    return raw;
  })(),
  whisperModel: (process.env.GROQ_WHISPER_MODEL || 'whisper-large-v3-turbo').trim(),
  requestTimeoutMs: 120_000,
  maxRetriesBeforeFirstToken: 2,
  baseBackoffMs: 500,
  maxBackoffMs: 8_000,
  outageCooldownMs: 30_000,
  authCooldownMs: 15 * 60_000,
  defaultRateLimitCooldownMs: 10_000,
  allowModelDowngradeOnFallback: process.env.GROQ_ALLOW_MODEL_DOWNGRADE === 'true',
} as const;

export const GEMINI_CONFIG = {
  primaryModel: (process.env.GEMINI_PRIMARY_MODEL || 'gemini-4-hydrogen').trim(),
  fallbackModel: (process.env.GEMINI_FALLBACK_MODEL || 'gemini-3.5-flash-lite').trim(),
  transcribeModel: (process.env.GEMINI_TRANSCRIBE_MODEL || 'gemini-3.5-transcribe').trim(),
  requestTimeoutMs: 6_000,
  fallbackTimeoutMs: 25_000,
} as const;

export const XAI_CONFIG = {
  baseUrl: (process.env.XAI_BASE_URL || 'https://api.x.ai/v1').replace(/\/+$/, ''),
  model: (process.env.XAI_MODEL || 'grok-4.7').trim(),
  requestTimeoutMs: 120_000,
  enabledAsIndependentFallback: process.env.ENABLE_INDEPENDENT_FALLBACK === 'true',
} as const;

// Backwards-compatible alias
export const AI_CONFIG = {
  provider: (process.env.AI_PROVIDER || 'groq').toLowerCase(),
  groqBaseUrl: GROQ_CONFIG.baseUrl,
  groqPrimaryModel: GROQ_CONFIG.primaryModel,
  groqSecondaryModel: GROQ_CONFIG.secondaryModel,
  groqVisionModel: GROQ_CONFIG.visionModel,
  groqWhisperModel: GROQ_CONFIG.whisperModel,
  xaiBaseUrl: XAI_CONFIG.baseUrl,
  xaiModel: XAI_CONFIG.model,
  requestTimeoutMs: GROQ_CONFIG.requestTimeoutMs,
} as const;

const PLACEHOLDER_RE = /^MY_[A-Z0-9_]+$/i;

function sanitizeGroqSecret(raw: string | undefined): string {
  if (!raw) return '';
  let value = raw.trim().replace(/^["']+|["']+$/g, '').trim();
  const eqIndex = value.indexOf('=');
  if (eqIndex > 0) {
    const prefix = value.slice(0, eqIndex).trim();
    if (/^GROQ_(?:API_)?KEY(_\d+)?$/i.test(prefix)) {
      value = value.slice(eqIndex + 1).trim().replace(/^["']+|["']+$/g, '').trim();
    }
  }
  if (!value || PLACEHOLDER_RE.test(value)) return '';
  return value;
}

export function loadGroqCredentialsFromEnv(): CredentialRecord[] {
  const loaded: CredentialRecord[] = [];
  const seenSecrets = new Set<string>();
  const usedSlots = new Set<number>();

  const pushCredential = (slot: number, id: string, rawSecret: string, explicitOrgGroup?: string) => {
    const secret = sanitizeGroqSecret(rawSecret);
    if (!secret || seenSecrets.has(secret)) return;
    seenSecrets.add(secret);
    usedSlots.add(slot);
    // Isolate each key into its own org bucket by default so rate-limiting one key
    // immediately rotates to the remaining keys instead of blocking the entire pool.
    // Explicit GROQ_ORG_GROUP_<slot> still groups keys that intentionally share an org.
    const orgGroup = (explicitOrgGroup || '').trim() || `groq-org-${slot}`;
    loaded.push({
      id,
      slot,
      secret,
      orgGroup,
      health: 'AVAILABLE',
      cooldownUntil: null,
      consecutiveFailures: 0,
      authFailures: 0,
      rateLimitHits: 0,
      totalRequests: 0,
      lastUsedAt: null,
    });
  };

  // 1. Dynamically load ALL numbered env vars: GROQ_API_KEY_1..N and GROQ_KEY_1..N (no cap)
  const numberedEntries: Array<{ slot: number; envKey: string }> = [];
  for (const envKey of Object.keys(process.env)) {
    const match = envKey.match(/^GROQ_(?:API_)?KEY_(\d+)$/);
    if (!match) continue;
    const slot = Number(match[1]);
    if (Number.isInteger(slot) && slot > 0) {
      numberedEntries.push({ slot, envKey });
    }
  }
  numberedEntries.sort((a, b) => a.slot - b.slot || a.envKey.localeCompare(b.envKey));

  for (const { slot, envKey } of numberedEntries) {
    let assignedSlot = slot;
    while (usedSlots.has(assignedSlot)) assignedSlot += 1;
    pushCredential(
      assignedSlot,
      `groq_key_${assignedSlot}`,
      process.env[envKey] || '',
      process.env[`GROQ_ORG_GROUP_${slot}`]
    );
  }

  // 2. Load bulk list env vars: GROQ_KEYS and GROQ_API_KEYS (comma, semicolon, or newline separated)
  const bulkSources = [process.env.GROQ_KEYS || '', process.env.GROQ_API_KEYS || ''];
  let nextSlot = usedSlots.size > 0 ? Math.max(...Array.from(usedSlots)) + 1 : 1;
  for (const bulkRaw of bulkSources) {
    if (!bulkRaw.trim()) continue;
    const bulkTokens = bulkRaw
      .split(/[\s,;]+/)
      .map((token) => token.trim())
      .filter(Boolean);
    for (const token of bulkTokens) {
      while (usedSlots.has(nextSlot)) nextSlot += 1;
      const prevCount = loaded.length;
      pushCredential(nextSlot, `groq_key_pool_${nextSlot}`, token);
      if (loaded.length > prevCount) {
        nextSlot += 1;
      }
    }
  }

  // 3. Optional single-key fallback env vars (GROQ_API_KEY / GROQ_KEY)
  for (const single of [process.env.GROQ_API_KEY || '', process.env.GROQ_KEY || '']) {
    if (!single.trim()) continue;
    let fallbackSlot = 1;
    while (usedSlots.has(fallbackSlot)) fallbackSlot += 1;
    pushCredential(fallbackSlot, loaded.length === 0 ? 'groq_key_default' : `groq_key_${fallbackSlot}`, single);
  }

  return loaded;
}

export function getXaiApiKey(): string {
  const raw = (process.env.XAI_API_KEY || '').trim();
  if (!raw || PLACEHOLDER_RE.test(raw)) {
    throw Object.assign(
      new Error('XAI_API_KEY is not configured for fallback provider.'),
      { status: 400, code: 'missing_api_key', retryable: false }
    );
  }
  return raw;
}

export function getGeminiApiKey(): string | null {
  const raw = (process.env.GEMINI_API_KEY || '').trim();
  if (!raw || PLACEHOLDER_RE.test(raw)) return null;
  return raw;
}

export function isGeminiConfigured(): boolean {
  return Boolean(getGeminiApiKey());
}

export function hasIndependentFallbackConfigured(): boolean {
  const key = (process.env.XAI_API_KEY || '').trim();
  return (XAI_CONFIG.enabledAsIndependentFallback && Boolean(key) && !PLACEHOLDER_RE.test(key)) || isGeminiConfigured();
}

export function validateAiEnvironmentAtStartup(): {
  primaryProvider: string;
  groqCredentialCount: number;
  primaryModel: string;
  secondaryModel: string;
  geminiConfigured: boolean;
  independentFallbackAvailable: boolean;
} {
  const creds = loadGroqCredentialsFromEnv();
  const summary = {
    primaryProvider: 'groq',
    groqCredentialCount: creds.length,
    primaryModel: GROQ_CONFIG.primaryModel,
    secondaryModel: GROQ_CONFIG.secondaryModel,
    geminiConfigured: isGeminiConfigured(),
    independentFallbackAvailable: hasIndependentFallbackConfigured(),
  };

  if (creds.length === 0 && !summary.geminiConfigured) {
    console.warn(
      '[AI Config] No GROQ_KEYS, GROQ_API_KEYS, GROQ_API_KEY_1..N, or GEMINI_API_KEY configured. Set keys in environment variables to enable live inference.'
    );
  } else {
    console.info('[AI Config] Initialized', JSON.stringify(summary));
  }

  return summary;
}
