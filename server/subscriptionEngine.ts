export interface SubscriptionPlanConfig {
  id: 'free' | 'pro' | 'plus';
  name: string;
  monthlyPriceNgn: number;
  yearlyPriceNgn: number;
  maxWorkspaces: number;
  dailyMessages: number;
  monthlyTokenBudget: number;
  maxExamFrequencyWeekly: number;
  maxUploadSizeMb: number;
  modelTier: 'gpt-oss-20b' | 'gpt-oss-120b';
}

const PRO_MULTIPLIER = Number(process.env.PRO_USAGE_MULTIPLIER || 3.0);
const PLUS_MULTIPLIER = Number(process.env.PLUS_USAGE_MULTIPLIER || 6.5);
const BASE_FREE_TOKEN_BUDGET = 2_000_000; // 2 Million tokens per month (~450 tutor messages)

export const SUBSCRIPTION_PLANS: Record<string, SubscriptionPlanConfig> = {
  free: {
    id: 'free',
    name: 'Free Tier',
    monthlyPriceNgn: 0,
    yearlyPriceNgn: 0,
    maxWorkspaces: 2,
    dailyMessages: 15,
    monthlyTokenBudget: BASE_FREE_TOKEN_BUDGET,
    maxExamFrequencyWeekly: 2,
    maxUploadSizeMb: 15,
    modelTier: 'gpt-oss-20b',
  },
  pro: {
    id: 'pro',
    name: 'Pro Student Plan',
    monthlyPriceNgn: 2500,
    yearlyPriceNgn: 25000,
    maxWorkspaces: 15,
    dailyMessages: 50,
    monthlyTokenBudget: Math.round(BASE_FREE_TOKEN_BUDGET * PRO_MULTIPLIER), // ~6,000,000 tokens
    maxExamFrequencyWeekly: 6,
    maxUploadSizeMb: 50,
    modelTier: 'gpt-oss-120b',
  },
  plus: {
    id: 'plus',
    name: 'Advanced Student Plan',
    monthlyPriceNgn: 6000,
    yearlyPriceNgn: 60000,
    maxWorkspaces: 999, // Unlimited
    dailyMessages: 150,
    monthlyTokenBudget: Math.round(BASE_FREE_TOKEN_BUDGET * PLUS_MULTIPLIER), // ~13,000,000 tokens
    maxExamFrequencyWeekly: 12,
    maxUploadSizeMb: 200,
    modelTier: 'gpt-oss-120b',
  },
};

export interface UsageStatusReport {
  planId: string;
  planName: string;
  tokensUsed: number;
  tokenBudget: number;
  tokenPercent: number;
  messagesUsed: number;
  dailyMessageLimit: number;
  examsGenerated: number;
  maxExamWeekly: number;
  warningLevel: 'normal' | 'warning_70' | 'warning_90' | 'exhausted';
  resetDate: string;
  isLocked: boolean;
  modelTier: string;
}

export function evaluateUsageStatus(
  planId: string,
  usageCounter: { tokens_used?: number; messages_used?: number; exams_generated?: number; billing_period_end?: string } | null,
  billingCycleEnd?: string
): UsageStatusReport {
  const plan = SUBSCRIPTION_PLANS[planId] || SUBSCRIPTION_PLANS.free;
  const tokensUsed = usageCounter?.tokens_used || 0;
  const messagesUsed = usageCounter?.messages_used || 0;
  const examsGenerated = usageCounter?.exams_generated || 0;

  const tokenBudget = plan.monthlyTokenBudget;
  const tokenPercent = tokenBudget > 0 ? Math.min(100, Math.round((tokensUsed / tokenBudget) * 100)) : 0;

  let warningLevel: 'normal' | 'warning_70' | 'warning_90' | 'exhausted' = 'normal';
  if (tokenPercent >= 100 || tokensUsed >= tokenBudget) {
    warningLevel = 'exhausted';
  } else if (tokenPercent >= 90) {
    warningLevel = 'warning_90';
  } else if (tokenPercent >= 70) {
    warningLevel = 'warning_70';
  }

  const isLocked = warningLevel === 'exhausted';
  const resetDate = billingPeriodEndString(billingCycleEnd || usageCounter?.billing_period_end);

  return {
    planId: plan.id,
    planName: plan.name,
    tokensUsed,
    tokenBudget,
    tokenPercent,
    messagesUsed,
    dailyMessageLimit: plan.dailyMessages,
    examsGenerated,
    maxExamWeekly: plan.maxExamFrequencyWeekly,
    warningLevel,
    resetDate,
    isLocked,
    modelTier: plan.modelTier,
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
