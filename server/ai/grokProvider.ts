import { AI_CONFIG, getXaiApiKey } from './config.js';
import {
  AIMessageInput,
  AIProvider,
  AIProviderGenerateRequest,
  AIProviderGenerateResponse,
  AIProviderStreamCallbacks,
  AIProviderStreamRequest,
  AIUsageMetrics,
  NormalizedProviderError,
} from './types.js';
import { calculateEstimatedCostUsd } from './usageTracker.js';

function toXaiInput(input: string | AIMessageInput[]): string | Array<Record<string, unknown>> {
  if (typeof input === 'string') return input;

  return input.map((msg) => {
    if (typeof msg.content === 'string') {
      return { role: msg.role, content: msg.content };
    }
    return {
      role: msg.role,
      content: msg.content.map((part) => {
        if (part.type === 'input_text') {
          return { type: 'input_text', text: part.text };
        }
        if (part.type === 'input_image') {
          return { type: 'input_image', image_url: part.imageUrl };
        }
        return { type: 'input_file', file_id: part.fileId };
      }),
    };
  });
}

function extractOutputText(data: Record<string, unknown>): string {
  if (typeof data.output_text === 'string' && data.output_text.trim()) {
    return data.output_text;
  }

  const output = data.output;
  if (!Array.isArray(output)) return '';

  const chunks: string[] = [];
  for (const item of output) {
    if (!item || typeof item !== 'object') continue;
    const itemObj = item as Record<string, unknown>;
    if (itemObj.type !== 'message') continue;
    const content = itemObj.content;
    if (!Array.isArray(content)) continue;
    for (const part of content) {
      if (!part || typeof part !== 'object') continue;
      const partObj = part as Record<string, unknown>;
      if (partObj.type === 'output_text' && typeof partObj.text === 'string') {
        chunks.push(partObj.text);
      }
    }
  }
  return chunks.join('');
}

function sanitizeErrorText(raw: string): string {
  return raw.replace(/\b(gsk_|xai-|sk-|AIza)[A-Za-z0-9_-]{8,}\b/g, '[REDACTED_KEY]');
}

export class GrokProvider implements AIProvider {
  readonly name = 'grok';
  readonly defaultModel = AI_CONFIG.xaiModel;

  countUsage(rawUsage: unknown, model = this.defaultModel, credentialId = 'xai_fallback'): AIUsageMetrics | null {
    if (!rawUsage || typeof rawUsage !== 'object') return null;
    const u = rawUsage as Record<string, unknown>;
    const inputTokens = Number(u.input_tokens ?? u.prompt_tokens ?? 0);
    const outputTokens = Number(u.output_tokens ?? u.completion_tokens ?? 0);
    const totalTokens = Number(u.total_tokens ?? inputTokens + outputTokens);
    const details = (u.output_tokens_details as Record<string, unknown> | undefined) || undefined;
    const reasoningTokens =
      details && typeof details.reasoning_tokens === 'number' ? details.reasoning_tokens : undefined;

    const cleanIn = Number.isFinite(inputTokens) ? inputTokens : 0;
    const cleanOut = Number.isFinite(outputTokens) ? outputTokens : 0;

    return {
      provider: this.name,
      model,
      credentialId,
      inputTokens: cleanIn,
      outputTokens: cleanOut,
      totalTokens: Number.isFinite(totalTokens) ? totalTokens : cleanIn + cleanOut,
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

    const anyErr = err as { status?: number; code?: string; message?: string };
    const status = typeof anyErr?.status === 'number' ? anyErr.status : 500;
    const rawCode = String(anyErr?.code || '');
    const rawMsg = sanitizeErrorText(
      err instanceof Error ? err.message : typeof anyErr?.message === 'string' ? anyErr.message : String(err)
    );
    const lower = `${rawCode} ${rawMsg}`.toLowerCase();

    if (rawCode === 'missing_api_key' || rawMsg.includes('XAI_API_KEY')) {
      return {
        status: 400,
        code: 'missing_api_key',
        category: 'MISSING_CONFIG',
        message: 'Fallback provider XAI_API_KEY is not configured.',
        retryable: false,
        shouldRotateCredential: false,
        sharedOrgExhausted: false,
      };
    }

    if (status === 401 || status === 403 || lower.includes('invalid api key') || lower.includes('invalid_api_key')) {
      return {
        status: 403,
        code: 'invalid_api_key',
        category: 'AUTH_ERROR',
        message: 'Fallback xAI Grok API key was rejected.',
        retryable: false,
        shouldRotateCredential: false,
        sharedOrgExhausted: false,
      };
    }

    if (status === 402 || lower.includes('insufficient') || lower.includes('balance') || lower.includes('credit')) {
      return {
        status: 402,
        code: 'insufficient_balance',
        category: 'QUOTA_EXHAUSTED',
        message: 'Fallback xAI account has insufficient balance.',
        retryable: false,
        shouldRotateCredential: false,
        sharedOrgExhausted: true,
      };
    }

    if (status === 429 || lower.includes('rate_limit') || lower.includes('rate limit')) {
      return {
        status: 429,
        code: 'rate_limit',
        category: 'RATE_LIMIT',
        message: 'Fallback provider rate limit reached.',
        retryable: true,
        shouldRotateCredential: false,
        sharedOrgExhausted: true,
      };
    }

    return {
      status: status >= 400 && status < 600 ? status : 500,
      code: rawCode || 'provider_error',
      category: status >= 500 ? 'PROVIDER_OUTAGE' : 'UNKNOWN',
      message: rawMsg || 'Fallback provider error.',
      retryable: status >= 500,
      shouldRotateCredential: false,
      sharedOrgExhausted: false,
    };
  }

  private async parseHttpError(response: Response): Promise<Error> {
    let rawText = '';
    try {
      rawText = await response.text();
    } catch {
      rawText = '';
    }
    let message = `xAI API error (${response.status})`;
    let code = `http_${response.status}`;
    try {
      const parsed = JSON.parse(rawText) as { error?: { message?: string; code?: string } | string };
      if (parsed.error && typeof parsed.error === 'object') {
        message = parsed.error.message || message;
        code = parsed.error.code || code;
      } else if (typeof parsed.error === 'string') {
        message = parsed.error;
      }
    } catch {
      if (rawText.trim()) message = rawText.trim().slice(0, 300);
    }
    return Object.assign(new Error(sanitizeErrorText(message)), { status: response.status, code });
  }

  async generateResponse(request: AIProviderGenerateRequest): Promise<AIProviderGenerateResponse> {
    const model = request.model || this.defaultModel;
    const apiKey = getXaiApiKey();
    const body: Record<string, unknown> = {
      model,
      input: toXaiInput(request.input),
      store: false,
    };
    if (request.instructions) body.instructions = request.instructions;
    if (request.maxOutputTokens) body.max_output_tokens = request.maxOutputTokens;
    if (typeof request.temperature === 'number' && Number.isFinite(request.temperature)) {
      body.temperature = request.temperature;
    }
    if (request.jsonSchema) {
      body.text = {
        format: {
          type: 'json_schema',
          name: request.jsonSchema.name,
          strict: request.jsonSchema.strict ?? true,
          schema: request.jsonSchema.schema,
        },
      };
    }

    const timeoutCtrl = new AbortController();
    const timer = setTimeout(() => timeoutCtrl.abort(), AI_CONFIG.requestTimeoutMs);
    const signal = request.signal
      ? AbortSignal.any([request.signal, timeoutCtrl.signal])
      : timeoutCtrl.signal;

    let res: Response;
    try {
      res = await fetch(`${AI_CONFIG.xaiBaseUrl}/responses`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(body),
        signal,
      });
    } finally {
      clearTimeout(timer);
    }

    if (!res.ok) {
      const normalized = this.handleProviderError(await this.parseHttpError(res));
      throw Object.assign(new Error(normalized.message), normalized);
    }

    const data = (await res.json()) as Record<string, unknown>;
    const text = extractOutputText(data);
    const usage = this.countUsage(data.usage, model);

    return {
      text,
      usage,
      responseId: typeof data.id === 'string' ? data.id : undefined,
      provider: this.name,
      model,
      credentialId: 'xai_fallback',
      retryCount: 0,
    };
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
    const model = request.model || this.defaultModel;
    const apiKey = getXaiApiKey();
    const body: Record<string, unknown> = {
      model,
      input: toXaiInput(request.input),
      stream: true,
      store: false,
    };
    if (request.instructions) body.instructions = request.instructions;
    if (request.maxOutputTokens) body.max_output_tokens = request.maxOutputTokens;

    callbacks.onAttemptMeta?.({ provider: this.name, model, credentialId: 'xai_fallback', retryCount: 0 });

    const res = await fetch(`${AI_CONFIG.xaiBaseUrl}/responses`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
      signal: request.signal,
    });

    if (!res.ok || !res.body) {
      const err = res.ok
        ? this.handleProviderError({ status: 502, code: 'incomplete_stream', message: 'No response body.' })
        : this.handleProviderError(await this.parseHttpError(res));
      throw Object.assign(new Error(err.message), err);
    }

    let fullText = '';
    let usage: AIUsageMetrics | null = null;
    let completed = false;
    let emittedFirstToken = false;

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    const processFrame = (frame: string) => {
      const lines = frame.split('\n');
      let eventName = '';
      const dataLines: string[] = [];
      for (const line of lines) {
        if (line.startsWith('event:')) eventName = line.slice(6).trim();
        else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
      }
      if (!dataLines.length) return;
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
      const evtType = (typeof parsed.type === 'string' ? parsed.type : eventName) || '';
      if (evtType === 'response.output_text.delta' && typeof parsed.delta === 'string') {
        emittedFirstToken = true;
        fullText += parsed.delta;
        callbacks.onDelta(parsed.delta);
      } else if (evtType === 'response.completed') {
        completed = true;
        const respObj = parsed.response as Record<string, unknown> | undefined;
        usage = this.countUsage(respObj?.usage ?? parsed.usage, model);
        if (usage) callbacks.onUsage?.(usage);
      } else if (evtType === 'response.failed' || evtType === 'error') {
        throw Object.assign(new Error('Fallback provider stream failed.'), {
          status: 502,
          code: 'incomplete_stream',
          afterFirstToken: emittedFirstToken,
          partialText: fullText,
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
        if (frame.trim()) processFrame(frame);
        boundary = buffer.indexOf('\n\n');
      }
    }

    if (!request.signal?.aborted && buffer.trim()) processFrame(buffer);
    if (!request.signal?.aborted && !completed) {
      throw Object.assign(new Error('Fallback stream ended unexpectedly.'), {
        status: 502,
        code: 'incomplete_stream',
        afterFirstToken: emittedFirstToken,
        partialText: fullText,
      });
    }

    return {
      fullText,
      usage,
      completed,
      provider: this.name,
      model,
      credentialId: 'xai_fallback',
      retryCount: 0,
    };
  }

  async extractFileWithUpload(params: {
    filename: string;
    mimeType: string;
    base64Data: string;
    prompt: string;
    jsonSchema: AIProviderGenerateRequest['jsonSchema'];
  }): Promise<AIProviderGenerateResponse> {
    const apiKey = getXaiApiKey();
    const bytes = Buffer.from(params.base64Data, 'base64');
    const form = new FormData();
    form.append('file', new Blob([bytes], { type: params.mimeType }), params.filename);
    form.append('purpose', 'assistants');

    const uploadRes = await fetch(`${AI_CONFIG.xaiBaseUrl}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
    });
    if (!uploadRes.ok) {
      const normalized = this.handleProviderError(await this.parseHttpError(uploadRes));
      throw Object.assign(new Error(normalized.message), normalized);
    }
    const uploaded = (await uploadRes.json()) as { id?: string };
    if (!uploaded.id) throw new Error('File upload returned no ID.');

    try {
      return await this.generateResponse({
        endpointTag: 'materials.extract.file',
        input: [
          {
            role: 'user',
            content: [
              { type: 'input_file', fileId: uploaded.id },
              { type: 'input_text', text: params.prompt },
            ],
          },
        ],
        jsonSchema: params.jsonSchema,
      });
    } finally {
      await fetch(`${AI_CONFIG.xaiBaseUrl}/files/${encodeURIComponent(uploaded.id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${apiKey}` },
      }).catch(() => {});
    }
  }
}
