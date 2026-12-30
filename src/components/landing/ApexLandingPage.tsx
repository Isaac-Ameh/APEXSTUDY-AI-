import { type ReactNode, useEffect, useRef, useState } from 'react';
import {
  AnimatePresence,
  motion,
  useInView,
  useMotionValueEvent,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
} from 'motion/react';
import heroAtmosphereBg from '../../assets/images/hero_apex_atmosphere_1798608588896.jpg';
import { ApexBrandLogo, APEXSTUDY_SUPPORT_WHATSAPP_URL } from '../ApexBrandLogo';
import { useThemeSync } from '../../lib/theme';
import {
  EditorialFacultyPreview,
  EditorialMultimodalPreview,
  RealScreenshotStage,
  SCREENSHOT_CREATE_SPACE,
  SCREENSHOT_HOME_DASHBOARD,
  SCREENSHOT_TARGETED_REVISION,
  SCREENSHOT_TIMED_EXAM,
  AtmosphericBackdrop,
  InteractiveDarkAtmosphere,
  VisualSlidesLivePreview,
} from './LandingShowcaseVisuals';

export interface ApexLandingPageProps {
  invitedBy: { name: string; partnerType: 'ambassador' | 'tutorial' } | null;
  onStartSignUp: () => void;
  onStartSignIn: () => void;
}

const NAV_LINKS = [
  { label: 'How it works', href: '#how-it-works' },
  { label: 'Walkthrough', href: '#showcase' },
  { label: 'Pricing', href: '#pricing' },
  { label: 'FAQ', href: '#faq' },
];

const WORKFLOW_STEPS = [
  {
    number: '01',
    title: 'Build a Study Space in 30 seconds',
    description:
      'Upload lecture PDFs, Word notes, slides, or past questions—or just type a course title like Financial Accounting or Database Systems. ApexStudy structures a clean topic outline automatically.',
    detail: 'Works with or without uploaded notes · Objective, Theory, or Both',
  },
  {
    number: '02',
    title: 'Master every topic with Visual Slides & AI Tutoring',
    description:
      'Step through plain-English explanations, worked formulas, SQL traces, case briefs, and quick checks without drowning in walls of text. Listen with audio or ask follow-up questions anytime.',
    detail: 'Built-in visual concept maps · Slide-by-slide pacing',
  },
  {
    number: '03',
    title: 'Sit timed exams and close every single gap',
    description:
      'Practice with realistic 15–60 question CBT and theory exams that avoid repetitive stems, then jump straight into Targeted Revision to drill the exact concepts that tripped you up.',
    detail: 'Auto-saved timer · Question navigator · Instant diagnostic table',
  },
];

type ShowcaseChapterId = 'spaces' | 'slides' | 'exam' | 'revision';

const SHOWCASE_CHAPTERS: Array<{
  id: ShowcaseChapterId;
  number: string;
  label: string;
  headline: string;
  summary: string;
  points: string[];
}> = [
  {
    id: 'spaces',
    number: '01',
    label: 'Study Spaces',
    headline: 'Every course organized into one calm workspace',
    summary:
      'Choose how you will be tested—Objective + Theory, fast CBT MCQs, or full written proofs—and let ApexStudy turn messy handouts into an ordered study syllabus.',
    points: [
      'Supports PDFs, DOCX, PPTX slides, or course-title-only setup',
      'Ready-made 100-level courses included from day one',
      'Resume any topic right where you stopped across devices',
    ],
  },
  {
    id: 'slides',
    number: '02',
    label: 'Visual Slides & Tutor',
    headline: 'Bite-sized visual lessons that actually stick',
    summary:
      'Move smoothly between guided visual slides, step-by-step chat explanations, audio read-aloud, and quick understanding checks.',
    points: [
      'Plain-English analogies paired with formal exam definitions',
      'Clean math rendering, code traces, and structured tables',
      'Ask follow-up questions by text, voice, or notebook photo',
    ],
  },
  {
    id: 'exam',
    number: '03',
    label: 'Timed CBT & Theory',
    headline: 'Realistic exam pressure without repetitive questions',
    summary:
      'Sit full 40–60 question objective papers or structured theory exams with autosave, question flagging, a live countdown timer, and strict cross-batch deduplication.',
    points: [
      'Balanced A–D answer keys with zero repeated stems',
      'Six distinct angles: definitions, traps, scenarios, derivations',
      'Line-by-line theory grading with partial-credit feedback',
    ],
  },
  {
    id: 'revision',
    number: '04',
    label: 'Targeted Revision',
    headline: 'See exactly what cost you marks—and fix it fast',
    summary:
      'After submitting any quiz or exam, ApexStudy builds a ranked priority checklist, shows why missed items tripped you up, and launches a fresh re-test drill in one tap.',
    points: [
      'Auto-ranked high-priority gaps with “Mark mastered” tracking',
      'Side-by-side “Missed Item · Why it tripped you up · Core rule” table',
      'One-tap “Fresh re-test quiz” and “Explain Q1 I missed” actions',
    ],
  },
];

type BillingCycle = 'monthly' | 'semester' | 'yearly';

interface PricingTier {
  id: 'free' | 'pro' | 'plus';
  name: string;
  tagline: string;
  recommended?: boolean;
  prices: Record<BillingCycle, { amount: string; period: string; note?: string }>;
  cta: string;
  features: string[];
}

const PRICING_TIERS: PricingTier[] = [
  {
    id: 'free',
    name: 'Free',
    tagline: 'Try ApexStudy on your active courses with zero card required.',
    prices: {
      monthly: { amount: '₦0', period: '/month', note: 'Free forever' },
      semester: { amount: '₦0', period: '/semester', note: 'Free forever' },
      yearly: { amount: '₦0', period: '/year', note: 'Free forever' },
    },
    cta: 'Start studying free',
    features: [
      '2 Study Spaces (custom or curated)',
      '8 AI tutor messages per day',
      '1 full practice exam + 2 topic quizzes / week',
      '3 handwriting photo or voice turns / week',
      '35 MB max note upload size',
    ],
  },
  {
    id: 'pro',
    name: 'Pro',
    tagline: 'Built for consistent semester mastery across your full course load.',
    recommended: true,
    prices: {
      monthly: { amount: '₦2,000', period: '/month', note: 'Cancel anytime' },
      semester: { amount: '₦6,500', period: '/4 months', note: 'Save ₦1,500 per semester' },
      yearly: { amount: '₦20,000', period: '/year', note: '2 months free' },
    },
    cta: 'Get started with Pro',
    features: [
      '10 Study Spaces across all your courses',
      '25 AI tutor messages per day (2.0M tokens/mo)',
      '4 full practice exams + 10 topic quizzes / week',
      '20 handwriting photo & voice turns / week',
      '70 MB max upload · Deep theory grading',
    ],
  },
  {
    id: 'plus',
    name: 'Plus',
    tagline: 'Maximum capacity for heavy exam prep, projects, and finals week.',
    prices: {
      monthly: { amount: '₦4,500', period: '/month', note: 'Cancel anytime' },
      semester: { amount: '₦14,500', period: '/4 months', note: 'Save ₦3,500 per semester' },
      yearly: { amount: '₦45,000', period: '/year', note: '2 months free' },
    },
    cta: 'Get started with Plus',
    features: [
      '25 Study Spaces for multi-semester libraries',
      '60 AI tutor messages per day (4.5M tokens/mo)',
      '10 full practice exams + 25 topic quizzes / week',
      '60 handwriting photo & voice turns / week',
      '175 MB max upload · Peak exam priority',
    ],
  },
];

const FAQ_ITEMS = [
  {
    q: 'Can I use ApexStudy even if I do not have lecture notes to upload?',
    a: 'Yes. You can either start immediately from our curated ready-made university courses or type any course title and syllabus outline—ApexStudy builds a full topic-by-topic Study Space and exam bank from scratch.',
  },
  {
    q: 'Does it work for non-STEM courses like Law, Business, Medicine, or Humanities?',
    a: 'Absolutely. ApexStudy adapts its teaching and question style to your department—from KaTeX derivations and SQL execution traces to IRAC legal case briefs, clinical vignettes, double-entry accounting tables, and structured essays.',
  },
  {
    q: 'Why do long 40–60 question practice exams feel less repetitive here?',
    a: 'Our exam engine divides your paper into explicit per-topic quotas, rotates across six distinct cognitive lenses, validates every item against previous batches to strip duplicate stems, and balances A–D answer positions automatically.',
  },
  {
    q: 'How does handwritten answer grading work?',
    a: 'Snap a photo of your worked solution or theory essay directly in chat or exam review. ApexStudy reads your steps, awards partial marks against a real marking scheme, and shows the exact missing step needed for full credit.',
  },
  {
    q: 'Can I start on the Free plan and upgrade in Naira later?',
    a: 'Yes. Create your account free with zero card required. Whenever you need more Study Spaces, deeper theory grading, or higher exam limits, you can upgrade to Pro or Plus monthly, per semester, or yearly in Naira.',
  },
  {
    q: 'What if I need help setting up my courses or billing?',
    a: 'Tap the WhatsApp support button anytime to reach our team directly, or email hello@apexstudyai.com.ng. We respond quickly—especially during test and exam weeks.',
  },
];

function WorkflowStepItem({
  step,
  index,
  isActive,
  onSelect,
  onVisible,
}: {
  step: (typeof WORKFLOW_STEPS)[number];
  index: number;
  isActive: boolean;
  onSelect: () => void;
  onVisible: (idx: number) => void;
}) {
  const ref = useRef<HTMLButtonElement | null>(null);
  const inView = useInView(ref, { margin: '-42% 0px -42% 0px' });

  useEffect(() => {
    if (inView) {
      onVisible(index);
    }
  }, [inView, index, onVisible]);

  return (
    <button
      ref={ref}
      type="button"
      onClick={onSelect}
      className={`group w-full text-left relative pl-5 sm:pl-6 py-4 sm:py-5 transition-colors rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary dark:focus-visible:outline-[#9ED1BD] ${
        isActive
          ? 'bg-light-surface-container-low/85 dark:bg-[#171F1C]/88 pr-4 sm:pr-5'
          : 'hover:bg-light-surface-container-low/40 dark:hover:bg-[#171F1C]/45 pr-4 sm:pr-5'
      }`}
    >
      {/* Vertical Step Progress Track */}
      <span
        aria-hidden="true"
        className="absolute left-0 top-3 bottom-3 w-[2px] rounded-full bg-light-outline-variant/65 dark:bg-[#9ED1BD]/18 overflow-hidden"
      >
        <motion.span
          initial={false}
          animate={{ scaleY: isActive ? 1 : 0 }}
          transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
          style={{ transformOrigin: 'top' }}
          className="block w-full h-full bg-light-primary dark:bg-[#9ED1BD]"
        />
      </span>

      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2.5">
          <span
            className={`font-mono text-xs font-semibold tabular-nums transition-colors ${
              isActive
                ? 'text-[#8E4E00] dark:text-[#FFB778]'
                : 'text-light-on-surface-variant/70 dark:text-[#B4BDB8]/70'
            }`}
          >
            {step.number}
          </span>
          <h3
            className={`font-landing-display text-lg sm:text-xl font-bold tracking-tight transition-colors ${
              isActive
                ? 'text-light-on-surface dark:text-[#F4F2ED]'
                : 'text-light-on-surface/75 dark:text-[#ECEAE4]/75 group-hover:text-light-on-surface dark:group-hover:text-[#F4F2ED]'
            }`}
          >
            {step.title}
          </h3>
        </div>
        <p className="font-body text-sm leading-relaxed text-light-on-surface-variant dark:text-[#B4BDB8] text-pretty">
          {step.description}
        </p>
        <p className="font-label text-xs font-medium text-light-primary dark:text-[#9ED1BD] pt-0.5">
          {step.detail}
        </p>
      </div>
    </button>
  );
}

function renderWorkflowVisual(stepIdx: number) {
  if (stepIdx === 0) {
    return (
      <RealScreenshotStage
        src={SCREENSHOT_CREATE_SPACE}
        alt="ApexStudy AI Create New Study Space screen showing course title, course code, and Objective + Theory exam mode selection"
        windowLabel="apexstudy.app / new-study-space"
        caption="Step 01 · Setup"
      />
    );
  }
  if (stepIdx === 1) {
    return <VisualSlidesLivePreview />;
  }
  return (
    <RealScreenshotStage
      src={SCREENSHOT_TIMED_EXAM}
      alt="ApexStudy AI DTS 304 Timed Practice Quiz showing Question 2 of 15, live countdown timer, autosave, and interactive question navigator"
      windowLabel="apexstudy.app / exam-hall / dts-304"
      caption="Step 03 · Timed CBT"
    />
  );
}

function renderShowcaseScreen(id: ShowcaseChapterId) {
  switch (id) {
    case 'spaces':
      return (
        <RealScreenshotStage
          src={SCREENSHOT_CREATE_SPACE}
          alt="Create Study Space wizard in ApexStudy AI showing course details and test format options"
          windowLabel="apexstudy.app / study-spaces / create"
          caption="3-Step Course Setup"
          darkFrame
        />
      );
    case 'slides':
      return <VisualSlidesLivePreview darkFrame />;
    case 'exam':
      return (
        <RealScreenshotStage
          src={SCREENSHOT_TIMED_EXAM}
          alt="Active timed quiz in ApexStudy AI with live countdown timer, autosave, and question navigator"
          windowLabel="apexstudy.app / exams / dts-304-quiz"
          caption="Timed CBT Session"
          darkFrame
        />
      );
    case 'revision':
      return (
        <RealScreenshotStage
          src={SCREENSHOT_TARGETED_REVISION}
          alt="ApexStudy AI Targeted Revision screen displaying Priority Checklist and missed-question gap table"
          windowLabel="apexstudy.app / revision / dts-304"
          caption="Targeted Revision"
          darkFrame
        />
      );
  }
}

function EditorialScrollRow({
  eyebrow,
  title,
  description,
  enableParallax,
  children,
}: {
  eyebrow: string;
  title: string;
  description: string;
  enableParallax: boolean;
  children: ReactNode;
}) {
  const rowRef = useRef<HTMLDivElement | null>(null);
  const prefersReducedMotion = useReducedMotion();
  const isCentered = useInView(rowRef, { margin: '-35% 0px -35% 0px' });

  const { scrollYProgress } = useScroll({
    target: rowRef,
    offset: ['start end', 'end start'],
  });
  const leftY = useTransform(scrollYProgress, [0, 1], [10, -10]);
  const rightY = useTransform(scrollYProgress, [0, 1], [20, -20]);
  const useParallax = enableParallax && !prefersReducedMotion;

  return (
    <div ref={rowRef} className="relative py-10 sm:py-14 pl-5 sm:pl-7 md:pl-9">
      {/* Animated horizontal divider drawing cleanly left-to-right */}
      <motion.div
        aria-hidden="true"
        initial={prefersReducedMotion ? false : { scaleX: 0 }}
        whileInView={{ scaleX: 1 }}
        viewport={{ once: true, amount: 0.2 }}
        transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
        style={{ transformOrigin: 'left' }}
        className="absolute top-0 left-0 right-0 h-px bg-light-outline-variant/65 dark:bg-[#9ED1BD]/15"
      />

      {/* Illuminated node sitting directly on the left vertical scroll rail (all viewports) */}
      <span
        aria-hidden="true"
        className={`block absolute -left-[3.5px] md:-left-[4px] top-11 sm:top-14 w-[8px] h-[8px] md:w-[9px] md:h-[9px] rounded-full border transition-all duration-300 ${
          isCentered
            ? 'bg-[#003629] dark:bg-[#9ED1BD] border-[#C87D32] dark:border-[#FFB778] scale-125 shadow-[0_0_12px_2px_rgba(200,125,50,0.45)]'
            : 'bg-[#FBF9F5] dark:bg-[#111513] border-light-outline-variant dark:border-[#9ED1BD]/30 scale-100'
        }`}
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-7 lg:gap-12 items-start">
        {/* Left Narrative Column with Soft Scroll Parallax on Tablet/Desktop */}
        <motion.div
          style={useParallax ? { y: leftY } : undefined}
          initial={prefersReducedMotion ? false : { opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.2 }}
          transition={{ duration: 0.48, ease: [0.16, 1, 0.3, 1] }}
          className="lg:col-span-5 flex flex-col gap-2.5"
        >
          <span
            className={`font-mono text-xs font-semibold tabular-nums transition-colors duration-300 ${
              isCentered
                ? 'text-[#8E4E00] dark:text-[#FFB778]'
                : 'text-[#8E4E00]/80 dark:text-[#FFB778]/75'
            }`}
          >
            {eyebrow}
          </span>
          <h3 className="font-landing-display text-xl sm:text-2xl font-bold tracking-tight text-light-on-surface dark:text-[#F4F2ED] text-balance">
            {title}
          </h3>
          <p className="font-body text-sm sm:text-[15px] leading-relaxed text-light-on-surface-variant dark:text-[#B4BDB8] text-pretty">
            {description}
          </p>
        </motion.div>

        {/* Right Interactive / Proof Column with Deeper Staggered Parallax on Tablet/Desktop */}
        <motion.div
          style={useParallax ? { y: rightY } : undefined}
          initial={prefersReducedMotion ? false : { opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.2 }}
          transition={{ duration: 0.54, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
          className="lg:col-span-7 min-w-0"
        >
          {children}
        </motion.div>
      </div>
    </div>
  );
}

export function ApexLandingPage({
  invitedBy,
  onStartSignUp,
  onStartSignIn,
}: ApexLandingPageProps) {
  const prefersReducedMotion = useReducedMotion();
  const { isDark, toggleTheme } = useThemeSync();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeStep, setActiveStep] = useState(0);
  const [activeShowcaseIdx, setActiveShowcaseIdx] = useState(0);
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('monthly');
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [scrolled, setScrolled] = useState(false);
  const [isDesktopParallaxEnabled, setIsDesktopParallaxEnabled] = useState(true);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(min-width: 768px)');
    const sync = () => setIsDesktopParallaxEnabled(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const heroSectionRef = useRef<HTMLElement | null>(null);
  const { scrollYProgress: heroScrollProgress } = useScroll({
    target: heroSectionRef,
    offset: ['start start', 'end start'],
  });
  const heroBgY = useTransform(heroScrollProgress, [0, 1], ['0%', '14%']);
  const heroPreviewY = useTransform(heroScrollProgress, [0, 1], ['0px', '-16px']);

  // Pinned dark showcase scroll driver (desktop lg+)
  const showcaseTrackRef = useRef<HTMLDivElement | null>(null);
  const { scrollYProgress: showcaseScrollProgress } = useScroll({
    target: showcaseTrackRef,
    offset: ['start start', 'end end'],
  });

  // Glowing vertical progress rail for Section 4 editorial rows
  const editorialRowsRef = useRef<HTMLDivElement | null>(null);
  const { scrollYProgress: editorialScrollRaw } = useScroll({
    target: editorialRowsRef,
    offset: ['start 72%', 'end 68%'],
  });
  const editorialRailProgress = useSpring(editorialScrollRaw, {
    stiffness: 180,
    damping: 28,
    mass: 0.4,
  });
  const editorialHeadTop = useTransform(editorialRailProgress, [0, 1], ['0%', '100%']);

  useMotionValueEvent(showcaseScrollProgress, 'change', (latest) => {
    const count = SHOWCASE_CHAPTERS.length;
    const clamped = Math.max(0, Math.min(0.9999, latest));
    const nextIdx = Math.min(count - 1, Math.floor(clamped * count));
    setActiveShowcaseIdx((prev) => (prev === nextIdx ? prev : nextIdx));
  });

  const jumpToShowcaseChapter = (index: number) => {
    const el = showcaseTrackRef.current;
    if (!el) {
      setActiveShowcaseIdx(index);
      return;
    }
    const rect = el.getBoundingClientRect();
    const topOfTrack = window.scrollY + rect.top;
    const scrollableDistance = Math.max(1, el.offsetHeight - window.innerHeight);
    const targetProgress = (index + 0.18) / SHOWCASE_CHAPTERS.length;
    window.scrollTo({
      top: topOfTrack + scrollableDistance * Math.min(0.96, targetProgress),
      behavior: prefersReducedMotion ? 'auto' : 'smooth',
    });
  };

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  const activeChapter = SHOWCASE_CHAPTERS[activeShowcaseIdx] || SHOWCASE_CHAPTERS[0];

  const scrollToSection = (href: string) => {
    setMobileMenuOpen(false);
    const id = href.replace('#', '');
    const target = document.getElementById(id);
    if (target) {
      target.scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth', block: 'start' });
    }
  };

  return (
    <div className="relative min-h-[100dvh] w-full bg-[#FBF9F5] dark:bg-[#111513] text-light-on-surface dark:text-[#ECEAE4] overflow-x-clip transition-colors duration-200">
      {/* Global Organic Morphing Light Mesh + Matte Paper Grain */}
      <AtmosphericBackdrop />

      {/* Floating Frosted Glass Navbar — Compact 3-zone top bar (<= 8% mobile viewport height) */}
      <header className="fixed top-[max(0.75rem,env(safe-area-inset-top))] sm:top-4 left-0 right-0 z-50 px-3.5 sm:px-6 pointer-events-none">
        <motion.nav
          aria-label="Primary navigation"
          initial={prefersReducedMotion ? false : { opacity: 0, y: -14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
          className={`pointer-events-auto mx-auto max-w-[920px] flex items-center justify-between gap-2.5 sm:gap-4 px-3 sm:px-5 h-[52px] sm:h-14 rounded-full border backdrop-blur-xl transition-all duration-200 ${
            scrolled
              ? 'bg-[#FBF9F5]/88 dark:bg-[#141C19]/88 border-light-outline-variant/75 dark:border-[#9ED1BD]/20 shadow-[0_12px_36px_-14px_rgba(0,54,41,0.22)] dark:shadow-[0_14px_38px_-14px_rgba(0,0,0,0.65)]'
              : 'bg-[#FBF9F5]/74 dark:bg-[#141C19]/76 border-white/75 dark:border-[#9ED1BD]/18 shadow-[0_8px_28px_-12px_rgba(0,54,41,0.14)] dark:shadow-[0_10px_30px_-12px_rgba(0,0,0,0.5)]'
          }`}
        >
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: prefersReducedMotion ? 'auto' : 'smooth' })}
            className="shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary dark:focus-visible:outline-[#9ED1BD] rounded-full"
            aria-label="ApexStudy AI home"
          >
            <ApexBrandLogo size="sm" />
          </button>

          {/* Zone 2: Desktop Anchor Links */}
          <div className="hidden md:flex items-center gap-6">
            {NAV_LINKS.map((link) => (
              <a
                key={link.href}
                href={link.href}
                onClick={(e) => {
                  e.preventDefault();
                  scrollToSection(link.href);
                }}
                className="font-label text-[13px] font-medium text-[#2A332F] dark:text-[#D5DDD8] hover:text-[#003629] dark:hover:text-[#9ED1BD] transition-colors whitespace-nowrap"
              >
                {link.label}
              </a>
            ))}
          </div>

          {/* Zone 3: Theme Switch + Primary Action (+ Mobile Menu Toggle) */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="inline-flex items-center justify-center w-9 h-9 rounded-full border border-light-outline-variant/65 dark:border-[#9ED1BD]/22 text-[#2A332F] dark:text-[#ECEAE4] hover:bg-light-surface-container-low dark:hover:bg-[#1E2B25] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary dark:focus-visible:outline-[#9ED1BD] shrink-0"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                {isDark ? 'light_mode' : 'dark_mode'}
              </span>
            </button>

            <button
              type="button"
              onClick={onStartSignUp}
              className="min-h-[38px] px-3.5 sm:px-4 rounded-full bg-[#003629] dark:bg-[#9ED1BD] text-[#FBF9F5] dark:text-[#003629] font-label text-[12.5px] sm:text-[13px] font-semibold hover:bg-[#0D4D3D] dark:hover:bg-[#B4E0CF] transition-colors whitespace-nowrap shrink-0"
            >
              Get started
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-expanded={mobileMenuOpen}
              aria-controls="landing-mobile-nav"
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              className="md:hidden inline-flex items-center justify-center w-9 h-9 rounded-full border border-light-outline-variant/75 dark:border-[#9ED1BD]/25 text-light-on-surface dark:text-[#ECEAE4] hover:bg-light-surface-container-low dark:hover:bg-[#1E2B25] transition-colors shrink-0"
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                {mobileMenuOpen ? 'close' : 'menu'}
              </span>
            </button>
          </div>
        </motion.nav>

        {/* Compact Mobile Drawer with Touch-Friendly Theme Switch */}
        <AnimatePresence>
          {mobileMenuOpen && (
            <motion.div
              id="landing-mobile-nav"
              initial={prefersReducedMotion ? false : { opacity: 0, y: -10, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={prefersReducedMotion ? undefined : { opacity: 0, y: -8, scale: 0.98 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="pointer-events-auto md:hidden mx-auto mt-2 max-w-[920px] rounded-2xl border border-light-outline-variant/75 dark:border-[#9ED1BD]/20 bg-[#FBF9F5]/96 dark:bg-[#141C19]/96 backdrop-blur-xl shadow-xl p-3 flex flex-col gap-1"
            >
              {NAV_LINKS.map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  onClick={(e) => {
                    e.preventDefault();
                    scrollToSection(link.href);
                  }}
                  className="min-h-[44px] px-3.5 rounded-xl flex items-center justify-between font-label text-sm font-medium text-light-on-surface dark:text-[#ECEAE4] hover:bg-light-surface-container-low dark:hover:bg-[#1E2B25] transition-colors"
                >
                  <span>{link.label}</span>
                  <span className="material-symbols-outlined text-[16px] opacity-55" aria-hidden="true">
                    arrow_forward
                  </span>
                </a>
              ))}

              {/* Dedicated Appearance Row inside Mobile Drawer */}
              <button
                type="button"
                onClick={toggleTheme}
                className="min-h-[44px] px-3.5 rounded-xl flex items-center justify-between font-label text-sm font-medium text-light-on-surface dark:text-[#ECEAE4] hover:bg-light-surface-container-low dark:hover:bg-[#1E2B25] transition-colors"
              >
                <span className="inline-flex items-center gap-2">
                  <span className="material-symbols-outlined text-[18px] text-[#8E4E00] dark:text-[#FFB778]" aria-hidden="true">
                    {isDark ? 'light_mode' : 'dark_mode'}
                  </span>
                  <span>Appearance</span>
                </span>
                <span className="font-mono text-xs text-light-on-surface-variant dark:text-[#9ED1BD]">
                  {isDark ? 'Dark · Tap for Light' : 'Light · Tap for Dark'}
                </span>
              </button>

              <div className="pt-2 mt-1 border-t border-light-outline-variant/50 dark:border-[#9ED1BD]/15 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onStartSignIn();
                  }}
                  className="min-h-[44px] rounded-xl border border-light-outline-variant dark:border-[#9ED1BD]/25 font-label text-sm font-semibold text-light-on-surface dark:text-[#ECEAE4]"
                >
                  Sign in
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onStartSignUp();
                  }}
                  className="min-h-[44px] rounded-xl bg-[#003629] dark:bg-[#9ED1BD] text-[#FBF9F5] dark:text-[#003629] font-label text-sm font-semibold"
                >
                  Start free
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      {/* SECTION 1: Atmospheric Hero + Uncropped App Preview */}
      <section
        ref={heroSectionRef}
        className="relative w-full pt-24 sm:pt-32 md:pt-36 pb-14 sm:pb-20 overflow-hidden"
      >
        {/* Full-bleed Atmospheric Backdrop tuned cleanly for both Light and Dark Mode */}
        <motion.div
          aria-hidden="true"
          style={prefersReducedMotion || !isDesktopParallaxEnabled ? undefined : { y: heroBgY }}
          className="absolute inset-0 -top-8 -bottom-8 z-0 pointer-events-none select-none"
        >
          <img
            src={heroAtmosphereBg}
            alt=""
            className="w-full h-full object-cover object-center opacity-80 dark:opacity-22"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-[#FBF9F5]/75 via-[#FBF9F5]/50 to-[#FBF9F5] dark:from-[#0C1210]/90 dark:via-[#101714]/84 dark:to-[#111513]" />
        </motion.div>

        <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-8 flex flex-col items-center text-center">
          {/* Partner Invite Banner */}
          {invitedBy && (
            <motion.div
              initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
              className="mb-5 inline-flex items-center gap-2 rounded-full border border-[#003629]/20 dark:border-[#9ED1BD]/30 bg-white/75 dark:bg-[#15221D]/88 backdrop-blur-md px-4 py-1.5 font-label text-xs font-medium text-[#003629] dark:text-[#9ED1BD]"
            >
              <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                verified
              </span>
              <span>
                Invited by {invitedBy.name} · 10% off your first upgrade
              </span>
            </motion.div>
          )}

          {/* Clean Unboxed Eyebrow */}
          <motion.p
            initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
            className="font-label text-xs sm:text-[13px] font-semibold tracking-[0.04em] text-[#8E4E00] dark:text-[#FFB778] mb-3"
          >
            Personalized AI Tutor · University Exam Prep
          </motion.p>

          {/* Editorial Startup Display Headline */}
          <motion.h1
            initial={prefersReducedMotion ? false : { opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.06, ease: [0.16, 1, 0.3, 1] }}
            className="font-landing-display font-extrabold text-[clamp(1.95rem,6.2vw,3.85rem)] leading-[1.08] tracking-[-0.03em] text-[#0E1B16] dark:text-[#F4F2ED] max-w-4xl text-balance"
          >
            Study any university course.
            <br className="hidden sm:inline" /> Master every exam.
          </motion.h1>

          {/* Value Proposition */}
          <motion.p
            initial={prefersReducedMotion ? false : { opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.14, ease: [0.16, 1, 0.3, 1] }}
            className="mt-4 sm:mt-5 font-body text-[15px] sm:text-[17px] leading-[1.6] text-[#2F3A35] dark:text-[#C0CAC4] max-w-2xl text-pretty"
          >
            Upload your lecture PDFs, slides, or past questions—or pick ready-made university courses. Learn through visual slides, drill timed 40–60 MCQ &amp; theory papers, and fix every missed topic before exam day.
          </motion.p>

          {/* Primary + Secondary CTAs */}
          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="mt-6 sm:mt-7 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 w-full sm:w-auto max-w-sm sm:max-w-none"
          >
            <motion.button
              type="button"
              onClick={onStartSignUp}
              whileHover={prefersReducedMotion ? undefined : { scale: 1.02 }}
              whileTap={prefersReducedMotion ? undefined : { scale: 0.98 }}
              className="min-h-[48px] px-7 rounded-full bg-[#003629] dark:bg-[#9ED1BD] text-[#FBF9F5] dark:text-[#003629] font-label text-[15px] font-semibold inline-flex items-center justify-center gap-2 shadow-[0_14px_34px_-12px_rgba(0,54,41,0.48)] dark:shadow-[0_14px_34px_-12px_rgba(0,0,0,0.6)] hover:bg-[#0D4D3D] dark:hover:bg-[#B4E0CF] transition-colors whitespace-nowrap"
            >
              <span>Start studying free</span>
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                arrow_forward
              </span>
            </motion.button>

            <motion.button
              type="button"
              onClick={onStartSignIn}
              whileHover={prefersReducedMotion ? undefined : { scale: 1.02 }}
              whileTap={prefersReducedMotion ? undefined : { scale: 0.98 }}
              className="min-h-[48px] px-7 rounded-full border border-[#003629]/22 dark:border-[#9ED1BD]/28 bg-white/75 dark:bg-[#17221E]/85 backdrop-blur-md text-[#0E1B16] dark:text-[#F4F2ED] font-label text-[15px] font-semibold hover:bg-white dark:hover:bg-[#1E2E28] transition-colors whitespace-nowrap"
            >
              Sign in
            </motion.button>
          </motion.div>

          {/* Elevated Zero-Crop Real App Window Preview (Tap to expand on any device) */}
          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, y: 28 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.72, delay: 0.3, ease: [0.16, 1, 0.3, 1] }}
            style={prefersReducedMotion || !isDesktopParallaxEnabled ? undefined : { y: heroPreviewY }}
            className="mt-9 sm:mt-14 w-full max-w-[1040px]"
          >
            <RealScreenshotStage
              src={SCREENSHOT_HOME_DASHBOARD}
              alt="ApexStudy AI Home Dashboard displaying active Study Spaces including Database Systems, The Gospel According to Saint Matthew, and MTH 101 Elementary Mathematics"
              windowLabel="apexstudy.app / home"
              caption="Live Study Spaces"
              priority
            />
          </motion.div>

          {/* Clean Unboxed All-Subjects & Levels Coverage Strip */}
          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.6, delay: 0.44 }}
            className="mt-9 sm:mt-12 w-full max-w-4xl pt-6 border-t border-[#003629]/12 dark:border-[#9ED1BD]/14 flex flex-col items-center gap-2"
          >
            <p className="font-label text-[11px] font-semibold uppercase tracking-[0.12em] text-light-on-surface-variant/80 dark:text-[#B4BDB8]/80">
              Built for every department &amp; academic level
            </p>
            <p className="font-body text-xs sm:text-sm text-light-on-surface/85 dark:text-[#ECEAE4]/85 leading-relaxed">
              STEM · Computer Science · Law · Medicine · Business &amp; Accounting · Humanities · 100L–500L &amp; Postgraduate
            </p>
          </motion.div>
        </div>
      </section>

      {/* SECTION 2: 3-Step Workflow Story (Inline preview under each step on Mobile/Tablet, Sticky split on Desktop) */}
      <section
        id="how-it-works"
        className="relative z-10 w-full py-16 sm:py-24 md:py-28 scroll-mt-20"
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-8">
          <div className="max-w-2xl mb-10 sm:mb-16">
            <p className="font-label text-xs font-semibold tracking-[0.04em] text-[#8E4E00] dark:text-[#FFB778] mb-2.5">
              How ApexStudy works
            </p>
            <h2 className="font-landing-display text-2xl sm:text-4xl font-extrabold tracking-[-0.025em] text-light-on-surface dark:text-[#F4F2ED] text-balance">
              From scattered handouts to exam confidence in three steps
            </h2>
          </div>

          {/* Mobile & Tablet (< lg): Inline visual preview directly beneath each step card */}
          <div className="lg:hidden flex flex-col gap-10">
            {WORKFLOW_STEPS.map((step, idx) => (
              <motion.div
                key={step.number}
                initial={prefersReducedMotion ? false : { opacity: 0, y: 18 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.18 }}
                transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                className="flex flex-col gap-4"
              >
                <div className="relative pl-5 py-1">
                  <span
                    aria-hidden="true"
                    className="absolute left-0 top-1 bottom-1 w-[2px] rounded-full bg-gradient-to-b from-[#003629] to-[#C87D32] dark:from-[#9ED1BD] dark:to-[#FFB778]"
                  />
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="font-mono text-xs font-semibold tabular-nums text-[#8E4E00] dark:text-[#FFB778]">
                        {step.number}
                      </span>
                      <h3 className="font-landing-display text-lg sm:text-xl font-bold tracking-tight text-light-on-surface dark:text-[#F4F2ED]">
                        {step.title}
                      </h3>
                    </div>
                    <p className="font-body text-sm leading-relaxed text-light-on-surface-variant dark:text-[#B4BDB8] text-pretty">
                      {step.description}
                    </p>
                    <p className="font-label text-xs font-medium text-light-primary dark:text-[#9ED1BD] pt-0.5">
                      {step.detail}
                    </p>
                  </div>
                </div>
                {renderWorkflowVisual(idx)}
              </motion.div>
            ))}
          </div>

          {/* Desktop (lg+): 12-Column Scroll-Linked Sticky Stage */}
          <div className="hidden lg:grid lg:grid-cols-12 gap-12 items-start">
            <div className="lg:col-span-5 flex flex-col gap-3">
              {WORKFLOW_STEPS.map((step, idx) => (
                <WorkflowStepItem
                  key={step.number}
                  step={step}
                  index={idx}
                  isActive={activeStep === idx}
                  onSelect={() => setActiveStep(idx)}
                  onVisible={(visibleIdx) => setActiveStep(visibleIdx)}
                />
              ))}
            </div>

            <div className="lg:col-span-7 lg:sticky lg:top-24">
              <AnimatePresence mode="wait">
                <motion.div
                  key={activeStep}
                  initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={prefersReducedMotion ? undefined : { opacity: 0, y: -10 }}
                  transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                >
                  {renderWorkflowVisual(activeStep)}
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 3: Pinned Scroll-Driven Cinematic Dark Showcase (Zero manual scrollbar!) */}
      <section
        id="showcase"
        className="relative z-10 w-full bg-[#0B1411] dark:bg-[#070D0B] dark:border-y dark:border-[#9ED1BD]/12 text-[#E8ECE9] scroll-mt-16"
      >
        {/* Desktop (lg+): Pinned 340vh scroll track swapping all 4 real screens seamlessly on scroll */}
        <div
          ref={showcaseTrackRef}
          className="hidden lg:block relative h-[340vh]"
        >
          <div className="sticky top-0 h-[100dvh] w-full flex items-center overflow-hidden">
            {/* Organic dark emerald/amber mesh + edge-masked dot grid + cursor spotlight */}
            <InteractiveDarkAtmosphere />

            <div className="relative z-10 w-full max-w-6xl mx-auto px-8 flex flex-col gap-9">
              {/* Header Row */}
              <div className="flex items-end justify-between gap-8">
                <div className="max-w-2xl">
                  <p className="font-label text-xs font-semibold tracking-[0.04em] text-[#FFB778] mb-2">
                    See ApexStudy in action
                  </p>
                  <h2 className="font-landing-display text-3xl xl:text-4xl font-extrabold tracking-[-0.025em] text-[#F5F3EE] text-balance">
                    Every screen built to take you from first lecture to exam day
                  </h2>
                </div>

                <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-[#9ED1BD]/85 shrink-0 pb-1">
                  <span>Scroll to explore</span>
                  <span aria-hidden="true" className="opacity-40">·</span>
                  <span className="text-[#FFB778] font-semibold">
                    {activeChapter.number} / 04
                  </span>
                </div>
              </div>

              {/* Pinned Two-Column Stage: Left continuous scroll rail + active narrative, Right uncropped motion screen */}
              <div className="grid grid-cols-12 gap-9 items-center">
                {/* Left Column: Continuous scroll progress rail + chapter narrative */}
                <div className="col-span-4 flex gap-5 items-stretch">
                  {/* Continuous GPU-driven vertical scroll rail */}
                  <div
                    aria-hidden="true"
                    className="relative w-[2px] rounded-full bg-[#9ED1BD]/16 shrink-0 my-1 overflow-hidden"
                  >
                    <motion.div
                      style={{
                        scaleY: showcaseScrollProgress,
                        transformOrigin: 'top',
                      }}
                      className="w-full h-full bg-gradient-to-b from-[#9ED1BD] via-[#9ED1BD] to-[#FFB778]"
                    />
                  </div>

                  <div className="flex flex-col justify-between gap-6 min-w-0 flex-1">
                    {/* Chapter step markers (clickable jump links, zero scrollbar) */}
                    <div className="flex flex-col gap-1.5">
                      {SHOWCASE_CHAPTERS.map((chapter, idx) => {
                        const isActive = idx === activeShowcaseIdx;
                        return (
                          <button
                            key={chapter.id}
                            type="button"
                            onClick={() => jumpToShowcaseChapter(idx)}
                            className={`text-left py-1.5 flex items-center gap-2.5 transition-colors whitespace-nowrap ${
                              isActive
                                ? 'text-[#F5F3EE]'
                                : 'text-[#7F958C] hover:text-[#B8C7C0]'
                            }`}
                          >
                            <span
                              className={`font-mono text-xs tabular-nums ${
                                isActive ? 'text-[#FFB778] font-semibold' : 'opacity-65'
                              }`}
                            >
                              {chapter.number}
                            </span>
                            <span className="font-landing-display text-sm font-bold tracking-tight">
                              {chapter.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Active Chapter Copy */}
                    <AnimatePresence mode="wait">
                      <motion.div
                        key={activeChapter.id}
                        initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={prefersReducedMotion ? undefined : { opacity: 0, y: -10 }}
                        transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                        className="flex flex-col gap-4 pt-4 border-t border-[#9ED1BD]/15"
                      >
                        <h3 className="font-landing-display text-xl font-bold tracking-tight text-[#F5F3EE] text-balance">
                          {activeChapter.headline}
                        </h3>
                        <p className="font-body text-sm leading-relaxed text-[#B8C7C0]">
                          {activeChapter.summary}
                        </p>
                        <ul className="flex flex-col gap-2 text-[13px] text-[#D7E2DC]">
                          {activeChapter.points.map((point) => (
                            <li key={point} className="flex items-start gap-2">
                              <span
                                className="material-symbols-outlined text-[16px] text-[#9ED1BD] shrink-0 mt-0.5"
                                aria-hidden="true"
                              >
                                check_circle
                              </span>
                              <span>{point}</span>
                            </li>
                          ))}
                        </ul>
                      </motion.div>
                    </AnimatePresence>
                  </div>
                </div>

                {/* Right Column: Cinematic Motion-Graphic Screen Stage */}
                <div className="col-span-8">
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={activeChapter.id}
                      initial={
                        prefersReducedMotion
                          ? false
                          : { opacity: 0, y: 26, scale: 0.98 }
                      }
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={
                        prefersReducedMotion
                          ? undefined
                          : { opacity: 0, y: -22, scale: 0.985 }
                      }
                      transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
                    >
                      {renderShowcaseScreen(activeChapter.id)}
                    </motion.div>
                  </AnimatePresence>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Mobile & Tablet (< lg): Smooth scroll-triggered vertical motion stack */}
        <div className="lg:hidden relative py-16 sm:py-20 overflow-hidden">
          <InteractiveDarkAtmosphere />

          <div className="relative z-10 max-w-4xl mx-auto px-4 sm:px-8 flex flex-col gap-10 sm:gap-12">
            <div className="max-w-xl">
              <p className="font-label text-xs font-semibold tracking-[0.04em] text-[#FFB778] mb-2.5">
                See ApexStudy in action
              </p>
              <h2 className="font-landing-display text-2xl sm:text-3xl font-extrabold tracking-[-0.025em] text-[#F5F3EE] text-balance">
                Every screen built to take you from first lecture to exam day
              </h2>
            </div>

            <div className="flex flex-col gap-12 sm:gap-14">
              {SHOWCASE_CHAPTERS.map((chapter) => (
                <motion.div
                  key={chapter.id}
                  initial={prefersReducedMotion ? false : { opacity: 0, y: 20 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.15 }}
                  transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                  className="flex flex-col gap-4 sm:gap-5"
                >
                  <div className="flex flex-col gap-2">
                    <p className="font-mono text-xs font-semibold tabular-nums text-[#FFB778]">
                      {chapter.number} · {chapter.label}
                    </p>
                    <h3 className="font-landing-display text-xl sm:text-2xl font-bold tracking-tight text-[#F5F3EE]">
                      {chapter.headline}
                    </h3>
                    <p className="font-body text-sm leading-relaxed text-[#B8C7C0]">
                      {chapter.summary}
                    </p>
                    <ul className="mt-1 flex flex-col gap-1.5 text-[13px] text-[#D7E2DC]">
                      {chapter.points.map((point) => (
                        <li key={point} className="flex items-start gap-2">
                          <span
                            className="material-symbols-outlined text-[15px] text-[#9ED1BD] shrink-0 mt-0.5"
                            aria-hidden="true"
                          >
                            check_circle
                          </span>
                          <span>{point}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  {renderShowcaseScreen(chapter.id)}
                </motion.div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 4: Clean Editorial Feature Rows with Glowing Scroll Rail & Staggered Parallax */}
      <section className="relative z-10 w-full py-16 sm:py-24 md:py-28">
        <div className="max-w-6xl mx-auto px-4 sm:px-8">
          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.35 }}
            transition={{ duration: 0.48, ease: [0.16, 1, 0.3, 1] }}
            className="max-w-2xl mb-10 sm:mb-16"
          >
            <p className="font-label text-xs font-semibold tracking-[0.04em] text-[#8E4E00] dark:text-[#FFB778] mb-2.5">
              Why students stick with ApexStudy
            </p>
            <h2 className="font-landing-display text-2xl sm:text-4xl font-extrabold tracking-[-0.025em] text-light-on-surface dark:text-[#F4F2ED] text-balance">
              Built around how university courses are actually taught and graded
            </h2>
          </motion.div>

          <div ref={editorialRowsRef} className="relative">
            {/* Glowing Scroll-Linked Vertical Progress Spine (Compact on Mobile, Full on Tablet/Desktop) */}
            <div
              aria-hidden="true"
              className="block absolute left-0 top-0 bottom-0 w-px bg-light-outline-variant/55 dark:bg-[#9ED1BD]/18"
            >
              <motion.div
                style={
                  prefersReducedMotion
                    ? { scaleY: 1, transformOrigin: 'top' }
                    : { scaleY: editorialRailProgress, transformOrigin: 'top' }
                }
                className="w-[2px] -ml-[0.5px] h-full bg-gradient-to-b from-[#003629] via-[#19876A] to-[#C87D32] dark:from-[#9ED1BD] dark:via-[#64BFA1] dark:to-[#FFB778] shadow-[0_0_12px_rgba(25,135,106,0.45)]"
              />
              {!prefersReducedMotion && (
                <motion.span
                  style={{ top: editorialHeadTop }}
                  className="absolute -left-[3.5px] -translate-y-1/2 w-[8px] h-[8px] rounded-full bg-[#C87D32] dark:bg-[#FFB778] shadow-[0_0_14px_3px_rgba(200,125,50,0.65)]"
                />
              )}
            </div>

            {/* Editorial Row 01: Every Faculty, Native Format */}
            <EditorialScrollRow
              eyebrow="01 · All faculties, 100L to Postgraduate"
              title="Adapts natively to every university subject"
              description="Whether your handouts contain calculus proofs, SQL queries, legal precedents, clinical pathways, or accounting ledgers, ApexStudy teaches and tests in your department's real format."
              enableParallax={isDesktopParallaxEnabled}
            >
              <EditorialFacultyPreview />
            </EditorialScrollRow>

            {/* Editorial Row 02: Non-Repetitive 40–60 Exam Engine */}
            <EditorialScrollRow
              eyebrow="02 · Full-length CBT & written theory"
              title="40–60 unique questions without repetitive stems"
              description="Long practice exams stay sharp from Question 1 to Question 60. Each paper enforces per-topic quotas, rotates question angles, removes duplicate stems across batches, and shuffles A–D keys evenly."
              enableParallax={isDesktopParallaxEnabled}
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 pt-1">
                {[
                  {
                    title: 'Dedicated topic quotas',
                    body: 'Every chapter in your outline gets fair exam coverage instead of clustering on page one of your notes.',
                  },
                  {
                    title: 'Six distinct exam angles',
                    body: 'Blends core definitions, applied scenarios, comparisons, error traps, and step-by-step derivations.',
                  },
                  {
                    title: 'Balanced A–D answer keys',
                    body: 'Protects “All/None of the above” options while keeping correct letters evenly distributed.',
                  },
                ].map((pillar, pIdx) => (
                  <motion.div
                    key={pillar.title}
                    initial={prefersReducedMotion ? false : { opacity: 0, y: 16 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true, amount: 0.35 }}
                    transition={{
                      duration: 0.45,
                      delay: pIdx * 0.1,
                      ease: [0.16, 1, 0.3, 1],
                    }}
                    className="flex flex-col gap-2"
                  >
                    <motion.span
                      aria-hidden="true"
                      initial={prefersReducedMotion ? false : { scaleX: 0 }}
                      whileInView={{ scaleX: 1 }}
                      viewport={{ once: true, amount: 0.35 }}
                      transition={{
                        duration: 0.5,
                        delay: 0.08 + pIdx * 0.1,
                        ease: [0.16, 1, 0.3, 1],
                      }}
                      style={{ transformOrigin: 'left' }}
                      className="block h-[2px] w-10 rounded-full bg-gradient-to-r from-[#003629] to-[#C87D32] dark:from-[#9ED1BD] dark:to-[#FFB778]"
                    />
                    <p className="font-landing-display text-sm font-bold text-light-on-surface dark:text-dark-on-surface pt-0.5">
                      {pillar.title}
                    </p>
                    <p className="font-body text-xs sm:text-[13px] leading-relaxed text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      {pillar.body}
                    </p>
                  </motion.div>
                ))}
              </div>
            </EditorialScrollRow>

            {/* Editorial Row 03: Handwritten Photo & Voice Support */}
            <EditorialScrollRow
              eyebrow="03 · Notebook photos & voice"
              title="Snap handwritten work or ask questions out loud"
              description="Upload photos of your handwritten calculations or theory scripts for partial-mark grading, or speak questions directly when revising away from your keyboard."
              enableParallax={isDesktopParallaxEnabled}
            >
              <EditorialMultimodalPreview />
            </EditorialScrollRow>

            {/* Editorial Row 04: Post-Exam Gap Diagnosis */}
            <EditorialScrollRow
              eyebrow="04 · Instant gap diagnosis"
              title="Turn missed exam questions into a clear revision plan"
              description="Instead of re-reading an entire 90-page PDF the night before finals, ApexStudy isolates the exact weak concepts behind your wrong answers and drills them until you mark them mastered."
              enableParallax={isDesktopParallaxEnabled}
            >
              <div className="flex flex-col gap-5 pt-1">
                {/* Animated directional flow bridge (clean on both mobile & desktop) */}
                <div className="flex items-center gap-2.5 sm:gap-3 text-[11px] font-mono text-light-on-surface-variant/85 dark:text-[#B4BDB8]">
                  <span className="text-[#8E4E00] dark:text-[#FFB778] font-semibold whitespace-nowrap">
                    Missed answers
                  </span>
                  <motion.span
                    aria-hidden="true"
                    initial={prefersReducedMotion ? false : { scaleX: 0 }}
                    whileInView={{ scaleX: 1 }}
                    viewport={{ once: true, amount: 0.4 }}
                    transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
                    style={{ transformOrigin: 'left' }}
                    className="h-px flex-1 bg-gradient-to-r from-[#C87D32]/70 via-[#003629]/55 to-[#003629] dark:from-[#FFB778]/70 dark:via-[#9ED1BD]/60 dark:to-[#9ED1BD]"
                  />
                  <motion.span
                    aria-hidden="true"
                    animate={prefersReducedMotion ? undefined : { x: [0, 3, 0] }}
                    transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
                    className="material-symbols-outlined text-[15px] text-light-primary dark:text-[#9ED1BD] shrink-0"
                  >
                    arrow_forward
                  </motion.span>
                  <span className="text-light-primary dark:text-[#9ED1BD] font-semibold whitespace-nowrap">
                    Mastery drill
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                  <motion.div
                    initial={prefersReducedMotion ? false : { opacity: 0, y: 14 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true, amount: 0.35 }}
                    transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                    className="flex flex-col gap-1.5"
                  >
                    <p className="font-mono text-xs font-semibold text-light-primary dark:text-dark-primary">
                      What the Missed Questions Reveal
                    </p>
                    <p className="font-body text-xs sm:text-[13px] leading-relaxed text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Every incorrect answer is mapped to why it tripped you up alongside the exact core rule you need for full marks.
                    </p>
                  </motion.div>

                  <motion.div
                    initial={prefersReducedMotion ? false : { opacity: 0, y: 14 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true, amount: 0.35 }}
                    transition={{ duration: 0.45, delay: 0.12, ease: [0.16, 1, 0.3, 1] }}
                    className="flex flex-col gap-1.5"
                  >
                    <p className="font-mono text-xs font-semibold text-light-primary dark:text-dark-primary">
                      One-Tap Fresh Re-Test Quiz
                    </p>
                    <p className="font-body text-xs sm:text-[13px] leading-relaxed text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Generate a brand-new set of practice questions targeting only your high-priority gaps before retaking the full exam.
                    </p>
                  </motion.div>
                </div>
              </div>
            </EditorialScrollRow>

            {/* Closing horizontal hairline draw */}
            <motion.div
              aria-hidden="true"
              initial={prefersReducedMotion ? false : { scaleX: 0 }}
              whileInView={{ scaleX: 1 }}
              viewport={{ once: true, amount: 0.5 }}
              transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
              style={{ transformOrigin: 'left' }}
              className="h-px w-full bg-light-outline-variant/65 dark:bg-[#9ED1BD]/15"
            />
          </div>
        </div>
      </section>

      {/* SECTION 5: Transparent Naira Pricing */}
      <section
        id="pricing"
        className="relative z-10 w-full py-16 sm:py-24 md:py-28 bg-light-surface-container-low/42 dark:bg-[#141A17]/80 border-y border-light-outline-variant/50 dark:border-[#9ED1BD]/12 scroll-mt-16"
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10 sm:mb-12">
            <div className="max-w-xl">
              <p className="font-label text-xs font-semibold tracking-[0.04em] text-[#8E4E00] dark:text-[#FFB778] mb-2.5">
                Simple Naira pricing
              </p>
              <h2 className="font-landing-display text-2xl sm:text-4xl font-extrabold tracking-[-0.025em] text-light-on-surface dark:text-[#F4F2ED] text-balance">
                Start free. Upgrade only when exam season heats up.
              </h2>
            </div>

            {/* Interactive Billing Cycle Toggle (44px mobile touch ergonomics) */}
            <div
              role="tablist"
              aria-label="Billing cycle"
              className="inline-flex items-center gap-1 p-1.5 rounded-full border border-light-outline-variant/75 dark:border-[#9ED1BD]/18 bg-light-surface-container-lowest dark:bg-[#171E1B] self-start md:self-auto"
            >
              {(
                [
                  { id: 'monthly', label: 'Monthly' },
                  { id: 'semester', label: 'Semester' },
                  { id: 'yearly', label: 'Yearly' },
                ] as const
              ).map((cycle) => {
                const isSelected = billingCycle === cycle.id;
                return (
                  <button
                    key={cycle.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => setBillingCycle(cycle.id)}
                    className={`relative min-h-[42px] sm:min-h-[38px] px-4 rounded-full font-label text-xs sm:text-[13px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      isSelected
                        ? 'text-[#FBF9F5] dark:text-[#003629]'
                        : 'text-light-on-surface-variant dark:text-[#B4BDB8] hover:text-light-on-surface dark:hover:text-[#F4F2ED]'
                    }`}
                  >
                    {isSelected && (
                      <motion.span
                        layoutId="pricing-cycle-pill"
                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                        className="absolute inset-0 rounded-full bg-[#003629] dark:bg-[#9ED1BD]"
                      />
                    )}
                    <span className="relative z-10">{cycle.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 items-stretch">
            {PRICING_TIERS.map((tier, idx) => {
              const priceInfo = tier.prices[billingCycle];
              const isPro = Boolean(tier.recommended);
              const isLastOnTablet = idx === PRICING_TIERS.length - 1;
              return (
                <motion.div
                  key={tier.id}
                  initial={prefersReducedMotion ? false : { opacity: 0, y: 18 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.15 }}
                  transition={{ duration: 0.45, delay: idx * 0.06, ease: [0.16, 1, 0.3, 1] }}
                  className={`${isLastOnTablet ? 'md:col-span-2 lg:col-span-1' : ''} ${
                    isPro
                      ? 'rounded-[24px] bg-[#003629]/95 dark:bg-[#0D2720] text-[#F5F3EE] p-6 sm:p-7 flex flex-col justify-between gap-6 border border-[#9ED1BD]/28 dark:border-[#9ED1BD]/32 shadow-[0_28px_70px_-28px_rgba(0,54,41,0.55)] dark:shadow-[0_28px_70px_-28px_rgba(0,0,0,0.7)] backdrop-blur-sm'
                      : 'rounded-[24px] bg-light-surface-container-lowest/92 dark:bg-[#171E1B]/95 text-light-on-surface dark:text-[#ECEAE4] p-6 sm:p-7 flex flex-col justify-between gap-6 border border-light-outline-variant/75 dark:border-[#9ED1BD]/15 backdrop-blur-sm'
                  }`}
                >
                  <div className="flex flex-col gap-5">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="font-landing-display text-xl font-bold tracking-tight">
                          {tier.name}
                        </h3>
                        <p
                          className={
                            isPro
                              ? 'font-body text-xs sm:text-sm text-[#C4D6CE] mt-1'
                              : 'font-body text-xs sm:text-sm text-light-on-surface-variant dark:text-[#B4BDB8] mt-1'
                          }
                        >
                          {tier.tagline}
                        </p>
                      </div>
                      {isPro && (
                        <span className="font-label text-[11px] font-semibold text-[#FFB778] whitespace-nowrap shrink-0 pt-1">
                          Most popular
                        </span>
                      )}
                    </div>

                    <div className="flex flex-col gap-1 pt-1">
                      <div className="flex items-baseline gap-1.5">
                        <AnimatePresence mode="wait">
                          <motion.span
                            key={`${tier.id}-${billingCycle}`}
                            initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={prefersReducedMotion ? undefined : { opacity: 0, y: -6 }}
                            transition={{ duration: 0.16 }}
                            className="font-landing-display text-3xl sm:text-4xl font-extrabold tracking-tight tabular-nums"
                          >
                            {priceInfo.amount}
                          </motion.span>
                        </AnimatePresence>
                        <span
                          className={
                            isPro
                              ? 'font-body text-sm text-[#B8C7C0]'
                              : 'font-body text-sm text-light-on-surface-variant dark:text-[#B4BDB8]'
                          }
                        >
                          {priceInfo.period}
                        </span>
                      </div>
                      {priceInfo.note && (
                        <p
                          className={
                            isPro
                              ? 'font-label text-xs text-[#9ED1BD]'
                              : 'font-label text-xs text-light-on-surface-variant/85 dark:text-[#B4BDB8]/85'
                          }
                        >
                          {priceInfo.note}
                        </p>
                      )}
                    </div>

                    <ul
                      className={
                        isPro
                          ? 'flex flex-col gap-2.5 pt-4 border-t border-[#9ED1BD]/18 text-sm text-[#E4ECE8]'
                          : 'flex flex-col gap-2.5 pt-4 border-t border-light-outline-variant/55 dark:border-[#9ED1BD]/14 text-sm text-light-on-surface-variant dark:text-[#C5CFC9]'
                      }
                    >
                      {tier.features.map((feat) => (
                        <li key={feat} className="flex items-start gap-2.5">
                          <span
                            className={
                              isPro
                                ? 'material-symbols-outlined text-[18px] text-[#9ED1BD] shrink-0 mt-0.5'
                                : 'material-symbols-outlined text-[18px] text-light-primary dark:text-[#9ED1BD] shrink-0 mt-0.5'
                            }
                            aria-hidden="true"
                          >
                            check
                          </span>
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <button
                    type="button"
                    onClick={onStartSignUp}
                    className={
                      isPro
                        ? 'min-h-[48px] w-full rounded-full bg-[#9ED1BD] text-[#003629] font-label text-sm font-semibold hover:bg-[#B4E0CF] transition-colors whitespace-nowrap'
                        : 'min-h-[48px] w-full rounded-full border border-light-outline-variant dark:border-[#9ED1BD]/24 bg-transparent hover:bg-light-surface-container-low dark:hover:bg-[#1E2A25] font-label text-sm font-semibold transition-colors whitespace-nowrap'
                    }
                  >
                    {tier.cta}
                  </button>
                </motion.div>
              );
            })}
          </div>
        </div>
      </section>

      {/* SECTION 6: Student FAQ Accordion + Final CTA Banner */}
      <section id="faq" className="relative z-10 w-full py-16 sm:py-24 scroll-mt-16">
        <div className="max-w-4xl mx-auto px-4 sm:px-8">
          <div className="text-center max-w-2xl mx-auto mb-10 sm:mb-12">
            <p className="font-label text-xs font-semibold tracking-[0.04em] text-[#8E4E00] dark:text-[#FFB778] mb-2.5">
              Questions &amp; answers
            </p>
            <h2 className="font-landing-display text-2xl sm:text-4xl font-extrabold tracking-[-0.025em] text-light-on-surface dark:text-[#F4F2ED] text-balance">
              Everything students ask before starting
            </h2>
          </div>

          <div className="divide-y divide-light-outline-variant/65 dark:divide-[#9ED1BD]/16 border-y border-light-outline-variant/65 dark:border-[#9ED1BD]/16">
            {FAQ_ITEMS.map((item, idx) => {
              const isOpen = openFaqIdx === idx;
              return (
                <div key={item.q} className="py-1">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                    className="w-full min-h-[56px] py-4 flex items-center justify-between gap-4 text-left font-landing-display text-[15px] sm:text-[17px] font-bold text-light-on-surface dark:text-[#F4F2ED] hover:text-light-primary dark:hover:text-[#9ED1BD] transition-colors"
                  >
                    <span>{item.q}</span>
                    <motion.span
                      animate={{ rotate: isOpen ? 45 : 0 }}
                      transition={{ duration: 0.2 }}
                      className="material-symbols-outlined text-[22px] shrink-0 text-light-on-surface-variant dark:text-[#9ED1BD]/80"
                      aria-hidden="true"
                    >
                      add
                    </motion.span>
                  </button>
                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        initial={prefersReducedMotion ? false : { opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={prefersReducedMotion ? undefined : { opacity: 0, height: 0 }}
                        transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                        className="overflow-hidden"
                      >
                        <p className="pb-5 pr-4 sm:pr-8 font-body text-sm sm:text-[15px] leading-relaxed text-light-on-surface-variant dark:text-[#B4BDB8]">
                          {item.a}
                        </p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        </div>

        {/* Final Conversion Banner with WhatsApp Support */}
        <div className="max-w-6xl mx-auto px-4 sm:px-8 mt-14 sm:mt-20">
          <div className="relative overflow-hidden rounded-[24px] sm:rounded-[28px] bg-[#0B1411] dark:bg-[#070D0B] text-[#F5F3EE] px-5 py-10 sm:px-12 sm:py-16 border border-[#9ED1BD]/22">
            <InteractiveDarkAtmosphere />
            <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-7 sm:gap-8">
              <div className="max-w-xl flex flex-col gap-3">
                <p className="font-label text-xs font-semibold tracking-[0.04em] text-[#FFB778]">
                  Ready for your next test or exam?
                </p>
                <h2 className="font-landing-display text-2xl sm:text-4xl font-extrabold tracking-[-0.025em] text-balance">
                  Turn tonight&apos;s study session into real exam mastery.
                </h2>
                <p className="font-body text-sm sm:text-base text-[#B8C7C0]">
                  Create your free Study Space in under a minute—or message our team on WhatsApp if you have any questions.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={onStartSignUp}
                  className="min-h-[48px] px-7 rounded-full bg-[#9ED1BD] text-[#003629] font-label text-[15px] font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#B4E0CF] transition-colors whitespace-nowrap"
                >
                  <span>Start studying free</span>
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    arrow_forward
                  </span>
                </button>
                <a
                  href={APEXSTUDY_SUPPORT_WHATSAPP_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[48px] px-6 rounded-full border border-[#9ED1BD]/30 bg-[#14251F]/80 text-[#F5F3EE] font-label text-[15px] font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#1B3129] transition-colors whitespace-nowrap"
                >
                  <span className="material-symbols-outlined text-[18px] text-[#9ED1BD]" aria-hidden="true">
                    support_agent
                  </span>
                  <span>Chat on WhatsApp</span>
                </a>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Quiet Editorial Footer with Safe-Area Bottom Padding */}
      <footer className="relative z-10 w-full max-w-6xl mx-auto px-4 sm:px-8 pt-8 pb-[max(2rem,env(safe-area-inset-bottom))] border-t border-light-outline-variant/55 dark:border-[#9ED1BD]/15 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-light-on-surface-variant dark:text-[#B4BDB8]">
        <div className="flex flex-col sm:flex-row items-center gap-2 sm:gap-3 text-center sm:text-left">
          <ApexBrandLogo size="sm" />
          <span className="hidden sm:inline opacity-45">·</span>
          <span>© {new Date().getFullYear()} ApexStudy AI · hello@apexstudyai.com.ng</span>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2">
          <a
            href={APEXSTUDY_SUPPORT_WHATSAPP_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[40px] inline-flex items-center hover:text-light-primary dark:hover:text-[#9ED1BD] transition-colors"
          >
            WhatsApp Support
          </a>
          <a
            href="/terms"
            className="min-h-[40px] inline-flex items-center hover:text-light-primary dark:hover:text-[#9ED1BD] transition-colors"
          >
            Terms of Service
          </a>
          <a
            href="/privacy"
            className="min-h-[40px] inline-flex items-center hover:text-light-primary dark:hover:text-[#9ED1BD] transition-colors"
          >
            Privacy Policy
          </a>
        </div>
      </footer>
    </div>
  );
}
