import { ExamAttempt, FlashcardRating, SpacedFlashcard, Workspace } from '../types';
import { toLocalDateKey } from './studyHabits';

export function addDaysToDateKey(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + Math.max(0, Math.round(days)), 12, 0, 0, 0);
  return toLocalDateKey(dt);
}

/**
 * Clean SM-2 Spaced Repetition scheduler mapped to Again / Good / Easy ratings.
 */
export function scheduleFlashcardReview(
  card: SpacedFlashcard,
  rating: FlashcardRating,
  now: Date = new Date()
): SpacedFlashcard {
  const todayKey = toLocalDateKey(now);
  let ease = Number.isFinite(card.easeFactor) ? card.easeFactor : 2.5;
  let reps = Number.isFinite(card.repetitions) ? card.repetitions : 0;
  let interval = Number.isFinite(card.intervalDays) ? card.intervalDays : 0;

  if (rating === 'again') {
    reps = 0;
    interval = 0; // Due again today / next pass
    ease = Math.max(1.3, Number((ease - 0.2).toFixed(2)));
  } else if (rating === 'good') {
    if (reps === 0) {
      interval = 1;
    } else if (reps === 1) {
      interval = 3;
    } else {
      interval = Math.max(2, Math.round(interval * ease));
    }
    reps += 1;
  } else {
    // easy
    if (reps === 0) {
      interval = 4;
    } else if (reps === 1) {
      interval = 6;
    } else {
      interval = Math.max(4, Math.round(interval * ease * 1.3));
    }
    reps += 1;
    ease = Math.min(3.0, Number((ease + 0.15).toFixed(2)));
  }

  return {
    ...card,
    easeFactor: ease,
    repetitions: reps,
    intervalDays: interval,
    nextReviewDate: interval === 0 ? todayKey : addDaysToDateKey(todayKey, interval),
    lastReviewedAt: now.toISOString(),
  };
}

export function previewNextIntervalLabel(card: SpacedFlashcard, rating: FlashcardRating): string {
  const simulated = scheduleFlashcardReview(card, rating);
  if (simulated.intervalDays <= 0) return 'Again today';
  if (simulated.intervalDays === 1) return '1 day';
  return `${simulated.intervalDays} days`;
}

export function isFlashcardDue(card: SpacedFlashcard, todayKey: string = toLocalDateKey()): boolean {
  if (!card.nextReviewDate) return true;
  return card.nextReviewDate <= todayKey;
}

export interface WorkspaceFlashcardStats {
  total: number;
  dueCount: number;
  masteredCount: number;
  learningCount: number;
}

export function getWorkspaceFlashcardStats(
  workspace: Workspace,
  todayKey: string = toLocalDateKey()
): WorkspaceFlashcardStats {
  const cards = workspace.flashcards || [];
  let dueCount = 0;
  let masteredCount = 0;
  for (const card of cards) {
    if (isFlashcardDue(card, todayKey)) dueCount += 1;
    if (card.repetitions >= 2 && card.intervalDays >= 3) masteredCount += 1;
  }
  return {
    total: cards.length,
    dueCount,
    masteredCount,
    learningCount: Math.max(0, cards.length - masteredCount),
  };
}

export interface DueFlashcardQueueItem {
  workspace: Workspace;
  dueCount: number;
  totalCount: number;
}

export function getDueFlashcardsByWorkspace(
  workspaces: Workspace[],
  todayKey: string = toLocalDateKey()
): { totalDue: number; totalCards: number; queues: DueFlashcardQueueItem[] } {
  const queues: DueFlashcardQueueItem[] = [];
  let totalDue = 0;
  let totalCards = 0;

  for (const workspace of workspaces) {
    const cards = workspace.flashcards || [];
    if (cards.length === 0) continue;
    totalCards += cards.length;
    const dueCount = cards.filter((c) => isFlashcardDue(c, todayKey)).length;
    totalDue += dueCount;
    if (dueCount > 0) {
      queues.push({ workspace, dueCount, totalCount: cards.length });
    }
  }

  queues.sort((a, b) => b.dueCount - a.dueCount);
  return { totalDue, totalCards, queues };
}

export function createSpacedFlashcard(input: {
  workspaceId: string;
  topicId?: string;
  topicTitle: string;
  front: string;
  back: string;
  hint?: string;
  tag?: string;
  source: SpacedFlashcard['source'];
}): SpacedFlashcard {
  const now = new Date();
  return {
    id: `fc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    workspaceId: input.workspaceId,
    topicId: input.topicId,
    topicTitle: input.topicTitle.trim() || 'General',
    front: input.front.trim(),
    back: input.back.trim(),
    hint: input.hint?.trim() || undefined,
    tag: input.tag?.trim() || undefined,
    easeFactor: 2.5,
    intervalDays: 0,
    repetitions: 0,
    nextReviewDate: toLocalDateKey(now),
    createdAt: now.toISOString(),
    source: input.source,
  };
}

function normalizePromptKey(front: string): string {
  return front.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 96);
}

export function mergeFlashcards(
  existing: SpacedFlashcard[],
  incoming: SpacedFlashcard[]
): { merged: SpacedFlashcard[]; addedCount: number } {
  const seen = new Set(existing.map((c) => normalizePromptKey(c.front)));
  const added: SpacedFlashcard[] = [];

  for (const card of incoming) {
    if (!card.front.trim() || !card.back.trim()) continue;
    const key = normalizePromptKey(card.front);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    added.push(card);
  }

  return {
    merged: [...added, ...existing].slice(0, 120),
    addedCount: added.length,
  };
}

/**
 * Instantly turns missed or skipped exam questions into active-recall SM-2 flashcards.
 */
export function createFlashcardsFromMissedAttempt(
  attempt: ExamAttempt,
  workspaceId: string
): SpacedFlashcard[] {
  const cards: SpacedFlashcard[] = [];

  for (const q of attempt.objectiveQuestions) {
    const selected = attempt.objectiveAnswers[q.id];
    const isCorrect = selected !== undefined && selected === q.correctIndex;
    if (isCorrect) continue;

    const correctOption = q.options[q.correctIndex] || '';
    const answerParts = [
      correctOption ? `Correct Answer: ${correctOption}` : '',
      q.explanation ? q.explanation.trim() : '',
    ].filter(Boolean);

    if (!answerParts.length) continue;

    cards.push(
      createSpacedFlashcard({
        workspaceId,
        topicId: q.topicId,
        topicTitle: q.topicTitle,
        front: q.prompt,
        back: answerParts.join('\n\n'),
        hint: `Focus on ${q.topicTitle}`,
        tag: 'Missed Exam Q',
        source: 'missed_exam',
      })
    );
  }

  for (const q of attempt.theoryQuestions) {
    const score = attempt.theoryScore?.perQuestion[q.id];
    const earned = score?.marksAwarded ?? 0;
    if (earned >= q.marks) continue;

    const prompt =
      Array.isArray(q.subParts) && q.subParts.length > 0
        ? q.subParts.map((sp) => `${sp.label} ${sp.prompt}`).join('\n')
        : `(a) ${q.partAPrompt}\n(b) ${q.partBPrompt}`;

    const back = (score?.feedback || q.markingGuide || '').trim();
    if (!back) continue;

    cards.push(
      createSpacedFlashcard({
        workspaceId,
        topicId: q.topicId,
        topicTitle: q.topicTitle,
        front: prompt,
        back,
        hint: `Theory (${q.marks} marks) · ${q.topicTitle}`,
        tag: 'Missed Theory',
        source: 'missed_exam',
      })
    );
  }

  return cards.slice(0, 15);
}
