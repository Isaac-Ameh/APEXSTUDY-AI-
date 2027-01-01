import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { AppView } from '../types';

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
  onClose: () => void;
  onNavigateAndClose?: (view: AppView) => void;
}

interface TargetRect {
  top: number;
  left: number;
  width: number;
  height: number;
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
  onClose,
  onNavigateAndClose,
}: SpotlightTourOverlayProps) {
  const prefersReducedMotion = useReducedMotion();
  const [currentIdx, setCurrentIdx] = useState(0);
  const [rect, setRect] = useState<TargetRect | null>(null);
  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1024,
    h: typeof window !== 'undefined' ? window.innerHeight : 768,
  }));

  const schoolShort = institution && institution !== 'University' ? institution : 'your school';

  const allSteps = useMemo<SpotlightTourStep[]>(
    () => [
      {
        id: 'welcome',
        title: 'Quick 1-minute tour of ApexStudy AI 👋',
        body: 'Let us walk you around your new study hub so you know where everything lives and how to earn free Pro every week.',
        illustration: 'welcome',
      },
      {
        id: 'add-course',
        targetSelector: '[data-tour="new-space"]',
        title: 'Create your first Study Space',
        body: 'Upload any lecture PDF, slide, or past question here. ApexStudy turns it into easy step-by-step lessons and practice exams.',
        illustration: 'pdf_to_notes',
        tryActionLabel: 'Try it',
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
    [isFirstYear, schoolShort]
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
    if (!open || !currentStep?.targetSelector) {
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
  }, [open, currentStep]);

  // Scroll target smoothly into view whenever step changes, then measure
  useEffect(() => {
    if (!open) return;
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
  }, [open, safeIdx, currentStep, measureCurrentTarget, prefersReducedMotion]);

  // Keyboard navigation (Escape / ArrowLeft / ArrowRight)
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowRight') {
        if (safeIdx < activeSteps.length - 1) setCurrentIdx((i) => i + 1);
        else onClose();
      } else if (e.key === 'ArrowLeft' && safeIdx > 0) {
        setCurrentIdx((i) => i - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, safeIdx, activeSteps.length, onClose]);

  useEffect(() => {
    if (open) setCurrentIdx(0);
  }, [open]);

  if (!open || !currentStep) return null;

  const isMobile = viewport.w < 640;
  const cardWidth = Math.min(368, Math.max(260, viewport.w - 24));
  const centeredLeft = Math.max(12, Math.round((viewport.w - cardWidth) / 2));
  const estimatedCardHeight = 330;
  const isCenteredModal = !rect;

  let cardStyle: React.CSSProperties = { width: cardWidth };
  if (!isCenteredModal && isMobile) {
    // On mobile screens, dock horizontally centered using explicit numeric `left`
    // (never CSS transform translateX(-50%), which Framer Motion overwrites on animation)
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
    // Smart desktop positioning near the highlighted cutout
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
              Skip tour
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
                  {isLast ? 'Finish' : isFirst ? 'Start tour' : 'Next'}
                </button>
              </>
            ) : (
              <>
                {!isFirst && (
                  <button
                    type="button"
                    onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                    className="min-h-[42px] px-4 rounded-xl bg-white/10 text-white border border-white/15 font-label text-sm hover:bg-white/15 transition-colors"
                  >
                    Back
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (isLast) onClose();
                    else setCurrentIdx((i) => i + 1);
                  }}
                  className="flex-1 min-h-[42px] rounded-xl bg-white text-zinc-950 font-label text-sm font-semibold hover:bg-zinc-100 transition-colors"
                >
                  {isFirst ? 'Show me around →' : isLast ? "Let's start studying! 🚀" : 'Next'}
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
