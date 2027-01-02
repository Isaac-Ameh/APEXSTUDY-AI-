import { CEREBRAS_CONFIG, loadCerebrasApiKeysFromEnv } from './config.js';
import {
  AIMessageInput,
  AIProvider,
  AIProviderGenerateRequest,
  AIProviderGenerateResponse,
  AIProviderStreamCallbacks,
  AIProviderStreamRequest,
  AIUsageMetrics,
  ErrorCategory,
  NormalizedProviderError,
} from './types.js';
import { calculateEstimatedCostUsd, UsageTracker } from './usageTracker.js';

function sanitizeSecrets(raw: string): string {
  return raw.replace(/\b(csk-|gsk_|xai-|sk-|AIza)[A-Za-z0-9_-]{8,}\b/g, '[REDACTED_KEY]');
}

function hasImageContent(input: string | AIMessageInput[]): boolean {
  if (typeof input === 'string') return false;
  return input.some((m) => Array.isArray(m.content) && m.content.some((p) => p.type === 'input_image'));
}

function hasFileContent(input: string | AIMessageInput[]): boolean {
  if (typeof input === 'string') return false;
  return input.some((m) => Array.isArray(m.content) && m.content.some((p) => p.type === 'input_file'));
}

function prependSystemHint(
  messages: Array<Record<string, unknown>>,
  hint: string
): Array<Record<string, unknown>> {
  if (messages.length > 0 && messages[0].role === 'system' && typeof messages[0].content === 'string') {
    return [
      { ...messages[0], content: `${messages[0].content}\n\n${hint}` },
      ...messages.slice(1),
    ];
  }
  return [{ role: 'system', content: hint }, ...messages];
}

function normalizeImageDataUrl(url: string): string {
  return url.replace(/^data:image\/jpg;/i, 'data:image/jpeg;');
}

function toCerebrasMessages(
  instructions: string | undefined,
  input: string | AIMessageInput[],
  includeImages: boolean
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
          parts.push({ type: 'image_url', image_url: { url: normalizeImageDataUrl(p.imageUrl) } });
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

function createAbortControllerWithTimeout(
  timeoutMs: number,
  externalSignal?: AbortSignal
): { controller: AbortController; cleanup: () => void; wasTimedOut: () => boolean } {
  const controller = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  return {
    controller,
    wasTimedOut: () => timedOut,
    cleanup: () => {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    },
  };
}

export class CerebrasProvider implements AIProvider {
  readonly name = 'cerebras';
  readonly defaultModel = CEREBRAS_CONFIG.primaryModel;

  private readonly keys: Array<{ id: string; secret: string }>;
  private keyCursor = 0;
  private primaryRateLimitedUntil = 0;

  constructor(private readonly usageTracker: UsageTracker) {
    this.keys = loadCerebrasApiKeysFromEnv();
  }

  getKeyCount(): number {
    return this.keys.length;
  }

  private pickKey(): { id: string; secret: string } {
    if (this.keys.length === 0) {
      throw Object.assign(
        new Error('CEREBRAS_API_KEY is not configured on the server.'),
        { status: 400, code: 'missing_api_key', category: 'MISSING_CONFIG', retryable: false }
      );
    }
    const chosen = this.keys[this.keyCursor % this.keys.length];
    this.keyCursor = (this.keyCursor + 1) % this.keys.length;
    return chosen;
  }

  /**
   * Smart Cerebras model sequence:
   * - Images / scanned PDF pages -> qwen-3.8-27b (native vision up to 10 images + 450 RPM)
   * - Text turns -> gpt-oss-120b first (lowest cost: $0.35/$0.75 per 1M), with automatic
   *   instant overflow to qwen-3.8-27b (450 RPM!) whenever gpt-oss-120b hits its 5 RPM limit.
   */
  private resolveCandidateModels(input: string | AIMessageInput[], explicitModel?: string): {
    models: string[];
    includeImages: boolean;
  } {
    if (hasFileContent(input)) {
      throw Object.assign(
        new Error('Raw document uploads require Gemini multimodal extraction.'),
        { status: 400, code: 'unsupported_modality', category: 'UNSUPPORTED_MODALITY', retryable: false }
      );
    }

    const hasImages = hasImageContent(input);
    if (hasImages) {
      return { models: [CEREBRAS_CONFIG.visionModel], includeImages: true };
    }

    if (explicitModel && !explicitModel.includes('/')) {
      return { models: [explicitModel], includeImages: false };
    }

    const primary = CEREBRAS_CONFIG.primaryModel;
    const overflow = CEREBRAS_CONFIG.overflowModel;
    if (primary === overflow) {
      return { models: [primary], includeImages: false };
    }

    // If gpt-oss-120b just hit its 5 RPM burst ceiling, jump straight to qwen-3.8-27b (450 RPM)
    if (Date.now() < this.primaryRateLimitedUntil) {
      return { models: [overflow, primary], includeImages: false };
    }

    return { models: [primary, overflow], includeImages: false };
  }

  countUsage(rawUsage: unknown, model = this.defaultModel, credentialId?: string): AIUsageMetrics | null {
    if (!rawUsage || typeof rawUsage !== 'object') return null;
    const u = rawUsage as Record<string, unknown>;
    const inputTokens = Number(u.prompt_tokens ?? u.input_tokens ?? 0);
    const outputTokens = Number(u.completion_tokens ?? u.output_tokens ?? 0);
    const totalTokens = Number(u.total_tokens ?? inputTokens + outputTokens);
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
      retryable?: boolean;
    };

    if (anyErr?.category && typeof anyErr?.status === 'number') {
      return {
        status: anyErr.status,
        code: anyErr.code || anyErr.category.toLowerCase(),
        category: anyErr.category,
        message: sanitizeSecrets(anyErr.message || 'Cerebras provider error'),
        retryable: Boolean(anyErr.retryable),
        shouldRotateCredential: false,
        sharedOrgExhausted: false,
      };
    }

    const status = typeof anyErr?.status === 'number' ? anyErr.status : 500;
    const rawMsg = sanitizeSecrets(
      err instanceof Error ? err.message : typeof anyErr?.message === 'string' ? anyErr.message : String(err)
    );
    const lower = rawMsg.toLowerCase();

    if (status === 401 || lower.includes('invalid api key') || lower.includes('unauthorized')) {
      return {
        status: 401,
        code: 'cerebras_auth_error',
        category: 'AUTH_ERROR',
        message: 'Cerebras API key is invalid or unauthorized.',
        retryable: false,
        shouldRotateCredential: true,
        sharedOrgExhausted: false,
      };
    }

    if (status === 402 || lower.includes('insufficient') || lower.includes('credit') || lower.includes('quota')) {
      return {
        status: 402,
        code: 'cerebras_quota_exhausted',
        category: 'QUOTA_EXHAUSTED',
        message: 'Cerebras balance or quota exhausted.',
        retryable: false,
        shouldRotateCredential: true,
        sharedOrgExhausted: true,
      };
    }

    if (status === 429 || lower.includes('rate limit') || lower.includes('too many requests')) {
      return {
        status: 429,
        code: 'cerebras_rate_limit',
        category: 'RATE_LIMIT',
        message: 'Cerebras model rate limit reached.',
        retryable: true,
        shouldRotateCredential: true,
        sharedOrgExhausted: false,
      };
    }

    if (status === 404 || lower.includes('model_not_found') || lower.includes('does not exist')) {
      return {
        status: 404,
        code: 'cerebras_invalid_model',
        category: 'INVALID_MODEL',
        message: rawMsg || 'Requested Cerebras model is unavailable.',
        retryable: false,
        shouldRotateCredential: false,
        sharedOrgExhausted: false,
      };
    }

    if (status >= 500 || lower.includes('timeout') || lower.includes('econnreset') || lower.includes('fetch failed')) {
      return {
        status: status >= 500 ? status : 503,
        code: 'cerebras_provider_outage',
        category: 'PROVIDER_OUTAGE',
        message: 'Cerebras service is temporarily unavailable.',
        retryable: true,
        shouldRotateCredential: false,
        sharedOrgExhausted: false,
      };
    }

    return {
      status,
      code: anyErr?.code || 'cerebras_error',
      category: 'UNKNOWN',
      message: rawMsg || 'Cerebras request failed.',
      retryable: false,
      shouldRotateCredential: false,
      sharedOrgExhausted: false,
    };
  }

  private async executeChatCompletion(params: {
    apiKey: string;
    model: string;
    messages: Array<Record<string, unknown>>;
    maxTokens?: number;
    temperature?: number;
    reasoningEffort?: 'none' | 'low' | 'medium' | 'high';
    jsonSchema?: AIProviderGenerateRequest['jsonSchema'];
    responseFormatMode?: 'json_schema' | 'json_object' | 'none';
    signal?: AbortSignal;
  }): Promise<{ text: string; usage: unknown; responseId?: string }> {
    const body: Record<string, unknown> = {
      model: params.model,
      messages: params.messages,
      stream: false,
      temperature: typeof params.temperature === 'number' ? params.temperature : params.jsonSchema ? 0.2 : 0.4,
    };

    if (params.reasoningEffort && params.model.toLowerCase().includes('qwen')) {
      body.reasoning_effort = params.reasoningEffort;
    }

    if (params.maxTokens && params.maxTokens > 0) {
      body.max_completion_tokens = params.maxTokens;
    }

    const formatMode = params.responseFormatMode ?? (params.jsonSchema ? 'json_schema' : 'none');
    if (params.jsonSchema && formatMode !== 'none') {
      if (formatMode === 'json_object') {
        body.response_format = { type: 'json_object' };
      } else {
        body.response_format = {
          type: 'json_schema',
          json_schema: {
            name: params.jsonSchema.name,
            strict: params.jsonSchema.strict ?? true,
            schema: params.jsonSchema.schema,
          },
        };
      }
    }

    const { controller, cleanup, wasTimedOut } = createAbortControllerWithTimeout(
      CEREBRAS_CONFIG.requestTimeoutMs,
      params.signal
    );

    try {
      const response = await fetch(`${CEREBRAS_CONFIG.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${params.apiKey}`,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      const payload = (await response.json().catch(() => null)) as {
        id?: string;
        choices?: Array<{ message?: { content?: string | null } }>;
        usage?: unknown;
        error?: { message?: string; code?: string; type?: string };
      } | null;

      if (!response.ok) {
        const errMsg = payload?.error?.message || `Cerebras HTTP ${response.status}`;
        throw Object.assign(new Error(sanitizeSecrets(errMsg)), {
          status: response.status,
          code: payload?.error?.code || payload?.error?.type || `http_${response.status}`,
        });
      }

      const text = String(payload?.choices?.[0]?.message?.content || '').trim();
      if (!text) {
        throw Object.assign(new Error('Cerebras returned an empty response.'), {
          status: 502,
          code: 'empty_response',
        });
      }

      return {
        text,
        usage: payload?.usage,
        responseId: payload?.id,
      };
    } catch (err) {
      if (wasTimedOut()) {
        throw Object.assign(new Error('Cerebras request timed out.'), {
          status: 504,
          code: 'network_timeout',
          category: 'NETWORK_TIMEOUT' as ErrorCategory,
          retryable: true,
        });
      }
      throw err;
    } finally {
      cleanup();
    }
  }

  async generateResponse(request: AIProviderGenerateRequest): Promise<AIProviderGenerateResponse> {
    const { models, includeImages } = this.resolveCandidateModels(request.input, request.model);
    const messages = toCerebrasMessages(request.instructions, request.input, includeImages);
    const keyRecord = this.pickKey();
    const startedAt = Date.now();
    let lastError: unknown = null;

    // Disable heavy default reasoning on qwen-3.8-27b for fast OCR/extraction; use low for vision grading
    const isMaterialExtraction = (request.endpointTag || '').startsWith('materials.extract');
    const desiredReasoning: 'none' | 'low' | 'medium' | 'high' | undefined =
      isMaterialExtraction
        ? 'none'
        : includeImages
          ? (request.reasoningEffort || 'low')
          : request.reasoningEffort;

    for (let idx = 0; idx < models.length; idx++) {
      const model = models[idx];
      try {
        let result: { text: string; usage: unknown; responseId?: string };
        try {
          result = await this.executeChatCompletion({
            apiKey: keyRecord.secret,
            model,
            messages,
            maxTokens: request.maxOutputTokens,
            temperature: request.temperature,
            reasoningEffort: desiredReasoning,
            jsonSchema: request.jsonSchema,
            responseFormatMode: request.jsonSchema ? 'json_schema' : 'none',
            signal: request.signal,
          });
        } catch (firstErr) {
          const status = (firstErr as { status?: number })?.status;
          const firstMsg = (firstErr instanceof Error ? firstErr.message : '').toLowerCase();
          const dropReasoning = firstMsg.includes('reasoning_effort') || firstMsg.includes('reasoning');

          if (status === 400 || status === 422) {
            if (request.jsonSchema) {
              const schemaHintMessages = prependSystemHint(
                messages,
                `Return ONLY valid JSON (no markdown fences or extra prose) matching this exact JSON schema: ${JSON.stringify(request.jsonSchema.schema)}`
              );
              try {
                result = await this.executeChatCompletion({
                  apiKey: keyRecord.secret,
                  model,
                  messages: schemaHintMessages,
                  maxTokens: request.maxOutputTokens,
                  temperature: request.temperature,
                  reasoningEffort: dropReasoning ? undefined : desiredReasoning,
                  jsonSchema: request.jsonSchema,
                  responseFormatMode: 'json_object',
                  signal: request.signal,
                });
              } catch (secondErr) {
                const secondStatus = (secondErr as { status?: number })?.status;
                if (secondStatus === 400 || secondStatus === 422) {
                  // Final compatibility retry without response_format constraint (some vision endpoints disallow json_object with images)
                  result = await this.executeChatCompletion({
                    apiKey: keyRecord.secret,
                    model,
                    messages: schemaHintMessages,
                    maxTokens: request.maxOutputTokens,
                    temperature: request.temperature,
                    reasoningEffort: undefined,
                    jsonSchema: request.jsonSchema,
                    responseFormatMode: 'none',
                    signal: request.signal,
                  });
                } else {
                  throw secondErr;
                }
              }
            } else if (dropReasoning) {
              result = await this.executeChatCompletion({
                apiKey: keyRecord.secret,
                model,
                messages,
                maxTokens: request.maxOutputTokens,
                temperature: request.temperature,
                reasoningEffort: undefined,
                signal: request.signal,
              });
            } else {
              throw firstErr;
            }
          } else {
            throw firstErr;
          }
        }

        const usage = this.countUsage(result.usage, model, keyRecord.id);
        this.usageTracker.record({
          requestId: request.requestId || `cbr-${Date.now()}`,
          idempotencyKey: request.idempotencyKey,
          studentId: request.studentId,
          studentPlan: request.studentPlan,
          workspaceId: request.workspaceId,
          provider: this.name,
          model,
          credentialId: keyRecord.id,
          endpointTag: request.endpointTag,
          inputTokens: usage?.inputTokens ?? 0,
          outputTokens: usage?.outputTokens ?? 0,
          totalTokens: usage?.totalTokens ?? 0,
          durationMs: Date.now() - startedAt,
          status: 'completed',
          retryCount: idx,
        });

        return {
          text: result.text,
          usage,
          responseId: result.responseId,
          provider: this.name,
          model,
          credentialId: keyRecord.id,
          retryCount: idx,
        };
      } catch (err) {
        lastError = err;
        const normalized = this.handleProviderError(err);

        if (model === CEREBRAS_CONFIG.primaryModel && normalized.category === 'RATE_LIMIT') {
          this.primaryRateLimitedUntil = Date.now() + CEREBRAS_CONFIG.primaryRateLimitCooldownMs;
        }

        // Automatically overflow to qwen-3.8-27b on rate limit, invalid model, or transient 5xx
        const canTryNextModel =
          idx + 1 < models.length &&
          (normalized.category === 'RATE_LIMIT' ||
            normalized.category === 'INVALID_MODEL' ||
            normalized.category === 'PROVIDER_OUTAGE' ||
            normalized.category === 'NETWORK_TIMEOUT');

        if (canTryNextModel) {
          console.info(
            `[Cerebras] ${model} hit ${normalized.category}; overflowing seamlessly to ${models[idx + 1]}`
          );
          continue;
        }
        throw Object.assign(err instanceof Error ? err : new Error(normalized.message), {
          ...normalized,
          provider: this.name,
          model,
          credentialId: keyRecord.id,
          retryCount: idx,
        });
      }
    }

    throw lastError || new Error('Cerebras generation failed.');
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
    const { models, includeImages } = this.resolveCandidateModels(request.input, request.model);
    const messages = toCerebrasMessages(request.instructions, request.input, includeImages);
    const keyRecord = this.pickKey();
    const startedAt = Date.now();
    let lastError: unknown = null;

    for (let idx = 0; idx < models.length; idx++) {
      const model = models[idx];
      let emittedToken = false;
      let fullText = '';
      let rawUsage: unknown = null;

      const { controller, cleanup, wasTimedOut } = createAbortControllerWithTimeout(
        CEREBRAS_CONFIG.requestTimeoutMs,
        request.signal
      );

      try {
        callbacks.onAttemptMeta?.({
          provider: this.name,
          model,
          credentialId: keyRecord.id,
          retryCount: idx,
        });

        const body: Record<string, unknown> = {
          model,
          messages,
          stream: true,
          stream_options: { include_usage: true },
          temperature: 0.45,
        };
        if (includeImages && model.toLowerCase().includes('qwen')) {
          body.reasoning_effort = request.reasoningEffort || 'low';
        }
        if (request.maxOutputTokens && request.maxOutputTokens > 0) {
          body.max_completion_tokens = request.maxOutputTokens;
        }

        const response = await fetch(`${CEREBRAS_CONFIG.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${keyRecord.secret}`,
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        });

        if (!response.ok || !response.body) {
          const errJson = (await response.json().catch(() => null)) as {
            error?: { message?: string; code?: string; type?: string };
          } | null;
          const errMsg = errJson?.error?.message || `Cerebras stream HTTP ${response.status}`;
          throw Object.assign(new Error(sanitizeSecrets(errMsg)), {
            status: response.status,
            code: errJson?.error?.code || errJson?.error?.type || `http_${response.status}`,
            afterFirstToken: false,
          });
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let completed = false;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const lines = buffer.split('\n');
          buffer = lines.pop() || '';

          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line || !line.startsWith('data:')) continue;
            const dataStr = line.slice(5).trim();
            if (dataStr === '[DONE]') {
              completed = true;
              continue;
            }
            try {
              const parsed = JSON.parse(dataStr) as {
                choices?: Array<{
                  delta?: { content?: string | null };
                  finish_reason?: string | null;
                }>;
                usage?: unknown;
              };
              if (parsed.usage) {
                rawUsage = parsed.usage;
              }
              const deltaText = parsed.choices?.[0]?.delta?.content;
              if (typeof deltaText === 'string' && deltaText.length > 0) {
                emittedToken = true;
                fullText += deltaText;
                callbacks.onDelta(deltaText);
              }
              if (parsed.choices?.[0]?.finish_reason) {
                completed = true;
              }
            } catch {
              // Ignore partial non-JSON SSE keepalives
            }
          }
        }

        if (!fullText.trim()) {
          throw Object.assign(new Error('Cerebras stream ended with no content.'), {
            status: 502,
            code: 'empty_stream',
            category: 'INCOMPLETE_STREAM' as ErrorCategory,
            retryable: true,
            afterFirstToken: false,
          });
        }

        const usage = this.countUsage(rawUsage, model, keyRecord.id);
        if (usage) {
          callbacks.onUsage?.(usage);
        }

        this.usageTracker.record({
          requestId: request.requestId || `cbr-stream-${Date.now()}`,
          idempotencyKey: request.idempotencyKey,
          studentId: request.studentId,
          studentPlan: request.studentPlan,
          workspaceId: request.workspaceId,
          provider: this.name,
          model,
          credentialId: keyRecord.id,
          endpointTag: request.endpointTag,
          inputTokens: usage?.inputTokens ?? 0,
          outputTokens: usage?.outputTokens ?? 0,
          totalTokens: usage?.totalTokens ?? 0,
          durationMs: Date.now() - startedAt,
          status: completed ? 'completed' : 'partial',
          retryCount: idx,
        });

        return {
          fullText,
          usage,
          completed: completed || fullText.length > 0,
          provider: this.name,
          model,
          credentialId: keyRecord.id,
          retryCount: idx,
        };
      } catch (err) {
        lastError = err;
        const normalized = wasTimedOut()
          ? {
              status: 504,
              code: 'network_timeout',
              category: 'NETWORK_TIMEOUT' as ErrorCategory,
              message: 'Cerebras stream timed out.',
              retryable: true,
              shouldRotateCredential: false,
              sharedOrgExhausted: false,
            }
          : this.handleProviderError(err);

        if (model === CEREBRAS_CONFIG.primaryModel && normalized.category === 'RATE_LIMIT') {
          this.primaryRateLimitedUntil = Date.now() + CEREBRAS_CONFIG.primaryRateLimitCooldownMs;
        }

        const canTryNextModel =
          !emittedToken &&
          idx + 1 < models.length &&
          (normalized.category === 'RATE_LIMIT' ||
            normalized.category === 'INVALID_MODEL' ||
            normalized.category === 'PROVIDER_OUTAGE' ||
            normalized.category === 'NETWORK_TIMEOUT' ||
            normalized.category === 'INCOMPLETE_STREAM');

        if (canTryNextModel) {
          console.info(
            `[Cerebras Stream] ${model} hit ${normalized.category}; overflowing seamlessly to ${models[idx + 1]}`
          );
          continue;
        }

        throw Object.assign(err instanceof Error ? err : new Error(normalized.message), {
          ...normalized,
          provider: this.name,
          model,
          credentialId: keyRecord.id,
          retryCount: idx,
          afterFirstToken: emittedToken,
        });
      } finally {
        cleanup();
      }
    }

    throw lastError || new Error('Cerebras streaming failed.');
  }
}
