import { useRef, useState } from 'react';
import { animate, motion, PanInfo, useMotionValue, useTransform } from 'motion/react';
import { Workspace } from '../types';

import { getWorkspaceFlashcardStats } from '../lib/flashcards';

interface SwipeableStudySpaceCardProps {
  workspace: Workspace;
  compactMobileSummary?: boolean;
  onOpen: (workspaceId: string) => void;
  onQuickQuiz?: (workspaceId: string) => void;
  onOpenFlashcards?: (workspaceId: string) => void;
  onShare?: (workspaceId: string) => void;
  onDelete?: (workspaceId: string) => void;
}

const SNAP_OPEN_X = -104;
const FULL_SWIPE_DELETE_X = -168;

function getLastExamPercent(workspace: Workspace): number | null {
  const submitted = [...workspace.examAttempts]
    .reverse()
    .find((a) => a.status === 'submitted' || a.status === 'expired');
  if (!submitted) return null;
  const objEarned = submitted.objectiveScore?.earned || 0;
  const objTotal = submitted.objectiveScore?.total || 0;
  const theoryEarned = submitted.theoryScore?.earned || 0;
  const theoryTotal = submitted.theoryScore?.total || 0;
  const total = objTotal + theoryTotal;
  if (total <= 0) return null;
  return Math.round(((objEarned + theoryEarned) / total) * 100);
}

export function SwipeableStudySpaceCard({
  workspace,
  compactMobileSummary = false,
  onOpen,
  onQuickQuiz,
  onOpenFlashcards,
  onShare,
  onDelete,
}: SwipeableStudySpaceCardProps) {
  const x = useMotionValue(0);
  const [isSwipedOpen, setIsSwipedOpen] = useState(false);
  const [isArmedForInstantDelete, setIsArmedForInstantDelete] = useState(false);
  const [isDismissing, setIsDismissing] = useState(false);
  const didDragRef = useRef(false);

  // Compositor-only transforms driven directly by swipe offset
  const actionOpacity = useTransform(x, [-96, -28, 0], [1, 0.72, 0]);
  const iconScale = useTransform(x, [-180, -104, -36, 0], [1.18, 1, 0.82, 0.65]);
  const cardDragShadow = useTransform(x, [-80, -10, 0], [0.14, 0.06, 0]);

  const currentTopic = workspace.topics[workspace.currentTopicIndex] || workspace.topics[0];
  const isPending = workspace.statusBadge === 'Check pending';
  const isComplete = workspace.statusBadge === 'Course complete';

  const totalTopics = Math.max(1, workspace.topics.length);
  const completedTopics = workspace.topics.filter((t) => t.status === 'completed').length;
  const inProgressTopics = workspace.topics.filter((t) => t.status === 'in_progress').length;
  const masteryPercent = Math.min(
    100,
    Math.round(((completedTopics + inProgressTopics * 0.35) / totalTopics) * 100)
  );
  const lastExamScore = getLastExamPercent(workspace);
  const flashcardStats = getWorkspaceFlashcardStats(workspace);

  const topAccentClass = isComplete
    ? 'bg-emerald-500 dark:bg-emerald-400'
    : isPending
      ? 'bg-amber-500 dark:bg-amber-400'
      : workspace.sourceType === 'personal'
        ? 'bg-light-primary dark:bg-dark-primary'
        : 'bg-sky-600 dark:bg-sky-400';

  const closeSwipe = () => {
    setIsSwipedOpen(false);
    setIsArmedForInstantDelete(false);
    animate(x, 0, { type: 'spring', stiffness: 480, damping: 38 });
  };

  const openSwipe = () => {
    setIsSwipedOpen(true);
    setIsArmedForInstantDelete(false);
    animate(x, SNAP_OPEN_X, { type: 'spring', stiffness: 460, damping: 36 });
  };

  const commitDelete = () => {
    if (!onDelete || isDismissing) return;
    setIsDismissing(true);
    animate(x, -360, {
      duration: 0.2,
      ease: [0.22, 1, 0.36, 1],
      onComplete: () => {
        onDelete(workspace.id);
      },
    });
  };

  const handleDragStart = () => {
    didDragRef.current = true;
  };

  const handleDrag = (_event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    const currentX = x.get();
    const shouldArm = currentX <= FULL_SWIPE_DELETE_X || info.velocity.x <= -750;
    if (shouldArm !== isArmedForInstantDelete) {
      setIsArmedForInstantDelete(shouldArm);
    }
  };

  const handleDragEnd = (_event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    const currentX = x.get();
    const velocityX = info.velocity.x;

    window.setTimeout(() => {
      didDragRef.current = false;
    }, 80);

    if (onDelete && (currentX <= FULL_SWIPE_DELETE_X || velocityX <= -700)) {
      commitDelete();
      return;
    }

    if (onDelete && (currentX <= -54 || velocityX <= -220)) {
      openSwipe();
      return;
    }

    closeSwipe();
  };

  const handleCardActivate = () => {
    if (didDragRef.current || isDismissing) return;
    if (isSwipedOpen) {
      closeSwipe();
      return;
    }
    onOpen(workspace.id);
  };

  return (
    <motion.div
      layout
      initial={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.94, transition: { duration: 0.18, ease: [0.16, 1, 0.3, 1] } }}
      className="relative h-full rounded-md overflow-hidden select-none touch-pan-y"
    >
      {/* Revealed rose/crimson delete tray tucked behind the card */}
      {onDelete && (
        <motion.div
          style={{ opacity: actionOpacity }}
          aria-hidden={!isSwipedOpen}
          className={`absolute inset-0 flex items-center justify-end rounded-md transition-colors duration-150 ${
            isArmedForInstantDelete
              ? 'bg-[#BE123C] dark:bg-[#9F1239]'
              : 'bg-[#E11D48] dark:bg-[#BE123C]'
          }`}
        >
          <button
            type="button"
            tabIndex={isSwipedOpen ? 0 : -1}
            onClick={(e) => {
              e.stopPropagation();
              commitDelete();
            }}
            aria-label={`Delete study space ${workspace.title}`}
            className="h-full min-w-[104px] px-4 flex flex-col items-center justify-center gap-1.5 text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/80 cursor-pointer"
          >
            <motion.span
              style={{ scale: iconScale }}
              className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-white/15"
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                {isArmedForInstantDelete ? 'delete_forever' : 'delete'}
              </span>
            </motion.span>
            <span className="font-label text-label-sm tracking-wide whitespace-nowrap">
              {isArmedForInstantDelete ? 'Release' : 'Delete'}
            </span>
          </button>
        </motion.div>
      )}

      {/* Elevated Pure White / Midnight Slate Study Space card */}
      <motion.article
        style={{ x }}
        drag={onDelete && !isDismissing ? 'x' : false}
        dragDirectionLock
        dragConstraints={{ left: -215, right: 0 }}
        dragElastic={{ left: 0.12, right: 0.03 }}
        dragMomentum={false}
        onDragStart={handleDragStart}
        onDrag={handleDrag}
        onDragEnd={handleDragEnd}
        whileDrag={{ cursor: 'grabbing' }}
        className="group relative z-10 h-full flex flex-col justify-between gap-4 rounded-md bg-white dark:bg-[#0E0E10] border border-light-outline-variant/90 dark:border-dark-outline-variant shadow-[0_1px_2px_rgba(9,9,11,0.04)] hover:border-light-primary/45 dark:hover:border-dark-primary/45 hover:shadow-[0_8px_24px_-12px_rgba(37,99,235,0.16)] transition-all overflow-hidden cursor-grab active:cursor-grabbing"
      >
        {/* Top 3px subject/status accent strip */}
        <div className={`h-[3px] w-full ${topAccentClass}`} aria-hidden="true" />

        {/* Subtle depth edge while sliding */}
        <motion.div
          aria-hidden="true"
          style={{ opacity: cardDragShadow }}
          className="pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-l from-black/25 to-transparent rounded-r-md"
        />

        <div className="px-4 md:px-5 pt-1 flex flex-col gap-3 min-w-0 flex-1">
          {/* Status + Time + Desktop Delete */}
          <div className="flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              {workspace.courseCode && (
                <span className="font-mono text-[11px] font-semibold text-light-primary dark:text-dark-primary uppercase shrink-0">
                  {workspace.courseCode}
                </span>
              )}
              <span
                role="status"
                className={
                  isPending
                    ? 'font-label text-xs text-amber-700 dark:text-amber-300 truncate'
                    : isComplete
                      ? 'font-label text-xs text-emerald-700 dark:text-emerald-400 truncate'
                      : 'font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant truncate'
                }
              >
                {workspace.courseCode ? `· ${workspace.statusBadge}` : workspace.statusBadge}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <span className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                {workspace.lastActivityLabel}
              </span>
              {onDelete && (
                <>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (isSwipedOpen) closeSwipe();
                      else openSwipe();
                    }}
                    aria-label={isSwipedOpen ? `Cancel deleting ${workspace.title}` : `Delete ${workspace.title}`}
                    title={isSwipedOpen ? 'Cancel' : 'Delete study space'}
                    className={`hidden md:inline-flex items-center justify-center w-7 h-7 -mr-1 rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-error dark:hover:text-dark-error hover:bg-light-error-container/60 dark:hover:bg-dark-error-container/40 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-error ${
                      isSwipedOpen ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                      {isSwipedOpen ? 'close' : 'delete_outline'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (isSwipedOpen) closeSwipe();
                      else openSwipe();
                    }}
                    className="md:hidden sr-only focus:not-sr-only focus:inline-flex focus:items-center focus:px-2 focus:py-1 focus:rounded focus:bg-light-error focus:text-white focus:text-xs"
                  >
                    {isSwipedOpen ? 'Cancel remove' : 'Remove'}
                  </button>
                </>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={handleCardActivate}
            className="text-left flex flex-col gap-2 min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary rounded-sm"
          >
            <header className="flex flex-col gap-1 min-w-0">
              <h3 className="font-headline text-[17px] leading-snug text-light-on-surface dark:text-dark-on-surface line-clamp-2">
                {workspace.title}
              </h3>
              <p className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant truncate tabular-nums">
                Topic {Math.min(workspace.currentTopicIndex + 1, workspace.topics.length)} of {workspace.topics.length}
                {currentTopic ? ` · ${currentTopic.title}` : ''}
              </p>
            </header>

            <p
              className={
                compactMobileSummary
                  ? 'hidden md:block font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant line-clamp-2'
                  : 'font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant line-clamp-2'
              }
            >
              {workspace.summaryPreview}
            </p>
          </button>

          {/* Topic Mastery Bar + Last Exam Score */}
          <div className="mt-auto pt-1 flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-body text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                {completedTopics}/{workspace.topics.length} topics mastered
              </span>
              <div className="flex items-center gap-2 shrink-0">
                {lastExamScore !== null && (
                  <span
                    className={`font-mono text-[11px] font-medium tabular-nums ${
                      lastExamScore >= 70
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    Last exam {lastExamScore}%
                  </span>
                )}
                <span className="font-mono text-[11px] font-semibold tabular-nums text-light-on-surface dark:text-dark-on-surface">
                  {masteryPercent}%
                </span>
              </div>
            </div>
            <div className="h-1.5 w-full rounded-full bg-light-surface-container dark:bg-dark-surface-container overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  isComplete
                    ? 'bg-emerald-500 dark:bg-emerald-400'
                    : 'bg-light-primary dark:bg-dark-primary'
                }`}
                style={{ width: `${Math.max(masteryPercent, completedTopics > 0 || inProgressTopics > 0 ? 8 : 0)}%` }}
              />
            </div>
          </div>
        </div>

        {/* Footer Actions: Continue Learning + Quick Quiz */}
        <div className="px-4 md:px-5 pb-3.5 pt-2.5 border-t border-light-outline-variant/60 dark:border-dark-outline-variant/60 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleCardActivate}
            className="min-h-[40px] flex-1 inline-flex items-center gap-1.5 font-label text-label-md text-light-primary dark:text-dark-primary hover:underline text-left"
          >
            <span>{isSwipedOpen ? 'Tap to cancel' : 'Continue Learning'}</span>
            <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
              {isSwipedOpen ? 'chevron_right' : 'arrow_forward'}
            </span>
          </button>

          {!isSwipedOpen && (
            <div className="flex items-center gap-1.5 shrink-0">
              {onOpenFlashcards && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenFlashcards(workspace.id);
                  }}
                  aria-label={`Open flashcards for ${workspace.title}`}
                  title={
                    flashcardStats.dueCount > 0
                      ? `${flashcardStats.dueCount} flashcards due today`
                      : 'Smart Flashcards'
                  }
                  className={`relative min-h-[36px] w-9 rounded-full border inline-flex items-center justify-center transition-colors shrink-0 ${
                    flashcardStats.dueCount > 0
                      ? 'border-amber-500/45 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                      : 'border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant hover:border-light-primary hover:text-light-primary dark:hover:border-dark-primary dark:hover:text-dark-primary'
                  }`}
                >
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                    style
                  </span>
                  {flashcardStats.dueCount > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-white font-mono text-[10px] font-bold inline-flex items-center justify-center tabular-nums">
                      {flashcardStats.dueCount > 9 ? '9+' : flashcardStats.dueCount}
                    </span>
                  )}
                </button>
              )}

              {onShare && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onShare(workspace.id);
                  }}
                  aria-label={`Share ${workspace.title} with classmates`}
                  title="Share course with classmates"
                  className="min-h-[36px] w-9 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant hover:border-light-primary hover:text-light-primary dark:hover:border-dark-primary dark:hover:text-dark-primary inline-flex items-center justify-center transition-colors shrink-0"
                >
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                    share
                  </span>
                </button>
              )}

              {onQuickQuiz && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onQuickQuiz(workspace.id);
                  }}
                  className="min-h-[36px] px-3 py-1 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface hover:border-light-primary dark:hover:border-dark-primary hover:text-light-primary dark:hover:text-dark-primary font-label text-xs inline-flex items-center gap-1 transition-colors shrink-0"
                >
                  <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                    quiz
                  </span>
                  <span>Quiz</span>
                </button>
              )}
            </div>
          )}
        </div>
      </motion.article>
    </motion.div>
  );
}
