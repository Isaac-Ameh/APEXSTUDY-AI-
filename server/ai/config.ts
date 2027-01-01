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
  overflowModel: (() => {
    const raw = (process.env.GROQ_OVERFLOW_MODEL || 'llama-3.3-70b-versatile').trim();
    if (!raw || raw.startsWith('gsk_') || raw.startsWith('xai-') || raw.startsWith('sk-') || raw.startsWith('AIza')) {
      return 'llama-3.3-70b-versatile';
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
  requestTimeoutMs: 15_000,
  fallbackTimeoutMs: 30_000,
} as const;

export const XAI_CONFIG = {
  baseUrl: (process.env.XAI_BASE_URL || 'https://api.x.ai/v1').replace(/\/+$/, ''),
  model: (process.env.XAI_MODEL || 'grok-4.7').trim(),
  requestTimeoutMs: 120_000,
  enabledAsIndependentFallback: process.env.ENABLE_INDEPENDENT_FALLBACK === 'true',
} as const;

export const CEREBRAS_CONFIG = {
  baseUrl: (process.env.CEREBRAS_BASE_URL || 'https://api.cerebras.ai/v1').replace(/\/+$/, ''),
  primaryModel: (() => {
    const raw = (process.env.CEREBRAS_PRIMARY_MODEL || 'gpt-oss-120b').trim();
    if (!raw || raw.startsWith('csk-') || raw.startsWith('gsk_') || raw.startsWith('sk-')) {
      return 'gpt-oss-120b';
    }
    return raw;
  })(),
  overflowModel: (() => {
    const raw = (process.env.CEREBRAS_OVERFLOW_MODEL || 'qwen-3.8-27b').trim();
    if (!raw || raw.startsWith('csk-') || raw.startsWith('gsk_') || raw.startsWith('sk-')) {
      return 'qwen-3.8-27b';
    }
    return raw;
  })(),
  visionModel: (() => {
    const raw = (process.env.CEREBRAS_VISION_MODEL || 'qwen-3.8-27b').trim();
    if (!raw || raw.startsWith('csk-') || raw.startsWith('gsk_') || raw.startsWith('sk-')) {
      return 'qwen-3.8-27b';
    }
    return raw;
  })(),
  requestTimeoutMs: 90_000,
  primaryRateLimitCooldownMs: 15_000,
  useForFreeTier: process.env.CEREBRAS_USE_FOR_FREE === 'true',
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
    if (/^GROQ_(?:PAID_)?(?:API_)?KEY(_\d+)?$/i.test(prefix)) {
      value = value.slice(eqIndex + 1).trim().replace(/^["']+|["']+$/g, '').trim();
    }
  }
  if (!value || PLACEHOLDER_RE.test(value)) return '';
  return value;
}

export function loadGroqCredentialsFromEnv(): CredentialRecord[] {
  const loaded: CredentialRecord[] = [];
  const seenSecrets = new Set<string>();
  const usedPaidSlots = new Set<number>();
  const usedFreeSlots = new Set<number>();

  const pushCredential = (
    pool: 'free' | 'paid',
    slot: number,
    id: string,
    rawSecret: string,
    explicitOrgGroup?: string
  ) => {
    const secret = sanitizeGroqSecret(rawSecret);
    if (!secret || seenSecrets.has(secret)) return;
    seenSecrets.add(secret);
    if (pool === 'paid') {
      usedPaidSlots.add(slot);
    } else {
      usedFreeSlots.add(slot);
    }
    // Isolate each key into its own org bucket by default so rate-limiting one key
    // immediately rotates to the remaining keys instead of blocking the entire pool.
    // Paid keys are strictly isolated in their own pool & org namespace so Free users never touch them.
    const defaultOrg = pool === 'paid' ? `groq-paid-org-${slot}` : `groq-org-${slot}`;
    const orgGroup = (explicitOrgGroup || '').trim() || defaultOrg;
    loaded.push({
      id,
      slot,
      pool,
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

  // --- PAID POOL (loaded first so a key declared as paid can NEVER leak into the free pool) ---
  // 1a. Numbered paid env vars: GROQ_PAID_API_KEY_1..N and GROQ_PAID_KEY_1..N
  const numberedPaidEntries: Array<{ slot: number; envKey: string }> = [];
  for (const envKey of Object.keys(process.env)) {
    const match = envKey.match(/^GROQ_PAID_(?:API_)?KEY_(\d+)$/);
    if (!match) continue;
    const slot = Number(match[1]);
    if (Number.isInteger(slot) && slot > 0) {
      numberedPaidEntries.push({ slot, envKey });
    }
  }
  numberedPaidEntries.sort((a, b) => a.slot - b.slot || a.envKey.localeCompare(b.envKey));

  for (const { slot, envKey } of numberedPaidEntries) {
    let assignedSlot = slot;
    while (usedPaidSlots.has(assignedSlot)) assignedSlot += 1;
    pushCredential(
      'paid',
      assignedSlot,
      `groq_paid_key_${assignedSlot}`,
      process.env[envKey] || '',
      process.env[`GROQ_PAID_ORG_GROUP_${slot}`]
    );
  }

  // 1b. Single paid key env vars: GROQ_PAID_API_KEY / GROQ_PAID_KEY
  for (const singlePaid of [process.env.GROQ_PAID_API_KEY || '', process.env.GROQ_PAID_KEY || '']) {
    if (!singlePaid.trim()) continue;
    let slot = 1;
    while (usedPaidSlots.has(slot)) slot += 1;
    pushCredential('paid', slot, `groq_paid_key_${slot}`, singlePaid);
  }

  // 1c. Bulk paid key list env vars: GROQ_PAID_KEYS / GROQ_PAID_API_KEYS
  let nextPaidSlot = usedPaidSlots.size > 0 ? Math.max(...Array.from(usedPaidSlots)) + 1 : 1;
  for (const bulkRaw of [process.env.GROQ_PAID_KEYS || '', process.env.GROQ_PAID_API_KEYS || '']) {
    if (!bulkRaw.trim()) continue;
    const tokens = bulkRaw
      .split(/[\s,;]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    for (const token of tokens) {
      while (usedPaidSlots.has(nextPaidSlot)) nextPaidSlot += 1;
      const prevCount = loaded.length;
      pushCredential('paid', nextPaidSlot, `groq_paid_key_${nextPaidSlot}`, token);
      if (loaded.length > prevCount) nextPaidSlot += 1;
    }
  }

  // --- FREE POOL (used exclusively by Free users; also fallback if no paid key is configured yet) ---
  // 2a. Dynamically load ALL numbered env vars: GROQ_API_KEY_1..N and GROQ_KEY_1..N (no cap)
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
    while (usedFreeSlots.has(assignedSlot)) assignedSlot += 1;
    pushCredential(
      'free',
      assignedSlot,
      `groq_key_${assignedSlot}`,
      process.env[envKey] || '',
      process.env[`GROQ_ORG_GROUP_${slot}`]
    );
  }

  // 2b. Load bulk list env vars: GROQ_KEYS and GROQ_API_KEYS (comma, semicolon, or newline separated)
  const bulkSources = [process.env.GROQ_KEYS || '', process.env.GROQ_API_KEYS || ''];
  let nextSlot = usedFreeSlots.size > 0 ? Math.max(...Array.from(usedFreeSlots)) + 1 : 1;
  for (const bulkRaw of bulkSources) {
    if (!bulkRaw.trim()) continue;
    const bulkTokens = bulkRaw
      .split(/[\s,;]+/)
      .map((token) => token.trim())
      .filter(Boolean);
    for (const token of bulkTokens) {
      while (usedFreeSlots.has(nextSlot)) nextSlot += 1;
      const prevCount = loaded.length;
      pushCredential('free', nextSlot, `groq_key_pool_${nextSlot}`, token);
      if (loaded.length > prevCount) {
        nextSlot += 1;
      }
    }
  }

  // 2c. Optional single-key fallback env vars (GROQ_API_KEY / GROQ_KEY)
  for (const single of [process.env.GROQ_API_KEY || '', process.env.GROQ_KEY || '']) {
    if (!single.trim()) continue;
    let fallbackSlot = 1;
    while (usedFreeSlots.has(fallbackSlot)) fallbackSlot += 1;
    pushCredential(
      'free',
      fallbackSlot,
      loaded.filter((c) => c.pool === 'free').length === 0 ? 'groq_key_default' : `groq_key_${fallbackSlot}`,
      single
    );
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

function sanitizeCerebrasSecret(raw: string | undefined): string {
  if (!raw) return '';
  let value = raw.trim().replace(/^["']+|["']+$/g, '').trim();
  const eqIndex = value.indexOf('=');
  if (eqIndex > 0) {
    const prefix = value.slice(0, eqIndex).trim();
    if (/^CEREBRAS_(?:API_)?KEY(_\d+)?$/i.test(prefix)) {
      value = value.slice(eqIndex + 1).trim().replace(/^["']+|["']+$/g, '').trim();
    }
  }
  if (!value || PLACEHOLDER_RE.test(value)) return '';
  return value;
}

export function loadCerebrasApiKeysFromEnv(): Array<{ id: string; secret: string }> {
  const keys: Array<{ id: string; secret: string }> = [];
  const seen = new Set<string>();

  const pushKey = (id: string, raw: string | undefined) => {
    const secret = sanitizeCerebrasSecret(raw);
    if (!secret || seen.has(secret)) return;
    seen.add(secret);
    keys.push({ id, secret });
  };

  // Numbered keys: CEREBRAS_API_KEY_1..N / CEREBRAS_KEY_1..N
  const numbered: Array<{ slot: number; envKey: string }> = [];
  for (const envKey of Object.keys(process.env)) {
    const match = envKey.match(/^CEREBRAS_(?:API_)?KEY_(\d+)$/);
    if (!match) continue;
    const slot = Number(match[1]);
    if (Number.isInteger(slot) && slot > 0) {
      numbered.push({ slot, envKey });
    }
  }
  numbered.sort((a, b) => a.slot - b.slot || a.envKey.localeCompare(b.envKey));
  for (const { slot, envKey } of numbered) {
    pushKey(`cerebras_key_${slot}`, process.env[envKey]);
  }

  // Single key env vars
  pushKey('cerebras_key_primary', process.env.CEREBRAS_API_KEY);
  pushKey('cerebras_key_secondary', process.env.CEREBRAS_KEY);

  // Bulk list env vars
  let bulkIdx = 1;
  for (const bulkRaw of [process.env.CEREBRAS_KEYS || '', process.env.CEREBRAS_API_KEYS || '']) {
    if (!bulkRaw.trim()) continue;
    for (const token of bulkRaw.split(/[\s,;]+/).map((t) => t.trim()).filter(Boolean)) {
      const prevLen = keys.length;
      pushKey(`cerebras_key_pool_${bulkIdx}`, token);
      if (keys.length > prevLen) bulkIdx += 1;
    }
  }

  return keys;
}

export function isCerebrasConfigured(): boolean {
  return loadCerebrasApiKeysFromEnv().length > 0;
}

export function hasIndependentFallbackConfigured(): boolean {
  const key = (process.env.XAI_API_KEY || '').trim();
  return (
    (XAI_CONFIG.enabledAsIndependentFallback && Boolean(key) && !PLACEHOLDER_RE.test(key)) ||
    isGeminiConfigured() ||
    isCerebrasConfigured()
  );
}

export function validateAiEnvironmentAtStartup(): {
  primaryProvider: string;
  groqCredentialCount: number;
  groqFreeCredentialCount: number;
  groqPaidCredentialCount: number;
  cerebrasCredentialCount: number;
  cerebrasConfigured: boolean;
  primaryModel: string;
  secondaryModel: string;
  geminiConfigured: boolean;
  independentFallbackAvailable: boolean;
} {
  const creds = loadGroqCredentialsFromEnv();
  const cerebrasCreds = loadCerebrasApiKeysFromEnv();
  const freeCount = creds.filter((c) => c.pool === 'free').length;
  const paidCount = creds.filter((c) => c.pool === 'paid').length;
  const summary = {
    primaryProvider: 'groq',
    groqCredentialCount: creds.length,
    groqFreeCredentialCount: freeCount,
    groqPaidCredentialCount: paidCount,
    cerebrasCredentialCount: cerebrasCreds.length,
    cerebrasConfigured: cerebrasCreds.length > 0,
    primaryModel: GROQ_CONFIG.primaryModel,
    secondaryModel: GROQ_CONFIG.secondaryModel,
    geminiConfigured: isGeminiConfigured(),
    independentFallbackAvailable: hasIndependentFallbackConfigured(),
  };

  if (creds.length === 0 && !summary.geminiConfigured && !summary.cerebrasConfigured) {
    console.warn(
      '[AI Config] No GROQ_KEYS, GROQ_API_KEY_1..N, CEREBRAS_API_KEY, or GEMINI_API_KEY configured. Set keys in environment variables to enable live inference.'
    );
  } else {
    console.info('[AI Config] Initialized', JSON.stringify(summary));
  }

  return summary;
}
