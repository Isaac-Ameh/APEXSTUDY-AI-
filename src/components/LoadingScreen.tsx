import { motion, useReducedMotion } from 'motion/react';

interface LoadingScreenProps {
  caption?: string;
}

/**
 * Seamless animated ApexStudy AI brand loader used during auth & account hydration.
 * Replaces any jarring text transition ("Opening your studio") with the animated emblem & wordmark.
 */
export function LoadingScreen({ caption }: LoadingScreenProps = {}) {
  const prefersReducedMotion = useReducedMotion();

  return (
    <main
      className="min-h-[100dvh] w-full bg-light-surface dark:bg-dark-surface flex flex-col items-center justify-center px-6 py-10 select-none overflow-hidden"
      aria-label="Loading ApexStudy AI"
    >
      <div className="flex flex-col items-center gap-5">
        <div className="flex items-center justify-center">
          {/* Animated Trademark Emblem */}
          <motion.div
            animate={prefersReducedMotion ? undefined : { scale: [1, 1.04, 1] }}
            transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
            className="shrink-0"
          >
            <svg
              viewBox="0 0 64 64"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
              className="w-14 h-14 md:w-16 md:h-16"
            >
              {/* Peak A structure */}
              <motion.path
                d="M32 9L38.4 20.8L41.6 16.2L55 52H44.6L32 29.2L19.4 52H9L22.4 18.6L25.6 22.8L32 9ZM32 18.5L25.2 31.2L22.8 27.6L15.4 46.8H19.8L32 24.4L44.2 46.8H48.6L40.8 26.2L38.2 30.2L32 18.5Z"
                fillRule="evenodd"
                className="fill-light-primary dark:fill-dark-primary"
                initial={prefersReducedMotion ? false : { opacity: 0.4, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
              />

              {/* Warm amber diamond core */}
              <motion.path
                d="M32 37.5L37.5 45L32 52.5L26.5 45L32 37.5Z"
                fill="#C87D32"
                animate={prefersReducedMotion ? undefined : { opacity: [0.72, 1, 0.72] }}
                transition={{ duration: 1.5, repeat: Infinity, ease: 'easeInOut' }}
              />

              {/* 4-point amber AI crest star */}
              <motion.path
                d="M44.5 9.5L45.8 13.2L49.5 14.5L45.8 15.8L44.5 19.5L43.2 15.8L39.5 14.5L43.2 13.2L44.5 9.5Z"
                fill="#C87D32"
                animate={
                  prefersReducedMotion
                    ? undefined
                    : { scale: [0.88, 1.14, 0.88], rotate: [0, 12, 0] }
                }
                transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
                style={{ transformOrigin: '44.5px 14.5px' }}
              />
            </svg>
          </motion.div>

          {/* Wordmark Lockup */}
          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, x: -8 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
            className="pl-3 md:pl-3.5"
          >
            <h1 className="font-display text-[30px] md:text-[40px] leading-none tracking-tight text-light-on-surface dark:text-dark-on-surface whitespace-nowrap">
              <span className="font-bold">Apex</span>
              <span className="font-normal">Study</span>{' '}
              <span className="font-bold text-[#C87D32] dark:text-[#E59B4C]">AI</span>
            </h1>
          </motion.div>
        </div>

        {/* Sleek indeterminate progress bar (no jarring "Opening your studio" text) */}
        <div
          className="w-36 md:w-40 flex flex-col items-center gap-2.5"
          role="status"
          aria-label="Loading ApexStudy AI"
        >
          <div className="w-full h-1 bg-light-surface-container-high dark:bg-dark-surface-container-high rounded-full overflow-hidden relative">
            <motion.div
              className="h-full w-1/2 rounded-full bg-light-primary dark:bg-dark-primary"
              initial={prefersReducedMotion ? { x: '50%' } : { x: '-100%' }}
              animate={prefersReducedMotion ? { x: '50%' } : { x: ['-100%', '220%'] }}
              transition={{ duration: 1.25, repeat: Infinity, ease: [0.4, 0, 0.2, 1] }}
            />
          </div>
          {caption && (
            <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-center">
              {caption}
            </span>
          )}
        </div>
      </div>
    </main>
  );
}
