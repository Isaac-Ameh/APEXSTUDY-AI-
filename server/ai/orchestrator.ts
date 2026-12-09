import { GROQ_CONFIG, hasIndependentFallbackConfigured, XAI_CONFIG } from './config';
import { CredentialManager } from './credentialManager';
import { GrokProvider } from './grokProvider';
import { GroqProvider } from './groqProvider';
import { ProviderHealthManager } from './healthManager';
import {
  AIProvider,
  AIProviderGenerateRequest,
  AIProviderGenerateResponse,
  AIProviderStreamCallbacks,
  AIProviderStreamRequest,
  AIUsageMetrics,
  NormalizedProviderError,
  ProviderHealthSnapshot,
  UsageAuditRecord,
} from './types';
import { UsageTracker } from './usageTracker';

export class AIOrchestrator implements AIProvider {
  readonly name = 'groq';
  readonly defaultModel = GROQ_CONFIG.primaryModel;

  private readonly inFlightGenerate = new Map<string, Promise<AIProviderGenerateResponse>>();
  private readonly activeStreamKeys = new Set<string>();
  private readonly fallbackProvider: GrokProvider | null;

  constructor(
    readonly credentialManager = new CredentialManager(),
    readonly healthManager = new ProviderHealthManager(),
    readonly usageTracker = new UsageTracker(),
    private readonly primaryProvider = new GroqProvider(credentialManager, healthManager, usageTracker),
    fallbackProvider?: GrokProvider | null
  ) {
    this.fallbackProvider =
      fallbackProvider !== undefined
        ? fallbackProvider
        : hasIndependentFallbackConfigured()
          ? new GrokProvider()
          : null;
  }

  countUsage(rawUsage: unknown, model = this.defaultModel, credentialId?: string): AIUsageMetrics | null {
    return this.primaryProvider.countUsage(rawUsage, model, credentialId);
  }

  handleProviderError(err: unknown): NormalizedProviderError {
    return this.primaryProvider.handleProviderError(err);
  }

  private canFallbackToIndependentProvider(err: NormalizedProviderError): boolean {
    if (!this.fallbackProvider) return false;
    // Never downgrade or cross providers on user abort or missing config unless fallback is genuinely independent
    if (err.category === 'ABORTED' || err.category === 'TOKEN_LIMIT') return false;
    // Only fail over when primary provider lacks capacity/outage/auth/unsupported modality and independent fallback exists
    return (
      err.category === 'PROVIDER_OUTAGE' ||
      err.category === 'RATE_LIMIT' ||
      err.category === 'QUOTA_EXHAUSTED' ||
      err.category === 'NETWORK_TIMEOUT' ||
      err.category === 'UNSUPPORTED_MODALITY' ||
      (err.category === 'MISSING_CONFIG' && hasIndependentFallbackConfigured())
    );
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
        return await this.primaryProvider.generateResponse(request);
      } catch (err) {
        const normalized = this.primaryProvider.handleProviderError(err);
        if (this.canFallbackToIndependentProvider(normalized) && this.fallbackProvider) {
          const startedAt = Date.now();
          const res = await this.fallbackProvider.generateResponse({
            ...request,
            model: XAI_CONFIG.model,
          });
          this.usageTracker.record({
            requestId: request.requestId || `req-${Date.now()}`,
            idempotencyKey: request.idempotencyKey,
            studentId: request.studentId,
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
      return await this.primaryProvider.streamResponse(request, callbacks);
    } catch (err) {
      const anyErr = err as { afterFirstToken?: boolean };
      const normalized = this.primaryProvider.handleProviderError(err);

      // Failover to independent provider ONLY before the first token is emitted
      if (!anyErr?.afterFirstToken && this.canFallbackToIndependentProvider(normalized) && this.fallbackProvider) {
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
    jsonSchema: AIProviderGenerateRequest['jsonSchema'];
  }): Promise<AIProviderGenerateResponse> {
    if (this.fallbackProvider?.extractFileWithUpload) {
      return this.fallbackProvider.extractFileWithUpload(params);
    }
    throw Object.assign(
      new Error(
        'This scanned PDF has no embedded text. Please upload a digital PDF, DOCX, TXT/MD file, or enable an independent multimodal fallback provider.'
      ),
      { status: 400, code: 'unsupported_modality', category: 'UNSUPPORTED_MODALITY', retryable: false }
    );
  }

  getHealthReport(): {
    primary: ProviderHealthSnapshot;
    independentFallbackConfigured: boolean;
    usageSummary: ReturnType<UsageTracker['getSummary']>;
    recentUsage: UsageAuditRecord[];
  } {
    return {
      primary: this.healthManager.getSnapshot('groq', this.credentialManager),
      independentFallbackConfigured: Boolean(this.fallbackProvider),
      usageSummary: this.usageTracker.getSummary(),
      recentUsage: this.usageTracker.getRecentRecords(25),
    };
  }
}
