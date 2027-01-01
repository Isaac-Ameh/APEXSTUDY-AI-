import { GROQ_CONFIG } from './config.js';
import { CredentialManager } from './credentialManager.js';
import { ProviderHealthManager } from './healthManager.js';
import { selectGroqModel } from './modelRouter.js';
import {
  AIMessageInput,
  AIProvider,
  AIProviderGenerateRequest,
  AIProviderGenerateResponse,
  AIProviderStreamCallbacks,
  AIProviderStreamRequest,
  AIUsageMetrics,
  CredentialPool,
  ErrorCategory,
  NormalizedProviderError,
  RateLimitSnapshot,
  StudentPlan,
} from './types.js';
import { calculateEstimatedCostUsd, UsageTracker } from './usageTracker.js';

function sanitizeSecrets(raw: string): string {
  return raw.replace(/\b(gsk_|xai-|sk-|AIza)[A-Za-z0-9_-]{8,}\b/g, '[REDACTED_KEY]');
}

export function parseDurationToMs(raw: string | null | undefined): number | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;

  // Plain numeric seconds (standard Retry-After header)
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    return Math.round(Number(trimmed) * 1000);
  }

  // Compound Go/Groq durations like "1m30s", "500ms", "2h4m5.5s"
  let totalMs = 0;
  let matched = false;
  const re = /(\d+(?:\.\d+)?)(ms|s|m|h)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(trimmed)) !== null) {
    matched = true;
    const val = Number(m[1]);
    const unit = m[2].toLowerCase();
    if (unit === 'ms') totalMs += val;
    else if (unit === 's') totalMs += val * 1000;
    else if (unit === 'm') totalMs += val * 60_000;
    else if (unit === 'h') totalMs += val * 3_600_000;
  }
  return matched ? Math.round(totalMs) : undefined;
}

export function parseGroqRateLimitHeaders(headers: Headers, now = Date.now()): RateLimitSnapshot | undefined {
  const limitReq = headers.get('x-ratelimit-limit-requests');
  const limitTok = headers.get('x-ratelimit-limit-tokens');
  const remReq = headers.get('x-ratelimit-remaining-requests');
  const remTok = headers.get('x-ratelimit-remaining-tokens');
  const resetReq = headers.get('x-ratelimit-reset-requests');
  const resetTok = headers.get('x-ratelimit-reset-tokens');
  const retryAfter = headers.get('retry-after');

  if (!limitReq && !limitTok && !remReq && !remTok && !resetReq && !resetTok && !retryAfter) {
    return undefined;
  }

  const toNum = (v: string | null): number | undefined => {
    if (v === null || v === '') return undefined;
    const n = Number(v);
    return Number.isFinite(n) ? n : undefined;
  };

  return {
    limitRequests: toNum(limitReq),
    limitTokens: toNum(limitTok),
    remainingRequests: toNum(remReq),
    remainingTokens: toNum(remTok),
    resetRequestsMs: parseDurationToMs(resetReq),
    resetTokensMs: parseDurationToMs(resetTok),
    retryAfterMs: parseDurationToMs(retryAfter),
    observedAt: now,
  };
}

export function computeJitterBackoffMs(attempt: number, retryAfterMs?: number): number {
  if (retryAfterMs !== undefined && retryAfterMs > 0) {
    const jitter = Math.floor(Math.random() * 250);
    return Math.min(retryAfterMs + jitter, 15_000);
  }
  const exp = Math.min(GROQ_CONFIG.baseBackoffMs * Math.pow(2, attempt), GROQ_CONFIG.maxBackoffMs);
  return Math.floor(exp * 0.5 + Math.random() * exp * 0.5);
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function hasImageContent(input: string | AIMessageInput[]): boolean {
  if (typeof input === 'string') return false;
  return input.some((m) => Array.isArray(m.content) && m.content.some((p) => p.type === 'input_image'));
}

function hasFileContent(input: string | AIMessageInput[]): boolean {
  if (typeof input === 'string') return false;
  return input.some((m) => Array.isArray(m.content) && m.content.some((p) => p.type === 'input_file'));
}

function toGroqMessages(
  instructions: string | undefined,
  input: string | AIMessageInput[],
  includeImages = false
): Array<Record<string, unknown>> {
  const messages: Array<Record<string, unknown>> = [];
  if (instructions?.trim()) {
    messages.push({ role: 'system', content: instructions.trim() });
  }

  if (typeof input === 'string') {
    messages.push({ role: 'user', content: input });
    return messages;
  }

  for (const msg of input) {
    if (typeof msg.content === 'string') {
      messages.push({ role: msg.role, content: msg.content });
      continue;
    }

    const hasImg = msg.content.some((p) => p.type === 'input_image');
    if (includeImages && hasImg) {
      const parts: Array<Record<string, unknown>> = [];
      for (const p of msg.content) {
        if (p.type === 'input_text') {
          parts.push({ type: 'text', text: p.text });
        } else if (p.type === 'input_image' && p.imageUrl) {
          parts.push({ type: 'image_url', image_url: { url: p.imageUrl } });
        }
      }
      messages.push({ role: msg.role, content: parts });
      continue;
    }

    const textParts = msg.content
      .filter((p): p is { type: 'input_text'; text: string } => p.type === 'input_text')
      .map((p) => p.text)
      .join('\n\n');
    messages.push({ role: msg.role, content: textParts });
  }

  return messages;
}

export class GroqProvider implements AIProvider {
  readonly name = 'groq';
  readonly defaultModel = GROQ_CONFIG.primaryModel;
  private modelCatalogCache: { models: Set<string>; fetchedAt: number } | null = null;

  constructor(
    private readonly credentialManager: CredentialManager,
    private readonly healthManager: ProviderHealthManager,
    private readonly usageTracker: UsageTracker
  ) {}

  async listAvailableModels(): Promise<Set<string> | null> {
    if (this.modelCatalogCache && Date.now() - this.modelCatalogCache.fetchedAt < 10 * 60_000) {
      return this.modelCatalogCache.models;
    }
    const sel = this.credentialManager.selectCredential();
    const secret = sel.credential?.secret;
    if (!secret) return null;

    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 5_000);
      try {
        const res = await fetch(`${GROQ_CONFIG.baseUrl}/models`, {
          headers: { Authorization: `Bearer ${secret}` },
          signal: ctrl.signal,
        });
        if (!res.ok) return null;
        const json = (await res.json()) as { data?: Array<{ id?: string }> };
        const ids = new Set((json.data || []).map((m) => String(m.id || '').trim()).filter(Boolean));
        this.modelCatalogCache = { models: ids, fetchedAt: Date.now() };
        return ids;
      } finally {
        clearTimeout(timer);
      }
    } catch {
      return null;
    }
  }

  private async resolveModelForInput(
    request: Pick<
      AIProviderGenerateRequest,
      'endpointTag' | 'model' | 'preferredTier' | 'studentPlan' | 'ecoModeActive' | 'allowModelDowngrade' | 'input'
    >
  ): Promise<{ model: string; hasImage: boolean }> {
    if (hasFileContent(request.input)) {
      const err = this.handleProviderError({
        status: 400,
        code: 'unsupported_modality',
        message: 'Raw document uploads require a multimodal fallback provider.',
      });
      throw Object.assign(new Error(err.message), err);
    }

    const hasImage = hasImageContent(request.input);
    if (hasImage) {
      const catalog = await this.listAvailableModels();
      const visionCandidates = [
        GROQ_CONFIG.visionModel,
        'meta-llama/llama-4-scout-17b-16e-instruct',
        'meta-llama/llama-4-maverick-17b-128e-instruct',
      ];
      const matched = catalog ? visionCandidates.find((c) => catalog.has(c)) : undefined;
      if (!matched) {
        const err = this.handleProviderError({
          status: 400,
          code: 'unsupported_modality',
          message: 'No vision model is enabled on Groq for this organization; routing to multimodal fallback.',
        });
        throw Object.assign(new Error(err.message), err);
      }
      return { model: matched, hasImage: true };
    }

    const route = selectGroqModel({
      endpointTag: request.endpointTag,
      explicitModel: request.model,
      preferredTier: request.preferredTier,
      studentPlan: request.studentPlan,
      ecoModeActive: request.ecoModeActive,
      allowModelDowngrade: request.allowModelDowngrade,
    });
    return { model: route.model, hasImage: false };
  }

  countUsage(rawUsage: unknown, model = this.defaultModel, credentialId?: string): AIUsageMetrics | null {
    if (!rawUsage || typeof rawUsage !== 'object') return null;
    const u = rawUsage as Record<string, unknown>;
    const inputTokens = Number(u.prompt_tokens ?? u.input_tokens ?? 0);
    const outputTokens = Number(u.completion_tokens ?? u.output_tokens ?? 0);
    const totalTokens = Number(u.total_tokens ?? inputTokens + outputTokens);
    const details = (u.completion_tokens_details as Record<string, unknown> | undefined) || undefined;
    const reasoningTokens =
      details && typeof details.reasoning_tokens === 'number' ? details.reasoning_tokens : undefined;

    if (!Number.isFinite(inputTokens) && !Number.isFinite(outputTokens)) return null;

    const cleanIn = Number.isFinite(inputTokens) ? inputTokens : 0;
    const cleanOut = Number.isFinite(outputTokens) ? outputTokens : 0;
    const cleanTotal = Number.isFinite(totalTokens) ? totalTokens : cleanIn + cleanOut;

    return {
      provider: this.name,
      model,
      credentialId,
      inputTokens: cleanIn,
      outputTokens: cleanOut,
      totalTokens: cleanTotal,
      ...(reasoningTokens !== undefined ? { reasoningTokens } : {}),
      estimatedCostUsd: calculateEstimatedCostUsd(model, cleanIn, cleanOut),
    };
  }

  handleProviderError(err: unknown): NormalizedProviderError {
    if (err instanceof Error && err.name === 'AbortError') {
      return {
        status: 499,
        code: 'aborted',
        category: 'ABORTED',
        message: 'Response stopped before completion.',
        retryable: false,
        shouldRotateCredential: false,
        sharedOrgExhausted: false,
      };
    }

    const anyErr = err as {
      status?: number;
      code?: string;
      category?: ErrorCategory;
      message?: string;
      retryAfterMs?: number;
      rateLimit?: RateLimitSnapshot;
      shouldRotateCredential?: boolean;
      sharedOrgExhausted?: boolean;
      retryable?: boolean;
    };

    if (anyErr?.category && typeof anyErr?.status === 'number') {
      return {
        status: anyErr.status,
        code: anyErr.code || anyErr.category.toLowerCase(),
        category: anyErr.category,
        message: sanitizeSecrets(anyErr.message || 'Provider error'),
        retryable: Boolean(anyErr.retryable),
        shouldRotateCredential: Boolean(anyErr.shouldRotateCredential),
        sharedOrgExhausted: Boolean(anyErr.sharedOrgExhausted),
        retryAfterMs: anyErr.retryAfterMs,
        rateLimit: anyErr.rateLimit,
      };
    }

    const explicitStatus = typeof anyErr?.status === 'number' ? anyErr.status : undefined;
    const status = explicitStatus ?? 500;
    const rawCode = String(anyErr?.code || '');
    const rawMsg = sanitizeSecrets(
      err instanceof Error ? err.message : typeof anyErr?.message === 'string' ? anyErr.message : String(err)
    );
    const lower = `${rawCode} ${rawMsg}`.toLowerCase();
    const rateLimit = anyErr?.rateLimit;
    const retryAfterMs = anyErr?.retryAfterMs ?? rateLimit?.retryAfterMs;

    if (rawCode === 'missing_api_key' || lower.includes('no groq api credentials')) {
      return {
        status: 400,
        code: 'missing_api_key',
        category: 'MISSING_CONFIG',
        message: 'Groq API credentials are not configured. Please add GROQ_KEYS or GROQ_API_KEY_1 in environment variables.',
        retryable: false,
        shouldRotateCredential: false,
        sharedOrgExhausted: false,
      };
    }

    if (rawCode === 'unsupported_modality') {
      return {
        status: 400,
        code: 'unsupported_modality',
        category: 'UNSUPPORTED_MODALITY',
        message: rawMsg,
        retryable: false,
        shouldRotateCredential: false,
        sharedOrgExhausted: false,
      };
    }

    if (rawCode === 'incomplete_stream') {
      return {
        status: 502,
        code: 'incomplete_stream',
        category: 'INCOMPLETE_STREAM',
        message: 'The response stream was interrupted before completion. Your partial explanation has been saved.',
        retryable: true,
        shouldRotateCredential: false,
        sharedOrgExhausted: false,
      };
    }

    if (status === 401 || lower.includes('invalid_api_key') || lower.includes('invalid api key')) {
      return {
        status: 401,
        code: 'invalid_api_key',
        category: 'AUTH_ERROR',
        message: 'A Groq API credential failed authentication. Rotating or verifying credentials is required.',
        retryable: true,
        shouldRotateCredential: true,
        sharedOrgExhausted: false,
      };
    }

    if (status === 403 || lower.includes('permission') || lower.includes('access denied') || lower.includes('forbidden')) {
      return {
        status: 403,
        code: 'permission_denied',
        category: 'PERMISSION_ERROR',
        message: 'Groq API access was denied for this credential or organization configuration.',
        retryable: false,
        shouldRotateCredential: false,
        sharedOrgExhausted: false,
      };
    }

    if (
      lower.includes('model_not_found') ||
      lower.includes('invalid model') ||
      lower.includes('does not exist') ||
      lower.includes('decommissioned')
    ) {
      return {
        status: 400,
        code: 'invalid_model',
        category: 'INVALID_MODEL',
        message: 'Configured Groq model is unavailable or invalid. Please check backend model settings.',
        retryable: false,
        shouldRotateCredential: false,
        sharedOrgExhausted: false,
      };
    }

    // Check 413/429 per-minute token/request rate limits BEFORE checking "billing"
    // because Groq's 413/429 rate-limit messages include "https://console.groq.com/settings/billing"!
    if (
      (status === 413 || lower.includes('request too large')) &&
      (lower.includes('tokens per minute') || lower.includes('(tpm)') || lower.includes('tpm'))
    ) {
      return {
        status: 429,
        code: 'tpm_limit_exceeded',
        category: 'RATE_LIMIT',
        message: 'ApexStudy AI is experiencing high demand right now. Please try again in a few seconds, or upgrade for priority access.',
        retryable: false,
        shouldRotateCredential: false,
        sharedOrgExhausted: false,
        retryAfterMs,
        rateLimit,
      };
    }

    if (status === 429 || lower.includes('rate_limit') || lower.includes('rate limit') || lower.includes('too many requests')) {
      const orgExhausted =
        lower.includes('organization') ||
        lower.includes('org') ||
        lower.includes('tpd') ||
        lower.includes('rpd') ||
        rateLimit?.remainingRequests === 0 ||
        rateLimit?.remainingTokens === 0;
      return {
        status: 429,
        code: 'rate_limit',
        category: 'RATE_LIMIT',
        message: 'ApexStudy AI is experiencing high traffic right now. Please wait a few seconds and try again, or upgrade for priority access.',
        retryable: true,
        shouldRotateCredential: true,
        sharedOrgExhausted: orgExhausted,
        retryAfterMs,
        rateLimit,
      };
    }

    if (
      status === 402 ||
      lower.includes('insufficient_quota') ||
      lower.includes('insufficient balance') ||
      lower.includes('out of credits') ||
      lower.includes('exceeded your current quota')
    ) {
      return {
        status: 429,
        code: 'quota_exhausted',
        category: 'QUOTA_EXHAUSTED',
        message: 'ApexStudy AI is currently at peak capacity. Please try again in a moment, or upgrade for priority access.',
        retryable: false,
        shouldRotateCredential: true,
        sharedOrgExhausted: false,
      };
    }

    if (
      lower.includes('context_length') ||
      lower.includes('maximum context') ||
      lower.includes('token limit') ||
      lower.includes('too many tokens') ||
      lower.includes('request too large') ||
      status === 413
    ) {
      return {
        status: 400,
        code: 'token_limit',
        category: 'TOKEN_LIMIT',
        message: 'This request is a bit too long to process at once. Try focusing on a smaller excerpt or a shorter question.',
        retryable: false,
        shouldRotateCredential: false,
        sharedOrgExhausted: false,
      };
    }

    if (
      lower.includes('etimedout') ||
      lower.includes('timeout') ||
      lower.includes('timed out') ||
      lower.includes('fetch failed') ||
      lower.includes('econnreset') ||
      lower.includes('terminated') ||
      lower.includes('other side closed') ||
      lower.includes('premature close') ||
      lower.includes('network')
    ) {
      return {
        status: 504,
        code: 'network_timeout',
        category: 'NETWORK_TIMEOUT',
        message: 'Connection was briefly interrupted while reaching ApexStudy AI. Please try again.',
        retryable: true,
        shouldRotateCredential: false,
        sharedOrgExhausted: false,
      };
    }

    if (
      (explicitStatus !== undefined && explicitStatus >= 500 && explicitStatus < 600) ||
      rawCode.toLowerCase().includes('provider_outage') ||
      lower.includes('provider_outage') ||
      lower.includes('overloaded') ||
      lower.includes('unavailable') ||
      lower.includes('bad gateway') ||
      lower.includes('service unavailable')
    ) {
      return {
        status: explicitStatus && explicitStatus >= 500 && explicitStatus < 600 ? explicitStatus : 503,
        code: `provider_outage_${status}`,
        category: 'PROVIDER_OUTAGE',
        message: 'ApexStudy AI is experiencing heavy traffic right now. Please try again in a few seconds, or upgrade for priority access.',
        retryable: true,
        shouldRotateCredential: false,
        sharedOrgExhausted: false,
      };
    }

    return {
      status: status >= 400 && status < 600 ? status : 500,
      code: rawCode || 'provider_error',
      category: 'UNKNOWN',
      message:
        rawMsg && !/groq/i.test(rawMsg)
          ? rawMsg
          : 'ApexStudy AI ran into a temporary hiccup. Please try again in a few seconds.',
      retryable: status >= 500,
      shouldRotateCredential: false,
      sharedOrgExhausted: false,
    };
  }

  private async parseHttpError(response: Response): Promise<NormalizedProviderError> {
    const rateLimit = parseGroqRateLimitHeaders(response.headers);
    let rawText = '';
    try {
      rawText = await response.text();
    } catch {
      rawText = '';
    }

    let message = `AI service error (${response.status})`;
    let code = `http_${response.status}`;
    try {
      const parsed = JSON.parse(rawText) as {
        error?: { message?: string; code?: string; type?: string } | string;
      };
      if (parsed.error && typeof parsed.error === 'object') {
        message = parsed.error.message || message;
        code = parsed.error.code || parsed.error.type || code;
      } else if (typeof parsed.error === 'string') {
        message = parsed.error;
      }
    } catch {
      if (rawText.trim()) message = rawText.trim().slice(0, 300);
    }

    return this.handleProviderError({
      status: response.status,
      code,
      message,
      rateLimit,
      retryAfterMs: rateLimit?.retryAfterMs,
    });
  }

  private resolveTargetPool(studentPlan?: StudentPlan): CredentialPool {
    const isPaidStudent = studentPlan === 'pro' || studentPlan === 'plus';
    // Direct Paid routing: Pro & Plus go straight to GROQ_PAID_API_KEY whenever configured.
    // Free users ALWAYS stay strictly on the 'free' pool and can never touch paid keys.
    if (isPaidStudent && this.credentialManager.hasPaidCredentials()) {
      return 'paid';
    }
    return 'free';
  }

  async generateResponse(request: AIProviderGenerateRequest): Promise<AIProviderGenerateResponse> {
    const requestId = request.requestId || `req-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const { model, hasImage } = await this.resolveModelForInput(request);
    const targetPool = this.resolveTargetPool(request.studentPlan);

    if (this.healthManager.isCircuitOpen(this.name)) {
      const err = this.handleProviderError({
        status: 503,
        code: 'circuit_open',
        category: 'PROVIDER_OUTAGE',
        message: 'ApexStudy AI is experiencing heavy traffic right now. Please try again in a few seconds, or upgrade for priority access.',
        retryable: true,
      });
      throw Object.assign(new Error(err.message), err);
    }

    const triedCredentialIds = new Set<string>();
    const totalCreds = this.credentialManager.getCount(targetPool);
    // Cap per-request failover hops so a 30+ key pool rotates rapidly across keys
    // without risking serverless timeout before Gemini failover triggers for paid users.
    const maxAttempts = Math.min(
      Math.max(1 + GROQ_CONFIG.maxRetriesBeforeFirstToken, Math.min(totalCreds, 8)),
      8
    );
    let lastError: NormalizedProviderError | null = null;
    let retryCount = 0;
    let outageFailures = 0;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const startedAt = Date.now();
      const selection = this.credentialManager.selectCredential(triedCredentialIds, Date.now(), model, targetPool);
      if (!selection.credential) {
        lastError = this.handleProviderError({
          status:
            selection.unavailableCategory === 'MISSING_CONFIG'
              ? 400
              : selection.unavailableCategory === 'AUTH_ERROR'
                ? 401
                : selection.unavailableCategory === 'RATE_LIMIT'
                  ? 429
                  : 503,
          code: (selection.unavailableCategory || 'PROVIDER_OUTAGE').toLowerCase(),
          category: selection.unavailableCategory || 'PROVIDER_OUTAGE',
          message: selection.reasonIfUnavailable || 'No eligible Groq credential available.',
          retryable: selection.unavailableCategory !== 'MISSING_CONFIG' && selection.unavailableCategory !== 'AUTH_ERROR',
          retryAfterMs: selection.earliestCooldownUntil ? Math.max(0, selection.earliestCooldownUntil - Date.now()) : undefined,
        });
        break;
      }

      const cred = selection.credential;
      triedCredentialIds.add(cred.id);

      try {
        const body: Record<string, unknown> = {
          model,
          messages: toGroqMessages(request.instructions, request.input, hasImage),
        };
        if (model.includes('gpt-oss')) {
          body.reasoning_effort = request.reasoningEffort || 'medium';
          body.reasoning_format = 'hidden';
        }
        if (request.maxOutputTokens) {
          body.max_completion_tokens = request.maxOutputTokens;
        }
        if (typeof request.temperature === 'number' && Number.isFinite(request.temperature)) {
          body.temperature = request.temperature;
        }
        if (request.jsonSchema) {
          body.response_format = {
            type: 'json_schema',
            json_schema: {
              name: request.jsonSchema.name,
              strict: request.jsonSchema.strict ?? true,
              schema: request.jsonSchema.schema,
            },
          };
        }

        const timeoutCtrl = new AbortController();
        const timer = setTimeout(() => timeoutCtrl.abort(), GROQ_CONFIG.requestTimeoutMs);
        const signal = request.signal
          ? AbortSignal.any([request.signal, timeoutCtrl.signal])
          : timeoutCtrl.signal;

        let res: Response;
        try {
          res = await fetch(`${GROQ_CONFIG.baseUrl}/chat/completions`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${cred.secret}`,
            },
            body: JSON.stringify(body),
            signal,
          });
        } finally {
          clearTimeout(timer);
        }

        const rateLimit = parseGroqRateLimitHeaders(res.headers);

        if (!res.ok) {
          const parsedErr = await this.parseHttpError(res);
          const isTpmRequestTooLarge = parsedErr.code === 'tpm_limit_exceeded';

          // Do not poison healthy credentials when a single prompt simply exceeds this model's TPM ceiling
          if (!isTpmRequestTooLarge) {
            this.credentialManager.recordFailure(cred.id, {
              category: parsedErr.category,
              code: parsedErr.code,
              retryAfterMs: parsedErr.retryAfterMs,
              rateLimit: parsedErr.rateLimit,
              sharedOrgExhausted: parsedErr.sharedOrgExhausted,
              model,
            });
            this.healthManager.recordFailure(this.name, {
              category: parsedErr.category,
              latencyMs: Date.now() - startedAt,
            });
          }
          lastError = parsedErr;

          if (isTpmRequestTooLarge) {
            break;
          }

          const hasUnusedCred = triedCredentialIds.size < this.credentialManager.getCount(targetPool);
          const isKeySpecificFailure =
            parsedErr.category === 'RATE_LIMIT' ||
            parsedErr.category === 'QUOTA_EXHAUSTED' ||
            parsedErr.category === 'AUTH_ERROR' ||
            parsedErr.category === 'PERMISSION_ERROR';

          if (parsedErr.category === 'PROVIDER_OUTAGE' || parsedErr.category === 'NETWORK_TIMEOUT') {
            outageFailures += 1;
            if (outageFailures >= 2) {
              break;
            }
          }

          const shouldRotate = (parsedErr.retryable || isKeySpecificFailure) && (hasUnusedCred || parsedErr.retryable);
          if (!shouldRotate || attempt === maxAttempts - 1) {
            break;
          }

          retryCount += 1;
          if (isKeySpecificFailure && hasUnusedCred) {
            // Immediate zero-delay rotation to next healthy API key in pool
            continue;
          }
          const delayMs = computeJitterBackoffMs(attempt, parsedErr.retryAfterMs);
          await sleep(delayMs, request.signal);
          continue;
        }

        const data = (await res.json()) as {
          id?: string;
          choices?: Array<{ message?: { content?: string } }>;
          usage?: unknown;
        };
        const text = data.choices?.[0]?.message?.content || '';
        const usage = this.countUsage(data.usage, model, cred.id);
        const durationMs = Date.now() - startedAt;

        this.credentialManager.recordSuccess(cred.id, rateLimit, model);
        this.healthManager.recordSuccess(this.name, {
          latencyMs: durationMs,
          inputTokens: usage?.inputTokens,
          outputTokens: usage?.outputTokens,
          costUsd: usage?.estimatedCostUsd,
        });
        this.usageTracker.record({
          requestId,
          idempotencyKey: request.idempotencyKey,
          studentId: request.studentId,
          studentPlan: request.studentPlan,
          workspaceId: request.workspaceId,
          provider: this.name,
          model,
          credentialId: cred.id,
          endpointTag: request.endpointTag,
          inputTokens: usage?.inputTokens ?? 0,
          outputTokens: usage?.outputTokens ?? 0,
          totalTokens: usage?.totalTokens ?? 0,
          durationMs,
          status: 'completed',
          retryCount,
        });

        return {
          text,
          usage,
          responseId: data.id,
          provider: this.name,
          model,
          credentialId: cred.id,
          retryCount,
        };
      } catch (err) {
        const normalized = this.handleProviderError(err);
        const durationMs = Date.now() - startedAt;
        this.credentialManager.recordFailure(cred.id, {
          category: normalized.category,
          code: normalized.code,
          model,
        });
        this.healthManager.recordFailure(this.name, {
          category: normalized.category,
          latencyMs: durationMs,
        });
        lastError = normalized;

        if (!normalized.retryable || attempt === maxAttempts - 1 || normalized.category === 'ABORTED') {
          break;
        }
        retryCount += 1;
        await sleep(computeJitterBackoffMs(attempt), request.signal);
      }
    }

    const finalErr =
      lastError ||
      this.handleProviderError({ status: 500, code: 'provider_error', message: 'Groq generation failed.' });

    const lastCredentialId = Array.from(triedCredentialIds).pop() || 'none';
    throw Object.assign(new Error(finalErr.message), finalErr, {
      provider: this.name,
      model,
      credentialId: lastCredentialId,
      retryCount,
    });
  }

  async streamResponse(
    request: AIProviderStreamRequest,
    callbacks: AIProviderStreamCallbacks
  ): Promise<{
    fullText: string;
    usage: AIUsageMetrics | null;
    completed: boolean;
    provider: string;
    model: string;
    credentialId: string;
    retryCount: number;
  }> {
    const requestId = request.requestId || `req-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const { model, hasImage } = await this.resolveModelForInput(request);
    const targetPool = this.resolveTargetPool(request.studentPlan);

    if (this.healthManager.isCircuitOpen(this.name)) {
      const err = this.handleProviderError({
        status: 503,
        code: 'circuit_open',
        category: 'PROVIDER_OUTAGE',
        message: 'ApexStudy AI is experiencing heavy traffic right now. Please try again in a few seconds, or upgrade for priority access.',
        retryable: true,
      });
      throw Object.assign(new Error(err.message), err);
    }

    const triedCredentialIds = new Set<string>();
    const totalCreds = this.credentialManager.getCount(targetPool);
    const maxAttempts = Math.min(
      Math.max(1 + GROQ_CONFIG.maxRetriesBeforeFirstToken, Math.min(totalCreds, 8)),
      8
    );
    let retryCount = 0;
    let outageFailures = 0;
    let lastError: NormalizedProviderError | null = null;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const startedAt = Date.now();
      const selection = this.credentialManager.selectCredential(triedCredentialIds, Date.now(), model, targetPool);
      if (!selection.credential) {
        lastError = this.handleProviderError({
          status:
            selection.unavailableCategory === 'MISSING_CONFIG'
              ? 400
              : selection.unavailableCategory === 'AUTH_ERROR'
                ? 401
                : selection.unavailableCategory === 'RATE_LIMIT'
                  ? 429
                  : 503,
          code: (selection.unavailableCategory || 'PROVIDER_OUTAGE').toLowerCase(),
          category: selection.unavailableCategory || 'PROVIDER_OUTAGE',
          message:
            selection.reasonIfUnavailable ||
            'ApexStudy AI is experiencing high traffic right now. Please try again in a few seconds, or upgrade for priority access.',
          retryable: selection.unavailableCategory !== 'MISSING_CONFIG' && selection.unavailableCategory !== 'AUTH_ERROR',
          retryAfterMs: selection.earliestCooldownUntil ? Math.max(0, selection.earliestCooldownUntil - Date.now()) : undefined,
        });
        break;
      }

      const cred = selection.credential;
      triedCredentialIds.add(cred.id);

      let emittedFirstToken = false;
      let fullText = '';
      let usage: AIUsageMetrics | null = null;
      let completed = false;

      try {
        callbacks.onAttemptMeta?.({
          provider: this.name,
          model,
          credentialId: cred.id,
          retryCount,
        });

        const body: Record<string, unknown> = {
          model,
          messages: toGroqMessages(request.instructions, request.input, hasImage),
          stream: true,
          stream_options: { include_usage: true },
        };
        if (model.includes('gpt-oss')) {
          body.reasoning_effort = request.reasoningEffort || 'medium';
          body.reasoning_format = 'hidden';
        }
        if (request.maxOutputTokens) {
          body.max_completion_tokens = request.maxOutputTokens;
        }

        const res = await fetch(`${GROQ_CONFIG.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'text/event-stream',
            Authorization: `Bearer ${cred.secret}`,
          },
          body: JSON.stringify(body),
          signal: request.signal,
        });

        const rateLimit = parseGroqRateLimitHeaders(res.headers);

        if (!res.ok) {
          const parsedErr = await this.parseHttpError(res);
          const isTpmRequestTooLarge = parsedErr.code === 'tpm_limit_exceeded';

          // Do not poison healthy credentials when a single prompt simply exceeds this model's TPM ceiling
          if (!isTpmRequestTooLarge) {
            this.credentialManager.recordFailure(cred.id, {
              category: parsedErr.category,
              code: parsedErr.code,
              retryAfterMs: parsedErr.retryAfterMs,
              rateLimit: parsedErr.rateLimit,
              sharedOrgExhausted: parsedErr.sharedOrgExhausted,
              model,
            });
            this.healthManager.recordFailure(this.name, {
              category: parsedErr.category,
              latencyMs: Date.now() - startedAt,
            });
          }
          lastError = parsedErr;

          if (isTpmRequestTooLarge) {
            break;
          }

          const hasUnusedCred = triedCredentialIds.size < this.credentialManager.getCount(targetPool);
          const isKeySpecificFailure =
            parsedErr.category === 'RATE_LIMIT' ||
            parsedErr.category === 'QUOTA_EXHAUSTED' ||
            parsedErr.category === 'AUTH_ERROR' ||
            parsedErr.category === 'PERMISSION_ERROR';

          if (parsedErr.category === 'PROVIDER_OUTAGE' || parsedErr.category === 'NETWORK_TIMEOUT') {
            outageFailures += 1;
            if (outageFailures >= 2) {
              break;
            }
          }

          const shouldRotate = (parsedErr.retryable || isKeySpecificFailure) && (hasUnusedCred || parsedErr.retryable);
          if (!shouldRotate || attempt === maxAttempts - 1) {
            break;
          }

          retryCount += 1;
          if (isKeySpecificFailure && hasUnusedCred) {
            // Immediate zero-delay rotation to next healthy API key in pool
            continue;
          }
          await sleep(computeJitterBackoffMs(attempt, parsedErr.retryAfterMs), request.signal);
          continue;
        }

        if (!res.body) {
          throw Object.assign(new Error('ApexStudy AI stream was interrupted. Please try again.'), {
            status: 502,
            code: 'incomplete_stream',
            category: 'INCOMPLETE_STREAM',
            retryable: true,
          });
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        const processFrame = (frame: string) => {
          const lines = frame.split('\n');
          const dataLines: string[] = [];
          for (const line of lines) {
            if (line.startsWith('data:')) {
              dataLines.push(line.slice(5).trim());
            }
          }
          if (dataLines.length === 0) return;

          const rawData = dataLines.join('\n');
          if (rawData === '[DONE]') {
            completed = true;
            return;
          }

          let parsed: Record<string, unknown>;
          try {
            parsed = JSON.parse(rawData) as Record<string, unknown>;
          } catch {
            return;
          }

          if (parsed.error && typeof parsed.error === 'object') {
            const errObj = parsed.error as { message?: string; code?: string };
            throw Object.assign(new Error(errObj.message || 'ApexStudy AI stream was interrupted.'), {
              status: 502,
              code: errObj.code || 'stream_error',
            });
          }

          // Capture usage from Groq final usage chunk (stream_options.include_usage)
          const rawUsage = parsed.usage ?? (parsed.x_groq as Record<string, unknown> | undefined)?.usage;
          if (rawUsage) {
            usage = this.countUsage(rawUsage, model, cred.id);
            if (usage) {
              callbacks.onUsage?.(usage);
            }
          }

          const choices = parsed.choices as Array<{ delta?: { content?: string }; finish_reason?: string | null }> | undefined;
          const choice = choices?.[0];
          const deltaContent = choice?.delta?.content;
          if (typeof deltaContent === 'string' && deltaContent.length > 0) {
            emittedFirstToken = true;
            fullText += deltaContent;
            callbacks.onDelta(deltaContent);
          }

          let hitLengthLimit = false;
          if (choice?.finish_reason === 'stop') {
            completed = true;
          } else if (choice?.finish_reason === 'length') {
            hitLengthLimit = true;
            completed = false;
          }
          if (hitLengthLimit) {
            throw Object.assign(new Error('Response reached output token limit before finishing.'), {
              status: 502,
              code: 'incomplete_stream',
              category: 'INCOMPLETE_STREAM',
              retryable: false,
            });
          }
        };

        while (true) {
          if (request.signal?.aborted) break;
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
          let boundary = buffer.indexOf('\n\n');
          while (boundary !== -1) {
            const frame = buffer.slice(0, boundary);
            buffer = buffer.slice(boundary + 2);
            if (frame.trim()) {
              processFrame(frame);
            }
            boundary = buffer.indexOf('\n\n');
          }
        }

        if (!request.signal?.aborted && buffer.trim()) {
          processFrame(buffer);
        }

        if (!request.signal?.aborted && !completed) {
          throw Object.assign(new Error('Stream ended before completion.'), {
            status: 502,
            code: 'incomplete_stream',
            category: 'INCOMPLETE_STREAM',
            retryable: !emittedFirstToken,
          });
        }

        const finalUsage = usage as AIUsageMetrics | null;
        const durationMs = Date.now() - startedAt;
        this.credentialManager.recordSuccess(cred.id, rateLimit, model);
        this.healthManager.recordSuccess(this.name, {
          latencyMs: durationMs,
          inputTokens: finalUsage?.inputTokens,
          outputTokens: finalUsage?.outputTokens,
          costUsd: finalUsage?.estimatedCostUsd,
        });
        this.usageTracker.record({
          requestId,
          idempotencyKey: request.idempotencyKey,
          studentId: request.studentId,
          studentPlan: request.studentPlan,
          workspaceId: request.workspaceId,
          provider: this.name,
          model,
          credentialId: cred.id,
          endpointTag: request.endpointTag,
          inputTokens: finalUsage?.inputTokens ?? 0,
          outputTokens: finalUsage?.outputTokens ?? 0,
          totalTokens: finalUsage?.totalTokens ?? 0,
          durationMs,
          status: request.signal?.aborted ? 'aborted' : 'completed',
          retryCount,
        });

        return {
          fullText,
          usage: finalUsage,
          completed: !request.signal?.aborted && completed,
          provider: this.name,
          model,
          credentialId: cred.id,
          retryCount,
        };
      } catch (err) {
        const normalized = this.handleProviderError(err);
        const durationMs = Date.now() - startedAt;

        this.credentialManager.recordFailure(cred.id, {
          category: normalized.category,
          code: normalized.code,
          model,
        });
        this.healthManager.recordFailure(this.name, {
          category: normalized.category,
          latencyMs: durationMs,
        });

        // CRITICAL STREAMING CONTINUITY RULE:
        // Never silently retry/restart after emitting the first token to avoid duplicating text!
        if (emittedFirstToken || normalized.category === 'ABORTED') {
          const partialUsage = usage as AIUsageMetrics | null;
          this.usageTracker.record({
            requestId,
            idempotencyKey: request.idempotencyKey,
            studentId: request.studentId,
            studentPlan: request.studentPlan,
            workspaceId: request.workspaceId,
            provider: this.name,
            model,
            credentialId: cred.id,
            endpointTag: request.endpointTag,
            inputTokens: partialUsage?.inputTokens ?? 0,
            outputTokens: partialUsage?.outputTokens ?? 0,
            totalTokens: partialUsage?.totalTokens ?? 0,
            durationMs,
            status: normalized.category === 'ABORTED' ? 'aborted' : 'partial',
            retryCount,
            errorCode: normalized.code,
          });
          throw Object.assign(new Error(normalized.message), normalized, {
            afterFirstToken: emittedFirstToken,
            partialText: fullText,
          });
        }

        lastError = normalized;
        if (!normalized.retryable || attempt === maxAttempts - 1) {
          break;
        }
        retryCount += 1;
        await sleep(computeJitterBackoffMs(attempt), request.signal);
      }
    }

    const finalErr =
      lastError ||
      this.handleProviderError({
        status: 503,
        code: 'provider_error',
        message: 'ApexStudy AI is experiencing high traffic right now. Please try again in a few seconds, or upgrade for priority access.',
      });

    const lastCredentialId = Array.from(triedCredentialIds).pop() || 'none';
    throw Object.assign(new Error(finalErr.message), finalErr, {
      afterFirstToken: false,
      provider: this.name,
      model,
      credentialId: lastCredentialId,
      retryCount,
    });
  }

  async transcribeAudio(params: {
    audioBase64: string;
    mimeType: string;
    filename?: string;
    language?: string;
    requestId?: string;
    studentId?: string;
    studentPlan?: 'free' | 'pro' | 'plus';
    workspaceId?: string;
  }): Promise<{ text: string; provider: string; model: string; credentialId: string }> {
    const requestId = params.requestId || `stt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const model = GROQ_CONFIG.whisperModel;
    const cleanMime = (params.mimeType || 'audio/webm').split(';')[0].trim() || 'audio/webm';
    const ext =
      cleanMime.includes('wav')
        ? 'wav'
        : cleanMime.includes('mp4') || cleanMime.includes('m4a')
          ? 'm4a'
          : cleanMime.includes('ogg')
            ? 'ogg'
            : cleanMime.includes('mpeg') || cleanMime.includes('mp3')
              ? 'mp3'
              : 'webm';
    const filename = params.filename || `dictation.${ext}`;
    const audioBuffer = Buffer.from(params.audioBase64, 'base64');

    if (audioBuffer.byteLength < 64) {
      throw Object.assign(new Error('Audio recording was empty or too short.'), {
        status: 400,
        code: 'empty_audio',
        category: 'UNKNOWN',
        retryable: false,
      });
    }

    const targetPool = this.resolveTargetPool(params.studentPlan);
    const triedCredentialIds = new Set<string>();
    const maxAttempts = Math.min(Math.max(2, this.credentialManager.getCount(targetPool)), 6);
    let lastError: NormalizedProviderError | null = null;
    let retryCount = 0;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const startedAt = Date.now();
      const selection = this.credentialManager.selectCredential(triedCredentialIds, Date.now(), model, targetPool);
      if (!selection.credential) {
        lastError = this.handleProviderError({
          status: selection.unavailableCategory === 'RATE_LIMIT' ? 429 : 503,
          code: (selection.unavailableCategory || 'PROVIDER_OUTAGE').toLowerCase(),
          category: selection.unavailableCategory || 'PROVIDER_OUTAGE',
          message:
            selection.reasonIfUnavailable ||
            'Voice transcription is experiencing high traffic right now. Please try again in a few seconds.',
          retryable: false,
        });
        break;
      }

      const cred = selection.credential;
      triedCredentialIds.add(cred.id);

      try {
        const form = new FormData();
        form.append('file', new Blob([audioBuffer], { type: cleanMime }), filename);
        form.append('model', model);
        form.append('response_format', 'json');
        if (params.language) {
          form.append('language', params.language);
        }

        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 15_000);
        let res: Response;
        try {
          res = await fetch(`${GROQ_CONFIG.baseUrl}/audio/transcriptions`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${cred.secret}`,
            },
            body: form,
            signal: ctrl.signal,
          });
        } finally {
          clearTimeout(timer);
        }

        if (!res.ok) {
          const parsedErr = await this.parseHttpError(res);
          this.credentialManager.recordFailure(cred.id, {
            category: parsedErr.category,
            code: parsedErr.code,
            retryAfterMs: parsedErr.retryAfterMs,
            rateLimit: parsedErr.rateLimit,
            sharedOrgExhausted: parsedErr.sharedOrgExhausted,
          });
          lastError = parsedErr;
          const isKeySpecificFailure =
            parsedErr.category === 'RATE_LIMIT' ||
            parsedErr.category === 'QUOTA_EXHAUSTED' ||
            parsedErr.category === 'AUTH_ERROR' ||
            parsedErr.category === 'PERMISSION_ERROR';
          const canRotate = (parsedErr.retryable || isKeySpecificFailure) && attempt < maxAttempts - 1;
          if (!canRotate) break;
          retryCount += 1;
          continue;
        }

        const data = (await res.json()) as { text?: string };
        const durationMs = Date.now() - startedAt;
        this.credentialManager.recordSuccess(cred.id);
        this.usageTracker.record({
          requestId,
          studentId: params.studentId,
          studentPlan: params.studentPlan,
          workspaceId: params.workspaceId,
          provider: this.name,
          model,
          credentialId: cred.id,
          endpointTag: 'audio.transcribe',
          inputTokens: 0,
          outputTokens: 0,
          totalTokens: 0,
          durationMs,
          status: 'completed',
          retryCount,
        });

        return {
          text: String(data.text || '').trim(),
          provider: this.name,
          model,
          credentialId: cred.id,
        };
      } catch (err) {
        const normalized = this.handleProviderError(err);
        lastError = normalized;
        if (!normalized.retryable || attempt === maxAttempts - 1) break;
        retryCount += 1;
      }
    }

    const finalErr =
      lastError ||
      this.handleProviderError({ status: 500, code: 'transcribe_failed', message: 'Audio transcription failed.' });
    throw Object.assign(new Error(finalErr.message), finalErr);
  }
}
