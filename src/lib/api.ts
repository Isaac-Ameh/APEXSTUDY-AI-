import {
  AIReviewReport,
  BillingCycle,
  EvaluationFeedback,
  ExamFormat,
  ExamQuestionObjective,
  ExamQuestionTheory,
  LearningState,
  LearningStyle,
  LessonActionMode,
  LessonPayload,
  PaymentInvoiceRecord,
  PlanId,
  StudyGoal,
  SubscriptionPlanPublic,
  SubscriptionUsageStatus,
  TutorLoadingStage,
  TutorStreamStatePayload,
  UploadedMaterial,
  Workspace,
} from '../types';

let authTokenGetter: ((forceRefresh?: boolean) => Promise<string | null>) | null = null;

export function setApiAuthTokenGetter(
  getter: ((forceRefresh?: boolean) => Promise<string | null>) | null
) {
  authTokenGetter = getter;
}

async function getAuthHeaders(forceRefresh = false): Promise<Record<string, string>> {
  if (!authTokenGetter) return {};
  try {
    const token = await authTokenGetter(forceRefresh);
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

export class ApiError extends Error {
  status: number;
  code?: string;
  limitType?: string;
  category?: string;
  retryable?: boolean;

  constructor(
    message: string,
    opts: {
      status: number;
      code?: string;
      limitType?: string;
      category?: string;
      retryable?: boolean;
    }
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = opts.status;
    this.code = opts.code;
    this.limitType = opts.limitType;
    this.category = opts.category;
    this.retryable = opts.retryable;
  }
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const send = async (forceRefresh: boolean) => {
    const authHeaders = await getAuthHeaders(forceRefresh);
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders },
      body: JSON.stringify(body),
    });
  };
  let res = await send(false);
  if (res.status === 401 && authTokenGetter) {
    res = await send(true);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    let fallbackMsg = `Request failed (${res.status})`;
    if (res.status === 413) {
      fallbackMsg = 'This file is too large to upload directly. Try upgrading your plan or pasting your course topics instead.';
    } else if (res.status === 429 || res.status === 503) {
      fallbackMsg = 'ApexStudy AI is experiencing high traffic right now. Please try again in a few seconds, or upgrade for priority access.';
    }
    throw new ApiError(data?.error || fallbackMsg, {
      status: res.status,
      code: typeof data?.code === 'string' ? data.code : res.status === 429 ? 'rate_limit' : undefined,
      limitType: typeof data?.limitType === 'string' ? data.limitType : undefined,
      category: typeof data?.category === 'string' ? data.category : undefined,
      retryable: typeof data?.retryable === 'boolean' ? data.retryable : res.status >= 500 || res.status === 429,
    });
  }
  return data as T;
}

export interface RevisionContextPayload {
  attemptId?: string;
  scoreSummary?: string;
  timeUsedLabel?: string;
  observedPerformance?: Array<{ label: string; detail: string }>;
  hypothesisSummary?: string;
  activePriority?: {
    index: number;
    title: string;
    priorityLevel: string;
    topicTitle: string;
  };
  allPriorities?: Array<{
    title: string;
    priorityLevel: string;
    topicTitle: string;
    mastered?: boolean;
  }>;
  missedQuestions?: Array<{
    kind: 'objective' | 'theory';
    topicTitle: string;
    prompt: string;
    studentChoice?: string;
    correctChoice?: string;
    feedback?: string;
  }>;
}

export interface StreamTutorRequest {
  requestId?: string;
  idempotencyKey?: string;
  studentId?: string;
  workspaceId?: string;
  continuationMode?: 'fresh' | 'continue';
  partialAssistantText?: string;
  requestType: 'lesson' | 'chat' | 'hint' | 'revision';
  lessonMode?: LessonActionMode;
  topicStatus?: 'not_started' | 'in_progress' | 'completed';
  learningStyle?: LearningStyle;
  easyMode?: boolean;
  studyGoal?: StudyGoal;
  courseTitle: string;
  courseCode?: string;
  institutionContext?: string;
  customInstructions?: string;
  examStyle?: string;
  topicIndex: number;
  totalTopics: number;
  topicTitle: string;
  topicSummary?: string;
  topicParts?: string[];
  currentPartIndex?: number;
  outlineTitles?: string[];
  checkQuestions?: string[];
  learningState?: LearningState;
  materials?: UploadedMaterial[];
  recentHistory?: Array<{ role: string; text: string }>;
  studentMessage: string;
  imageBase64?: string;
  imageMimeType?: string;
  revisionPriorities?: string[];
  revisionContext?: RevisionContextPayload;
}

export class StreamApiError extends Error {
  status?: number;
  code?: string;
  limitType?: string;
  category?: string;
  retryable?: boolean;
  requestId?: string;
  afterFirstToken: boolean;
  partialPreserved: boolean;

  constructor(
    message: string,
    opts?: {
      status?: number;
      code?: string;
      limitType?: string;
      category?: string;
      retryable?: boolean;
      requestId?: string;
      afterFirstToken?: boolean;
      partialPreserved?: boolean;
    }
  ) {
    super(message);
    this.name = 'StreamApiError';
    this.status = opts?.status;
    this.code = opts?.code;
    this.limitType = opts?.limitType;
    this.category = opts?.category;
    this.retryable = opts?.retryable;
    this.requestId = opts?.requestId;
    this.afterFirstToken = Boolean(opts?.afterFirstToken);
    this.partialPreserved = Boolean(opts?.partialPreserved);
  }
}

export async function streamTutorApi(
  payload: StreamTutorRequest,
  handlers: {
    onToken: (delta: string) => void;
    onStatus?: (status: { stage: TutorLoadingStage; label?: string }) => void;
    onMeta?: (meta: { provider: string; model: string; retryCount?: number }) => void;
    onState?: (state: TutorStreamStatePayload) => void;
    onUsage?: (usage: {
      inputTokens: number;
      outputTokens: number;
      totalTokens: number;
      model?: string;
      provider?: string;
      estimatedCostUsd?: number;
    }) => void;
    signal?: AbortSignal;
  }
): Promise<void> {
  const authHeaders = await getAuthHeaders();
  const res = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders },
    body: JSON.stringify(payload),
    signal: handlers.signal,
  });

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new StreamApiError(data?.error || `Stream request failed (${res.status})`, {
      status: res.status,
      code: data?.code,
      limitType: data?.limitType,
      category: data?.category,
      retryable: data?.retryable,
      requestId: data?.requestId,
      afterFirstToken: false,
      partialPreserved: false,
    });
  }

  if (!res.body) {
    throw new Error('Streaming response body is unavailable.');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let receivedDone = false;
  let emittedAnyToken = false;

  const processFrame = (frame: string) => {
    const lines = frame.split('\n');
    let eventName = 'message';
    const dataLines: string[] = [];

    for (const line of lines) {
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }

    if (dataLines.length === 0) return;
    const rawData = dataLines.join('\n');
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(rawData) as Record<string, unknown>;
    } catch {
      return;
    }

    if (eventName === 'token' && typeof parsed.delta === 'string') {
      if (parsed.delta.length > 0) emittedAnyToken = true;
      handlers.onToken(parsed.delta);
    } else if (eventName === 'status' && typeof parsed.stage === 'string') {
      handlers.onStatus?.({
        stage: parsed.stage as TutorLoadingStage,
        label: typeof parsed.label === 'string' ? parsed.label : undefined,
      });
    } else if (eventName === 'meta') {
      handlers.onMeta?.(parsed as unknown as { provider: string; model: string; retryCount?: number });
    } else if (eventName === 'state') {
      handlers.onState?.(parsed as unknown as TutorStreamStatePayload);
    } else if (eventName === 'usage') {
      handlers.onUsage?.(
        parsed as unknown as {
          inputTokens: number;
          outputTokens: number;
          totalTokens: number;
          model?: string;
          provider?: string;
          estimatedCostUsd?: number;
        }
      );
    } else if (eventName === 'error') {
      throw new StreamApiError(
        typeof parsed.message === 'string'
          ? parsed.message
          : 'ApexStudy AI is experiencing high traffic right now. Please try again in a few seconds.',
        {
          code: typeof parsed.code === 'string' ? parsed.code : undefined,
          limitType: typeof parsed.limitType === 'string' ? parsed.limitType : undefined,
          category: typeof parsed.category === 'string' ? parsed.category : undefined,
          retryable: typeof parsed.retryable === 'boolean' ? parsed.retryable : undefined,
          requestId: typeof parsed.requestId === 'string' ? parsed.requestId : undefined,
          afterFirstToken: Boolean(parsed.afterFirstToken ?? emittedAnyToken),
          partialPreserved: Boolean(parsed.partialPreserved ?? emittedAnyToken),
        }
      );
    } else if (eventName === 'done') {
      receivedDone = true;
    }
  };

  while (true) {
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

  if (buffer.trim()) {
    processFrame(buffer);
  }

  if (!receivedDone) {
    throw new StreamApiError('Connection closed before the response finished generating.', {
      code: 'incomplete_stream',
      afterFirstToken: emittedAnyToken,
      partialPreserved: emittedAnyToken,
    });
  }
}

export async function extractMaterialApi(payload: {
  filename: string;
  mimeType: string;
  base64Data?: string;
  textContent?: string;
  fileRole: 'notes' | 'outline' | 'past_questions';
  originalFileSizeBytes?: number;
  clientExtracted?: boolean;
  pageCount?: number;
  scannedSampleImages?: Array<{ mimeType: string; base64: string; pageNumber?: number }>;
}): Promise<{
  status: 'extracted' | 'failed';
  extractedText?: string;
  label: string;
  errorMessage?: string;
}> {
  return postJson('/api/materials/extract', payload);
}

export async function generateOutlineApi(payload: {
  workspaceName: string;
  courseCode?: string;
  institutionContext?: string;
  materials: UploadedMaterial[];
}): Promise<{
  origin: 'provided' | 'inferred';
  topics: Array<{ title: string; summary: string; parts?: string[]; sourceRef: string }>;
}> {
  return postJson('/api/outlines/generate', payload);
}

export interface InlineTheoryGradeResult {
  verdict: 'correct' | 'partial' | 'needs_work';
  scorePercent: number;
  feedback: string;
  matchedPoints: string[];
  missedPoints: string[];
}

export async function gradeInlineCheckApi(payload: {
  question: string;
  studentAnswer: string;
  modelAnswer?: string;
  keyPoints?: string[];
  topicTitle?: string;
  courseTitle?: string;
}): Promise<InlineTheoryGradeResult> {
  return postJson('/api/tutor/grade-check', payload);
}

export async function generateLessonApi(payload: {
  courseTitle: string;
  courseCode?: string;
  institutionContext?: string;
  customInstructions?: string;
  examStyle?: string;
  topicIndex: number;
  totalTopics: number;
  topicTitle: string;
  topicSummary?: string;
  groundingContext?: string;
}): Promise<{ lesson: LessonPayload }> {
  return postJson('/api/tutor/lesson', payload);
}

export async function sendTutorMessageApi(payload: {
  mode: 'auto' | 'evaluate' | 'hint' | 'revision';
  courseTitle: string;
  topicTitle: string;
  topicIndex: number;
  totalTopics: number;
  checkQuestions?: string[];
  studentMessage: string;
  imageBase64?: string;
  imageMimeType?: string;
  recentHistory?: Array<{ role: string; text: string }>;
  groundingContext?: string;
  revisionPriorities?: string[];
}): Promise<
  | { kind: 'hint'; hintText: string }
  | {
      kind: 'revision';
      revision: {
        heading: string;
        explanationParagraphs: string[];
        practiceQuestions: string[];
      };
    }
  | {
      kind: 'followup';
      answerParagraphs?: string[];
      continuityTopicTitle?: string;
    }
  | ({ kind: 'evaluation' } & EvaluationFeedback)
> {
  return postJson('/api/tutor/respond', payload);
}

export async function generateExamQuestionsApi(payload: {
  courseTitle: string;
  courseCode?: string;
  studyLevel?: string;
  workspaceId?: string;
  mode?: 'exam' | 'quiz';
  format: ExamFormat;
  questionCount: number;
  objectiveCount?: number;
  theoryCount?: number;
  topics: string[];
  topicDetails?: Array<{
    title: string;
    summary?: string;
    parts?: string[];
    sourceRef?: string;
  }>;
  focusedSubTopic?: string;
  coveredTopics?: string[];
  sparseTopics?: string[];
  groundingContext?: string;
  pastQuestionsContext?: string;
  existingObjectivePrompts?: string[];
  existingObjectiveItems?: Array<{
    topicTitle?: string;
    prompt: string;
    correctOption?: string;
  }>;
  existingTheoryPrompts?: string[];
}): Promise<{
  objectiveQuestions: Array<
    Omit<ExamQuestionObjective, 'id' | 'kind' | 'topicId' | 'marks' | 'provenance' | 'provenanceNote'> & {
      sourceBasis?: 'past_paper_style' | 'course_note_practice';
    }
  >;
  theoryQuestions: Array<
    Omit<ExamQuestionTheory, 'id' | 'kind' | 'topicId' | 'marks' | 'provenance' | 'provenanceNote'> & {
      sourceBasis?: 'past_paper_style' | 'course_note_practice';
    }
  >;
}> {
  return postJson('/api/exams/generate', payload);
}

export async function transcribeAudioApi(payload: {
  audioBase64: string;
  mimeType: string;
  filename?: string;
  language?: string;
  studentId?: string;
  workspaceId?: string;
}): Promise<{ text: string; provider: string; model: string }> {
  return postJson('/api/audio/transcribe', payload);
}

export async function gradeTheoryApi(payload: {
  items: Array<{
    id: string;
    topicTitle: string;
    partAPrompt: string;
    partBPrompt: string;
    subParts?: Array<{ label: string; prompt: string; marks: number }>;
    maxMarks: number;
    markingGuide: string;
    studentAnswer: string;
    imageBase64?: string;
    imageMimeType?: string;
  }>;
}): Promise<{
  graded: Array<{ id: string; marksAwarded: number; maxMarks: number; feedback: string }>;
}> {
  return postJson('/api/exams/grade-theory', payload);
}

export async function generateAIReviewApi(payload: {
  courseTitle: string;
  attemptSummary: unknown;
}): Promise<{ review: Omit<AIReviewReport, 'attemptId' | 'createdAt'> }> {
  return postJson('/api/exams/review', payload);
}

export async function fetchWorkspacesApi(token: string | null): Promise<{
  workspaces: Workspace[];
  storage: string;
}> {
  const res = await fetch('/api/workspaces', {
    method: 'GET',
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Failed to load workspaces (${res.status})`);
  }
  return data as { workspaces: Workspace[]; storage: string };
}

export async function syncAllWorkspacesApi(
  workspaces: Workspace[],
  token: string | null
): Promise<{ workspaces: Workspace[]; storage: string }> {
  const res = await fetch('/api/workspaces', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ workspaces }),
    keepalive: true,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Failed to sync workspaces (${res.status})`);
  }
  return data as { workspaces: Workspace[]; storage: string };
}

export async function upsertWorkspaceApi(
  workspace: Workspace,
  token: string | null
): Promise<{ workspace: Workspace; storage: string }> {
  const res = await fetch(`/api/workspaces/${encodeURIComponent(workspace.id)}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ workspace }),
    keepalive: true,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Failed to save workspace (${res.status})`);
  }
  return data as { workspace: Workspace; storage: string };
}

export async function deleteWorkspaceApi(workspaceId: string, token: string | null): Promise<void> {
  const res = await fetch(`/api/workspaces/${encodeURIComponent(workspaceId)}`, {
    method: 'DELETE',
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    keepalive: true,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Failed to delete workspace (${res.status})`);
  }
}

export interface ReferralDiscountEligibility {
  eligible: boolean;
  discountPercent: number;
  partnerName?: string;
  partnerCode?: string;
}

export async function fetchSubscriptionStatusApi(token?: string | null): Promise<{
  ok: boolean;
  subscription: SubscriptionUsageStatus;
  plans: Record<PlanId, SubscriptionPlanPublic>;
  paystackConfigured: boolean;
  invoices: PaymentInvoiceRecord[];
  referralDiscount?: ReferralDiscountEligibility;
}> {
  const authHeaders = token ? { Authorization: `Bearer ${token}` } : await getAuthHeaders();
  const res = await fetch('/api/subscription/status', {
    method: 'GET',
    headers: authHeaders,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Failed to load subscription status (${res.status})`);
  }
  return data as {
    ok: boolean;
    subscription: SubscriptionUsageStatus;
    plans: Record<PlanId, SubscriptionPlanPublic>;
    paystackConfigured: boolean;
    invoices: PaymentInvoiceRecord[];
    referralDiscount?: ReferralDiscountEligibility;
  };
}

export async function startSubscriptionCheckoutApi(payload: {
  email: string;
  planId: 'pro' | 'plus';
  billingCycle: 'monthly' | 'semester';
  callbackUrl: string;
}): Promise<{
  ok: boolean;
  simulation: boolean;
  authorizationUrl: string;
  reference: string;
  planId: 'pro' | 'plus';
  billingCycle: BillingCycle;
  baseAmountNgn?: number;
  discountPercent?: number;
  amountNgn: number;
}> {
  return postJson('/api/subscription/checkout', payload);
}

export async function verifySubscriptionPaymentApi(payload: {
  reference: string;
  planId?: 'pro' | 'plus';
  billingCycle?: BillingCycle;
}): Promise<{
  ok: boolean;
  simulation?: boolean;
  planId: PlanId;
  billingCycle: BillingCycle;
  renewsOn: string;
  subscription?: SubscriptionUsageStatus | null;
  invoices?: PaymentInvoiceRecord[];
  referralDiscount?: ReferralDiscountEligibility;
}> {
  return postJson('/api/subscription/verify', payload);
}

export interface FounderUsageBucket {
  requests: number;
  tokens: number;
  estimatedCostUsd: number;
  estimatedCostNgn: number;
}

export interface FounderCredentialHealth {
  id: string;
  pool: 'free' | 'paid';
  health: 'AVAILABLE' | 'DEGRADED' | 'COOLDOWN' | 'DISABLED';
  cooldownUntil: number | null;
  consecutiveFailures: number;
  lastErrorCode: string | null;
  lastErrorAt: number | null;
  lastSuccessAt: number | null;
}

export interface FounderUsageDashboard {
  ok: boolean;
  generatedAt: string;
  founderEmail: string;
  dataSource: 'supabase_30d' | 'memory_session';
  usdToNgnRate: number;
  routing: {
    freeGroqKeyCount: number;
    paidGroqKeyCount: number;
    cerebrasConfigured?: boolean;
    cerebrasKeyCount?: number;
    cerebrasModels?: { primary: string; overflow: string; vision: string };
    paidRoutingMode: 'cerebras_paid_engine' | 'isolated_paid_pool' | 'shared_free_pool_fallback';
    geminiConfigured: boolean;
    geminiPolicy: 'pro_and_plus_only';
    activeFallbackProvider: 'gemini' | 'grok' | null;
    paystackMode: 'live' | 'test' | 'unconfigured';
    primaryHealth: 'HEALTHY' | 'DEGRADED' | 'UNAVAILABLE';
    credentials: FounderCredentialHealth[];
  };
  business30d: {
    totalUsers: number;
    activeSubscribers: { free: number; pro: number; plus: number };
    revenue30dNgn: number;
    successfulPayments30d: number;
    aiSpend30dUsd: number;
    aiSpend30dNgn: number;
    netMarginNgn: number;
    netMarginPct: number | null;
  };
  usage30d: {
    totalRequests: number;
    totalTokens: number;
    estimatedCostUsd: number;
    estimatedCostNgn: number;
    byPlan: Record<'free' | 'pro' | 'plus', FounderUsageBucket>;
    byProvider: Record<string, FounderUsageBucket>;
  };
  recentRecords: Array<{
    timestamp: string;
    endpointTag: string;
    planId: string;
    provider: string;
    model: string;
    totalTokens: number;
    estimatedCostUsd: number;
    estimatedCostNgn: number;
    durationMs: number;
    status: string;
    credentialId?: string;
  }>;
}

export async function fetchFounderUsageDashboardApi(): Promise<FounderUsageDashboard> {
  const authHeaders = await getAuthHeaders();
  const res = await fetch('/api/admin/usage-dashboard', {
    method: 'GET',
    headers: authHeaders,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Failed to load founder dashboard (${res.status})`);
  }
  return data as FounderUsageDashboard;
}

export type FeedbackTriggerSource =
  | 'lesson_complete'
  | 'exam_results'
  | 'ai_session'
  | 'manual_settings';

export interface FounderFeedbackItem {
  id: string;
  studentName: string;
  studentEmail: string;
  planId: 'free' | 'pro' | 'plus';
  rating: number;
  tags: string[];
  comment: string;
  triggerSource: FeedbackTriggerSource;
  courseTitle: string;
  workspaceId: string;
  deviceType: 'mobile' | 'desktop';
  emailSent: boolean;
  autoFollowUpSentAt?: string | null;
  founderFollowUpSentAt?: string | null;
  createdAt: string;
}

export interface FounderFeedbackInbox {
  ok: boolean;
  source: 'supabase' | 'memory';
  resendConfigured: boolean;
  feedbackToEmail: string;
  summary: {
    totalCount: number;
    averageRating: number | null;
    issueCount: number;
  };
  items: FounderFeedbackItem[];
}

export async function submitFeedbackApi(payload: {
  rating: number;
  tags: string[];
  comment: string;
  triggerSource: FeedbackTriggerSource;
  courseTitle?: string;
  workspaceId?: string;
  deviceType: 'mobile' | 'desktop';
  studentName?: string;
  whatsappPhone?: string;
}): Promise<{ ok: boolean; id: string; emailSent: boolean; storage: 'supabase' | 'memory' }> {
  return postJson('/api/feedback', payload);
}

export async function fetchFounderFeedbackApi(): Promise<FounderFeedbackInbox> {
  const authHeaders = await getAuthHeaders();
  const res = await fetch('/api/admin/feedback', {
    method: 'GET',
    headers: authHeaders,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Failed to load student feedback (${res.status})`);
  }
  return data as FounderFeedbackInbox;
}

export interface FounderStudentContact {
  userId: string;
  fullName: string;
  email: string;
  whatsappPhone: string | null;
  joinedWhatsApp: boolean;
  institution: string;
  studyLevel: string;
  planId: 'free' | 'pro' | 'plus';
  studyReminderEnabled: boolean;
  studyReminderTime: string | null;
  studyReminderTimezone: string;
  welcomeEmailSentAt: string | null;
  createdAt: string;
}

export interface FounderContactsResponse {
  ok: boolean;
  source: 'supabase' | 'memory';
  resendConfigured: boolean;
  summary: {
    totalUsers: number;
    withWhatsAppCount: number;
    reminderOptInCount: number;
    welcomeEmailsSentCount: number;
  };
  contacts: FounderStudentContact[];
}

export async function fetchFounderContactsApi(): Promise<FounderContactsResponse> {
  const authHeaders = await getAuthHeaders();
  const res = await fetch('/api/admin/contacts', {
    method: 'GET',
    headers: authHeaders,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Failed to load student contacts (${res.status})`);
  }
  return data as FounderContactsResponse;
}

export async function sendFounderFeedbackFollowUpApi(payload: {
  recipients: Array<{ feedbackId: string; email: string; studentName?: string }>;
  subject: string;
  message: string;
  includeWhatsAppButton?: boolean;
}): Promise<{
  ok: boolean;
  requested: number;
  sent: number;
  failed: number;
  sentEmails: string[];
  sentFeedbackIds: string[];
  sentAt: string;
  errorDetail?: string;
}> {
  return postJson('/api/admin/feedback/followup', payload);
}

export async function sendFounderContactEmailsApi(payload: {
  recipients: Array<{ email: string; fullName?: string; userId?: string }>;
  subject: string;
  message: string;
  includeWhatsAppButton?: boolean;
}): Promise<{
  ok: boolean;
  requested: number;
  sent: number;
  failed: number;
  sentEmails: string[];
  errorDetail?: string;
}> {
  return postJson('/api/admin/contacts/email', payload);
}

export type PartnerType = 'ambassador' | 'tutorial';

export interface ReferralLookupResponse {
  valid: boolean;
  code?: string;
  partnerName?: string;
  partnerType?: PartnerType;
}

export interface FounderPartnerStats {
  id: string;
  code: string;
  name: string;
  email: string;
  partnerType: PartnerType;
  institution: string;
  whatsappPhone: string;
  commissionRate: number;
  active: boolean;
  notes: string;
  termsAcceptedAt: string | null;
  termsVersion: string | null;
  payoutBankName: string;
  payoutAccountNumber: string;
  payoutAccountName: string;
  inviteEmailSentAt: string | null;
  createdAt: string;
  totalSignups: number;
  paidUpgrades: number;
  totalEarnedNgn: number;
  pendingPayoutNgn: number;
  paidOutNgn: number;
}

export interface FounderPartnersResponse {
  ok: boolean;
  source: 'supabase' | 'memory';
  tablesReady: boolean;
  summary: {
    totalPartners: number;
    activePartners: number;
    totalReferredSignups: number;
    totalPaidUpgrades: number;
    totalPendingPayoutNgn: number;
    totalPaidOutNgn: number;
  };
  partners: FounderPartnerStats[];
}

export interface PartnerSelfDashboardResponse {
  isPartner: boolean;
  partner?: {
    id: string;
    code: string;
    name: string;
    partnerType: PartnerType;
    institution: string;
    commissionRate: number;
    termsAcceptedAt: string | null;
    termsVersion: string | null;
    payoutBankName: string;
    payoutAccountNumber: string;
    payoutAccountName: string;
    createdAt: string;
  };
  stats?: {
    totalSignups: number;
    paidUpgrades: number;
    totalEarnedNgn: number;
    pendingPayoutNgn: number;
    paidOutNgn: number;
  };
  recentReferrals?: Array<{
    displayName: string;
    institution: string;
    planId: 'free' | 'pro' | 'plus';
    joinedAt: string;
  }>;
  recentCommissions?: Array<{
    id: string;
    planId: string;
    billingCycle: string;
    commissionNgn: number;
    status: 'pending' | 'paid';
    createdAt: string;
    paidAt: string | null;
  }>;
}

export async function lookupReferralCodeApi(code: string): Promise<ReferralLookupResponse> {
  const res = await fetch(`/api/referrals/lookup?code=${encodeURIComponent(code.trim())}`);
  const data = await res.json().catch(() => ({ valid: false }));
  return data as ReferralLookupResponse;
}

export async function fetchMyPartnerDashboardApi(): Promise<PartnerSelfDashboardResponse> {
  const authHeaders = await getAuthHeaders();
  const res = await fetch('/api/partner/me', {
    method: 'GET',
    headers: authHeaders,
  });
  const data = await res.json().catch(() => ({ isPartner: false }));
  if (!res.ok) {
    return { isPartner: false };
  }
  return data as PartnerSelfDashboardResponse;
}

export async function acceptPartnerTermsApi(payload: {
  accepted: boolean;
  payoutBankName?: string;
  payoutAccountNumber?: string;
  payoutAccountName?: string;
}): Promise<{ ok: boolean; termsAcceptedAt: string; termsVersion: string }> {
  return postJson('/api/partner/accept-terms', payload);
}

export async function updatePartnerPayoutDetailsApi(payload: {
  payoutBankName: string;
  payoutAccountNumber: string;
  payoutAccountName: string;
}): Promise<{
  ok: boolean;
  payoutBankName: string;
  payoutAccountNumber: string;
  payoutAccountName: string;
}> {
  const authHeaders = await getAuthHeaders();
  const res = await fetch('/api/partner/payout-details', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...authHeaders },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Failed to save bank payout details (${res.status})`);
  }
  return data as {
    ok: boolean;
    payoutBankName: string;
    payoutAccountNumber: string;
    payoutAccountName: string;
  };
}

export async function fetchFounderPartnersApi(): Promise<FounderPartnersResponse> {
  const authHeaders = await getAuthHeaders();
  const res = await fetch('/api/admin/partners', {
    method: 'GET',
    headers: authHeaders,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Failed to load partners (${res.status})`);
  }
  return data as FounderPartnersResponse;
}

export async function createFounderPartnerApi(payload: {
  name: string;
  email: string;
  code: string;
  partnerType: PartnerType;
  institution?: string;
  whatsappPhone?: string;
  commissionRate?: number;
  notes?: string;
}): Promise<{ ok: boolean; partner: FounderPartnerStats; inviteEmailSent?: boolean }> {
  return postJson('/api/admin/partners', payload);
}

export async function updateFounderPartnerApi(
  partnerId: string,
  payload: {
    active?: boolean;
    commissionRate?: number;
    institution?: string;
    whatsappPhone?: string;
    notes?: string;
  }
): Promise<{ ok: boolean }> {
  const authHeaders = await getAuthHeaders();
  const res = await fetch(`/api/admin/partners/${encodeURIComponent(partnerId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...authHeaders },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Failed to update partner (${res.status})`);
  }
  return data as { ok: boolean };
}

export async function markFounderPartnerPaidApi(
  partnerId: string
): Promise<{ ok: boolean; count: number; totalPaidNgn: number }> {
  return postJson(`/api/admin/partners/${encodeURIComponent(partnerId)}/mark-paid`, {});
}

export async function resendFounderPartnerInviteApi(
  partnerId: string
): Promise<{ ok: boolean; inviteEmailSent: boolean; inviteEmailSentAt?: string }> {
  return postJson(`/api/admin/partners/${encodeURIComponent(partnerId)}/resend-invite`, {});
}

export async function deleteFounderPartnerApi(
  partnerId: string
): Promise<{ ok: boolean; deleted: boolean; emailSent: boolean }> {
  const authHeaders = await getAuthHeaders();
  const res = await fetch(`/api/admin/partners/${encodeURIComponent(partnerId)}`, {
    method: 'DELETE',
    headers: authHeaders,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Failed to delete partner (${res.status})`);
  }
  return data as { ok: boolean; deleted: boolean; emailSent: boolean };
}

export interface SuggestedTopicVideo {
  id: string;
  videoId: string;
  title: string;
  channelTitle: string;
  summary: string;
  thumbnailUrl: string;
  embedUrl: string;
  watchUrl: string;
  source: 'curated' | 'youtube_api';
  durationSeconds?: number;
  durationLabel?: string;
  courseCode?: string;
  topicKeyword?: string;
  createdAt?: string;
}

export interface TopicVideoSuggestionsResponse {
  ok: boolean;
  source: 'curated' | 'youtube_cache' | 'youtube_api' | 'search_fallback';
  youtubeApiConfigured: boolean;
  durationPolicy?: string;
  subTopicTitle?: string;
  query: string;
  youtubeSearchUrl: string;
  videos: SuggestedTopicVideo[];
}

export interface FounderCuratedVideoRecord {
  id: string;
  videoId: string;
  courseCode: string;
  topicKeyword: string;
  title: string;
  channelTitle: string;
  summary: string;
  thumbnailUrl: string;
  embedUrl: string;
  watchUrl: string;
  durationSeconds?: number;
  durationLabel?: string;
  createdByEmail: string;
  createdAt: string;
}

export async function fetchTopicVideosApi(params: {
  courseCode?: string;
  topicTitle?: string;
  subTopicTitle?: string;
  courseTitle?: string;
}): Promise<TopicVideoSuggestionsResponse> {
  const qs = new URLSearchParams();
  if (params.courseCode?.trim()) qs.set('courseCode', params.courseCode.trim());
  if (params.topicTitle?.trim()) qs.set('topicTitle', params.topicTitle.trim());
  if (params.subTopicTitle?.trim()) qs.set('subTopicTitle', params.subTopicTitle.trim());
  if (params.courseTitle?.trim()) qs.set('courseTitle', params.courseTitle.trim());

  const res = await fetch(`/api/videos/suggest?${qs.toString()}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Failed to load topic videos (${res.status})`);
  }
  return data as TopicVideoSuggestionsResponse;
}

export async function fetchFounderCuratedVideosApi(): Promise<{
  ok: boolean;
  youtubeApiConfigured: boolean;
  videos: FounderCuratedVideoRecord[];
}> {
  const authHeaders = await getAuthHeaders();
  const res = await fetch('/api/admin/videos', {
    method: 'GET',
    headers: authHeaders,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Failed to load curated videos (${res.status})`);
  }
  return data as {
    ok: boolean;
    youtubeApiConfigured: boolean;
    videos: FounderCuratedVideoRecord[];
  };
}

export async function saveFounderCuratedVideoApi(payload: {
  youtubeUrl: string;
  courseCode?: string;
  topicKeyword?: string;
  title?: string;
  channelTitle?: string;
  summary?: string;
}): Promise<{ ok: boolean; verifiedViaOEmbed?: boolean; video: FounderCuratedVideoRecord }> {
  return postJson('/api/admin/videos', payload);
}

export async function deleteFounderCuratedVideoApi(
  id: string
): Promise<{ ok: boolean; deleted: boolean; id: string }> {
  const authHeaders = await getAuthHeaders();
  const res = await fetch(`/api/admin/videos/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: authHeaders,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Failed to remove curated video (${res.status})`);
  }
  return data as { ok: boolean; deleted: boolean; id: string };
}

/* -------------------------------------------------------------------------- */
/* Wave 3 APIs: Smart Flashcards, Weekly Leaderboard & Shared Study Spaces    */
/* -------------------------------------------------------------------------- */

export async function generateFlashcardsApi(payload: {
  courseTitle: string;
  courseCode?: string;
  institutionContext?: string;
  topicTitle: string;
  topicSummary?: string;
  groundingContext?: string;
  count?: number;
  existingFronts?: string[];
  workspaceId?: string;
}): Promise<{
  ok: boolean;
  cards: Array<{ front: string; back: string; hint?: string; tag?: string }>;
}> {
  return postJson('/api/flashcards/generate', payload);
}

export async function syncLeaderboardApi(payload: {
  displayName: string;
  institution: string;
  department?: string;
  weeklyXp: number;
  xpTotal: number;
  currentStreak: number;
  level: number;
  levelTitle: string;
  verified: boolean;
  optedIn: boolean;
  avatarConfig?: import('../types').StudentAvatarConfig;
}): Promise<{ ok: boolean; weekKey: string; optedIn: boolean }> {
  return postJson('/api/leaderboard/sync', payload);
}

export async function fetchLeaderboardApi(params: {
  scope: 'campus' | 'all';
  institution?: string;
}): Promise<import('../types').LeaderboardResponse> {
  const qs = new URLSearchParams({ scope: params.scope });
  if (params.institution?.trim()) {
    qs.set('institution', params.institution.trim());
  }
  let res = await fetch(`/api/leaderboard?${qs.toString()}`, {
    method: 'GET',
    headers: await getAuthHeaders(false),
  });
  if (res.status === 401 && authTokenGetter) {
    res = await fetch(`/api/leaderboard?${qs.toString()}`, {
      method: 'GET',
      headers: await getAuthHeaders(true),
    });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Failed to load weekly leaderboard (${res.status})`);
  }
  return data as import('../types').LeaderboardResponse;
}

export async function createSharedSpaceApi(payload: {
  title: string;
  courseCode: string;
  institutionContext: string;
  examStyle: import('../types').AssessmentPreference;
  topics: Array<{
    order: number;
    title: string;
    summary: string;
    parts?: string[];
    sourceRef?: string;
  }>;
  flashcards?: Array<{
    topicTitle: string;
    front: string;
    back: string;
    hint?: string;
    tag?: string;
  }>;
  includeFlashcards?: boolean;
  creatorName: string;
  creatorInstitution?: string;
  creatorVerified: boolean;
  creatorAvatarConfig?: import('../types').StudentAvatarConfig;
}): Promise<{
  ok: boolean;
  shareCode: string;
  space: import('../types').SharedStudySpacePreview;
}> {
  return postJson('/api/shared-spaces', payload);
}

export async function fetchSharedSpaceApi(
  shareCode: string
): Promise<{ ok: boolean; space: import('../types').SharedStudySpacePreview }> {
  const res = await fetch(`/api/shared-spaces/${encodeURIComponent(shareCode.trim())}`, {
    method: 'GET',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Shared Study Space not found (${res.status})`);
  }
  return data as { ok: boolean; space: import('../types').SharedStudySpacePreview };
}

export async function cloneSharedSpaceApi(
  shareCode: string
): Promise<{ ok: boolean; space: import('../types').SharedStudySpacePreview }> {
  return postJson(`/api/shared-spaces/${encodeURIComponent(shareCode.trim())}/clone`, {});
}

export async function fetchNotificationsApi(params: {
  institution?: string;
  name?: string;
  streak?: number;
  todayMinutes?: number;
  weeklyXp?: number;
  activeCourseCode?: string;
  activeTopicTitle?: string;
  dailyGoalMinutes?: number;
  clientHour?: number;
}): Promise<import('../types').NotificationsResponse> {
  const qs = new URLSearchParams();
  if (params.institution?.trim()) qs.set('institution', params.institution.trim());
  if (params.name?.trim()) qs.set('name', params.name.trim());
  if (typeof params.streak === 'number') qs.set('streak', String(params.streak));
  if (typeof params.todayMinutes === 'number') qs.set('todayMinutes', String(params.todayMinutes));
  if (typeof params.weeklyXp === 'number') qs.set('weeklyXp', String(params.weeklyXp));
  if (params.activeCourseCode?.trim()) qs.set('activeCourseCode', params.activeCourseCode.trim());
  if (params.activeTopicTitle?.trim()) qs.set('activeTopicTitle', params.activeTopicTitle.trim());
  if (typeof params.dailyGoalMinutes === 'number') qs.set('dailyGoalMinutes', String(params.dailyGoalMinutes));
  if (typeof params.clientHour === 'number') qs.set('clientHour', String(params.clientHour));

  let res = await fetch(`/api/notifications?${qs.toString()}`, {
    method: 'GET',
    headers: await getAuthHeaders(false),
  });
  if (res.status === 401 && authTokenGetter) {
    res = await fetch(`/api/notifications?${qs.toString()}`, {
      method: 'GET',
      headers: await getAuthHeaders(true),
    });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Failed to load notifications (${res.status})`);
  }
  return data as import('../types').NotificationsResponse;
}

export async function markNotificationsReadApi(payload: {
  all?: boolean;
  notificationId?: string;
}): Promise<{ ok: boolean; unreadCount: number }> {
  return postJson('/api/notifications/read', payload);
}

export async function submitCourseRequestApi(payload: {
  studentName?: string;
  institution?: string;
  studyLevel?: string;
  department?: string;
  courseCodes: string;
  note?: string;
}): Promise<{ ok: boolean; message: string }> {
  return postJson('/api/course-requests', payload);
}

export interface V2BroadcastStatusResponse {
  ok: boolean;
  resendConfigured: boolean;
  totalUsersWithEmail: number;
  alreadySentCount: number;
  remainingCount: number;
}

export interface V2BroadcastResultResponse {
  ok: boolean;
  totalUsers: number;
  sentCount: number;
  skippedCount: number;
  failedCount: number;
  errorDetail?: string;
  message: string;
}

export async function fetchV2BroadcastStatusApi(): Promise<V2BroadcastStatusResponse> {
  const authHeaders = await getAuthHeaders();
  const res = await fetch('/api/admin/broadcast-v2-update/status', {
    method: 'GET',
    headers: authHeaders,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Failed to load broadcast status (${res.status})`);
  }
  return data as V2BroadcastStatusResponse;
}

export async function broadcastV2UpdateEmailApi(options?: {
  forceResend?: boolean;
}): Promise<V2BroadcastResultResponse> {
  return postJson('/api/admin/broadcast-v2-update', {
    forceResend: Boolean(options?.forceResend),
  });
}








