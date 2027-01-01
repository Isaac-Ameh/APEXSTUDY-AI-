import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { AppView } from '../types';
import { ApexEmblem } from './ApexBrandLogo';
import { ApexOwlAvatar, ApexOwlMood } from './ApexOwlAvatar';

export interface SpotlightTourStep {
  id: string;
  targetSelector?: string;
  title: string;
  body: string;
  illustration:
    | 'welcome'
    | 'pdf_to_notes'
    | 'study_spaces'
    | 'daily_streak'
    | 'xp_guide'
    | 'flashcards'
    | 'leaderboard_pro'
    | 'notifications'
    | 'explore';
  tryActionLabel?: string;
  tryActionView?: AppView;
}

interface SpotlightTourOverlayProps {
  open: boolean;
  isFirstYear: boolean;
  institution: string;
  pendingDraftTitle?: string | null;
  onClose: () => void;
  onNavigateAndClose?: (view: AppView) => void;
}

interface TargetRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

interface StorySlide {
  id: 'outline' | 'lecturer' | 'theory' | 'targeted';
  stepNumber: string;
  icon: string;
  title: string;
  body: string;
  takeaway: string;
}

function TourIllustration({ kind }: { kind: SpotlightTourStep['illustration'] }) {
  switch (kind) {
    case 'pdf_to_notes':
      return (
        <svg viewBox="0 0 260 80" className="w-full h-16 sm:h-20" aria-hidden="true">
          <rect x="28" y="10" width="50" height="60" rx="8" fill="#F4F4F5" stroke="#09090B" strokeWidth="2" />
          <line x1="38" y1="28" x2="68" y2="28" stroke="#09090B" strokeWidth="2.2" strokeLinecap="round" />
          <line x1="38" y1="40" x2="64" y2="40" stroke="#09090B" strokeWidth="2.2" strokeLinecap="round" />
          <line x1="38" y1="52" x2="56" y2="52" stroke="#09090B" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M90 42 C114 26, 134 56, 160 40" fill="none" stroke="#09090B" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M154 34 L162 40 L154 46" fill="none" stroke="#09090B" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="172" y="10" width="60" height="60" rx="8" fill="#FFFFFF" stroke="#09090B" strokeWidth="2" />
          <circle cx="185" cy="28" r="3" fill="#09090B" />
          <line x1="194" y1="28" x2="220" y2="28" stroke="#09090B" strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="185" cy="40" r="3" fill="#09090B" />
          <line x1="194" y1="40" x2="216" y2="40" stroke="#09090B" strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="185" cy="52" r="3" fill="#F59E0B" />
          <line x1="194" y1="52" x2="218" y2="52" stroke="#09090B" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );

    case 'flashcards':
      return (
        <svg viewBox="0 0 260 80" className="w-full h-16 sm:h-20" aria-hidden="true">
          <g transform="rotate(-10 104 44)">
            <rect x="74" y="14" width="52" height="54" rx="8" fill="#E4E4E7" stroke="#09090B" strokeWidth="2" />
            <line x1="86" y1="36" x2="114" y2="36" stroke="#09090B" strokeWidth="2" strokeLinecap="round" />
          </g>
          <g transform="rotate(10 156 44)">
            <rect x="134" y="14" width="52" height="54" rx="8" fill="#F4F4F5" stroke="#09090B" strokeWidth="2" />
            <line x1="146" y1="36" x2="174" y2="36" stroke="#09090B" strokeWidth="2" strokeLinecap="round" />
          </g>
          <rect x="104" y="10" width="52" height="58" rx="8" fill="#FFFFFF" stroke="#09090B" strokeWidth="2.2" />
          <line x1="115" y1="28" x2="145" y2="28" stroke="#09090B" strokeWidth="2.2" strokeLinecap="round" />
          <line x1="120" y1="40" x2="140" y2="40" stroke="#F59E0B" strokeWidth="2.4" strokeLinecap="round" />
          <line x1="115" y1="52" x2="145" y2="52" stroke="#09090B" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );

    case 'xp_guide':
      return (
        <div className="w-full py-0.5 px-0.5 grid grid-cols-2 gap-1.5 text-left text-[11px] text-zinc-900">
          <div className="rounded-lg bg-zinc-100 border border-zinc-300 px-2.5 py-1.5 flex items-center justify-between">
            <span className="font-medium">Finish topic</span>
            <span className="font-mono font-bold text-zinc-950">+25 XP</span>
          </div>
          <div className="rounded-lg bg-zinc-100 border border-zinc-300 px-2.5 py-1.5 flex items-center justify-between">
            <span className="font-medium">Flashcards</span>
            <span className="font-mono font-bold text-zinc-950">+15 XP</span>
          </div>
          <div className="rounded-lg bg-amber-50 border border-amber-300 px-2.5 py-1.5 flex items-center justify-between">
            <span className="font-medium">Topic quiz</span>
            <span className="font-mono font-bold text-amber-700">+30 XP</span>
          </div>
          <div className="rounded-lg bg-zinc-950 border border-zinc-950 px-2.5 py-1.5 flex items-center justify-between text-white">
            <span className="font-medium">Practice exam</span>
            <span className="font-mono font-bold text-amber-400">+50 XP</span>
          </div>
        </div>
      );

    case 'leaderboard_pro':
      return (
        <svg viewBox="0 0 260 80" className="w-full h-16 sm:h-20" aria-hidden="true">
          <rect x="44" y="40" width="48" height="32" rx="6" fill="#E4E4E7" stroke="#09090B" strokeWidth="2" />
          <text x="68" y="61" textAnchor="middle" fontSize="14" fontWeight="700" fill="#09090B">2</text>
          <rect x="106" y="22" width="48" height="50" rx="6" fill="#FDE68A" stroke="#09090B" strokeWidth="2.2" />
          <text x="130" y="53" textAnchor="middle" fontSize="16" fontWeight="800" fill="#09090B">1</text>
          <path d="M118 16 L123 7 L130 13 L137 7 L142 16 Z" fill="#F59E0B" stroke="#09090B" strokeWidth="1.6" strokeLinejoin="round" />
          <rect x="168" y="48" width="48" height="24" rx="6" fill="#F4F4F5" stroke="#09090B" strokeWidth="2" />
          <text x="192" y="65" textAnchor="middle" fontSize="14" fontWeight="700" fill="#09090B">3</text>
        </svg>
      );

    case 'daily_streak':
      return (
        <svg viewBox="0 0 260 80" className="w-full h-16 sm:h-20" aria-hidden="true">
          <circle cx="130" cy="40" r="28" fill="#FEF3C7" stroke="#09090B" strokeWidth="2" />
          <path
            d="M130 18 C140 30, 146 38, 143 49 C140 57, 135 60, 130 60 C122 60, 117 54, 117 46 C117 38, 122 33, 124 28 C125 32, 127 35, 129 35 C127 28, 128 22, 130 18 Z"
            fill="#F59E0B"
            stroke="#09090B"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <circle cx="74" cy="40" r="8" fill="#F4F4F5" stroke="#09090B" strokeWidth="1.8" />
          <path d="M70 40 L73 43 L78 37" fill="none" stroke="#09090B" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="186" cy="40" r="8" fill="#FEF3C7" stroke="#09090B" strokeWidth="1.8" />
          <path d="M182 40 L185 43 L190 37" fill="none" stroke="#D97706" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case 'notifications':
      return (
        <svg viewBox="0 0 260 80" className="w-full h-16 sm:h-20" aria-hidden="true">
          <rect x="46" y="14" width="168" height="52" rx="12" fill="#FFFFFF" stroke="#09090B" strokeWidth="2" />
          <circle cx="74" cy="40" r="13" fill="#F4F4F5" stroke="#09090B" strokeWidth="1.8" />
          <text x="74" y="45" textAnchor="middle" fontSize="13">🔔</text>
          <line x1="98" y1="33" x2="192" y2="33" stroke="#09090B" strokeWidth="2.4" strokeLinecap="round" />
          <line x1="98" y1="46" x2="168" y2="46" stroke="#71717A" strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="206" cy="18" r="8.5" fill="#09090B" stroke="#FFFFFF" strokeWidth="2" />
          <text x="206" y="22" textAnchor="middle" fontSize="10" fontWeight="700" fill="#FFFFFF">2</text>
        </svg>
      );

    case 'study_spaces':
      return (
        <svg viewBox="0 0 260 80" className="w-full h-16 sm:h-20" aria-hidden="true">
          <rect x="34" y="18" width="58" height="44" rx="8" fill="#F4F4F5" stroke="#18181B" strokeWidth="2" />
          <rect x="101" y="12" width="58" height="56" rx="8" fill="#FFFFFF" stroke="#09090B" strokeWidth="2.2" />
          <rect x="168" y="18" width="58" height="44" rx="8" fill="#F4F4F5" stroke="#18181B" strokeWidth="2" />
          <line x1="112" y1="30" x2="148" y2="30" stroke="#09090B" strokeWidth="2.4" strokeLinecap="round" />
          <line x1="112" y1="41" x2="144" y2="41" stroke="#52525B" strokeWidth="2" strokeLinecap="round" />
          <line x1="112" y1="52" x2="136" y2="52" stroke="#52525B" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );

    case 'explore':
      return (
        <svg viewBox="0 0 260 80" className="w-full h-16 sm:h-20" aria-hidden="true">
          <circle cx="122" cy="38" r="21" fill="#F4F4F5" stroke="#09090B" strokeWidth="2.2" />
          <line x1="137" y1="53" x2="154" y2="68" stroke="#09090B" strokeWidth="3.2" strokeLinecap="round" />
          <path d="M114 38 L120 44 L132 31" fill="none" stroke="#09090B" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    default:
      return (
        <svg viewBox="0 0 260 80" className="w-full h-16 sm:h-20" aria-hidden="true">
          <rect x="104" y="14" width="52" height="52" rx="13" fill="#09090B" />
          <path d="M130 24 L146 55 H137.8 L130 39.2 L122.2 55 H114 L130 24 Z" fill="#FFFFFF" />
          <path d="M125.6 50 H134.4 L132.2 45.4 H127.8 L125.6 50 Z" fill="#FFFFFF" />
        </svg>
      );
  }
}

export function SpotlightTourOverlay({
  open,
  isFirstYear,
  institution,
  pendingDraftTitle,
  onClose,
  onNavigateAndClose,
}: SpotlightTourOverlayProps) {
  const prefersReducedMotion = useReducedMotion();
  const [phase, setPhase] = useState<'story' | 'spotlight'>('story');
  const [storyIdx, setStoryIdx] = useState(0);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [rect, setRect] = useState<TargetRect | null>(null);
  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1024,
    h: typeof window !== 'undefined' ? window.innerHeight : 768,
  }));

  const schoolShort = institution && institution !== 'University' ? institution : 'your school';

  const storySlides = useMemo<StorySlide[]>(
    () => [
      {
        id: 'outline',
        stepNumber: '1 of 4',
        icon: 'menu_book',
        title: 'Your course, broken into clear steps',
        body: 'Upload your notes, past questions, or just type your course name. ApexStudy builds a clear topic-by-topic study plan and teaches you one step at a time until you truly understand it.',
        takeaway: 'You can ask follow-up questions anytime or switch to simpler explanations.',
      },
      {
        id: 'lecturer',
        stepNumber: '2 of 4',
        icon: 'school',
        title: 'Built around your lecturer and past questions',
        body: `Add past exam papers or tell us what your lecturer at ${schoolShort} likes to focus on. ApexStudy spots the recurring patterns and practices the exact style of questions you will see in your exam.`,
        takeaway: 'Your lessons stay focused on what actually comes out in your course.',
      },
      {
        id: 'theory',
        stepNumber: '3 of 4',
        icon: 'rate_review',
        title: 'Honest grading on your written answers',
        body: 'When you answer a theory question, ApexStudy reads your thinking—not just keywords. It grades you fairly, explains what you missed, gives clear advice, and shows you a full-marks model answer.',
        takeaway: 'You learn how lecturers award marks so you stop losing easy points.',
      },
      {
        id: 'targeted',
        stepNumber: '4 of 4',
        icon: 'target',
        title: 'Targeted practice on everything you missed',
        body: 'Every question you miss in a practice exam turns into a focused revision session. ApexStudy re-teaches those weak concepts and tests you again until you are genuinely ready for the exam hall.',
        takeaway: 'Next, take a quick 30-second look at where everything lives on your home screen.',
      },
    ],
    [schoolShort]
  );

  const allSteps = useMemo<SpotlightTourStep[]>(
    () => [
      {
        id: 'add-course',
        targetSelector: '[data-tour="new-space"]',
        title: 'Create a Study Space anytime',
        body: 'Upload your lecture notes, slides, or past questions here to start a new course.',
        illustration: 'pdf_to_notes',
        tryActionLabel: pendingDraftTitle ? 'Open my saved space' : 'Try it',
        tryActionView: 'create-workspace',
      },
      {
        id: 'study-spaces',
        targetSelector: '[data-tour="study-spaces"]',
        title: 'All your courses in one place',
        body: 'Every course you start stays here with your tutor lessons, progress, and practice exams.',
        illustration: 'study_spaces',
      },
      {
        id: 'daily-streak',
        targetSelector: '[data-tour="daily-goal"]',
        title: 'Your daily goal & streak 🔥',
        body: 'Studying 10–20 minutes a day grows your streak, plus you get 1 free Streak Freeze every week.',
        illustration: 'daily_streak',
      },
      {
        id: 'xp-how-it-works',
        targetSelector: '[data-tour="xp-card"]',
        title: 'How you earn XP ⚡',
        body: 'Finishing topics, flashcards, quizzes, and practice exams earns XP and moves you up your school board.',
        illustration: 'xp_guide',
      },
      {
        id: 'flashcards',
        targetSelector: '[data-tour="flashcards-area"]',
        title: 'Flashcards from your weak spots',
        body: 'Review key facts and questions you missed in exams so they stick before test day.',
        illustration: 'flashcards',
      },
      {
        id: 'rankings-pro',
        targetSelector: '[data-tour="nav-rankings"]',
        title: 'Top 3 in your school win FREE Pro 🏆',
        body: `Finish in the Top 3 at ${schoolShort} by Monday and automatically unlock 3 free days of ApexStudy Pro.`,
        illustration: 'leaderboard_pro',
        tryActionLabel: 'See Rankings',
        tryActionView: 'leaderboard',
      },
      {
        id: 'notifications',
        targetSelector: '[data-tour="notifications-bell"]',
        title: 'Rank & streak reminders 🔔',
        body: 'Tap the bell anytime to see streak alerts, rank updates, or when you win free Pro.',
        illustration: 'notifications',
      },
      {
        id: 'explore',
        targetSelector: '[data-tour="courses-section"]',
        title: isFirstYear ? 'Ready-made 100-level courses 📚' : 'Courses for your level 📚',
        body: isFirstYear
          ? 'Jump straight into ready-made 100L courses—or upload your own notes anytime.'
          : 'Upload your own handouts anytime, or request ready-made courses for your department here.',
        illustration: 'explore',
      },
    ],
    [isFirstYear, pendingDraftTitle, schoolShort]
  );

  // Lock background page scroll while the intro cards are open so mobile taps & swipes feel crisp and responsive
  useEffect(() => {
    if (!open || phase !== 'story' || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open, phase]);

  // Filter spotlight steps so only steps with a currently visible element on this viewport are included
  const activeSteps = useMemo(() => {
    if (!open || typeof document === 'undefined') return allSteps;
    return allSteps.filter((step) => {
      if (!step.targetSelector) return true;
      const nodes = Array.from(document.querySelectorAll(step.targetSelector));
      return nodes.some((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      });
    });
  }, [open, allSteps, viewport.w]);

  const safeIdx = Math.min(currentIdx, Math.max(0, activeSteps.length - 1));
  const currentStep = activeSteps[safeIdx];

  const measureCurrentTarget = useCallback(() => {
    if (!open || phase !== 'spotlight' || !currentStep?.targetSelector) {
      setRect(null);
      return;
    }
    const nodes = Array.from(document.querySelectorAll(currentStep.targetSelector));
    const el = nodes.find((node) => {
      const r = node.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    if (!el) {
      setRect(null);
      return;
    }

    const r = el.getBoundingClientRect();
    const pad = 8;
    setRect({
      top: Math.max(6, r.top - pad),
      left: Math.max(6, r.left - pad),
      width: Math.min(window.innerWidth - 12, r.width + pad * 2),
      height: Math.min(window.innerHeight - 12, r.height + pad * 2),
    });
  }, [open, phase, currentStep]);

  // Track viewport resize in both phases
  useEffect(() => {
    if (!open) return;
    const onResize = () => {
      setViewport({ w: window.innerWidth, h: window.innerHeight });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [open]);

  // Scroll target into view whenever spotlight step changes, then measure
  useEffect(() => {
    if (!open || phase !== 'spotlight') {
      setRect(null);
      return;
    }
    if (currentStep?.targetSelector) {
      const nodes = Array.from(document.querySelectorAll(currentStep.targetSelector));
      const el = nodes.find((node) => {
        const r = node.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      });
      if (el) {
        const r = el.getBoundingClientRect();
        const outOfView = r.top < 72 || r.bottom > window.innerHeight - 250;
        if (outOfView) {
          el.scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth', block: 'center' });
        }
      }
    }

    measureCurrentTarget();
    const t1 = window.setTimeout(measureCurrentTarget, 180);
    const t2 = window.setTimeout(measureCurrentTarget, 420);

    const onResizeOrScroll = () => {
      setViewport({ w: window.innerWidth, h: window.innerHeight });
      measureCurrentTarget();
    };
    window.addEventListener('resize', onResizeOrScroll);
    window.addEventListener('scroll', onResizeOrScroll, true);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.removeEventListener('resize', onResizeOrScroll);
      window.removeEventListener('scroll', onResizeOrScroll, true);
    };
  }, [open, phase, safeIdx, currentStep, measureCurrentTarget, prefersReducedMotion]);

  // Keyboard navigation
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (phase === 'story') {
        if (e.key === 'ArrowRight') {
          if (storyIdx < storySlides.length - 1) setStoryIdx((i) => i + 1);
          else {
            setPhase('spotlight');
            setCurrentIdx(0);
          }
        } else if (e.key === 'ArrowLeft' && storyIdx > 0) {
          setStoryIdx((i) => i - 1);
        }
        return;
      }
      if (e.key === 'ArrowRight') {
        if (safeIdx < activeSteps.length - 1) setCurrentIdx((i) => i + 1);
        else onClose();
      } else if (e.key === 'ArrowLeft') {
        if (safeIdx > 0) setCurrentIdx((i) => i - 1);
        else {
          setPhase('story');
          setStoryIdx(storySlides.length - 1);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, phase, storyIdx, storySlides.length, safeIdx, activeSteps.length, onClose]);

  useEffect(() => {
    if (open) {
      setPhase('story');
      setStoryIdx(0);
      setCurrentIdx(0);
    }
  }, [open]);

  if (!open) return null;

  // PHASE 1: Clean, Responsive, Plain-English Intro Cards (No heavy mockups, always fits on screen)
  if (phase === 'story') {
    const slide = storySlides[storyIdx];
    const isFirstStory = storyIdx === 0;
    const isLastStory = storyIdx === storySlides.length - 1;

    return (
      <div
        className="fixed inset-0 z-[80] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]"
        role="dialog"
        aria-modal="true"
        aria-label="How ApexStudy AI helps you prepare for exams"
      >
        <motion.div
          initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.98, y: 8 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          className="w-full max-w-[440px] max-h-[min(560px,calc(100dvh-2rem))] rounded-2xl bg-[#0D0D0F] text-white border border-white/15 shadow-2xl flex flex-col overflow-hidden"
        >
          {/* Pinned Header: Progress Bars + Brand + Skip */}
          <div className="px-5 pt-5 pb-3 flex flex-col gap-3 shrink-0">
            <div className="flex items-center gap-1.5" aria-label={`Step ${storyIdx + 1} of ${storySlides.length}`}>
              {storySlides.map((s, idx) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setStoryIdx(idx)}
                  aria-label={`Go to step ${idx + 1}`}
                  className="flex-1 h-1.5 rounded-full overflow-hidden bg-white/15"
                >
                  <span
                    className={`block h-full rounded-full transition-all duration-200 ${
                      idx < storyIdx
                        ? 'w-full bg-white/80'
                        : idx === storyIdx
                          ? 'w-full bg-amber-400'
                          : 'w-0'
                    }`}
                  />
                </button>
              ))}
            </div>

            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <ApexEmblem className="w-6 h-6 shrink-0" decorative />
                <span className="font-label text-xs text-zinc-300">
                  How ApexStudy works · {slide.stepNumber}
                </span>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[36px] px-2.5 -mr-2 rounded-lg font-body text-xs text-zinc-400 hover:text-white active:bg-white/10 transition-colors"
              >
                {pendingDraftTitle ? 'Skip to my space' : 'Skip'}
              </button>
            </div>
          </div>

          {/* Scrollable Body (fits without scrolling on standard phones, gracefully scrolls on ultra-short viewports) */}
          <div className="px-5 py-2 flex-1 overflow-y-auto flex flex-col gap-4">
            {pendingDraftTitle && isFirstStory && (
              <div className="rounded-xl bg-white/[0.06] border border-amber-400/35 px-3.5 py-2.5 flex items-start gap-2.5">
                <span className="w-2 h-2 rounded-full bg-amber-400 mt-1.5 shrink-0" aria-hidden="true" />
                <p className="font-body text-xs text-zinc-200 leading-relaxed">
                  Before you launch <strong className="text-white font-semibold">{pendingDraftTitle}</strong>, take a quick 30-second tour so you get the most out of it.
                </p>
              </div>
            )}

            <AnimatePresence mode="wait">
              <motion.div
                key={slide.id}
                initial={prefersReducedMotion ? false : { opacity: 0, x: 10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={prefersReducedMotion ? undefined : { opacity: 0, x: -10 }}
                transition={{ duration: 0.14 }}
                className="flex flex-col gap-3 py-1"
              >
                <div className="flex items-center gap-3">
                  <ApexOwlAvatar
                    mood={
                      (storyIdx === 0
                        ? 'curious'
                        : storyIdx === 1
                          ? 'teaching'
                          : storyIdx === 2
                            ? 'focused'
                            : 'celebrating') as ApexOwlMood
                    }
                    size="md"
                  />
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-3 py-1 font-label text-[11px] text-zinc-200">
                    <span className="material-symbols-outlined text-[14px] text-amber-400" aria-hidden="true">
                      {slide.icon}
                    </span>
                    <span>ApexStudy AI</span>
                  </span>
                </div>

                <h2 className="font-headline text-xl sm:text-2xl font-bold text-white leading-snug tracking-tight">
                  {slide.title}
                </h2>

                <p className="font-body text-sm sm:text-[15px] text-zinc-200 leading-relaxed">
                  {slide.body}
                </p>

                <p className="font-body text-xs sm:text-sm text-zinc-400 border-l-2 border-amber-400/70 pl-3 py-0.5 leading-relaxed">
                  {slide.takeaway}
                </p>
              </motion.div>
            </AnimatePresence>
          </div>

          {/* Pinned Footer Navigation (Always clickable, never pushed off-screen) */}
          <div className="px-5 pt-3 pb-5 border-t border-white/10 flex items-center gap-2.5 shrink-0 bg-[#0D0D0F]">
            {!isFirstStory && (
              <button
                type="button"
                onClick={() => setStoryIdx((i) => Math.max(0, i - 1))}
                className="min-h-[46px] px-4 rounded-xl bg-white/10 text-white border border-white/15 font-label text-sm hover:bg-white/15 active:scale-[0.98] transition-all"
              >
                Back
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (isLastStory) {
                  setPhase('spotlight');
                  setCurrentIdx(0);
                } else {
                  setStoryIdx((i) => i + 1);
                }
              }}
              className="flex-1 min-h-[46px] px-4 rounded-xl bg-white text-zinc-950 font-label text-sm font-semibold hover:bg-zinc-100 active:scale-[0.98] transition-all inline-flex items-center justify-center gap-1.5"
            >
              <span>{isLastStory ? 'Show me around' : 'Next'}</span>
              <span aria-hidden="true">→</span>
            </button>
          </div>
        </motion.div>
      </div>
    );
  }

  // PHASE 2: Interactive Dashboard Spotlight Tour
  if (!currentStep) return null;

  const isMobile = viewport.w < 640;
  const cardWidth = Math.min(360, Math.max(268, viewport.w - 24));
  const centeredLeft = Math.max(12, Math.round((viewport.w - cardWidth) / 2));
  const estimatedCardHeight = 295;
  const isCenteredModal = !rect;

  let cardStyle: React.CSSProperties = { width: cardWidth };
  if (!isCenteredModal && isMobile) {
    const targetInBottomHalf = rect.top > viewport.h * 0.5;
    cardStyle = targetInBottomHalf
      ? {
          top: 14,
          left: centeredLeft,
          width: cardWidth,
        }
      : {
          bottom: 16,
          left: centeredLeft,
          width: cardWidth,
        };
  } else if (!isCenteredModal) {
    const spaceBelow = viewport.h - (rect.top + rect.height);
    const spaceAbove = rect.top;
    const idealLeft = Math.max(
      16,
      Math.min(viewport.w - cardWidth - 16, Math.round(rect.left + rect.width / 2 - cardWidth / 2))
    );

    if (spaceBelow >= estimatedCardHeight + 16) {
      cardStyle = {
        top: rect.top + rect.height + 14,
        left: idealLeft,
        width: cardWidth,
      };
    } else if (spaceAbove >= estimatedCardHeight + 16) {
      cardStyle = {
        top: Math.max(14, rect.top - estimatedCardHeight - 14),
        left: idealLeft,
        width: cardWidth,
      };
    } else if (rect.left + rect.width + cardWidth + 24 < viewport.w) {
      cardStyle = {
        top: Math.max(16, Math.min(viewport.h - estimatedCardHeight - 16, rect.top)),
        left: rect.left + rect.width + 16,
        width: cardWidth,
      };
    } else {
      cardStyle = {
        top: Math.max(16, Math.min(viewport.h - estimatedCardHeight - 16, rect.top)),
        left: Math.max(16, rect.left - cardWidth - 16),
        width: cardWidth,
      };
    }
  }

  const isFirst = safeIdx === 0;
  const isLast = safeIdx === activeSteps.length - 1;

  return (
    <div
      className="fixed inset-0 z-[80]"
      role="dialog"
      aria-modal="true"
      aria-label="ApexStudy AI guided tour"
    >
      {/* Dimmed Backdrop with Crisp Bright Spotlight Cutout */}
      <svg
        className="fixed inset-0 w-full h-full pointer-events-auto"
        onClick={(e) => e.stopPropagation()}
        aria-hidden="true"
      >
        <defs>
          <mask id="apex-spotlight-mask">
            <rect x="0" y="0" width="100%" height="100%" fill="white" />
            {rect && (
              <rect
                x={rect.left}
                y={rect.top}
                width={rect.width}
                height={rect.height}
                rx="16"
                ry="16"
                fill="black"
              />
            )}
          </mask>
        </defs>
        <rect
          x="0"
          y="0"
          width="100%"
          height="100%"
          fill="rgba(0, 0, 0, 0.78)"
          mask="url(#apex-spotlight-mask)"
        />
      </svg>

      {/* Crisp Luminous Spotlight Border Ring */}
      {rect && (
        <motion.div
          aria-hidden="true"
          initial={false}
          animate={{
            top: rect.top,
            left: rect.left,
            width: rect.width,
            height: rect.height,
          }}
          transition={{ type: 'spring', stiffness: 320, damping: 32 }}
          className="fixed pointer-events-none rounded-2xl ring-2 ring-white/95 shadow-[0_0_0_4px_rgba(255,255,255,0.28)]"
        />
      )}

      {/* Sleek Floating Explanation Card (Pure Black & White) */}
      <div
        className={
          isCenteredModal
            ? 'fixed inset-0 z-[85] flex items-center justify-center p-3 pointer-events-none'
            : 'contents'
        }
      >
        <AnimatePresence mode="wait">
          <motion.div
            key={currentStep.id}
            initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.97, y: 6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={prefersReducedMotion ? undefined : { opacity: 0, scale: 0.97 }}
            transition={{ duration: 0.15, ease: [0.16, 1, 0.3, 1] }}
            style={cardStyle}
            className={`${
              isCenteredModal ? 'relative pointer-events-auto' : 'fixed z-[85]'
            } max-w-[calc(100vw-24px)] max-h-[calc(100dvh-28px)] overflow-y-auto rounded-2xl bg-[#0D0D0F] text-white border border-white/15 shadow-2xl p-4 flex flex-col gap-3`}
          >
            {/* Top Row: Step Progress Dots + Skip Tour */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5" aria-label={`Step ${safeIdx + 1} of ${activeSteps.length}`}>
                {activeSteps.map((s, i) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setCurrentIdx(i)}
                    aria-label={`Jump to step ${i + 1}`}
                    className={`h-2 rounded-full transition-all ${
                      i === safeIdx
                        ? 'w-5 bg-amber-400'
                        : i < safeIdx
                          ? 'w-2 bg-white/75'
                          : 'w-2 bg-white/25'
                    }`}
                  />
                ))}
              </div>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[32px] font-body text-xs text-zinc-400 hover:text-white transition-colors px-2 py-1"
              >
                {pendingDraftTitle ? 'Open my space' : 'Skip tour'}
              </button>
            </div>

            {/* Compact Crisp White Visual Illustration */}
            <div className="w-full rounded-xl bg-white p-2.5 flex items-center justify-center overflow-hidden">
              <TourIllustration kind={currentStep.illustration} />
            </div>

            {/* Plain-English Title & Explanation with Owl Tour Guide */}
            <div className="flex items-start gap-2.5">
              <ApexOwlAvatar
                mood={isLast ? 'celebrating' : safeIdx === 0 ? 'curious' : 'teaching'}
                size="sm"
                decorative
                className="mt-0.5"
              />
              <div className="flex flex-col gap-1 min-w-0">
                <h2 className="font-headline text-base font-bold text-white leading-snug">
                  {currentStep.title}
                </h2>
                <p className="font-body text-xs sm:text-sm text-zinc-300 leading-relaxed">
                  {currentStep.body}
                </p>
              </div>
            </div>

            {/* Action Buttons Row */}
            <div className="flex items-center gap-2 pt-0.5">
              {currentStep.tryActionView && onNavigateAndClose ? (
                <>
                  <button
                    type="button"
                    onClick={() => onNavigateAndClose(currentStep.tryActionView!)}
                    className="flex-1 min-h-[44px] rounded-xl bg-white text-zinc-950 font-label text-sm font-semibold hover:bg-zinc-100 active:scale-[0.98] transition-all"
                  >
                    {currentStep.tryActionLabel || 'Try it'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (isLast) onClose();
                      else setCurrentIdx((i) => i + 1);
                    }}
                    className="flex-1 min-h-[44px] rounded-xl bg-white/10 text-white border border-white/15 font-label text-sm hover:bg-white/15 active:scale-[0.98] transition-all"
                  >
                    {isLast ? (pendingDraftTitle ? 'Review my space' : 'Finish') : 'Next'}
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      if (isFirst) {
                        setPhase('story');
                        setStoryIdx(storySlides.length - 1);
                      } else {
                        setCurrentIdx((i) => Math.max(0, i - 1));
                      }
                    }}
                    className="min-h-[44px] px-4 rounded-xl bg-white/10 text-white border border-white/15 font-label text-sm hover:bg-white/15 active:scale-[0.98] transition-all"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (isLast) onClose();
                      else setCurrentIdx((i) => i + 1);
                    }}
                    className="flex-1 min-h-[44px] rounded-xl bg-white text-zinc-950 font-label text-sm font-semibold hover:bg-zinc-100 active:scale-[0.98] transition-all"
                  >
                    {isLast
                      ? pendingDraftTitle
                        ? 'Open my Study Space →'
                        : "Let's start studying!"
                      : 'Next'}
                  </button>
                </>
              )}
            </div>
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}
