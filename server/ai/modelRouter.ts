import { GROQ_CONFIG } from './config.js';
import { ModelTier, RequestComplexity, StudentPlan } from './types.js';

export interface ModelRouteDecision {
  model: string;
  tier: ModelTier;
  allowExplicitDowngrade: boolean;
  reason: string;
}

const PLAN_MAX_TIER: Record<StudentPlan, ModelTier> = {
  free: 'secondary_fast', // Free tier uses GPT-OSS 20B to keep free acquisition cost under ~₦115/mo
  pro: 'primary_high', // Pro uses Smart Hybrid (120B for complex tasks, 20B for quick turns & eco mode)
  plus: 'primary_high', // Plus prioritizes 120B across tasks (eco mode at >=85% monthly budget)
};

const PRO_HIGH_COMPLEXITY_TASKS = new Set<RequestComplexity>([
  'lesson',
  'evaluation',
  'exam_generation',
  'exam_review',
  'revision',
  'theory_grading',
]);

const PLUS_ESSENTIAL_HIGH_TASKS = new Set<RequestComplexity>([
  'lesson',
  'exam_generation',
  'theory_grading',
]);

export function mapEndpointToComplexity(endpointTag: string, studentMessage?: string): RequestComplexity {
  if (endpointTag.includes('lesson')) return 'lesson';
  if (endpointTag.includes('revision')) return 'revision';
  if (endpointTag.includes('hint')) return 'hint';
  if (endpointTag.includes('outline')) return 'outline';
  if (endpointTag.includes('extract')) return 'extraction';
  if (endpointTag.includes('exams.generate.quiz')) return 'chat'; // Quizzes route efficiently on smart hybrid
  if (endpointTag.includes('exams.generate')) return 'exam_generation';
  if (endpointTag.includes('exams.review')) return 'exam_review';
  if (endpointTag.includes('exams.grade')) return 'theory_grading';

  // Short greetings or quick follow-ups route to 20B on Pro
  const msg = (studentMessage || '').trim();
  if (msg.length > 0 && msg.length <= 45 && /^(hi|hello|hey|ok|okay|thanks|thank you|continue|next|yes|no|got it|go on)[!.\s]*$/i.test(msg)) {
    return 'chat';
  }
  if (endpointTag.includes('tutor.stream.chat')) {
    return 'evaluation';
  }
  return 'evaluation';
}

export function selectGroqModel(params: {
  endpointTag: string;
  explicitModel?: string;
  preferredTier?: ModelTier;
  studentPlan?: StudentPlan;
  ecoModeActive?: boolean;
  allowModelDowngrade?: boolean;
  studentMessage?: string;
}): ModelRouteDecision {
  const plan: StudentPlan = params.studentPlan || 'free';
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

  const complexity = mapEndpointToComplexity(params.endpointTag, params.studentMessage);

  let targetTier: ModelTier;
  if (params.preferredTier) {
    targetTier = params.preferredTier;
  } else if (plan === 'free') {
    targetTier = 'secondary_fast';
  } else if (plan === 'plus') {
    // Plus prioritizes 120B across tasks; when Eco Mode activates (>=85%), reserve 120B for core exam/lesson tasks
    targetTier = params.ecoModeActive
      ? PLUS_ESSENTIAL_HIGH_TASKS.has(complexity)
        ? 'primary_high'
        : 'secondary_fast'
      : 'primary_high';
  } else {
    // Pro Smart Hybrid: 120B for complex teaching/exams/grading, 20B for quick turns & Eco Mode (>=80%)
    if (params.ecoModeActive) {
      targetTier = complexity === 'theory_grading' ? 'primary_high' : 'secondary_fast';
    } else {
      targetTier = PRO_HIGH_COMPLEXITY_TASKS.has(complexity) ? 'primary_high' : 'secondary_fast';
    }
  }

  // Enforce plan entitlement ceiling cleanly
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
        ? `Selected ${model} (${plan} tier high-complexity reasoning).`
        : `Selected ${model} (${plan}${params.ecoModeActive ? ' eco-mode' : ''} fast/cost-optimized route).`,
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
