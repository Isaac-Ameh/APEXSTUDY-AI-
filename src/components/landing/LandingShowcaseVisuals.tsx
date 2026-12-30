import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AnimatePresence,
  motion,
  useInView,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
} from 'motion/react';

export const SCREENSHOT_HOME_DASHBOARD = '/assets/aistudio/landing_home_dashboard.png';
export const SCREENSHOT_CREATE_SPACE = '/assets/aistudio/image_e394d6e0.png';
export const SCREENSHOT_TIMED_EXAM = '/assets/aistudio/image_97459c23.png';
export const SCREENSHOT_TARGETED_REVISION = '/assets/aistudio/landing_targeted_revision.png';

// Lightweight inline SVG fractal noise for tactile matte paper / film grain
const GRAIN_DATA_URI = `url("data:image/svg+xml,%3Csvg viewBox='0 0 240 240' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.82' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E")`;

export function AtmosphericBackdrop() {
  const prefersReducedMotion = useReducedMotion();
  const { scrollYProgress } = useScroll();
  const meshShiftA = useTransform(scrollYProgress, [0, 1], ['0%', '12%']);
  const meshShiftB = useTransform(scrollYProgress, [0, 1], ['4%', '-10%']);

  const cursorX = useMotionValue(-600);
  const cursorY = useMotionValue(-600);
  const smoothX = useSpring(cursorX, { stiffness: 120, damping: 24, mass: 0.4 });
  const smoothY = useSpring(cursorY, { stiffness: 120, damping: 24, mass: 0.4 });

  useEffect(() => {
    if (prefersReducedMotion) return;
    if (typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches) {
      return;
    }
    const handleMove = (e: PointerEvent) => {
      cursorX.set(e.clientX);
      cursorY.set(e.clientY);
    };
    window.addEventListener('pointermove', handleMove, { passive: true });
    return () => window.removeEventListener('pointermove', handleMove);
  }, [cursorX, cursorY, prefersReducedMotion]);

  const lightCursorGlow = useMotionTemplate`radial-gradient(520px circle at ${smoothX}px ${smoothY}px, rgba(200, 125, 50, 0.055), rgba(0, 54, 41, 0.025) 45%, transparent 72%)`;

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-[1] overflow-hidden pointer-events-none select-none"
    >
      {/* Cloud 1: Sunlit Warm Amber-Gold Organic Mesh Field (Upper-Left) */}
      <motion.div
        style={prefersReducedMotion ? undefined : { y: meshShiftA }}
        className="absolute -top-[18%] -left-[12%] w-[62vw] h-[62vw] max-w-[820px] max-h-[820px]"
      >
        <motion.div
          animate={
            prefersReducedMotion
              ? undefined
              : {
                  x: ['0%', '6%', '-3%', '0%'],
                  y: ['0%', '5%', '-2%', '0%'],
                  scale: [1, 1.07, 0.96, 1],
                }
          }
          transition={{ duration: 26, repeat: Infinity, ease: 'easeInOut' }}
          className="w-full h-full rounded-full bg-[radial-gradient(circle_at_center,rgba(214,140,59,0.13)_0%,rgba(214,140,59,0.045)_42%,transparent_72%)] dark:bg-[radial-gradient(circle_at_center,rgba(255,183,120,0.09)_0%,rgba(255,183,120,0.03)_42%,transparent_72%)] blur-2xl"
        />
      </motion.div>

      {/* Cloud 2: Serene Forest-Sage Organic Mesh Field (Center-Right) */}
      <motion.div
        style={prefersReducedMotion ? undefined : { y: meshShiftB }}
        className="absolute top-[22%] -right-[14%] w-[64vw] h-[64vw] max-w-[860px] max-h-[860px]"
      >
        <motion.div
          animate={
            prefersReducedMotion
              ? undefined
              : {
                  x: ['0%', '-6%', '3%', '0%'],
                  y: ['0%', '-5%', '4%', '0%'],
                  scale: [1, 0.95, 1.08, 1],
                }
          }
          transition={{ duration: 30, repeat: Infinity, ease: 'easeInOut' }}
          className="w-full h-full rounded-full bg-[radial-gradient(circle_at_center,rgba(14,107,82,0.105)_0%,rgba(14,107,82,0.035)_44%,transparent_72%)] dark:bg-[radial-gradient(circle_at_center,rgba(158,209,189,0.09)_0%,rgba(158,209,189,0.03)_44%,transparent_72%)] blur-2xl"
        />
      </motion.div>

      {/* Cloud 3: Soft Lower Warmth & Sage Balance (Bottom-Left) */}
      <div className="absolute -bottom-[20%] left-[12%] w-[56vw] h-[56vw] max-w-[740px] max-h-[740px]">
        <motion.div
          animate={
            prefersReducedMotion
              ? undefined
              : {
                  x: ['0%', '5%', '-4%', '0%'],
                  y: ['0%', '-4%', '3%', '0%'],
                  scale: [1, 1.05, 0.97, 1],
                }
          }
          transition={{ duration: 24, repeat: Infinity, ease: 'easeInOut' }}
          className="w-full h-full rounded-full bg-[radial-gradient(circle_at_center,rgba(186,125,58,0.09)_0%,rgba(0,54,41,0.04)_48%,transparent_72%)] dark:bg-[radial-gradient(circle_at_center,rgba(255,183,120,0.065)_0%,rgba(158,209,189,0.04)_48%,transparent_72%)] blur-2xl"
        />
      </div>

      {/* Whisper-Soft Global Cursor Warmth on Fine Pointers */}
      {!prefersReducedMotion && (
        <motion.div
          style={{ backgroundImage: lightCursorGlow }}
          className="absolute inset-0 hidden md:block"
        />
      )}

      {/* Tactile Matte Paper Grain Overlay (Eliminates flat digital banding) */}
      <div
        style={{ backgroundImage: GRAIN_DATA_URI, backgroundSize: '180px 180px' }}
        className="absolute inset-0 opacity-[0.028] dark:opacity-[0.04] mix-blend-multiply dark:mix-blend-soft-light"
      />
    </div>
  );
}

export function InteractiveDarkAtmosphere() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const prefersReducedMotion = useReducedMotion();

  const mouseX = useMotionValue(-999);
  const mouseY = useMotionValue(-999);
  const smoothX = useSpring(mouseX, { stiffness: 170, damping: 26, mass: 0.35 });
  const smoothY = useSpring(mouseY, { stiffness: 170, damping: 26, mass: 0.35 });

  useEffect(() => {
    if (prefersReducedMotion) return;
    if (typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches) {
      return;
    }
    const handleMove = (e: PointerEvent) => {
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (
        e.clientX >= rect.left - 120 &&
        e.clientX <= rect.right + 120 &&
        e.clientY >= rect.top - 120 &&
        e.clientY <= rect.bottom + 120
      ) {
        mouseX.set(e.clientX - rect.left);
        mouseY.set(e.clientY - rect.top);
      }
    };
    window.addEventListener('pointermove', handleMove, { passive: true });
    return () => window.removeEventListener('pointermove', handleMove);
  }, [mouseX, mouseY, prefersReducedMotion]);

  const spotlightBg = useMotionTemplate`radial-gradient(500px circle at ${smoothX}px ${smoothY}px, rgba(158, 209, 189, 0.14), rgba(255, 183, 120, 0.06) 42%, transparent 72%)`;
  const spotlightDotMask = useMotionTemplate`radial-gradient(340px circle at ${smoothX}px ${smoothY}px, rgba(0, 0, 0, 0.95) 0%, rgba(0, 0, 0, 0.35) 55%, transparent 100%)`;

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className="absolute inset-0 z-0 overflow-hidden pointer-events-none select-none"
    >
      {/* Slow-Morphing Dark Emerald & Warm Amber Organic Mesh */}
      <motion.div
        animate={
          prefersReducedMotion
            ? undefined
            : {
                x: ['0%', '5%', '-3%', '0%'],
                y: ['0%', '4%', '-3%', '0%'],
                scale: [1, 1.06, 0.97, 1],
              }
        }
        transition={{ duration: 24, repeat: Infinity, ease: 'easeInOut' }}
        className="absolute -top-[22%] left-[8%] w-[640px] h-[640px] rounded-full bg-[radial-gradient(circle_at_center,rgba(26,115,88,0.28)_0%,rgba(26,115,88,0.08)_46%,transparent_72%)] blur-2xl"
      />

      <motion.div
        animate={
          prefersReducedMotion
            ? undefined
            : {
                x: ['0%', '-5%', '4%', '0%'],
                y: ['0%', '-4%', '3%', '0%'],
                scale: [1, 0.96, 1.07, 1],
              }
        }
        transition={{ duration: 28, repeat: Infinity, ease: 'easeInOut' }}
        className="absolute -bottom-[24%] right-[4%] w-[600px] h-[600px] rounded-full bg-[radial-gradient(circle_at_center,rgba(204,130,54,0.17)_0%,rgba(204,130,54,0.04)_48%,transparent_72%)] blur-2xl"
      />

      {/* Base Whisper-Subtle Architectural Dot Grid (Vignetted smoothly toward edges) */}
      <div
        style={{
          backgroundImage: 'radial-gradient(circle, rgba(158, 209, 189, 0.16) 1px, transparent 1px)',
          backgroundSize: '24px 24px',
          maskImage: 'radial-gradient(ellipse 75% 75% at 50% 50%, black 25%, transparent 100%)',
          WebkitMaskImage: 'radial-gradient(ellipse 75% 75% at 50% 50%, black 25%, transparent 100%)',
        }}
        className="absolute inset-0 opacity-65"
      />

      {/* Cursor-Reactive Illuminated Dot Grid & Soft Radial Spotlight (Desktop Fine Pointers) */}
      {!prefersReducedMotion && (
        <>
          <motion.div
            style={{
              backgroundImage: 'radial-gradient(circle, rgba(226, 252, 241, 0.55) 1.15px, transparent 1.15px)',
              backgroundSize: '24px 24px',
              maskImage: spotlightDotMask,
              WebkitMaskImage: spotlightDotMask,
            }}
            className="absolute inset-0 hidden md:block"
          />
          <motion.div
            style={{ backgroundImage: spotlightBg }}
            className="absolute inset-0 hidden md:block"
          />
        </>
      )}

      {/* Subtle Dark Matte Film Grain */}
      <div
        style={{ backgroundImage: GRAIN_DATA_URI, backgroundSize: '180px 180px' }}
        className="absolute inset-0 opacity-[0.04] mix-blend-soft-light"
      />
    </div>
  );
}

interface RealScreenshotStageProps {
  src: string;
  alt: string;
  caption: string;
  windowLabel: string;
  darkFrame?: boolean;
  priority?: boolean;
}

export function RealScreenshotStage({
  src,
  alt,
  caption,
  windowLabel,
  darkFrame = false,
  priority = false,
}: RealScreenshotStageProps) {
  const [failed, setFailed] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const prefersReducedMotion = useReducedMotion();

  useEffect(() => {
    if (!lightboxOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [lightboxOpen]);

  return (
    <>
      <div
        className={
          darkFrame
            ? 'group w-full overflow-hidden rounded-[18px] sm:rounded-[20px] border border-[#9ED1BD]/20 bg-[#12201B] shadow-[0_30px_80px_-24px_rgba(0,0,0,0.72)]'
            : 'group w-full overflow-hidden rounded-[18px] sm:rounded-[20px] border border-light-outline-variant/80 dark:border-[#9ED1BD]/18 bg-light-surface-container-lowest dark:bg-[#171E1B] shadow-[0_28px_70px_-28px_rgba(0,54,41,0.22)] dark:shadow-[0_30px_80px_-28px_rgba(0,0,0,0.68)]'
        }
      >
        {/* Minimal Responsive Window Bar */}
        <div
          className={
            darkFrame
              ? 'flex items-center justify-between gap-3 px-3.5 sm:px-4 py-2 border-b border-[#9ED1BD]/12 bg-[#0E1A16]'
              : 'flex items-center justify-between gap-3 px-3.5 sm:px-4 py-2 border-b border-light-outline-variant/45 dark:border-[#9ED1BD]/12 bg-light-surface-container-low/90 dark:bg-[#131A17]'
          }
        >
          <div className="flex items-center gap-1.5 shrink-0" aria-hidden="true">
            <span className={darkFrame ? 'w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full bg-[#9ED1BD]/35' : 'w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full bg-light-outline-variant/75 dark:bg-[#9ED1BD]/30'} />
            <span className={darkFrame ? 'w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full bg-[#9ED1BD]/22' : 'w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full bg-light-outline-variant/50 dark:bg-[#9ED1BD]/20'} />
            <span className={darkFrame ? 'w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full bg-[#9ED1BD]/14' : 'w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full bg-light-outline-variant/35 dark:bg-[#9ED1BD]/12'} />
          </div>

          <span
            className={
              darkFrame
                ? 'font-mono text-[10.5px] sm:text-[11px] text-[#9ED1BD]/80 truncate'
                : 'font-mono text-[10.5px] sm:text-[11px] text-light-on-surface-variant dark:text-[#9ED1BD]/80 truncate'
            }
          >
            {windowLabel}
          </span>

          <div className="flex items-center gap-2.5 shrink-0">
            <span
              className={
                darkFrame
                  ? 'hidden sm:inline font-label text-[11px] text-[#E4E2DE]/60 whitespace-nowrap'
                  : 'hidden sm:inline font-label text-[11px] text-light-on-surface-variant/80 dark:text-[#B4BDB8]/75 whitespace-nowrap'
              }
            >
              {caption}
            </span>
            {!failed && (
              <button
                type="button"
                onClick={() => setLightboxOpen(true)}
                aria-label={`Expand ${caption} screenshot`}
                className={
                  darkFrame
                    ? 'inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-label font-medium text-[#9ED1BD] hover:bg-[#192D26] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#9ED1BD]'
                    : 'inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-label font-medium text-light-primary dark:text-[#9ED1BD] hover:bg-light-surface-container dark:hover:bg-[#1F2B26] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary dark:focus-visible:outline-[#9ED1BD]'
                }
              >
                <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                  open_in_full
                </span>
                <span className="hidden xs:inline sm:hidden">Zoom</span>
              </button>
            )}
          </div>
        </div>

        {/* Zero-Crop Natural Aspect Screenshot Viewport (Tap anywhere to expand) */}
        <div className="relative w-full bg-[#FBF9F5] dark:bg-[#141A17] overflow-hidden">
          {!failed ? (
            <button
              type="button"
              onClick={() => setLightboxOpen(true)}
              aria-label={`Inspect full-screen view: ${alt}`}
              className="relative block w-full text-left cursor-zoom-in focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-light-primary dark:focus-visible:outline-[#9ED1BD]"
            >
              <img
                src={src}
                alt={alt}
                loading={priority ? 'eager' : 'lazy'}
                referrerPolicy="no-referrer"
                onError={() => setFailed(true)}
                className="w-full h-auto block select-none dark:brightness-[0.95] dark:contrast-[1.03] transition-transform duration-300 group-hover:scale-[1.006]"
              />
              {/* Subtle mobile/hover expand cue */}
              <span
                aria-hidden="true"
                className="pointer-events-none absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 rounded-full bg-[#0B1411]/78 text-[#F4F2ED] backdrop-blur-md px-2.5 py-1 text-[11px] font-label font-medium border border-[#9ED1BD]/25 opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity duration-200"
              >
                <span className="material-symbols-outlined text-[13px] text-[#9ED1BD]">
                  zoom_in
                </span>
                <span>Tap to expand</span>
              </span>
            </button>
          ) : (
            <div className="w-full py-16 flex flex-col items-center justify-center gap-2 p-6 bg-gradient-to-br from-[#FBF9F5] to-[#EAE8E4] dark:from-[#161E1B] dark:to-[#111513] text-[#1B1C1A] dark:text-[#ECEAE4] text-center">
              <span className="material-symbols-outlined text-[28px] text-[#003629] dark:text-[#9ED1BD]" aria-hidden="true">
                school
              </span>
              <p className="font-headline text-sm font-semibold">{windowLabel}</p>
              <p className="font-body text-xs text-[#404945] dark:text-[#B4BDB8] max-w-xs">{alt}</p>
            </div>
          )}
        </div>
      </div>

      {/* Accessible Full-Screen Tap-to-Expand Screenshot Lightbox */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {lightboxOpen && (
              <motion.div
                role="dialog"
                aria-modal="true"
                aria-label={`${caption} screenshot preview`}
                initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0 }}
                transition={{ duration: 0.18 }}
                onClick={() => setLightboxOpen(false)}
                className="fixed inset-0 z-[100] bg-[#060C0A]/92 backdrop-blur-md flex flex-col p-3 sm:p-6 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))]"
              >
                {/* Lightbox Top Bar */}
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="mx-auto w-full max-w-6xl flex items-center justify-between gap-3 pb-3 text-[#F4F2ED]"
                >
                  <div className="min-w-0 flex flex-col">
                    <span className="font-label text-xs sm:text-sm font-semibold text-[#F4F2ED] truncate">
                      {caption}
                    </span>
                    <span className="font-mono text-[11px] text-[#9ED1BD]/80 truncate">
                      {windowLabel}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setLightboxOpen(false)}
                    aria-label="Close expanded screenshot"
                    className="min-h-[44px] min-w-[44px] px-3.5 rounded-full border border-[#9ED1BD]/28 bg-[#12201B]/90 text-[#F4F2ED] hover:bg-[#1B2F28] inline-flex items-center justify-center gap-1.5 font-label text-xs font-semibold transition-colors shrink-0"
                  >
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                      close
                    </span>
                    <span className="hidden sm:inline">Close</span>
                  </button>
                </div>

                {/* Zoomable Full-Screen Image Frame */}
                <motion.div
                  initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={prefersReducedMotion ? undefined : { opacity: 0, scale: 0.97 }}
                  transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                  onClick={(e) => e.stopPropagation()}
                  className="flex-1 min-h-0 w-full max-w-6xl mx-auto flex items-center justify-center overflow-auto"
                >
                  <img
                    src={src}
                    alt={alt}
                    referrerPolicy="no-referrer"
                    className="max-h-[82dvh] w-auto max-w-full rounded-xl border border-[#9ED1BD]/22 shadow-[0_32px_90px_-20px_rgba(0,0,0,0.85)] object-contain"
                  />
                </motion.div>

                <p className="mx-auto pt-2.5 text-center font-body text-xs text-[#B4BDB8] max-w-2xl">
                  {alt}
                </p>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  );
}

const LIVE_TUTOR_SLIDES = [
  {
    step: 'Slide 1 of 3',
    kicker: 'The Big Idea · Database Systems (DTS 304)',
    heading: 'Entity vs. Referential Integrity',
    body: 'Think of a university student-ID system. Every student must carry a unique, never-missing ID card (entity integrity). Whenever a course registration lists a student ID, that ID must belong to an actual enrolled student (referential integrity).',
    keyTakeaway: 'Primary keys can never be NULL or duplicated · Foreign keys must match a real primary key or be NULL.',
  },
  {
    step: 'Slide 2 of 3',
    kicker: 'Worked SQL Trace · Integrity Constraint',
    heading: 'Spotting a Constraint Violation',
    body: 'If you run INSERT INTO Registration (reg_id, student_id) VALUES (401, 9999) when student 9999 does not exist in Students, the DBMS immediately rejects the row to prevent an orphan record.',
    keyTakeaway: 'Use ON DELETE RESTRICT to block accidental deletion of referenced parent rows.',
  },
  {
    step: 'Slide 3 of 3',
    kicker: 'Quick Understanding Check · 2 Marks',
    heading: 'Which constraint blocks a NULL primary key?',
    body: 'Before moving to Normalization, explain in one sentence why allowing NULL in a primary key breaks row lookup across tables.',
    keyTakeaway: 'Instant AI feedback grades your explanation and unlocks the next topic part.',
  },
];

export function VisualSlidesLivePreview({ darkFrame = false }: { darkFrame?: boolean }) {
  const [slideIdx, setSlideIdx] = useState(0);
  const prefersReducedMotion = useReducedMotion();
  const current = LIVE_TUTOR_SLIDES[slideIdx];

  return (
    <div
      className={
        darkFrame
          ? 'w-full overflow-hidden rounded-[18px] sm:rounded-[20px] border border-[#9ED1BD]/20 bg-[#12201B] shadow-[0_30px_80px_-24px_rgba(0,0,0,0.72)]'
          : 'w-full overflow-hidden rounded-[18px] sm:rounded-[20px] border border-light-outline-variant/80 dark:border-[#9ED1BD]/18 bg-light-surface-container-lowest dark:bg-[#171E1B] shadow-[0_28px_70px_-28px_rgba(0,54,41,0.22)] dark:shadow-[0_30px_80px_-28px_rgba(0,0,0,0.68)]'
      }
    >
      {/* Window Header */}
      <div
        className={
          darkFrame
            ? 'flex items-center justify-between gap-3 px-3.5 sm:px-4 py-2.5 border-b border-[#9ED1BD]/12 bg-[#0E1A16]'
            : 'flex items-center justify-between gap-3 px-3.5 sm:px-4 py-2.5 border-b border-light-outline-variant/45 dark:border-[#9ED1BD]/12 bg-light-surface-container-low/90 dark:bg-[#131A17]'
        }
      >
        <div className="flex items-center gap-1.5 shrink-0" aria-hidden="true">
          <span className={darkFrame ? 'w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full bg-[#9ED1BD]/35' : 'w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full bg-light-outline-variant/75 dark:bg-[#9ED1BD]/30'} />
          <span className={darkFrame ? 'w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full bg-[#9ED1BD]/22' : 'w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full bg-light-outline-variant/50 dark:bg-[#9ED1BD]/20'} />
          <span className={darkFrame ? 'w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full bg-[#9ED1BD]/14' : 'w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full bg-light-outline-variant/35 dark:bg-[#9ED1BD]/12'} />
        </div>
        <span
          className={
            darkFrame
              ? 'font-mono text-[10.5px] sm:text-[11px] text-[#9ED1BD]/80 truncate'
              : 'font-mono text-[10.5px] sm:text-[11px] text-light-on-surface-variant dark:text-[#9ED1BD]/80 truncate'
          }
        >
          apexstudy.app / learning-space / visual-slides
        </span>
        <span
          className={
            darkFrame
              ? 'font-mono text-[11px] tabular-nums text-[#FFB778] whitespace-nowrap shrink-0'
              : 'font-mono text-[11px] tabular-nums text-[#8E4E00] dark:text-[#FFB778] whitespace-nowrap shrink-0'
          }
        >
          {current.step}
        </span>
      </div>

      {/* Interactive Slide Stage */}
      <div
        className={
          darkFrame
            ? 'p-5 sm:p-8 md:p-9 min-h-[290px] sm:min-h-[340px] flex flex-col justify-between bg-gradient-to-br from-[#12201B] via-[#0F1B17] to-[#0B1411] text-[#E8ECE9]'
            : 'p-5 sm:p-8 md:p-9 min-h-[290px] sm:min-h-[340px] flex flex-col justify-between bg-light-surface-container-lowest dark:bg-[#171E1B] text-light-on-surface dark:text-[#ECEAE4]'
        }
      >
        <AnimatePresence mode="wait">
          <motion.div
            key={slideIdx}
            initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReducedMotion ? undefined : { opacity: 0, y: -8 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="flex flex-col gap-3.5"
          >
            <p
              className={
                darkFrame
                  ? 'font-label text-xs font-medium text-[#FFB778]'
                  : 'font-label text-xs font-medium text-[#8E4E00] dark:text-[#FFB778]'
              }
            >
              {current.kicker}
            </p>
            <h3 className="font-landing-display text-lg sm:text-2xl font-bold tracking-tight text-balance">
              {current.heading}
            </h3>
            <p
              className={
                darkFrame
                  ? 'font-body text-sm sm:text-[15px] leading-relaxed text-[#C9D3CE] max-w-2xl'
                  : 'font-body text-sm sm:text-[15px] leading-relaxed text-light-on-surface-variant dark:text-[#B4BDB8] max-w-2xl'
              }
            >
              {current.body}
            </p>
            <div
              className={
                darkFrame
                  ? 'mt-1 pt-3 border-t border-[#9ED1BD]/15 font-body text-xs sm:text-[13px] text-[#9ED1BD]'
                  : 'mt-1 pt-3 border-t border-light-outline-variant/50 dark:border-[#9ED1BD]/14 font-body text-xs sm:text-[13px] text-light-primary dark:text-[#9ED1BD] font-medium'
              }
            >
              {current.keyTakeaway}
            </div>
          </motion.div>
        </AnimatePresence>

        {/* Interactive Slide Controls (44px+ touch ergonomics on mobile) */}
        <div className="pt-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-0.5" role="tablist" aria-label="Preview slides">
            {LIVE_TUTOR_SLIDES.map((s, idx) => (
              <button
                key={s.step}
                type="button"
                role="tab"
                aria-selected={slideIdx === idx}
                aria-label={`View ${s.step}`}
                onClick={() => setSlideIdx(idx)}
                className="min-h-[44px] px-1.5 flex items-center justify-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary dark:focus-visible:outline-[#9ED1BD] rounded-full"
              >
                <span
                  className={
                    slideIdx === idx
                      ? darkFrame
                        ? 'block h-2 w-7 rounded-full bg-[#9ED1BD] transition-all'
                        : 'block h-2 w-7 rounded-full bg-light-primary dark:bg-[#9ED1BD] transition-all'
                      : darkFrame
                        ? 'block h-2 w-2 rounded-full bg-[#9ED1BD]/30 hover:bg-[#9ED1BD]/55 transition-all'
                        : 'block h-2 w-2 rounded-full bg-light-outline-variant dark:bg-[#9ED1BD]/30 hover:bg-light-outline transition-all'
                  }
                />
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSlideIdx((prev) => (prev - 1 + LIVE_TUTOR_SLIDES.length) % LIVE_TUTOR_SLIDES.length)}
              className={
                darkFrame
                  ? 'min-h-[44px] sm:min-h-[40px] px-3.5 rounded-lg border border-[#9ED1BD]/22 text-xs font-medium text-[#E8ECE9] hover:bg-[#192D26] transition-colors whitespace-nowrap shrink-0'
                  : 'min-h-[44px] sm:min-h-[40px] px-3.5 rounded-lg border border-light-outline-variant dark:border-[#9ED1BD]/22 text-xs font-medium text-light-on-surface dark:text-[#ECEAE4] hover:bg-light-surface-container-low dark:hover:bg-[#1F2A25] transition-colors whitespace-nowrap shrink-0'
              }
            >
              Previous
            </button>
            <button
              type="button"
              onClick={() => setSlideIdx((prev) => (prev + 1) % LIVE_TUTOR_SLIDES.length)}
              className={
                darkFrame
                  ? 'min-h-[44px] sm:min-h-[40px] px-3.5 rounded-lg bg-[#9ED1BD] text-[#003629] text-xs font-semibold hover:bg-[#B4DFCF] transition-colors whitespace-nowrap shrink-0'
                  : 'min-h-[44px] sm:min-h-[40px] px-3.5 rounded-lg bg-light-primary dark:bg-[#9ED1BD] text-light-on-primary dark:text-[#003629] text-xs font-semibold hover:bg-light-primary-container dark:hover:bg-[#B4DFCF] transition-colors whitespace-nowrap shrink-0'
              }
            >
              Next slide
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

const FACULTY_EXAMPLES = [
  {
    id: 'STEM',
    course: 'MTH 101 · Calculus & Sets',
    format: 'Step-by-step derivations & clean KaTeX',
    sample:
      'Differentiate f(x) = (3x² + 2)⁴ via the chain rule: let u = 3x² + 2, then du/dx = 6x and dy/dx = 4u³ · 6x = 24x(3x² + 2)³.',
    outcome: 'Drills formula traps and awards partial marks on multi-step solutions.',
  },
  {
    id: 'Computer Science',
    course: 'CSC 301 / DTS 304 · SQL & Systems',
    format: 'Formatted queries & execution traces',
    sample:
      'SELECT s.name, COUNT(r.course_id) FROM Students s LEFT JOIN Registration r ON s.id = r.student_id GROUP BY s.name;',
    outcome: 'Checks exact join semantics, normalization rules, and single-answer code traces.',
  },
  {
    id: 'Law',
    course: 'LAW 202 · Law of Contract',
    format: 'IRAC case briefs & rule exceptions',
    sample:
      'Carlill v Carbolic Smoke Ball Co (1893): A unilateral offer may be made to the whole world; performing the stated condition amounts to acceptance.',
    outcome: 'Tests ratio decidendi, statutory exceptions, and hypothetical fact patterns.',
  },
  {
    id: 'Medicine',
    course: 'ANA 201 / PHM 302 · Clinical Sciences',
    format: 'Mechanism pathways & clinical vignettes',
    sample:
      'Cardioselective Beta-1 blockers lower heart rate and contractility while sparing bronchial Beta-2 receptors, reducing bronchospasm risk in asthma.',
    outcome: 'Builds structured mechanism comparisons and patient-scenario MCQs.',
  },
  {
    id: 'Accounting',
    course: 'ACC 101 · Financial Accounting',
    format: 'Balanced double-entry & trial balances',
    sample:
      'Cash purchase of equipment (₦450,000): Debit Equipment Account ₦450,000 · Credit Cash/Bank Account ₦450,000 — Total assets remain unchanged.',
    outcome: 'Verifies journal postings, end-of-period adjustments, and ratio interpretations.',
  },
];

export function EditorialFacultyPreview() {
  const [activeIdx, setActiveIdx] = useState(0);
  const [isHovered, setIsHovered] = useState(false);
  const [userLocked, setUserLocked] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inView = useInView(containerRef, { amount: 0.45 });
  const prefersReducedMotion = useReducedMotion();

  const shouldCycle = inView && !isHovered && !userLocked && !prefersReducedMotion;

  useEffect(() => {
    if (!shouldCycle) return;
    const timer = window.setInterval(() => {
      setActiveIdx((prev) => (prev + 1) % FACULTY_EXAMPLES.length);
    }, 4200);
    return () => window.clearInterval(timer);
  }, [shouldCycle]);

  const active = FACULTY_EXAMPLES[activeIdx] || FACULTY_EXAMPLES[0];

  return (
    <div
      ref={containerRef}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      className="flex flex-col gap-4"
    >
      {/* Unboxed subtle underline faculty tabs — horizontally scrollable on narrow phones with 44px touch targets */}
      <div className="flex items-center gap-x-5 overflow-x-auto no-scrollbar sm:flex-wrap border-b border-light-outline-variant/55 dark:border-[#9ED1BD]/16">
        {FACULTY_EXAMPLES.map((item, idx) => {
          const isSelected = idx === activeIdx;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveIdx(idx);
                setUserLocked(true);
              }}
              className={`relative min-h-[44px] sm:min-h-[38px] flex items-center font-label text-xs sm:text-[13px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                isSelected
                  ? 'text-light-primary dark:text-[#9ED1BD]'
                  : 'text-light-on-surface-variant/75 dark:text-[#B4BDB8]/75 hover:text-light-on-surface dark:hover:text-[#ECEAE4]'
              }`}
            >
              <span>{item.id}</span>
              {isSelected && (
                <motion.span
                  layoutId="editorial-faculty-underline"
                  transition={{ type: 'spring', stiffness: 440, damping: 34 }}
                  className="absolute left-0 right-0 bottom-0 h-[2px] bg-light-primary/25 dark:bg-[#9ED1BD]/25 overflow-hidden"
                >
                  <motion.span
                    key={`faculty-progress-${activeIdx}-${shouldCycle ? 'auto' : 'static'}`}
                    initial={{ scaleX: shouldCycle ? 0 : 1 }}
                    animate={{ scaleX: 1 }}
                    transition={
                      shouldCycle
                        ? { duration: 4.2, ease: 'linear' }
                        : { duration: 0.25, ease: [0.16, 1, 0.3, 1] }
                    }
                    style={{ transformOrigin: 'left' }}
                    className="block w-full h-full bg-light-primary dark:bg-[#9ED1BD]"
                  />
                </motion.span>
              )}
            </button>
          );
        })}
      </div>

      <AnimatePresence mode="wait">
        <motion.div
          key={active.id}
          initial={prefersReducedMotion ? false : { opacity: 0, x: 10 }}
          animate={{ opacity: 1, x: 0 }}
          exit={prefersReducedMotion ? undefined : { opacity: 0, x: -8 }}
          transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
          className="flex flex-col gap-2 pt-1 min-h-[108px]"
        >
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
            <span className="font-mono font-semibold text-light-primary dark:text-dark-primary">
              {active.course}
            </span>
            <span aria-hidden="true" className="opacity-40">·</span>
            <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {active.format}
            </span>
          </div>
          <p className="font-body text-sm sm:text-[15px] leading-relaxed text-light-on-surface dark:text-dark-on-surface">
            {active.sample}
          </p>
          <p className="font-body text-xs sm:text-[13px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {active.outcome}
          </p>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

const VOICE_BAR_HEIGHTS = [0.45, 0.95, 0.6, 1, 0.5];

export function EditorialMultimodalPreview() {
  const [mode, setMode] = useState<'photo' | 'voice'>('photo');
  const [isHovered, setIsHovered] = useState(false);
  const [userLocked, setUserLocked] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inView = useInView(containerRef, { amount: 0.45 });
  const prefersReducedMotion = useReducedMotion();

  const shouldCycle = inView && !isHovered && !userLocked && !prefersReducedMotion;

  useEffect(() => {
    if (!shouldCycle) return;
    const timer = window.setInterval(() => {
      setMode((prev) => (prev === 'photo' ? 'voice' : 'photo'));
    }, 4600);
    return () => window.clearInterval(timer);
  }, [shouldCycle]);

  return (
    <div
      ref={containerRef}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      className="flex flex-col gap-4"
    >
      <div className="flex items-center gap-5 overflow-x-auto no-scrollbar border-b border-light-outline-variant/55 dark:border-[#9ED1BD]/16">
        {(
          [
            { id: 'photo', label: 'Handwritten notebook photo' },
            { id: 'voice', label: 'Voice question' },
          ] as const
        ).map((tab) => {
          const isSelected = mode === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setMode(tab.id);
                setUserLocked(true);
              }}
              className={`relative min-h-[44px] sm:min-h-[38px] flex items-center font-label text-xs sm:text-[13px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                isSelected
                  ? 'text-light-primary dark:text-[#9ED1BD]'
                  : 'text-light-on-surface-variant/75 dark:text-[#B4BDB8]/75 hover:text-light-on-surface dark:hover:text-[#ECEAE4]'
              }`}
            >
              <span>{tab.label}</span>
              {isSelected && (
                <motion.span
                  layoutId="editorial-multimodal-underline"
                  transition={{ type: 'spring', stiffness: 440, damping: 34 }}
                  className="absolute left-0 right-0 bottom-0 h-[2px] bg-light-primary/25 dark:bg-[#9ED1BD]/25 overflow-hidden"
                >
                  <motion.span
                    key={`multimodal-progress-${mode}-${shouldCycle ? 'auto' : 'static'}`}
                    initial={{ scaleX: shouldCycle ? 0 : 1 }}
                    animate={{ scaleX: 1 }}
                    transition={
                      shouldCycle
                        ? { duration: 4.6, ease: 'linear' }
                        : { duration: 0.25, ease: [0.16, 1, 0.3, 1] }
                    }
                    style={{ transformOrigin: 'left' }}
                    className="block w-full h-full bg-light-primary dark:bg-[#9ED1BD]"
                  />
                </motion.span>
              )}
            </button>
          );
        })}
      </div>

      <AnimatePresence mode="wait">
        <motion.div
          key={mode}
          initial={prefersReducedMotion ? false : { opacity: 0, x: 10 }}
          animate={{ opacity: 1, x: 0 }}
          exit={prefersReducedMotion ? undefined : { opacity: 0, x: -8 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="flex flex-col gap-2.5 pt-1 min-h-[96px]"
        >
          {mode === 'photo' ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Q2(b) Theory Marking Scheme
                </span>
                <span className="font-semibold text-light-primary dark:text-dark-primary tabular-nums">
                  8 / 10 marks awarded
                </span>
              </div>
              <motion.div
                initial={prefersReducedMotion ? false : { scaleX: 0 }}
                animate={{ scaleX: 1 }}
                transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
                style={{ transformOrigin: 'left' }}
                className="h-[1.5px] w-full rounded-full bg-gradient-to-r from-[#003629]/55 via-[#C87D32]/55 to-transparent dark:from-[#9ED1BD]/55 dark:via-[#FFB778]/55"
              />
              <p className="font-body text-sm sm:text-[15px] leading-relaxed text-light-on-surface dark:text-dark-on-surface">
                Clean setup and substitution steps (+8 marks). State the boundary condition check at x = 0 to earn the remaining 2 marks.
              </p>
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                <span className="inline-flex items-center gap-2 text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {/* Minimalist 5-bar live voice waveform */}
                  <span className="inline-flex items-center gap-[2.5px] h-3.5" aria-hidden="true">
                    {VOICE_BAR_HEIGHTS.map((peak, barIdx) => (
                      <motion.span
                        key={barIdx}
                        animate={
                          prefersReducedMotion
                            ? undefined
                            : { scaleY: [0.35, peak, 0.35] }
                        }
                        transition={{
                          duration: 0.9 + barIdx * 0.14,
                          repeat: Infinity,
                          ease: 'easeInOut',
                          delay: barIdx * 0.08,
                        }}
                        style={{ transformOrigin: 'center' }}
                        className="w-[2px] h-full rounded-full bg-[#C87D32] dark:bg-[#FFB778]"
                      />
                    ))}
                  </span>
                  <span>Spoken question · Transcribed cleanly</span>
                </span>
                <span className="font-semibold text-[#8E4E00] dark:text-[#FFB778]">
                  Instant voice reply
                </span>
              </div>
              <p className="font-body text-sm sm:text-[15px] leading-relaxed text-light-on-surface dark:text-dark-on-surface">
                &ldquo;Walk me through the difference between 2NF and 3NF using a student course registration table.&rdquo;
              </p>
            </>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
