import { useEffect } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';

export interface XpCelebrationItem {
  id: string;
  xpEarned: number;
  headline: string;
  detail?: string;
  tone?: 'xp' | 'streak' | 'badge';
}

interface XpCelebrationToastProps {
  item: XpCelebrationItem | null;
  onDismiss: () => void;
}

export function XpCelebrationToast({ item, onDismiss }: XpCelebrationToastProps) {
  const prefersReducedMotion = useReducedMotion();

  useEffect(() => {
    if (!item) return;
    const timer = window.setTimeout(onDismiss, 4200);
    return () => window.clearTimeout(timer);
  }, [item, onDismiss]);

  return (
    <div
      className="fixed bottom-20 md:bottom-6 right-4 md:right-6 z-50 pointer-events-none max-w-sm w-[calc(100vw-2rem)]"
      aria-live="polite"
    >
      <AnimatePresence>
        {item && (
          <motion.div
            key={item.id}
            initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.96 }}
            animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.98 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="pointer-events-auto rounded-md border border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-[#0E0E10] shadow-[0_12px_32px_-8px_rgba(9,9,11,0.18)] dark:shadow-[0_16px_36px_-8px_rgba(0,0,0,0.7)] px-4 py-3 flex items-center gap-3"
          >
            <div
              className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                item.tone === 'badge'
                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                  : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
              }`}
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                {item.tone === 'badge'
                  ? 'workspace_premium'
                  : item.tone === 'streak'
                    ? 'local_fire_department'
                    : 'bolt'}
              </span>
            </div>

            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                  +{item.xpEarned} XP
                </span>
                <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface truncate">
                  {item.headline}
                </span>
              </div>
              {item.detail && (
                <p className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant truncate mt-0.5">
                  {item.detail}
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss celebration"
              className="w-7 h-7 rounded-full inline-flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container shrink-0"
            >
              <span className="material-symbols-outlined text-[16px]">close</span>
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
