import { useEffect, useState } from 'react';
import {
  BillingCycle,
  ExamFormat,
  LearningStyle,
  PaymentInvoiceRecord,
  PlanId,
  StudentAvatarConfig,
  StudyGoal,
  StudyHabitProfile,
  SubscriptionPlanPublic,
  SubscriptionUsageStatus,
  UserAccount,
} from '../types';
import { computeInitials } from '../lib/storage';
import {
  fetchMyPartnerDashboardApi,
  PartnerSelfDashboardResponse,
  ReferralDiscountEligibility,
  startSubscriptionCheckoutApi,
  verifySubscriptionPaymentApi,
} from '../lib/api';
import { APEXSTUDY_SUPPORT_WHATSAPP_URL } from '../components/ApexBrandLogo';
import { FounderAnalyticsPanel } from '../components/FounderAnalyticsPanel';
import { PartnerDashboardPanel } from '../components/PartnerDashboardPanel';
import { LegalDocTab, LegalModal } from '../components/LegalModal';
import { ExpressiveAvatar, VerifiedCheckBadge } from '../components/ExpressiveAvatar';
import { StudentIdentityStudio } from '../components/StudentIdentityStudio';
import { PWAInstallPrompt } from '../components/PWAInstallPrompt';
import {
  getVerifiedBadgeStatus,
  resolveStudentIdentity,
  sanitizeHandle,
  saveStoredIdentity,
} from '../lib/studentIdentity';
import {
  FACULTY_OPTIONS,
  LEARNING_STYLE_OPTIONS,
  STUDY_GOAL_OPTIONS,
  getDepartmentPlaceholderForFaculty,
} from '../lib/onboarding';
import { clearUserThemePreference, getStoredThemePreference } from '../lib/theme';

const FOUNDER_EMAIL = 'mularn622@gmail.com';

type SettingsTab = 'profile' | 'billing' | 'preferences' | 'support' | 'partner' | 'founder';

const REMINDER_PRESETS: Array<{ value: string; label: string }> = [
  { value: '06:00', label: '6:00 AM' },
  { value: '16:00', label: '4:00 PM' },
  { value: '20:00', label: '8:00 PM' },
  { value: '22:00', label: '10:00 PM' },
];

function formatReminderTime12h(time24: string): string {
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

interface SettingsViewProps {
  user: UserAccount;
  habitProfile?: StudyHabitProfile;
  subscription: SubscriptionUsageStatus | null;
  plans: Record<PlanId, SubscriptionPlanPublic> | null;
  invoices: PaymentInvoiceRecord[];
  referralDiscount?: ReferralDiscountEligibility | null;
  paystackConfigured: boolean;
  workspacesCount: number;
  paymentNotice?: { kind: 'success' | 'error'; message: string } | null;
  onDismissPaymentNotice?: () => void;
  onSubscriptionUpdated: (
    nextSub: SubscriptionUsageStatus | null,
    nextInvoices?: PaymentInvoiceRecord[],
    nextDiscount?: ReferralDiscountEligibility | null
  ) => void;
  onUpdateUser: (updated: UserAccount) => void;
  onOpenShareMilestone?: () => void;
  onReplayOnboarding?: () => void;
  onReplayTour?: () => void;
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
  habitProfile,
  subscription,
  plans,
  invoices,
  referralDiscount,
  paystackConfigured,
  workspacesCount,
  paymentNotice,
  onDismissPaymentNotice,
  onSubscriptionUpdated,
  onUpdateUser,
  onOpenShareMilestone,
  onReplayOnboarding,
  onReplayTour,
  onOpenFeedback,
  initialOpenUpgradeModal,
  onConsumedUpgradeModal,
  onSignOut,
  onDeleteAccount,
}: SettingsViewProps) {
  const initialIdentity = resolveStudentIdentity(user);
  const [fullName, setFullName] = useState(user.fullName);
  const [avatarConfig, setAvatarConfig] = useState<StudentAvatarConfig>(initialIdentity.avatarConfig);
  const [email, setEmail] = useState(user.email);
  const [institution, setInstitution] = useState(user.institution);
  const [studyLevel, setStudyLevel] = useState(user.studyLevel);
  const initialFacultyRaw = (user.faculty || '').trim();
  const isPresetFaculty =
    !initialFacultyRaw || (FACULTY_OPTIONS.includes(initialFacultyRaw) && initialFacultyRaw !== 'Other');
  const [faculty, setFaculty] = useState(isPresetFaculty ? initialFacultyRaw || 'Computing' : 'Other');
  const [customFaculty, setCustomFaculty] = useState(isPresetFaculty ? '' : initialFacultyRaw);
  const [department, setDepartment] = useState(user.department || '');
  const [whatsappPhone, setWhatsappPhone] = useState(user.whatsappPhone || '');
  const [studyGoal, setStudyGoal] = useState<StudyGoal>(user.studyGoal || 'ace_exams');
  const [learningStyle, setLearningStyle] = useState<LearningStyle>(
    user.learningStyle || 'step_by_step'
  );
  const [profileSaved, setProfileSaved] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  const isFounder = user.email.trim().toLowerCase() === FOUNDER_EMAIL;
  const [partnerData, setPartnerData] = useState<PartnerSelfDashboardResponse | null>(null);
  const [partnerRefreshing, setPartnerRefreshing] = useState(false);
  const isPartner = Boolean(partnerData?.isPartner);
  const [activeTab, setActiveTab] = useState<SettingsTab>(() =>
    initialOpenUpgradeModal || paymentNotice ? 'billing' : 'profile'
  );

  const loadPartnerStatus = async () => {
    setPartnerRefreshing(true);
    try {
      const res = await fetchMyPartnerDashboardApi();
      setPartnerData(res.isPartner ? res : null);
    } catch {
      setPartnerData(null);
    } finally {
      setPartnerRefreshing(false);
    }
  };

  useEffect(() => {
    void loadPartnerStatus();
  }, [user.email]);

  const [browserNotifState, setBrowserNotifState] = useState<
    'default' | 'granted' | 'denied' | 'unsupported'
  >(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return window.Notification.permission;
  });

  useEffect(() => {
    setWhatsappPhone(user.whatsappPhone || '');
  }, [user.whatsappPhone]);

  const [modal, setModal] = useState<'none' | 'invoices' | 'plan' | 'delete'>(
    initialOpenUpgradeModal ? 'plan' : 'none'
  );
  const [legalModal, setLegalModal] = useState<LegalDocTab | null>(null);

  useEffect(() => {
    if (initialOpenUpgradeModal) {
      setActiveTab('billing');
      setModal('plan');
      onConsumedUpgradeModal?.();
    }
  }, [initialOpenUpgradeModal, onConsumedUpgradeModal]);

  useEffect(() => {
    if (paymentNotice) {
      setActiveTab('billing');
    }
  }, [paymentNotice]);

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

  useEffect(() => {
    if (modal === 'none' || legalModal !== null) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (modal === 'plan' && (checkoutLoadingPlan !== null || confirmingPreview)) return;
      setPreviewCheckout(null);
      setModal('none');
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [modal, legalModal, checkoutLoadingPlan, confirmingPreview]);

  const activePlans = plans || DEFAULT_PLANS;
  const currentPlanId: PlanId = subscription?.planId || user.planId || 'free';
  const currentPlan = activePlans[currentPlanId] || DEFAULT_PLANS.free;
  const effectiveSpacesCount = Math.max(workspacesCount, subscription?.workspacesCount || 0);
  const reminderTime = user.settings.studyReminderTime || '20:00';
  const reminderTimezone = user.settings.studyReminderTimezone || detectBrowserTimezone();

  const handleAvatarConfigChange = (nextConfig: StudentAvatarConfig) => {
    setAvatarConfig(nextConfig);
    const derivedHandle = sanitizeHandle(fullName) || initialIdentity.handle;
    saveStoredIdentity(user.id, { handle: derivedHandle, avatarConfig: nextConfig });
    onUpdateUser({
      ...user,
      handle: derivedHandle,
      avatarConfig: nextConfig,
    });
  };

  const handleSaveProfile = () => {
    setProfileError(null);
    const trimmedPhone = whatsappPhone.trim();
    if (trimmedPhone) {
      const digits = trimmedPhone.replace(/\D/g, '');
      if (digits.length < 10 || digits.length > 15) {
        setProfileError('Please enter a valid WhatsApp number (e.g. 0803 123 4567) or leave it blank.');
        return;
      }
    }
    const trimmedName = fullName.trim() || user.fullName;
    const effectiveFaculty = faculty === 'Other' ? customFaculty.trim() || 'Other' : faculty;
    const effectiveHandle = sanitizeHandle(trimmedName) || initialIdentity.handle;
    saveStoredIdentity(user.id, { handle: effectiveHandle, avatarConfig });
    onUpdateUser({
      ...user,
      fullName: trimmedName,
      handle: effectiveHandle,
      avatarConfig,
      initials: computeInitials(trimmedName),
      email: email.trim() || user.email,
      institution: institution.trim(),
      studyLevel: studyLevel.trim(),
      faculty: effectiveFaculty,
      department: department.trim(),
      whatsappPhone: trimmedPhone,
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

  const updateStudyReminderSettings = (patch: {
    studyReminders?: boolean;
    studyReminderTime?: string;
    studyReminderTimezone?: string;
  }) => {
    onUpdateUser({
      ...user,
      settings: {
        ...user.settings,
        ...patch,
        studyReminderTime: patch.studyReminderTime ?? user.settings.studyReminderTime ?? '20:00',
        studyReminderTimezone:
          patch.studyReminderTimezone ?? user.settings.studyReminderTimezone ?? detectBrowserTimezone(),
      },
    });
  };

  const handleEnableBrowserAlerts = async () => {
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
      onSubscriptionUpdated(
        verified.subscription || null,
        verified.invoices,
        verified.referralDiscount ?? null
      );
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

  const settingsTabs: Array<{
    id: SettingsTab;
    mobileLabel: string;
    desktopLabel: string;
    icon: string;
  }> = [
    { id: 'profile', mobileLabel: 'Profile', desktopLabel: 'Profile', icon: 'person' },
    { id: 'billing', mobileLabel: 'Plan', desktopLabel: 'Plan & Billing', icon: 'workspace_premium' },
    { id: 'preferences', mobileLabel: 'Study', desktopLabel: 'Study & Reminders', icon: 'tune' },
    { id: 'support', mobileLabel: 'Support', desktopLabel: 'Support & Account', icon: 'support_agent' },
    ...(isPartner
      ? [{ id: 'partner' as const, mobileLabel: 'Partner', desktopLabel: 'Partner', icon: 'handshake' }]
      : []),
    ...(isFounder
      ? [{ id: 'founder' as const, mobileLabel: 'Founder', desktopLabel: 'Founder', icon: 'monitoring' }]
      : []),
  ];

  const hasExtendedTabs = settingsTabs.length >= 5;

  return (
    <main className="flex-1 w-full max-w-5xl mx-auto px-3.5 sm:px-4 md:px-6 pt-4 pb-24 md:py-9 flex flex-col gap-4 md:gap-7 overflow-x-hidden">
      {/* Page Header & Identity Summary */}
      <section className="flex flex-col gap-3.5 md:gap-5">
        <div className="flex items-center justify-between gap-3 min-w-0">
          <div className="flex items-center gap-3.5 md:gap-4 min-w-0">
            <ExpressiveAvatar
              fullName={fullName || user.fullName}
              initials={user.initials}
              config={avatarConfig}
              habitProfile={habitProfile}
              size="md"
              interactive
              className="shrink-0"
            />
            <div className="flex flex-col min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <h1 className="font-headline text-headline-sm md:text-headline-lg leading-tight text-light-on-surface dark:text-dark-on-surface truncate">
                  {fullName.trim() || user.fullName}
                </h1>
                {getVerifiedBadgeStatus(user, habitProfile, isPartner).verified && (
                  <VerifiedCheckBadge
                    title={getVerifiedBadgeStatus(user, habitProfile, isPartner).reason}
                    size="md"
                  />
                )}
              </div>
              <p className="font-body text-xs md:text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                Settings · {user.email}
              </p>
            </div>
          </div>
          <span className="hidden sm:inline-flex items-center font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0">
            {subscription?.planDisplayName || user.planName}
          </span>
        </div>

        {/* Mobile Segmented Control (4-col grid for standard accounts; crisp scrollable strip for 5+ tabs) */}
        <nav
          aria-label="Settings sections"
          role="tablist"
          className={`md:hidden p-1 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 ${
            hasExtendedTabs
              ? 'flex items-stretch gap-1 overflow-x-auto no-scrollbar max-w-full'
              : 'grid grid-cols-4 gap-1'
          }`}
        >
          {settingsTabs.map((tab) => {
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[52px] px-2 py-1.5 rounded-DEFAULT flex flex-col items-center justify-center gap-0.5 transition-all ${
                  hasExtendedTabs ? 'min-w-[74px] flex-1 shrink-0' : ''
                } ${
                  selected
                    ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container-high text-light-primary dark:text-dark-primary shadow-xs'
                    : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                }`}
              >
                <span
                  className="material-symbols-outlined text-[19px]"
                  style={selected ? { fontVariationSettings: "'FILL' 1" } : undefined}
                  aria-hidden="true"
                >
                  {tab.icon}
                </span>
                <span className="font-label text-[11px] leading-tight whitespace-nowrap">
                  {tab.mobileLabel}
                </span>
              </button>
            );
          })}
        </nav>

        {/* Tablet & Desktop Editorial Underline Tab Bar */}
        <nav
          aria-label="Settings sections"
          role="tablist"
          className="hidden md:flex items-center gap-1 border-b border-light-outline-variant dark:border-dark-outline-variant overflow-x-auto no-scrollbar max-w-full"
        >
          {settingsTabs.map((tab) => {
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setActiveTab(tab.id)}
                className={`relative min-h-[44px] inline-flex items-center gap-1.5 lg:gap-2 px-3 lg:px-4 py-2.5 font-label text-label-md transition-colors whitespace-nowrap shrink-0 border-b-2 -mb-px ${
                  selected
                    ? 'border-light-primary dark:border-dark-primary text-light-primary dark:text-dark-primary'
                    : 'border-transparent text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:border-light-outline-variant'
                }`}
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  {tab.icon}
                </span>
                <span>{tab.desktopLabel}</span>
              </button>
            );
          })}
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
      {activeTab === 'profile' && (
      <section
        id="profile"
        role="tabpanel"
        className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 md:p-6 flex flex-col gap-4 md:gap-5"
      >
        <header className="flex items-baseline justify-between gap-4 pb-2.5 md:pb-3 border-b border-light-surface-container dark:border-dark-surface-container">
          <div className="flex flex-col gap-0.5">
            <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
              Student Identity &amp; Profile
            </h2>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Customize your expressive avatar, display name, and academic details.
            </p>
          </div>
        </header>

        <StudentIdentityStudio
          user={user}
          fullName={fullName}
          avatarConfig={avatarConfig}
          habitProfile={habitProfile}
          isCampusPartner={isPartner}
          onChangeFullName={setFullName}
          onChangeAvatarConfig={handleAvatarConfigChange}
          onOpenShareCard={onOpenShareMilestone}
        />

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
            {faculty === 'Other' && (
              <input
                type="text"
                aria-label="Specify your faculty"
                value={customFaculty}
                onChange={(e) => setCustomFaculty(e.target.value)}
                placeholder="Specify your faculty (e.g. Agriculture, Environmental Sciences)"
                className="mt-1 rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container px-3 md:px-3.5 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:ring-light-primary"
              />
            )}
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
              placeholder={getDepartmentPlaceholderForFaculty(faculty)}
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
          <div className="flex flex-col gap-1 md:gap-1.5 md:col-span-2">
            <label
              htmlFor="whatsapp-phone-input"
              className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface"
            >
              WhatsApp number{' '}
              <span className="font-normal text-light-on-surface-variant dark:text-dark-on-surface-variant">
                (optional)
              </span>
            </label>
            <input
              id="whatsapp-phone-input"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              value={whatsappPhone}
              onChange={(e) => {
                setWhatsappPhone(e.target.value);
                if (profileError) setProfileError(null);
              }}
              placeholder="e.g. 0803 123 4567 or +234 803 123 4567"
              className="rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container px-3 md:px-3.5 py-2 md:py-2.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:ring-light-primary"
            />
            <span className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Only used if you want us to add you to the ApexStudy student WhatsApp group or reach out for support. Leave blank to opt out.
            </span>
          </div>
        </div>

        {profileError && (
          <p className="font-body text-body-sm text-light-error dark:text-dark-error" role="alert">
            {profileError}
          </p>
        )}

        <footer className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 pt-1 md:pt-2">
          <div className="flex flex-wrap items-center gap-2">
            {onReplayOnboarding && (
              <button
                type="button"
                onClick={onReplayOnboarding}
                className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-4 py-2 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container"
              >
                Run setup guide again
              </button>
            )}
            {onReplayTour && (
              <button
                type="button"
                onClick={onReplayTour}
                className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-4 py-2 font-label text-label-md text-light-primary dark:text-dark-primary hover:bg-light-primary/5"
              >
                <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                  explore
                </span>
                <span>Replay App Tour</span>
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
      )}

      {/* 2. Subscription & Usage Allowance Section */}
      {activeTab === 'billing' && (
      <section
        id="subscription"
        role="tabpanel"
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
      )}

      {/* 3. Workspace Settings & Study Reminders Section */}
      {activeTab === 'preferences' && (
      <section
        id="workspace-settings"
        role="tabpanel"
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
              <span className="font-label text-label-md md:text-label-lg text-light-on-surface dark:text-dark-on-surface">
                Math symbol helper bar
              </span>
              <span className="font-body text-xs md:text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Quick-insert mathematical symbols in theory responses and chat.
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={user.settings.mathSymbolHelperBar}
              aria-label="Enable math symbol helper bar"
              onClick={() => updateSetting('mathSymbolHelperBar', !user.settings.mathSymbolHelperBar)}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary ${
                user.settings.mathSymbolHelperBar
                  ? 'bg-light-primary dark:bg-dark-primary'
                  : 'bg-light-surface-container-high dark:bg-dark-surface-container-high'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 rounded-full bg-white shadow-xs transition-transform ${
                  user.settings.mathSymbolHelperBar ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          <div className="py-3.5 flex items-center justify-between gap-4 sm:gap-6">
            <div className="flex flex-col gap-0.5 min-w-0">
              <span className="font-label text-label-md md:text-label-lg text-light-on-surface dark:text-dark-on-surface">
                Voice dictation in assessments
              </span>
              <span className="font-body text-xs md:text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Transcribe spoken explanations into theory answers.
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={user.settings.voiceDictation}
              aria-label="Enable voice dictation"
              onClick={() => updateSetting('voiceDictation', !user.settings.voiceDictation)}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary ${
                user.settings.voiceDictation
                  ? 'bg-light-primary dark:bg-dark-primary'
                  : 'bg-light-surface-container-high dark:bg-dark-surface-container-high'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 rounded-full bg-white shadow-xs transition-transform ${
                  user.settings.voiceDictation ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          <div className="py-3.5 flex items-center justify-between gap-4 sm:gap-6">
            <div className="flex flex-col gap-0.5 min-w-0">
              <span className="font-label text-label-md md:text-label-lg text-light-on-surface dark:text-dark-on-surface">
                Campus weekly leaderboard
              </span>
              <span className="font-body text-xs md:text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Show your display name, expressive avatar, and weekly XP on your university’s study league.
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={user.settings.leaderboardOptIn !== false}
              aria-label="Appear on campus weekly leaderboard"
              onClick={() => updateSetting('leaderboardOptIn', user.settings.leaderboardOptIn === false)}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary ${
                user.settings.leaderboardOptIn !== false
                  ? 'bg-light-primary dark:bg-dark-primary'
                  : 'bg-light-surface-container-high dark:bg-dark-surface-container-high'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 rounded-full bg-white shadow-xs transition-transform ${
                  user.settings.leaderboardOptIn !== false ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          <div className="py-3.5 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-4 sm:gap-6">
              <div className="flex flex-col gap-0.5 min-w-0">
                <span className="font-label text-label-md md:text-label-lg text-light-on-surface dark:text-dark-on-surface">
                  Daily study reminders
                </span>
                <span className="font-body text-xs md:text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {user.settings.studyReminders
                    ? `Active · Daily at ${formatReminderTime12h(reminderTime)}`
                    : 'Get a gentle daily reminder to stay on track.'}
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={user.settings.studyReminders}
                aria-label="Enable daily study reminders"
                onClick={() => {
                  const enabled = !user.settings.studyReminders;
                  updateStudyReminderSettings({
                    studyReminders: enabled,
                    studyReminderTime: reminderTime,
                    studyReminderTimezone: reminderTimezone,
                  });
                }}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary ${
                  user.settings.studyReminders
                    ? 'bg-light-primary dark:bg-dark-primary'
                    : 'bg-light-surface-container-high dark:bg-dark-surface-container-high'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 rounded-full bg-white shadow-xs transition-transform ${
                    user.settings.studyReminders ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {user.settings.studyReminders && (
              <div className="rounded-DEFAULT border border-light-outline-variant/80 dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container p-3.5 flex flex-col gap-3">
                <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
                  {REMINDER_PRESETS.map((preset) => {
                    const active = reminderTime === preset.value;
                    return (
                      <button
                        key={preset.value}
                        type="button"
                        onClick={() => {
                          updateStudyReminderSettings({
                            studyReminders: true,
                            studyReminderTime: preset.value,
                            studyReminderTimezone: reminderTimezone,
                          });
                        }}
                        className={`min-h-[40px] px-3 py-1.5 rounded-DEFAULT border font-label text-label-sm transition-colors text-center whitespace-nowrap ${
                          active
                            ? 'border-light-primary dark:border-dark-primary bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                            : 'border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low text-light-on-surface dark:text-dark-on-surface hover:border-light-outline'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center justify-between gap-3 pt-2 border-t border-light-outline-variant/60 dark:border-dark-outline-variant/60">
                  <div className="flex flex-col">
                    <span className="font-label text-xs text-light-on-surface dark:text-dark-on-surface">
                      Custom time
                    </span>
                    <span className="font-body text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      {reminderTimezone}
                    </span>
                  </div>
                  <input
                    type="time"
                    aria-label="Custom study reminder time"
                    value={reminderTime}
                    onChange={(e) => {
                      if (!e.target.value) return;
                      updateStudyReminderSettings({
                        studyReminders: true,
                        studyReminderTime: e.target.value,
                        studyReminderTimezone: reminderTimezone,
                      });
                    }}
                    className="min-h-[40px] rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low px-3 py-1 font-mono text-body-sm text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:outline-none"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-light-outline-variant/60 dark:border-dark-outline-variant/60">
                  <span className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {browserNotifState === 'granted'
                      ? `Daily email & browser reminder set for ${formatReminderTime12h(reminderTime)}.`
                      : `We'll send you a daily email reminder at ${formatReminderTime12h(reminderTime)}.`}
                  </span>

                  {browserNotifState === 'default' && (
                    <button
                      type="button"
                      onClick={() => void handleEnableBrowserAlerts()}
                      className="inline-flex items-center gap-1 font-label text-xs text-light-primary dark:text-dark-primary hover:underline whitespace-nowrap"
                    >
                      <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                        notifications_active
                      </span>
                      <span>Also enable browser pop-ups</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="py-3 md:py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-6">
            <div className="flex flex-col gap-0.5">
              <span className="font-label text-label-md md:text-label-lg text-light-on-surface dark:text-dark-on-surface">
                Appearance theme
              </span>
              <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Follow your phone/computer theme automatically, or pick Pure White or Pure Black.
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  const sys = clearUserThemePreference();
                  onUpdateUser({
                    ...user,
                    settings: {
                      ...user.settings,
                      theme: sys,
                    },
                  });
                }}
                className={`min-h-[40px] rounded-full px-3.5 py-1.5 font-label text-xs sm:text-label-md whitespace-nowrap ${
                  getStoredThemePreference() === null
                    ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                    : 'border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant'
                }`}
              >
                Auto
              </button>
              <button
                type="button"
                onClick={() => updateSetting('theme', 'light')}
                className={`min-h-[40px] rounded-full px-3.5 py-1.5 font-label text-xs sm:text-label-md whitespace-nowrap ${
                  getStoredThemePreference() === 'light'
                    ? 'bg-light-primary text-light-on-primary'
                    : 'border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant'
                }`}
              >
                Light
              </button>
              <button
                type="button"
                onClick={() => updateSetting('theme', 'dark')}
                className={`min-h-[40px] rounded-full px-3.5 py-1.5 font-label text-xs sm:text-label-md whitespace-nowrap ${
                  getStoredThemePreference() === 'dark'
                    ? 'bg-dark-primary text-dark-on-primary'
                    : 'border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant'
                }`}
              >
                Dark
              </button>
            </div>
          </div>

          {onReplayTour && (
            <div className="py-3 md:py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-6">
              <div className="flex flex-col gap-0.5">
                <span className="font-label text-label-md md:text-label-lg text-light-on-surface dark:text-dark-on-surface">
                  Interactive app tour
                </span>
                <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  See a quick highlight walkthrough of Study Spaces, XP, flashcards, and school rankings.
                </span>
              </div>
              <button
                type="button"
                onClick={onReplayTour}
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-4 py-1.5 font-label text-label-md text-light-primary dark:text-dark-primary hover:bg-light-primary/5 whitespace-nowrap shrink-0"
              >
                <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                  explore
                </span>
                <span>Replay Tour</span>
              </button>
            </div>
          )}
        </div>

        <PWAInstallPrompt variant="card" />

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
      )}

      {/* 4. Support & Account Tab */}
      {activeTab === 'support' && (
      <div role="tabpanel" className="flex flex-col gap-5">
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

      {/* Legal & Policies */}
      <section className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 md:p-6 flex flex-col md:flex-row md:items-center justify-between gap-3.5 md:gap-6">
        <div className="flex flex-col gap-0.5">
          <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
            Legal &amp; billing policies
          </h2>
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Pay-as-you-go billing with zero surprise auto-debits, refund rules, and how we keep your lecture notes private.
          </p>
        </div>
        <div className="grid grid-cols-2 md:flex md:items-center gap-2.5 md:gap-3 shrink-0 w-full md:w-auto">
          <button
            type="button"
            onClick={() => setLegalModal('terms')}
            className="min-h-[42px] rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-3.5 md:px-4 py-2 font-label text-label-md hover:bg-light-surface-container-low text-center whitespace-nowrap"
          >
            Terms of Service
          </button>
          <button
            type="button"
            onClick={() => setLegalModal('privacy')}
            className="min-h-[42px] rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-3.5 md:px-4 py-2 font-label text-label-md hover:bg-light-surface-container-low text-center whitespace-nowrap"
          >
            Privacy Policy
          </button>
        </div>
      </section>

      {/* Account Actions */}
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
      </div>
      )}

      {/* 5. Private Partner Dashboard (Strictly invisible unless logged-in email is an active founder-approved partner) */}
      {isPartner && partnerData && activeTab === 'partner' && (
        <PartnerDashboardPanel
          data={partnerData}
          onRefresh={() => void loadPartnerStatus()}
          refreshing={partnerRefreshing}
        />
      )}

      {/* 6. Private Founder Analytics, Feedback & Student Contacts (Strictly gated to founder email + server Clerk verification) */}
      {isFounder && activeTab === 'founder' && (
        <div role="tabpanel">
          <FounderAnalyticsPanel founderEmail={user.email.trim().toLowerCase()} />
        </div>
      )}

      {/* Invoices Modal (Real Paystack/Supabase Transactions in NGN) */}
      {modal === 'invoices' && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setModal('none')}
          className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-md w-full max-h-[90dvh] overflow-y-auto rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-5 sm:p-6 flex flex-col gap-4 shadow-lg"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                Billing history
              </h2>
              <button
                type="button"
                aria-label="Close billing history"
                onClick={() => setModal('none')}
                className="inline-flex items-center justify-center w-10 h-10 -mr-2 rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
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
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => {
            if (checkoutLoadingPlan !== null || confirmingPreview) return;
            setPreviewCheckout(null);
            setModal('none');
          }}
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-3 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-4xl w-full max-h-[92dvh] overflow-y-auto rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 sm:p-6 flex flex-col gap-4 sm:gap-5 shadow-xl"
          >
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
                  if (checkoutLoadingPlan !== null || confirmingPreview) return;
                  setPreviewCheckout(null);
                  setModal('none');
                }}
                className="inline-flex items-center justify-center w-10 h-10 -mr-2 -mt-1 rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container shrink-0"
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

            {referralDiscount?.eligible && referralDiscount.discountPercent > 0 && (
              <div className="rounded-DEFAULT border border-light-primary/35 dark:border-dark-primary/40 bg-light-secondary-container/50 dark:bg-dark-primary-container/40 px-3.5 py-2.5 flex items-center gap-2.5 text-xs sm:text-body-sm text-light-on-surface dark:text-dark-on-surface">
                <span
                  className="material-symbols-outlined text-[18px] text-light-primary dark:text-dark-primary shrink-0"
                  aria-hidden="true"
                >
                  verified
                </span>
                <span>
                  <strong>{referralDiscount.discountPercent}% off your first upgrade</strong> unlocked
                  {referralDiscount.partnerName ? ` via ${referralDiscount.partnerName}` : ''}. Discount applies automatically at checkout.
                </span>
              </div>
            )}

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
                  const basePriceNgn =
                    pid === 'free'
                      ? 0
                      : billingCycle === 'semester'
                        ? p.semesterPriceNgn
                        : p.monthlyPriceNgn;
                  const hasReferralDiscount =
                    pid !== 'free' &&
                    Boolean(referralDiscount?.eligible && referralDiscount.discountPercent > 0);
                  const discountedPriceNgn = hasReferralDiscount
                    ? Math.round(
                        (basePriceNgn * (100 - (referralDiscount?.discountPercent || 0))) / 100
                      )
                    : basePriceNgn;
                  const displayPrice = pid === 'free' ? '₦0' : formatNgn(discountedPriceNgn);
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

                        <div className="flex items-baseline gap-1.5 flex-wrap">
                          {hasReferralDiscount && (
                            <span className="font-body text-body-sm line-through text-light-on-surface-variant/80 dark:text-dark-on-surface-variant/80">
                              {formatNgn(basePriceNgn)}
                            </span>
                          )}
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

            <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container px-3.5 py-3 flex flex-col gap-1.5 font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
              <p className="text-light-on-surface dark:text-dark-on-surface">
                <strong>No surprise auto-debits:</strong> Pay only when you choose to renew. We&apos;ll send a friendly email reminder 3 days before your plan expires. Completed payments are non-refundable once upgraded access unlocks (except verified duplicate charges).{' '}
                <button
                  type="button"
                  onClick={() => setLegalModal('terms')}
                  className="font-label text-light-primary dark:text-dark-primary underline underline-offset-2"
                >
                  Terms of Service
                </button>{' '}
                ·{' '}
                <button
                  type="button"
                  onClick={() => setLegalModal('privacy')}
                  className="font-label text-light-primary dark:text-dark-primary underline underline-offset-2"
                >
                  Privacy Policy
                </button>
                .
              </p>
              <p>
                Provisional v1 allowances apply per billing cycle. When Pro reaches 80% (or Plus reaches 85%) of the
                monthly token budget, routine chat automatically switches to fast Eco mode so your remaining allowance
                stretches further.
              </p>
            </div>
          </div>
        </div>
      )}

      {modal === 'delete' && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setModal('none')}
          className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-md w-full max-h-[90dvh] overflow-y-auto rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-5 sm:p-6 flex flex-col gap-4 shadow-lg"
          >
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
      <LegalModal
        open={legalModal !== null}
        initialTab={legalModal || 'terms'}
        onClose={() => setLegalModal(null)}
      />
    </main>
  );
}
