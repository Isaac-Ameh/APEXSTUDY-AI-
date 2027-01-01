import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { LearningStyle, StudyGoal, UserAccount } from '../types';
import { APEXSTUDY_SUPPORT_WHATSAPP_URL, ApexEmblem } from '../components/ApexBrandLogo';
import { ApexOwlAvatar, ApexOwlMood } from '../components/ApexOwlAvatar';
import {
  DAILY_GOAL_OPTIONS,
  FACULTY_OPTIONS,
  LEARNING_STYLE_OPTIONS,
  LEVEL_OPTIONS,
  STUDY_GOAL_OPTIONS,
  UNIVERSITY_QUICK_PICKS,
  getDepartmentPlaceholderForFaculty,
  getLearningStyleLabel,
  getShortLevelLabel,
  isFirstYearLevel,
} from '../lib/onboarding';
import { captureReferralFromUrl, normalizeClientReferralCode } from '../lib/referrals';
import { lookupReferralCodeApi } from '../lib/api';
import { LegalDocTab, LegalModal } from '../components/LegalModal';
import { PWAInstallPrompt } from '../components/PWAInstallPrompt';

export interface OnboardingCompletionResult {
  institution: string;
  studyLevel: string;
  faculty: string;
  department: string;
  studyGoal: StudyGoal;
  studyGoals?: StudyGoal[];
  learningStyle: LearningStyle;
  starterCourseIds: string[];
  joinedWhatsApp: boolean;
  whatsappPhone: string;
  studyReminderEnabled: boolean;
  studyReminderTime: string;
  studyReminderTimezone: string;
  referredByCode?: string;
  dailyGoalMinutes?: number;
  upcomingExam?: {
    courseCode: string;
    title: string;
    examDate: string;
  };
  launchAction?: 'home' | 'create-workspace' | 'starter-course';
  starterCourseId?: string;
}

interface OnboardingViewProps {
  user: UserAccount;
  onComplete: (result: OnboardingCompletionResult) => Promise<void> | void;
}

const TOTAL_INPUT_STEPS = 6;

const REMINDER_PRESETS: Array<{ value: string; label: string; emoji: string }> = [
  { value: '06:00', label: '6:00 AM', emoji: '🌅' },
  { value: '16:00', label: '4:00 PM', emoji: '☀️' },
  { value: '20:00', label: '8:00 PM', emoji: '🌙' },
  { value: '22:00', label: '10:00 PM', emoji: '🦉' },
];

function formatTime12h(time24: string): string {
  const match = time24.match(/^(\d{2}):(\d{2})$/);
  if (!match) return time24;
  const h = Number(match[1]);
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${match[2]} ${suffix}`;
}

function detectBrowserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Lagos';
  } catch {
    return 'Africa/Lagos';
  }
}

export function OnboardingView({ user, onComplete }: OnboardingViewProps) {
  const prefersReducedMotion = useReducedMotion();
  const [step, setStep] = useState<number>(1); // 1..6 input steps, 7 = animated personalization reveal
  const [direction, setDirection] = useState<1 | -1>(1);
  const [saving, setSaving] = useState(false);
  const [buildStage, setBuildStage] = useState<number>(0);

  const initialUni =
    user.institution && user.institution !== 'University'
      ? user.institution
      : 'University of Benin (UNIBEN)';
  const isPresetUni = UNIVERSITY_QUICK_PICKS.includes(initialUni);

  const initialFacultyRaw = (user.faculty || '').trim();
  const isPresetFaculty =
    !initialFacultyRaw || (FACULTY_OPTIONS.includes(initialFacultyRaw) && initialFacultyRaw !== 'Other');

  const [selectedUniPreset, setSelectedUniPreset] = useState<string>(isPresetUni ? initialUni : 'Other');
  const [customInstitution, setCustomInstitution] = useState<string>(isPresetUni ? '' : initialUni);
  const parsedExistingLevel = LEVEL_OPTIONS.find((opt) => (user.studyLevel || '').startsWith(opt));
  const [level, setLevel] = useState<string>(parsedExistingLevel || '100 Level');
  const [selectedFacultyPreset, setSelectedFacultyPreset] = useState<string>(
    isPresetFaculty ? initialFacultyRaw || 'Computing' : 'Other'
  );
  const [customFaculty, setCustomFaculty] = useState<string>(isPresetFaculty ? '' : initialFacultyRaw);
  const [department, setDepartment] = useState<string>(user.department || '');

  const [studyGoals, setStudyGoals] = useState<StudyGoal[]>(() => {
    if (Array.isArray(user.studyGoals) && user.studyGoals.length > 0) {
      return user.studyGoals;
    }
    return [user.studyGoal || 'ace_exams'];
  });
  const [learningStyle, setLearningStyle] = useState<LearningStyle>(
    user.learningStyle || 'step_by_step'
  );
  const [dailyGoalMinutes, setDailyGoalMinutes] = useState<number>(20);
  const [studyReminderEnabled, setStudyReminderEnabled] = useState<boolean>(
    user.settings?.studyReminders ?? true
  );
  const [studyReminderTime, setStudyReminderTime] = useState<string>(
    user.settings?.studyReminderTime || '20:00'
  );
  const [whatsappPhone, setWhatsappPhone] = useState<string>(user.whatsappPhone || '');
  const [joinedWhatsApp, setJoinedWhatsApp] = useState<boolean>(Boolean(user.joinedWhatsApp));
  const autoAdvanceTimerRef = useRef<number | null>(null);

  // Optional exam countdown & referral code
  const [showExamDateInput, setShowExamDateInput] = useState(false);
  const [examCourseCode, setExamCourseCode] = useState('');
  const [examDate, setExamDate] = useState('');

  const capturedReferral = useMemo(
    () => user.referredByCode || captureReferralFromUrl() || '',
    [user.referredByCode]
  );
  const [showReferralInput, setShowReferralInput] = useState<boolean>(Boolean(capturedReferral));
  const [referralCodeInput, setReferralCodeInput] = useState<string>(capturedReferral);
  const [verifiedPartnerName, setVerifiedPartnerName] = useState<string | null>(null);

  const [browserNotifState, setBrowserNotifState] = useState<
    'default' | 'granted' | 'denied' | 'unsupported'
  >(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return window.Notification.permission;
  });

  const [stepError, setStepError] = useState<string | null>(null);
  const [agreedToLegal, setAgreedToLegal] = useState<boolean>(Boolean(user.onboardingCompleted));
  const [legalModal, setLegalModal] = useState<LegalDocTab | null>(null);

  useEffect(() => {
    const normalized = normalizeClientReferralCode(referralCodeInput);
    if (!normalized) {
      setVerifiedPartnerName(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void lookupReferralCodeApi(normalized).then((res) => {
        if (!cancelled) {
          setVerifiedPartnerName(res.valid && res.partnerName ? res.partnerName : null);
        }
      });
    }, 280);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [referralCodeInput]);

  const effectiveInstitution =
    selectedUniPreset === 'Other'
      ? customInstitution.trim() || 'University'
      : selectedUniPreset;

  const effectiveFaculty =
    selectedFacultyPreset === 'Other'
      ? customFaculty.trim() || 'Other'
      : selectedFacultyPreset;

  const firstName = (user.fullName || 'Friend').trim().split(/\s+/)[0];
  const shortLevel = getShortLevelLabel(level);
  const is100Level = isFirstYearLevel(level);

  const companionBubble = useMemo<{ text: string; mood: ApexOwlMood }>(() => {
    switch (step) {
      case 1:
        return {
          text: `Hey ${firstName}! Let's set up your study space in 30 seconds. First, which school do you attend?`,
          mood: 'curious',
        };
      case 2:
        return {
          text: `Nice! Now tell me your level and faculty so we only show courses made for you.`,
          mood: 'focused',
        };
      case 3:
        return {
          text: `Got it — ${shortLevel}! What are your goals this semester? Pick as many as fit you.`,
          mood: 'focused',
        };
      case 4:
        return {
          text: `How do you like your AI tutor to explain hard topics? Tap your favorite style.`,
          mood: 'teaching',
        };
      case 5:
        return {
          text: `Even 10 minutes a day beats overnight reading. Pick your daily target!`,
          mood: 'encouraging',
        };
      case 6:
        return {
          text: `Almost done! Stay connected on WhatsApp if you like, then let's build your study plan.`,
          mood: agreedToLegal ? 'celebrating' : 'curious',
        };
      default:
        return {
          text: `Putting everything together just for you, ${firstName}...`,
          mood: buildStage >= 3 ? 'celebrating' : 'thinking',
        };
    }
  }, [step, firstName, shortLevel, agreedToLegal, buildStage]);

  useEffect(() => {
    return () => {
      if (autoAdvanceTimerRef.current !== null) {
        window.clearTimeout(autoAdvanceTimerRef.current);
      }
    };
  }, []);

  const clearPendingAutoAdvance = () => {
    if (autoAdvanceTimerRef.current !== null) {
      window.clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }
  };

  const scheduleAutoAdvance = (targetNextStep: number) => {
    clearPendingAutoAdvance();
    autoAdvanceTimerRef.current = window.setTimeout(() => {
      autoAdvanceTimerRef.current = null;
      setStepError(null);
      setDirection(1);
      setStep(targetNextStep);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }, prefersReducedMotion ? 60 : 210);
  };

  const toggleStudyGoal = (goalId: StudyGoal) => {
    setStudyGoals((prev) => {
      if (prev.includes(goalId)) {
        return prev.length > 1 ? prev.filter((g) => g !== goalId) : prev;
      }
      return [...prev, goalId];
    });
  };

  const requestBrowserNotifications = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setBrowserNotifState('unsupported');
      return;
    }
    try {
      const result = await window.Notification.requestPermission();
      setBrowserNotifState(result);
    } catch {
      setBrowserNotifState('denied');
    }
  };

  const goNext = () => {
    clearPendingAutoAdvance();
    setStepError(null);
    if (step === 1 && selectedUniPreset === 'Other' && !customInstitution.trim()) {
      setStepError('Please type your university or school name to continue.');
      return;
    }
    if (step === 2 && selectedFacultyPreset === 'Other' && !customFaculty.trim()) {
      setStepError('Please type your faculty name to continue.');
      return;
    }
    setDirection(1);
    setStep((s) => Math.min(TOTAL_INPUT_STEPS, s + 1));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const goBack = () => {
    clearPendingAutoAdvance();
    setStepError(null);
    setDirection(-1);
    setStep((s) => Math.max(1, s - 1));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const finishAndLaunchPersonalization = async () => {
    if (saving) return;
    setStepError(null);

    if (!agreedToLegal) {
      setStepError('Please tick the box below to accept the Terms and Privacy Policy.');
      return;
    }

    setSaving(true);
    setDirection(1);
    setStep(7);
    setBuildStage(0);

    const combinedStudyLevel = department.trim()
      ? `${level} · ${department.trim()}`
      : `${level} · ${effectiveFaculty}`;
    const cleanExamCode = examCourseCode.trim().toUpperCase();

    const primaryStudyGoal: StudyGoal = studyGoals[0] || 'ace_exams';

    const payload: OnboardingCompletionResult = {
      institution: effectiveInstitution,
      studyLevel: combinedStudyLevel,
      faculty: effectiveFaculty,
      department: department.trim(),
      studyGoal: primaryStudyGoal,
      studyGoals,
      learningStyle,
      starterCourseIds: [],
      joinedWhatsApp,
      whatsappPhone: whatsappPhone.trim(),
      studyReminderEnabled,
      studyReminderTime,
      studyReminderTimezone: detectBrowserTimezone(),
      referredByCode: normalizeClientReferralCode(referralCodeInput) || undefined,
      dailyGoalMinutes,
      upcomingExam:
        cleanExamCode && examDate
          ? { courseCode: cleanExamCode, title: cleanExamCode, examDate }
          : undefined,
      launchAction: 'home',
    };

    // Animated step-by-step personalization sequence (Duolingo / Palas AI style)
    const stageDelay = prefersReducedMotion ? 160 : 540;
    await new Promise((resolve) => setTimeout(resolve, stageDelay));
    setBuildStage(1);
    await new Promise((resolve) => setTimeout(resolve, stageDelay));
    setBuildStage(2);
    await new Promise((resolve) => setTimeout(resolve, stageDelay));
    setBuildStage(3);
    await new Promise((resolve) => setTimeout(resolve, prefersReducedMotion ? 160 : 620));

    try {
      await onComplete(payload);
    } finally {
      setSaving(false);
    }
  };

  const progressPercent = step >= 7 ? 100 : (step / TOTAL_INPUT_STEPS) * 100;
  const todayMinDate = new Date().toISOString().split('T')[0];

  const personalizationSteps = [
    {
      label: `Setting up your ${effectiveInstitution} (${shortLevel}) space`,
      done: buildStage >= 1,
      active: buildStage === 0,
    },
    {
      label: is100Level
        ? 'Loading ready-made 100-level courses & PDF study tools'
        : `Keeping your ${shortLevel} dashboard focused on your own lecture notes`,
      done: buildStage >= 2,
      active: buildStage === 1,
    },
    {
      label: `Tuning your AI tutor to "${getLearningStyleLabel(learningStyle)}"`,
      done: buildStage >= 3,
      active: buildStage === 2,
    },
    {
      label: `Adding you to ${effectiveInstitution} Weekly Rankings 🏆`,
      done: buildStage >= 3,
      active: buildStage >= 3,
    },
  ];

  return (
    <div className="min-h-[100dvh] w-full bg-white dark:bg-black text-light-on-surface dark:text-dark-on-surface flex flex-col transition-colors duration-200">
      {/* Slim Spring-Animated Top Progress Header */}
      <header className="sticky top-0 z-20 bg-white/95 dark:bg-black/95 backdrop-blur-md border-b border-light-outline-variant/75 dark:border-dark-outline-variant/75">
        <div className="max-w-2xl mx-auto px-4 md:px-6 h-14 flex items-center gap-3">
          {step > 1 && step <= TOTAL_INPUT_STEPS ? (
            <button
              type="button"
              onClick={goBack}
              aria-label="Go back"
              className="w-10 h-10 -ml-2 inline-flex items-center justify-center rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition-colors shrink-0"
            >
              <span className="material-symbols-outlined text-[20px]">arrow_back</span>
            </button>
          ) : (
            <div className="w-8 h-8 flex items-center justify-center shrink-0">
              <ApexEmblem className="w-7 h-7" decorative />
            </div>
          )}

          <div
            className="flex-1 h-2.5 rounded-full bg-light-surface-container-high dark:bg-[#1A1A1F] overflow-hidden"
            role="progressbar"
            aria-valuemin={1}
            aria-valuemax={TOTAL_INPUT_STEPS}
            aria-valuenow={Math.min(step, TOTAL_INPUT_STEPS)}
            aria-label={`Setup step ${Math.min(step, TOTAL_INPUT_STEPS)} of ${TOTAL_INPUT_STEPS}`}
          >
            <motion.div
              className="h-full rounded-full bg-light-primary dark:bg-dark-primary"
              initial={false}
              animate={{ scaleX: progressPercent / 100 }}
              transition={{ type: 'spring', stiffness: 260, damping: 28 }}
              style={{ transformOrigin: 'left center' }}
            />
          </div>

          <span className="font-mono text-xs tabular-nums text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0">
            {step >= 7 ? 'Ready' : `${step}/${TOTAL_INPUT_STEPS}`}
          </span>
        </div>
      </header>

      {/* Main Step Stage */}
      <main className="flex-1 w-full max-w-2xl mx-auto px-4 md:px-6 pt-6 pb-28 flex flex-col">
        {/* ApexStudy AI Owl Companion Bubble (always synced to active step) */}
        {step <= TOTAL_INPUT_STEPS && (
          <div className="mb-6 flex items-center gap-3.5">
            <div className="shrink-0">
              <ApexOwlAvatar mood={companionBubble.mood} size="md" />
            </div>
            <div className="relative flex-1 rounded-2xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-[#0D0D10] px-4 py-3">
              <p className="font-body text-sm md:text-[15px] text-light-on-surface dark:text-dark-on-surface leading-relaxed">
                {companionBubble.text}
              </p>
            </div>
          </div>
        )}

        <AnimatePresence mode="wait" initial={false}>
          {/* STEP 1: University */}
          {step === 1 && (
            <motion.section
              key="step-1"
              initial={prefersReducedMotion ? false : { opacity: 0, x: direction * 28 }}
              animate={{ opacity: 1, x: 0 }}
              exit={prefersReducedMotion ? undefined : { opacity: 0, x: direction * -28 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="flex flex-col gap-4"
            >
              <h1 className="font-headline text-headline-md md:text-headline-lg text-light-on-surface dark:text-dark-on-surface text-balance">
                Which university or school are you in?
              </h1>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {[...UNIVERSITY_QUICK_PICKS, 'Other'].map((uni) => {
                  const active = selectedUniPreset === uni;
                  return (
                    <motion.button
                      key={uni}
                      type="button"
                      whileTap={prefersReducedMotion ? undefined : { scale: 0.985 }}
                      onClick={() => {
                        setSelectedUniPreset(uni);
                        setStepError(null);
                        if (uni !== 'Other') {
                          scheduleAutoAdvance(2);
                        } else {
                          clearPendingAutoAdvance();
                        }
                      }}
                      className={`min-h-[52px] px-4 py-3 rounded-xl border-2 text-left font-label text-sm transition-colors flex items-center justify-between gap-2 ${
                        active
                          ? 'border-light-primary dark:border-dark-primary bg-light-primary/8 dark:bg-dark-primary/15 text-light-on-surface dark:text-dark-on-surface'
                          : 'border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-[#0B0B0E] text-light-on-surface dark:text-dark-on-surface hover:border-light-outline'
                      }`}
                    >
                      <span className="truncate">
                        {uni === 'Other' ? 'Other university, polytechnic, or college' : uni}
                      </span>
                      {active && (
                        <span className="material-symbols-outlined text-[20px] text-light-primary dark:text-dark-primary shrink-0">
                          check_circle
                        </span>
                      )}
                    </motion.button>
                  );
                })}
              </div>

              {selectedUniPreset === 'Other' && (
                <motion.input
                  initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  type="text"
                  value={customInstitution}
                  onChange={(e) => {
                    setCustomInstitution(e.target.value);
                    setStepError(null);
                  }}
                  placeholder="Type your school name (e.g. DELSU, UNIZIK, YABATECH)"
                  className="min-h-[48px] w-full rounded-xl border-2 border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-[#0B0B0E] px-4 py-3 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary dark:focus:border-dark-primary focus:outline-none"
                />
              )}
            </motion.section>
          )}

          {/* STEP 2: Level & Faculty */}
          {step === 2 && (
            <motion.section
              key="step-2"
              initial={prefersReducedMotion ? false : { opacity: 0, x: direction * 28 }}
              animate={{ opacity: 1, x: 0 }}
              exit={prefersReducedMotion ? undefined : { opacity: 0, x: direction * -28 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="flex flex-col gap-6"
            >
              <div className="flex flex-col gap-2.5">
                <h1 className="font-headline text-headline-md md:text-headline-lg text-light-on-surface dark:text-dark-on-surface text-balance">
                  What level are you in right now?
                </h1>
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-2.5">
                  {LEVEL_OPTIONS.map((lvl) => {
                    const active = level === lvl;
                    return (
                      <motion.button
                        key={lvl}
                        type="button"
                        whileTap={prefersReducedMotion ? undefined : { scale: 0.96 }}
                        onClick={() => setLevel(lvl)}
                        className={`min-h-[52px] px-3 py-2.5 rounded-xl border-2 font-headline text-base transition-colors whitespace-nowrap ${
                          active
                            ? 'border-light-primary dark:border-dark-primary bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                            : 'border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-[#0B0B0E] text-light-on-surface dark:text-dark-on-surface hover:border-light-outline'
                        }`}
                      >
                        {lvl.replace(' Level', 'L')}
                      </motion.button>
                    );
                  })}
                </div>
                <p className="font-body text-xs sm:text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {is100Level
                    ? 'You will get ready-made 100-level courses plus unlimited room to upload your own PDFs.'
                    : `We will keep your ${shortLevel} dashboard focused on your own lecture PDFs and past questions (no 100-level clutter).`}
                </p>
              </div>

              <div className="flex flex-col gap-2.5">
                <span className="font-label text-sm text-light-on-surface dark:text-dark-on-surface">
                  Your Faculty
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {FACULTY_OPTIONS.map((fac) => {
                    const active = selectedFacultyPreset === fac;
                    return (
                      <button
                        key={fac}
                        type="button"
                        onClick={() => {
                          setSelectedFacultyPreset(fac);
                          setStepError(null);
                        }}
                        className={`min-h-[46px] px-3.5 py-2 rounded-xl border-2 text-left font-label text-xs sm:text-sm transition-colors flex items-center justify-between gap-1.5 ${
                          active
                            ? 'border-light-primary dark:border-dark-primary bg-light-primary/8 dark:bg-dark-primary/15 text-light-on-surface dark:text-dark-on-surface'
                            : 'border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-[#0B0B0E] text-light-on-surface-variant dark:text-dark-on-surface-variant hover:border-light-outline'
                        }`}
                      >
                        <span className="truncate">{fac}</span>
                        {active && (
                          <span className="material-symbols-outlined text-[16px] text-light-primary dark:text-dark-primary shrink-0">
                            check
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                {selectedFacultyPreset === 'Other' && (
                  <input
                    type="text"
                    value={customFaculty}
                    onChange={(e) => {
                      setCustomFaculty(e.target.value);
                      setStepError(null);
                    }}
                    placeholder="Type your faculty (e.g. Agriculture, Environmental Sciences)"
                    className="min-h-[46px] w-full rounded-xl border-2 border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-[#0B0B0E] px-4 py-2.5 font-body text-sm text-light-on-surface dark:text-dark-on-surface focus:border-light-primary dark:focus:border-dark-primary focus:outline-none"
                  />
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="onboarding-department"
                  className="font-label text-sm text-light-on-surface dark:text-dark-on-surface"
                >
                  Department{' '}
                  <span className="font-normal text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    (optional)
                  </span>
                </label>
                <input
                  id="onboarding-department"
                  type="text"
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  placeholder={getDepartmentPlaceholderForFaculty(selectedFacultyPreset)}
                  className="min-h-[46px] w-full rounded-xl border-2 border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-[#0B0B0E] px-4 py-2.5 font-body text-sm text-light-on-surface dark:text-dark-on-surface focus:border-light-primary dark:focus:border-dark-primary focus:outline-none"
                />
              </div>
            </motion.section>
          )}

          {/* STEP 3: Main Semester Goal */}
          {step === 3 && (
            <motion.section
              key="step-3"
              initial={prefersReducedMotion ? false : { opacity: 0, x: direction * 28 }}
              animate={{ opacity: 1, x: 0 }}
              exit={prefersReducedMotion ? undefined : { opacity: 0, x: direction * -28 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="flex flex-col gap-4"
            >
              <div className="flex flex-col gap-1">
                <h1 className="font-headline text-headline-md md:text-headline-lg text-light-on-surface dark:text-dark-on-surface text-balance">
                  What are your goals this semester?
                </h1>
                <p className="font-body text-xs sm:text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Select all that apply · {studyGoals.length} selected
                </p>
              </div>

              <div className="flex flex-col gap-3">
                {STUDY_GOAL_OPTIONS.map((option) => {
                  const active = studyGoals.includes(option.id);
                  return (
                    <motion.button
                      key={option.id}
                      type="button"
                      aria-pressed={active}
                      whileTap={prefersReducedMotion ? undefined : { scale: 0.985 }}
                      onClick={() => toggleStudyGoal(option.id)}
                      className={`p-4 rounded-2xl border-2 text-left flex items-center gap-4 transition-colors ${
                        active
                          ? 'border-light-primary dark:border-dark-primary bg-light-primary/8 dark:bg-dark-primary/15'
                          : 'border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-[#0B0B0E] hover:border-light-outline'
                      }`}
                    >
                      <span
                        className={`w-11 h-11 rounded-xl inline-flex items-center justify-center shrink-0 transition-colors ${
                          active
                            ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                            : 'bg-light-surface-container dark:bg-[#16161A] text-light-primary dark:text-dark-primary'
                        }`}
                      >
                        <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                          {option.icon}
                        </span>
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="font-label text-sm sm:text-base text-light-on-surface dark:text-dark-on-surface leading-snug">
                          {option.title}
                        </div>
                        <div className="font-body text-xs sm:text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5 leading-relaxed">
                          {option.description}
                        </div>
                      </div>
                      <span
                        className={`material-symbols-outlined text-[22px] shrink-0 transition-colors ${
                          active
                            ? 'text-light-primary dark:text-dark-primary'
                            : 'text-light-outline-variant dark:text-dark-outline-variant'
                        }`}
                        aria-hidden="true"
                      >
                        {active ? 'check_circle' : 'radio_button_unchecked'}
                      </span>
                    </motion.button>
                  );
                })}
              </div>
            </motion.section>
          )}

          {/* STEP 4: Preferred Tutor Style */}
          {step === 4 && (
            <motion.section
              key="step-4"
              initial={prefersReducedMotion ? false : { opacity: 0, x: direction * 28 }}
              animate={{ opacity: 1, x: 0 }}
              exit={prefersReducedMotion ? undefined : { opacity: 0, x: direction * -28 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="flex flex-col gap-4"
            >
              <h1 className="font-headline text-headline-md md:text-headline-lg text-light-on-surface dark:text-dark-on-surface text-balance">
                How should your AI tutor teach you?
              </h1>

              <div className="flex flex-col gap-3">
                {LEARNING_STYLE_OPTIONS.map((option) => {
                  const active = learningStyle === option.id;
                  return (
                    <motion.button
                      key={option.id}
                      type="button"
                      whileTap={prefersReducedMotion ? undefined : { scale: 0.985 }}
                      onClick={() => {
                        setLearningStyle(option.id);
                        scheduleAutoAdvance(5);
                      }}
                      className={`p-4 rounded-2xl border-2 text-left flex items-center gap-4 transition-colors ${
                        active
                          ? 'border-light-primary dark:border-dark-primary bg-light-primary/8 dark:bg-dark-primary/15'
                          : 'border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-[#0B0B0E] hover:border-light-outline'
                      }`}
                    >
                      <span
                        className={`w-11 h-11 rounded-xl inline-flex items-center justify-center shrink-0 transition-colors ${
                          active
                            ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                            : 'bg-light-surface-container dark:bg-[#16161A] text-light-primary dark:text-dark-primary'
                        }`}
                      >
                        <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                          {option.icon}
                        </span>
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="font-label text-sm sm:text-base text-light-on-surface dark:text-dark-on-surface leading-snug">
                          {option.title}
                        </div>
                        <div className="font-body text-xs sm:text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5 leading-relaxed">
                          {option.description}
                        </div>
                      </div>
                      {active && (
                        <span className="material-symbols-outlined text-[22px] text-light-primary dark:text-dark-primary shrink-0">
                          check_circle
                        </span>
                      )}
                    </motion.button>
                  );
                })}
              </div>
            </motion.section>
          )}

          {/* STEP 5: Daily Study Pace & Reminders */}
          {step === 5 && (
            <motion.section
              key="step-5"
              initial={prefersReducedMotion ? false : { opacity: 0, x: direction * 28 }}
              animate={{ opacity: 1, x: 0 }}
              exit={prefersReducedMotion ? undefined : { opacity: 0, x: direction * -28 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="flex flex-col gap-6"
            >
              <div className="flex flex-col gap-3">
                <h1 className="font-headline text-headline-md md:text-headline-lg text-light-on-surface dark:text-dark-on-surface text-balance">
                  Pick your daily study target
                </h1>
                <p className="font-body text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  You can change this anytime. We also give you 1 free Streak Freeze every week just in case a day gets busy.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {DAILY_GOAL_OPTIONS.map((opt) => {
                    const active = dailyGoalMinutes === opt.minutes;
                    return (
                      <motion.button
                        key={opt.minutes}
                        type="button"
                        whileTap={prefersReducedMotion ? undefined : { scale: 0.97 }}
                        onClick={() => setDailyGoalMinutes(opt.minutes)}
                        className={`min-h-[76px] p-4 rounded-2xl border-2 text-left transition-colors ${
                          active
                            ? 'border-light-primary dark:border-dark-primary bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                            : 'border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-[#0B0B0E] text-light-on-surface dark:text-dark-on-surface hover:border-light-outline'
                        }`}
                      >
                        <div className="font-headline text-xl tabular-nums">{opt.label} / day</div>
                        <div
                          className={`font-body text-xs mt-1 ${
                            active
                              ? 'text-light-on-primary/80 dark:text-dark-on-primary/80'
                              : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                          }`}
                        >
                          {opt.tagline}
                        </div>
                      </motion.button>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-2xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-[#0B0B0E] p-4 sm:p-5 flex flex-col gap-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-label text-sm text-light-on-surface dark:text-dark-on-surface">
                    When should we remind you to study?
                  </span>
                  {studyReminderEnabled && browserNotifState === 'default' && (
                    <button
                      type="button"
                      onClick={() => void requestBrowserNotifications()}
                      className="inline-flex items-center gap-1 font-label text-xs text-light-primary dark:text-dark-primary hover:underline"
                    >
                      <span className="material-symbols-outlined text-[15px]">notifications_active</span>
                      Turn on browser alerts
                    </button>
                  )}
                  {studyReminderEnabled && browserNotifState === 'granted' && (
                    <span className="font-body text-xs text-emerald-600 dark:text-emerald-400">
                      Browser alerts on · {formatTime12h(studyReminderTime)}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setStudyReminderEnabled(false)}
                    className={`min-h-[42px] px-3.5 py-2 rounded-xl border-2 font-label text-xs sm:text-sm transition-colors ${
                      !studyReminderEnabled
                        ? 'border-light-primary dark:border-dark-primary bg-light-primary/10 dark:bg-dark-primary/15 text-light-primary dark:text-dark-primary'
                        : 'border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-black text-light-on-surface-variant dark:text-dark-on-surface-variant'
                    }`}
                  >
                    No reminders
                  </button>
                  {REMINDER_PRESETS.map((preset) => {
                    const active = studyReminderEnabled && studyReminderTime === preset.value;
                    return (
                      <button
                        key={preset.value}
                        type="button"
                        onClick={() => {
                          setStudyReminderEnabled(true);
                          setStudyReminderTime(preset.value);
                        }}
                        className={`min-h-[42px] px-3.5 py-2 rounded-xl border-2 font-label text-xs sm:text-sm transition-colors whitespace-nowrap ${
                          active
                            ? 'border-light-primary dark:border-dark-primary bg-light-primary/10 dark:bg-dark-primary/15 text-light-primary dark:text-dark-primary'
                            : 'border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-black text-light-on-surface dark:text-dark-on-surface'
                        }`}
                      >
                        {preset.emoji} {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </motion.section>
          )}

          {/* STEP 6: Optional Extras & Agreement */}
          {step === 6 && (
            <motion.section
              key="step-6"
              initial={prefersReducedMotion ? false : { opacity: 0, x: direction * 28 }}
              animate={{ opacity: 1, x: 0 }}
              exit={prefersReducedMotion ? undefined : { opacity: 0, x: direction * -28 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="flex flex-col gap-5"
            >
              <h1 className="font-headline text-headline-md md:text-headline-lg text-light-on-surface dark:text-dark-on-surface text-balance">
                You are almost set, {firstName}!
              </h1>

              {/* Clean Summary Strip */}
              <div className="rounded-2xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-[#0B0B0E] p-4 flex flex-col gap-2">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-body text-light-on-surface dark:text-dark-on-surface">
                  <span className="font-label">{effectiveInstitution}</span>
                  <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">·</span>
                  <span>{shortLevel}</span>
                  <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">·</span>
                  <span>{department.trim() || effectiveFaculty}</span>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-body text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  <span>{getLearningStyleLabel(learningStyle)}</span>
                  <span>·</span>
                  <span className="font-mono tabular-nums text-amber-600 dark:text-amber-400 font-medium">
                    {dailyGoalMinutes} min/day goal
                  </span>
                </div>
              </div>

              {/* WhatsApp Phone Number & Community Group */}
              <div className="rounded-2xl border border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-[#0B0B0E] p-4 flex flex-col gap-3.5">
                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="onboarding-whatsapp-phone"
                    className="font-label text-sm text-light-on-surface dark:text-dark-on-surface flex items-center gap-2"
                  >
                    <span className="material-symbols-outlined text-[18px] text-light-primary dark:text-dark-primary" aria-hidden="true">
                      chat
                    </span>
                    <span>WhatsApp number</span>
                    <span className="font-body text-xs font-normal text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      (optional)
                    </span>
                  </label>
                  <p className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Get exam alerts, past-question drops, and direct support when you need help.
                  </p>
                  <input
                    id="onboarding-whatsapp-phone"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    value={whatsappPhone}
                    onChange={(e) => setWhatsappPhone(e.target.value)}
                    placeholder="e.g. 0801 234 5678"
                    className="mt-1 min-h-[46px] w-full rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-black px-3.5 py-2 font-body text-sm text-light-on-surface dark:text-dark-on-surface focus:border-light-primary dark:focus:border-dark-primary focus:outline-none"
                  />
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-2.5 border-t border-light-outline-variant/60 dark:border-dark-outline-variant/60">
                  <div className="min-w-0">
                    <p className="font-label text-sm text-light-on-surface dark:text-dark-on-surface">
                      ApexStudy AI WhatsApp Community
                    </p>
                    <p className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Join fellow students for study tips, new course drops &amp; exam prep updates.
                    </p>
                  </div>
                  <a
                    href={APEXSTUDY_SUPPORT_WHATSAPP_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setJoinedWhatsApp(true)}
                    className={`min-h-[42px] px-4 py-2 rounded-full font-label text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                      joinedWhatsApp
                        ? 'border border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                        : 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary hover:opacity-90'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                      {joinedWhatsApp ? 'check_circle' : 'groups'}
                    </span>
                    <span>{joinedWhatsApp ? 'Joined WhatsApp Group' : 'Join WhatsApp Group'}</span>
                  </a>
                </div>
              </div>

              {/* Optional Collapsible Extras */}
              <div className="flex flex-col gap-2.5">
                <div className="rounded-2xl border border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-[#0B0B0E] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowExamDateInput((v) => !v)}
                    className="w-full min-h-[50px] px-4 py-3 flex items-center justify-between gap-2 text-left"
                  >
                    <span className="font-label text-sm text-light-on-surface dark:text-dark-on-surface flex items-center gap-2">
                      <span className="material-symbols-outlined text-[18px] text-light-primary dark:text-dark-primary">
                        event
                      </span>
                      Got a test or exam coming up?{' '}
                      <span className="font-body text-xs font-normal text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        (optional)
                      </span>
                    </span>
                    <span className="material-symbols-outlined text-[18px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      {showExamDateInput ? 'expand_less' : 'expand_more'}
                    </span>
                  </button>
                  {showExamDateInput && (
                    <div className="px-4 pb-4 pt-2 border-t border-light-outline-variant/60 dark:border-dark-outline-variant/60 grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="flex flex-col gap-1">
                        <label
                          htmlFor="onboarding-exam-code"
                          className="font-label text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant"
                        >
                          Course code
                        </label>
                        <input
                          id="onboarding-exam-code"
                          type="text"
                          value={examCourseCode}
                          onChange={(e) => setExamCourseCode(e.target.value.toUpperCase())}
                          placeholder="e.g. CSC 201 or MTH 110"
                          className="min-h-[44px] rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-black px-3 py-2 font-mono text-sm uppercase text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:outline-none"
                        />
                      </div>
                      <div className="flex flex-col gap-1">
                        <label
                          htmlFor="onboarding-exam-date"
                          className="font-label text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant"
                        >
                          Test or exam date
                        </label>
                        <input
                          id="onboarding-exam-date"
                          type="date"
                          min={todayMinDate}
                          value={examDate}
                          onChange={(e) => setExamDate(e.target.value)}
                          className="min-h-[44px] rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-black px-3 py-2 font-mono text-sm text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:outline-none"
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div className="rounded-2xl border border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-[#0B0B0E] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowReferralInput((v) => !v)}
                    className="w-full min-h-[50px] px-4 py-3 flex items-center justify-between gap-2 text-left"
                  >
                    <span className="font-label text-sm text-light-on-surface dark:text-dark-on-surface flex items-center gap-2">
                      <span className="material-symbols-outlined text-[18px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        redeem
                      </span>
                      Have an invite or ambassador code?{' '}
                      <span className="font-body text-xs font-normal text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        (optional)
                      </span>
                    </span>
                    <span className="material-symbols-outlined text-[18px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      {showReferralInput ? 'expand_less' : 'expand_more'}
                    </span>
                  </button>
                  {showReferralInput && (
                    <div className="px-4 pb-4 pt-2 border-t border-light-outline-variant/60 dark:border-dark-outline-variant/60 flex flex-col gap-1.5">
                      <input
                        id="onboarding-referral-code"
                        type="text"
                        value={referralCodeInput}
                        onChange={(e) => setReferralCodeInput(e.target.value.toUpperCase())}
                        placeholder="e.g. CHISOM or BIOTUTORS"
                        className="min-h-[44px] w-full rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-black px-3.5 py-2 font-mono text-sm uppercase text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:outline-none"
                      />
                      {verifiedPartnerName && (
                        <span className="inline-flex items-center gap-1 font-label text-xs text-emerald-600 dark:text-emerald-400">
                          <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                            verified
                          </span>
                          <span>{verifiedPartnerName} · 10% off 1st upgrade applied</span>
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Optional Phone Home-Screen Install Guide (auto-hides if already installed) */}
              <PWAInstallPrompt variant="onboarding" />

              {/* Terms Checkbox */}
              <div className="rounded-2xl border border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-[#0B0B0E] p-4 flex flex-col gap-2">
                <label className="flex items-start gap-3 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={agreedToLegal}
                    onChange={(e) => {
                      setAgreedToLegal(e.target.checked);
                      if (stepError) setStepError(null);
                    }}
                    className="mt-0.5 h-5 w-5 rounded border-light-outline text-light-primary focus:ring-light-primary shrink-0 accent-light-primary dark:accent-dark-primary"
                  />
                  <span className="font-body text-xs sm:text-sm text-light-on-surface dark:text-dark-on-surface leading-relaxed">
                    I agree to the{' '}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        setLegalModal('terms');
                      }}
                      className="font-label text-light-primary dark:text-dark-primary underline underline-offset-2"
                    >
                      Terms of Service
                    </button>{' '}
                    and{' '}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        setLegalModal('privacy');
                      }}
                      className="font-label text-light-primary dark:text-dark-primary underline underline-offset-2"
                    >
                      Privacy Policy
                    </button>
                    . (No surprise auto-debits — you only pay if you choose to upgrade.)
                  </span>
                </label>
              </div>
            </motion.section>
          )}

          {/* STEP 7: Animated Personalization Sequence */}
          {step === 7 && (
            <motion.section
              key="step-7"
              initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
              className="flex-1 flex flex-col items-center justify-center text-center gap-6 py-8"
            >
              <ApexOwlAvatar mood={buildStage >= 3 ? 'celebrating' : 'thinking'} size="lg" />

              <div className="flex flex-col gap-1.5 max-w-md">
                <h1 className="font-headline text-headline-md md:text-headline-lg text-light-on-surface dark:text-dark-on-surface">
                  Building your study plan, {firstName}...
                </h1>
                <p className="font-body text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Right after this, we will give you a quick 60-second spotlight tour of every feature.
                </p>
              </div>

              <div className="w-full max-w-md rounded-2xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-[#0B0B0E] p-5 flex flex-col gap-3.5 text-left">
                {personalizationSteps.map((item, idx) => (
                  <motion.div
                    key={item.label}
                    initial={prefersReducedMotion ? false : { opacity: 0, x: -10 }}
                    animate={{ opacity: buildStage >= idx ? 1 : 0.35, x: 0 }}
                    transition={{ duration: 0.24, delay: idx * 0.08 }}
                    className="flex items-center gap-3"
                  >
                    <span
                      className={`w-6 h-6 rounded-full inline-flex items-center justify-center shrink-0 transition-colors ${
                        item.done
                          ? 'bg-emerald-500 text-white'
                          : item.active
                            ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary animate-pulse'
                            : 'bg-light-surface-container-high dark:bg-[#1C1C22] text-light-on-surface-variant'
                      }`}
                    >
                      <span className="material-symbols-outlined text-[15px]">
                        {item.done ? 'check' : 'hourglass_top'}
                      </span>
                    </span>
                    <span className="font-body text-sm text-light-on-surface dark:text-dark-on-surface">
                      {item.label}
                    </span>
                  </motion.div>
                ))}
              </div>
            </motion.section>
          )}
        </AnimatePresence>

        {stepError && step <= TOTAL_INPUT_STEPS && (
          <p
            role="alert"
            className="mt-4 rounded-xl bg-light-error-container text-light-on-error-container px-4 py-2.5 font-body text-xs sm:text-sm"
          >
            {stepError}
          </p>
        )}
      </main>

      {/* Comfortable Thumb-Zone Bottom CTA Bar (auto-advancing single-pick steps stay ultra clean) */}
      {step <= TOTAL_INPUT_STEPS && (
        <div className="fixed bottom-0 inset-x-0 z-20 bg-white/95 dark:bg-black/95 backdrop-blur-md border-t border-light-outline-variant/75 dark:border-dark-outline-variant/75 pb-[env(safe-area-inset-bottom)]">
          <div className="max-w-2xl mx-auto px-4 md:px-6 py-3 flex items-center justify-between gap-3">
            {step > 1 ? (
              <button
                type="button"
                onClick={goBack}
                className="min-h-[48px] px-4 rounded-full border border-light-outline-variant dark:border-dark-outline-variant font-label text-sm text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-low dark:hover:bg-[#141418] transition-colors"
              >
                Back
              </button>
            ) : (
              <div />
            )}

            {step === 1 && selectedUniPreset !== 'Other' ? (
              <span className="font-body text-xs sm:text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Tap your school to continue
              </span>
            ) : step === 4 ? (
              <span className="font-body text-xs sm:text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Tap a teaching style to continue
              </span>
            ) : step < TOTAL_INPUT_STEPS ? (
              <motion.button
                type="button"
                whileTap={prefersReducedMotion ? undefined : { scale: 0.98 }}
                onClick={goNext}
                className="flex-1 sm:flex-initial sm:min-w-[210px] min-h-[48px] px-6 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-sm sm:text-base inline-flex items-center justify-center gap-2 hover:opacity-95 transition-opacity"
              >
                <span>Continue</span>
                <span className="material-symbols-outlined text-[19px]">arrow_forward</span>
              </motion.button>
            ) : (
              <motion.button
                type="button"
                disabled={saving}
                whileTap={prefersReducedMotion ? undefined : { scale: 0.98 }}
                onClick={() => void finishAndLaunchPersonalization()}
                className="flex-1 sm:flex-initial sm:min-w-[230px] min-h-[48px] px-6 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-sm sm:text-base inline-flex items-center justify-center gap-2 hover:opacity-95 transition-opacity disabled:opacity-60"
              >
                <span>Build My Study Plan</span>
                <span className="material-symbols-outlined text-[19px]">arrow_forward</span>
              </motion.button>
            )}
          </div>
        </div>
      )}

      <LegalModal
        open={Boolean(legalModal)}
        initialTab={legalModal || 'terms'}
        onClose={() => setLegalModal(null)}
      />
    </div>
  );
}
