import { useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { SharedStudySpacePreview } from '../types';
import { ExpressiveAvatar, VerifiedCheckBadge } from './ExpressiveAvatar';

interface SharedSpaceImportModalProps {
  space: SharedStudySpacePreview | null;
  isCloning: boolean;
  error?: string | null;
  onConfirmClone: (space: SharedStudySpacePreview) => Promise<void>;
  onDismiss: () => void;
}

export function SharedSpaceImportModal({
  space,
  isCloning,
  error,
  onConfirmClone,
  onDismiss,
}: SharedSpaceImportModalProps) {
  const prefersReducedMotion = useReducedMotion();
  const [showAllTopics, setShowAllTopics] = useState(false);

  if (!space) return null;

  const visibleTopics = showAllTopics ? space.topics : space.topics.slice(0, 5);

  return (
    <AnimatePresence>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Clone shared course: ${space.title}`}
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/75 backdrop-blur-sm"
      >
        <motion.div
          initial={prefersReducedMotion ? false : { opacity: 0, y: 18, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={prefersReducedMotion ? undefined : { opacity: 0, y: 12, scale: 0.98 }}
          transition={{ duration: 0.2 }}
          className="w-full sm:max-w-lg max-h-[90dvh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#0A0A0C] border border-light-outline-variant dark:border-dark-outline-variant shadow-2xl overflow-hidden"
        >
          <header className="shrink-0 px-5 py-4 border-b border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <ExpressiveAvatar
                fullName={space.creatorName}
                initials={space.creatorInitials}
                config={space.creatorAvatarConfig}
                size="sm"
                interactive
                className="shrink-0"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1 min-w-0">
                  <span className="font-label text-xs text-light-on-surface dark:text-dark-on-surface truncate">
                    Shared by {space.creatorName}
                  </span>
                  {space.creatorVerified && <VerifiedCheckBadge size="sm" />}
                </div>
                <p className="font-body text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                  {space.creatorInstitution || space.institutionContext}
                  {space.cloneCount > 0 ? ` · Cloned ${space.cloneCount}×` : ''}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Close shared course preview"
              className="w-9 h-9 rounded-full inline-flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container shrink-0"
            >
              <span className="material-symbols-outlined text-[20px]">close</span>
            </button>
          </header>

          <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <span className="inline-flex items-center self-start rounded-full bg-light-primary/10 dark:bg-dark-primary/15 text-light-primary dark:text-dark-primary px-2.5 py-0.5 font-mono text-xs font-semibold">
                {space.courseCode}
              </span>
              <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                {space.title}
              </h2>
              <p className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {space.topics.length} structured {space.topics.length === 1 ? 'topic' : 'topics'}
                {space.flashcards.length > 0 ? ` · ${space.flashcards.length} Smart Flashcards included` : ''}
              </p>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl bg-light-error-container text-light-on-error-container px-3.5 py-2.5 font-body text-xs"
              >
                {error}
              </div>
            )}

            <div className="rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low/50 dark:bg-[#111114] p-3.5 flex flex-col gap-2">
              <span className="font-label text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Course Outline Preview
              </span>
              <ol className="flex flex-col gap-2">
                {visibleTopics.map((t, idx) => (
                  <li key={`${t.order}-${idx}`} className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-light-surface-container dark:bg-dark-surface-container font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant inline-flex items-center justify-center shrink-0 mt-0.5">
                      {t.order}
                    </span>
                    <div className="min-w-0">
                      <p className="font-label text-xs text-light-on-surface dark:text-dark-on-surface">
                        {t.title}
                      </p>
                      {t.summary && (
                        <p className="font-body text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant line-clamp-2">
                          {t.summary}
                        </p>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
              {space.topics.length > 5 && (
                <button
                  type="button"
                  onClick={() => setShowAllTopics((v) => !v)}
                  className="self-start font-label text-xs text-light-primary dark:text-dark-primary hover:underline pt-1"
                >
                  {showAllTopics ? 'Show fewer topics' : `Show all ${space.topics.length} topics`}
                </button>
              )}
            </div>
          </div>

          <footer className="shrink-0 px-5 py-4 border-t border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-end gap-2.5">
            <button
              type="button"
              disabled={isCloning}
              onClick={onDismiss}
              className="rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-4 py-2.5 font-label text-label-md text-light-on-surface dark:text-dark-on-surface"
            >
              Not now
            </button>
            <button
              type="button"
              disabled={isCloning}
              onClick={() => void onConfirmClone(space)}
              className="inline-flex items-center gap-2 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-2.5 font-label text-label-md hover:opacity-95 disabled:opacity-60"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                {isCloning ? 'progress_activity' : 'library_add'}
              </span>
              <span>{isCloning ? 'Cloning...' : 'Add to My Study Spaces'}</span>
            </button>
          </footer>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
