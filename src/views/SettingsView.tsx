import { useEffect, useState } from 'react';
import {
  BillingCycle,
  ExamFormat,
  LearningStyle,
  PaymentInvoiceRecord,
  PlanId,
  StudyGoal,
  SubscriptionPlanPublic,
  SubscriptionUsageStatus,
  UserAccount,
} from '../types';
import { computeInitials } from '../lib/storage';
import { startSubscriptionCheckoutApi, verifySubscriptionPaymentApi } from '../lib/api';
import { APEXSTUDY_SUPPORT_WHATSAPP_URL } from '../components/ApexBrandLogo';
import { FounderAnalyticsPanel } from '../components/FounderAnalyticsPanel';
import {
  FACULTY_OPTIONS,
  LEARNING_STYLE_OPTIONS,
  STUDY_GOAL_OPTIONS,
} from '../lib/onboarding';

const FOUNDER_EMAIL = 'mularn622@gmail.com';

interface SettingsViewProps {
  user: UserAccount;
  subscription: SubscriptionUsageStatus | null;
  plans: Record<PlanId, SubscriptionPlanPublic> | null;
  invoices: PaymentInvoiceRecord[];
  paystackConfigured: boolean;
  workspacesCount: number;
  paymentNotice?: { kind: 'success' | 'error'; message: string } | null;
  onDismissPaymentNotice?: () => void;
  onSubscriptionUpdated: (
    nextSub: SubscriptionUsageStatus | null,
    nextInvoices?: PaymentInvoiceRecord[]
  ) => void;
  onUpdateUser: (updated: UserAccount) => void;
  onReplayOnboarding?: () => void;
  onOpenFeedback?: () => void;
  initialOpenUpgradeModal?: boolean;
  onConsumedUpgradeModal?: () => void;
  onSignOut: () => void;
  onDeleteAccount: () => void;
}

const DEFAULT_PLANS: Record<PlanId, SubscriptionPlanPublic> = {
  free: {
    id: 'free',
    name: 'Free',
    tagline: 'For trying ApexStudy and building a study habit.',
    monthlyPriceNgn: 0,
    semesterPriceNgn: 0,
    yearlyPriceNgn: 0,
    maxWorkspaces: 2,
    dailyMessages: 8,
    monthlyTokenBudget: 350_000,
    maxExamsWeekly: 1,
    maxQuizzesWeekly: 2,
    maxMediaTurnsWeekly: 3,
    maxUploadSizeMb: 35,
    modelTier: 'gpt-oss-20b',
    fallbackBudgetNgn: 0,
    highlights: [
      '8 AI tutor messages per day',
      '350k monthly token allowance',
      '2 Study Spaces',
      '1 full practice exam + 2 topic quizzes / week',
      '3 handwriting photo or voice turns / week',
      '35 MB max file upload (PDF, DOCX, PPTX)',
    ],
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    tagline: 'For students studying consistently through the semester.',
    monthlyPriceNgn: 2000,
    semesterPriceNgn: 6500,
    yearlyPriceNgn: 20000,
    maxWorkspaces: 10,
    dailyMessages: 25,
    monthlyTokenBudget: 2_000_000,
    maxExamsWeekly: 4,
    maxQuizzesWeekly: 10,
    maxMediaTurnsWeekly: 20,
    maxUploadSizeMb: 70,
    modelTier: 'hybrid-120b-20b',
    fallbackBudgetNgn: 100,
    highlights: [
      '25 AI tutor messages per day',
      '2.0M monthly token allowance',
      '10 Study Spaces (full semester load)',
      '4 full practice exams + 10 topic quizzes / week',
      '20 handwriting photo & voice turns / week',
      '70 MB max file upload (2× Free)',
      'Deep step-by-step tutoring & theory grading',
    ],
  },
  plus: {
    id: 'plus',
    name: 'Plus',
    tagline: 'For intensive coursework, derivations, and exam prep.',
    monthlyPriceNgn: 4500,
    semesterPriceNgn: 14500,
    yearlyPriceNgn: 45000,
    maxWorkspaces: 25,
    dailyMessages: 60,
    monthlyTokenBudget: 4_500_000,
    maxExamsWeekly: 10,
    maxQuizzesWeekly: 25,
    maxMediaTurnsWeekly: 60,
    maxUploadSizeMb: 175,
    modelTier: 'gpt-oss-120b',
    fallbackBudgetNgn: 250,
    highlights: [
      '60 AI tutor messages per day',
      '4.5M monthly token allowance',
      '25 Study Spaces under fair use',
      '10 full practice exams + 25 topic quizzes / week',
      '60 handwriting photo & voice turns / week',
      '175 MB max file upload (5× Free)',
      'Priority availability during peak exam periods',
    ],
  },
};

function formatNgn(amount: number): string {
  return `₦${Math.round(amount).toLocaleString('en-NG')}`;
}

function formatCompactTokens(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(2).replace(/\.00$/, '')}M`;
  if (tokens >= 1_000) return `${Math.round(tokens / 1_000)}k`;
  return String(tokens);
}

export function SettingsView({
  user,
  subscription,
  plans,
  invoices,
  paystackConfigured,
  workspacesCount,
  paymentNotice,
  onDismissPaymentNotice,
  onSubscriptionUpdated,
  onUpdateUser,
  onReplayOnboarding,
  onOpenFeedback,
  initialOpenUpgradeModal,
  onConsumedUpgradeModal,
  onSignOut,
  onDeleteAccount,
}: SettingsViewProps) {
  const [fullName, setFullName] = useState(user.fullName);
  const [email, setEmail] = useState(user.email);
  const [institution, setInstitution] = useState(user.institution);
  const [studyLevel, setStudyLevel] = useState(user.studyLevel);
  const [faculty, setFaculty] = useState(user.faculty || 'Physical Sciences');
  const [department, setDepartment] = useState(user.department || '');
  const [studyGoal, setStudyGoal] = useState<StudyGoal>(user.studyGoal || 'ace_exams');
  const [learningStyle, setLearningStyle] = useState<LearningStyle>(
    user.learningStyle || 'step_by_step'
  );
  const [profileSaved, setProfileSaved] = useState(false);

  const [modal, setModal] = useState<'none' | 'invoices' | 'plan' | 'delete'>(
    initialOpenUpgradeModal ? 'plan' : 'none'
  );

  useEffect(() => {
    if (initialOpenUpgradeModal) {
      setModal('plan');
      onConsumedUpgradeModal?.();
    }
  }, [initialOpenUpgradeModal, onConsumedUpgradeModal]);
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'semester'>('monthly');
  const [checkoutLoadingPlan, setCheckoutLoadingPlan] = useState<'pro' | 'plus' | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [previewCheckout, setPreviewCheckout] = useState<{
    reference: string;
    planId: 'pro' | 'plus';
    billingCycle: BillingCycle;
    amountNgn: number;
  } | null>(null);
  const [confirmingPreview, setConfirmingPreview] = useState(false);

  const activePlans = plans || DEFAULT_PLANS;
  const currentPlanId: PlanId = subscription?.planId || user.planId || 'free';
  const currentPlan = activePlans[currentPlanId] || DEFAULT_PLANS.free;
  const effectiveSpacesCount = Math.max(workspacesCount, subscription?.workspacesCount || 0);

  const handleSaveProfile = () => {
    const trimmedName = fullName.trim() || user.fullName;
    onUpdateUser({
      ...user,
      fullName: trimmedName,
      initials: computeInitials(trimmedName),
      email: email.trim() || user.email,
      institution: institution.trim(),
      studyLevel: studyLevel.trim(),
      faculty,
      department: department.trim(),
      studyGoal,
      learningStyle,
      onboardingCompleted: true,
    });
    setProfileSaved(true);
    window.setTimeout(() => setProfileSaved(false), 2500);
  };

  const updateSetting = <K extends keyof UserAccount['settings']>(
    key: K,
    value: UserAccount['settings'][K]
  ) => {
    onUpdateUser({
      ...user,
      settings: {
        ...user.settings,
        [key]: value,
      },
    });
  };

  const handleStartUpgrade = async (planId: 'pro' | 'plus') => {
    setCheckoutError(null);
    setCheckoutLoadingPlan(planId);
    try {
      const callbackUrl = `${window.location.origin}${window.location.pathname}`;
      const res = await startSubscriptionCheckoutApi({
        email: email.trim() || user.email,
        planId,
        billingCycle,
        callbackUrl,
      });

      if (res.simulation) {
        setPreviewCheckout({
          reference: res.reference,
          planId: res.planId,
          billingCycle: res.billingCycle,
          amountNgn: res.amountNgn,
        });
        return;
      }

      // Live Paystack checkout: verify safe HTTPS Paystack host before redirect
      if (res.authorizationUrl) {
        const parsedUrl = new URL(res.authorizationUrl);
        const host = parsedUrl.hostname.toLowerCase();
        if (
          parsedUrl.protocol === 'https:' &&
          (host === 'checkout.paystack.com' || host.endsWith('.paystack.com') || host.endsWith('.paystack.co'))
        ) {
          window.location.href = parsedUrl.toString();
          return;
        }
      }
      throw new Error('Paystack returned an invalid checkout URL.');
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : 'Unable to start checkout right now.');
    } finally {
      setCheckoutLoadingPlan(null);
    }
  };

  const handleConfirmPreviewUpgrade = async () => {
    if (!previewCheckout) return;
    setCheckoutError(null);
    setConfirmingPreview(true);
    try {
      const verified = await verifySubscriptionPaymentApi({
        reference: previewCheckout.reference,
        planId: previewCheckout.planId,
        billingCycle: previewCheckout.billingCycle,
      });
      onSubscriptionUpdated(verified.subscription || null, verified.invoices);
      setPreviewCheckout(null);
      setModal('none');
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : 'Could not complete preview upgrade.');
    } finally {
      setConfirmingPreview(false);
    }
  };

  const tokenPercent = subscription?.tokenPercent ?? 0;
  const barColorClass =
    subscription?.warningLevel === 'exhausted'
      ? 'bg-light-error dark:bg-dark-error'
      : subscription?.warningLevel === 'warning_90' || subscription?.warningLevel === 'eco_mode'
        ? 'bg-amber-600 dark:bg-amber-400'
        : 'bg-light-primary dark:bg-dark-primary';

  return (
    <main className="flex-1 w-full max-w-5xl mx-auto px-4 md:px-6 pt-5 pb-24 md:py-10 flex flex-col gap-6 md:gap-8">
      {/* Page Header & Identity Summary */}
      <section className="flex flex-wrap items-center justify-between gap-4 md:gap-6 pb-5 md:pb-6 border-b border-light-outline-variant dark:border-dark-outline-variant">
        <div className="flex items-center gap-3.5 md:gap-4 min-w-0 flex-1">
          <div className="inline-flex items-center justify-center w-12 h-12 md:w-14 md:h-14 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-headline text-headline-sm md:text-headline-md shrink-0">
            {user.initials}
          </div>
          <div className="flex flex-col gap-0.5 min-w-0">
            <h1 className="font-headline text-headline-md md:text-headline-lg text-light-on-surface dark:text-dark-on-surface">
              Settings
            </h1>
            <p className="font-body text-body-sm md:text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
              {user.fullName} · {user.email}
            </p>
          </div>
        </div>

        <nav aria-label="Settings sections" className="hidden md:flex flex-wrap items-center gap-2 shrink-0">
          <a
            href="#profile"
            className="rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-4 py-1.5 font-label text-label-md"
          >
            Profile
          </a>
          <a
            href="#subscription"
            className="rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-4 py-1.5 font-label text-label-md hover:bg-light-surface-container-low"
          >
            Subscription
          </a>
          <a
            href="#workspace-settings"
            className="rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-4 py-1.5 font-label text-label-md hover:bg-light-surface-container-low"
          >
            Study Space
          </a>
          <a
            href="#support"
            className="rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-4 py-1.5 font-label text-label-md hover:bg-light-surface-container-low"
          >
            Support
          </a>
        </nav>
      </section>

      {paymentNotice && (
        <div
          role="status"
          className={`rounded-md border px-4 py-3 flex items-start justify-between gap-3 ${
            paymentNotice.kind === 'success'
              ? 'border-light-primary/30 bg-light-secondary-container/50 dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface'
              : 'border-light-error/40 bg-light-error-container/50 text-light-on-error-container'
          }`}
        >
          <div className="flex items-start gap-2.5">
            <span className="material-symbols-outlined text-[20px] mt-0.5 shrink-0" aria-hidden="true">
              {paymentNotice.kind === 'success' ? 'verified' : 'error'}
            </span>
            <p className="font-body text-body-sm">{paymentNotice.message}</p>
          </div>
          {onDismissPaymentNotice && (
            <button
              type="button"
              onClick={onDismissPaymentNotice}
              aria-label="Dismiss payment notice"
              className="inline-flex items-center justify-center w-8 h-8 rounded-full hover:bg-black/5 shrink-0"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          )}
        </div>
      )}

      {/* 1. Profile Section */}
      <section
        id="profile"
        className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 md:p-6 flex flex-col gap-4 md:gap-5"
      >
        <header className="flex items-baseline justify-between gap-4 pb-2.5 md:pb-3 border-b border-light-surface-container dark:border-dark-surface-container">
          <div className="flex flex-col gap-0.5">
            <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
              Profile
            </h2>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Academic details used to tailor lesson pacing and exam patterns.
            </p>
          </div>
        </header>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 md:gap-5">
          <div className="flex flex-col gap-1 md:gap-1.5">
            <label htmlFor="full-name" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
              Full name
            </label>
            <input
              id="full-name"
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container px-3 md:px-3.5 py-2 md:py-2.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:ring-light-primary"
            />
          </div>

          <div className="flex flex-col gap-1 md:gap-1.5">
            <label htmlFor="email-addr" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
              University email
            </label>
            <input
              id="email-addr"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container px-3 md:px-3.5 py-2 md:py-2.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:ring-light-primary"
            />
          </div>

          <div className="flex flex-col gap-1 md:gap-1.5">
            <label htmlFor="institution" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
              Institution
            </label>
            <input
              id="institution"
              type="text"
              value={institution}
              onChange={(e) => setInstitution(e.target.value)}
              className="rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container px-3 md:px-3.5 py-2 md:py-2.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:ring-light-primary"
            />
          </div>

          <div className="flex flex-col gap-1 md:gap-1.5">
            <label htmlFor="study-level" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
              Level &amp; programme
            </label>
            <input
              id="study-level"
              type="text"
              value={studyLevel}
              onChange={(e) => setStudyLevel(e.target.value)}
              className="rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container px-3 md:px-3.5 py-2 md:py-2.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:ring-light-primary"
            />
          </div>

          <div className="flex flex-col gap-1 md:gap-1.5">
            <label htmlFor="faculty-select" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
              Faculty
            </label>
            <select
              id="faculty-select"
              value={faculty}
              onChange={(e) => setFaculty(e.target.value)}
              className="rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container px-3 md:px-3.5 py-2 md:py-2.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:ring-light-primary"
            >
              {FACULTY_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1 md:gap-1.5">
            <label htmlFor="department-input" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
              Department
            </label>
            <input
              id="department-input"
              type="text"
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              placeholder="e.g. Computer Science, Biochemistry"
              className="rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container px-3 md:px-3.5 py-2 md:py-2.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:ring-light-primary"
            />
          </div>

          <div className="flex flex-col gap-1 md:gap-1.5">
            <label htmlFor="study-goal-select" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
              Study goal
            </label>
            <select
              id="study-goal-select"
              value={studyGoal}
              onChange={(e) => setStudyGoal(e.target.value as StudyGoal)}
              className="rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container px-3 md:px-3.5 py-2 md:py-2.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:ring-light-primary"
            >
              {STUDY_GOAL_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.title}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1 md:gap-1.5">
            <label htmlFor="learning-style-select" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
              Preferred learning style
            </label>
            <select
              id="learning-style-select"
              value={learningStyle}
              onChange={(e) => setLearningStyle(e.target.value as LearningStyle)}
              className="rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container px-3 md:px-3.5 py-2 md:py-2.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:ring-light-primary"
            >
              {LEARNING_STYLE_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.title}
                </option>
              ))}
            </select>
          </div>
        </div>

        <footer className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 pt-1 md:pt-2">
          <div>
            {onReplayOnboarding && (
              <button
                type="button"
                onClick={onReplayOnboarding}
                className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-4 py-2 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container"
              >
                Run setup guide again
              </button>
            )}
          </div>
          <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2.5 sm:gap-3">
            {profileSaved && (
              <span role="status" className="font-label text-label-md text-light-primary dark:text-dark-primary text-center sm:text-left">
                Profile saved
              </span>
            )}
            <button
              type="button"
              onClick={handleSaveProfile}
              className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-2 font-label text-label-lg hover:bg-light-primary-container"
            >
              Save profile
            </button>
          </div>
        </footer>
      </section>

      {/* 2. Subscription & Usage Allowance Section */}
      <section
        id="subscription"
        className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 md:p-6 flex flex-col gap-4 md:gap-5"
      >
        <header className="flex flex-wrap items-center justify-between gap-2.5 md:gap-4 pb-2.5 md:pb-3 border-b border-light-surface-container dark:border-dark-surface-container">
          <div className="flex flex-col gap-0.5 min-w-0">
            <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
              Subscription &amp; allowance
            </h2>
            <p className="hidden md:block font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Transparent monthly study allowances with Paystack NGN billing and semester passes.
            </p>
          </div>
          <span className="inline-flex items-center rounded-full bg-light-secondary-container text-light-on-secondary-container px-2.5 md:px-3 py-0.5 md:py-1 font-label text-label-md shrink-0 whitespace-nowrap">
            {subscription?.planStatusBadge || user.planStatus}
          </span>
        </header>

        <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container p-3.5 md:p-5 flex flex-col md:flex-row md:items-center justify-between gap-3.5 md:gap-6">
          <div className="flex flex-col gap-1 max-w-lg">
            <span className="font-label text-label-lg md:font-headline md:text-headline-sm text-light-on-surface dark:text-dark-on-surface">
              {subscription?.planDisplayName || user.planName}
            </span>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
              {currentPlanId === 'free'
                ? `Free forever tier · Monthly usage resets ${subscription?.resetDate || user.renewsOn}.`
                : `Active until ${subscription?.resetDate || user.renewsOn} · Up to ${currentPlan.maxWorkspaces} Study Spaces and ${currentPlan.maxUploadSizeMb} MB uploads.`}
            </p>
          </div>
          <div className="grid grid-cols-2 md:flex md:items-center gap-2.5 md:gap-3 shrink-0 w-full md:w-auto">
            <button
              type="button"
              onClick={() => setModal('invoices')}
              className="min-h-[44px] rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low text-light-on-surface dark:text-dark-on-surface px-3 md:px-4 py-2 font-label text-label-md md:text-label-lg hover:bg-light-surface-container text-center whitespace-nowrap"
            >
              <span className="md:hidden">Invoices</span>
              <span className="hidden md:inline">View invoices</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setCheckoutError(null);
                setPreviewCheckout(null);
                setModal('plan');
              }}
              className="min-h-[44px] rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-3 md:px-5 py-2 font-label text-label-md md:text-label-lg hover:bg-light-primary-container text-center whitespace-nowrap"
            >
              {currentPlanId === 'free' ? 'Upgrade plan' : 'Manage plan'}
            </button>
          </div>
        </div>

        {/* Monthly Token Allowance Meter */}
        <div className="rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant p-3.5 md:p-4 flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Monthly AI allowance
              </span>
              {subscription?.ecoModeActive && (
                <span className="rounded-full bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-200 px-2 py-0.5 font-label text-[11px]">
                  Eco mode active
                </span>
              )}
              {subscription?.isLocked && (
                <span className="rounded-full bg-light-error-container text-light-on-error-container px-2 py-0.5 font-label text-[11px]">
                  Monthly limit reached
                </span>
              )}
            </div>
            <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {formatCompactTokens(subscription?.tokensUsed || 0)} /{' '}
              {formatCompactTokens(subscription?.tokenBudget || currentPlan.monthlyTokenBudget)} tokens ({tokenPercent}%)
            </span>
          </div>
          <div className="w-full h-2 rounded-full bg-light-surface-container dark:bg-dark-surface-container overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${barColorClass}`}
              style={{ width: `${Math.min(100, tokenPercent)}%` }}
            />
          </div>
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {subscription?.isLocked
              ? `Your monthly AI allowance resets on ${subscription.resetDate}. Upgrade your plan to keep studying right away.`
              : subscription?.ecoModeActive
                ? 'Routine chat is using fast Eco mode so your remaining monthly allowance stretches further.'
                : `Resets ${subscription?.resetDate || user.renewsOn}. No pay-per-message credits — just clear study allowances.`}
          </p>
        </div>

        {/* Live Allowance Breakdown Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 md:gap-3">
          {[
            {
              label: 'Tutor messages',
              value: `${subscription?.dailyMessagesUsed ?? 0} / ${subscription?.dailyMessageLimit ?? currentPlan.dailyMessages}`,
              sub: 'Today',
            },
            {
              label: 'Practice exams',
              value: `${subscription?.weeklyExamsUsed ?? 0} / ${subscription?.maxExamsWeekly ?? currentPlan.maxExamsWeekly}`,
              sub: 'Last 7 days',
            },
            {
              label: 'Topic quizzes',
              value: `${subscription?.weeklyQuizzesUsed ?? 0} / ${subscription?.maxQuizzesWeekly ?? currentPlan.maxQuizzesWeekly}`,
              sub: 'Last 7 days',
            },
            {
              label: 'Photo & voice',
              value: `${subscription?.weeklyMediaUsed ?? 0} / ${subscription?.maxMediaTurnsWeekly ?? currentPlan.maxMediaTurnsWeekly}`,
              sub: 'Last 7 days',
            },
            {
              label: 'Study Spaces',
              value: `${effectiveSpacesCount} / ${subscription?.maxWorkspaces ?? currentPlan.maxWorkspaces}`,
              sub: `${subscription?.maxUploadSizeMb ?? currentPlan.maxUploadSizeMb} MB max file`,
            },
          ].map((stat) => (
            <div
              key={stat.label}
              className="rounded-DEFAULT border border-light-outline-variant/80 dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container/60 p-3 flex flex-col gap-0.5"
            >
              <span className="font-label text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {stat.label}
              </span>
              <span className="font-mono text-body-md font-semibold text-light-on-surface dark:text-dark-on-surface">
                {stat.value}
              </span>
              <span className="font-body text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {stat.sub}
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* 3. Workspace Settings Section */}
      <section
        id="workspace-settings"
        className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 md:p-6 flex flex-col gap-3 md:gap-5"
      >
        <header className="flex flex-col gap-0.5 pb-2.5 md:pb-3 border-b border-light-surface-container dark:border-dark-surface-container">
          <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
            Study Space settings
          </h2>
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Defaults applied across your course conversations and Practice Exams.
          </p>
        </header>

        <div className="flex flex-col divide-y divide-light-surface-container dark:divide-dark-surface-container">
          <div className="py-3 md:py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-2 md:gap-6">
            <div className="flex flex-col gap-0.5">
              <span className="font-label text-label-md md:text-label-lg text-light-on-surface dark:text-dark-on-surface">
                Default Practice Exam format
              </span>
              <span className="hidden md:inline font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Pre-selects Objective, Theory, or Mixed when setting up an exam.
              </span>
            </div>
            <select
              aria-label="Default Practice Exam format"
              value={user.settings.defaultExamFormat}
              onChange={(e) => updateSetting('defaultExamFormat', e.target.value as ExamFormat)}
              className="w-full md:w-auto rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container px-3 md:px-3.5 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:ring-light-primary"
            >
              <option value="mixed">Mixed (Objective + Theory)</option>
              <option value="theory">Theory only</option>
              <option value="objective">Objective only</option>
            </select>
          </div>

          <div className="py-3.5 flex items-center justify-between gap-4 sm:gap-6">
            <div className="flex flex-col gap-0.5 min-w-0">
              <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                Math symbol helper bar
              </span>
              <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Show quick-insert mathematical symbols in theory responses and chat.
              </span>
            </div>
            <label className="min-w-[44px] min-h-[44px] inline-flex items-center justify-end cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={user.settings.mathSymbolHelperBar}
                onChange={(e) => updateSetting('mathSymbolHelperBar', e.target.checked)}
                className="w-5 h-5 rounded-sm text-light-primary border-light-outline focus:ring-light-primary"
              />
              <span className="sr-only">Enable math symbol helper bar</span>
            </label>
          </div>

          <div className="py-3.5 flex items-center justify-between gap-4 sm:gap-6">
            <div className="flex flex-col gap-0.5 min-w-0">
              <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                Voice dictation in assessments
              </span>
              <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Allow spoken explanations to be transcribed into theory answers.
              </span>
            </div>
            <label className="min-w-[44px] min-h-[44px] inline-flex items-center justify-end cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={user.settings.voiceDictation}
                onChange={(e) => updateSetting('voiceDictation', e.target.checked)}
                className="w-5 h-5 rounded-sm text-light-primary border-light-outline focus:ring-light-primary"
              />
              <span className="sr-only">Enable voice dictation</span>
            </label>
          </div>

          <div className="py-3.5 flex items-center justify-between gap-4 sm:gap-6">
            <div className="flex flex-col gap-0.5 min-w-0">
              <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                Study reminders
              </span>
              <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Send gentle weekly revision prompts for unfinished topics.
              </span>
            </div>
            <label className="min-w-[44px] min-h-[44px] inline-flex items-center justify-end cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={user.settings.studyReminders}
                onChange={(e) => updateSetting('studyReminders', e.target.checked)}
                className="w-5 h-5 rounded-sm text-light-primary border-light-outline focus:ring-light-primary"
              />
              <span className="sr-only">Enable study reminders</span>
            </label>
          </div>

          <div className="py-3 md:py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-6">
            <div className="flex flex-col gap-0.5">
              <span className="font-label text-label-md md:text-label-lg text-light-on-surface dark:text-dark-on-surface">
                Appearance theme
              </span>
              <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Switch between Warm Ivory day mode and Forest Ink dark mode.
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => updateSetting('theme', 'light')}
                className={`min-h-[40px] rounded-full px-4 py-1.5 font-label text-label-md ${
                  user.settings.theme === 'light'
                    ? 'bg-light-primary text-light-on-primary'
                    : 'border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant'
                }`}
              >
                Light
              </button>
              <button
                type="button"
                onClick={() => updateSetting('theme', 'dark')}
                className={`min-h-[40px] rounded-full px-4 py-1.5 font-label text-label-md ${
                  user.settings.theme === 'dark'
                    ? 'bg-dark-primary text-dark-on-primary'
                    : 'border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant'
                }`}
              >
                Dark
              </button>
            </div>
          </div>
        </div>

        <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container p-3.5 md:p-4 flex items-start gap-2.5">
          <span className="material-symbols-outlined text-[18px] text-light-primary dark:text-dark-primary mt-0.5 shrink-0" aria-hidden="true">
            lock
          </span>
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Uploaded lecture notes, handwritten work images, and Practice Exam attempts stay isolated to your
            account and are deleted immediately if you remove a study space or delete your account.
          </p>
        </div>
      </section>

      {/* 4. Support & Community (WhatsApp) */}
      <section
        id="support"
        className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 md:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 md:gap-6"
      >
        <div className="flex items-start gap-3.5 min-w-0">
          <span className="inline-flex items-center justify-center w-11 h-11 rounded-full bg-light-secondary-container dark:bg-dark-surface-container text-light-primary dark:text-dark-primary shrink-0">
            <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
              support_agent
            </span>
          </span>
          <div className="flex flex-col gap-0.5 min-w-0">
            <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
              ApexStudy AI Support
            </h2>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
              Have a question about courses, exams, or billing? Join our official WhatsApp support community for quick help.
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0 w-full md:w-auto">
          {onOpenFeedback && (
            <button
              type="button"
              onClick={onOpenFeedback}
              className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-4 py-2.5 font-label text-label-lg hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high transition-colors shrink-0 whitespace-nowrap"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                rate_review
              </span>
              <span>Share feedback</span>
            </button>
          )}
          <a
            href={APEXSTUDY_SUPPORT_WHATSAPP_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-2.5 font-label text-label-lg hover:bg-light-primary-container transition-colors shrink-0 whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-[19px]" aria-hidden="true">
              forum
            </span>
            <span>ApexStudy AI Support</span>
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              open_in_new
            </span>
          </a>
        </div>
      </section>

      {/* 4b. Private Founder Analytics & Key Health (Strictly gated to founder email + server Clerk verification) */}
      {user.email.trim().toLowerCase() === FOUNDER_EMAIL && (
        <FounderAnalyticsPanel founderEmail={user.email.trim().toLowerCase()} />
      )}

      {/* 5. Account Actions */}
      <section className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 md:p-6 flex flex-col md:flex-row md:items-center justify-between gap-3.5 md:gap-6">
        <div className="flex flex-col gap-0.5">
          <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
            Account
          </h2>
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Sign out of this device or permanently delete your ApexStudy account.
          </p>
        </div>

        <div className="grid grid-cols-2 md:flex md:items-center gap-2.5 md:gap-3 shrink-0 w-full md:w-auto">
          <button
            type="button"
            onClick={onSignOut}
            className="min-h-[44px] rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-3 md:px-4 py-2 font-label text-label-md md:text-label-lg hover:bg-light-surface-container-low text-center whitespace-nowrap"
          >
            Sign out
          </button>
          <button
            type="button"
            onClick={() => setModal('delete')}
            className="min-h-[44px] rounded-full bg-light-error-container text-light-on-error-container px-3 md:px-4 py-2 font-label text-label-md md:text-label-lg hover:opacity-90 text-center whitespace-nowrap"
          >
            Delete account
          </button>
        </div>
      </section>

      {/* Invoices Modal (Real Paystack/Supabase Transactions in NGN) */}
      {modal === 'invoices' && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="max-w-md w-full max-h-[90dvh] overflow-y-auto rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-5 sm:p-6 flex flex-col gap-4 shadow-lg">
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                Billing history
              </h2>
              <button
                type="button"
                aria-label="Close billing history"
                onClick={() => setModal('none')}
                className="inline-flex items-center justify-center w-10 h-10 -mr-2 rounded-full text-light-on-surface-variant hover:bg-light-surface-container"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            {invoices.length === 0 ? (
              <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container p-4 text-center flex flex-col gap-1">
                <p className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                  No payments yet
                </p>
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Your Paystack receipts for Pro or Plus monthly and semester passes will appear here.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-light-surface-container dark:divide-dark-surface-container font-body text-body-sm">
                {invoices.map((inv) => {
                  const dateLabel = inv.created_at
                    ? new Date(inv.created_at).toLocaleDateString('en-US', {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                      })
                    : '';
                  const planLabel =
                    inv.plan_id === 'plus' ? 'ApexStudy Plus' : inv.plan_id === 'pro' ? 'ApexStudy Pro' : inv.plan_id;
                  const cycleLabel =
                    inv.billing_cycle === 'semester'
                      ? 'Semester (4 mo)'
                      : inv.billing_cycle === 'yearly'
                        ? 'Annual'
                        : 'Monthly';
                  return (
                    <div key={inv.id || inv.reference} className="py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-medium text-light-on-surface dark:text-dark-on-surface truncate">
                          {planLabel} — {cycleLabel}
                        </div>
                        <div className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                          {dateLabel} · {inv.reference}
                        </div>
                      </div>
                      <div className="flex flex-col items-end shrink-0">
                        <span className="font-mono text-mono-sm text-light-primary dark:text-dark-primary">
                          {formatNgn(inv.amount_ngn)}
                        </span>
                        <span className="text-[11px] capitalize text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          {inv.status}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <button
              type="button"
              onClick={() => setModal('none')}
              className="self-end min-h-[40px] rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-2 font-label text-label-md"
            >
              Done
            </button>
          </div>
        </div>
      )}

      {/* Plan Comparison & Paystack Checkout Modal */}
      {modal === 'plan' && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-3 sm:p-4">
          <div className="max-w-4xl w-full max-h-[92dvh] overflow-y-auto rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 sm:p-6 flex flex-col gap-4 sm:gap-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex flex-col gap-1">
                <h2 className="font-headline text-headline-sm sm:text-headline-md text-light-on-surface dark:text-dark-on-surface">
                  Choose your ApexStudy plan
                </h2>
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Built for Nigerian university semesters. Pay via Paystack (Card, Bank Transfer, or USSD).
                </p>
              </div>
              <button
                type="button"
                aria-label="Close plan picker"
                onClick={() => {
                  setPreviewCheckout(null);
                  setModal('none');
                }}
                className="inline-flex items-center justify-center w-10 h-10 -mr-2 -mt-1 rounded-full text-light-on-surface-variant hover:bg-light-surface-container shrink-0"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            {/* Monthly vs Semester Pass Toggle */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container p-2">
              <div className="grid grid-cols-2 gap-1.5 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => setBillingCycle('monthly')}
                  className={`min-h-[40px] rounded-full px-4 py-1.5 font-label text-label-md transition-colors ${
                    billingCycle === 'monthly'
                      ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                      : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container'
                  }`}
                >
                  Monthly
                </button>
                <button
                  type="button"
                  onClick={() => setBillingCycle('semester')}
                  className={`min-h-[40px] rounded-full px-4 py-1.5 font-label text-label-md transition-colors ${
                    billingCycle === 'semester'
                      ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                      : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container'
                  }`}
                >
                  Semester (4 mo)
                </button>
              </div>
              <span className="font-body text-xs text-light-primary dark:text-dark-primary px-2">
                {billingCycle === 'semester'
                  ? 'Save up to 19% — covers a full 4-month semester'
                  : 'Switch to Semester Pass to save ₦1,500 on Pro or ₦3,500 on Plus'}
              </span>
            </div>

            {checkoutError && (
              <div className="rounded-DEFAULT border border-light-error/40 bg-light-error-container/50 px-3.5 py-2.5 font-body text-body-sm text-light-on-error-container">
                {checkoutError}
              </div>
            )}

            {/* Preview Checkout Confirmation Step (only shown when PAYSTACK_SECRET_KEY is not configured yet) */}
            {previewCheckout ? (
              <div className="rounded-md border border-light-primary/30 bg-light-surface-container-low dark:bg-dark-surface-container p-4 sm:p-5 flex flex-col gap-3">
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-light-primary dark:text-dark-primary">
                    payments
                  </span>
                  <h3 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                    Preview checkout (Paystack key not set yet)
                  </h3>
                </div>
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Add <code className="font-mono text-xs">PAYSTACK_SECRET_KEY</code> in Settings → Secrets to accept
                  live NGN payments. For now, you can simulate completing{' '}
                  <strong>
                    ApexStudy {previewCheckout.planId === 'plus' ? 'Plus' : 'Pro'} (
                    {previewCheckout.billingCycle === 'semester' ? 'Semester · 4 months' : 'Monthly'}) —{' '}
                    {formatNgn(previewCheckout.amountNgn)}
                  </strong>{' '}
                  to test quotas and receipts end-to-end.
                </p>
                <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setPreviewCheckout(null)}
                    disabled={confirmingPreview}
                    className="min-h-[42px] rounded-full border border-light-outline-variant px-4 py-2 font-label text-label-md text-light-on-surface dark:text-dark-on-surface"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmPreviewUpgrade}
                    disabled={confirmingPreview}
                    className="min-h-[42px] rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-2 font-label text-label-md disabled:opacity-60"
                  >
                    {confirmingPreview
                      ? 'Activating...'
                      : `Complete preview upgrade (${formatNgn(previewCheckout.amountNgn)})`}
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5 sm:gap-4">
                {(['free', 'pro', 'plus'] as PlanId[]).map((pid) => {
                  const p = activePlans[pid] || DEFAULT_PLANS[pid];
                  const isCurrent =
                    currentPlanId === pid &&
                    (pid === 'free' || (subscription?.billingCycle || 'monthly') === billingCycle);
                  const isRecommended = pid === 'pro';
                  const displayPrice =
                    pid === 'free'
                      ? '₦0'
                      : billingCycle === 'semester'
                        ? formatNgn(p.semesterPriceNgn)
                        : formatNgn(p.monthlyPriceNgn);
                  const priceSuffix =
                    pid === 'free' ? 'forever' : billingCycle === 'semester' ? '/ 4 months' : '/ month';

                  return (
                    <div
                      key={pid}
                      className={`rounded-md p-4 flex flex-col justify-between gap-4 border ${
                        isRecommended
                          ? 'border-2 border-light-primary dark:border-dark-primary bg-light-surface-container-low/70 dark:bg-dark-surface-container'
                          : 'border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low'
                      }`}
                    >
                      <div className="flex flex-col gap-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                            {p.name}
                          </span>
                          {isRecommended && (
                            <span className="rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-2.5 py-0.5 font-label text-[11px]">
                              Recommended
                            </span>
                          )}
                        </div>

                        <div className="flex items-baseline gap-1">
                          <span className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
                            {displayPrice}
                          </span>
                          <span className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                            {priceSuffix}
                          </span>
                        </div>

                        <p className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          {p.tagline}
                        </p>

                        <ul className="flex flex-col gap-1.5 pt-2 border-t border-light-outline-variant/60 dark:border-dark-outline-variant/60">
                          {p.highlights.map((item) => (
                            <li
                              key={item}
                              className="flex items-start gap-2 font-body text-xs text-light-on-surface dark:text-dark-on-surface"
                            >
                              <span
                                className="material-symbols-outlined text-[15px] text-light-primary dark:text-dark-primary mt-0.5 shrink-0"
                                aria-hidden="true"
                              >
                                check
                              </span>
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      {pid === 'free' ? (
                        <div className="min-h-[42px] rounded-full border border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-center font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          {currentPlanId === 'free' ? 'Current plan' : 'Included free tier'}
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={isCurrent || checkoutLoadingPlan !== null}
                          onClick={() => handleStartUpgrade(pid)}
                          className={`min-h-[44px] w-full rounded-full px-4 py-2 font-label text-label-md transition-opacity disabled:opacity-60 ${
                            isRecommended
                              ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary hover:bg-light-primary-container'
                              : 'border border-light-primary dark:border-dark-primary text-light-primary dark:text-dark-primary hover:bg-light-surface-container'
                          }`}
                        >
                          {isCurrent
                            ? 'Current plan'
                            : checkoutLoadingPlan === pid
                              ? 'Opening checkout...'
                              : paystackConfigured
                                ? `Pay ${displayPrice} via Paystack`
                                : `Select ${p.name} (${displayPrice})`}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <p className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Provisional v1 allowances apply per billing cycle. When Pro reaches 80% (or Plus reaches 85%) of the
              monthly token budget, routine chat automatically switches to fast Eco mode so your remaining allowance
              stretches further.
            </p>
          </div>
        </div>
      )}

      {modal === 'delete' && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="max-w-md w-full max-h-[90dvh] overflow-y-auto rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-5 sm:p-6 flex flex-col gap-4 shadow-lg">
            <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
              Delete account permanently?
            </h2>
            <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
              This removes your profile, all personal study spaces, uploaded materials, and Practice Exam history from
              this device.
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setModal('none')}
                className="min-h-[42px] rounded-full border border-light-outline-variant px-4 py-2 font-label text-label-lg text-light-on-surface dark:text-dark-on-surface"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={onDeleteAccount}
                className="min-h-[42px] rounded-full bg-light-error text-light-on-error px-5 py-2 font-label text-label-lg"
              >
                Confirm delete
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
