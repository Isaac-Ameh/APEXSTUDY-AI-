import { Request } from 'express';
import { supabaseAdmin, isSupabaseConfigured } from './supabaseClient.js';
import { isMissingTableError, lookupSupabaseProfileId, resolveVerifiedClerkUserId } from './clerkAuth.js';
import {
  BillingCycle,
  PlanId,
  SUBSCRIPTION_PLANS,
  USD_TO_NGN_RATE,
  UsageStatusReport,
  evaluateUsageStatus,
  normalizeBillingCycle,
  normalizePlanId,
} from './subscriptionEngine.js';
import { UsageAuditRecord } from './ai/types.js';
import { UsageTracker } from './ai/usageTracker.js';

export interface ResolvedBillingContext {
  userId: string;
  clerkUserId: string | null;
  isUuidProfile: boolean;
  planId: PlanId;
  billingCycle: BillingCycle;
  status: string;
  periodStart: string;
  periodEnd: string;
  renewsOn: string;
}

export interface FallbackSubscriptionRecord {
  user_id: string;
  plan_id: PlanId;
  status: string;
  billing_cycle: BillingCycle;
  current_period_start: string;
  current_period_end: string;
  renews_on: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// Shared in-memory stores when Supabase is unavailable or for instant read-after-write consistency
const fallbackSubscriptions = new Map<string, FallbackSubscriptionRecord>();
const memoryLedgerByUser = new Map<string, UsageAuditRecord[]>();
let aiUsageExtendedColumnsSupported: boolean | null = null;

export function setFallbackSubscription(userId: string, record: FallbackSubscriptionRecord) {
  fallbackSubscriptions.set(userId, record);
}

export function getFallbackSubscription(userId: string): FallbackSubscriptionRecord | undefined {
  return fallbackSubscriptions.get(userId);
}

function getDefaultPeriodBounds(): { start: string; end: string } {
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, 0, 0, 0));
  return { start: start.toISOString(), end: end.toISOString() };
}

function getMonthlyWindowStart(periodStartIso: string): string {
  // For 4-month semester passes, tokens reset on a monthly cadence anchored to periodStart day
  const start = new Date(periodStartIso);
  const now = new Date();
  if (isNaN(start.getTime())) {
    return getDefaultPeriodBounds().start;
  }
  const anchorDay = start.getUTCDate();
  const candidate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), Math.min(anchorDay, 28), 0, 0, 0));
  if (candidate.getTime() > now.getTime()) {
    candidate.setUTCMonth(candidate.getUTCMonth() - 1);
  }
  return candidate.getTime() < start.getTime() ? start.toISOString() : candidate.toISOString();
}

function getStartOfTodayUtc(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0));
}

function getSevenDaysAgo(): Date {
  return new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
}

function classifyLedgerRecord(tag: string, provider: string) {
  const lower = (tag || '').toLowerCase();
  const isTutorMessage =
    lower.startsWith('tutor.stream.') ||
    lower.startsWith('tutor.respond.') ||
    lower === 'tutor.lesson';
  const isFullExam = lower.includes('exams.generate.exam');
  const isTopicQuiz = lower.includes('exams.generate.quiz');
  const isMedia =
    lower.includes('.media') ||
    lower.includes('audio.transcribe') ||
    lower.includes('materials.extract.image');
  const isFallback = lower.includes('.fallback') || (provider && provider !== 'groq');
  return { isTutorMessage, isFullExam, isTopicQuiz, isMedia, isFallback };
}

export async function resolveBillingContext(req: Request, explicitUserId?: string): Promise<ResolvedBillingContext | null> {
  const verifiedClerkUserId = await resolveVerifiedClerkUserId(req);
  const { start: defaultStart, end: defaultEnd } = getDefaultPeriodBounds();

  let userId = '';
  let isUuidProfile = false;

  if (verifiedClerkUserId) {
    if (isSupabaseConfigured()) {
      const { profileId } = await lookupSupabaseProfileId(verifiedClerkUserId);
      if (profileId) {
        userId = profileId;
        isUuidProfile = UUID_RE.test(profileId);
      }
    }
    if (!userId) {
      userId = verifiedClerkUserId;
      isUuidProfile = UUID_RE.test(userId);
    }
  } else if (explicitUserId && typeof explicitUserId === 'string') {
    userId = explicitUserId.trim();
    isUuidProfile = UUID_RE.test(userId);
  } else if (typeof req.body?.studentId === 'string' && req.body.studentId.trim()) {
    userId = req.body.studentId.trim();
    isUuidProfile = UUID_RE.test(userId);
  } else if (typeof req.query?.userId === 'string' && req.query.userId.trim()) {
    userId = req.query.userId.trim();
    isUuidProfile = UUID_RE.test(userId);
  }

  if (!userId) {
    return null;
  }

  let planId: PlanId = 'free';
  let billingCycle: BillingCycle = 'monthly';
  let status = 'active';
  let periodStart = defaultStart;
  let periodEnd = defaultEnd;
  let renewsOn = defaultEnd;

  if (isSupabaseConfigured() && isUuidProfile) {
    try {
      const { data: sub, error } = await supabaseAdmin
        .from('user_subscriptions')
        .select('plan_id, status, billing_cycle, current_period_start, current_period_end, renews_on')
        .eq('user_id', userId)
        .maybeSingle();

      if (!error && sub) {
        const endTs = Date.parse(sub.current_period_end || '');
        const expired = sub.plan_id !== 'free' && Number.isFinite(endTs) && endTs < Date.now();
        if (expired) {
          planId = 'free';
          status = 'expired';
          billingCycle = 'monthly';
          periodStart = defaultStart;
          periodEnd = defaultEnd;
          renewsOn = defaultEnd;
        } else if (sub.status === 'active' || sub.status === 'trialing') {
          planId = normalizePlanId(sub.plan_id);
          billingCycle = normalizeBillingCycle(sub.billing_cycle);
          status = sub.status;
          periodStart = sub.current_period_start || defaultStart;
          periodEnd = sub.current_period_end || defaultEnd;
          renewsOn = sub.renews_on || periodEnd;
        }
      }
    } catch {
      // Fallback safely to Free tier if subscription lookup fails transiently
    }
  } else {
    const localSub = fallbackSubscriptions.get(userId);
    if (localSub) {
      const endTs = Date.parse(localSub.current_period_end || '');
      const expired = localSub.plan_id !== 'free' && Number.isFinite(endTs) && endTs < Date.now();
      if (!expired && localSub.status === 'active') {
        planId = normalizePlanId(localSub.plan_id);
        billingCycle = normalizeBillingCycle(localSub.billing_cycle);
        status = localSub.status;
        periodStart = localSub.current_period_start || defaultStart;
        periodEnd = localSub.current_period_end || defaultEnd;
        renewsOn = localSub.renews_on || periodEnd;
      }
    }
  }

  return {
    userId,
    clerkUserId: verifiedClerkUserId,
    isUuidProfile,
    planId,
    billingCycle,
    status,
    periodStart,
    periodEnd,
    renewsOn,
  };
}

async function countUserWorkspaces(userId: string, isUuidProfile: boolean): Promise<number> {
  if (!isSupabaseConfigured() || !isUuidProfile) return 0;
  try {
    const { count, error } = await supabaseAdmin
      .from('user_workspaces')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId);
    if (!error && typeof count === 'number') {
      return count;
    }
    if (error && isMissingTableError(error)) {
      const { data } = await supabaseAdmin
        .from('subscription_history')
        .select('details')
        .eq('user_id', userId)
        .eq('event_type', 'WORKSPACES_SNAPSHOT')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      const list = (data?.details as { workspaces?: unknown[] } | null)?.workspaces;
      return Array.isArray(list) ? list.length : 0;
    }
  } catch {
    // Non-fatal
  }
  return 0;
}

export async function getUsageReportForUser(
  ctx: ResolvedBillingContext,
  workspacesCountOverride?: number
): Promise<UsageStatusReport> {
  const monthStartIso = getMonthlyWindowStart(ctx.periodStart);
  const monthStartTs = Date.parse(monthStartIso) || Date.now() - 30 * 86400_000;
  const todayStartTs = getStartOfTodayUtc().getTime();
  const weekStartTs = getSevenDaysAgo().getTime();
  const querySinceIso = new Date(Math.min(monthStartTs, weekStartTs)).toISOString();

  let tokensUsed = 0;
  let dailyMessagesUsed = 0;
  let weeklyExamsUsed = 0;
  let weeklyQuizzesUsed = 0;
  let weeklyMediaUsed = 0;
  let monthlyCostUsd = 0;
  let fallbackSpendNgn = 0;

  const seenRequestIds = new Set<string>();
  const seenExamBatches = new Set<string>();

  const accumulateRow = (row: {
    request_id?: string | null;
    provider?: string | null;
    endpoint_tag?: string | null;
    total_tokens?: number | null;
    estimated_cost_usd?: number | null;
    estimated_cost_ngn?: number | null;
    status?: string | null;
    timestamp?: string | null;
  }) => {
    if (row.status === 'failed') return;
    const reqKey = row.request_id || '';
    if (reqKey && seenRequestIds.has(reqKey)) return;
    if (reqKey) seenRequestIds.add(reqKey);

    const ts = Date.parse(row.timestamp || '') || 0;
    const tokens = Math.max(0, Number(row.total_tokens || 0));
    const costUsd = Math.max(0, Number(row.estimated_cost_usd || 0));
    const costNgn =
      row.estimated_cost_ngn !== undefined && row.estimated_cost_ngn !== null
        ? Math.max(0, Number(row.estimated_cost_ngn))
        : costUsd * USD_TO_NGN_RATE;

    const tag = String(row.endpoint_tag || '');
    const provider = String(row.provider || 'groq');
    const cls = classifyLedgerRecord(tag, provider);

    if (ts >= monthStartTs) {
      tokensUsed += tokens;
      monthlyCostUsd += costUsd;
      if (cls.isFallback) {
        fallbackSpendNgn += costNgn;
      }
    }

    if (ts >= todayStartTs && cls.isTutorMessage) {
      dailyMessagesUsed += 1;
    }

    if (ts >= weekStartTs) {
      // Group multi-batch exam/quiz calls that share a base requestId prefix (e.g., exam-123-obj-0, exam-123-th)
      const baseExamKey = reqKey ? reqKey.replace(/-(obj-\d+(-r)?|th)$/, '') : `${tag}-${ts}`;
      if (cls.isFullExam && !seenExamBatches.has(`exam:${baseExamKey}`)) {
        seenExamBatches.add(`exam:${baseExamKey}`);
        weeklyExamsUsed += 1;
      }
      if (cls.isTopicQuiz && !seenExamBatches.has(`quiz:${baseExamKey}`)) {
        seenExamBatches.add(`quiz:${baseExamKey}`);
        weeklyQuizzesUsed += 1;
      }
      if (cls.isMedia) {
        weeklyMediaUsed += 1;
      }
    }
  };

  if (isSupabaseConfigured() && ctx.isUuidProfile) {
    try {
      const { data: rows, error } = await supabaseAdmin
        .from('ai_usage_records')
        .select('request_id, provider, endpoint_tag, total_tokens, estimated_cost_usd, status, timestamp')
        .eq('user_id', ctx.userId)
        .gte('timestamp', querySinceIso)
        .order('timestamp', { ascending: false })
        .limit(1000);

      if (!error && Array.isArray(rows)) {
        for (const r of rows) accumulateRow(r);
      }
    } catch {
      // Fall back cleanly to in-memory records
    }
  }

  // Merge in-memory ledger entries (handles non-Supabase mode + immediate post-call reads)
  const memRows = memoryLedgerByUser.get(ctx.userId) || [];
  for (const m of memRows) {
    accumulateRow({
      request_id: m.requestId,
      provider: m.provider,
      endpoint_tag: m.endpointTag,
      total_tokens: m.totalTokens,
      estimated_cost_usd: m.estimatedCostUsd,
      estimated_cost_ngn: m.estimatedCostNgn,
      status: m.status,
      timestamp: m.timestamp,
    });
  }

  const workspacesCount =
    typeof workspacesCountOverride === 'number'
      ? workspacesCountOverride
      : await countUserWorkspaces(ctx.userId, ctx.isUuidProfile);

  return evaluateUsageStatus(
    ctx.planId,
    {
      tokensUsed,
      dailyMessagesUsed,
      weeklyExamsUsed,
      weeklyQuizzesUsed,
      weeklyMediaUsed,
      workspacesCount,
      monthlyCostUsd,
      fallbackSpendNgn,
      billingPeriodEnd: ctx.periodEnd,
    },
    {
      billingCycle: ctx.billingCycle,
      status: ctx.status,
      billingCycleEnd: ctx.renewsOn || ctx.periodEnd,
    }
  );
}

export type QuotaAction =
  | { kind: 'tutor_message'; hasImage?: boolean }
  | { kind: 'exam_full' }
  | { kind: 'exam_quiz' }
  | { kind: 'media_turn' }
  | { kind: 'material_upload'; sizeBytes: number }
  | { kind: 'create_workspace'; currentWorkspaceCount: number }
  | { kind: 'ai_utility' };

export type QuotaCheckResult =
  | {
      allowed: true;
      billing: ResolvedBillingContext | null;
      usage: UsageStatusReport | null;
      aiOptions: {
        studentId?: string;
        studentPlan: PlanId;
        ecoModeActive: boolean;
        allowPaidFallback: boolean;
        fallbackPreferCheap: boolean;
      };
    }
  | {
      allowed: false;
      status: number;
      code: string;
      limitType: string;
      message: string;
      usage: UsageStatusReport;
    };

export async function checkQuotaAllowance(req: Request, action: QuotaAction): Promise<QuotaCheckResult> {
  const billing = await resolveBillingContext(req);
  if (!billing) {
    // Unauthenticated local/dev preview fallback — default to Free routing without blocking local dev tests
    return {
      allowed: true,
      billing: null,
      usage: null,
      aiOptions: {
        studentId: undefined,
        studentPlan: 'free',
        ecoModeActive: false,
        allowPaidFallback: false,
        fallbackPreferCheap: true,
      },
    };
  }

  const usage = await getUsageReportForUser(
    billing,
    action.kind === 'create_workspace' ? action.currentWorkspaceCount : undefined
  );
  const plan = SUBSCRIPTION_PLANS[billing.planId];

  // Upload size check (doesn't require token budget unless extracting via vision)
  if (action.kind === 'material_upload') {
    const maxBytes = plan.maxUploadSizeMb * 1024 * 1024;
    if (action.sizeBytes > maxBytes) {
      return {
        allowed: false,
        status: 413,
        code: 'upload_limit_exceeded',
        limitType: 'upload_size',
        message: `This file exceeds your ${plan.name} plan upload limit (${plan.maxUploadSizeMb} MB). Upgrade to Pro (70 MB) or Plus (175 MB), or paste your course topics directly to build your outline.`,
        usage,
      };
    }
  }

  if (action.kind === 'create_workspace') {
    if (action.currentWorkspaceCount >= plan.maxWorkspaces) {
      return {
        allowed: false,
        status: 403,
        code: 'workspace_limit_reached',
        limitType: 'workspaces',
        message: `You've reached the ${plan.maxWorkspaces} Study Space limit on your ${plan.name} plan. Delete an old space or upgrade in Settings → Subscription.`,
        usage,
      };
    }
    return {
      allowed: true,
      billing,
      usage,
      aiOptions: {
        studentId: billing.userId,
        studentPlan: billing.planId,
        ecoModeActive: usage.ecoModeActive,
        allowPaidFallback: usage.fallbackAvailable,
        fallbackPreferCheap: billing.planId !== 'plus',
      },
    };
  }

  // Hard monthly token ceiling across all AI actions
  if (usage.isLocked) {
    return {
      allowed: false,
      status: 429,
      code: 'monthly_token_budget_exhausted',
      limitType: 'monthly_tokens',
      message: `You've used 100% of your monthly AI allowance on the ${plan.name} plan (resets ${usage.resetDate}). Upgrade in Settings → Subscription to continue immediately.`,
      usage,
    };
  }

  if (action.kind === 'tutor_message') {
    if (usage.dailyMessagesUsed >= plan.dailyMessages) {
      return {
        allowed: false,
        status: 429,
        code: 'daily_message_limit_reached',
        limitType: 'daily_messages',
        message: `You've reached today's ${plan.dailyMessages}-message limit on the ${plan.name} plan (${usage.dailyResetLabel}). Upgrade to Pro (25/day) or Plus (60/day) in Settings → Subscription.`,
        usage,
      };
    }
    if (action.hasImage && usage.weeklyMediaUsed >= plan.maxMediaTurnsWeekly) {
      return {
        allowed: false,
        status: 429,
        code: 'weekly_media_limit_reached',
        limitType: 'weekly_media',
        message: `You've used all ${plan.maxMediaTurnsWeekly} handwriting photo & voice turns for this week on ${plan.name}. Type your answer instead or upgrade in Settings → Subscription.`,
        usage,
      };
    }
  }

  if (action.kind === 'exam_full' && usage.weeklyExamsUsed >= plan.maxExamsWeekly) {
    return {
      allowed: false,
      status: 429,
      code: 'weekly_exam_limit_reached',
      limitType: 'weekly_exams',
      message: `You've used all ${plan.maxExamsWeekly} full Practice Exam${plan.maxExamsWeekly === 1 ? '' : 's'} for this week on ${plan.name}. Try a Topic Quiz or upgrade in Settings → Subscription.`,
      usage,
    };
  }

  if (action.kind === 'exam_quiz' && usage.weeklyQuizzesUsed >= plan.maxQuizzesWeekly) {
    return {
      allowed: false,
      status: 429,
      code: 'weekly_quiz_limit_reached',
      limitType: 'weekly_quizzes',
      message: `You've used all ${plan.maxQuizzesWeekly} Topic Quizzes for this week on ${plan.name}. Upgrade in Settings → Subscription for higher weekly limits.`,
      usage,
    };
  }

  if (action.kind === 'media_turn' && usage.weeklyMediaUsed >= plan.maxMediaTurnsWeekly) {
    return {
      allowed: false,
      status: 429,
      code: 'weekly_media_limit_reached',
      limitType: 'weekly_media',
      message: `You've reached your weekly limit of ${plan.maxMediaTurnsWeekly} handwriting photo & voice turns on ${plan.name}. Upgrade in Settings → Subscription for more.`,
      usage,
    };
  }

  return {
    allowed: true,
    billing,
    usage,
    aiOptions: {
      studentId: billing.userId,
      studentPlan: billing.planId,
      ecoModeActive: usage.ecoModeActive,
      allowPaidFallback: usage.fallbackAvailable,
      fallbackPreferCheap: billing.planId !== 'plus',
    },
  };
}

export async function recordUsageToLedger(record: UsageAuditRecord): Promise<void> {
  const userId = record.studentId?.trim();
  if (!userId) return;

  // Always cache in memory immediately for instant quota updates
  const existingMem = memoryLedgerByUser.get(userId) || [];
  existingMem.push(record);
  if (existingMem.length > 400) {
    existingMem.splice(0, existingMem.length - 400);
  }
  memoryLedgerByUser.set(userId, existingMem);

  if (!isSupabaseConfigured() || !UUID_RE.test(userId)) {
    return;
  }

  const basePayload = {
    user_id: userId,
    workspace_id: record.workspaceId || null,
    request_id: record.requestId,
    provider: record.provider,
    model: record.model,
    endpoint_tag: record.endpointTag,
    input_tokens: Math.max(0, Math.round(record.inputTokens || 0)),
    output_tokens: Math.max(0, Math.round(record.outputTokens || 0)),
    total_tokens: Math.max(0, Math.round(record.totalTokens || 0)),
    estimated_cost_usd: Number((record.estimatedCostUsd || 0).toFixed(8)),
    duration_ms: Math.max(0, Math.round(record.durationMs || 0)),
    status: record.status,
    timestamp: record.timestamp || new Date().toISOString(),
  };

  try {
    if (aiUsageExtendedColumnsSupported !== false) {
      const extendedPayload = {
        ...basePayload,
        plan_id: record.studentPlan || 'free',
        estimated_cost_ngn: Number((record.estimatedCostNgn ?? record.estimatedCostUsd * USD_TO_NGN_RATE).toFixed(4)),
      };
      const { error } = await supabaseAdmin.from('ai_usage_records').insert(extendedPayload);
      if (!error) {
        aiUsageExtendedColumnsSupported = true;
      } else if (error.message?.includes('column') || error.code === '42703' || error.code === 'PGRST204') {
        aiUsageExtendedColumnsSupported = false;
        await supabaseAdmin.from('ai_usage_records').insert(basePayload);
      }
    } else {
      await supabaseAdmin.from('ai_usage_records').insert(basePayload);
    }

    // Best-effort sync of aggregate user_usage_counters row for quick Supabase visibility
    if (record.status !== 'failed') {
      const cls = classifyLedgerRecord(record.endpointTag, record.provider);
      const { data: latestCounter } = await supabaseAdmin
        .from('user_usage_counters')
        .select('id, tokens_used, messages_used, exams_generated')
        .eq('user_id', userId)
        .order('billing_period_start', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (latestCounter?.id) {
        await supabaseAdmin
          .from('user_usage_counters')
          .update({
            tokens_used: Number(latestCounter.tokens_used || 0) + basePayload.total_tokens,
            messages_used: Number(latestCounter.messages_used || 0) + (cls.isTutorMessage ? 1 : 0),
            exams_generated:
              Number(latestCounter.exams_generated || 0) + (cls.isFullExam || cls.isTopicQuiz ? 1 : 0),
          })
          .eq('id', latestCounter.id);
      }
    }
  } catch (err) {
    console.warn('[Usage Ledger] Non-fatal Supabase write notice:', err instanceof Error ? err.message : String(err));
  }
}

let ledgerAttached = false;
export function attachUsageLedgerToTracker(tracker: UsageTracker) {
  if (ledgerAttached) return;
  ledgerAttached = true;
  tracker.subscribe(recordUsageToLedger);
}
