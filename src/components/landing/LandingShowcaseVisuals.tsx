import { useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';

export const SCREENSHOT_HOME_DASHBOARD = '/assets/aistudio/landing_home_dashboard.png';
export const SCREENSHOT_CREATE_SPACE = '/assets/aistudio/image_e394d6e0.png';
export const SCREENSHOT_TIMED_EXAM = '/assets/aistudio/image_97459c23.png';
export const SCREENSHOT_TARGETED_REVISION = '/assets/aistudio/landing_targeted_revision.png';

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
          ? 'w-full overflow-hidden rounded-[20px] border border-[#9ED1BD]/20 bg-[#12201B] shadow-[0_30px_80px_-24px_rgba(0,0,0,0.7)]'
          : 'w-full overflow-hidden rounded-[20px] border border-light-outline-variant/80 dark:border-dark-outline-variant/65 bg-light-surface-container-lowest dark:bg-dark-surface-container-low shadow-[0_28px_70px_-28px_rgba(0,54,41,0.22)]'
      }
    >
      {/* Minimal Studio Window Bar */}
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

      {/* Screenshot Viewport */}
      <div className="relative aspect-[16/9] w-full bg-[#FBF9F5] overflow-hidden">
        {!failed ? (
          <img
            src={src}
            alt={alt}
            loading={priority ? 'eager' : 'lazy'}
            referrerPolicy="no-referrer"
            onError={() => setFailed(true)}
            className="w-full h-full object-cover object-top"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center gap-2 p-6 bg-gradient-to-br from-[#FBF9F5] to-[#EAE8E4] text-[#1B1C1A] text-center">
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
          ? 'w-full overflow-hidden rounded-[20px] border border-[#9ED1BD]/18 bg-[#12201B] shadow-[0_28px_70px_-24px_rgba(0,0,0,0.65)]'
          : 'w-full overflow-hidden rounded-[20px] border border-light-outline-variant/75 dark:border-dark-outline-variant/65 bg-light-surface-container-lowest dark:bg-dark-surface-container-low shadow-[0_24px_60px_-28px_rgba(0,54,41,0.18)]'
      }
    >
      {/* Window Header */}
      <div
        className={
          darkFrame
            ? 'flex items-center justify-between gap-3 px-4 py-2.5 border-b border-[#9ED1BD]/12 bg-[#0E1A16]'
            : 'flex items-center justify-between gap-3 px-4 py-2.5 border-b border-light-outline-variant/45 dark:border-dark-outline-variant/45 bg-light-surface-container-low/80 dark:bg-dark-surface-container/80'
        }
      >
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
            ? 'p-6 sm:p-7 md:p-8 min-h-[300px] sm:min-h-[340px] flex flex-col justify-between bg-gradient-to-br from-[#12201B] via-[#0F1B17] to-[#0B1411] text-[#E8ECE9]'
            : 'p-6 sm:p-7 md:p-8 min-h-[300px] sm:min-h-[340px] flex flex-col justify-between bg-light-surface-container-lowest dark:bg-dark-surface-container-low text-light-on-surface dark:text-dark-on-surface'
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
                  ? 'font-body text-sm sm:text-[15px] leading-relaxed text-[#C9D3CE] max-w-xl'
                  : 'font-body text-sm sm:text-[15px] leading-relaxed text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-xl'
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

const DIAGNOSTIC_TOPICS = [
  {
    name: 'Entity & Referential Integrity',
    score: 92,
    status: 'Strong',
    note: 'Mastered primary/foreign key constraints and cascade actions.',
  },
  {
    name: 'Normalization (1NF–BCNF)',
    score: 81,
    status: 'Solid',
    note: 'Clean functional dependency decomposition; watch transitive edge cases.',
  },
  {
    name: 'Relational Algebra & Joins',
    score: 54,
    status: 'Needs focus',
    note: 'Missed 3 outer-join & division questions. Recommended: 10-min targeted quiz.',
  },
];

export function DiagnosticReviewLivePreview({ darkFrame = false }: { darkFrame?: boolean }) {
  const [selectedTopicIdx, setSelectedTopicIdx] = useState(2);
  const selected = DIAGNOSTIC_TOPICS[selectedTopicIdx];

  return (
    <div
      className={
        darkFrame
          ? 'w-full overflow-hidden rounded-[20px] border border-[#9ED1BD]/18 bg-[#12201B] shadow-[0_28px_70px_-24px_rgba(0,0,0,0.65)]'
          : 'w-full overflow-hidden rounded-[20px] border border-light-outline-variant/75 dark:border-dark-outline-variant/65 bg-light-surface-container-lowest dark:bg-dark-surface-container-low shadow-[0_24px_60px_-28px_rgba(0,54,41,0.18)]'
      }
    >
      <div
        className={
          darkFrame
            ? 'flex items-center justify-between gap-3 px-4 py-2.5 border-b border-[#9ED1BD]/12 bg-[#0E1A16]'
            : 'flex items-center justify-between gap-3 px-4 py-2.5 border-b border-light-outline-variant/45 dark:border-dark-outline-variant/45 bg-light-surface-container-low/80 dark:bg-dark-surface-container/80'
        }
      >
        <span
          className={
            darkFrame
              ? 'font-mono text-[11px] text-[#9ED1BD]/80 truncate'
              : 'font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant truncate'
          }
        >
          apexstudy.app / exam-results / diagnostic-review
        </span>
        <span
          className={
            darkFrame
              ? 'font-mono text-[11px] tabular-nums text-[#9ED1BD] whitespace-nowrap shrink-0'
              : 'font-mono text-[11px] tabular-nums text-light-primary dark:text-dark-primary whitespace-nowrap shrink-0'
          }
        >
          Score: 78% · 47/60 MCQ
        </span>
      </div>

      <div
        className={
          darkFrame
            ? 'p-6 sm:p-7 min-h-[300px] sm:min-h-[340px] flex flex-col justify-between gap-5 bg-gradient-to-br from-[#12201B] via-[#0F1B17] to-[#0B1411] text-[#E8ECE9]'
            : 'p-6 sm:p-7 min-h-[300px] sm:min-h-[340px] flex flex-col justify-between gap-5 bg-light-surface-container-lowest dark:bg-dark-surface-container-low text-light-on-surface dark:text-dark-on-surface'
        }
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <p className={darkFrame ? 'text-xs text-[#FFB778] font-medium' : 'text-xs text-[#8E4E00] dark:text-[#FFB778] font-medium'}>
              Topic Mastery Breakdown · Tap any topic to inspect
            </p>
            <h3 className="font-landing-display text-lg sm:text-xl font-bold tracking-tight mt-0.5">
              Pinpoint weak spots before exam day
            </h3>
          </div>
          <span className="font-mono text-2xl font-bold tabular-nums text-[#9ED1BD]">
            78%
          </span>
        </div>

        <div className="flex flex-col gap-2.5">
          {DIAGNOSTIC_TOPICS.map((t, idx) => {
            const isSelected = idx === selectedTopicIdx;
            return (
              <button
                key={t.name}
                type="button"
                onClick={() => setSelectedTopicIdx(idx)}
                className={
                  isSelected
                    ? darkFrame
                      ? 'w-full text-left p-3 rounded-xl border border-[#9ED1BD]/45 bg-[#182B24] transition-colors'
                      : 'w-full text-left p-3 rounded-xl border border-light-primary/45 bg-light-surface-container-low dark:bg-dark-surface-container transition-colors'
                    : darkFrame
                      ? 'w-full text-left p-3 rounded-xl border border-[#9ED1BD]/12 bg-[#0E1A16]/70 hover:border-[#9ED1BD]/28 transition-colors'
                      : 'w-full text-left p-3 rounded-xl border border-light-outline-variant/50 dark:border-dark-outline-variant/50 hover:bg-light-surface-container-low/60 transition-colors'
                }
              >
                <div className="flex items-center justify-between gap-3 text-xs sm:text-sm font-medium mb-1.5">
                  <span className="truncate">{t.name}</span>
                  <span className="font-mono tabular-nums whitespace-nowrap shrink-0">
                    {t.score}% · {t.status}
                  </span>
                </div>
                <div className={darkFrame ? 'h-1.5 w-full rounded-full bg-[#243B32] overflow-hidden' : 'h-1.5 w-full rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high overflow-hidden'}>
                  <motion.div
                    initial={{ scaleX: 0 }}
                    whileInView={{ scaleX: 1 }}
                    viewport={{ once: true }}
                    transition={{ duration: 0.55, delay: idx * 0.08, ease: [0.16, 1, 0.3, 1] }}
                    style={{ width: `${t.score}%`, transformOrigin: 'left' }}
                    className={
                      t.score < 65
                        ? 'h-full rounded-full bg-[#C87D32]'
                        : darkFrame
                          ? 'h-full rounded-full bg-[#9ED1BD]'
                          : 'h-full rounded-full bg-light-primary dark:bg-dark-primary'
                    }
                  />
                </div>
              </button>
            );
          })}
        </div>

        <div
          className={
            darkFrame
              ? 'pt-3 border-t border-[#9ED1BD]/14 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[#C9D3CE]'
              : 'pt-3 border-t border-light-outline-variant/45 dark:border-dark-outline-variant/45 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant'
          }
        >
          <span>{selected.note}</span>
          <span className={darkFrame ? 'font-label font-semibold text-[#FFB778] whitespace-nowrap shrink-0' : 'font-label font-semibold text-[#8E4E00] dark:text-[#FFB778] whitespace-nowrap shrink-0'}>
            1-tap Targeted Revision
          </span>
        </div>
      </div>
    </div>
  );
}

const SUBJECT_DEMOS = [
  {
    id: 'STEM',
    course: 'MTH 101 · Calculus & Sets',
    title: 'Step-by-step derivations & clean KaTeX',
    content: 'Differentiate f(x) = (3x² + 2)⁴ using the chain rule: let u = 3x² + 2, then du/dx = 6x and dy/dx = 4u³ · 6x = 24x(3x² + 2)³.',
    check: 'Includes formula trap drills & partial-mark grading.',
  },
  {
    id: 'CS',
    course: 'CSC 301 / DTS 304 · SQL & Algorithms',
    title: 'Formatted code blocks & execution traces',
    content: 'SELECT s.name, COUNT(r.course_id) FROM Students s LEFT JOIN Registration r ON s.id = r.student_id GROUP BY s.name;',
    check: 'Verifies unambiguous single-answer XPath, SQL & trace MCQs.',
  },
  {
    id: 'Law',
    course: 'LAW 202 · Law of Contract',
    title: 'Structured IRAC case briefs & rule distinctions',
    content: 'Carlill v Carbolic Smoke Ball Co (1893): A unilateral offer can be made to the whole world; performance of the stated condition constitutes valid acceptance.',
    check: 'Tests ratio decidendi, exceptions, and hypothetical fact scenarios.',
  },
  {
    id: 'Medicine',
    course: 'ANA 201 / PHM 302 · Clinical Sciences',
    title: 'Diagnostic pathways & mechanism comparisons',
    content: 'Beta-1 selective blockers reduce heart rate and contractility while sparing bronchial Beta-2 receptors—reducing bronchospasm risk in asthmatic patients.',
    check: 'Builds clinical vignette MCQs and structured pathway summaries.',
  },
  {
    id: 'Accounting',
    course: 'ACC 101 · Financial Accounting',
    title: 'Balanced double-entry & trial balance sheets',
    content: 'Cash purchase of equipment (₦450,000): Debit Equipment Account ₦450,000 · Credit Cash/Bank Account ₦450,000 — Total assets unchanged.',
    check: 'Checks journal entries, adjustments, and financial ratios.',
  },
];

export function AllSubjectsBentoWidget() {
  const [activeId, setActiveId] = useState(SUBJECT_DEMOS[0].id);
  const prefersReducedMotion = useReducedMotion();
  const active = SUBJECT_DEMOS.find((s) => s.id === activeId) || SUBJECT_DEMOS[0];

  return (
    <div className="flex flex-col gap-5 h-full justify-between">
      <div className="flex flex-col gap-2">
        <p className="font-label text-xs font-medium text-[#8E4E00] dark:text-[#FFB778]">
          All faculties · 100L to Postgraduate
        </p>
        <h3 className="font-landing-display text-xl sm:text-2xl font-bold tracking-tight text-light-on-surface dark:text-dark-on-surface">
          Adapts natively to every university subject
        </h3>
        <p className="font-body text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-xl">
          Whether your lecture notes contain calculus proofs, SQL queries, legal precedents, clinical pathways, or accounting ledgers, ApexStudy formats lessons and exams in your faculty&apos;s real style.
        </p>
      </div>

      {/* Interactive Subject Switcher */}
      <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container w-fit max-w-full">
        {SUBJECT_DEMOS.map((item) => {
          const isSelected = item.id === activeId;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveId(item.id)}
              className={`relative min-h-[36px] px-3 py-1.5 rounded-lg font-label text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                isSelected
                  ? 'text-light-on-primary dark:text-dark-on-primary'
                  : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
              }`}
            >
              {isSelected && (
                <motion.span
                  layoutId="bento-subject-active"
                  transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                  className="absolute inset-0 rounded-lg bg-light-primary dark:bg-dark-primary"
                />
              )}
              <span className="relative z-10">{item.id}</span>
            </button>
          );
        })}
      </div>

      {/* Live Output Preview */}
      <AnimatePresence mode="wait">
        <motion.div
          key={active.id}
          initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={prefersReducedMotion ? undefined : { opacity: 0, y: -6 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          className="pt-4 border-t border-light-outline-variant/55 dark:border-dark-outline-variant/55 flex flex-col gap-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-mono text-light-primary dark:text-dark-primary font-semibold">
              {active.course}
            </span>
            <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {active.title}
            </span>
          </div>
          <p className="font-body text-sm leading-relaxed text-light-on-surface dark:text-dark-on-surface">
            {active.content}
          </p>
          <p className="font-label text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {active.check}
          </p>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

export function MultimodalBentoWidget() {
  const [mode, setMode] = useState<'photo' | 'voice'>('photo');
  const prefersReducedMotion = useReducedMotion();

  return (
    <div className="flex flex-col gap-4 h-full justify-between">
      <div className="flex flex-col gap-2">
        <p className="font-label text-xs font-medium text-[#8E4E00] dark:text-[#FFB778]">
          Handwriting &amp; Voice Ready
        </p>
        <h3 className="font-landing-display text-xl font-bold tracking-tight text-light-on-surface dark:text-dark-on-surface">
          Snap your notebook or ask out loud
        </h3>
        <p className="font-body text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
          Upload handwritten theory solutions for line-by-line partial-mark grading, or dictate questions hands-free while revising.
        </p>
      </div>

      <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container w-fit">
        <button
          type="button"
          onClick={() => setMode('photo')}
          className={`min-h-[36px] px-3 py-1.5 rounded-lg font-label text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
            mode === 'photo'
              ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
              : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface'
          }`}
        >
          Handwritten photo
        </button>
        <button
          type="button"
          onClick={() => setMode('voice')}
          className={`min-h-[36px] px-3 py-1.5 rounded-lg font-label text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
            mode === 'voice'
              ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
              : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface'
          }`}
        >
          Voice question
        </button>
      </div>

      <AnimatePresence mode="wait">
        <motion.div
          key={mode}
          initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={prefersReducedMotion ? undefined : { opacity: 0, y: -6 }}
          transition={{ duration: 0.16 }}
          className="pt-3 border-t border-light-outline-variant/55 dark:border-dark-outline-variant/55 flex flex-col gap-1.5"
        >
          {mode === 'photo' ? (
            <>
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Q2(b) Theory Marking Guide
                </span>
                <span className="font-semibold text-light-primary dark:text-dark-primary tabular-nums">
                  8 / 10 marks
                </span>
              </div>
              <p className="font-body text-xs sm:text-sm text-light-on-surface dark:text-dark-on-surface">
                Correct setup and integration steps (+8). Add the boundary condition check at x = 0 for the final 2 marks.
              </p>
            </>
          ) : (
            <>
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Voice dictation · Transcribed
                </span>
                <span className="font-semibold text-[#8E4E00] dark:text-[#FFB778]">
                  Instant reply
                </span>
              </div>
              <p className="font-body text-xs sm:text-sm text-light-on-surface dark:text-dark-on-surface">
                &ldquo;Explain the difference between 2NF and 3NF with one clear university database example.&rdquo;
              </p>
            </>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

const OPTION_BALANCE = [
  { letter: 'A', pct: 25, count: 15 },
  { letter: 'B', pct: 25, count: 15 },
  { letter: 'C', pct: 25, count: 15 },
  { letter: 'D', pct: 25, count: 15 },
];

export function ExamEngineBentoWidget() {
  const prefersReducedMotion = useReducedMotion();

  return (
    <div className="flex flex-col gap-5 h-full justify-between">
      <div className="flex flex-col gap-2">
        <p className="font-label text-xs font-medium text-[#FFB778]">
          Anti-Repetition Exam Engine
        </p>
        <h3 className="font-landing-display text-xl font-bold tracking-tight text-[#F5F3EE]">
          40–60 unique MCQs &amp; theory, every single paper
        </h3>
        <p className="font-body text-sm text-[#B8C7C0]">
          Dedicated topic quotas, six distinct cognitive lenses, and cross-batch deduplication prevent repeated stems—with balanced A–D answer keys.
        </p>
      </div>

      {/* Balanced A-D Distribution Visualizer */}
      <div className="flex flex-col gap-3 pt-3 border-t border-[#9ED1BD]/16">
        <div className="flex items-center justify-between text-xs font-mono text-[#9ED1BD]">
          <span>60-MCQ Answer Distribution</span>
          <span className="tabular-nums text-[#FFB778]">0 duplicates</span>
        </div>
        <div className="grid grid-cols-4 gap-2.5">
          {OPTION_BALANCE.map((opt, idx) => (
            <div key={opt.letter} className="flex flex-col gap-1.5">
              <div className="h-14 rounded-lg bg-[#14251F] border border-[#9ED1BD]/15 flex items-end p-1.5 overflow-hidden">
                <motion.div
                  initial={prefersReducedMotion ? false : { scaleY: 0 }}
                  whileInView={{ scaleY: 1 }}
                  viewport={{ once: true }}
                  transition={{ duration: 0.5, delay: idx * 0.07, ease: [0.16, 1, 0.3, 1] }}
                  style={{ height: '78%', transformOrigin: 'bottom' }}
                  className="w-full rounded-[4px] bg-gradient-to-t from-[#9ED1BD]/75 to-[#C87D32]/85"
                />
              </div>
              <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#C9D3CE]">
                <span>{opt.letter}</span>
                <span>{opt.pct}%</span>
              </div>
            </div>
          ))}
        </div>
        <p className="font-label text-xs text-[#9ED1BD]/85">
          Concept · Application · Comparison · Error Trap · Scenario · Derivation
        </p>
      </div>
    </div>
  );
}

