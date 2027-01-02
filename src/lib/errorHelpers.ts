import { ApiError, StreamApiError } from './api';

export type FriendlyErrorKind = 'plan_limit' | 'high_traffic' | 'upload_error' | 'general';

export interface FriendlyErrorInfo {
  kind: FriendlyErrorKind;
  title: string;
  message: string;
  showUpgradeCta: boolean;
  upgradeLabel: string;
  canRetry: boolean;
  code?: string;
}

const PLAN_LIMIT_CODES = new Set([
  'upload_limit_exceeded',
  'workspace_limit_reached',
  'monthly_token_budget_exhausted',
  'daily_message_limit_reached',
  'weekly_media_limit_reached',
  'weekly_exam_limit_reached',
  'weekly_quiz_limit_reached',
]);

const HIGH_TRAFFIC_CODES = new Set([
  'rate_limit',
  'tpm_limit_exceeded',
  'quota_exhausted',
  'circuit_open',
  'provider_outage',
  'network_timeout',
  'incomplete_stream',
]);

function sanitizeProviderBrand(msg: string): string {
  return msg
    .replace(/\bGroq\b/gi, 'ApexStudy AI')
    .replace(/Request failed \(413\)/gi, 'This file was too large to process over the network.')
    .replace(/Request failed \(429\)/gi, 'ApexStudy AI is experiencing high traffic right now. Please try again in a few seconds.')
    .replace(/Request failed \(50[0234]\)/gi, 'ApexStudy AI is experiencing high demand right now. Please try again in a few seconds.');
}

export function classifyAppError(err: unknown, fallbackMessage?: string): FriendlyErrorInfo {
  const rawMessage =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : fallbackMessage || 'Something went wrong. Please try again.';

  const apiErr = err instanceof ApiError || err instanceof StreamApiError ? err : null;
  const code = (apiErr?.code || '').toLowerCase();
  const limitType = (apiErr && 'limitType' in apiErr ? apiErr.limitType : '') || '';
  const status = apiErr && 'status' in apiErr ? apiErr.status : undefined;
  const category = (apiErr && 'category' in apiErr ? apiErr.category : '') || '';
  const lower = `${code} ${limitType} ${rawMessage}`.toLowerCase();

  // 1. User's own subscription plan limit reached
  if (
    PLAN_LIMIT_CODES.has(code) ||
    Boolean(limitType) ||
    lower.includes('plan upload limit') ||
    lower.includes('plan limit') ||
    lower.includes('monthly ai allowance') ||
    lower.includes('message limit on the') ||
    lower.includes('for this week on') ||
    lower.includes('study space limit')
  ) {
    let title = 'Plan limit reached';
    if (code === 'upload_limit_exceeded' || limitType === 'upload_size' || lower.includes('upload limit')) {
      title = 'File exceeds your plan limit';
    } else if (code === 'daily_message_limit_reached' || limitType === 'daily_messages') {
      title = 'Daily tutor limit reached';
    } else if (code === 'workspace_limit_reached' || limitType === 'workspaces') {
      title = 'Study Space limit reached';
    } else if (code === 'weekly_exam_limit_reached' || code === 'weekly_quiz_limit_reached') {
      title = 'Weekly practice limit reached';
    } else if (code === 'weekly_media_limit_reached') {
      title = 'Weekly photo & voice limit reached';
    } else if (code === 'monthly_token_budget_exhausted') {
      title = 'Monthly AI allowance reached';
    }

    const cleanedMessage = sanitizeProviderBrand(rawMessage)
      .replace(/\s*in Settings\s*→\s*Subscription\.?/gi, '.')
      .replace(/\.\./g, '.')
      .trim();

    return {
      kind: 'plan_limit',
      title,
      message: cleanedMessage,
      showUpgradeCta: true,
      upgradeLabel: 'Upgrade Plan',
      canRetry: false,
      code: code || undefined,
    };
  }

  // 1b. Unsupported image/document modality (do not disguise as "busy")
  if (code === 'unsupported_modality' || category === 'UNSUPPORTED_MODALITY') {
    return {
      kind: 'upload_error',
      title: 'Could not read this file',
      message:
        'Image reading is temporarily unavailable on the server. Try uploading a PDF/DOCX/PPTX or paste your course topics below.',
      showUpgradeCta: false,
      upgradeLabel: 'Upgrade Plan',
      canRetry: true,
      code: 'unsupported_modality',
    };
  }

  // 2. High traffic / upstream AI rate-limiting / temporary capacity exhaustion
  if (
    HIGH_TRAFFIC_CODES.has(code) ||
    code.startsWith('provider_outage') ||
    code === 'cerebras_rate_limit' ||
    code === 'cerebras_quota_exhausted' ||
    code === 'cerebras_provider_outage' ||
    category === 'RATE_LIMIT' ||
    category === 'QUOTA_EXHAUSTED' ||
    category === 'PROVIDER_OUTAGE' ||
    status === 429 ||
    status === 503 ||
    lower.includes('rate limit') ||
    lower.includes('rate-limit') ||
    lower.includes('high traffic') ||
    lower.includes('high demand') ||
    lower.includes('peak capacity') ||
    lower.includes('quota is exhausted') ||
    lower.includes('overloaded')
  ) {
    return {
      kind: 'high_traffic',
      title: 'ApexStudy AI is busy right now',
      message:
        'ApexStudy AI is experiencing high traffic right now. Please retry in a few seconds, or upgrade for priority access.',
      showUpgradeCta: true,
      upgradeLabel: 'Upgrade for Priority',
      canRetry: true,
      code: code || 'high_traffic',
    };
  }

  // 3. Upload / payload error
  if (status === 413 || lower.includes('413') || lower.includes('too large')) {
    return {
      kind: 'upload_error',
      title: 'File could not be uploaded',
      message:
        'This file is too large for your current plan or device memory. Upgrade your plan for larger files, or skip uploading and paste your course topics below—ApexStudy will generate your outline for you.',
      showUpgradeCta: true,
      upgradeLabel: 'Upgrade Plan',
      canRetry: false,
      code: 'upload_limit_exceeded',
    };
  }

  // 4. General / network error
  return {
    kind: 'general',
    title: 'Something went wrong',
    message: sanitizeProviderBrand(rawMessage || fallbackMessage || 'Please try again in a moment.'),
    showUpgradeCta: false,
    upgradeLabel: 'Upgrade Plan',
    canRetry: true,
    code: code || undefined,
  };
}
