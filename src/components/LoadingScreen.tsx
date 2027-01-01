import { motion, useReducedMotion } from 'motion/react';
import { ApexEmblem } from './ApexBrandLogo';

interface LoadingScreenProps {
  caption?: string;
}

/**
 * Seamless animated ApexStudy AI brand loader used during auth & account hydration.
 * Matches the instant HTML preloader identically using the pure black-and-white A emblem.
 */
export function LoadingScreen({ caption }: LoadingScreenProps = {}) {
  const prefersReducedMotion = useReducedMotion();

  return (
    <main
      className="min-h-[100dvh] w-full bg-white dark:bg-black flex flex-col items-center justify-center px-6 py-10 select-none overflow-hidden"
      aria-label="Loading ApexStudy AI"
    >
      <div className="flex flex-col items-center gap-5">
        <div className="flex items-center justify-center gap-3.5">
          <motion.div
            animate={prefersReducedMotion ? undefined : { scale: [1, 1.035, 1] }}
            transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
            className="shrink-0"
          >
            <ApexEmblem className="w-[52px] h-[52px] md:w-14 md:h-14" decorative />
          </motion.div>

          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, x: -8 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
          >
            <h1 className="font-display text-[28px] sm:text-[34px] md:text-[38px] leading-none tracking-[-0.025em] text-[#09090B] dark:text-white whitespace-nowrap">
              <span className="font-bold">Apex</span>
              <span className="font-medium">Study</span>{' '}
              <span className="font-medium text-zinc-500 dark:text-zinc-400">AI</span>
            </h1>
          </motion.div>
        </div>

        <div
          className="w-36 md:w-40 flex flex-col items-center gap-2.5"
          role="status"
          aria-label="Loading ApexStudy AI"
        >
          <div className="w-full h-1 bg-zinc-200 dark:bg-zinc-800 rounded-full overflow-hidden relative">
            <motion.div
              className="h-full w-1/2 rounded-full bg-[#09090B] dark:bg-white"
              initial={prefersReducedMotion ? { x: '50%' } : { x: '-100%' }}
              animate={prefersReducedMotion ? { x: '50%' } : { x: ['-100%', '220%'] }}
              transition={{ duration: 1.35, repeat: Infinity, ease: [0.4, 0, 0.2, 1] }}
            />
          </div>
          {caption && (
            <span className="font-body text-body-sm text-zinc-500 dark:text-zinc-400 text-center">
              {caption}
            </span>
          )}
        </div>
      </div>
    </main>
  );
}
