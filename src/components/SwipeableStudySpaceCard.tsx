import { useRef, useState } from 'react';
import { animate, motion, PanInfo, useMotionValue, useTransform } from 'motion/react';
import { Workspace } from '../types';

interface SwipeableStudySpaceCardProps {
  workspace: Workspace;
  compactMobileSummary?: boolean;
  onOpen: (workspaceId: string) => void;
  onDelete?: (workspaceId: string) => void;
}

const SNAP_OPEN_X = -104;
const FULL_SWIPE_DELETE_X = -168;

export function SwipeableStudySpaceCard({
  workspace,
  compactMobileSummary = false,
  onOpen,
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

    // Reset drag guard right after click phase settles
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
      {/* Revealed crimson delete tray tucked cleanly behind the card */}
      {onDelete && (
        <motion.div
          style={{ opacity: actionOpacity }}
          aria-hidden={!isSwipedOpen}
          className={`absolute inset-0 flex items-center justify-end rounded-md transition-colors duration-150 ${
            isArmedForInstantDelete
              ? 'bg-[#991B1B] dark:bg-[#7F1D1D]'
              : 'bg-[#C53030] dark:bg-[#9B2C2C]'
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

      {/* Draggable Study Space card surface */}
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
        className="group relative z-10 h-full flex flex-col justify-between gap-3.5 md:gap-5 rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 md:p-6 transition-colors duration-state-change ease-state-change hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container cursor-grab active:cursor-grabbing"
      >
        {/* Subtle depth edge only visible while actively sliding */}
        <motion.div
          aria-hidden="true"
          style={{ opacity: cardDragShadow }}
          className="pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-l from-black/25 to-transparent rounded-r-md"
        />

        <div className="flex flex-col gap-2.5 md:gap-3 min-w-0">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span
              role="status"
              className={
                isPending
                  ? 'font-label text-label-md text-[#9A5B13] dark:text-[#F0B469]'
                  : 'font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant'
              }
            >
              {workspace.statusBadge}
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                {workspace.lastActivityLabel}
              </span>
              {onDelete && (
                <>
                  {/* Subtle desktop hover/focus trigger that reveals the swipe delete confirmation tray */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (isSwipedOpen) closeSwipe();
                      else openSwipe();
                    }}
                    aria-label={isSwipedOpen ? `Cancel deleting ${workspace.title}` : `Delete ${workspace.title}`}
                    title={isSwipedOpen ? 'Cancel' : 'Delete study space'}
                    className={`hidden md:inline-flex items-center justify-center w-8 h-8 -mr-1.5 rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-error dark:hover:text-red-300 hover:bg-light-error-container/50 dark:hover:bg-red-950/40 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-error ${
                      isSwipedOpen ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                      {isSwipedOpen ? 'close' : 'delete_outline'}
                    </span>
                  </button>
                  {/* Keyboard-only accessible trigger on mobile without adding visual clutter */}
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
            <header className="flex flex-col gap-0.5 md:gap-1 min-w-0">
              <h3 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                {workspace.title}
              </h3>
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                Topic {Math.min(workspace.currentTopicIndex + 1, workspace.topics.length)} of {workspace.topics.length}
                {currentTopic ? ` · ${currentTopic.title}` : ''}
              </p>
            </header>
            <p
              className={
                compactMobileSummary
                  ? 'hidden md:block font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty'
                  : 'font-body text-body-sm md:text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty'
              }
            >
              {workspace.summaryPreview}
            </p>
          </button>
        </div>

        <div className="flex items-center justify-between pt-2.5 md:pt-3 border-t border-light-surface-container dark:border-dark-surface-container">
          <button
            type="button"
            onClick={handleCardActivate}
            className="w-full min-h-[44px] flex items-center justify-between font-label text-label-lg text-light-primary dark:text-dark-primary hover:underline"
          >
            <span>{isSwipedOpen ? 'Tap to cancel' : 'Continue Learning'}</span>
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              {isSwipedOpen ? 'chevron_right' : 'arrow_forward'}
            </span>
          </button>
        </div>
      </motion.article>
    </motion.div>
  );
}
