import { FeedbackTriggerSource } from './api';

export const FOUNDER_WHATSAPP_NUMBER = '2349132282469';

const SUBMITTED_COOLDOWN_MS = 21 * 24 * 60 * 60 * 1000; // 21 days after submitting
const DISMISSED_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000; // 7 days after clicking "Not now"

interface StoredFeedbackState {
  lastSubmittedAt?: number;
  lastDismissedAt?: number;
}

function storageKey(userId: string): string {
  return `apexstudy_feedback_state_v1_${userId || 'guest'}`;
}

function readState(userId: string): StoredFeedbackState {
  try {
    const raw = localStorage.getItem(storageKey(userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as StoredFeedbackState;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeState(userId: string, state: StoredFeedbackState): void {
  try {
    localStorage.setItem(storageKey(userId), JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export function canAutoPromptFeedback(userId: string): boolean {
  const state = readState(userId);
  const now = Date.now();
  if (state.lastSubmittedAt && now - state.lastSubmittedAt < SUBMITTED_COOLDOWN_MS) {
    return false;
  }
  if (state.lastDismissedAt && now - state.lastDismissedAt < DISMISSED_COOLDOWN_MS) {
    return false;
  }
  return true;
}

export function markFeedbackSubmitted(userId: string): void {
  const state = readState(userId);
  writeState(userId, { ...state, lastSubmittedAt: Date.now() });
}

export function markFeedbackDismissed(userId: string): void {
  const state = readState(userId);
  writeState(userId, { ...state, lastDismissedAt: Date.now() });
}

export function detectDeviceType(): 'mobile' | 'desktop' {
  if (typeof window === 'undefined') return 'desktop';
  return window.innerWidth < 768 ? 'mobile' : 'desktop';
}

export function buildFounderWhatsAppUrl(params: {
  rating: number;
  tags: string[];
  comment: string;
  courseTitle?: string;
  studentName?: string;
  triggerSource: FeedbackTriggerSource;
}): string {
  const lines = [
    `Hi ApexStudy Founder, I just shared feedback (${params.rating}/5) from ApexStudy AI.`,
    params.courseTitle ? `Course: ${params.courseTitle}` : '',
    params.tags.length > 0 ? `Topic: ${params.tags.join(', ')}` : '',
    params.comment.trim() ? `Note: ${params.comment.trim()}` : '',
    params.studentName ? `— ${params.studentName}` : '',
  ].filter(Boolean);

  return `https://wa.me/${FOUNDER_WHATSAPP_NUMBER}?text=${encodeURIComponent(lines.join('\n'))}`;
}
