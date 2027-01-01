import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { AppView } from '../types';
import { ApexEmblem } from './ApexBrandLogo';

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
  eyebrow: string;
  title: string;
  body: string;
  highlight: string;
}

function StoryVisual({ kind, schoolShort }: { kind: StorySlide['id']; schoolShort: string }) {
  if (kind === 'outline') {
    return (
      <div className="w-full rounded-xl bg-zinc-950 border border-white/10 p-3.5 text-left flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-zinc-400">
          <span>COURSE OUTLINE · AUTO-BUILT</span>
          <span className="text-amber-400 font-semibold">3/5 mastered</span>
        </div>
        <div className="flex flex-col gap-1.5">
          {[
            { num: '01', name: 'Foundations & Core Definitions', done: true },
            { num: '02', name: 'Worked Derivations & Visual Slides', done: true },
            { num: '03', name: 'Lecturer Focus & Exam Traps', active: true },
          ].map((row) => (
            <div
              key={row.num}
              className={`rounded-lg px-2.5 py-2 flex items-center justify-between gap-2 border ${
                row.active
                  ? 'bg-white text-zinc-950 border-white'
                  : 'bg-white/[0.04] text-zinc-200 border-white/10'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className={`font-mono text-[10px] font-bold ${row.active ? 'text-zinc-600' : 'text-zinc-500'}`}>
                  {row.num}
                </span>
                <span className="text-xs font-medium truncate">{row.name}</span>
              </div>
              {row.done ? (
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/10 text-zinc-200 shrink-0">
                  Mastered ✓
                </span>
              ) : (
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-zinc-950 text-white shrink-0">
                  Teaching now
                </span>
              )}
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (kind === 'lecturer') {
    return (
      <div className="w-full rounded-xl bg-zinc-950 border border-white/10 p-3.5 text-left flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-zinc-400">
          <span className="truncate">PATTERN ENGINE · {schoolShort.toUpperCase()}</span>
          <span className="text-amber-400 font-semibold shrink-0">High Match</span>
        </div>
        <div className="rounded-lg bg-white/[0.04] border border-white/10 p-2.5 flex flex-col gap-1.5">
          <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
            <span className="material-symbols-outlined text-[14px] text-amber-400" aria-hidden="true">
              tune
            </span>
            <span>Lecturer &amp; Past-Question Signal</span>
          </div>
          <p className="text-xs text-zinc-200 leading-snug">
            &ldquo;Tests 3NF proofs in Q2 every year and awards marks for showing functional dependencies step by step.&rdquo;
          </p>
        </div>
        <div className="grid grid-cols-2 gap-1.5 text-[11px]">
          <div className="rounded-lg bg-white text-zinc-950 px-2.5 py-1.5 font-medium">
            Teaches what lecturer grades
          </div>
          <div className="rounded-lg bg-white/[0.06] border border-white/10 text-zinc-200 px-2.5 py-1.5">
            Similar past-style drills
          </div>
        </div>
      </div>
    );
  }

  if (kind === 'theory') {
    return (
      <div className="w-full rounded-xl bg-zinc-950 border border-white/10 p-3.5 text-left flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-mono text-zinc-400">WRITTEN THEORY CHECK</span>
          <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-white text-zinc-950">
            7 / 10 Marks
          </span>
        </div>
        <div className="rounded-lg bg-white/[0.04] border border-white/10 px-2.5 py-2 text-[11px] text-zinc-300 leading-snug">
          <span className="text-white font-semibold">Thought-process advice:</span> Good intuition on partial dependencies—state the candidate key first to earn the final 3 marks.
        </div>
        <div className="rounded-lg bg-white text-zinc-950 px-2.5 py-2 text-[11px] leading-snug">
          <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-500 block mb-0.5">
            Full-Marks Model Answer
          </span>
          <span className="font-medium">
            1. Identify composite key (A,B). 2. Split non-prime attribute C that depends only on A...
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full rounded-xl bg-zinc-950 border border-white/10 p-3.5 text-left flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-zinc-400">
        <span>AI TARGETED PRACTICE</span>
        <span className="text-amber-400 font-semibold">Exam Ready →</span>
      </div>
      <div className="grid grid-cols-3 gap-1.5 text-center">
        {[
          { step: '1. Missed Qs', detail: '2 weak concepts' },
          { step: '2. Re-teach', detail: 'Plain-English fix' },
          { step: '3. Re-test', detail: '100% cleared ✓' },
        ].map((item, idx) => (
          <div
            key={item.step}
            className={`rounded-lg px-2 py-2 border ${
              idx === 2
                ? 'bg-white text-zinc-950 border-white'
                : 'bg-white/[0.04] text-zinc-200 border-white/10'
            }`}
          >
            <div className="font-mono text-[10px] font-bold">{item.step}</div>
            <div className={`text-[10px] mt-0.5 ${idx === 2 ? 'text-zinc-600' : 'text-zinc-400'}`}>
              {item.detail}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function TourIllustration({ kind }: { kind: SpotlightTourStep['illustration'] }) {
  switch (kind) {
    case 'pdf_to_notes':
      return (
        <svg viewBox="0 0 260 96" className="w-full h-24" aria-hidden="true">
          <rect x="28" y="16" width="52" height="64" rx="8" fill="#F4F4F5" stroke="#09090B" strokeWidth="2" />
          <line x1="38" y1="34" x2="70" y2="34" stroke="#09090B" strokeWidth="2.2" strokeLinecap="round" />
          <line x1="38" y1="46" x2="66" y2="46" stroke="#09090B" strokeWidth="2.2" strokeLinecap="round" />
          <line x1="38" y1="58" x2="58" y2="58" stroke="#09090B" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M92 50 C114 32, 134 66, 160 48" fill="none" stroke="#09090B" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M154 42 L162 48 L154 54" fill="none" stroke="#09090B" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="172" y="16" width="60" height="64" rx="8" fill="#FFFFFF" stroke="#09090B" strokeWidth="2" />
          <circle cx="185" cy="34" r="3" fill="#09090B" />
          <line x1="194" y1="34" x2="220" y2="34" stroke="#09090B" strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="185" cy="48" r="3" fill="#09090B" />
          <line x1="194" y1="48" x2="216" y2="48" stroke="#09090B" strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="185" cy="62" r="3" fill="#F59E0B" />
          <line x1="194" y1="62" x2="218" y2="62" stroke="#09090B" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );

    case 'flashcards':
      return (
        <svg viewBox="0 0 260 96" className="w-full h-24" aria-hidden="true">
          <g transform="rotate(-12 104 54)">
            <rect x="74" y="20" width="54" height="60" rx="8" fill="#E4E4E7" stroke="#09090B" strokeWidth="2" />
            <line x1="86" y1="44" x2="116" y2="44" stroke="#09090B" strokeWidth="2" strokeLinecap="round" />
          </g>
          <g transform="rotate(12 156 54)">
            <rect x="132" y="20" width="54" height="60" rx="8" fill="#F4F4F5" stroke="#09090B" strokeWidth="2" />
            <line x1="144" y1="44" x2="174" y2="44" stroke="#09090B" strokeWidth="2" strokeLinecap="round" />
          </g>
          <rect x="103" y="14" width="54" height="64" rx="8" fill="#FFFFFF" stroke="#09090B" strokeWidth="2.2" />
          <line x1="115" y1="36" x2="145" y2="36" stroke="#09090B" strokeWidth="2.2" strokeLinecap="round" />
          <line x1="120" y1="49" x2="140" y2="49" stroke="#F59E0B" strokeWidth="2.4" strokeLinecap="round" />
          <line x1="115" y1="62" x2="145" y2="62" stroke="#09090B" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );

    case 'xp_guide':
      return (
        <div className="w-full py-1 px-1 grid grid-cols-2 gap-1.5 text-left text-[11px] text-zinc-900">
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
        <svg viewBox="0 0 260 96" className="w-full h-24" aria-hidden="true">
          <rect x="44" y="48" width="48" height="36" rx="6" fill="#E4E4E7" stroke="#09090B" strokeWidth="2" />
          <text x="68" y="71" textAnchor="middle" fontSize="14" fontWeight="700" fill="#09090B">2</text>
          <rect x="106" y="28" width="48" height="56" rx="6" fill="#FDE68A" stroke="#09090B" strokeWidth="2.2" />
          <text x="130" y="61" textAnchor="middle" fontSize="16" fontWeight="800" fill="#09090B">1</text>
          <path d="M118 22 L123 12 L130 18 L137 12 L142 22 Z" fill="#F59E0B" stroke="#09090B" strokeWidth="1.6" strokeLinejoin="round" />
          <rect x="168" y="56" width="48" height="28" rx="6" fill="#F4F4F5" stroke="#09090B" strokeWidth="2" />
          <text x="192" y="75" textAnchor="middle" fontSize="14" fontWeight="700" fill="#09090B">3</text>
        </svg>
      );

    case 'daily_streak':
      return (
        <svg viewBox="0 0 260 96" className="w-full h-24" aria-hidden="true">
          <circle cx="130" cy="48" r="34" fill="#FEF3C7" stroke="#09090B" strokeWidth="2" />
          <path
            d="M130 22 C142 36, 150 45, 146 58 C143 68, 136 72, 130 72 C121 72, 114 65, 114 55 C114 46, 120 40, 123 34 C124 39, 127 42, 129 42 C127 34, 128 27, 130 22 Z"
            fill="#F59E0B"
            stroke="#09090B"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <circle cx="72" cy="48" r="9" fill="#F4F4F5" stroke="#09090B" strokeWidth="1.8" />
          <path d="M68 48 L71 51 L76 45" fill="none" stroke="#09090B" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="188" cy="48" r="9" fill="#FEF3C7" stroke="#09090B" strokeWidth="1.8" />
          <path d="M184 48 L187 51 L192 45" fill="none" stroke="#D97706" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case 'notifications':
      return (
        <svg viewBox="0 0 260 96" className="w-full h-24" aria-hidden="true">
          <rect x="46" y="20" width="168" height="56" rx="12" fill="#FFFFFF" stroke="#09090B" strokeWidth="2" />
          <circle cx="74" cy="48" r="14" fill="#F4F4F5" stroke="#09090B" strokeWidth="1.8" />
          <text x="74" y="53" textAnchor="middle" fontSize="14">🔔</text>
          <line x1="98" y1="40" x2="192" y2="40" stroke="#09090B" strokeWidth="2.4" strokeLinecap="round" />
          <line x1="98" y1="54" x2="168" y2="54" stroke="#71717A" strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="206" cy="24" r="9" fill="#09090B" stroke="#FFFFFF" strokeWidth="2" />
          <text x="206" y="28" textAnchor="middle" fontSize="10" fontWeight="700" fill="#FFFFFF">2</text>
        </svg>
      );

    case 'study_spaces':
      return (
        <svg viewBox="0 0 260 96" className="w-full h-24" aria-hidden="true">
          <rect x="34" y="22" width="58" height="52" rx="8" fill="#F4F4F5" stroke="#18181B" strokeWidth="2" />
          <rect x="101" y="16" width="58" height="64" rx="8" fill="#FFFFFF" stroke="#09090B" strokeWidth="2.2" />
          <rect x="168" y="22" width="58" height="52" rx="8" fill="#F4F4F5" stroke="#18181B" strokeWidth="2" />
          <line x1="112" y1="36" x2="148" y2="36" stroke="#09090B" strokeWidth="2.4" strokeLinecap="round" />
          <line x1="112" y1="48" x2="144" y2="48" stroke="#52525B" strokeWidth="2" strokeLinecap="round" />
          <line x1="112" y1="60" x2="136" y2="60" stroke="#52525B" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );

    case 'explore':
      return (
        <svg viewBox="0 0 260 96" className="w-full h-24" aria-hidden="true">
          <circle cx="122" cy="46" r="24" fill="#F4F4F5" stroke="#09090B" strokeWidth="2.2" />
          <line x1="139" y1="63" x2="158" y2="80" stroke="#09090B" strokeWidth="3.2" strokeLinecap="round" />
          <path d="M114 46 L120 52 L132 39" fill="none" stroke="#09090B" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    default:
      return (
        <svg viewBox="0 0 260 96" className="w-full h-24" aria-hidden="true">
          <rect x="102" y="20" width="56" height="56" rx="14" fill="#09090B" />
          <path d="M130 31 L147 64 H138.2 L130 47.2 L121.8 64 H113 L130 31 Z" fill="#FFFFFF" />
          <path d="M125.4 58.5 H134.6 L132.3 53.6 H127.7 L125.4 58.5 Z" fill="#FFFFFF" />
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
        eyebrow: '01 · STEP-BY-STEP MASTERY',
        title: 'Turns your course material into a step-by-step syllabus',
        body: 'Upload handouts, slides, or just type a course title. ApexStudy builds an ordered outline and teaches every topic with clear slides, voice, and follow-up chat until it truly clicks.',
        highlight: 'No walls of text—you move topic by topic until you master the course.',
      },
      {
        id: 'lecturer',
        eyebrow: '02 · BUILT FOR YOUR LECTURER & SCHOOL',
        title: 'Spots patterns from your past questions and lecturer focus',
        body: `Add past papers or tell ApexStudy what your lecturer at ${schoolShort} emphasizes. It learns their testing patterns, teaches what actually comes out, and drills similar questions.`,
        highlight: 'Personalized to how your exact course is taught and graded.',
      },
      {
        id: 'theory',
        eyebrow: '03 · THOUGHT-PROCESS THEORY GRADING',
        title: 'Grades your reasoning, advises you, and gives a model answer',
        body: 'When you write an answer during lessons or exams, ApexStudy analyzes your thought process—awarding fair partial marks, explaining what was missing, and showing a full-marks model answer.',
        highlight: 'You learn how examiners award marks, not just whether you got it right.',
      },
      {
        id: 'targeted',
        eyebrow: '04 · EXAM-READY GUARANTEE',
        title: 'AI Targeted Practice drills every concept you missed',
        body: 'After any practice exam, ApexStudy pulls the exact topics you failed into a focused revision plan—re-teaching the core rule and re-testing you with fresh questions until you are exam ready.',
        highlight: 'Next: a quick 30-second tour of where everything lives on your dashboard.',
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
        body: 'Upload any lecture PDF, slide, or past question here. ApexStudy turns it into step-by-step lessons and practice exams.',
        illustration: 'pdf_to_notes',
        tryActionLabel: pendingDraftTitle ? 'Open my saved space' : 'Try it',
        tryActionView: 'create-workspace',
      },
      {
        id: 'study-spaces',
        targetSelector: '[data-tour="study-spaces"]',
        title: 'All your courses in one place',
        body: 'Every course you open or upload stays right here with your AI tutor chats, topic progress, and past-question practice.',
        illustration: 'study_spaces',
      },
      {
        id: 'daily-streak',
        targetSelector: '[data-tour="daily-goal"]',
        title: 'Your daily goal & streak 🔥',
        body: 'Just 10–20 minutes a day fills your ring and grows your streak. You also get 1 free Streak Freeze every week!',
        illustration: 'daily_streak',
      },
      {
        id: 'xp-how-it-works',
        targetSelector: '[data-tour="xp-card"]',
        title: 'How you earn XP ⚡',
        body: 'Every study win gives you XP that boosts your level and pushes you up your school rankings all week long.',
        illustration: 'xp_guide',
      },
      {
        id: 'flashcards',
        targetSelector: '[data-tour="flashcards-area"]',
        title: 'Never forget what you read',
        body: 'ApexStudy builds smart flashcards from your notes and questions you miss in practice exams so key facts stick.',
        illustration: 'flashcards',
      },
      {
        id: 'rankings-pro',
        targetSelector: '[data-tour="nav-rankings"]',
        title: 'Top 3 in your school win FREE Pro 🏆',
        body: `Everyone registered at ${schoolShort} appears on the weekly board. Finish in the Top 3 by Monday and automatically get 3 FREE days of ApexStudy Pro!`,
        illustration: 'leaderboard_pro',
        tryActionLabel: 'See Rankings',
        tryActionView: 'leaderboard',
      },
      {
        id: 'notifications',
        targetSelector: '[data-tour="notifications-bell"]',
        title: 'Friendly rank & streak alerts 🔔',
        body: 'Tap the bell anytime to see when someone passes you on the board, when your streak needs saving, or when you unlock free Pro.',
        illustration: 'notifications',
      },
      {
        id: 'explore',
        targetSelector: '[data-tour="courses-section"]',
        title: isFirstYear ? 'Ready-made 100-level courses 📚' : 'Courses for your level 📚',
        body: isFirstYear
          ? 'Jump straight into ready-made 100L courses loaded with notes and past questions — or upload your own handouts anytime.'
          : 'Upload your handouts or past questions anytime, or request ready-made courses for your department right here.',
        illustration: 'explore',
      },
    ],
    [isFirstYear, pendingDraftTitle, schoolShort]
  );

  // Filter steps so only steps with no selector OR a currently rendered, visible target element are included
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

  // Scroll target smoothly into view whenever spotlight step changes, then measure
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
        const outOfView = r.top < 76 || r.bottom > window.innerHeight - 240;
        if (outOfView) {
          el.scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth', block: 'center' });
        }
      }
    }

    measureCurrentTarget();
    const t1 = window.setTimeout(measureCurrentTarget, 220);
    const t2 = window.setTimeout(measureCurrentTarget, 480);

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

  // Keyboard navigation across both story cards and spotlight steps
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

  // PHASE 1: Pre-Tour Visual Story Cards ("How ApexStudy makes you exam ready")
  if (phase === 'story') {
    const slide = storySlides[storyIdx];
    const isFirstStory = storyIdx === 0;
    const isLastStory = storyIdx === storySlides.length - 1;

    return (
      <div
        className="fixed inset-0 z-[80] bg-black/82 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
        role="dialog"
        aria-modal="true"
        aria-label="How ApexStudy AI makes you exam ready"
      >
        <motion.div
          initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.97, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="w-full max-w-[460px] max-h-[calc(100dvh-28px)] overflow-y-auto rounded-2xl bg-[#0D0D0F] text-white border border-white/15 shadow-2xl p-4 sm:p-6 flex flex-col gap-4"
        >
          {/* Segmented Story Progress Bars */}
          <div className="flex items-center gap-1.5" aria-label={`Story card ${storyIdx + 1} of ${storySlides.length}`}>
            {storySlides.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setStoryIdx(idx)}
                aria-label={`View card ${idx + 1}`}
                className="flex-1 h-1.5 rounded-full overflow-hidden bg-white/15 transition-colors"
              >
                <span
                  className={`block h-full rounded-full transition-all duration-300 ${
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

          {/* Header Row: Brand + Skip */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ApexEmblem className="w-6 h-6" decorative />
              <span className="font-label text-xs text-zinc-300 tracking-wide">
                Before you start studying
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="font-body text-xs text-zinc-400 hover:text-white transition-colors px-2 py-1"
            >
              {pendingDraftTitle ? 'Skip to my space' : 'Skip tour'}
            </button>
          </div>

          {/* Saved Draft Callout when user started a Study Space on the Landing Page */}
          {pendingDraftTitle && (
            <div className="rounded-xl bg-white/[0.06] border border-amber-400/35 px-3 py-2.5 flex items-start gap-2.5">
              <span className="w-2 h-2 rounded-full bg-amber-400 mt-1.5 shrink-0" aria-hidden="true" />
              <p className="font-body text-xs text-zinc-200 leading-relaxed">
                Your Study Space for <strong className="text-white font-semibold">{pendingDraftTitle}</strong> is saved. Take this quick 60-second tour first, then we&apos;ll open it pre-filled and ready to launch.
              </p>
            </div>
          )}

          {/* Animated Story Content */}
          <AnimatePresence mode="wait">
            <motion.div
              key={slide.id}
              initial={prefersReducedMotion ? false : { opacity: 0, x: 12 }}
              animate={{ opacity: 1, x: 0 }}
              exit={prefersReducedMotion ? undefined : { opacity: 0, x: -12 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="flex flex-col gap-3.5"
            >
              <StoryVisual kind={slide.id} schoolShort={schoolShort} />

              <div className="flex flex-col gap-1.5">
                <span className="font-mono text-[11px] uppercase tracking-wider text-amber-400">
                  {slide.eyebrow}
                </span>
                <h2 className="font-headline text-lg sm:text-xl font-bold text-white leading-snug">
                  {slide.title}
                </h2>
                <p className="font-body text-xs sm:text-sm text-zinc-300 leading-relaxed">
                  {slide.body}
                </p>
                <p className="font-body text-xs text-zinc-400 border-l-2 border-white/25 pl-2.5 mt-0.5">
                  {slide.highlight}
                </p>
              </div>
            </motion.div>
          </AnimatePresence>

          {/* Footer Navigation */}
          <div className="flex items-center gap-2.5 pt-1">
            {!isFirstStory && (
              <button
                type="button"
                onClick={() => setStoryIdx((i) => Math.max(0, i - 1))}
                className="min-h-[44px] px-4 rounded-xl bg-white/10 text-white border border-white/15 font-label text-sm hover:bg-white/15 transition-colors"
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
              className="flex-1 min-h-[44px] px-4 rounded-xl bg-white text-zinc-950 font-label text-sm font-semibold hover:bg-zinc-100 transition-colors inline-flex items-center justify-center gap-1.5"
            >
              <span>{isLastStory ? 'Take 30-sec dashboard tour' : 'Next'}</span>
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
  const cardWidth = Math.min(368, Math.max(260, viewport.w - 24));
  const centeredLeft = Math.max(12, Math.round((viewport.w - cardWidth) / 2));
  const estimatedCardHeight = 330;
  const isCenteredModal = !rect;

  let cardStyle: React.CSSProperties = { width: cardWidth };
  if (!isCenteredModal && isMobile) {
    const targetInBottomHalf = rect.top > viewport.h * 0.52;
    cardStyle = targetInBottomHalf
      ? {
          top: 16,
          left: centeredLeft,
          width: cardWidth,
        }
      : {
          bottom: 18,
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
            initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={prefersReducedMotion ? undefined : { opacity: 0, scale: 0.96 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            style={cardStyle}
            className={`${
              isCenteredModal ? 'relative pointer-events-auto' : 'fixed z-[85]'
            } max-w-[calc(100vw-24px)] max-h-[calc(100dvh-32px)] overflow-y-auto rounded-2xl bg-[#0D0D0F] text-white border border-white/15 shadow-2xl p-4 sm:p-5 flex flex-col gap-3.5`}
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
                className="font-body text-xs text-zinc-400 hover:text-white transition-colors px-1.5 py-0.5"
              >
                {pendingDraftTitle ? 'Open my space' : 'Skip tour'}
              </button>
            </div>

            {/* Crisp White Visual Illustration Header Card */}
            <div className="w-full rounded-xl bg-white p-3 flex items-center justify-center overflow-hidden">
              <TourIllustration kind={currentStep.illustration} />
            </div>

            {/* Plain-English Title & Explanation */}
            <div className="flex flex-col gap-1">
              <h2 className="font-headline text-base sm:text-lg font-bold text-white leading-snug">
                {currentStep.title}
              </h2>
              <p className="font-body text-xs sm:text-sm text-zinc-300 leading-relaxed">
                {currentStep.body}
              </p>
            </div>

            {/* Action Buttons Row */}
            <div className="flex items-center gap-2.5 pt-0.5">
              {currentStep.tryActionView && onNavigateAndClose ? (
                <>
                  <button
                    type="button"
                    onClick={() => onNavigateAndClose(currentStep.tryActionView!)}
                    className="flex-1 min-h-[42px] rounded-xl bg-white text-zinc-950 font-label text-sm font-semibold hover:bg-zinc-100 transition-colors"
                  >
                    {currentStep.tryActionLabel || 'Try it'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (isLast) onClose();
                      else setCurrentIdx((i) => i + 1);
                    }}
                    className="flex-1 min-h-[42px] rounded-xl bg-white/10 text-white border border-white/15 font-label text-sm hover:bg-white/15 transition-colors"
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
                    className="min-h-[42px] px-4 rounded-xl bg-white/10 text-white border border-white/15 font-label text-sm hover:bg-white/15 transition-colors"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (isLast) onClose();
                      else setCurrentIdx((i) => i + 1);
                    }}
                    className="flex-1 min-h-[42px] rounded-xl bg-white text-zinc-950 font-label text-sm font-semibold hover:bg-zinc-100 transition-colors"
                  >
                    {isLast
                      ? pendingDraftTitle
                        ? 'Open my Study Space →'
                        : "Let's start studying! 🚀"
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
