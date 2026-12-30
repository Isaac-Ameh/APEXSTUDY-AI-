import { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';

interface SplashScreenProps {
  /** Called once the staged emblem -> full logo animation finishes */
  onComplete?: () => void;
  /** Optional status caption shown if auth/data is still syncing after the reveal */
  statusText?: string;
  /** When true, skips the initial emblem-only pause for seamless handoff from the HTML preloader */
  instantLockup?: boolean;
}

/**
 * Animated Splash Screen (Staged Logo Reveal):
 * Stage 1: Geometric forest-green peak A rises, amber diamond core locks in, 4-point AI star gleams.
 * Stage 2: Emblem glides into lockup position as the full "ApexStudy AI" wordmark & tagline unveil.
 */
export function SplashScreen({ onComplete, statusText, instantLockup = false }: SplashScreenProps) {
  const prefersReducedMotion = useReducedMotion();
  const [stage, setStage] = useState<'emblem' | 'wordmark'>(() =>
    prefersReducedMotion || instantLockup ? 'wordmark' : 'emblem'
  );

  useEffect(() => {
    if (prefersReducedMotion || instantLockup) {
      setStage('wordmark');
      if (!onComplete) return;
      const t = window.setTimeout(onComplete, instantLockup ? 820 : 350);
      return () => window.clearTimeout(t);
    }

    const revealTimer = window.setTimeout(() => {
      setStage('wordmark');
    }, 620);

    const completeTimer = onComplete
      ? window.setTimeout(() => {
          onComplete();
        }, 1680)
      : undefined;

    return () => {
      window.clearTimeout(revealTimer);
      if (completeTimer !== undefined) window.clearTimeout(completeTimer);
    };
  }, [onComplete, prefersReducedMotion, instantLockup]);

  return (
    <motion.main
      initial={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.24, ease: [0.22, 1, 0.36, 1] } }}
      className="fixed inset-0 z-50 w-full min-h-[100dvh] bg-[#FBF9F5] dark:bg-[#111513] flex flex-col items-center justify-center px-6 py-10 overflow-hidden select-none"
      aria-label="Opening ApexStudy AI"
    >
      {/* Matching subtle ambient mesh glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(520px_circle_at_22%_18%,rgba(214,140,59,0.12),transparent_68%),radial-gradient(540px_circle_at_82%_78%,rgba(14,107,82,0.10),transparent_68%)] dark:bg-[radial-gradient(520px_circle_at_22%_18%,rgba(255,183,120,0.08),transparent_68%),radial-gradient(540px_circle_at_82%_78%,rgba(158,209,189,0.09),transparent_68%)]"
      />

      <div className="relative z-10 flex flex-col items-center gap-5">
        <div className="flex items-center justify-center">
          {/* Staged Animated Trademark Emblem */}
          <motion.div
            layout={!prefersReducedMotion && !instantLockup}
            transition={{ type: 'spring', stiffness: 260, damping: 24 }}
            className="shrink-0"
          >
            <svg
              viewBox="0 0 64 64"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
              className="w-14 h-14 sm:w-16 sm:h-16 md:w-20 md:h-20"
            >
              {/* Peak A structure */}
              <motion.path
                d="M32 9L38.4 20.8L41.6 16.2L55 52H44.6L32 29.2L19.4 52H9L22.4 18.6L25.6 22.8L32 9ZM32 18.5L25.2 31.2L22.8 27.6L15.4 46.8H19.8L32 24.4L44.2 46.8H48.6L40.8 26.2L38.2 30.2L32 18.5Z"
                fillRule="evenodd"
                className="fill-[#003629] dark:fill-[#9ED1BD]"
                initial={prefersReducedMotion || instantLockup ? false : { opacity: 0, scale: 0.72, y: 8 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                transition={{ duration: 0.42, ease: [0.16, 1, 0.3, 1] }}
                style={{ transformOrigin: '32px 32px' }}
              />

              {/* Warm amber diamond core */}
              <motion.path
                d="M32 37.5L37.5 45L32 52.5L26.5 45L32 37.5Z"
                className="fill-[#C87D32] dark:fill-[#E59B4C]"
                initial={prefersReducedMotion || instantLockup ? false : { opacity: 0, scale: 0.35 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ delay: 0.24, duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
                style={{ transformOrigin: '32px 45px' }}
              />

              {/* 4-point amber AI crest star */}
              <motion.path
                d="M44.5 9.5L45.8 13.2L49.5 14.5L45.8 15.8L44.5 19.5L43.2 15.8L39.5 14.5L43.2 13.2L44.5 9.5Z"
                className="fill-[#C87D32] dark:fill-[#E59B4C]"
                initial={prefersReducedMotion || instantLockup ? false : { opacity: 0, scale: 0.2, rotate: -45 }}
                animate={
                  prefersReducedMotion
                    ? { opacity: 1, scale: 1, rotate: 0 }
                    : { opacity: [1, 0.72, 1], scale: [1, 0.9, 1], rotate: 0 }
                }
                transition={
                  instantLockup
                    ? { duration: 2.2, repeat: Infinity, ease: 'easeInOut' }
                    : { delay: 0.38, duration: 0.34, ease: [0.16, 1, 0.3, 1] }
                }
                style={{ transformOrigin: '44.5px 14.5px' }}
              />
            </svg>
          </motion.div>

          {/* Stage 2: Full "ApexStudy AI" Wordmark Reveal */}
          {stage === 'wordmark' && (
            <motion.div
              initial={prefersReducedMotion || instantLockup ? false : { opacity: 0, x: -12 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.42, ease: [0.16, 1, 0.3, 1] }}
              className="pl-3 md:pl-4 overflow-hidden"
            >
              <h1 className="font-display text-[28px] sm:text-[34px] md:text-[42px] leading-none tracking-tight text-[#0E1B16] dark:text-[#F4F2ED] whitespace-nowrap">
                <span className="font-bold">Apex</span>
                <span className="font-normal">Study</span>{' '}
                <span className="font-bold text-[#C87D32] dark:text-[#E59B4C]">AI</span>
              </h1>
            </motion.div>
          )}
        </div>

        {/* Quiet Editorial Tagline + Progress Indicator */}
        <motion.div
          initial={prefersReducedMotion || instantLockup ? false : { opacity: 0, y: 6 }}
          animate={{ opacity: stage === 'wordmark' ? 1 : 0, y: stage === 'wordmark' ? 0 : 6 }}
          transition={{ duration: 0.36, delay: instantLockup ? 0 : 0.12, ease: [0.16, 1, 0.3, 1] }}
          className="flex flex-col items-center gap-3 text-center"
        >
          <p className="font-body text-sm text-[#404945] dark:text-[#B4BDB8]">
            {statusText || 'Study smarter. Master every exam.'}
          </p>
          <div
            className="relative w-36 h-1 rounded-full bg-[#003629]/12 dark:bg-[#9ED1BD]/16 overflow-hidden"
            role="status"
            aria-label="Loading ApexStudy AI"
          >
            {instantLockup && !prefersReducedMotion ? (
              <motion.div
                initial={{ x: '-100%' }}
                animate={{ x: '220%' }}
                transition={{ duration: 1.35, repeat: Infinity, ease: 'easeInOut' }}
                className="w-1/2 h-full rounded-full bg-gradient-to-r from-[#003629] to-[#C87D32] dark:from-[#9ED1BD] dark:to-[#E59B4C]"
              />
            ) : (
              <motion.div
                initial={prefersReducedMotion ? { scaleX: 1 } : { scaleX: 0.15 }}
                animate={{ scaleX: 1 }}
                transition={{ duration: 1.0, ease: [0.16, 1, 0.3, 1] }}
                style={{ transformOrigin: 'left center' }}
                className="w-full h-full rounded-full bg-gradient-to-r from-[#003629] to-[#C87D32] dark:from-[#9ED1BD] dark:to-[#E59B4C]"
              />
            )}
          </div>
        </motion.div>
      </div>
    </motion.main>
  );
}
