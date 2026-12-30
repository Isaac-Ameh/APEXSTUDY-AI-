import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useInView, useReducedMotion } from 'motion/react';

export const SCREENSHOT_HOME_DASHBOARD = '/assets/aistudio/landing_home_dashboard.png';
export const SCREENSHOT_CREATE_SPACE = '/assets/aistudio/image_e394d6e0.png';
export const SCREENSHOT_TIMED_EXAM = '/assets/aistudio/image_97459c23.png';
export const SCREENSHOT_TARGETED_REVISION = '/assets/aistudio/landing_targeted_revision.png';

const AURORA_RIBBONS = [
  { left: '6%', width: '130px', duration: 18, delay: 0, tone: 'emerald' as const },
  { left: '29%', width: '110px', duration: 22, delay: 2.5, tone: 'amber' as const },
  { left: '58%', width: '140px', duration: 20, delay: 1.2, tone: 'emerald' as const },
  { left: '82%', width: '115px', duration: 17, delay: 4.0, tone: 'amber' as const },
];

const COMET_TRACKS = [
  { left: '7%', delay: 0.2, duration: 8.6, tailHeight: 165, tone: 'emerald' as const },
  { left: '16%', delay: 3.4, duration: 10.8, tailHeight: 205, tone: 'amber' as const },
  { left: '27%', delay: 1.5, duration: 9.2, tailHeight: 180, tone: 'emerald' as const },
  { left: '38%', delay: 5.1, duration: 11.6, tailHeight: 220, tone: 'amber' as const },
  { left: '50%', delay: 2.2, duration: 9.8, tailHeight: 195, tone: 'emerald' as const },
  { left: '62%', delay: 6.0, duration: 8.9, tailHeight: 175, tone: 'amber' as const },
  { left: '73%', delay: 0.9, duration: 11.2, tailHeight: 215, tone: 'emerald' as const },
  { left: '84%', delay: 4.2, duration: 9.4, tailHeight: 185, tone: 'amber' as const },
  { left: '93%', delay: 2.8, duration: 10.4, tailHeight: 170, tone: 'emerald' as const },
];

export function AmbientLightCanvas({
  variant,
  fixed = false,
}: {
  variant: 'light' | 'dark';
  fixed?: boolean;
}) {
  const prefersReducedMotion = useReducedMotion();
  const isDark = variant === 'dark';

  return (
    <div
      aria-hidden="true"
      className={`${
        fixed ? 'fixed inset-0 z-[1]' : 'absolute inset-0 z-0'
      } overflow-hidden pointer-events-none select-none`}
    >
      {/* Layer 1: Soft Vertical Aurora Light Ribbons */}
      {AURORA_RIBBONS.map((ribbon) => (
        <motion.div
          key={ribbon.left}
          style={{ left: ribbon.left, width: ribbon.width }}
          initial={prefersReducedMotion ? false : { y: '-12%', opacity: 0.6 }}
          animate={
            prefersReducedMotion
              ? undefined
              : {
                  y: ['-12%', '14%', '-12%'],
                  opacity: [0.55, 0.95, 0.55],
                }
          }
          transition={{
            duration: ribbon.duration,
            delay: ribbon.delay,
            repeat: Infinity,
            ease: 'easeInOut',
          }}
          className="absolute -top-[18%] -bottom-[18%]"
        >
          <div
            className={
              ribbon.tone === 'amber'
                ? isDark
                  ? 'w-full h-full rounded-full bg-gradient-to-b from-transparent via-[#FFB778]/[0.14] to-transparent blur-3xl'
                  : 'w-full h-full rounded-full bg-gradient-to-b from-transparent via-[#D68C3B]/[0.13] dark:via-[#FFB778]/[0.11] to-transparent blur-3xl'
                : isDark
                  ? 'w-full h-full rounded-full bg-gradient-to-b from-transparent via-[#4DA98A]/[0.16] to-transparent blur-3xl'
                  : 'w-full h-full rounded-full bg-gradient-to-b from-transparent via-[#0E6B52]/[0.11] dark:via-[#4DA98A]/[0.13] to-transparent blur-3xl'
            }
          />
        </motion.div>
      ))}

      {/* Layer 2: Aligned Architectural Rails + Luminous Descending Comet Beams */}
      {COMET_TRACKS.map((track) => {
        const isAmber = track.tone === 'amber';
        return (
          <div
            key={track.left}
            style={{ left: track.left }}
            className="absolute top-0 bottom-0 w-px"
          >
            {/* Delicate vertical guide rail */}
            <div
              className={
                isDark
                  ? 'absolute inset-0 bg-gradient-to-b from-transparent via-[#9ED1BD]/[0.11] to-transparent'
                  : 'absolute inset-0 bg-gradient-to-b from-transparent via-[#003629]/[0.065] dark:via-[#9ED1BD]/[0.08] to-transparent'
              }
            />

            {/* Descending luminous comet with soft outer bloom, tapering tail, and glowing leading spark */}
            {!prefersReducedMotion && (
              <motion.div
                initial={{ y: '-28vh', opacity: 0 }}
                animate={{
                  y: ['-28vh', '118vh'],
                  opacity: [0, 1, 1, 0],
                }}
                transition={{
                  duration: track.duration,
                  delay: track.delay,
                  repeat: Infinity,
                  ease: 'linear',
                  times: [0, 0.12, 0.86, 1],
                }}
                style={{ height: `${track.tailHeight}px` }}
                className="relative -left-[4.5px] w-[10px]"
              >
                {/* Soft luminous outer halo */}
                <span
                  className={
                    isAmber
                      ? isDark
                        ? 'absolute inset-0 rounded-full bg-gradient-to-b from-transparent via-[#FFB778]/35 to-[#FFE0B5]/70 blur-[4px]'
                        : 'absolute inset-0 rounded-full bg-gradient-to-b from-transparent via-[#D68C3B]/28 to-[#E59D4B]/55 dark:via-[#FFB778]/28 dark:to-[#FFE0B5]/55 blur-[3.5px]'
                      : isDark
                        ? 'absolute inset-0 rounded-full bg-gradient-to-b from-transparent via-[#7AC4AA]/35 to-[#D5F7EA]/70 blur-[4px]'
                        : 'absolute inset-0 rounded-full bg-gradient-to-b from-transparent via-[#0E6B52]/26 to-[#1F8B6D]/52 dark:via-[#7AC4AA]/28 dark:to-[#D5F7EA]/55 blur-[3.5px]'
                  }
                />

                {/* Crisp tapering comet core */}
                <span
                  className={
                    isAmber
                      ? isDark
                        ? 'absolute left-[4px] top-0 bottom-[2px] w-[2px] rounded-full bg-gradient-to-b from-transparent via-[#FFC994]/80 to-[#FFF3DF]'
                        : 'absolute left-[4px] top-0 bottom-[2px] w-[2px] rounded-full bg-gradient-to-b from-transparent via-[#C87D32]/65 to-[#E59843] dark:via-[#FFC994]/70 dark:to-[#FFF0D6]'
                      : isDark
                        ? 'absolute left-[4px] top-0 bottom-[2px] w-[2px] rounded-full bg-gradient-to-b from-transparent via-[#9ED1BD]/85 to-[#ECFFF7]'
                        : 'absolute left-[4px] top-0 bottom-[2px] w-[2px] rounded-full bg-gradient-to-b from-transparent via-[#005944]/62 to-[#19876A] dark:via-[#9ED1BD]/75 dark:to-[#ECFFF7]'
                  }
                />

                {/* Glowing comet leading spark */}
                <span
                  className={
                    isAmber
                      ? isDark
                        ? 'absolute left-[2.5px] bottom-0 w-[5px] h-[5px] rounded-full bg-[#FFF5E4] shadow-[0_0_12px_2px_rgba(255,183,120,0.85)]'
                        : 'absolute left-[2.5px] bottom-0 w-[5px] h-[5px] rounded-full bg-[#E69A45] dark:bg-[#FFF0D6] shadow-[0_0_10px_2px_rgba(200,125,50,0.55)]'
                      : isDark
                        ? 'absolute left-[2.5px] bottom-0 w-[5px] h-[5px] rounded-full bg-[#F2FFF9] shadow-[0_0_12px_2px_rgba(158,209,189,0.85)]'
                        : 'absolute left-[2.5px] bottom-0 w-[5px] h-[5px] rounded-full bg-[#19876A] dark:bg-[#E8FFF6] shadow-[0_0_10px_2px_rgba(14,107,82,0.5)]'
                  }
                />
              </motion.div>
            )}
          </div>
        );
      })}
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

  return (
    <div
      className={
        darkFrame
          ? 'w-full overflow-hidden rounded-[20px] border border-[#9ED1BD]/20 bg-[#12201B] shadow-[0_30px_80px_-24px_rgba(0,0,0,0.72)]'
          : 'w-full overflow-hidden rounded-[20px] border border-light-outline-variant/80 dark:border-dark-outline-variant/65 bg-light-surface-container-lowest dark:bg-dark-surface-container-low shadow-[0_28px_70px_-28px_rgba(0,54,41,0.22)]'
      }
    >
      {/* Minimal Window Bar */}
      <div
        className={
          darkFrame
            ? 'flex items-center justify-between gap-4 px-4 py-2.5 border-b border-[#9ED1BD]/12 bg-[#0E1A16]'
            : 'flex items-center justify-between gap-4 px-4 py-2.5 border-b border-light-outline-variant/45 dark:border-dark-outline-variant/45 bg-light-surface-container-low/90 dark:bg-dark-surface-container/85'
        }
      >
        <div className="flex items-center gap-1.5 shrink-0" aria-hidden="true">
          <span className={darkFrame ? 'w-2.5 h-2.5 rounded-full bg-[#9ED1BD]/35' : 'w-2.5 h-2.5 rounded-full bg-light-outline-variant/75 dark:bg-dark-outline-variant/60'} />
          <span className={darkFrame ? 'w-2.5 h-2.5 rounded-full bg-[#9ED1BD]/22' : 'w-2.5 h-2.5 rounded-full bg-light-outline-variant/50 dark:bg-dark-outline-variant/45'} />
          <span className={darkFrame ? 'w-2.5 h-2.5 rounded-full bg-[#9ED1BD]/14' : 'w-2.5 h-2.5 rounded-full bg-light-outline-variant/35 dark:bg-dark-outline-variant/30'} />
        </div>
        <span
          className={
            darkFrame
              ? 'font-mono text-[11px] text-[#9ED1BD]/80 truncate'
              : 'font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant truncate'
          }
        >
          {windowLabel}
        </span>
        <span
          className={
            darkFrame
              ? 'font-label text-[11px] text-[#E4E2DE]/60 whitespace-nowrap shrink-0'
              : 'font-label text-[11px] text-light-on-surface-variant/80 dark:text-dark-on-surface-variant/80 whitespace-nowrap shrink-0'
          }
        >
          {caption}
        </span>
      </div>

      {/* Zero-Crop Natural Aspect Screenshot Viewport */}
      <div className="relative w-full bg-[#FBF9F5] overflow-hidden">
        {!failed ? (
          <img
            src={src}
            alt={alt}
            loading={priority ? 'eager' : 'lazy'}
            referrerPolicy="no-referrer"
            onError={() => setFailed(true)}
            className="w-full h-auto block select-none"
          />
        ) : (
          <div className="w-full py-16 flex flex-col items-center justify-center gap-2 p-6 bg-gradient-to-br from-[#FBF9F5] to-[#EAE8E4] text-[#1B1C1A] text-center">
            <span className="material-symbols-outlined text-[28px] text-[#003629]" aria-hidden="true">
              school
            </span>
            <p className="font-headline text-sm font-semibold">{windowLabel}</p>
            <p className="font-body text-xs text-[#404945] max-w-xs">{alt}</p>
          </div>
        )}
      </div>
    </div>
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
          ? 'w-full overflow-hidden rounded-[20px] border border-[#9ED1BD]/20 bg-[#12201B] shadow-[0_30px_80px_-24px_rgba(0,0,0,0.72)]'
          : 'w-full overflow-hidden rounded-[20px] border border-light-outline-variant/80 dark:border-dark-outline-variant/65 bg-light-surface-container-lowest dark:bg-dark-surface-container-low shadow-[0_28px_70px_-28px_rgba(0,54,41,0.22)]'
      }
    >
      {/* Window Header */}
      <div
        className={
          darkFrame
            ? 'flex items-center justify-between gap-3 px-4 py-2.5 border-b border-[#9ED1BD]/12 bg-[#0E1A16]'
            : 'flex items-center justify-between gap-3 px-4 py-2.5 border-b border-light-outline-variant/45 dark:border-dark-outline-variant/45 bg-light-surface-container-low/90 dark:bg-dark-surface-container/85'
        }
      >
        <div className="flex items-center gap-1.5 shrink-0" aria-hidden="true">
          <span className={darkFrame ? 'w-2.5 h-2.5 rounded-full bg-[#9ED1BD]/35' : 'w-2.5 h-2.5 rounded-full bg-light-outline-variant/75 dark:bg-dark-outline-variant/60'} />
          <span className={darkFrame ? 'w-2.5 h-2.5 rounded-full bg-[#9ED1BD]/22' : 'w-2.5 h-2.5 rounded-full bg-light-outline-variant/50 dark:bg-dark-outline-variant/45'} />
          <span className={darkFrame ? 'w-2.5 h-2.5 rounded-full bg-[#9ED1BD]/14' : 'w-2.5 h-2.5 rounded-full bg-light-outline-variant/35 dark:bg-dark-outline-variant/30'} />
        </div>
        <span
          className={
            darkFrame
              ? 'font-mono text-[11px] text-[#9ED1BD]/80 truncate'
              : 'font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant truncate'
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
            ? 'p-6 sm:p-8 md:p-9 min-h-[300px] sm:min-h-[340px] flex flex-col justify-between bg-gradient-to-br from-[#12201B] via-[#0F1B17] to-[#0B1411] text-[#E8ECE9]'
            : 'p-6 sm:p-8 md:p-9 min-h-[300px] sm:min-h-[340px] flex flex-col justify-between bg-light-surface-container-lowest dark:bg-dark-surface-container-low text-light-on-surface dark:text-dark-on-surface'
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
            <h3 className="font-landing-display text-xl sm:text-2xl font-bold tracking-tight text-balance">
              {current.heading}
            </h3>
            <p
              className={
                darkFrame
                  ? 'font-body text-sm sm:text-[15px] leading-relaxed text-[#C9D3CE] max-w-2xl'
                  : 'font-body text-sm sm:text-[15px] leading-relaxed text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-2xl'
              }
            >
              {current.body}
            </p>
            <div
              className={
                darkFrame
                  ? 'mt-1 pt-3 border-t border-[#9ED1BD]/15 font-body text-xs sm:text-[13px] text-[#9ED1BD]'
                  : 'mt-1 pt-3 border-t border-light-outline-variant/50 dark:border-dark-outline-variant/50 font-body text-xs sm:text-[13px] text-light-primary dark:text-dark-primary font-medium'
              }
            >
              {current.keyTakeaway}
            </div>
          </motion.div>
        </AnimatePresence>

        {/* Interactive Slide Controls */}
        <div className="pt-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-1.5" role="tablist" aria-label="Preview slides">
            {LIVE_TUTOR_SLIDES.map((s, idx) => (
              <button
                key={s.step}
                type="button"
                role="tab"
                aria-selected={slideIdx === idx}
                aria-label={`View ${s.step}`}
                onClick={() => setSlideIdx(idx)}
                className={
                  slideIdx === idx
                    ? darkFrame
                      ? 'h-2 w-7 rounded-full bg-[#9ED1BD] transition-all'
                      : 'h-2 w-7 rounded-full bg-light-primary dark:bg-dark-primary transition-all'
                    : darkFrame
                      ? 'h-2 w-2 rounded-full bg-[#9ED1BD]/30 hover:bg-[#9ED1BD]/55 transition-all'
                      : 'h-2 w-2 rounded-full bg-light-outline-variant hover:bg-light-outline transition-all'
                }
              />
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSlideIdx((prev) => (prev - 1 + LIVE_TUTOR_SLIDES.length) % LIVE_TUTOR_SLIDES.length)}
              className={
                darkFrame
                  ? 'min-h-[38px] px-3.5 rounded-lg border border-[#9ED1BD]/22 text-xs font-medium text-[#E8ECE9] hover:bg-[#192D26] transition-colors whitespace-nowrap shrink-0'
                  : 'min-h-[38px] px-3.5 rounded-lg border border-light-outline-variant dark:border-dark-outline-variant text-xs font-medium text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container transition-colors whitespace-nowrap shrink-0'
              }
            >
              Previous
            </button>
            <button
              type="button"
              onClick={() => setSlideIdx((prev) => (prev + 1) % LIVE_TUTOR_SLIDES.length)}
              className={
                darkFrame
                  ? 'min-h-[38px] px-3.5 rounded-lg bg-[#9ED1BD] text-[#003629] text-xs font-semibold hover:bg-[#B4DFCF] transition-colors whitespace-nowrap shrink-0'
                  : 'min-h-[38px] px-3.5 rounded-lg bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary text-xs font-semibold hover:bg-light-primary-container transition-colors whitespace-nowrap shrink-0'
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
      {/* Unboxed subtle underline faculty tabs with live cycle sweep */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-light-outline-variant/55 dark:border-dark-outline-variant/55 pb-2.5">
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
              className={`relative pb-1 font-label text-xs sm:text-[13px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                isSelected
                  ? 'text-light-primary dark:text-dark-primary'
                  : 'text-light-on-surface-variant/75 dark:text-dark-on-surface-variant/75 hover:text-light-on-surface dark:hover:text-dark-on-surface'
              }`}
            >
              <span>{item.id}</span>
              {isSelected && (
                <motion.span
                  layoutId="editorial-faculty-underline"
                  transition={{ type: 'spring', stiffness: 440, damping: 34 }}
                  className="absolute left-0 right-0 -bottom-[11px] h-[2px] bg-light-primary/25 dark:bg-dark-primary/25 overflow-hidden"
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
      <div className="flex items-center gap-5 border-b border-light-outline-variant/55 dark:border-dark-outline-variant/55 pb-2.5">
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
              className={`relative pb-1 font-label text-xs sm:text-[13px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                isSelected
                  ? 'text-light-primary dark:text-dark-primary'
                  : 'text-light-on-surface-variant/75 dark:text-dark-on-surface-variant/75 hover:text-light-on-surface dark:hover:text-dark-on-surface'
              }`}
            >
              <span>{tab.label}</span>
              {isSelected && (
                <motion.span
                  layoutId="editorial-multimodal-underline"
                  transition={{ type: 'spring', stiffness: 440, damping: 34 }}
                  className="absolute left-0 right-0 -bottom-[11px] h-[2px] bg-light-primary/25 dark:bg-dark-primary/25 overflow-hidden"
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
