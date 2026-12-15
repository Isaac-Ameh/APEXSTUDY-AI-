import { GROQ_CONFIG } from './config';
import { ModelTier, RequestComplexity, StudentPlan } from './types';

export interface ModelRouteDecision {
  model: string;
  tier: ModelTier;
  allowExplicitDowngrade: boolean;
  reason: string;
}

const PLAN_MAX_TIER: Record<StudentPlan, ModelTier> = {
  free: 'primary_high',
  plus: 'primary_high',
  pro: 'primary_high',
};

const COMPLEX_TASKS = new Set<RequestComplexity>([
  'lesson',
  'evaluation',
  'exam_generation',
  'exam_review',
  'revision',
]);

export function mapEndpointToComplexity(endpointTag: string, studentMessage?: string): RequestComplexity {
  if (endpointTag.includes('lesson')) return 'lesson';
  if (endpointTag.includes('revision')) return 'revision';
  if (endpointTag.includes('hint')) return 'hint';
  if (endpointTag.includes('outline')) return 'outline';
  if (endpointTag.includes('extract')) return 'extraction';
  if (endpointTag.includes('exams.generate')) return 'exam_generation';
  if (endpointTag.includes('exams.review')) return 'exam_review';
  if (endpointTag.includes('exams.grade')) return 'theory_grading';

  // Simple greetings or short clarification nudges can use the fast 20B tier; deep questions/checks use 120B
  const msg = (studentMessage || '').trim();
  if (msg.length > 0 && msg.length <= 28 && /^(hi|hello|hey|ok|okay|thanks|thank you|continue|next)[!.\s]*$/i.test(msg)) {
    return 'chat';
  }
  return 'evaluation';
}

export function selectGroqModel(params: {
  endpointTag: string;
  explicitModel?: string;
  preferredTier?: ModelTier;
  studentPlan?: StudentPlan;
  allowModelDowngrade?: boolean;
  studentMessage?: string;
}): ModelRouteDecision {
  const plan = params.studentPlan || 'free';
  const planAllowedMaxTier = PLAN_MAX_TIER[plan];
  const allowDowngrade = Boolean(params.allowModelDowngrade ?? GROQ_CONFIG.allowModelDowngradeOnFallback);

  if (params.explicitModel) {
    const isKey =
      params.explicitModel.startsWith('gsk_') ||
      params.explicitModel.startsWith('xai-') ||
      params.explicitModel.startsWith('sk-') ||
      params.explicitModel.startsWith('AIza');
    const modelToUse = isKey ? GROQ_CONFIG.primaryModel : params.explicitModel;
    const tier: ModelTier =
      modelToUse === GROQ_CONFIG.secondaryModel ? 'secondary_fast' : 'primary_high';
    return {
      model: modelToUse,
      tier,
      allowExplicitDowngrade: allowDowngrade,
      reason: 'Explicit model configured for request.',
    };
  }

  let targetTier: ModelTier;
  if (params.preferredTier) {
    targetTier = params.preferredTier;
  } else {
    const complexity = mapEndpointToComplexity(params.endpointTag, params.studentMessage);
    targetTier = COMPLEX_TASKS.has(complexity) ? 'primary_high' : 'secondary_fast';
  }

  // Enforce plan entitlement ceiling cleanly (no silent unauthorized escalation or downgrade)
  if (planAllowedMaxTier === 'secondary_fast' && targetTier === 'primary_high') {
    targetTier = 'secondary_fast';
  }

  const model =
    targetTier === 'primary_high' ? GROQ_CONFIG.primaryModel : GROQ_CONFIG.secondaryModel;

  return {
    model,
    tier: targetTier,
    allowExplicitDowngrade: allowDowngrade,
    reason:
      targetTier === 'primary_high'
        ? `Selected ${model} for high-complexity reasoning/teaching.`
        : `Selected ${model} for fast/lower-cost interaction.`,
  };
}

export function getExplicitDowngradeModel(
  currentModel: string,
  decision: ModelRouteDecision
): string | null {
  if (!decision.allowExplicitDowngrade) return null;
  if (currentModel === GROQ_CONFIG.primaryModel && GROQ_CONFIG.secondaryModel !== currentModel) {
    return GROQ_CONFIG.secondaryModel;
  }
  return null;
}
