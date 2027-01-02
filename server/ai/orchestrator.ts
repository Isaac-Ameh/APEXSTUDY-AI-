import {
  CEREBRAS_CONFIG,
  GEMINI_CONFIG,
  GROQ_CONFIG,
  hasIndependentFallbackConfigured,
  isCerebrasConfigured,
  isGeminiConfigured,
  XAI_CONFIG,
} from './config.js';
import { CerebrasProvider } from './cerebrasProvider.js';
import { CredentialManager } from './credentialManager.js';
import { GeminiProvider } from './geminiProvider.js';
import { GrokProvider } from './grokProvider.js';
import { GroqProvider } from './groqProvider.js';
import { ProviderHealthManager } from './healthManager.js';
import {
  AIMessageInput,
  AIProvider,
  AIProviderGenerateRequest,
  AIProviderGenerateResponse,
  AIProviderStreamCallbacks,
  AIProviderStreamRequest,
  AIUsageMetrics,
  NormalizedProviderError,
  ProviderHealthSnapshot,
  UsageAuditRecord,
} from './types.js';
import { UsageTracker } from './usageTracker.js';

export class AIOrchestrator implements AIProvider {
  readonly name = 'groq';
  readonly defaultModel = GROQ_CONFIG.primaryModel;

  private readonly inFlightGenerate = new Map<string, Promise<AIProviderGenerateResponse>>();
  private readonly activeStreamKeys = new Set<string>();
  private readonly cerebrasProvider: CerebrasProvider | null;
  private readonly fallbackProvider: GrokProvider | null;
  private readonly geminiFallbackProvider: GeminiProvider | null;

  constructor(
    readonly credentialManager = new CredentialManager(),
    readonly healthManager = new ProviderHealthManager(),
    readonly usageTracker = new UsageTracker(),
    private readonly primaryProvider = new GroqProvider(credentialManager, healthManager, usageTracker),
    fallbackProvider?: GrokProvider | null,
    geminiFallbackProvider?: GeminiProvider | null,
    cerebrasProvider?: CerebrasProvider | null
  ) {
    this.cerebrasProvider =
      cerebrasProvider !== undefined
        ? cerebrasProvider
        : isCerebrasConfigured()
          ? new CerebrasProvider(usageTracker)
          : null;
    this.geminiFallbackProvider =
      geminiFallbackProvider !== undefined
        ? geminiFallbackProvider
        : isGeminiConfigured()
          ? new GeminiProvider()
          : null;
    this.fallbackProvider =
      fallbackProvider !== undefined
        ? fallbackProvider
        : process.env.XAI_API_KEY?.trim()
          ? new GrokProvider()
          : null;
  }

  countUsage(rawUsage: unknown, model = this.defaultModel, credentialId?: string): AIUsageMetrics | null {
    return this.primaryProvider.countUsage(rawUsage, model, credentialId);
  }

  handleProviderError(err: unknown): NormalizedProviderError {
    if (err && typeof err === 'object' && 'category' in err && 'status' in err && 'code' in err) {
      const anyErr = err as NormalizedProviderError;
      if (anyErr.category && typeof anyErr.status === 'number') {
        return anyErr;
      }
    }
    return this.primaryProvider.handleProviderError(err);
  }

  private hasAnyFallbackProvider(): boolean {
    return Boolean(this.geminiFallbackProvider || this.fallbackProvider);
  }

  private isOutageOr5xxError(err: NormalizedProviderError): boolean {
    return (
      err.category === 'PROVIDER_OUTAGE' ||
      err.category === 'NETWORK_TIMEOUT' ||
      err.category === 'INCOMPLETE_STREAM' ||
      err.status >= 500 ||
      (err.code || '').toLowerCase().includes('provider_outage')
    );
  }

  /**
   * Strict billing isolation: Gemini & xAI fallback credits are reserved
   * exclusively for paying Pro & Plus subscribers. Free users NEVER spend
   * paid fallback credits — they stay strictly inside the Free Groq pool.
   */
  private isPaidTierRequest(
    request?: { studentPlan?: 'free' | 'pro' | 'plus'; allowPaidFallback?: boolean }
  ): boolean {
    if (!request) return false;
    if (request.allowPaidFallback === false) return false;
    return request.studentPlan === 'pro' || request.studentPlan === 'plus';
  }

  /**
   * Paid-tier & Vision Cerebras routing:
   * - ALL photo/image requests (Free within weekly media cap + Pro/Plus) route directly
   *   to Cerebras qwen-3.8-27b (native vision + 450 RPM) so photos never fail on Groq's
   *   disabled vision org or burn Gemini's low RPM ceiling.
   * - Text turns for Pro & Plus route directly to Cerebras (gpt-oss-120b -> qwen-3.8-27b).
   * - Text turns for Free users stay strictly on Free Groq keys (₦0 cost) unless
   *   CEREBRAS_USE_FOR_FREE=true or zero Groq keys are configured.
   */
  private shouldUseCerebrasFirst(
    request?: {
      studentPlan?: 'free' | 'pro' | 'plus';
      allowPaidFallback?: boolean;
      input?: string | AIMessageInput[];
    }
  ): boolean {
    if (!this.cerebrasProvider) return false;
    if (request?.input && this.hasImageInput(request.input)) return true;
    if (this.isPaidTierRequest(request)) return true;
    const hasAnyGroqKey =
      this.credentialManager.getCount('free') > 0 || this.credentialManager.getCount('paid') > 0;
    if (CEREBRAS_CONFIG.useForFreeTier || !hasAnyGroqKey) {
      return true;
    }
    return false;
  }

  private canFallbackToGemini(
    err: NormalizedProviderError,
    request?: {
      studentPlan?: 'free' | 'pro' | 'plus';
      allowPaidFallback?: boolean;
      input?: string | AIMessageInput[];
    }
  ): boolean {
    if (!this.geminiFallbackProvider) return false;
    // Never route photo/image requests to Gemini (strict RPM protection; photos run on Cerebras 450 RPM)
    if (request?.input && this.hasImageInput(request.input)) return false;
    if (!this.isPaidTierRequest(request)) return false;
    // Never cross providers on user abort or exceeded token budget
    if (err.category === 'ABORTED' || err.category === 'TOKEN_LIMIT') return false;

    // Automatically retry with Gemini for Pro & Plus on Groq outage / 5xx / timeout / modality / missing config
    if (
      this.isOutageOr5xxError(err) ||
      err.category === 'UNSUPPORTED_MODALITY' ||
      err.category === 'INVALID_MODEL' ||
      err.category === 'AUTH_ERROR' ||
      err.category === 'MISSING_CONFIG'
    ) {
      return true;
    }

    // For Pro & Plus rate limits / TPM ceilings / quota exhaustion, seamlessly fail over to Gemini
    if (
      err.code === 'tpm_limit_exceeded' ||
      err.category === 'RATE_LIMIT' ||
      err.category === 'QUOTA_EXHAUSTED'
    ) {
      return true;
    }

    return false;
  }

  private canFallbackToIndependentProvider(
    err: NormalizedProviderError,
    request?: {
      studentPlan?: 'free' | 'pro' | 'plus';
      allowPaidFallback?: boolean;
      input?: string | AIMessageInput[];
    }
  ): boolean {
    if (!this.hasAnyFallbackProvider()) return false;
    // Never route photo/image requests to Gemini fallback
    if (request?.input && this.hasImageInput(request.input)) return false;
    if (!this.isPaidTierRequest(request)) return false;
    if (err.category === 'ABORTED' || err.category === 'TOKEN_LIMIT') return false;
    if (this.canFallbackToGemini(err, request)) return true;
    return (
      this.isOutageOr5xxError(err) ||
      err.category === 'RATE_LIMIT' ||
      err.category === 'QUOTA_EXHAUSTED' ||
      err.category === 'UNSUPPORTED_MODALITY' ||
      err.category === 'INVALID_MODEL' ||
      err.category === 'AUTH_ERROR' ||
      (err.category === 'MISSING_CONFIG' && hasIndependentFallbackConfigured())
    );
  }

  private resolveGeminiFallbackModel(
    request: { fallbackPreferCheap?: boolean; endpointTag?: string },
    err?: NormalizedProviderError
  ): string {
    const tag = request.endpointTag || '';
    // Structured exam generation/review/grading JSON batches run reliably & fast (~1.5s) on gemini-3.5-flash-lite
    if (request.fallbackPreferCheap || tag.startsWith('exams.')) {
      return GEMINI_CONFIG.fallbackModel;
    }
    if (err && this.isOutageOr5xxError(err)) {
      return GEMINI_CONFIG.primaryModel;
    }
    return GEMINI_CONFIG.primaryModel;
  }

  private hasImageInput(input: string | AIMessageInput[]): boolean {
    if (typeof input === 'string') return false;
    return input.some(
      (msg) =>
        Array.isArray(msg.content) &&
        msg.content.some((part) => part.type === 'input_image')
    );
  }

  private hasImageOrFileInput(input: string | AIMessageInput[]): boolean {
    if (typeof input === 'string') return false;
    return input.some(
      (msg) =>
        Array.isArray(msg.content) &&
        msg.content.some((part) => part.type === 'input_image' || part.type === 'input_file')
    );
  }

  private shouldTryGroqOverflowModel(err: NormalizedProviderError): boolean {
    return (
      err.category === 'RATE_LIMIT' ||
      err.category === 'QUOTA_EXHAUSTED' ||
      err.category === 'INVALID_MODEL' ||
      err.category === 'PROVIDER_OUTAGE' ||
      err.code === 'tpm_limit_exceeded'
    );
  }

  private getGroqOverflowModels(
    request: Pick<AIProviderGenerateRequest, 'studentPlan' | 'model' | 'input'>,
    failedModel?: string
  ): string[] {
    const overflowPool =
      (request.studentPlan === 'pro' || request.studentPlan === 'plus') &&
      this.credentialManager.hasPaidCredentials()
        ? 'paid'
        : 'free';
    if (this.credentialManager.getCount(overflowPool) === 0) return [];
    if (this.hasImageOrFileInput(request.input)) return [];

    const excluded = new Set([failedModel, request.model].filter((m): m is string => Boolean(m)));
    const orderedCandidates = [GROQ_CONFIG.secondaryModel, GROQ_CONFIG.overflowModel];
    const unique: string[] = [];
    for (const candidate of orderedCandidates) {
      if (candidate && !excluded.has(candidate) && !unique.includes(candidate)) {
        unique.push(candidate);
      }
    }
    return unique;
  }

  async generateResponse(request: AIProviderGenerateRequest): Promise<AIProviderGenerateResponse> {
    if (request.idempotencyKey) {
      const existing = this.inFlightGenerate.get(request.idempotencyKey);
      if (existing) {
        return existing;
      }
    }

    const work = (async () => {
      try {
        if (this.shouldUseCerebrasFirst(request) && this.cerebrasProvider) {
          try {
            return await this.cerebrasProvider.generateResponse(request);
          } catch (cerebrasErr) {
            const cNorm = this.handleProviderError(cerebrasErr);
            if (cNorm.category === 'ABORTED') throw cerebrasErr;
            // For image requests, do not fall into Groq's disabled vision model and mask the real Cerebras error
            if (this.hasImageInput(request.input)) {
              console.warn(
                `[AI Orchestrator] Cerebras vision generate failed (${cNorm.code}): ${cNorm.message}`
              );
              throw cerebrasErr;
            }
            console.warn(
              `[AI Orchestrator] Cerebras generate failed (${cNorm.code}); falling back cleanly.`
            );
            const hasGroqKeys =
              this.credentialManager.getCount('paid') > 0 ||
              this.credentialManager.getCount('free') > 0;
            if (!hasGroqKeys) {
              throw cerebrasErr;
            }
          }
        }
        return await this.primaryProvider.generateResponse(request);
      } catch (err) {
        const normalized = this.handleProviderError(err);
        const errMeta0 = err as { model?: string };

        // Fast in-Groq multi-model failover: when 120B hits its TPM/RPM bucket, try Groq's
        // independent overflow models (20B -> llama-3.3-70b-versatile) within the student's
        // isolated key pool BEFORE leaving Groq for Gemini/xAI (Pro/Plus only).
        if (this.shouldTryGroqOverflowModel(normalized)) {
          const overflowModels = this.getGroqOverflowModels(request, errMeta0?.model);
          for (const candidateModel of overflowModels) {
            try {
              return await this.primaryProvider.generateResponse({
                ...request,
                model: candidateModel,
              });
            } catch (overflowErr) {
              const overflowNorm = this.handleProviderError(overflowErr);
              if (overflowNorm.category === 'ABORTED') throw overflowErr;
            }
          }
        }

        if (this.canFallbackToIndependentProvider(normalized, request)) {
          if (this.geminiFallbackProvider) {
            const startedAt = Date.now();
            try {
              const res = await this.geminiFallbackProvider.generateResponse({
                ...request,
                model: this.resolveGeminiFallbackModel(request, normalized),
              });
              this.usageTracker.record({
                requestId: request.requestId || `req-${Date.now()}`,
                idempotencyKey: request.idempotencyKey,
                studentId: request.studentId,
                studentPlan: request.studentPlan,
                workspaceId: request.workspaceId,
                provider: this.geminiFallbackProvider.name,
                model: res.model,
                credentialId: res.credentialId,
                endpointTag: `${request.endpointTag}.fallback`,
                inputTokens: res.usage?.inputTokens ?? 0,
                outputTokens: res.usage?.outputTokens ?? 0,
                totalTokens: res.usage?.totalTokens ?? 0,
                durationMs: Date.now() - startedAt,
                status: 'completed',
                retryCount: 1,
              });
              return res;
            } catch (geminiErr) {
              if (!this.fallbackProvider || request.allowPaidFallback === false) throw geminiErr;
            }
          }

          if (this.fallbackProvider && request.allowPaidFallback !== false && !request.fallbackPreferCheap) {
            const startedAt = Date.now();
            const res = await this.fallbackProvider.generateResponse({
              ...request,
              model: XAI_CONFIG.model,
            });
            this.usageTracker.record({
              requestId: request.requestId || `req-${Date.now()}`,
              idempotencyKey: request.idempotencyKey,
              studentId: request.studentId,
              studentPlan: request.studentPlan,
              workspaceId: request.workspaceId,
              provider: this.fallbackProvider.name,
              model: res.model,
              credentialId: res.credentialId,
              endpointTag: `${request.endpointTag}.fallback`,
              inputTokens: res.usage?.inputTokens ?? 0,
              outputTokens: res.usage?.outputTokens ?? 0,
              totalTokens: res.usage?.totalTokens ?? 0,
              durationMs: Date.now() - startedAt,
              status: 'completed',
              retryCount: 1,
            });
            return res;
          }
        }
        const errMeta = err as { provider?: string; model?: string; credentialId?: string; retryCount?: number };
        this.usageTracker.record({
          requestId: request.requestId || `req-${Date.now()}`,
          idempotencyKey: request.idempotencyKey,
          studentId: request.studentId,
          studentPlan: request.studentPlan,
          workspaceId: request.workspaceId,
          provider: errMeta.provider || this.name,
          model: errMeta.model || request.model || this.defaultModel,
          credentialId: errMeta.credentialId || 'none',
          endpointTag: request.endpointTag,
          inputTokens: 0,
          outputTokens: 0,
          totalTokens: 0,
          durationMs: 0,
          status: normalized.category === 'ABORTED' ? 'aborted' : 'failed',
          retryCount: errMeta.retryCount ?? 0,
          errorCode: normalized.code,
        });
        throw err;
      }
    })();

    if (request.idempotencyKey) {
      this.inFlightGenerate.set(request.idempotencyKey, work);
      work.finally(() => this.inFlightGenerate.delete(request.idempotencyKey!)).catch(() => {});
    }

    return work;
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
    if (request.idempotencyKey) {
      if (this.activeStreamKeys.has(request.idempotencyKey)) {
        throw Object.assign(new Error('This request is already generating.'), {
          status: 409,
          code: 'duplicate_in_flight',
          category: 'UNKNOWN',
          retryable: false,
          afterFirstToken: false,
        });
      }
      this.activeStreamKeys.add(request.idempotencyKey);
    }

    try {
      if (this.shouldUseCerebrasFirst(request) && this.cerebrasProvider) {
        let cerebrasEmittedToken = false;
        try {
          return await this.cerebrasProvider.streamResponse(request, {
            ...callbacks,
            onDelta: (delta) => {
              if (delta) cerebrasEmittedToken = true;
              callbacks.onDelta(delta);
            },
          });
        } catch (cerebrasErr) {
          const cNorm = this.handleProviderError(cerebrasErr);
          if (cerebrasEmittedToken || cNorm.category === 'ABORTED') {
            throw cerebrasErr;
          }
          if (this.hasImageInput(request.input)) {
            console.warn(
              `[AI Orchestrator] Cerebras vision stream failed (${cNorm.code}): ${cNorm.message}`
            );
            throw cerebrasErr;
          }
          console.warn(
            `[AI Orchestrator] Cerebras stream failed before first token (${cNorm.code}); falling back cleanly.`
          );
          const hasGroqKeys =
            this.credentialManager.getCount('paid') > 0 ||
            this.credentialManager.getCount('free') > 0;
          if (!hasGroqKeys) {
            throw cerebrasErr;
          }
        }
      }
      return await this.primaryProvider.streamResponse(request, callbacks);
    } catch (err) {
      const anyErr = err as { afterFirstToken?: boolean; model?: string };
      const normalized = this.handleProviderError(err);

      // Fast in-Groq multi-model streaming failover ONLY before the first token is emitted:
      // Each Groq model has its own independent rate-limit bucket per key (120B -> 20B -> llama-3.3-70b-versatile).
      if (!anyErr?.afterFirstToken && this.shouldTryGroqOverflowModel(normalized)) {
        const overflowModels = this.getGroqOverflowModels(request, anyErr?.model);
        for (const candidateModel of overflowModels) {
          let overflowEmittedToken = false;
          try {
            return await this.primaryProvider.streamResponse(
              {
                ...request,
                model: candidateModel,
              },
              {
                ...callbacks,
                onDelta: (delta) => {
                  if (delta) overflowEmittedToken = true;
                  callbacks.onDelta(delta);
                },
              }
            );
          } catch (overflowErr) {
            const overflowAnyErr = overflowErr as { afterFirstToken?: boolean };
            const overflowNorm = this.handleProviderError(overflowErr);
            if (
              overflowEmittedToken ||
              overflowAnyErr?.afterFirstToken ||
              overflowNorm.category === 'ABORTED'
            ) {
              throw overflowErr;
            }
          }
        }
      }

      // Failover to independent provider ONLY before the first token is emitted and within fallback budget
      if (!anyErr?.afterFirstToken && this.canFallbackToIndependentProvider(normalized, request)) {
        if (this.geminiFallbackProvider) {
          const startedAt = Date.now();
          let geminiEmittedToken = false;
          try {
            const res = await this.geminiFallbackProvider.streamResponse(
              {
                ...request,
                model: this.resolveGeminiFallbackModel(request),
              },
              {
                ...callbacks,
                onDelta: (delta) => {
                  if (delta) geminiEmittedToken = true;
                  callbacks.onDelta(delta);
                },
              }
            );
            this.usageTracker.record({
              requestId: request.requestId || `req-${Date.now()}`,
              idempotencyKey: request.idempotencyKey,
              studentId: request.studentId,
              studentPlan: request.studentPlan,
              workspaceId: request.workspaceId,
              provider: this.geminiFallbackProvider.name,
              model: res.model,
              credentialId: res.credentialId,
              endpointTag: `${request.endpointTag}.fallback`,
              inputTokens: res.usage?.inputTokens ?? 0,
              outputTokens: res.usage?.outputTokens ?? 0,
              totalTokens: res.usage?.totalTokens ?? 0,
              durationMs: Date.now() - startedAt,
              status: res.completed ? 'completed' : 'partial',
              retryCount: 1,
            });
            return res;
          } catch (geminiErr) {
            if (geminiEmittedToken || !this.fallbackProvider || request.allowPaidFallback === false) {
              throw geminiErr;
            }
          }
        }

        if (this.fallbackProvider && request.allowPaidFallback !== false && !request.fallbackPreferCheap) {
          const startedAt = Date.now();
          const res = await this.fallbackProvider.streamResponse(
            {
              ...request,
              model: XAI_CONFIG.model,
            },
            callbacks
          );
          this.usageTracker.record({
            requestId: request.requestId || `req-${Date.now()}`,
            idempotencyKey: request.idempotencyKey,
            studentId: request.studentId,
            studentPlan: request.studentPlan,
            workspaceId: request.workspaceId,
            provider: this.fallbackProvider.name,
            model: res.model,
            credentialId: res.credentialId,
            endpointTag: `${request.endpointTag}.fallback`,
            inputTokens: res.usage?.inputTokens ?? 0,
            outputTokens: res.usage?.outputTokens ?? 0,
            totalTokens: res.usage?.totalTokens ?? 0,
            durationMs: Date.now() - startedAt,
            status: res.completed ? 'completed' : 'partial',
            retryCount: 1,
          });
          return res;
        }
      }

      if (!anyErr?.afterFirstToken) {
        const errMeta = err as { provider?: string; model?: string; credentialId?: string; retryCount?: number };
        this.usageTracker.record({
          requestId: request.requestId || `req-${Date.now()}`,
          idempotencyKey: request.idempotencyKey,
          studentId: request.studentId,
          studentPlan: request.studentPlan,
          workspaceId: request.workspaceId,
          provider: errMeta.provider || this.name,
          model: errMeta.model || request.model || this.defaultModel,
          credentialId: errMeta.credentialId || 'none',
          endpointTag: request.endpointTag,
          inputTokens: 0,
          outputTokens: 0,
          totalTokens: 0,
          durationMs: 0,
          status: normalized.category === 'ABORTED' ? 'aborted' : 'failed',
          retryCount: errMeta.retryCount ?? 0,
          errorCode: normalized.code,
        });
      }

      throw err;
    } finally {
      if (request.idempotencyKey) {
        this.activeStreamKeys.delete(request.idempotencyKey);
      }
    }
  }

  async extractFileWithUpload(params: {
    filename: string;
    mimeType: string;
    base64Data: string;
    prompt: string;
    jsonSchema?: AIProviderGenerateRequest['jsonSchema'];
    studentPlan?: 'free' | 'pro' | 'plus';
    allowPaidFallback?: boolean;
  }): Promise<AIProviderGenerateResponse> {
    if (!this.isPaidTierRequest(params)) {
      throw Object.assign(
        new Error(
          'Scanned image-only PDFs require Pro or Plus OCR extraction. Please upload a digital PDF, DOCX, PPTX, or TXT/MD file, or upgrade to Pro.'
        ),
        { status: 403, code: 'paid_ocr_required', category: 'UNSUPPORTED_MODALITY', retryable: false }
      );
    }
    if (this.geminiFallbackProvider) {
      return this.geminiFallbackProvider.extractFileWithUpload(params);
    }
    if (this.fallbackProvider?.extractFileWithUpload && params.jsonSchema) {
      return this.fallbackProvider.extractFileWithUpload({
        ...params,
        jsonSchema: params.jsonSchema,
      });
    }
    throw Object.assign(
      new Error(
        'This scanned PDF has no embedded text. Please upload a digital PDF, DOCX, TXT/MD file, or enable an independent multimodal fallback provider.'
      ),
      { status: 400, code: 'unsupported_modality', category: 'UNSUPPORTED_MODALITY', retryable: false }
    );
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
    allowPaidFallback?: boolean;
  }): Promise<{ text: string; provider: string; model: string; credentialId: string }> {
    try {
      return await this.primaryProvider.transcribeAudio(params);
    } catch (err) {
      if (this.geminiFallbackProvider && this.isPaidTierRequest(params)) {
        const startedAt = Date.now();
        const res = await this.geminiFallbackProvider.transcribeAudio(params);
        this.usageTracker.record({
          requestId: params.requestId || `stt-fb-${Date.now()}`,
          studentId: params.studentId,
          studentPlan: params.studentPlan,
          workspaceId: params.workspaceId,
          provider: this.geminiFallbackProvider.name,
          model: res.model,
          credentialId: res.credentialId,
          endpointTag: 'audio.transcribe.fallback',
          inputTokens: 0,
          outputTokens: 0,
          totalTokens: 0,
          durationMs: Date.now() - startedAt,
          status: 'completed',
          retryCount: 1,
        });
        return res;
      }
      throw err;
    }
  }

  getHealthReport(): {
    primary: ProviderHealthSnapshot;
    freeGroqKeyCount: number;
    paidGroqKeyCount: number;
    cerebrasConfigured: boolean;
    cerebrasKeyCount: number;
    cerebrasModels: { primary: string; overflow: string; vision: string };
    paidRoutingMode: 'cerebras_paid_engine' | 'isolated_paid_pool' | 'shared_free_pool_fallback';
    independentFallbackConfigured: boolean;
    geminiConfigured: boolean;
    activeFallbackProvider: 'gemini' | 'grok' | null;
    usageSummary: ReturnType<UsageTracker['getSummary']>;
    recentUsage: UsageAuditRecord[];
  } {
    const freeGroqKeyCount = this.credentialManager.getCount('free');
    const paidGroqKeyCount = this.credentialManager.getCount('paid');
    const cerebrasKeyCount = this.cerebrasProvider?.getKeyCount() ?? 0;
    const cerebrasConfigured = cerebrasKeyCount > 0;
    const paidRoutingMode = cerebrasConfigured
      ? 'cerebras_paid_engine'
      : paidGroqKeyCount > 0
        ? 'isolated_paid_pool'
        : 'shared_free_pool_fallback';
    return {
      primary: this.healthManager.getSnapshot('groq', this.credentialManager),
      freeGroqKeyCount,
      paidGroqKeyCount,
      cerebrasConfigured,
      cerebrasKeyCount,
      cerebrasModels: {
        primary: CEREBRAS_CONFIG.primaryModel,
        overflow: CEREBRAS_CONFIG.overflowModel,
        vision: CEREBRAS_CONFIG.visionModel,
      },
      paidRoutingMode,
      independentFallbackConfigured: this.hasAnyFallbackProvider(),
      geminiConfigured: Boolean(this.geminiFallbackProvider),
      activeFallbackProvider: this.geminiFallbackProvider ? 'gemini' : this.fallbackProvider ? 'grok' : null,
      usageSummary: this.usageTracker.getSummary(),
      recentUsage: this.usageTracker.getRecentRecords(25),
    };
  }
}
