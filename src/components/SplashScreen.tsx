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
 * Clean monochrome Pure White / Pure Black Splash Screen:
 * Stage 1: Geometric Apex tile and precision peak settle in.
 * Stage 2: Full "ApexStudy AI" wordmark and tagline reveal cleanly.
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
    }, 560);

    const completeTimer = onComplete
      ? window.setTimeout(() => {
          onComplete();
        }, 1580)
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
      className="fixed inset-0 z-50 w-full min-h-[100dvh] bg-white dark:bg-black flex flex-col items-center justify-center px-6 py-10 overflow-hidden select-none"
      aria-label="Opening ApexStudy AI"
    >
      <div className="relative z-10 flex flex-col items-center gap-5">
        <div className="flex items-center justify-center">
          {/* Staged Monochrome Geometric Emblem */}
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
              className="w-12 h-12 sm:w-14 sm:h-14 md:w-16 md:h-16"
            >
              <motion.rect
                x="4"
                y="4"
                width="56"
                height="56"
                rx="14"
                className="fill-[#09090B] dark:fill-[#FFFFFF]"
                initial={prefersReducedMotion || instantLockup ? false : { opacity: 0, scale: 0.8 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.38, ease: [0.16, 1, 0.3, 1] }}
                style={{ transformOrigin: '32px 32px' }}
              />
              <motion.path
                d="M32 15L49 48H40.2L32 31.2L23.8 48H15L32 15Z"
                className="fill-[#FFFFFF] dark:fill-[#000000]"
                initial={prefersReducedMotion || instantLockup ? false : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.14, duration: 0.34, ease: [0.16, 1, 0.3, 1] }}
              />
              <motion.path
                d="M27.4 42.5H36.6L34.3 37.6H29.7L27.4 42.5Z"
                className="fill-[#FFFFFF] dark:fill-[#000000]"
                initial={prefersReducedMotion || instantLockup ? false : { opacity: 0, scaleX: 0.4 }}
                animate={{ opacity: 1, scaleX: 1 }}
                transition={{ delay: 0.24, duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
                style={{ transformOrigin: '32px 40px' }}
              />
            </svg>
          </motion.div>

          {/* Stage 2: Full "ApexStudy AI" Wordmark Reveal */}
          {stage === 'wordmark' && (
            <motion.div
              initial={prefersReducedMotion || instantLockup ? false : { opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
              className="pl-3 md:pl-4 overflow-hidden"
            >
              <h1 className="font-display text-[26px] sm:text-[32px] md:text-[40px] leading-none tracking-tight text-[#09090B] dark:text-[#FFFFFF] whitespace-nowrap">
                <span className="font-bold">Apex</span>
                <span className="font-medium">Study</span>{' '}
                <span className="font-medium text-zinc-500 dark:text-zinc-400">AI</span>
              </h1>
            </motion.div>
          )}
        </div>

        {/* Clean Tagline + Monochrome Progress Bar */}
        <motion.div
          initial={prefersReducedMotion || instantLockup ? false : { opacity: 0, y: 6 }}
          animate={{ opacity: stage === 'wordmark' ? 1 : 0, y: stage === 'wordmark' ? 0 : 6 }}
          transition={{ duration: 0.36, delay: instantLockup ? 0 : 0.12, ease: [0.16, 1, 0.3, 1] }}
          className="flex flex-col items-center gap-3 text-center"
        >
          <p className="font-body text-sm text-zinc-500 dark:text-zinc-400">
            {statusText || 'Study smarter. Master every exam.'}
          </p>
          <div
            className="relative w-36 h-1 rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden"
            role="status"
            aria-label="Loading ApexStudy AI"
          >
            {instantLockup && !prefersReducedMotion ? (
              <motion.div
                initial={{ x: '-100%' }}
                animate={{ x: '220%' }}
                transition={{ duration: 1.35, repeat: Infinity, ease: 'easeInOut' }}
                className="w-1/2 h-full rounded-full bg-[#09090B] dark:bg-[#FFFFFF]"
              />
            ) : (
              <motion.div
                initial={prefersReducedMotion ? { scaleX: 1 } : { scaleX: 0.15 }}
                animate={{ scaleX: 1 }}
                transition={{ duration: 1.0, ease: [0.16, 1, 0.3, 1] }}
                style={{ transformOrigin: 'left center' }}
                className="w-full h-full rounded-full bg-[#09090B] dark:bg-[#FFFFFF]"
              />
            )}
          </div>
        </motion.div>
      </div>
    </motion.main>
  );
}
