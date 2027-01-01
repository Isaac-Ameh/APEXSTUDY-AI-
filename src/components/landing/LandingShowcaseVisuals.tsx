import { type ReactNode, useEffect, useRef, useState } from 'react';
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

  const lightCursorGlow = useMotionTemplate`radial-gradient(520px circle at ${smoothX}px ${smoothY}px, rgba(245, 158, 11, 0.04), rgba(161, 161, 170, 0.03) 45%, transparent 72%)`;

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-[1] overflow-hidden pointer-events-none select-none"
    >
      {/* Cloud 1: Subtle Warm Gold Glow (Upper-Left) */}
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
          className="w-full h-full rounded-full bg-[radial-gradient(circle_at_center,rgba(245,158,11,0.06)_0%,rgba(245,158,11,0.02)_42%,transparent_72%)] dark:bg-[radial-gradient(circle_at_center,rgba(251,191,36,0.05)_0%,rgba(251,191,36,0.015)_42%,transparent_72%)] blur-2xl"
        />
      </motion.div>

      {/* Cloud 2: Subtle Silver Neutral Glow (Center-Right) */}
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
          className="w-full h-full rounded-full bg-[radial-gradient(circle_at_center,rgba(9,9,11,0.045)_0%,rgba(9,9,11,0.015)_44%,transparent_72%)] dark:bg-[radial-gradient(circle_at_center,rgba(255,255,255,0.045)_0%,rgba(255,255,255,0.015)_44%,transparent_72%)] blur-2xl"
        />
      </motion.div>

      {/* Cloud 3: Whisper Lower Balance (Bottom-Left) */}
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
          className="w-full h-full rounded-full bg-[radial-gradient(circle_at_center,rgba(245,158,11,0.05)_0%,rgba(9,9,11,0.015)_48%,transparent_72%)] dark:bg-[radial-gradient(circle_at_center,rgba(251,191,36,0.04)_0%,rgba(255,255,255,0.018)_48%,transparent_72%)] blur-2xl"
        />
      </div>

      {/* Whisper-Soft Global Cursor Warmth on Fine Pointers */}
      {!prefersReducedMotion && (
        <motion.div
          style={{ backgroundImage: lightCursorGlow }}
          className="absolute inset-0 hidden md:block"
        />
      )}

      {/* Tactile Matte Paper Grain Overlay */}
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

  const spotlightBg = useMotionTemplate`radial-gradient(500px circle at ${smoothX}px ${smoothY}px, rgba(255, 255, 255, 0.08), rgba(251, 191, 36, 0.04) 42%, transparent 72%)`;
  const spotlightDotMask = useMotionTemplate`radial-gradient(340px circle at ${smoothX}px ${smoothY}px, rgba(0, 0, 0, 0.95) 0%, rgba(0, 0, 0, 0.35) 55%, transparent 100%)`;

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className="absolute inset-0 z-0 overflow-hidden pointer-events-none select-none"
    >
      {/* Subtle Pure-OLED Ambient Accents */}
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
        className="absolute -top-[22%] left-[8%] w-[640px] h-[640px] rounded-full bg-[radial-gradient(circle_at_center,rgba(255,255,255,0.08)_0%,rgba(255,255,255,0.02)_46%,transparent_72%)] blur-2xl"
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
        className="absolute -bottom-[24%] right-[4%] w-[600px] h-[600px] rounded-full bg-[radial-gradient(circle_at_center,rgba(245,158,11,0.1)_0%,rgba(245,158,11,0.025)_48%,transparent_72%)] blur-2xl"
      />

      {/* Base Whisper-Subtle Architectural Dot Grid */}
      <div
        style={{
          backgroundImage: 'radial-gradient(circle, rgba(255, 255, 255, 0.14) 1px, transparent 1px)',
          backgroundSize: '24px 24px',
          maskImage: 'radial-gradient(ellipse 75% 75% at 50% 50%, black 25%, transparent 100%)',
          WebkitMaskImage: 'radial-gradient(ellipse 75% 75% at 50% 50%, black 25%, transparent 100%)',
        }}
        className="absolute inset-0 opacity-60"
      />

      {/* Cursor-Reactive Illuminated Dot Grid & Soft Radial Spotlight */}
      {!prefersReducedMotion && (
        <>
          <motion.div
            style={{
              backgroundImage: 'radial-gradient(circle, rgba(255, 255, 255, 0.52) 1.15px, transparent 1.15px)',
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

interface MonochromeWindowFrameProps {
  windowLabel: string;
  badgeText?: string;
  badgeTone?: 'neutral' | 'gold';
  darkFrame?: boolean;
  children: ReactNode;
}

function MonochromeWindowFrame({
  windowLabel,
  badgeText,
  badgeTone = 'neutral',
  darkFrame = false,
  children,
}: MonochromeWindowFrameProps) {
  return (
    <div
      className={
        darkFrame
          ? 'w-full overflow-hidden rounded-[18px] sm:rounded-[22px] border border-white/14 bg-[#0B0B0D] text-white shadow-[0_30px_80px_-24px_rgba(0,0,0,0.9)]'
          : 'w-full overflow-hidden rounded-[18px] sm:rounded-[22px] border border-[#E4E4E7] dark:border-[#242428] bg-white dark:bg-[#0B0B0D] text-[#09090B] dark:text-white shadow-[0_28px_70px_-28px_rgba(9,9,11,0.14)] dark:shadow-[0_30px_80px_-28px_rgba(0,0,0,0.85)]'
      }
    >
      {/* Window Title Bar */}
      <div
        className={
          darkFrame
            ? 'flex items-center justify-between gap-3 px-3.5 sm:px-4 py-2.5 border-b border-white/10 bg-[#050506]'
            : 'flex items-center justify-between gap-3 px-3.5 sm:px-4 py-2.5 border-b border-[#E4E4E7] dark:border-[#242428] bg-[#FAFAFA] dark:bg-[#050506]'
        }
      >
        <div className="flex items-center gap-1.5 shrink-0" aria-hidden="true">
          <span
            className={
              darkFrame
                ? 'w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full bg-white/30'
                : 'w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full bg-black/20 dark:bg-white/25'
            }
          />
          <span
            className={
              darkFrame
                ? 'w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full bg-white/20'
                : 'w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full bg-black/14 dark:bg-white/16'
            }
          />
          <span
            className={
              darkFrame
                ? 'w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full bg-white/12'
                : 'w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full bg-black/8 dark:bg-white/10'
            }
          />
        </div>

        <span
          className={
            darkFrame
              ? 'font-mono text-[10.5px] sm:text-[11px] text-[#A1A1AA] truncate'
              : 'font-mono text-[10.5px] sm:text-[11px] text-[#52525B] dark:text-[#A1A1AA] truncate'
          }
        >
          {windowLabel}
        </span>

        {badgeText ? (
          <span
            className={
              badgeTone === 'gold'
                ? darkFrame
                  ? 'font-mono text-[11px] tabular-nums text-[#FBBF24] whitespace-nowrap shrink-0'
                  : 'font-mono text-[11px] tabular-nums text-[#D97706] dark:text-[#FBBF24] whitespace-nowrap shrink-0'
                : darkFrame
                  ? 'hidden sm:inline font-label text-[11px] text-white/60 whitespace-nowrap shrink-0'
                  : 'hidden sm:inline font-label text-[11px] text-[#71717A] dark:text-[#A1A1AA] whitespace-nowrap shrink-0'
            }
          >
            {badgeText}
          </span>
        ) : (
          <span className="w-8 shrink-0" aria-hidden="true" />
        )}
      </div>

      {children}
    </div>
  );
}

/* ============================================================================
 * 1. HERO PREVIEW — Live Monochrome Home Dashboard (Pure Black & White + Gold)
 * ============================================================================ */

const PREVIEW_SPACES = [
  {
    code: 'DTS 304',
    title: 'Database Management Systems',
    format: 'Objective + Theory',
    topicsDone: 6,
    topicsTotal: 8,
    percent: 75,
    lastActive: 'Active today',
    nextTopic: 'Normalization (2NF → BCNF)',
  },
  {
    code: 'CSC 201',
    title: 'Data Structures & Algorithms',
    format: 'Objective + Theory',
    topicsDone: 5,
    topicsTotal: 9,
    percent: 56,
    lastActive: '2h ago',
    nextTopic: 'Binary Search Trees & Traversals',
  },
  {
    code: 'MTH 101',
    title: 'Elementary Mathematics I',
    format: 'CBT MCQ Drill',
    topicsDone: 9,
    topicsTotal: 10,
    percent: 90,
    lastActive: 'Yesterday',
    nextTopic: 'Binomial Expansion & Series',
  },
];

export function HomeDashboardLivePreview() {
  const [selectedCode, setSelectedCode] = useState(PREVIEW_SPACES[0].code);
  const selected = PREVIEW_SPACES.find((s) => s.code === selectedCode) || PREVIEW_SPACES[0];

  return (
    <MonochromeWindowFrame
      windowLabel="apexstudyai.com.ng / home"
      badgeText="Live Study Spaces"
    >
      <div className="p-4 sm:p-6 md:p-7 text-left bg-white dark:bg-[#09090B] flex flex-col gap-5">
        {/* Simulated App Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#E4E4E7] dark:border-[#242428]">
          <div className="flex items-center gap-2.5">
            <span className="w-7 h-7 rounded-lg bg-[#09090B] dark:bg-white text-white dark:text-[#09090B] font-headline font-extrabold text-sm inline-flex items-center justify-center">
              A
            </span>
            <div className="leading-tight">
              <p className="font-headline text-sm font-bold text-[#09090B] dark:text-white">
                Good evening, Chinedu
              </p>
              <p className="font-body text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                UNIBEN · 200L Computer Science
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 font-mono text-[11px] font-semibold text-amber-700 dark:text-amber-300 tabular-nums">
              <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                local_fire_department
              </span>
              12d streak
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 font-mono text-[11px] font-semibold text-amber-700 dark:text-amber-300 tabular-nums">
              #2 in UNIBEN
            </span>
          </div>
        </div>

        {/* Study Spaces Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {PREVIEW_SPACES.map((space) => {
            const active = space.code === selected.code;
            return (
              <button
                key={space.code}
                type="button"
                onClick={() => setSelectedCode(space.code)}
                className={`text-left rounded-2xl p-4 border transition-all flex flex-col justify-between gap-3 ${
                  active
                    ? 'border-[#09090B] dark:border-white bg-[#09090B] dark:bg-white text-white dark:text-[#09090B] shadow-md'
                    : 'border-[#E4E4E7] dark:border-[#242428] bg-[#FAFAFA] dark:bg-[#111114] text-[#09090B] dark:text-white hover:border-[#A1A1AA] dark:hover:border-[#3F3F46]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`font-mono text-[11px] font-bold px-2 py-0.5 rounded-md ${
                      active
                        ? 'bg-white/15 dark:bg-black/10 text-white dark:text-[#09090B]'
                        : 'bg-[#ECECEE] dark:bg-[#1C1C20] text-[#09090B] dark:text-white'
                    }`}
                  >
                    {space.code}
                  </span>
                  <span
                    className={`font-mono text-[10.5px] ${
                      active
                        ? 'text-white/70 dark:text-[#52525B]'
                        : 'text-[#71717A] dark:text-[#A1A1AA]'
                    }`}
                  >
                    {space.lastActive}
                  </span>
                </div>

                <div>
                  <p className="font-headline text-sm font-bold leading-snug line-clamp-1">
                    {space.title}
                  </p>
                  <p
                    className={`font-body text-[11.5px] mt-0.5 ${
                      active
                        ? 'text-white/75 dark:text-[#52525B]'
                        : 'text-[#71717A] dark:text-[#A1A1AA]'
                    }`}
                  >
                    {space.format}
                  </p>
                </div>

                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between font-mono text-[11px] tabular-nums">
                    <span className={active ? 'text-white/80 dark:text-[#52525B]' : 'text-[#71717A] dark:text-[#A1A1AA]'}>
                      {space.topicsDone}/{space.topicsTotal} topics
                    </span>
                    <span className="font-semibold">{space.percent}%</span>
                  </div>
                  <div
                    className={`h-1.5 w-full rounded-full overflow-hidden ${
                      active ? 'bg-white/20 dark:bg-black/15' : 'bg-[#E4E4E7] dark:bg-[#242428]'
                    }`}
                  >
                    <div
                      style={{ width: `${space.percent}%` }}
                      className={`h-full rounded-full ${
                        active ? 'bg-white dark:bg-[#09090B]' : 'bg-[#09090B] dark:bg-white'
                      }`}
                    />
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Selected Course Continue Bar */}
        <div className="rounded-xl border border-[#E4E4E7] dark:border-[#242428] bg-[#FAFAFA] dark:bg-[#111114] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <span className="font-mono text-[10.5px] uppercase tracking-wider text-[#71717A] dark:text-[#A1A1AA]">
              Up next in {selected.code}
            </span>
            <p className="font-headline text-sm font-bold text-[#09090B] dark:text-white truncate">
              {selected.nextTopic}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="px-3 py-1.5 rounded-full border border-[#E4E4E7] dark:border-[#27272A] font-label text-xs text-[#09090B] dark:text-white">
              Flashcards
            </span>
            <span className="px-3.5 py-1.5 rounded-full bg-[#09090B] dark:bg-white text-white dark:text-[#09090B] font-label text-xs font-semibold">
              Continue Learning →
            </span>
          </div>
        </div>
      </div>
    </MonochromeWindowFrame>
  );
}

/* ============================================================================
 * 2. CREATE STUDY SPACE PREVIEW — Monochrome Setup & Lecturer Focus
 * ============================================================================ */

const FORMAT_MODES = [
  { id: 'both', label: 'Objective + Theory', desc: 'CBT MCQs plus written exam grading' },
  { id: 'objective', label: 'CBT MCQs Only', desc: 'Fast 40–60 timed objective drills' },
  { id: 'theory', label: 'Theory / Essay', desc: 'Structured proofs & partial-mark rubrics' },
] as const;

export function CreateSpaceLivePreview({ darkFrame = false }: { darkFrame?: boolean }) {
  const [selectedMode, setSelectedMode] = useState<(typeof FORMAT_MODES)[number]['id']>('both');

  return (
    <MonochromeWindowFrame
      windowLabel="apexstudyai.com.ng / new-study-space"
      badgeText="Step 01 · Setup"
      darkFrame={darkFrame}
    >
      <div
        className={`p-5 sm:p-7 flex flex-col gap-5 text-left ${
          darkFrame
            ? 'bg-[#0B0B0D] text-white'
            : 'bg-white dark:bg-[#0B0B0D] text-[#09090B] dark:text-white'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-wider text-[#F59E0B] dark:text-[#FBBF24]">
              Create Study Space
            </p>
            <h4 className="font-headline text-base sm:text-lg font-bold mt-0.5">
              Turn handouts or a course title into a full syllabus
            </h4>
          </div>
          <span
            className={`hidden sm:inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-mono text-[11px] border ${
              darkFrame
                ? 'border-white/15 bg-white/5 text-white/80'
                : 'border-[#E4E4E7] dark:border-[#242428] bg-[#F4F4F5] dark:bg-[#161618] text-[#52525B] dark:text-[#A1A1AA]'
            }`}
          >
            2 PDFs attached
          </span>
        </div>

        {/* Course Title & Code Row */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div
            className={`sm:col-span-2 rounded-xl border px-3.5 py-2.5 ${
              darkFrame
                ? 'border-white/14 bg-[#121215]'
                : 'border-[#E4E4E7] dark:border-[#242428] bg-[#FAFAFA] dark:bg-[#121215]'
            }`}
          >
            <span className="block font-label text-[10.5px] text-[#71717A] dark:text-[#A1A1AA]">
              Course Title
            </span>
            <span className="font-body text-sm font-semibold">
              Database Management Systems
            </span>
          </div>
          <div
            className={`rounded-xl border px-3.5 py-2.5 ${
              darkFrame
                ? 'border-white/14 bg-[#121215]'
                : 'border-[#E4E4E7] dark:border-[#242428] bg-[#FAFAFA] dark:bg-[#121215]'
            }`}
          >
            <span className="block font-label text-[10.5px] text-[#71717A] dark:text-[#A1A1AA]">
              Course Code
            </span>
            <span className="font-mono text-sm font-bold">DTS 304</span>
          </div>
        </div>

        {/* Interactive Exam Mode Selector */}
        <div className="flex flex-col gap-2">
          <span className="font-label text-xs font-medium text-[#71717A] dark:text-[#A1A1AA]">
            How will you be tested?
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {FORMAT_MODES.map((m) => {
              const active = selectedMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSelectedMode(m.id)}
                  className={`p-3 rounded-xl border text-left transition-colors ${
                    active
                      ? darkFrame
                        ? 'border-white bg-white text-[#09090B]'
                        : 'border-[#09090B] dark:border-white bg-[#09090B] dark:bg-white text-white dark:text-[#09090B]'
                      : darkFrame
                        ? 'border-white/12 bg-[#121215] text-white/85 hover:border-white/30'
                        : 'border-[#E4E4E7] dark:border-[#242428] bg-[#FAFAFA] dark:bg-[#121215] text-[#09090B] dark:text-white'
                  }`}
                >
                  <p className="font-label text-xs font-bold">{m.label}</p>
                  <p
                    className={`font-body text-[11px] mt-0.5 leading-snug ${
                      active
                        ? darkFrame
                          ? 'text-[#52525B]'
                          : 'text-white/75 dark:text-[#52525B]'
                        : 'text-[#71717A] dark:text-[#A1A1AA]'
                    }`}
                  >
                    {m.desc}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Lecturer's Focus Box */}
        <div
          className={`rounded-xl border border-dashed px-3.5 py-2.5 flex items-start gap-2.5 ${
            darkFrame
              ? 'border-white/20 bg-white/[0.03]'
              : 'border-[#D4D4D8] dark:border-[#27272A] bg-[#FAFAFA] dark:bg-[#121215]'
          }`}
        >
          <span className="material-symbols-outlined text-[16px] mt-0.5 text-[#F59E0B] dark:text-[#FBBF24]">
            tune
          </span>
          <div className="min-w-0">
            <p className="font-label text-xs font-semibold">
              Lecturer&apos;s focus &amp; grading style (optional)
            </p>
            <p className="font-body text-[11.5px] text-[#71717A] dark:text-[#A1A1AA] mt-0.5">
              &ldquo;Prof. loves ER-diagram cardinalities, 3NF decomposition proofs, and strict SQL join syntax.&rdquo;
            </p>
          </div>
        </div>
      </div>
    </MonochromeWindowFrame>
  );
}

/* ============================================================================
 * 3. VISUAL SLIDES LIVE PREVIEW — Pure Black & White + Gold Kicker
 * ============================================================================ */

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
    <MonochromeWindowFrame
      windowLabel="apexstudyai.com.ng / learning-space / visual-slides"
      badgeText={current.step}
      badgeTone="gold"
      darkFrame={darkFrame}
    >
      <div
        className={
          darkFrame
            ? 'p-5 sm:p-8 md:p-9 min-h-[290px] sm:min-h-[340px] flex flex-col justify-between bg-gradient-to-br from-[#0E0E10] via-[#09090B] to-black text-white text-left'
            : 'p-5 sm:p-8 md:p-9 min-h-[290px] sm:min-h-[340px] flex flex-col justify-between bg-white dark:bg-[#0E0E10] text-light-on-surface dark:text-white text-left'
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
                  ? 'font-label text-xs font-medium text-[#FBBF24]'
                  : 'font-label text-xs font-medium text-[#D97706] dark:text-[#FBBF24]'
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
                  ? 'font-body text-sm sm:text-[15px] leading-relaxed text-[#D4D4D8] max-w-2xl'
                  : 'font-body text-sm sm:text-[15px] leading-relaxed text-[#52525B] dark:text-[#A1A1AA] max-w-2xl'
              }
            >
              {current.body}
            </p>
            <div
              className={
                darkFrame
                  ? 'mt-1 pt-3 border-t border-white/10 font-body text-xs sm:text-[13px] text-white font-medium'
                  : 'mt-1 pt-3 border-t border-[#E4E4E7] dark:border-[#242428] font-body text-xs sm:text-[13px] text-[#09090B] dark:text-white font-medium'
              }
            >
              {current.keyTakeaway}
            </div>
          </motion.div>
        </AnimatePresence>

        {/* Interactive Slide Controls */}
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
                className="min-h-[44px] px-1.5 flex items-center justify-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary dark:focus-visible:outline-dark-primary rounded-full"
              >
                <span
                  className={
                    slideIdx === idx
                      ? darkFrame
                        ? 'block h-2 w-7 rounded-full bg-white transition-all'
                        : 'block h-2 w-7 rounded-full bg-[#09090B] dark:bg-white transition-all'
                      : darkFrame
                        ? 'block h-2 w-2 rounded-full bg-white/25 hover:bg-white/45 transition-all'
                        : 'block h-2 w-2 rounded-full bg-[#D4D4D8] dark:bg-white/25 hover:bg-[#71717A] transition-all'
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
                  ? 'min-h-[44px] sm:min-h-[40px] px-3.5 rounded-lg border border-white/15 text-xs font-medium text-white hover:bg-white/10 transition-colors whitespace-nowrap shrink-0'
                  : 'min-h-[44px] sm:min-h-[40px] px-3.5 rounded-lg border border-[#E4E4E7] dark:border-[#242428] text-xs font-medium text-[#09090B] dark:text-white hover:bg-[#F4F4F5] dark:hover:bg-[#1C1C20] transition-colors whitespace-nowrap shrink-0'
              }
            >
              Previous
            </button>
            <button
              type="button"
              onClick={() => setSlideIdx((prev) => (prev + 1) % LIVE_TUTOR_SLIDES.length)}
              className={
                darkFrame
                  ? 'min-h-[44px] sm:min-h-[40px] px-3.5 rounded-lg bg-white text-[#09090B] text-xs font-semibold hover:opacity-90 transition-opacity whitespace-nowrap shrink-0'
                  : 'min-h-[44px] sm:min-h-[40px] px-3.5 rounded-lg bg-[#09090B] dark:bg-white text-white dark:text-[#09090B] text-xs font-semibold hover:opacity-90 transition-opacity whitespace-nowrap shrink-0'
              }
            >
              Next slide
            </button>
          </div>
        </div>
      </div>
    </MonochromeWindowFrame>
  );
}

/* ============================================================================
 * 4. TIMED EXAM LIVE PREVIEW — Pure Black & White CBT Session
 * ============================================================================ */

const EXAM_OPTIONS = [
  { key: 'A', text: 'A foreign key may contain NULL unless explicitly constrained with NOT NULL' },
  { key: 'B', text: 'Every table can contain multiple primary keys with duplicate values' },
  { key: 'C', text: 'Referential integrity automatically converts 1NF tables into BCNF' },
  { key: 'D', text: 'Deleting a parent row never affects child records referencing it' },
];

export function TimedExamLivePreview({ darkFrame = false }: { darkFrame?: boolean }) {
  const [picked, setPicked] = useState<string>('A');

  return (
    <MonochromeWindowFrame
      windowLabel="apexstudyai.com.ng / exam-hall / dts-304"
      badgeText="28:42 left"
      badgeTone="gold"
      darkFrame={darkFrame}
    >
      <div
        className={`p-5 sm:p-7 flex flex-col gap-4 text-left ${
          darkFrame
            ? 'bg-[#0B0B0D] text-white'
            : 'bg-white dark:bg-[#0B0B0D] text-[#09090B] dark:text-white'
        }`}
      >
        {/* Top Meta Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-current/10">
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs font-bold">Question 12 of 40</span>
            <span
              className={`font-mono text-[10.5px] px-2 py-0.5 rounded-full ${
                darkFrame
                  ? 'bg-white/10 text-white/75'
                  : 'bg-[#F4F4F5] dark:bg-[#1C1C20] text-[#52525B] dark:text-[#A1A1AA]'
              }`}
            >
              Autosaved
            </span>
          </div>
          <span className="font-mono text-[11px] text-amber-600 dark:text-amber-400 font-semibold">
            2 marks · Integrity Rules
          </span>
        </div>

        {/* Question Prompt */}
        <p className="font-headline text-sm sm:text-base font-bold leading-snug">
          Which statement accurately describes referential integrity in a relational database schema?
        </p>

        {/* Interactive Options */}
        <div className="flex flex-col gap-2">
          {EXAM_OPTIONS.map((opt) => {
            const active = picked === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => setPicked(opt.key)}
                className={`w-full px-3.5 py-2.5 rounded-xl border text-left flex items-start gap-3 transition-colors ${
                  active
                    ? darkFrame
                      ? 'border-white bg-white text-[#09090B]'
                      : 'border-[#09090B] dark:border-white bg-[#09090B] dark:bg-white text-white dark:text-[#09090B]'
                    : darkFrame
                      ? 'border-white/12 bg-[#121215] text-white/90 hover:border-white/30'
                      : 'border-[#E4E4E7] dark:border-[#242428] bg-[#FAFAFA] dark:bg-[#121215] text-[#09090B] dark:text-white'
                }`}
              >
                <span
                  className={`w-6 h-6 rounded-full font-mono text-xs font-bold inline-flex items-center justify-center shrink-0 ${
                    active
                      ? darkFrame
                        ? 'bg-[#09090B] text-white'
                        : 'bg-white text-[#09090B] dark:bg-[#09090B] dark:text-white'
                      : darkFrame
                        ? 'bg-white/10 text-white'
                        : 'bg-[#E4E4E7] dark:bg-[#242428] text-[#09090B] dark:text-white'
                  }`}
                >
                  {opt.key}
                </span>
                <span className="font-body text-xs sm:text-[13px] leading-snug pt-0.5">
                  {opt.text}
                </span>
              </button>
            );
          })}
        </div>

        {/* Question Navigator Preview Strip */}
        <div className="pt-2 flex items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-1 px-0.5">
            {[10, 11, 12, 13, 14, 15].map((num) => {
              const isCurrent = num === 12;
              const isAnswered = num < 12;
              return (
                <span
                  key={num}
                  className={`w-7 h-7 rounded-lg font-mono text-[11px] font-bold inline-flex items-center justify-center shrink-0 ${
                    isCurrent
                      ? darkFrame
                        ? 'bg-white text-[#09090B] ring-2 ring-white/40'
                        : 'bg-[#09090B] dark:bg-white text-white dark:text-[#09090B] ring-2 ring-[#09090B]/30 dark:ring-white/35'
                      : isAnswered
                        ? darkFrame
                          ? 'bg-white/15 text-white'
                          : 'bg-[#E4E4E7] dark:bg-[#27272A] text-[#09090B] dark:text-white'
                        : darkFrame
                          ? 'border border-white/14 text-white/55'
                          : 'border border-[#E4E4E7] dark:border-[#242428] text-[#71717A]'
                  }`}
                >
                  {num}
                </span>
              );
            })}
          </div>
          <span className="font-mono text-[11px] text-[#71717A] dark:text-[#A1A1AA] shrink-0">
            12 / 40 answered
          </span>
        </div>
      </div>
    </MonochromeWindowFrame>
  );
}

/* ============================================================================
 * 5. TARGETED REVISION LIVE PREVIEW — Pure Black & White Gap Table
 * ============================================================================ */

const REVISION_GAPS = [
  {
    id: 'gap-1',
    item: 'Q4 · Partial vs. Transitive Dependency',
    trap: 'Confused non-prime attribute dependency in 2NF with 3NF rule',
    rule: '2NF removes partial dependencies on composite keys; 3NF removes transitive dependencies.',
  },
  {
    id: 'gap-2',
    item: 'Q11 · LEFT JOIN vs. INNER JOIN Count',
    trap: 'Dropped unmatched student rows when counting enrollments',
    rule: 'Use LEFT JOIN + COUNT(r.course_id) so zero-course students return 0 instead of disappearing.',
  },
];

export function TargetedRevisionLivePreview({ darkFrame = false }: { darkFrame?: boolean }) {
  const [masteredIds, setMasteredIds] = useState<string[]>([]);

  const toggleMastered = (id: string) => {
    setMasteredIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  return (
    <MonochromeWindowFrame
      windowLabel="apexstudyai.com.ng / revision / dts-304"
      badgeText="Targeted Revision"
      darkFrame={darkFrame}
    >
      <div
        className={`p-5 sm:p-7 flex flex-col gap-4 text-left ${
          darkFrame
            ? 'bg-[#0B0B0D] text-white'
            : 'bg-white dark:bg-[#0B0B0D] text-[#09090B] dark:text-white'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#F59E0B] dark:text-[#FBBF24]">
              Priority Revision Checklist
            </p>
            <h4 className="font-headline text-base sm:text-lg font-bold mt-0.5">
              2 high-impact gaps isolated from your last paper
            </h4>
          </div>
          <span
            className={`px-3 py-1 rounded-full font-mono text-[11px] font-bold ${
              darkFrame
                ? 'bg-white text-[#09090B]'
                : 'bg-[#09090B] dark:bg-white text-white dark:text-[#09090B]'
            }`}
          >
            {masteredIds.length}/{REVISION_GAPS.length} mastered
          </span>
        </div>

        <div className="flex flex-col gap-2.5">
          {REVISION_GAPS.map((gap) => {
            const done = masteredIds.includes(gap.id);
            return (
              <div
                key={gap.id}
                className={`rounded-xl border p-3.5 flex flex-col gap-2 transition-colors ${
                  done
                    ? 'border-emerald-500/40 bg-emerald-500/10'
                    : darkFrame
                      ? 'border-white/12 bg-[#121215]'
                      : 'border-[#E4E4E7] dark:border-[#242428] bg-[#FAFAFA] dark:bg-[#121215]'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <p className="font-headline text-xs sm:text-sm font-bold">{gap.item}</p>
                  <button
                    type="button"
                    onClick={() => toggleMastered(gap.id)}
                    className={`px-2.5 py-1 rounded-full font-label text-[11px] font-semibold shrink-0 transition-colors ${
                      done
                        ? 'bg-emerald-600 text-white'
                        : darkFrame
                          ? 'border border-white/20 text-white hover:bg-white hover:text-[#09090B]'
                          : 'border border-[#D4D4D8] dark:border-[#27272A] text-[#09090B] dark:text-white hover:bg-[#09090B] hover:text-white dark:hover:bg-white dark:hover:text-[#09090B]'
                    }`}
                  >
                    {done ? 'Mastered ✓' : 'Mark mastered'}
                  </button>
                </div>
                <p
                  className={`font-body text-xs ${
                    darkFrame ? 'text-[#A1A1AA]' : 'text-[#52525B] dark:text-[#A1A1AA]'
                  }`}
                >
                  <strong className={darkFrame ? 'text-white' : 'text-[#09090B] dark:text-white'}>
                    Why it tripped you up:{' '}
                  </strong>
                  {gap.trap}
                </p>
                <p
                  className={`font-body text-xs pt-1.5 border-t ${
                    darkFrame
                      ? 'border-white/10 text-white/90'
                      : 'border-[#E4E4E7] dark:border-[#242428] text-[#09090B] dark:text-white/90'
                  }`}
                >
                  <strong className="text-[#D97706] dark:text-[#FBBF24]">Core rule: </strong>
                  {gap.rule}
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </MonochromeWindowFrame>
  );
}

/* ============================================================================
 * 6. EDITORIAL FACULTY & MULTIMODAL PREVIEWS (Pure Monochrome + Gold)
 * ============================================================================ */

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
      <div className="flex items-center gap-x-5 overflow-x-auto no-scrollbar sm:flex-wrap border-b border-light-outline-variant/75 dark:border-[#242428]">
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
                  ? 'text-light-primary dark:text-dark-primary'
                  : 'text-light-on-surface-variant/80 dark:text-[#A1A1AA] hover:text-light-on-surface dark:hover:text-white'
              }`}
            >
              <span>{item.id}</span>
              {isSelected && (
                <motion.span
                  layoutId="editorial-faculty-underline"
                  transition={{ type: 'spring', stiffness: 440, damping: 34 }}
                  className="absolute left-0 right-0 bottom-0 h-[2px] bg-light-primary/25 dark:bg-dark-primary/25 overflow-hidden"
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
                    className="block w-full h-full bg-light-primary dark:bg-dark-primary"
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
      <div className="flex items-center gap-5 overflow-x-auto no-scrollbar border-b border-light-outline-variant/75 dark:border-[#242428]">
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
                  ? 'text-light-primary dark:text-dark-primary'
                  : 'text-light-on-surface-variant/80 dark:text-[#A1A1AA] hover:text-light-on-surface dark:hover:text-white'
              }`}
            >
              <span>{tab.label}</span>
              {isSelected && (
                <motion.span
                  layoutId="editorial-multimodal-underline"
                  transition={{ type: 'spring', stiffness: 440, damping: 34 }}
                  className="absolute left-0 right-0 bottom-0 h-[2px] bg-light-primary/25 dark:bg-dark-primary/25 overflow-hidden"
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
                    className="block w-full h-full bg-light-primary dark:bg-dark-primary"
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
                className="h-[1.5px] w-full rounded-full bg-gradient-to-r from-[#09090B]/65 via-[#F59E0B]/55 to-transparent dark:from-white/75 dark:via-[#FBBF24]/55"
              />
              <p className="font-body text-sm sm:text-[15px] leading-relaxed text-light-on-surface dark:text-dark-on-surface">
                Clean setup and substitution steps (+8 marks). State the boundary condition check at x = 0 to earn the remaining 2 marks.
              </p>
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                <span className="inline-flex items-center gap-2 text-light-on-surface-variant dark:text-dark-on-surface-variant">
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
                        className="w-[2px] h-full rounded-full bg-[#F59E0B] dark:bg-[#FBBF24]"
                      />
                    ))}
                  </span>
                  <span>Spoken question · Transcribed cleanly</span>
                </span>
                <span className="font-semibold text-[#D97706] dark:text-[#FBBF24]">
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
