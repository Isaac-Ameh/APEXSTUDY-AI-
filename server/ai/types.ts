export type AIReasoningEffort = 'low' | 'medium' | 'high';

export type HealthState = 'AVAILABLE' | 'DEGRADED' | 'RATE_LIMITED' | 'UNHEALTHY' | 'DISABLED';

export type ModelTier = 'primary_high' | 'secondary_fast';

export type StudentPlan = 'free' | 'plus' | 'pro';
export type CredentialPool = 'free' | 'paid';

export type RequestComplexity =
  | 'lesson'
  | 'evaluation'
  | 'exam_generation'
  | 'exam_review'
  | 'revision'
  | 'hint'
  | 'outline'
  | 'extraction'
  | 'theory_grading'
  | 'chat';

export type ErrorCategory =
  | 'AUTH_ERROR'
  | 'PERMISSION_ERROR'
  | 'RATE_LIMIT'
  | 'PROVIDER_OUTAGE'
  | 'NETWORK_TIMEOUT'
  | 'INVALID_MODEL'
  | 'QUOTA_EXHAUSTED'
  | 'TOKEN_LIMIT'
  | 'INCOMPLETE_STREAM'
  | 'UNSUPPORTED_MODALITY'
  | 'MISSING_CONFIG'
  | 'ABORTED'
  | 'UNKNOWN';

export type AIContentPart =
  | { type: 'input_text'; text: string }
  | { type: 'input_image'; imageUrl: string }
  | { type: 'input_file'; fileId: string };

export interface AIMessageInput {
  role: 'system' | 'user' | 'assistant';
  content: string | AIContentPart[];
}

export interface AIJsonSchemaFormat {
  name: string;
  schema: Record<string, unknown>;
  strict?: boolean;
}

export interface RateLimitSnapshot {
  limitRequests?: number;
  limitTokens?: number;
  remainingRequests?: number;
  remainingTokens?: number;
  resetRequestsMs?: number;
  resetTokensMs?: number;
  retryAfterMs?: number;
  observedAt: number;
}

export interface AIUsageMetrics {
  provider: string;
  model: string;
  credentialId?: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  reasoningTokens?: number;
  estimatedCostUsd?: number;
}

export interface NormalizedProviderError {
  status: number;
  code: string;
  category: ErrorCategory;
  message: string;
  retryable: boolean;
  shouldRotateCredential: boolean;
  sharedOrgExhausted: boolean;
  retryAfterMs?: number;
  rateLimit?: RateLimitSnapshot;
}

export interface CredentialRecord {
  id: string;
  slot: number;
  pool: CredentialPool;
  secret: string;
  orgGroup: string;
  health: HealthState;
  cooldownUntil: number | null;
  consecutiveFailures: number;
  authFailures: number;
  rateLimitHits: number;
  totalRequests: number;
  lastUsedAt: number | null;
  lastErrorCode?: string;
  lastRateLimit?: RateLimitSnapshot;
}

export interface CredentialPublicStatus {
  id: string;
  slot: number;
  pool: CredentialPool;
  orgGroup: string;
  health: HealthState;
  cooldownUntil: number | null;
  consecutiveFailures: number;
  authFailures: number;
  rateLimitHits: number;
  totalRequests: number;
  lastUsedAt: number | null;
  lastErrorCode?: string;
  lastRateLimit?: RateLimitSnapshot;
}

export interface ProviderHealthSnapshot {
  provider: string;
  health: HealthState;
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  authFailures: number;
  rateLimitResponses: number;
  outageFailures: number;
  averageLatencyMs: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCostUsd: number;
  circuitOpenUntil: number | null;
  orgQuotaCooldownUntil: number | null;
  credentials: CredentialPublicStatus[];
}

export interface UsageAuditRecord {
  requestId: string;
  idempotencyKey?: string;
  studentId?: string;
  studentPlan?: StudentPlan;
  workspaceId?: string;
  provider: string;
  model: string;
  credentialId: string;
  endpointTag: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  estimatedCostNgn?: number;
  durationMs: number;
  status: 'completed' | 'partial' | 'aborted' | 'failed';
  retryCount: number;
  errorCode?: string;
  timestamp: string;
}

export interface AIProviderGenerateRequest {
  requestId?: string;
  idempotencyKey?: string;
  studentId?: string;
  workspaceId?: string;
  studentPlan?: StudentPlan;
  ecoModeActive?: boolean;
  allowPaidFallback?: boolean;
  fallbackPreferCheap?: boolean;
  endpointTag: string;
  model?: string;
  preferredTier?: ModelTier;
  allowModelDowngrade?: boolean;
  instructions?: string;
  input: string | AIMessageInput[];
  jsonSchema?: AIJsonSchemaFormat;
  reasoningEffort?: AIReasoningEffort;
  temperature?: number;
  maxOutputTokens?: number;
  signal?: AbortSignal;
}

export interface AIProviderGenerateResponse {
  text: string;
  usage: AIUsageMetrics | null;
  responseId?: string;
  provider: string;
  model: string;
  credentialId: string;
  retryCount: number;
}

export interface AIProviderStreamRequest {
  requestId?: string;
  idempotencyKey?: string;
  studentId?: string;
  workspaceId?: string;
  studentPlan?: StudentPlan;
  ecoModeActive?: boolean;
  allowPaidFallback?: boolean;
  fallbackPreferCheap?: boolean;
  endpointTag: string;
  model?: string;
  preferredTier?: ModelTier;
  allowModelDowngrade?: boolean;
  instructions?: string;
  input: string | AIMessageInput[];
  reasoningEffort?: AIReasoningEffort;
  maxOutputTokens?: number;
  signal?: AbortSignal;
}

export interface AIProviderStreamCallbacks {
  onDelta: (delta: string) => void;
  onUsage?: (usage: AIUsageMetrics) => void;
  onAttemptMeta?: (meta: { provider: string; model: string; credentialId: string; retryCount: number }) => void;
}

export interface AIProvider {
  readonly name: string;
  readonly defaultModel: string;
  generateResponse(request: AIProviderGenerateRequest): Promise<AIProviderGenerateResponse>;
  streamResponse(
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
  }>;
  extractFileWithUpload?(params: {
    filename: string;
    mimeType: string;
    base64Data: string;
    prompt: string;
    jsonSchema?: AIJsonSchemaFormat;
    studentPlan?: 'free' | 'pro' | 'plus';
    allowPaidFallback?: boolean;
  }): Promise<AIProviderGenerateResponse>;
  transcribeAudio?(params: {
    audioBase64: string;
    mimeType: string;
    filename?: string;
    language?: string;
  }): Promise<{ text: string; provider: string; model: string; credentialId: string }>;
  countUsage(rawUsage: unknown, model?: string, credentialId?: string): AIUsageMetrics | null;
  handleProviderError(err: unknown): NormalizedProviderError;
}
