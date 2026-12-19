export type PlanId = 'free' | 'pro' | 'plus';
export type BillingCycle = 'monthly' | 'semester' | 'yearly';
export type PlanModelRouting = 'fast_only' | 'smart_hybrid' | 'primary_priority';

export interface SubscriptionPlanConfig {
  id: PlanId;
  name: string;
  tagline: string;
  monthlyPriceNgn: number;
  semesterPriceNgn: number; // 4-month UNIBEN semester pass
  yearlyPriceNgn: number; // legacy compatibility alias
  maxWorkspaces: number;
  dailyMessages: number;
  monthlyTokenBudget: number;
  maxExamsWeekly: number;
  maxQuizzesWeekly: number;
  maxMediaTurnsWeekly: number; // handwriting image + voice dictation turns
  maxUploadSizeMb: number;
  modelTier: 'gpt-oss-20b' | 'hybrid-120b-20b' | 'gpt-oss-120b';
  modelRouting: PlanModelRouting;
  ecoModeThresholdPercent: number; // auto-shift non-critical turns to 20B to stretch allowance
  fallbackBudgetNgn: number; // monthly spending cap for outage fallback models
  highlights: string[];
}

export const USD_TO_NGN_RATE = Math.max(100, Number(process.env.USD_TO_NGN_RATE || 1600));

export const SUBSCRIPTION_PLANS: Record<PlanId, SubscriptionPlanConfig> = {
  free: {
    id: 'free',
    name: 'Free',
    tagline: 'For trying ApexStudy and building a study habit.',
    monthlyPriceNgn: 0,
    semesterPriceNgn: 0,
    yearlyPriceNgn: 0,
    maxWorkspaces: 2,
    dailyMessages: 8,
    monthlyTokenBudget: 350_000,
    maxExamsWeekly: 1,
    maxQuizzesWeekly: 2,
    maxMediaTurnsWeekly: 3,
    maxUploadSizeMb: 35,
    modelTier: 'gpt-oss-20b',
    modelRouting: 'fast_only',
    ecoModeThresholdPercent: 100,
    fallbackBudgetNgn: 0,
    highlights: [
      '8 AI tutor messages per day',
      '350k monthly token allowance',
      '2 Study Spaces',
      '1 full practice exam + 2 topic quizzes / week',
      '3 handwriting photo or voice turns / week',
      '35 MB max file upload (PDF, DOCX, PPTX)',
    ],
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    tagline: 'For students studying consistently through the semester.',
    monthlyPriceNgn: 2000,
    semesterPriceNgn: 6500,
    yearlyPriceNgn: 20000,
    maxWorkspaces: 10,
    dailyMessages: 25,
    monthlyTokenBudget: 2_000_000,
    maxExamsWeekly: 4,
    maxQuizzesWeekly: 10,
    maxMediaTurnsWeekly: 20,
    maxUploadSizeMb: 70,
    modelTier: 'hybrid-120b-20b',
    modelRouting: 'smart_hybrid',
    ecoModeThresholdPercent: 80,
    fallbackBudgetNgn: 100,
    highlights: [
      '25 AI tutor messages per day',
      '2.0M monthly token allowance',
      '10 Study Spaces (full semester load)',
      '4 full practice exams + 10 topic quizzes / week',
      '20 handwriting photo & voice turns / week',
      '70 MB max file upload (2× Free)',
      'Deep step-by-step tutoring & theory grading',
    ],
  },
  plus: {
    id: 'plus',
    name: 'Plus',
    tagline: 'For intensive coursework, derivations, and exam prep.',
    monthlyPriceNgn: 4500,
    semesterPriceNgn: 14500,
    yearlyPriceNgn: 45000,
    maxWorkspaces: 25,
    dailyMessages: 60,
    monthlyTokenBudget: 4_500_000,
    maxExamsWeekly: 10,
    maxQuizzesWeekly: 25,
    maxMediaTurnsWeekly: 60,
    maxUploadSizeMb: 175,
    modelTier: 'gpt-oss-120b',
    modelRouting: 'primary_priority',
    ecoModeThresholdPercent: 85,
    fallbackBudgetNgn: 250,
    highlights: [
      '60 AI tutor messages per day',
      '4.5M monthly token allowance',
      '25 Study Spaces under fair use',
      '10 full practice exams + 25 topic quizzes / week',
      '60 handwriting photo & voice turns / week',
      '175 MB max file upload (5× Free)',
      'Priority availability during peak exam periods',
    ],
  },
};

export function normalizePlanId(raw: unknown): PlanId {
  const s = String(raw || 'free').toLowerCase().trim();
  if (s === 'pro' || s === 'plus' || s === 'free') return s;
  return 'free';
}

export function normalizeBillingCycle(raw: unknown): BillingCycle {
  const s = String(raw || 'monthly').toLowerCase().trim();
  if (s === 'semester' || s === 'yearly' || s === 'monthly') return s;
  return 'monthly';
}

export function getPlanPriceNgn(planId: PlanId, billingCycle: BillingCycle): number {
  const plan = SUBSCRIPTION_PLANS[planId];
  if (billingCycle === 'semester') return plan.semesterPriceNgn;
  if (billingCycle === 'yearly') return plan.yearlyPriceNgn;
  return plan.monthlyPriceNgn;
}

export function computePeriodEndDate(start: Date, billingCycle: BillingCycle): Date {
  const end = new Date(start.getTime());
  if (billingCycle === 'semester') {
    end.setMonth(end.getMonth() + 4);
  } else if (billingCycle === 'yearly') {
    end.setFullYear(end.getFullYear() + 1);
  } else {
    end.setMonth(end.getMonth() + 1);
  }
  return end;
}

export function formatPlanDisplayName(planId: PlanId, billingCycle?: BillingCycle): string {
  const plan = SUBSCRIPTION_PLANS[planId] || SUBSCRIPTION_PLANS.free;
  if (planId === 'free') return 'ApexStudy Free';
  if (billingCycle === 'semester') return `ApexStudy ${plan.name} — Semester Pass`;
  if (billingCycle === 'yearly') return `ApexStudy ${plan.name} — Annual`;
  return `ApexStudy ${plan.name} — Monthly`;
}

export function formatPlanStatusBadge(planId: PlanId, status = 'active'): string {
  const plan = SUBSCRIPTION_PLANS[planId] || SUBSCRIPTION_PLANS.free;
  const statusLabel = status === 'active' ? 'Active' : status.charAt(0).toUpperCase() + status.slice(1);
  return `${plan.name} · ${statusLabel}`;
}

export interface UsageMetricsInput {
  tokensUsed?: number;
  dailyMessagesUsed?: number;
  weeklyExamsUsed?: number;
  weeklyQuizzesUsed?: number;
  weeklyMediaUsed?: number;
  workspacesCount?: number;
  monthlyCostUsd?: number;
  fallbackSpendNgn?: number;
  billingPeriodEnd?: string;
}

export interface UsageStatusReport {
  planId: PlanId;
  planName: string;
  planDisplayName: string;
  planStatusBadge: string;
  billingCycle: BillingCycle;
  status: string;
  tokensUsed: number;
  tokenBudget: number;
  tokenPercent: number;
  dailyMessagesUsed: number;
  dailyMessageLimit: number;
  weeklyExamsUsed: number;
  maxExamsWeekly: number;
  weeklyQuizzesUsed: number;
  maxQuizzesWeekly: number;
  weeklyMediaUsed: number;
  maxMediaTurnsWeekly: number;
  workspacesCount: number;
  maxWorkspaces: number;
  maxUploadSizeMb: number;
  monthlyCostUsd: number;
  monthlyCostNgn: number;
  fallbackSpendNgn: number;
  fallbackBudgetNgn: number;
  fallbackAvailable: boolean;
  ecoModeActive: boolean;
  warningLevel: 'normal' | 'warning_75' | 'eco_mode' | 'warning_90' | 'exhausted';
  resetDate: string;
  dailyResetLabel: string;
  weeklyResetLabel: string;
  isLocked: boolean;
  modelTier: string;
  // Backwards-compatible aliases
  messagesUsed: number;
  examsGenerated: number;
  maxExamWeekly: number;
}

export function evaluateUsageStatus(
  rawPlanId: string,
  usage: UsageMetricsInput | null,
  options?: {
    billingCycle?: BillingCycle;
    status?: string;
    billingCycleEnd?: string;
  }
): UsageStatusReport {
  const planId = normalizePlanId(rawPlanId);
  const plan = SUBSCRIPTION_PLANS[planId];
  const billingCycle = normalizeBillingCycle(options?.billingCycle);
  const status = options?.status || 'active';

  const tokensUsed = Math.max(0, Math.round(usage?.tokensUsed || 0));
  const dailyMessagesUsed = Math.max(0, Math.round(usage?.dailyMessagesUsed || 0));
  const weeklyExamsUsed = Math.max(0, Math.round(usage?.weeklyExamsUsed || 0));
  const weeklyQuizzesUsed = Math.max(0, Math.round(usage?.weeklyQuizzesUsed || 0));
  const weeklyMediaUsed = Math.max(0, Math.round(usage?.weeklyMediaUsed || 0));
  const workspacesCount = Math.max(0, Math.round(usage?.workspacesCount || 0));
  const monthlyCostUsd = Number((usage?.monthlyCostUsd || 0).toFixed(6));
  const monthlyCostNgn = Number((monthlyCostUsd * USD_TO_NGN_RATE).toFixed(2));
  const fallbackSpendNgn = Number((usage?.fallbackSpendNgn || 0).toFixed(2));

  const tokenBudget = plan.monthlyTokenBudget;
  const tokenPercent = tokenBudget > 0 ? Math.min(100, Math.round((tokensUsed / tokenBudget) * 100)) : 0;

  const ecoModeActive =
    plan.id !== 'free' &&
    tokenPercent >= plan.ecoModeThresholdPercent &&
    tokensUsed < tokenBudget;

  let warningLevel: UsageStatusReport['warningLevel'] = 'normal';
  if (tokensUsed >= tokenBudget) {
    warningLevel = 'exhausted';
  } else if (tokenPercent >= 90) {
    warningLevel = 'warning_90';
  } else if (ecoModeActive) {
    warningLevel = 'eco_mode';
  } else if (tokenPercent >= 75) {
    warningLevel = 'warning_75';
  }

  const isLocked = tokensUsed >= tokenBudget;
  const fallbackAvailable = plan.fallbackBudgetNgn > 0 && fallbackSpendNgn < plan.fallbackBudgetNgn;
  const resetDate = billingPeriodEndString(options?.billingCycleEnd || usage?.billingPeriodEnd);

  return {
    planId: plan.id,
    planName: plan.name,
    planDisplayName: formatPlanDisplayName(plan.id, billingCycle),
    planStatusBadge: formatPlanStatusBadge(plan.id, status),
    billingCycle,
    status,
    tokensUsed,
    tokenBudget,
    tokenPercent,
    dailyMessagesUsed,
    dailyMessageLimit: plan.dailyMessages,
    weeklyExamsUsed,
    maxExamsWeekly: plan.maxExamsWeekly,
    weeklyQuizzesUsed,
    maxQuizzesWeekly: plan.maxQuizzesWeekly,
    weeklyMediaUsed,
    maxMediaTurnsWeekly: plan.maxMediaTurnsWeekly,
    workspacesCount,
    maxWorkspaces: plan.maxWorkspaces,
    maxUploadSizeMb: plan.maxUploadSizeMb,
    monthlyCostUsd,
    monthlyCostNgn,
    fallbackSpendNgn,
    fallbackBudgetNgn: plan.fallbackBudgetNgn,
    fallbackAvailable,
    ecoModeActive,
    warningLevel,
    resetDate,
    dailyResetLabel: 'Resets daily at 00:00 UTC',
    weeklyResetLabel: 'Rolling 7-day window',
    isLocked,
    modelTier: plan.modelTier,
    messagesUsed: dailyMessagesUsed,
    examsGenerated: weeklyExamsUsed,
    maxExamWeekly: plan.maxExamsWeekly,
  };
}

function billingPeriodEndString(raw?: string): string {
  if (raw) {
    const d = new Date(raw);
    if (!isNaN(d.getTime())) {
      return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    }
  }
  const nextMonth = new Date();
  nextMonth.setMonth(nextMonth.getMonth() + 1);
  nextMonth.setDate(1);
  return nextMonth.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}
