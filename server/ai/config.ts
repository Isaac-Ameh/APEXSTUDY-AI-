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
  requestTimeoutMs: 10_000,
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

export function loadGroqCredentialsFromEnv(): CredentialRecord[] {
  const loaded: CredentialRecord[] = [];
  for (let slot = 1; slot <= 5; slot++) {
    const raw = (process.env[`GROQ_API_KEY_${slot}`] || '').trim();
    if (!raw || PLACEHOLDER_RE.test(raw)) continue;
    // Unless distinct org groups are explicitly configured, assume keys share the same Groq org quota
    const orgGroup = (process.env[`GROQ_ORG_GROUP_${slot}`] || 'groq-org-primary').trim();
    loaded.push({
      id: `groq_key_${slot}`,
      slot,
      secret: raw,
      orgGroup,
      health: 'AVAILABLE',
      cooldownUntil: null,
      consecutiveFailures: 0,
      authFailures: 0,
      rateLimitHits: 0,
      totalRequests: 0,
      lastUsedAt: null,
    });
  }

  // Optional single-key fallback env var if numbered slots are unused
  if (loaded.length === 0) {
    const single = (process.env.GROQ_API_KEY || '').trim();
    if (single && !PLACEHOLDER_RE.test(single)) {
      loaded.push({
        id: 'groq_key_default',
        slot: 1,
        secret: single,
        orgGroup: 'groq-org-primary',
        health: 'AVAILABLE',
        cooldownUntil: null,
        consecutiveFailures: 0,
        authFailures: 0,
        rateLimitHits: 0,
        totalRequests: 0,
        lastUsedAt: null,
      });
    }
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
      '[AI Config] No GROQ_API_KEY_1..5 or GEMINI_API_KEY configured. Set keys in Settings > Secrets to enable live inference.'
    );
  } else {
    console.info('[AI Config] Initialized', JSON.stringify(summary));
  }

  return summary;
}
