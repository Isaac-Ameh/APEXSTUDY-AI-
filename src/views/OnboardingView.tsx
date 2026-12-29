import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { LearningStyle, StudyGoal, UserAccount } from '../types';
import { APEXSTUDY_SUPPORT_WHATSAPP_URL, ApexEmblem } from '../components/ApexBrandLogo';
import {
  FACULTY_OPTIONS,
  LEARNING_STYLE_OPTIONS,
  LEVEL_OPTIONS,
  STUDY_GOAL_OPTIONS,
  UNIVERSITY_QUICK_PICKS,
  getDepartmentPlaceholderForFaculty,
  getLearningStyleLabel,
  getStudyGoalLabel,
} from '../lib/onboarding';
import { captureReferralFromUrl, normalizeClientReferralCode } from '../lib/referrals';
import { lookupReferralCodeApi } from '../lib/api';
import { LegalDocTab, LegalModal } from '../components/LegalModal';

export interface OnboardingCompletionResult {
  institution: string;
  studyLevel: string;
  faculty: string;
  department: string;
  studyGoal: StudyGoal;
  learningStyle: LearningStyle;
  starterCourseIds: string[];
  joinedWhatsApp: boolean;
  whatsappPhone: string;
  studyReminderEnabled: boolean;
  studyReminderTime: string;
  studyReminderTimezone: string;
  referredByCode?: string;
}

interface OnboardingViewProps {
  user: UserAccount;
  onComplete: (result: OnboardingCompletionResult) => Promise<void> | void;
}

const TOTAL_STEPS = 4;

const REMINDER_PRESETS: Array<{ value: string; label: string }> = [
  { value: '06:00', label: '6:00 AM' },
  { value: '16:00', label: '4:00 PM' },
  { value: '20:00', label: '8:00 PM' },
  { value: '22:00', label: '10:00 PM' },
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
  const [step, setStep] = useState<number>(1);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [saving, setSaving] = useState(false);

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
  const [studyGoal, setStudyGoal] = useState<StudyGoal>(user.studyGoal || 'ace_exams');
  const [learningStyle, setLearningStyle] = useState<LearningStyle>(
    user.learningStyle || 'step_by_step'
  );
  const [joinedWhatsApp, setJoinedWhatsApp] = useState<boolean>(Boolean(user.joinedWhatsApp));
  const [whatsappPhone, setWhatsappPhone] = useState<string>(user.whatsappPhone || '');
  const [studyReminderEnabled, setStudyReminderEnabled] = useState<boolean>(
    Boolean(user.settings?.studyReminders)
  );
  const [studyReminderTime, setStudyReminderTime] = useState<string>(
    user.settings?.studyReminderTime || '20:00'
  );
  const [referralCodeInput, setReferralCodeInput] = useState<string>(
    () => user.referredByCode || captureReferralFromUrl() || ''
  );
  const [verifiedPartnerName, setVerifiedPartnerName] = useState<string | null>(null);
  const [browserNotifState, setBrowserNotifState] = useState<'default' | 'granted' | 'denied' | 'unsupported'>(
    () => {
      if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
      return window.Notification.permission;
    }
  );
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

  const firstName = (user.fullName || 'Student').trim().split(/\s+/)[0];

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
    setDirection(1);
    setStep((s) => Math.min(TOTAL_STEPS, s + 1));
  };

  const goBack = () => {
    setDirection(-1);
    setStep((s) => Math.max(1, s - 1));
  };

  const handleFinish = async () => {
    if (saving) return;
    setStepError(null);
    const trimmedPhone = whatsappPhone.trim();
    const digits = trimmedPhone.replace(/\D/g, '');
    const isDummyPhone =
      digits.length > 0 &&
      (/^(\d)\1+$/.test(digits) ||
        digits === '0123456789' ||
        digits === '1234567890' ||
        digits === '08012345678' ||
        digits === '08000000000' ||
        digits === '09012345678' ||
        digits === '07012345678');

    if (trimmedPhone) {
      if (digits.length < 10 || digits.length > 15 || isDummyPhone) {
        setStepError('Please enter a valid WhatsApp number (e.g. 0803 123 4567).');
        return;
      }
    } else if (!joinedWhatsApp) {
      setStepError(
        'Please enter your WhatsApp number (or click "Join ApexStudy AI WhatsApp Group" above) so we can keep you connected with course updates and support.'
      );
      return;
    }
    if (!agreedToLegal) {
      setStepError('Please agree to the Terms of Service and Privacy Policy to finish creating your account.');
      return;
    }
    setSaving(true);
    try {
      const combinedStudyLevel = department.trim()
        ? `${level} · ${department.trim()}`
        : `${level} · ${effectiveFaculty}`;
      await onComplete({
        institution: effectiveInstitution,
        studyLevel: combinedStudyLevel,
        faculty: effectiveFaculty,
        department: department.trim(),
        studyGoal,
        learningStyle,
        starterCourseIds: [],
        joinedWhatsApp,
        whatsappPhone: trimmedPhone,
        studyReminderEnabled,
        studyReminderTime,
        studyReminderTimezone: detectBrowserTimezone(),
        referredByCode: normalizeClientReferralCode(referralCodeInput) || undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  const progressPercent = (step / TOTAL_STEPS) * 100;

  return (
    <div className="min-h-[100dvh] w-full bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface flex flex-col">
      {/* Slim Top Progress Bar */}
      <header className="sticky top-0 z-20 bg-light-surface/95 dark:bg-dark-surface/95 backdrop-blur-sm border-b border-light-outline-variant/60 dark:border-dark-outline-variant/60">
        <div className="max-w-2xl mx-auto px-4 md:px-6 h-14 flex items-center gap-3">
          {step > 1 ? (
            <button
              type="button"
              onClick={goBack}
              aria-label="Previous step"
              className="w-10 h-10 -ml-2 inline-flex items-center justify-center rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container transition-colors shrink-0"
            >
              <span className="material-symbols-outlined text-[20px]">arrow_back</span>
            </button>
          ) : (
            <div className="w-8 h-8 flex items-center justify-center shrink-0">
              <ApexEmblem className="w-7 h-7" decorative />
            </div>
          )}

          <div
            className="flex-1 h-2 rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high overflow-hidden"
            role="progressbar"
            aria-valuemin={1}
            aria-valuemax={TOTAL_STEPS}
            aria-valuenow={step}
            aria-label={`Onboarding step ${step} of ${TOTAL_STEPS}`}
          >
            <motion.div
              className="h-full rounded-full bg-light-primary dark:bg-dark-primary"
              initial={false}
              animate={{ scaleX: progressPercent / 100 }}
              transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
              style={{ transformOrigin: 'left center' }}
            />
          </div>

          <span className="font-mono text-mono-sm tabular-nums text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0">
            {step}/{TOTAL_STEPS}
          </span>
        </div>
      </header>

      {/* Main Guided Step Content */}
      <main className="flex-1 w-full max-w-2xl mx-auto px-4 md:px-6 py-6 md:py-10 flex flex-col">
        <AnimatePresence mode="wait" initial={false}>
          {step === 1 && (
            <motion.section
              key="step-1"
              initial={prefersReducedMotion ? false : { opacity: 0, x: direction * 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={prefersReducedMotion ? undefined : { opacity: 0, x: direction * -20 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="flex flex-col gap-6"
            >
              <div className="flex flex-col gap-1.5">
                <p className="font-label text-label-md text-[#8E4E00] dark:text-[#FFB778]">
                  Welcome, {firstName}
                </p>
                <h1 className="font-headline text-headline-md md:text-headline-lg text-light-on-surface dark:text-dark-on-surface text-balance">
                  Tell us about your studies
                </h1>
                <p className="font-body text-body-sm md:text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  We use your level and faculty to tailor explanations, examples, and exam depth to your exact course load.
                </p>
              </div>

              {/* University */}
              <div className="flex flex-col gap-2">
                <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                  University
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {[...UNIVERSITY_QUICK_PICKS, 'Other'].map((uni) => {
                    const active = selectedUniPreset === uni;
                    return (
                      <button
                        key={uni}
                        type="button"
                        onClick={() => setSelectedUniPreset(uni)}
                        className={`min-h-[44px] px-3.5 py-2.5 rounded-DEFAULT border text-left font-label text-label-md transition-colors flex items-center justify-between gap-2 ${
                          active
                            ? 'border-light-primary dark:border-dark-primary bg-light-secondary-container/45 dark:bg-dark-primary-container/50 text-light-on-surface dark:text-dark-on-surface'
                            : 'border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low text-light-on-surface-variant dark:text-dark-on-surface-variant hover:border-light-outline'
                        }`}
                      >
                        <span className="truncate">{uni === 'Other' ? 'Other university' : uni}</span>
                        {active && (
                          <span className="material-symbols-outlined text-[18px] text-light-primary dark:text-dark-primary shrink-0">
                            check_circle
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                {selectedUniPreset === 'Other' && (
                  <input
                    type="text"
                    value={customInstitution}
                    onChange={(e) => setCustomInstitution(e.target.value)}
                    placeholder="Enter your university or polytechnic"
                    className="mt-1 min-h-[44px] w-full rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container px-3.5 py-2.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:outline-none"
                  />
                )}
              </div>

              {/* Study Level */}
              <div className="flex flex-col gap-2">
                <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                  Current level
                </span>
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                  {LEVEL_OPTIONS.map((lvl) => {
                    const active = level === lvl;
                    return (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => setLevel(lvl)}
                        className={`min-h-[44px] px-2.5 py-2 rounded-DEFAULT border font-label text-label-md transition-colors whitespace-nowrap ${
                          active
                            ? 'border-light-primary dark:border-dark-primary bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                            : 'border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-low'
                        }`}
                      >
                        {lvl.replace(' Level', 'L')}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Faculty & Department */}
              <div className="flex flex-col gap-2">
                <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                  Faculty
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {FACULTY_OPTIONS.map((fac) => {
                    const active = selectedFacultyPreset === fac;
                    return (
                      <button
                        key={fac}
                        type="button"
                        onClick={() => setSelectedFacultyPreset(fac)}
                        className={`min-h-[44px] px-3 py-2 rounded-DEFAULT border text-left font-label text-label-md transition-colors flex items-center justify-between gap-1.5 ${
                          active
                            ? 'border-light-primary dark:border-dark-primary bg-light-secondary-container/45 dark:bg-dark-primary-container/50 text-light-on-surface dark:text-dark-on-surface'
                            : 'border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low text-light-on-surface-variant dark:text-dark-on-surface-variant hover:border-light-outline'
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
                    onChange={(e) => setCustomFaculty(e.target.value)}
                    placeholder="Specify your faculty (e.g. Agriculture, Environmental Sciences)"
                    className="mt-1 min-h-[44px] w-full rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container px-3.5 py-2.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:outline-none"
                  />
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="onboarding-department"
                  className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface"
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
                  className="min-h-[44px] w-full rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container px-3.5 py-2.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:outline-none"
                />
              </div>
            </motion.section>
          )}

          {step === 2 && (
            <motion.section
              key="step-2"
              initial={prefersReducedMotion ? false : { opacity: 0, x: direction * 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={prefersReducedMotion ? undefined : { opacity: 0, x: direction * -20 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="flex flex-col gap-5"
            >
              <div className="flex flex-col gap-1.5">
                <p className="font-label text-label-md text-[#8E4E00] dark:text-[#FFB778]">
                  Your semester target
                </p>
                <h1 className="font-headline text-headline-md md:text-headline-lg text-light-on-surface dark:text-dark-on-surface text-balance">
                  What’s your main goal right now?
                </h1>
                <p className="font-body text-body-sm md:text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Pick the outcome that matters most—we’ll pace your study sessions around it.
                </p>
              </div>

              <div className="flex flex-col gap-3">
                {STUDY_GOAL_OPTIONS.map((option) => {
                  const active = studyGoal === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => setStudyGoal(option.id)}
                      className={`min-h-[72px] w-full p-4 rounded-md border text-left flex items-center gap-3.5 transition-colors ${
                        active
                          ? 'border-light-primary dark:border-dark-primary bg-light-secondary-container/45 dark:bg-dark-primary-container/50'
                          : 'border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low hover:border-light-outline'
                      }`}
                    >
                      <span
                        className={`w-11 h-11 rounded-DEFAULT inline-flex items-center justify-center shrink-0 ${
                          active
                            ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                            : 'bg-light-surface-container-low dark:bg-dark-surface-container text-light-primary dark:text-dark-primary'
                        }`}
                      >
                        <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                          {option.icon}
                        </span>
                      </span>
                      <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                        <span className="font-headline text-[16px] text-light-on-surface dark:text-dark-on-surface">
                          {option.title}
                        </span>
                        <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          {option.description}
                        </span>
                      </div>
                      <span
                        className={`material-symbols-outlined text-[22px] shrink-0 ${
                          active
                            ? 'text-light-primary dark:text-dark-primary'
                            : 'text-light-outline-variant dark:text-dark-outline-variant'
                        }`}
                        aria-hidden="true"
                      >
                        {active ? 'check_circle' : 'radio_button_unchecked'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </motion.section>
          )}

          {step === 3 && (
            <motion.section
              key="step-3"
              initial={prefersReducedMotion ? false : { opacity: 0, x: direction * 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={prefersReducedMotion ? undefined : { opacity: 0, x: direction * -20 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="flex flex-col gap-5"
            >
              <div className="flex flex-col gap-1.5">
                <p className="font-label text-label-md text-[#8E4E00] dark:text-[#FFB778]">
                  Tutor personalization
                </p>
                <h1 className="font-headline text-headline-md md:text-headline-lg text-light-on-surface dark:text-dark-on-surface text-balance">
                  How do you learn best?
                </h1>
                <p className="font-body text-body-sm md:text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Your AI tutor adapts every lesson, diagram, and practice check to this style—and you can switch anytime.
                </p>
              </div>

              <div className="flex flex-col gap-3">
                {LEARNING_STYLE_OPTIONS.map((option) => {
                  const active = learningStyle === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => setLearningStyle(option.id)}
                      className={`min-h-[72px] w-full p-4 rounded-md border text-left flex items-center gap-3.5 transition-colors ${
                        active
                          ? 'border-light-primary dark:border-dark-primary bg-light-secondary-container/45 dark:bg-dark-primary-container/50'
                          : 'border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low hover:border-light-outline'
                      }`}
                    >
                      <span
                        className={`w-11 h-11 rounded-DEFAULT inline-flex items-center justify-center shrink-0 ${
                          active
                            ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                            : 'bg-light-surface-container-low dark:bg-dark-surface-container text-light-primary dark:text-dark-primary'
                        }`}
                      >
                        <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                          {option.icon}
                        </span>
                      </span>
                      <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                        <span className="font-headline text-[16px] text-light-on-surface dark:text-dark-on-surface">
                          {option.title}
                        </span>
                        <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          {option.description}
                        </span>
                      </div>
                      <span
                        className={`material-symbols-outlined text-[22px] shrink-0 ${
                          active
                            ? 'text-light-primary dark:text-dark-primary'
                            : 'text-light-outline-variant dark:text-dark-outline-variant'
                        }`}
                        aria-hidden="true"
                      >
                        {active ? 'check_circle' : 'radio_button_unchecked'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </motion.section>
          )}

          {step === 4 && (
            <motion.section
              key="step-4"
              initial={prefersReducedMotion ? false : { opacity: 0, x: direction * 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={prefersReducedMotion ? undefined : { opacity: 0, x: direction * -20 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="flex flex-col gap-6"
            >
              <div className="flex flex-col gap-1.5">
                <p className="font-label text-label-md text-[#8E4E00] dark:text-[#FFB778]">
                  You’re all set, {firstName}
                </p>
                <h1 className="font-headline text-headline-md md:text-headline-lg text-light-on-surface dark:text-dark-on-surface text-balance">
                  Join the ApexStudy AI WhatsApp community
                </h1>
                <p className="font-body text-body-sm md:text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Get new course drops, exam prep tips, past-question updates, and quick support straight from the team.
                </p>
              </div>

              {/* WhatsApp Community Invite + Optional Number */}
              <div className="rounded-md border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-5 flex flex-col gap-4">
                <div className="flex items-start gap-3.5">
                  <span className="w-12 h-12 rounded-full bg-light-secondary-container dark:bg-dark-surface-container text-light-primary dark:text-dark-primary inline-flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-[24px]" aria-hidden="true">
                      forum
                    </span>
                  </span>
                  <div className="flex flex-col gap-1 min-w-0">
                    <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                      ApexStudy AI Support &amp; Study Group
                    </h2>
                    <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Connect with other students, request courses or past questions, and reach support anytime.
                    </p>
                  </div>
                </div>

                <a
                  href={APEXSTUDY_SUPPORT_WHATSAPP_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setJoinedWhatsApp(true)}
                  className="min-h-[48px] w-full inline-flex items-center justify-center gap-2 rounded-full border border-light-primary dark:border-dark-primary bg-light-secondary-container/45 dark:bg-dark-primary-container/50 text-light-primary dark:text-dark-primary px-5 py-2.5 font-label text-label-lg hover:bg-light-secondary-container transition-colors"
                >
                  <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                    {joinedWhatsApp ? 'check_circle' : 'open_in_new'}
                  </span>
                  <span>
                    {joinedWhatsApp ? 'WhatsApp group opened · Join anytime' : 'Join ApexStudy AI WhatsApp Group'}
                  </span>
                </a>

                <div className="pt-3 border-t border-light-outline-variant/60 dark:border-dark-outline-variant/60 flex flex-col gap-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="onboarding-whatsapp"
                      className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface"
                    >
                      WhatsApp number
                    </label>
                    <span
                      className={`font-label text-[11px] px-2 py-0.5 rounded-sm ${
                        joinedWhatsApp
                          ? 'bg-emerald-600/15 text-emerald-700 dark:text-emerald-300'
                          : 'bg-light-secondary-container/70 dark:bg-dark-primary-container/60 text-light-primary dark:text-dark-primary'
                      }`}
                    >
                      {joinedWhatsApp ? 'Group link opened · Optional' : 'Required (or join group above)'}
                    </span>
                  </div>
                  <input
                    id="onboarding-whatsapp"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    required={!joinedWhatsApp}
                    value={whatsappPhone}
                    onChange={(e) => {
                      setWhatsappPhone(e.target.value);
                      if (stepError) setStepError(null);
                    }}
                    placeholder="e.g. 0803 123 4567"
                    className="min-h-[44px] w-full rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container px-3.5 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:outline-none"
                  />
                  <p className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Used only to add you to the ApexStudy AI student community and share exam support—never shared or spammed.
                  </p>
                  {stepError && (
                    <p className="font-body text-xs text-light-error dark:text-dark-error" role="alert">
                      {stepError}
                    </p>
                  )}
                </div>
              </div>

              {/* Optional Daily Study Reminder Picker */}
              <div className="rounded-md border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-5 flex flex-col gap-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex flex-col gap-0.5 min-w-0">
                    <h2 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">
                      Daily study reminder{' '}
                      <span className="font-body text-xs font-normal text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        (optional)
                      </span>
                    </h2>
                    <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Pick a daily time to get a gentle study nudge—great for staying consistent before exams.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setStudyReminderEnabled(false)}
                    className={`min-h-[40px] px-3.5 py-1.5 rounded-DEFAULT border font-label text-label-md transition-colors whitespace-nowrap ${
                      !studyReminderEnabled
                        ? 'border-light-primary dark:border-dark-primary bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                        : 'border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant hover:border-light-outline'
                    }`}
                  >
                    Off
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
                        className={`min-h-[40px] px-3.5 py-1.5 rounded-DEFAULT border font-label text-label-md transition-colors whitespace-nowrap ${
                          active
                            ? 'border-light-primary dark:border-dark-primary bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                            : 'border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface hover:border-light-outline'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>

                {studyReminderEnabled && (
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-light-outline-variant/60 dark:border-dark-outline-variant/60">
                    <label className="flex items-center gap-2 font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      <span>Custom time</span>
                      <input
                        type="time"
                        value={studyReminderTime}
                        onChange={(e) => {
                          if (e.target.value) setStudyReminderTime(e.target.value);
                        }}
                        className="min-h-[38px] rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container px-2.5 py-1 font-mono text-body-sm text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:outline-none"
                      />
                    </label>

                    {browserNotifState === 'default' && (
                      <button
                        type="button"
                        onClick={() => void requestBrowserNotifications()}
                        className="min-h-[38px] inline-flex items-center gap-1.5 rounded-full border border-light-primary/60 dark:border-dark-primary/60 px-3.5 py-1.5 font-label text-label-sm text-light-primary dark:text-dark-primary hover:bg-light-secondary-container/40 transition-colors whitespace-nowrap"
                      >
                        <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                          notifications_active
                        </span>
                        <span>Allow browser alerts</span>
                      </button>
                    )}
                    {browserNotifState === 'granted' && (
                      <span className="font-body text-xs text-light-primary dark:text-dark-primary">
                        Browser alerts enabled · Daily at {formatTime12h(studyReminderTime)}
                      </span>
                    )}
                    {(browserNotifState === 'denied' || browserNotifState === 'unsupported') && (
                      <span className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        Saved for {formatTime12h(studyReminderTime)} (email reminders)
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Optional Ambassador / Tutorial Referral Code */}
              <div className="rounded-md border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-4 flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                  <label
                    htmlFor="onboarding-referral-code"
                    className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface"
                  >
                    Ambassador or tutorial code{' '}
                    <span className="font-normal text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      (optional)
                    </span>
                  </label>
                  {verifiedPartnerName && (
                    <span className="inline-flex items-center gap-1 font-label text-xs text-light-primary dark:text-dark-primary">
                      <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                        verified
                      </span>
                      <span>{verifiedPartnerName} · 10% off 1st upgrade</span>
                    </span>
                  )}
                </div>
                <input
                  id="onboarding-referral-code"
                  type="text"
                  value={referralCodeInput}
                  onChange={(e) => setReferralCodeInput(e.target.value.toUpperCase())}
                  placeholder="e.g. CHISOM or BIOTUTORS (leave blank if none)"
                  className="min-h-[42px] w-full rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container px-3.5 py-2 font-mono text-body-sm uppercase text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:outline-none"
                />
              </div>

              {/* Clean Summary of Personalization */}
              <div className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container p-4 flex flex-col gap-2.5">
                <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                  Your study profile
                </span>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5 text-body-sm font-body">
                  <div className="flex flex-col sm:col-span-2">
                    <dt className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Academic profile
                    </dt>
                    <dd className="text-light-on-surface dark:text-dark-on-surface font-medium">
                      {effectiveInstitution} · {level} · {department.trim() || effectiveFaculty}
                    </dd>
                  </div>
                  <div className="flex flex-col">
                    <dt className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Learning style
                    </dt>
                    <dd className="text-light-on-surface dark:text-dark-on-surface font-medium">
                      {getLearningStyleLabel(learningStyle)}
                    </dd>
                  </div>
                  <div className="flex flex-col">
                    <dt className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Main goal
                    </dt>
                    <dd className="text-light-on-surface dark:text-dark-on-surface font-medium">
                      {getStudyGoalLabel(studyGoal)}
                    </dd>
                  </div>
                  <div className="flex flex-col sm:col-span-2">
                    <dt className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Daily study reminder
                    </dt>
                    <dd className="text-light-on-surface dark:text-dark-on-surface font-medium">
                      {studyReminderEnabled ? `On · ${formatTime12h(studyReminderTime)}` : 'Off (you can enable anytime in Settings)'}
                    </dd>
                  </div>
                </dl>
              </div>

              {/* Terms of Service & Privacy Policy Agreement */}
              <div className="rounded-md border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-4 flex flex-col gap-2">
                <label className="flex items-start gap-3 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={agreedToLegal}
                    onChange={(e) => {
                      setAgreedToLegal(e.target.checked);
                      if (stepError) setStepError(null);
                    }}
                    className="mt-0.5 h-4 w-4 rounded border-light-outline text-light-primary focus:ring-light-primary shrink-0 accent-[#2E5C45]"
                  />
                  <span className="font-body text-xs sm:text-body-sm text-light-on-surface dark:text-dark-on-surface leading-relaxed">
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
                    . (No surprise auto-debits — renew paid plans only when you want.)
                  </span>
                </label>
                {stepError && (
                  <p className="font-body text-xs text-light-error dark:text-dark-error" role="alert">
                    {stepError}
                  </p>
                )}
              </div>
            </motion.section>
          )}
        </AnimatePresence>
      </main>

      {/* Clean Sticky Footer Action Bar */}
      <footer className="sticky bottom-0 z-20 bg-light-surface/95 dark:bg-dark-surface/95 backdrop-blur-sm border-t border-light-outline-variant/60 dark:border-dark-outline-variant/60 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="max-w-2xl mx-auto px-4 md:px-6 pt-3 flex items-center justify-between gap-3">
          <span className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {step === TOTAL_STEPS ? 'You can update these anytime in Settings.' : 'Takes under a minute'}
          </span>

          {step < TOTAL_STEPS ? (
            <button
              type="button"
              onClick={goNext}
              className="min-h-[46px] px-6 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-lg hover:bg-light-primary-container transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <span>Continue</span>
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                arrow_forward
              </span>
            </button>
          ) : (
            <button
              type="button"
              disabled={saving}
              onClick={handleFinish}
              className="min-h-[46px] px-6 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-lg hover:bg-light-primary-container transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              <span>{saving ? 'Saving your profile...' : 'Go to my dashboard'}</span>
              {!saving && (
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  arrow_forward
                </span>
              )}
            </button>
          )}
        </div>
      </footer>
      <LegalModal
        open={legalModal !== null}
        initialTab={legalModal || 'terms'}
        onClose={() => setLegalModal(null)}
      />
    </div>
  );
}
