import { GoogleGenAI } from '@google/genai';
import { GEMINI_CONFIG, getGeminiApiKey } from './config.js';
import {
  AIContentPart,
  AIJsonSchemaFormat,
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

type InteractionContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; mime_type: string; data: string }
  | { type: 'document'; mime_type: string; data: string }
  | { type: 'audio'; mime_type: string; data: string };

function sanitizeSecrets(raw: string): string {
  return raw.replace(/\b(gsk_|xai-|sk-|AIza)[A-Za-z0-9_-]{8,}\b/g, '[REDACTED_KEY]');
}

function parseDataUrl(url: string): { mimeType: string; data: string } | null {
  const match = /^data:([^;]+);base64,(.+)$/s.exec(url.trim());
  if (!match) return null;
  return { mimeType: match[1], data: match[2] };
}

function sanitizeJsonSchemaForGemini(node: unknown): unknown {
  if (Array.isArray(node)) {
    return node.map(sanitizeJsonSchemaForGemini);
  }
  if (!node || typeof node !== 'object') {
    return node;
  }

  const obj = node as Record<string, unknown>;
  const out: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(obj)) {
    if (key === 'additionalProperties') {
      continue;
    }
    if (key === 'type' && Array.isArray(value)) {
      const nonNull = value.filter((t) => t !== 'null');
      out.type = typeof nonNull[0] === 'string' ? nonNull[0] : 'string';
      continue;
    }
    out[key] = sanitizeJsonSchemaForGemini(value);
  }

  return out;
}

function buildGeminiInput(input: string | AIMessageInput[]): string | InteractionContentBlock[] {
  if (typeof input === 'string') {
    return input;
  }

  const hasMedia = input.some(
    (m) => Array.isArray(m.content) && m.content.some((p) => p.type === 'input_image' || p.type === 'input_file')
  );

  if (!hasMedia && input.length === 1 && typeof input[0].content === 'string') {
    return input[0].content;
  }

  const priorTurns: string[] = [];
  const lastTurn = input[input.length - 1];

  for (let i = 0; i < input.length - 1; i++) {
    const msg = input[i];
    const roleLabel = msg.role === 'assistant' ? 'Tutor' : msg.role === 'system' ? 'Context' : 'Student';
    if (typeof msg.content === 'string') {
      if (msg.content.trim()) {
        priorTurns.push(`${roleLabel}: ${msg.content.trim()}`);
      }
    } else if (Array.isArray(msg.content)) {
      const txt = msg.content
        .filter((p): p is { type: 'input_text'; text: string } => p.type === 'input_text')
        .map((p) => p.text.trim())
        .filter(Boolean)
        .join('\n');
      if (txt) priorTurns.push(`${roleLabel}: ${txt}`);
    }
  }

  const blocks: InteractionContentBlock[] = [];
  const historyPrefix =
    priorTurns.length > 0
      ? `RECENT CONVERSATION HISTORY:\n${priorTurns.join('\n\n')}\n\nCURRENT STUDENT TURN:\n`
      : '';

  if (lastTurn) {
    if (typeof lastTurn.content === 'string') {
      blocks.push({ type: 'text', text: `${historyPrefix}${lastTurn.content}` });
    } else if (Array.isArray(lastTurn.content)) {
      const textParts: string[] = [];
      const mediaBlocks: InteractionContentBlock[] = [];

      for (const part of lastTurn.content as AIContentPart[]) {
        if (part.type === 'input_text' && part.text.trim()) {
          textParts.push(part.text);
        } else if (part.type === 'input_image') {
          const parsed = parseDataUrl(part.imageUrl);
          if (parsed) {
            mediaBlocks.push({
              type: 'image',
              mime_type: parsed.mimeType || 'image/jpeg',
              data: parsed.data,
            });
          }
        }
      }

      if (textParts.length > 0 || historyPrefix) {
        blocks.push({ type: 'text', text: `${historyPrefix}${textParts.join('\n\n')}` });
      }
      blocks.push(...mediaBlocks);
    }
  }

  if (blocks.length === 0) {
    return priorTurns.join('\n\n') || '';
  }

  if (blocks.length === 1 && blocks[0].type === 'text') {
    return blocks[0].text;
  }

  return blocks;
}

function withDeadline<T>(promise: Promise<T>, ms: number, signal?: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      reject(
        Object.assign(new Error(`Gemini request timed out after ${ms}ms.`), {
          status: 504,
          code: 'network_timeout',
        })
      );
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    promise.then(
      (val) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

export class GeminiProvider implements AIProvider {
  readonly name = 'gemini';
  readonly defaultModel = GEMINI_CONFIG.primaryModel;

  private client: GoogleGenAI | null = null;
  private audioClient: GoogleGenAI | null = null;
  private cachedKey: string | null = null;
  private modelCooldownUntil = new Map<string, number>();

  private getClients(): { ai: GoogleGenAI; audioAi: GoogleGenAI } {
    const key = getGeminiApiKey();
    if (!key) {
      throw Object.assign(
        new Error('GEMINI_API_KEY is not configured on the server.'),
        { status: 400, code: 'missing_api_key', retryable: false }
      );
    }
    if (!this.client || !this.audioClient || this.cachedKey !== key) {
      this.cachedKey = key;
      this.client = new GoogleGenAI({
        apiKey: key,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      this.audioClient = new GoogleGenAI({
        apiKey: key,
        apiVersion: 'v1beta',
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
    }
    return { ai: this.client, audioAi: this.audioClient };
  }

  private isModelOnCooldown(model: string): boolean {
    const until = this.modelCooldownUntil.get(model);
    if (!until) return false;
    if (Date.now() >= until) {
      this.modelCooldownUntil.delete(model);
      return false;
    }
    return true;
  }

  private markTransientCooldown(model: string, durationMs = 120_000): void {
    this.modelCooldownUntil.set(model, Date.now() + durationMs);
  }

  private getModelCandidates(requestedModel?: string): string[] {
    const primary = requestedModel && requestedModel.startsWith('gemini-')
      ? requestedModel
      : GEMINI_CONFIG.primaryModel;
    const secondary = GEMINI_CONFIG.fallbackModel;
    const rawList = primary === secondary ? [primary] : [primary, secondary];
    const healthy = rawList.filter((m) => !this.isModelOnCooldown(m));
    return healthy.length > 0 ? healthy : [secondary];
  }

  countUsage(rawUsage: unknown, model = this.defaultModel, credentialId = 'gemini_env'): AIUsageMetrics | null {
    if (!rawUsage || typeof rawUsage !== 'object') return null;
    const u = rawUsage as Record<string, unknown>;
    const inputTokens = Number(u.total_input_tokens ?? u.input_tokens ?? u.prompt_token_count ?? 0);
    const outputTokens = Number(u.total_output_tokens ?? u.output_tokens ?? u.candidates_token_count ?? 0);
    const totalTokens = Number(u.total_tokens ?? u.total_token_count ?? inputTokens + outputTokens);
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
      estimatedCostUsd: 0,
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

    const anyErr = err as { status?: number; code?: string; category?: ErrorCategory; message?: string };
    const status = typeof anyErr?.status === 'number' ? anyErr.status : 500;
    const rawMsg = sanitizeSecrets(err instanceof Error ? err.message : String(anyErr?.message || err));
    const lower = rawMsg.toLowerCase();

    if (anyErr?.code === 'missing_api_key' || lower.includes('api_key_invalid') || lower.includes('not configured')) {
      return {
        status: 400,
        code: 'missing_api_key',
        category: 'MISSING_CONFIG',
        message: 'Gemini API key is missing or invalid. Please check Settings > Secrets.',
        retryable: false,
        shouldRotateCredential: false,
        sharedOrgExhausted: false,
      };
    }

    if (status === 403 || lower.includes('permission_denied')) {
      return {
        status: 403,
        code: 'permission_denied',
        category: 'PERMISSION_ERROR',
        message: 'Gemini API permission was denied for this API key.',
        retryable: false,
        shouldRotateCredential: false,
        sharedOrgExhausted: false,
      };
    }

    if (status === 429 || lower.includes('resource_exhausted') || lower.includes('quota')) {
      return {
        status: 429,
        code: 'rate_limit',
        category: 'RATE_LIMIT',
        message: 'Gemini API quota or rate limit is temporarily reached. Please try again shortly.',
        retryable: true,
        shouldRotateCredential: false,
        sharedOrgExhausted: true,
      };
    }

    if (status === 504 || lower.includes('timeout') || lower.includes('timed out')) {
      return {
        status: 504,
        code: 'network_timeout',
        category: 'NETWORK_TIMEOUT',
        message: 'Gemini request timed out. Please try again.',
        retryable: true,
        shouldRotateCredential: false,
        sharedOrgExhausted: false,
      };
    }

    if (
      status === 503 ||
      status === 502 ||
      status === 500 ||
      lower.includes('unavailable') ||
      lower.includes('high demand') ||
      lower.includes('overloaded')
    ) {
      return {
        status: 503,
        code: `provider_outage_${status}`,
        category: 'PROVIDER_OUTAGE',
        message: 'Gemini is experiencing temporary high demand. Please try again shortly.',
        retryable: true,
        shouldRotateCredential: false,
        sharedOrgExhausted: false,
      };
    }

    return {
      status: status >= 400 && status < 600 ? status : 500,
      code: anyErr?.code || 'provider_error',
      category: anyErr?.category || 'UNKNOWN',
      message: rawMsg || 'Unexpected error communicating with Gemini.',
      retryable: status >= 500,
      shouldRotateCredential: false,
      sharedOrgExhausted: false,
    };
  }

  private buildCreatePayload(params: {
    model: string;
    instructions?: string;
    input: string | InteractionContentBlock[];
    jsonSchema?: AIJsonSchemaFormat;
    temperature?: number;
    stream?: boolean;
  }) {
    const payload: Record<string, unknown> = {
      model: params.model,
      input: params.input,
      store: false,
    };

    if (params.instructions?.trim()) {
      payload.system_instruction = params.instructions.trim();
    }

    const generationConfig: Record<string, unknown> = {};
    if (params.model.startsWith('gemini-4-')) {
      generationConfig.thinking_level = 'low';
    }
    if (typeof params.temperature === 'number' && Number.isFinite(params.temperature)) {
      generationConfig.temperature = params.temperature;
    }
    if (Object.keys(generationConfig).length > 0) {
      payload.generation_config = generationConfig;
    }

    if (params.jsonSchema) {
      payload.response_format = {
        type: 'text',
        mime_type: 'application/json',
        schema: sanitizeJsonSchemaForGemini(params.jsonSchema.schema),
      };
    }

    if (params.stream) {
      payload.stream = true;
    }

    return payload;
  }

  async generateResponse(request: AIProviderGenerateRequest): Promise<AIProviderGenerateResponse> {
    const { ai } = this.getClients();
    const candidates = this.getModelCandidates(request.model);
    const input = buildGeminiInput(request.input);
    let lastErr: NormalizedProviderError | null = null;

    for (let i = 0; i < candidates.length; i++) {
      const model = candidates[i];
      const timeoutMs =
        i === 0 && candidates.length > 1 ? GEMINI_CONFIG.requestTimeoutMs : GEMINI_CONFIG.fallbackTimeoutMs;

      try {
        const payload = this.buildCreatePayload({
          model,
          instructions: request.instructions,
          input,
          jsonSchema: request.jsonSchema,
          temperature: request.temperature,
        });
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const interaction = await withDeadline(ai.interactions.create(payload as any), timeoutMs, request.signal);
        const text = interaction.output_text || '';
        const usage = this.countUsage((interaction as { usage?: unknown }).usage, model);

        return {
          text,
          usage,
          responseId: interaction.id,
          provider: this.name,
          model,
          credentialId: 'gemini_env',
          retryCount: i,
        };
      } catch (err) {
        const normalized = this.handleProviderError(err);
        lastErr = normalized;
        if (normalized.category === 'ABORTED' || normalized.category === 'MISSING_CONFIG' || normalized.category === 'PERMISSION_ERROR') {
          break;
        }
        if (normalized.category === 'PROVIDER_OUTAGE' || normalized.category === 'RATE_LIMIT' || normalized.category === 'NETWORK_TIMEOUT') {
          const rawErrMsg = err instanceof Error ? err.message.toLowerCase() : '';
          const isDailyQuota =
            normalized.category === 'RATE_LIMIT' &&
            (rawErrMsg.includes('per day') || rawErrMsg.includes('daily'));
          this.markTransientCooldown(model, isDailyQuota ? 15 * 60_000 : 120_000);
        }
      }
    }

    const finalErr = lastErr || this.handleProviderError(new Error('Gemini generation failed.'));
    throw Object.assign(new Error(finalErr.message), finalErr);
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
    const { ai } = this.getClients();
    const candidates = this.getModelCandidates(request.model);
    const input = buildGeminiInput(request.input);
    let lastErr: NormalizedProviderError | null = null;

    for (let i = 0; i < candidates.length; i++) {
      const model = candidates[i];
      const timeoutMs =
        i === 0 && candidates.length > 1 ? GEMINI_CONFIG.requestTimeoutMs : GEMINI_CONFIG.fallbackTimeoutMs;
      let emittedFirstToken = false;
      let fullText = '';
      let usage: AIUsageMetrics | null = null;
      let completed = false;

      try {
        callbacks.onAttemptMeta?.({
          provider: this.name,
          model,
          credentialId: 'gemini_env',
          retryCount: i,
        });

        const payload = this.buildCreatePayload({
          model,
          instructions: request.instructions,
          input,
          stream: true,
        });

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const streamPromise = ai.interactions.create(payload as any) as unknown as Promise<AsyncIterable<any>>;
        const stream = await withDeadline(streamPromise, timeoutMs, request.signal);

        for await (const event of stream) {
          if (request.signal?.aborted) break;

          if (event?.event_type === 'error' || event?.event_type === 'interaction.failed') {
            const errObj = event?.error as { message?: string; code?: string } | undefined;
            const errCode = String(errObj?.code || 'provider_outage').toLowerCase();
            const isUnavailable =
              errCode.includes('unavailable') ||
              errCode.includes('overloaded') ||
              errCode.includes('internal');
            throw Object.assign(
              new Error(errObj?.message || 'Gemini stream interrupted by upstream error.'),
              {
                status: isUnavailable ? 503 : 502,
                code: emittedFirstToken ? 'incomplete_stream' : errCode || 'provider_outage',
                category: emittedFirstToken ? 'INCOMPLETE_STREAM' : isUnavailable ? 'PROVIDER_OUTAGE' : 'UNKNOWN',
                retryable: !emittedFirstToken,
              }
            );
          }

          if (event?.event_type === 'step.delta' && event?.delta?.type === 'text' && typeof event?.delta?.text === 'string') {
            const delta = event.delta.text as string;
            if (delta.length > 0) {
              emittedFirstToken = true;
              fullText += delta;
              callbacks.onDelta(delta);
            }
          } else if (event?.event_type === 'interaction.completed') {
            const status = String(event?.interaction?.status || 'completed').toLowerCase();
            const rawUsage = event?.interaction?.usage;
            if (rawUsage) {
              usage = this.countUsage(rawUsage, model);
              if (usage) callbacks.onUsage?.(usage);
            }
            if (status === 'incomplete' || status === 'failed' || status === 'cancelled') {
              completed = false;
            } else {
              completed = true;
            }
          }
        }

        if (!request.signal?.aborted && !completed) {
          throw Object.assign(
            new Error(
              fullText
                ? 'Gemini response stream was interrupted before completion.'
                : 'Gemini stream ended with empty response.'
            ),
            {
              status: 502,
              code: 'incomplete_stream',
              category: 'INCOMPLETE_STREAM',
              retryable: !emittedFirstToken,
            }
          );
        }

        return {
          fullText,
          usage,
          completed: !request.signal?.aborted && completed,
          provider: this.name,
          model,
          credentialId: 'gemini_env',
          retryCount: i,
        };
      } catch (err) {
        const normalized = this.handleProviderError(err);
        const rawErrMsg = err instanceof Error ? err.message.toLowerCase() : '';
        const isDailyQuota =
          normalized.category === 'RATE_LIMIT' &&
          (rawErrMsg.includes('per day') || rawErrMsg.includes('daily'));

        if (
          normalized.category === 'PROVIDER_OUTAGE' ||
          normalized.category === 'RATE_LIMIT' ||
          normalized.category === 'NETWORK_TIMEOUT'
        ) {
          this.markTransientCooldown(model, isDailyQuota ? 15 * 60_000 : 120_000);
        }

        if (emittedFirstToken || normalized.category === 'ABORTED') {
          throw Object.assign(new Error(normalized.message), normalized, {
            afterFirstToken: emittedFirstToken,
            partialText: fullText,
          });
        }
        lastErr = normalized;
        if (normalized.category === 'MISSING_CONFIG' || normalized.category === 'PERMISSION_ERROR') {
          break;
        }
      }
    }

    const finalErr = lastErr || this.handleProviderError(new Error('Gemini streaming failed.'));
    throw Object.assign(new Error(finalErr.message), finalErr, { afterFirstToken: false });
  }

  async extractFileWithUpload(params: {
    filename: string;
    mimeType: string;
    base64Data: string;
    prompt: string;
    jsonSchema?: AIJsonSchemaFormat;
  }): Promise<AIProviderGenerateResponse> {
    const { ai } = this.getClients();
    const candidates = this.getModelCandidates();
    const isImage = params.mimeType.startsWith('image/');
    const block: InteractionContentBlock = isImage
      ? { type: 'image', mime_type: params.mimeType || 'image/jpeg', data: params.base64Data }
      : { type: 'document', mime_type: params.mimeType || 'application/pdf', data: params.base64Data };

    let lastErr: NormalizedProviderError | null = null;
    for (let i = 0; i < candidates.length; i++) {
      const model = candidates[i];
      const timeoutMs =
        i === 0 && candidates.length > 1 ? GEMINI_CONFIG.requestTimeoutMs : GEMINI_CONFIG.fallbackTimeoutMs;
      try {
        const payload = this.buildCreatePayload({
          model,
          input: [block, { type: 'text', text: params.prompt }],
          jsonSchema: params.jsonSchema,
        });
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const interaction = await withDeadline(ai.interactions.create(payload as any), timeoutMs);
        const text = interaction.output_text || '';
        const usage = this.countUsage((interaction as { usage?: unknown }).usage, model);

        return {
          text,
          usage,
          responseId: interaction.id,
          provider: this.name,
          model,
          credentialId: 'gemini_env',
          retryCount: i,
        };
      } catch (err) {
        const normalized = this.handleProviderError(err);
        lastErr = normalized;
        if (normalized.category === 'PROVIDER_OUTAGE' || normalized.category === 'RATE_LIMIT' || normalized.category === 'NETWORK_TIMEOUT') {
          this.markTransientCooldown(model);
        }
        if (normalized.category === 'MISSING_CONFIG' || normalized.category === 'PERMISSION_ERROR') {
          break;
        }
      }
    }

    const finalErr = lastErr || this.handleProviderError(new Error('Gemini document extraction failed.'));
    throw Object.assign(new Error(finalErr.message), finalErr);
  }

  async transcribeAudio(params: {
    audioBase64: string;
    mimeType: string;
    filename?: string;
    language?: string;
  }): Promise<{ text: string; provider: string; model: string; credentialId: string }> {
    const { audioAi } = this.getClients();
    const cleanMime = (params.mimeType || 'audio/webm').split(';')[0].trim() || 'audio/webm';
    const langHint = params.language ? ` Language hint: ${params.language}.` : '';

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const interaction = await withDeadline(
      audioAi.interactions.create({
        model: GEMINI_CONFIG.transcribeModel,
        input: [
          {
            type: 'audio',
            mime_type: cleanMime,
            data: params.audioBase64,
          },
          {
            type: 'text',
            text: `Transcribe the spoken academic/study dictation cleanly into plain text without commentary.${langHint}`,
          },
        ],
        store: false,
      } as any),
      GEMINI_CONFIG.fallbackTimeoutMs
    );

    return {
      text: (interaction.output_text || '').trim(),
      provider: this.name,
      model: GEMINI_CONFIG.transcribeModel,
      credentialId: 'gemini_env',
    };
  }
}
