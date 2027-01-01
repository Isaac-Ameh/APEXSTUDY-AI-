/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ClerkFailed, useUser, useClerk, useAuth } from '@clerk/react';
import { AnimatePresence } from 'motion/react';
import {
  AppView,
  ExamAttempt,
  ExamSetupPreset,
  LearningStyle,
  PaymentInvoiceRecord,
  PlanId,
  PreparedCourse,
  SharedStudySpacePreview,
  StudentNotification,
  StudyActivityKind,
  StudyGoal,
  StudyHabitProfile,
  SubscriptionPlanPublic,
  SubscriptionUsageStatus,
  UpcomingExamItem,
  UserAccount,
  Workspace,
} from './types';
import {
  loadAllUsers,
  loadUserWorkspaces,
  saveUserWorkspaces,
  updateStoredUser,
  computeInitials,
} from './lib/storage';
import {
  cloneSharedSpaceApi,
  deleteWorkspaceApi,
  fetchNotificationsApi,
  fetchSharedSpaceApi,
  fetchSubscriptionStatusApi,
  fetchWorkspacesApi,
  markNotificationsReadApi,
  ReferralDiscountEligibility,
  setApiAuthTokenGetter,
  syncAllWorkspacesApi,
  syncLeaderboardApi,
  upsertWorkspaceApi,
  verifySubscriptionPaymentApi,
} from './lib/api';
import { PREPARED_COURSES } from './data/preparedCourses';
import { buildTutorPreferencePrompt, isFirstYearLevel } from './lib/onboarding';
import { captureReferralFromUrl, clearPendingReferralCode, getPendingReferralCode } from './lib/referrals';
import { isAuthRoutePath, isClerkCallbackUrl } from './lib/authRouting';
import {
  applyThemeToDom,
  getStoredThemePreference,
  resolveActiveTheme,
  setUserThemePreference,
  useThemeSync,
} from './lib/theme';
import { LoadingScreen } from './components/LoadingScreen';
import { SplashScreen } from './components/SplashScreen';
import { WelcomeAuthView } from './components/WelcomeAuthView';
import { ApexLandingPage } from './components/landing/ApexLandingPage';
import { AppHeader } from './components/AppHeader';
import { MobileBottomNav } from './components/MobileBottomNav';
import { OnboardingCompletionResult, OnboardingView } from './views/OnboardingView';
import { HomeView } from './views/HomeView';
import { ExploreCoursesView } from './views/ExploreCoursesView';
import { CreateWorkspaceView } from './views/CreateWorkspaceView';
import { LearningWorkspaceView } from './views/LearningWorkspaceView';
import { ExamSetupView } from './views/ExamSetupView';
import { ExamActiveView } from './views/ExamActiveView';
import { ExamResultsView } from './views/ExamResultsView';
import { TargetedRevisionView } from './views/TargetedRevisionView';
import { LeaderboardView } from './views/LeaderboardView';
import { SettingsView } from './views/SettingsView';
import { FeedbackPromptCard, FeedbackPromptContext } from './components/FeedbackPromptCard';
import { XpCelebrationItem, XpCelebrationToast } from './components/XpCelebrationToast';
import { MilestoneShareModal, MilestoneSharePayload } from './components/MilestoneShareModal';
import { FlashcardsDeckModal } from './components/FlashcardsDeckModal';
import { ShareSpaceModal } from './components/ShareSpaceModal';
import { SharedSpaceImportModal } from './components/SharedSpaceImportModal';
import { SpotlightTourOverlay } from './components/SpotlightTourOverlay';
import { isPWAInstallSnoozed, PWAInstallPrompt } from './components/PWAInstallPrompt';
import { loadPendingLandingDraftMetadata, PendingLandingSpaceDraft } from './lib/pendingSpaceDraft';
import {
  getDisplayName,
  getVerifiedBadgeStatus,
  resolveStudentIdentity,
  saveStoredIdentity,
} from './lib/studentIdentity';
import {
  createFlashcardsFromMissedAttempt,
  createSpacedFlashcard,
  mergeFlashcards,
} from './lib/flashcards';
import {
  addUpcomingExam,
  createDefaultStudyHabits,
  dismissWhatsAppCard,
  getScholarLevelInfo,
  loadStudyHabits,
  recordStudyActivity,
  removeUpcomingExam,
  updateDailyGoalMinutes,
} from './lib/studyHabits';
import {
  canAutoPromptFeedback,
  markFeedbackDismissed,
  markFeedbackSubmitted,
} from './lib/feedbackPrompt';

function buildPreparedCourseWorkspace(
  course: PreparedCourse,
  ownerId: string,
  customInstructions?: string
): Workspace {
  const firstTopic = course.topics[0];
  const nowIso = new Date().toISOString();
  return {
    id: `ws-${course.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    ownerId,
    title: `${course.code} — ${course.title}`,
    courseCode: course.code,
    institutionContext: course.institutionContext,
    sourceType: 'prepared',
    preparedCourseId: course.id,
    examStyle: 'both',
    customInstructions: customInstructions?.trim() || undefined,
    statusBadge: 'Prepared course',
    lastActivityLabel: 'Just now',
    updatedAt: nowIso,
    summaryPreview: `Ready-made course with ${course.topics.length} clear topics to explore.`,
    outlineConfirmed: false,
    outlineOrigin: 'prepared',
    currentTopicIndex: 0,
    pendingCheckQuestions: [],
    learningState: {
      conceptsTaught: [],
      demonstratedUnderstanding: [],
      misconceptions: [],
      conceptsRequiringRevision: [],
      lastActiveTopicId: firstTopic?.id,
      sessionCount: 1,
      lastUpdatedAt: nowIso,
    },
    materials: [
      {
        id: `mat-prep-${course.id}`,
        filename: `${course.code.replace(/\s+/g, '')}_Curated_Guide.md`,
        mimeType: 'text/markdown',
        sizeBytes: 38000,
        role: 'notes',
        status: 'extracted',
        label: `Prepared course · ${course.topics.length} topics`,
        extractedText: course.groundingNotes,
      },
      ...(course.driveMaterials || []).map((dm, idx) => ({
        id: `mat-drive-${course.id}-${idx}`,
        filename: dm.title,
        mimeType: 'application/pdf',
        sizeBytes: 250000,
        role: dm.role,
        status: 'extracted' as const,
        label:
          dm.role === 'past_questions'
            ? 'Drive PDF · Past questions'
            : 'Drive PDF · Course notes',
        extractedText: `[Google Drive Resource: ${dm.title} (${dm.driveUrl})]\n${course.groundingNotes}`,
      })),
    ],
    topics: course.topics.map((t, i) => ({
      id: t.id,
      order: i + 1,
      title: t.title,
      summary: t.summary,
      sourceRef: t.sourceRef,
      status: 'not_started',
    })),
    messages: [
      {
        id: `msg-prep-init-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        role: 'tutor',
        kind: 'orientation',
        timestamp: nowIso,
        topicId: firstTopic?.id,
        text: `Glad to have you in ${course.code}. Take a quick look at the topic sequence below—you can reorder or adjust anything in the outline, or jump straight into Topic 1 whenever you're ready.`,
      },
    ],
    examAttempts: [],
  };
}

function AuthenticatedApp({ openDraftOnReady = false }: { openDraftOnReady?: boolean }) {
  const { user: clerkUser } = useUser();
  const { getToken } = useAuth();
  const { signOut } = useClerk();

  const [view, setView] = useState<AppView>('loading');
  const [user, setUser] = useState<UserAccount | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>(null);
  const [activeAttemptId, setActiveAttemptId] = useState<string | null>(null);
  const [pendingRevisionPriorities, setPendingRevisionPriorities] = useState<string[] | null>(null);
  const [subscription, setSubscription] = useState<SubscriptionUsageStatus | null>(null);
  const [plans, setPlans] = useState<Record<PlanId, SubscriptionPlanPublic> | null>(null);
  const [invoices, setInvoices] = useState<PaymentInvoiceRecord[]>([]);
  const [referralDiscount, setReferralDiscount] = useState<ReferralDiscountEligibility | null>(null);
  const [paystackConfigured, setPaystackConfigured] = useState(false);
  const [paymentNotice, setPaymentNotice] = useState<{ kind: 'success' | 'error'; message: string } | null>(null);
  const [workspaceLimitNotice, setWorkspaceLimitNotice] = useState<string | null>(null);
  const [pendingDraftMeta, setPendingDraftMeta] = useState<PendingLandingSpaceDraft | null>(() =>
    loadPendingLandingDraftMetadata()
  );
  const autoOpenedDraftRef = useRef(false);

  const getTokenRef = useRef(getToken);
  getTokenRef.current = getToken;

  const [feedbackPrompt, setFeedbackPrompt] = useState<FeedbackPromptContext | null>(null);
  const [habitProfile, setHabitProfile] = useState<StudyHabitProfile>(() =>
    createDefaultStudyHabits(20)
  );
  const [xpCelebration, setXpCelebration] = useState<XpCelebrationItem | null>(null);
  const [shareMilestonePayload, setShareMilestonePayload] = useState<MilestoneSharePayload | null>(null);
  const [flashcardsWorkspaceId, setFlashcardsWorkspaceId] = useState<string | null>(null);
  const [shareSpaceWorkspaceId, setShareSpaceWorkspaceId] = useState<string | null>(null);
  const [pendingSharedSpace, setPendingSharedSpace] = useState<SharedStudySpacePreview | null>(null);
  const [isCloningSharedSpace, setIsCloningSharedSpace] = useState(false);
  const [cloneSharedSpaceError, setCloneSharedSpaceError] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<StudentNotification[]>([]);
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState(0);
  const [showSpotlightTour, setShowSpotlightTour] = useState(false);
  const [showPostTourInstallModal, setShowPostTourInstallModal] = useState(false);
  const syncTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const pendingWorkspacesRef = useRef<Map<string, Workspace>>(new Map());
  const lastLeaderboardSyncSigRef = useRef<string>('');
  const notificationsFetchedForRef = useRef<string>('');

  useEffect(() => {
    if (!user?.id) return;
    setHabitProfile(loadStudyHabits(user.id));
  }, [user?.id]);

  // Fetch Duolingo-style in-app & browser notifications (time-of-day lock-in, paused course, rank nudges, Top-3 Pro rewards, New Year launch)
  useEffect(() => {
    if (!user?.id || view === 'loading' || view === 'onboarding') return;
    const sortedSpaces = [...workspaces].sort(
      (a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime()
    );
    const pausedSpace =
      sortedSpaces.find((w) => w.topics.some((t) => t.status !== 'completed')) || sortedSpaces[0];
    const activeCourseCode = (pausedSpace?.courseCode || pausedSpace?.title || '').trim().slice(0, 40);
    const pausedTopic =
      pausedSpace?.topics?.[pausedSpace.currentTopicIndex] ||
      pausedSpace?.topics?.find((t) => t.status !== 'completed') ||
      pausedSpace?.topics?.[0];
    const activeTopicTitle = (pausedTopic?.title || '').trim().slice(0, 90);

    const fetchKey = `${user.id}:${user.institution || ''}:${activeCourseCode}:${habitProfile.dailyGoalMinutes}`;
    if (notificationsFetchedForRef.current === fetchKey) return;
    notificationsFetchedForRef.current = fetchKey;

    let cancelled = false;
    void fetchNotificationsApi({
      institution: user.institution || '',
      name: user.fullName || '',
      streak: habitProfile.currentStreak,
      todayMinutes: habitProfile.todayMinutes,
      weeklyXp: habitProfile.weeklyXp,
      activeCourseCode,
      activeTopicTitle,
      dailyGoalMinutes: habitProfile.dailyGoalMinutes,
      clientHour: new Date().getHours(),
    })
      .then((res) => {
        if (cancelled) return;
        setNotifications(res.notifications || []);
        setUnreadNotificationsCount(res.unreadCount || 0);

        // Optional browser alert once per session for a high-priority unread notification if user allowed browser alerts
        if (
          typeof window !== 'undefined' &&
          'Notification' in window &&
          window.Notification.permission === 'granted'
        ) {
          const highlight = (res.notifications || []).find(
            (n) =>
              !n.read &&
              (n.kind === 'top3_pro_won' ||
                n.kind === 'rank_nudge' ||
                n.kind === 'streak' ||
                n.kind === 'app_update')
          );
          if (highlight) {
            const alertSessionKey = `apex_browser_alert_${highlight.id}`;
            try {
              if (!window.sessionStorage.getItem(alertSessionKey)) {
                window.sessionStorage.setItem(alertSessionKey, '1');
                new window.Notification(`${highlight.emoji} ${highlight.title}`, {
                  body: highlight.body,
                  icon: '/pwa-192x192.png',
                });
              }
            } catch {
              // Ignore browser Notification restrictions
            }
          }
        }
      })
      .catch(() => {
        notificationsFetchedForRef.current = '';
      });

    return () => {
      cancelled = true;
    };
  }, [
    user?.id,
    user?.institution,
    user?.fullName,
    workspaces,
    habitProfile.currentStreak,
    habitProfile.todayMinutes,
    habitProfile.dailyGoalMinutes,
    habitProfile.weeklyXp,
    view,
  ]);

  // Automatically launch Pre-Tour Story Cards + Spotlight Guided Tour once on first arrival at Home
  useEffect(() => {
    if (!user?.id || !user.onboardingCompleted || view !== 'home') return;
    const latestDraft = loadPendingLandingDraftMetadata();
    setPendingDraftMeta(latestDraft);

    const tourKey = `apex_tour_completed_ny_v2:${user.id}`;
    let tourAlreadyDone = false;
    try {
      tourAlreadyDone = window.localStorage.getItem(tourKey) === '1';
    } catch {
      tourAlreadyDone = false;
    }

    if (tourAlreadyDone) {
      // Returning user who already took the tour and just submitted a landing Study Space draft
      if ((openDraftOnReady || latestDraft) && !autoOpenedDraftRef.current && latestDraft) {
        autoOpenedDraftRef.current = true;
        setView('create-workspace');
      }
      return;
    }

    const timer = window.setTimeout(() => {
      setShowSpotlightTour(true);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [user?.id, user?.onboardingCompleted, view, openDraftOnReady]);

  const handleCloseSpotlightTour = useCallback(() => {
    setShowSpotlightTour(false);
    if (user?.id) {
      try {
        window.localStorage.setItem(`apex_tour_completed_ny_v2:${user.id}`, '1');
      } catch {
        // Ignore storage error
      }
    }
    const latestDraft = loadPendingLandingDraftMetadata();
    setPendingDraftMeta(latestDraft);
    if (latestDraft && !autoOpenedDraftRef.current) {
      autoOpenedDraftRef.current = true;
      setView('create-workspace');
      return;
    }
    if (!isPWAInstallSnoozed()) {
      window.setTimeout(() => {
        setShowPostTourInstallModal(true);
      }, 380);
    }
  }, [user?.id]);

  const handleReplayTour = useCallback(() => {
    setPendingDraftMeta(loadPendingLandingDraftMetadata());
    setView('home');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    window.setTimeout(() => {
      setShowSpotlightTour(true);
    }, 220);
  }, []);

  const handleMarkNotificationRead = useCallback((notificationId: string) => {
    setNotifications((prev) =>
      prev.map((item) => (item.id === notificationId ? { ...item, read: true } : item))
    );
    setUnreadNotificationsCount((prev) => Math.max(0, prev - 1));
    void markNotificationsReadApi({ notificationId }).catch(() => undefined);
  }, []);

  const handleMarkAllNotificationsRead = useCallback(() => {
    setNotifications((prev) => prev.map((item) => ({ ...item, read: true })));
    setUnreadNotificationsCount(0);
    void markNotificationsReadApi({ all: true }).catch(() => undefined);
  }, []);

  // Background weekly XP & streak sync to Campus Leaderboard (deduplicated by payload signature)
  useEffect(() => {
    if (!user?.id || view === 'loading') return;
    const identity = resolveStudentIdentity(user);
    const badgeStatus = getVerifiedBadgeStatus(user, habitProfile);
    const levelInfo = getScholarLevelInfo(habitProfile.xpTotal);
    const payload = {
      displayName: getDisplayName(user.fullName),
      institution: user.institution || 'University',
      department: user.department || '',
      weeklyXp: habitProfile.weeklyXp,
      xpTotal: habitProfile.xpTotal,
      currentStreak: habitProfile.currentStreak,
      level: levelInfo.level,
      levelTitle: levelInfo.title,
      verified: badgeStatus.verified,
      optedIn: user.settings.leaderboardOptIn !== false,
      avatarConfig: identity.avatarConfig,
    };
    const signature = JSON.stringify([user.id, payload]);
    if (signature === lastLeaderboardSyncSigRef.current) return;

    const timer = window.setTimeout(() => {
      lastLeaderboardSyncSigRef.current = signature;
      void syncLeaderboardApi(payload).catch(() => {
        lastLeaderboardSyncSigRef.current = '';
      });
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [habitProfile, user, view]);

  // Check for incoming /?share=<code> course link once signed in
  useEffect(() => {
    if (!user?.id || view === 'loading' || view === 'onboarding') return;
    let shareCode = '';
    try {
      const params = new URLSearchParams(window.location.search);
      const fromUrl = params.get('share')?.trim() || '';
      if (fromUrl) {
        shareCode = fromUrl;
        params.delete('share');
        const nextSearch = params.toString();
        window.history.replaceState(
          {},
          document.title,
          `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}`
        );
      } else {
        shareCode = window.localStorage.getItem('apexstudy_pending_share_code_v1')?.trim() || '';
      }
    } catch {
      return;
    }

    if (!shareCode || !/^[A-Za-z0-9_-]{6,32}$/.test(shareCode)) return;
    let cancelled = false;
    void fetchSharedSpaceApi(shareCode)
      .then((res) => {
        if (!cancelled && res.space) {
          setCloneSharedSpaceError(null);
          setPendingSharedSpace(res.space);
        }
      })
      .catch(() => {
        try {
          window.localStorage.removeItem('apexstudy_pending_share_code_v1');
        } catch {
          // Ignore storage error
        }
      });

    return () => {
      cancelled = true;
    };
  }, [user?.id, view]);

  const triggerStudyActivity = useCallback(
    (kind: StudyActivityKind, label: string, courseCode?: string) => {
      if (!user?.id) return;
      const result = recordStudyActivity(user.id, { kind, label, courseCode });
      setHabitProfile(result.profile);

      let headline = label;
      let detail = `Today: ${result.profile.todayMinutes}/${result.profile.dailyGoalMinutes} min`;
      let tone: XpCelebrationItem['tone'] = 'xp';

      if (result.newlyUnlockedBadge) {
        headline = `Badge unlocked: ${result.newlyUnlockedBadge.title}`;
        detail = result.newlyUnlockedBadge.description;
        tone = 'badge';
      } else if (result.dailyGoalJustMet) {
        headline = 'Daily study goal reached!';
        detail = `Day ${result.profile.currentStreak} streak locked in`;
        tone = 'streak';
      } else if (result.streakExtended) {
        headline =
          result.profile.currentStreak === 1
            ? 'Day 1 streak started!'
            : `Day ${result.profile.currentStreak} streak protected!`;
        detail = `${result.profile.todayMinutes}/${result.profile.dailyGoalMinutes} min studied today`;
        tone = 'streak';
      }

      setXpCelebration({
        id: `xp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        xpEarned: result.xpEarned,
        headline,
        detail,
        tone,
      });
    },
    [user?.id]
  );

  const isJwtExpiringSoon = (jwt: string, bufferSeconds = 12): boolean => {
    try {
      const parts = jwt.split('.');
      if (parts.length !== 3) return false;
      const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
      const parsed = JSON.parse(atob(padded)) as { exp?: number };
      if (typeof parsed.exp !== 'number') return false;
      return parsed.exp * 1000 <= Date.now() + bufferSeconds * 1000;
    } catch {
      return false;
    }
  };

  const acquireClerkToken = useCallback(async (forceRefresh = false): Promise<string | null> => {
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const shouldSkipCache = forceRefresh || attempt > 0;
        let t = await getTokenRef.current(shouldSkipCache ? { skipCache: true } : undefined);
        if (t && !shouldSkipCache && isJwtExpiringSoon(t, 12)) {
          const fresh = await getTokenRef.current({ skipCache: true }).catch(() => null);
          if (fresh) t = fresh;
        }
        if (t) return t;
      } catch {
        // Retry briefly while Clerk session hydrates
      }
      await new Promise((r) => setTimeout(r, 250));
    }
    return null;
  }, []);

  // Register Clerk Bearer token getter globally for all AI & subscription API calls
  useEffect(() => {
    setApiAuthTokenGetter(acquireClerkToken);
    return () => setApiAuthTokenGetter(null);
  }, [acquireClerkToken]);

  // Clean up any leftover Clerk auth/callback path (/sign-in, /sign-up, /sso-callback) once signed in
  useEffect(() => {
    if (isAuthRoutePath()) {
      const params = new URLSearchParams(window.location.search);
      const keepSearch = params.has('reference') || params.has('trxref') ? window.location.search : '';
      window.history.replaceState({}, document.title, `/${keepSearch}`);
    }
  }, []);

  const applySubscriptionToUser = useCallback((sub: SubscriptionUsageStatus | null) => {
    if (!sub) return;
    setSubscription(sub);
    setUser((prev) =>
      prev
        ? {
            ...prev,
            planId: sub.planId,
            planName: sub.planDisplayName,
            planStatus: sub.planStatusBadge,
            renewsOn: sub.resetDate,
          }
        : prev
    );
  }, []);

  const refreshSubscriptionStatus = useCallback(
    async (tokenOverride?: string | null) => {
      try {
        const token = tokenOverride !== undefined ? tokenOverride : await acquireClerkToken();
        const res = await fetchSubscriptionStatusApi(token);
        if (res.plans) setPlans(res.plans);
        setPaystackConfigured(Boolean(res.paystackConfigured));
        if (Array.isArray(res.invoices)) setInvoices(res.invoices);
        if (res.referralDiscount) setReferralDiscount(res.referralDiscount);
        if (res.subscription) applySubscriptionToUser(res.subscription);
      } catch (err) {
        console.warn('[Subscription] Unable to refresh status:', err);
      }
    },
    [acquireClerkToken, applySubscriptionToUser]
  );

  const syncSingleWorkspaceToCloud = useCallback(
    async (workspace: Workspace, immediate = false) => {
      pendingWorkspacesRef.current.set(workspace.id, workspace);
      const existingTimer = syncTimersRef.current.get(workspace.id);
      if (existingTimer) {
        clearTimeout(existingTimer);
        syncTimersRef.current.delete(workspace.id);
      }

      const execute = async () => {
        const latest = pendingWorkspacesRef.current.get(workspace.id) || workspace;
        pendingWorkspacesRef.current.delete(workspace.id);
        try {
          const token = await acquireClerkToken();
          await upsertWorkspaceApi(latest, token);
        } catch (err) {
          console.warn('[Workspace Sync] Failed to persist workspace to Supabase:', err);
        }
      };

      if (immediate) {
        await execute();
      } else {
        const timer = setTimeout(() => {
          syncTimersRef.current.delete(workspace.id);
          void execute();
        }, 600);
        syncTimersRef.current.set(workspace.id, timer);
      }
    },
    [acquireClerkToken]
  );

  // Sync Clerk user to Supabase and initialize workspaces from Supabase
  useEffect(() => {
    if (!clerkUser) return;
    let cancelled = false;

    const email =
      clerkUser.primaryEmailAddress?.emailAddress ||
      clerkUser.emailAddresses?.[0]?.emailAddress ||
      'student@university.edu';
    const fullName = clerkUser.fullName || clerkUser.username || 'Student';
    const clerkId = clerkUser.id;

    const clerkUnsafeOnboardingDone = Boolean(
      (clerkUser.unsafeMetadata as { onboardingCompleted?: boolean } | undefined)?.onboardingCompleted
    );
    const clerkAccountAgeMs = clerkUser.createdAt
      ? Date.now() - new Date(clerkUser.createdAt).getTime()
      : 0;
    const isOlderClerkAccount = clerkAccountAgeMs > 5 * 60 * 1000;

    const createAccount = (
      resolvedId: string,
      profile?: {
        email?: string;
        fullName?: string;
        institution?: string;
        studyLevel?: string;
        initials?: string;
        faculty?: string;
        department?: string;
        studyGoal?: StudyGoal;
        learningStyle?: LearningStyle;
        joinedWhatsApp?: boolean;
        whatsappPhone?: string;
        studyReminderEnabled?: boolean;
        studyReminderTime?: string;
        studyReminderTimezone?: string;
        referredByCode?: string;
        onboardingCompleted?: boolean;
      },
      isExistingAccount = false
    ): UserAccount => {
      const localStored = loadAllUsers()[resolvedId] || loadAllUsers()[clerkId];
      const mergedCompleted = Boolean(
        profile?.onboardingCompleted ||
          localStored?.onboardingCompleted ||
          isExistingAccount ||
          clerkUnsafeOnboardingDone ||
          isOlderClerkAccount
      );
      const baseSettings = localStored?.settings || {
        defaultExamFormat: 'theory' as const,
        mathSymbolHelperBar: true,
        voiceDictation: true,
        studyReminders: false,
        studyReminderTime: '20:00',
        studyReminderTimezone: 'Africa/Lagos',
        theme: 'light' as const,
      };
      return {
        id: resolvedId,
        fullName: profile?.fullName || localStored?.fullName || fullName,
        email: profile?.email || localStored?.email || email,
        institution: profile?.institution || localStored?.institution || 'University',
        studyLevel: profile?.studyLevel || localStored?.studyLevel || 'Undergraduate',
        faculty: profile?.faculty || localStored?.faculty,
        department: profile?.department || localStored?.department,
        studyGoal: profile?.studyGoal || localStored?.studyGoal,
        learningStyle: profile?.learningStyle || localStored?.learningStyle,
        joinedWhatsApp: Boolean(profile?.joinedWhatsApp || localStored?.joinedWhatsApp),
        whatsappPhone: profile?.whatsappPhone ?? localStored?.whatsappPhone,
        referredByCode: profile?.referredByCode ?? localStored?.referredByCode,
        onboardingCompleted: mergedCompleted,
        initials: profile?.initials || computeInitials(profile?.fullName || localStored?.fullName || fullName),
        planId: 'free',
        planName: 'ApexStudy Free',
        planStatus: 'Free · Active',
        renewsOn: 'Next billing cycle',
        settings: {
          ...baseSettings,
          studyReminders:
            typeof profile?.studyReminderEnabled === 'boolean'
              ? profile.studyReminderEnabled
              : baseSettings.studyReminders,
          studyReminderTime: profile?.studyReminderTime || baseSettings.studyReminderTime || '20:00',
          studyReminderTimezone:
            profile?.studyReminderTimezone || baseSettings.studyReminderTimezone || 'Africa/Lagos',
        },
        createdAt: localStored?.createdAt || new Date().toISOString(),
      };
    };

    const mergeLocalBuckets = (canonicalId: string, legacyId: string): Workspace[] => {
      const fromCanonical = loadUserWorkspaces(canonicalId);
      const fromLegacy = legacyId !== canonicalId ? loadUserWorkspaces(legacyId) : [];
      const map = new Map<string, Workspace>();
      for (const ws of [...fromLegacy, ...fromCanonical]) {
        const normalized = { ...ws, ownerId: canonicalId };
        const existing = map.get(normalized.id);
        if (!existing || (Date.parse(normalized.updatedAt) || 0) >= (Date.parse(existing.updatedAt) || 0)) {
          map.set(normalized.id, normalized);
        }
      }
      return Array.from(map.values());
    };

    (async () => {
      try {
        const token = await acquireClerkToken();

        let data: {
          userId?: string;
          isExistingAccount?: boolean;
          syncedToSupabase?: boolean;
          profile?: {
            email?: string;
            fullName?: string;
            institution?: string;
            studyLevel?: string;
            initials?: string;
            faculty?: string;
            department?: string;
            studyGoal?: StudyGoal;
            learningStyle?: LearningStyle;
            joinedWhatsApp?: boolean;
            whatsappPhone?: string;
            studyReminderEnabled?: boolean;
            studyReminderTime?: string;
            studyReminderTimezone?: string;
            referredByCode?: string;
            onboardingCompleted?: boolean;
          };
        } = {};

        const pendingRefCode = captureReferralFromUrl() || getPendingReferralCode() || undefined;

        for (let attempt = 0; attempt < 2; attempt++) {
          const authToken = attempt === 0 ? token : await acquireClerkToken();
          const res = await fetch('/api/auth/sync', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
            },
            body: JSON.stringify({
              clerkUserId: clerkId,
              email,
              fullName,
              institution: 'University',
              studyLevel: 'Undergraduate',
              initials: computeInitials(fullName),
              ...(pendingRefCode ? { referredByCode: pendingRefCode } : {}),
            }),
          });

          if (res.ok) {
            data = await res.json();
            break;
          } else {
            const errBody = await res.json().catch(() => ({}));
            console.warn(`[Auth Sync] Attempt ${attempt + 1} failed (${res.status}):`, errBody?.error || '');
          }
        }

        if (cancelled) return;
        const acc = createAccount(data.userId || clerkId, data.profile, Boolean(data.isExistingAccount));
        setUser(acc);

        const localWorkspaces = mergeLocalBuckets(acc.id, clerkId);
        let finalWorkspaces = localWorkspaces;

        try {
          const wsToken = token || (await acquireClerkToken());
          if (localWorkspaces.length > 0) {
            const synced = await syncAllWorkspacesApi(localWorkspaces, wsToken);
            finalWorkspaces = synced.workspaces;
          } else {
            const fetched = await fetchWorkspacesApi(wsToken);
            finalWorkspaces = fetched.workspaces;
          }
        } catch (wsErr) {
          console.warn('[Workspace Sync] Falling back to cached local workspaces:', wsErr);
        }

        if (cancelled) return;
        saveUserWorkspaces(acc.id, finalWorkspaces);
        setWorkspaces(finalWorkspaces);

        // Returning users (existing profile, prior Clerk account, saved spaces, or completed onboarding) skip onboarding
        const effectiveOnboardingCompleted = Boolean(
          acc.onboardingCompleted || data.isExistingAccount || finalWorkspaces.length > 0
        );
        if (effectiveOnboardingCompleted && !acc.onboardingCompleted) {
          const updatedAcc: UserAccount = { ...acc, onboardingCompleted: true };
          setUser(updatedAcc);
          updateStoredUser(updatedAcc);
        } else if (effectiveOnboardingCompleted) {
          updateStoredUser(acc);
        }

        // Handle Paystack redirect verification (?reference=... or ?trxref=...) if returning from checkout
        const params = new URLSearchParams(window.location.search);
        const payRef = params.get('reference') || params.get('trxref');
        const payPlan = params.get('planId');
        const payCycle = params.get('billingCycle');

        if (payRef) {
          try {
            const verified = await verifySubscriptionPaymentApi({
              reference: payRef,
              planId: payPlan === 'pro' || payPlan === 'plus' ? payPlan : undefined,
              billingCycle: payCycle === 'semester' ? 'semester' : 'monthly',
            });
            if (!cancelled) {
              if (verified.subscription) applySubscriptionToUser(verified.subscription);
              if (Array.isArray(verified.invoices)) setInvoices(verified.invoices);
              if (verified.referralDiscount) setReferralDiscount(verified.referralDiscount);
              setPaymentNotice({
                kind: 'success',
                message: `Payment verified! Your ApexStudy ${verified.planId === 'plus' ? 'Plus' : 'Pro'} (${
                  verified.billingCycle === 'semester' ? 'Semester Pass' : 'Monthly'
                }) plan is now active.`,
              });
              setView('settings');
            }
          } catch (payErr) {
            if (!cancelled) {
              setPaymentNotice({
                kind: 'error',
                message:
                  payErr instanceof Error
                    ? payErr.message
                    : 'Could not verify Paystack payment yet. If you were debited, refresh in a moment.',
              });
              setView('settings');
            }
          } finally {
            window.history.replaceState({}, document.title, window.location.pathname);
          }
          await refreshSubscriptionStatus(token);
        } else {
          // Enter the dashboard or onboarding immediately without blocking on subscription telemetry
          if (!cancelled) setView(effectiveOnboardingCompleted ? 'home' : 'onboarding');
          void refreshSubscriptionStatus(token);
        }
      } catch (err) {
        console.warn('[Auth Sync] Unexpected error during login sync:', err);
        if (cancelled) return;
        const acc = createAccount(clerkId);
        const cachedWorkspaces = loadUserWorkspaces(acc.id);
        const effectiveDone = Boolean(acc.onboardingCompleted || cachedWorkspaces.length > 0);
        setUser(effectiveDone ? { ...acc, onboardingCompleted: true } : acc);
        setWorkspaces(cachedWorkspaces);
        setView(effectiveDone ? 'home' : 'onboarding');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [clerkUser?.id, acquireClerkToken, applySubscriptionToUser, refreshSubscriptionStatus]);

  // Keep usage counters fresh whenever user opens Settings or returns to Home
  useEffect(() => {
    if (view === 'settings' || view === 'home') {
      void refreshSubscriptionStatus();
    }
  }, [view, refreshSubscriptionStatus]);

  useEffect(() => {
    const timers = syncTimersRef.current;
    return () => {
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
    };
  }, []);

  // Sync light/dark theme class on <html> cleanly with stored/device preference
  const initialThemeSyncedRef = useRef(false);
  useEffect(() => {
    if (!user) return;
    if (!initialThemeSyncedRef.current) {
      initialThemeSyncedRef.current = true;
      const stored = getStoredThemePreference();
      if (stored) {
        applyThemeToDom(stored);
        if (user.settings.theme !== stored) {
          setUser((prev) =>
            prev ? { ...prev, settings: { ...prev.settings, theme: stored } } : prev
          );
        }
        return;
      }
      const effective = user.settings.theme === 'dark' ? 'dark' : resolveActiveTheme();
      applyThemeToDom(effective);
      if (user.settings.theme !== effective) {
        setUser((prev) =>
          prev ? { ...prev, settings: { ...prev.settings, theme: effective } } : prev
        );
      }
      return;
    }
    applyThemeToDom(user.settings.theme === 'dark' ? 'dark' : 'light');
  }, [user?.id, user?.settings.theme]);

  // Trigger a daily native browser study reminder when enabled and permission is granted
  useEffect(() => {
    if (!user?.settings.studyReminders) return;
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (window.Notification.permission !== 'granted') return;

    const targetTime = user.settings.studyReminderTime || '20:00';
    const checkAndNotify = () => {
      const now = new Date();
      const hh = String(now.getHours()).padStart(2, '0');
      const mm = String(now.getMinutes()).padStart(2, '0');
      if (`${hh}:${mm}` !== targetTime) return;

      const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const storageKey = `apex_last_study_notif_${user.id}`;
      try {
        if (window.localStorage.getItem(storageKey) === todayKey) return;
        window.localStorage.setItem(storageKey, todayKey);
        new window.Notification('ApexStudy AI · Time to study', {
          body: 'Ready for 15 focused minutes? Pick up your active course or try a quick practice check.',
        });
      } catch {
        // Ignore if notification constructor is blocked in current context
      }
    };

    checkAndNotify();
    const intervalId = window.setInterval(checkAndNotify, 60_000);
    return () => window.clearInterval(intervalId);
  }, [user?.id, user?.settings.studyReminders, user?.settings.studyReminderTime]);

  const activeWorkspace = useMemo(
    () => workspaces.find((w) => w.id === activeWorkspaceId) || null,
    [workspaces, activeWorkspaceId]
  );

  const activeAttempt = useMemo(() => {
    if (!activeWorkspace || !activeAttemptId) return null;
    return activeWorkspace.examAttempts.find((a) => a.id === activeAttemptId) || null;
  }, [activeWorkspace, activeAttemptId]);

  const persistWorkspaces = (ownerId: string, next: Workspace[]) => {
    setWorkspaces(next);
    saveUserWorkspaces(ownerId, next);
  };

  const handleUpdateUser = (updated: UserAccount) => {
    if (updated.settings.theme !== user?.settings.theme) {
      setUserThemePreference(updated.settings.theme === 'dark' ? 'dark' : 'light');
    }
    if (updated.handle || updated.avatarConfig) {
      const resolved = resolveStudentIdentity(updated);
      saveStoredIdentity(updated.id, {
        handle: updated.handle || resolved.handle,
        avatarConfig: updated.avatarConfig || resolved.avatarConfig,
      });
    }
    setUser(updated);
    updateStoredUser(updated);

    if (clerkUser) {
      void (async () => {
        try {
          const token = await acquireClerkToken();
          await fetch('/api/auth/profile', {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify({
              clerkUserId: clerkUser.id,
              email: updated.email,
              fullName: updated.fullName,
              institution: updated.institution,
              studyLevel: updated.studyLevel,
              faculty: updated.faculty,
              department: updated.department,
              studyGoal: updated.studyGoal,
              learningStyle: updated.learningStyle,
              joinedWhatsApp: updated.joinedWhatsApp,
              whatsappPhone: updated.whatsappPhone,
              studyReminderEnabled: updated.settings.studyReminders,
              studyReminderTime: updated.settings.studyReminderTime,
              studyReminderTimezone: updated.settings.studyReminderTimezone,
              onboardingCompleted: updated.onboardingCompleted,
              initials: updated.initials,
            }),
          });
        } catch {
          // Local state already updated
        }
      })();
    }
  };

  const handleSignOut = async () => {
    // Flush any debounced workspace writes before Clerk signs out
    const pendingEntries = Array.from(pendingWorkspacesRef.current.values());
    syncTimersRef.current.forEach((timer) => clearTimeout(timer));
    syncTimersRef.current.clear();
    if (pendingEntries.length > 0) {
      try {
        const token = await acquireClerkToken();
        await syncAllWorkspacesApi(pendingEntries, token);
        pendingWorkspacesRef.current.clear();
      } catch {
        // Best-effort flush before sign out
      }
    }
    await signOut();
  };

  const handleDeleteAccount = () => {
    if (!user) return;
    void handleSignOut();
  };

  const handleUpdateWorkspace = (updated: Workspace) => {
    if (!user) return;
    const normalized: Workspace = { ...updated, ownerId: user.id };
    const next = workspaces.map((w) => (w.id === normalized.id ? normalized : w));
    persistWorkspaces(user.id, next);
    const isStreamingMsg = normalized.messages.some((m) => m.streamingStatus === 'streaming');
    void syncSingleWorkspaceToCloud(normalized, !isStreamingMsg);
  };

  const handleDeleteWorkspace = (workspaceId: string) => {
    if (!user) return;
    const existingTimer = syncTimersRef.current.get(workspaceId);
    if (existingTimer) {
      clearTimeout(existingTimer);
      syncTimersRef.current.delete(workspaceId);
    }
    pendingWorkspacesRef.current.delete(workspaceId);

    const next = workspaces.filter((w) => w.id !== workspaceId);
    persistWorkspaces(user.id, next);
    if (activeWorkspaceId === workspaceId) {
      setActiveWorkspaceId(null);
      setView('workspaces');
    }

    void (async () => {
      try {
        const token = await acquireClerkToken();
        await deleteWorkspaceApi(workspaceId, token);
      } catch (err) {
        console.warn('[Workspace Sync] Failed to delete workspace in Supabase:', err);
      }
    })();
  };

  const handleOpenWorkspace = (workspaceId: string) => {
    setActiveWorkspaceId(workspaceId);
    const target = workspaces.find((w) => w.id === workspaceId);
    if (target && user) {
      const currentTopic = target.topics[target.currentTopicIndex] || target.topics[0];
      const nextSessionCount = (target.learningState?.sessionCount || 1) + 1;
      const updatedTarget: Workspace = {
        ...target,
        ownerId: user.id,
        learningState: {
          conceptsTaught: target.learningState?.conceptsTaught || [],
          demonstratedUnderstanding: target.learningState?.demonstratedUnderstanding || [],
          misconceptions: target.learningState?.misconceptions || [],
          conceptsRequiringRevision: target.learningState?.conceptsRequiringRevision || [],
          lastSessionSummary: target.learningState?.lastSessionSummary,
          lastActiveTopicId: target.learningState?.lastActiveTopicId || currentTopic?.id,
          sessionCount: nextSessionCount,
          lastUpdatedAt: target.learningState?.lastUpdatedAt || target.updatedAt,
        },
      };
      const next = workspaces.map((w) => (w.id === workspaceId ? updatedTarget : w));
      persistWorkspaces(user.id, next);
      void syncSingleWorkspaceToCloud(updatedTarget, false);
    }
    const inProgress = target?.examAttempts.find((a) => a.status === 'in_progress');
    if (inProgress) {
      setActiveAttemptId(inProgress.id);
    }
    setPendingRevisionPriorities(null);
    setView('learning');
  };

  const maxWorkspacesAllowed = subscription?.maxWorkspaces ?? 2;
  const activePlanName = subscription?.planName || 'Free';
  const activeMaxUploadSizeMb = subscription?.maxUploadSizeMb ?? 35;
  const [openUpgradeModalOnSettings, setOpenUpgradeModalOnSettings] = useState(false);
  const [examSetupPreset, setExamSetupPreset] = useState<ExamSetupPreset | null>(null);

  const handleOpenUpgrade = useCallback(() => {
    setWorkspaceLimitNotice(null);
    setOpenUpgradeModalOnSettings(true);
    setView('settings');
  }, []);

  const handleToggleTheme = useCallback(() => {
    if (!user) return;
    const nextTheme: 'light' | 'dark' = user.settings.theme === 'dark' ? 'light' : 'dark';
    setUserThemePreference(nextTheme);
    applyThemeToDom(nextTheme);
    handleUpdateUser({
      ...user,
      settings: {
        ...user.settings,
        theme: nextTheme,
      },
    });
  }, [user]);

  const handleQuickQuizWorkspace = (workspaceId: string) => {
    setActiveWorkspaceId(workspaceId);
    setExamSetupPreset({ mode: 'quiz' });
    setView('exam-setup');
  };

  const handleResumeRevisionFromHome = (workspaceId: string) => {
    const target = workspaces.find((w) => w.id === workspaceId);
    if (!target) {
      handleOpenWorkspace(workspaceId);
      return;
    }
    setActiveWorkspaceId(workspaceId);
    const revAttemptId = target.activeRevisionSession?.sourceAttemptId;
    const matchedAttempt = revAttemptId
      ? target.examAttempts.find((a) => a.id === revAttemptId)
      : target.examAttempts[target.examAttempts.length - 1];
    if (matchedAttempt) {
      setActiveAttemptId(matchedAttempt.id);
      setView('targeted-revision');
    } else {
      setView('learning');
    }
  };

  const handleAddUpcomingExam = (exam: Omit<UpcomingExamItem, 'id'>) => {
    if (!user?.id) return;
    setHabitProfile(addUpcomingExam(user.id, exam));
  };

  const handleRemoveUpcomingExam = (examId: string) => {
    if (!user?.id) return;
    setHabitProfile(removeUpcomingExam(user.id, examId));
  };

  const handleUpdateDailyGoal = (minutes: number) => {
    if (!user?.id) return;
    setHabitProfile(updateDailyGoalMinutes(user.id, minutes));
  };

  const handleDismissWhatsAppCard = () => {
    if (!user?.id) return;
    setHabitProfile(dismissWhatsAppCard(user.id));
  };

  const openStreakShareModal = useCallback(() => {
    const levelInfo = getScholarLevelInfo(habitProfile.xpTotal);
    setShareMilestonePayload({
      kind: 'streak',
      headline: habitProfile.currentStreak > 0 ? 'Study Streak Active' : 'Study Habit Started',
      bigStat:
        habitProfile.currentStreak > 0
          ? `${habitProfile.currentStreak} ${habitProfile.currentStreak === 1 ? 'Day' : 'Days'}`
          : `${habitProfile.todayMinutes} min`,
      bigStatLabel:
        habitProfile.currentStreak > 0
          ? 'Consistent Study Streak'
          : 'Focused Study Logged Today',
      subStatLeftLabel: 'Weekly XP',
      subStatLeftValue: `${habitProfile.weeklyXp} XP`,
      subStatRightLabel: 'Scholar Rank',
      subStatRightValue: `Lv.${levelInfo.level} ${levelInfo.title}`,
      courseLabel: activeWorkspace?.courseCode || 'Daily Study Momentum',
    });
  }, [habitProfile, activeWorkspace?.courseCode]);

  const navigateWithGuard = (next: AppView) => {
    if (next === 'create-workspace' && workspaces.length >= maxWorkspacesAllowed) {
      setWorkspaceLimitNotice(
        `You've reached your ${activePlanName} plan limit of ${maxWorkspacesAllowed} Study Spaces. Delete an old space or upgrade to Pro (10 spaces) or Plus (25 spaces).`
      );
      return;
    }
    setWorkspaceLimitNotice(null);
    setView(next);
  };

  const handleCompleteOnboarding = async (result: OnboardingCompletionResult) => {
    if (!user) return;
    const updatedUser: UserAccount = {
      ...user,
      institution: result.institution,
      studyLevel: result.studyLevel,
      faculty: result.faculty,
      department: result.department,
      studyGoal: result.studyGoal,
      studyGoals: result.studyGoals && result.studyGoals.length > 0 ? result.studyGoals : [result.studyGoal],
      learningStyle: result.learningStyle,
      joinedWhatsApp: result.joinedWhatsApp,
      whatsappPhone: result.whatsappPhone || user.whatsappPhone,
      referredByCode: result.referredByCode || user.referredByCode,
      settings: {
        ...user.settings,
        studyReminders: result.studyReminderEnabled,
        studyReminderTime: result.studyReminderTime,
        studyReminderTimezone: result.studyReminderTimezone,
      },
      onboardingCompleted: true,
    };
    setUser(updatedUser);
    updateStoredUser(updatedUser);

    const token = await acquireClerkToken();
    if (clerkUser) {
      try {
        await clerkUser.update({
          unsafeMetadata: {
            ...(clerkUser.unsafeMetadata || {}),
            onboardingCompleted: true,
          },
        });
      } catch {
        // Non-fatal if Clerk metadata update is restricted
      }
      try {
        await fetch('/api/auth/profile', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            clerkUserId: clerkUser.id,
            email: updatedUser.email,
            fullName: updatedUser.fullName,
            institution: updatedUser.institution,
            studyLevel: updatedUser.studyLevel,
            faculty: updatedUser.faculty,
            department: updatedUser.department,
            studyGoal: updatedUser.studyGoal,
            learningStyle: updatedUser.learningStyle,
            joinedWhatsApp: updatedUser.joinedWhatsApp,
            whatsappPhone: result.whatsappPhone,
            studyReminderEnabled: result.studyReminderEnabled,
            studyReminderTime: result.studyReminderTime,
            studyReminderTimezone: result.studyReminderTimezone,
            referredByCode: result.referredByCode || getPendingReferralCode() || undefined,
            starterCourseIds: result.starterCourseIds,
            onboardingCompleted: true,
            initials: updatedUser.initials,
          }),
        });
        clearPendingReferralCode();
      } catch (err) {
        console.warn('[Onboarding] Profile sync warning:', err);
      }
    }

    // Save habit targets & optional upcoming exam from onboarding
    if (result.dailyGoalMinutes) {
      setHabitProfile(updateDailyGoalMinutes(updatedUser.id, result.dailyGoalMinutes));
    }
    if (result.upcomingExam?.courseCode && result.upcomingExam?.examDate) {
      setHabitProfile(
        addUpcomingExam(updatedUser.id, {
          courseCode: result.upcomingExam.courseCode,
          title: result.upcomingExam.title || result.upcomingExam.courseCode,
          examDate: result.upcomingExam.examDate,
        })
      );
    }

    // If the student started a Study Space draft on the landing page, enter Home first so the
    // pre-tour story cards & dashboard tour run, then automatically hand off into Create Study Space pre-filled.
    const savedLandingDraft = loadPendingLandingDraftMetadata();
    if (savedLandingDraft) {
      setPendingDraftMeta(savedLandingDraft);
      setView('home');
      return;
    }

    if (result.launchAction === 'create-workspace') {
      setView('create-workspace');
      return;
    }

    if (result.launchAction === 'starter-course' && result.starterCourseId) {
      const course = PREPARED_COURSES.find((c) => c.id === result.starterCourseId);
      if (course) {
        const existing = workspaces.find((w) => w.preparedCourseId === course.id);
        if (existing) {
          setActiveWorkspaceId(existing.id);
          setView('learning');
          return;
        }
        const newWs = buildPreparedCourseWorkspace(
          course,
          updatedUser.id,
          buildTutorPreferencePrompt(updatedUser)
        );
        const next = [newWs, ...workspaces];
        persistWorkspaces(updatedUser.id, next);
        void syncSingleWorkspaceToCloud(newWs, true);
        setActiveWorkspaceId(newWs.id);
        setHabitProfile(
          recordStudyActivity(updatedUser.id, {
            kind: 'space_created',
            label: `Started ${course.code}`,
            courseCode: course.code,
          }).profile
        );
        setView('learning');
        return;
      }
    }

    setView('home');
  };

  const handleOpenPreparedCourse = (course: PreparedCourse) => {
    if (!user) return;
    const existing = workspaces.find((w) => w.preparedCourseId === course.id);
    if (existing) {
      setWorkspaceLimitNotice(null);
      setActiveWorkspaceId(existing.id);
      setView('learning');
      return;
    }
    if (workspaces.length >= maxWorkspacesAllowed) {
      setWorkspaceLimitNotice(
        `You already have ${workspaces.length} of ${maxWorkspacesAllowed} Study Spaces on your ${subscription?.planName || 'Free'} plan. Delete an unused space or upgrade in Settings → Subscription.`
      );
      return;
    }
    setWorkspaceLimitNotice(null);

    const newWs = buildPreparedCourseWorkspace(
      course,
      user.id,
      buildTutorPreferencePrompt(user)
    );

    const next = [newWs, ...workspaces];
    persistWorkspaces(user.id, next);
    void syncSingleWorkspaceToCloud(newWs, true);
    setActiveWorkspaceId(newWs.id);
    triggerStudyActivity('space_created', `Started ${course.code}`, course.code);
    setView('learning');
  };

  const handleCreatedWorkspace = (newWs: Workspace) => {
    if (!user) return;
    const defaultPref = buildTutorPreferencePrompt(user);
    const normalized: Workspace = {
      ...newWs,
      ownerId: user.id,
      customInstructions: newWs.customInstructions?.trim() || defaultPref || undefined,
    };
    const next = [normalized, ...workspaces];
    persistWorkspaces(user.id, next);
    void syncSingleWorkspaceToCloud(normalized, true);
    setActiveWorkspaceId(normalized.id);
    triggerStudyActivity(
      'space_created',
      `Created ${normalized.courseCode || normalized.title}`,
      normalized.courseCode
    );
    setView('learning');
  };

  const handleStartExam = (attempt: ExamAttempt) => {
    if (!activeWorkspace) return;
    const updatedWs: Workspace = {
      ...activeWorkspace,
      lastActivityLabel: 'Just now',
      updatedAt: new Date().toISOString(),
      examAttempts: [...activeWorkspace.examAttempts, attempt],
    };
    handleUpdateWorkspace(updatedWs);
    setActiveAttemptId(attempt.id);
    setView('exam-active');
  };

  const handleSaveAttempt = (updatedAttempt: ExamAttempt) => {
    if (!activeWorkspace) return;
    const exists = activeWorkspace.examAttempts.some((a) => a.id === updatedAttempt.id);
    const nextAttempts = exists
      ? activeWorkspace.examAttempts.map((a) => (a.id === updatedAttempt.id ? updatedAttempt : a))
      : [...activeWorkspace.examAttempts, updatedAttempt];

    handleUpdateWorkspace({
      ...activeWorkspace,
      updatedAt: new Date().toISOString(),
      examAttempts: nextAttempts,
    });
  };

  const handleCompleteAttempt = (completed: ExamAttempt) => {
    if (!activeWorkspace) return;
    const nextAttempts = activeWorkspace.examAttempts.map((a) =>
      a.id === completed.id ? completed : a
    );
    handleUpdateWorkspace({
      ...activeWorkspace,
      lastActivityLabel: 'Just now',
      updatedAt: new Date().toISOString(),
      examAttempts: nextAttempts,
    });
    setActiveAttemptId(completed.id);
    const isQuiz = completed.config.mode === 'quiz';
    triggerStudyActivity(
      isQuiz ? 'quiz_pass' : 'exam_complete',
      isQuiz
        ? `Completed ${activeWorkspace.courseCode || 'course'} quick quiz`
        : `Completed ${activeWorkspace.courseCode || 'course'} practice exam`,
      activeWorkspace.courseCode
    );
    setView('exam-results');
  };

  const handleStartTargetedRevision = async (attempt: ExamAttempt, priorities: string[]) => {
    if (!activeWorkspace) return;
    const existingForAttempt =
      activeWorkspace.activeRevisionSession &&
      activeWorkspace.activeRevisionSession.sourceAttemptId === attempt.id
        ? activeWorkspace.activeRevisionSession
        : null;

    const nextAttempts = activeWorkspace.examAttempts.map((a) =>
      a.id === attempt.id ? attempt : a
    );

    const updatedWs: Workspace = {
      ...activeWorkspace,
      lastActivityLabel: 'Just now',
      updatedAt: new Date().toISOString(),
      summaryPreview: `Targeted revision active: ${priorities[0] || 'priority topics'}.`,
      examAttempts: nextAttempts,
      activeRevisionSession: existingForAttempt
        ? {
            ...existingForAttempt,
            targetedTopics: priorities.length > 0 ? priorities : existingForAttempt.targetedTopics,
          }
        : {
            id: `rev-${Date.now()}`,
            sourceAttemptId: attempt.id,
            targetedTopics: priorities,
            startedAt: new Date().toISOString(),
            status: 'active',
            activePriorityIndex: 0,
            completedPriorityIndices: [],
            messages: [],
          },
    };

    handleUpdateWorkspace(updatedWs);
    setActiveAttemptId(attempt.id);
    setPendingRevisionPriorities(null);
    triggerStudyActivity(
      'revision_step',
      `Started revision on ${priorities[0] || activeWorkspace.courseCode || 'weak topics'}`,
      activeWorkspace.courseCode
    );
    setView('targeted-revision');
  };

  const handleCreateFlashcardsFromMissedAttempt = useCallback(
    (attempt: ExamAttempt) => {
      if (!activeWorkspace) return;
      const incoming = createFlashcardsFromMissedAttempt(attempt, activeWorkspace.id);
      if (incoming.length > 0) {
        const { merged } = mergeFlashcards(activeWorkspace.flashcards || [], incoming);
        handleUpdateWorkspace({
          ...activeWorkspace,
          flashcards: merged,
          updatedAt: new Date().toISOString(),
          lastActivityLabel: 'Just now',
        });
      }
      setFlashcardsWorkspaceId(activeWorkspace.id);
    },
    [activeWorkspace, handleUpdateWorkspace]
  );

  const handleConfirmCloneSharedSpace = useCallback(
    async (space: SharedStudySpacePreview) => {
      if (!user || isCloningSharedSpace) return;
      setCloneSharedSpaceError(null);

      const maxAllowed = subscription?.maxWorkspaces || 2;
      if (workspaces.length >= maxAllowed) {
        setCloneSharedSpaceError(
          `Your ${activePlanName} plan supports up to ${maxAllowed} Study Spaces. Delete an old space or upgrade your plan to clone this course.`
        );
        return;
      }

      setIsCloningSharedSpace(true);
      try {
        const res = await cloneSharedSpaceApi(space.shareCode).catch(() => ({ ok: true, space }));
        const clonedSource = res.space || space;
        const wsId = `ws-shared-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const nowIso = new Date().toISOString();

        const topics = clonedSource.topics.map((t, idx) => ({
          id: `${wsId}-t${idx + 1}`,
          order: idx + 1,
          title: t.title,
          summary: t.summary || '',
          parts: t.parts,
          sourceRef: t.sourceRef || `Shared by ${clonedSource.creatorName}`,
          status: 'not_started' as const,
        }));

        const flashcards = (clonedSource.flashcards || []).map((c) => {
          const matchedTopic = topics.find(
            (t) => t.title.toLowerCase() === c.topicTitle.toLowerCase()
          );
          return createSpacedFlashcard({
            workspaceId: wsId,
            topicId: matchedTopic?.id || topics[0]?.id,
            topicTitle: c.topicTitle || topics[0]?.title || clonedSource.title,
            front: c.front,
            back: c.back,
            hint: c.hint,
            tag: c.tag,
            source: 'shared',
          });
        });

        const newWorkspace: Workspace = {
          id: wsId,
          ownerId: user.id,
          title: clonedSource.title,
          courseCode: clonedSource.courseCode,
          institutionContext: clonedSource.institutionContext,
          sourceType: 'personal',
          examStyle: clonedSource.examStyle || 'both',
          statusBadge: 'Outline ready',
          lastActivityLabel: 'Just now',
          updatedAt: nowIso,
          summaryPreview: `Cloned from ${clonedSource.creatorName} · ${topics.length} topics${flashcards.length > 0 ? ` + ${flashcards.length} flashcards` : ''}.`,
          outlineConfirmed: true,
          outlineOrigin: 'provided',
          currentTopicIndex: 0,
          pendingCheckQuestions: [],
          materials: [],
          topics,
          flashcards,
          messages: [
            {
              id: `msg-shared-init-${Date.now()}`,
              role: 'tutor',
              kind: 'orientation',
              timestamp: nowIso,
              topicId: topics[0]?.id,
              text: `Welcome to ${clonedSource.courseCode || clonedSource.title}! This course roadmap was shared by ${clonedSource.creatorName}${flashcards.length > 0 ? ` with ${flashcards.length} active-recall flashcards ready to review` : ''}. Jump straight into Topic 1 whenever you’re ready.`,
            },
          ],
          examAttempts: [],
        };

        const nextWorkspaces = [newWorkspace, ...workspaces];
        setWorkspaces(nextWorkspaces);
        saveUserWorkspaces(user.id, nextWorkspaces);
        void syncSingleWorkspaceToCloud(newWorkspace, true);
        setActiveWorkspaceId(newWorkspace.id);
        setPendingSharedSpace(null);
        try {
          window.localStorage.removeItem('apexstudy_pending_share_code_v1');
        } catch {
          // Ignore storage error
        }
        triggerStudyActivity(
          'space_created',
          `Cloned ${newWorkspace.courseCode || newWorkspace.title}`,
          newWorkspace.courseCode
        );
        setView('learning');
      } catch (err) {
        setCloneSharedSpaceError(
          err instanceof Error ? err.message : 'Unable to clone this Study Space right now.'
        );
      } finally {
        setIsCloningSharedSpace(false);
      }
    },
    [
      activePlanName,
      isCloningSharedSpace,
      subscription?.maxWorkspaces,
      syncSingleWorkspaceToCloud,
      triggerStudyActivity,
      user,
      workspaces,
    ]
  );

  const flashcardsWorkspace = useMemo(
    () => workspaces.find((w) => w.id === flashcardsWorkspaceId) || null,
    [workspaces, flashcardsWorkspaceId]
  );

  const shareSpaceWorkspace = useMemo(
    () => workspaces.find((w) => w.id === shareSpaceWorkspaceId) || null,
    [workspaces, shareSpaceWorkspaceId]
  );

  if (view === 'loading' || !user) {
    return <LoadingScreen />;
  }

  if (view === 'onboarding') {
    return (
      <OnboardingView
        user={user}
        onComplete={handleCompleteOnboarding}
      />
    );
  }

  const showSharedShellHeader =
    view === 'home' ||
    view === 'workspaces' ||
    view === 'explore' ||
    view === 'leaderboard' ||
    view === 'settings';

  return (
    <div className="min-h-screen flex flex-col bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface font-body antialiased selection:bg-light-surface-variant selection:text-light-on-surface">
      {showSharedShellHeader && (
        <AppHeader
          activeView={view}
          user={user}
          habitProfile={habitProfile}
          planName={activePlanName}
          streakCount={habitProfile.currentStreak}
          studiedToday={habitProfile.todayMinutes > 0}
          notifications={notifications}
          unreadNotificationsCount={unreadNotificationsCount}
          onMarkNotificationRead={handleMarkNotificationRead}
          onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
          onReplayTour={handleReplayTour}
          onToggleTheme={handleToggleTheme}
          onNavigate={navigateWithGuard}
          onOpenUpgrade={handleOpenUpgrade}
        />
      )}

      {workspaceLimitNotice && showSharedShellHeader && (
        <div className="w-full max-w-5xl mx-auto px-4 md:px-6 pt-4">
          <div className="rounded-md border border-amber-500/40 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface">
              {workspaceLimitNotice}
            </p>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleOpenUpgrade}
                className="min-h-[38px] rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-4 py-1.5 font-label text-label-md"
              >
                Upgrade plan
              </button>
              <button
                type="button"
                aria-label="Dismiss notice"
                onClick={() => setWorkspaceLimitNotice(null)}
                className="w-9 h-9 inline-flex items-center justify-center rounded-full hover:bg-black/5"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {(view === 'home' || view === 'workspaces') && (
        <HomeView
          user={user}
          workspaces={workspaces}
          habitProfile={habitProfile}
          mode={view === 'workspaces' ? 'workspaces' : 'home'}
          onNavigate={navigateWithGuard}
          onOpenWorkspace={handleOpenWorkspace}
          onQuickQuizWorkspace={handleQuickQuizWorkspace}
          onResumeRevision={handleResumeRevisionFromHome}
          onOpenPreparedCourse={handleOpenPreparedCourse}
          onDeleteWorkspace={handleDeleteWorkspace}
          onAddUpcomingExam={handleAddUpcomingExam}
          onRemoveUpcomingExam={handleRemoveUpcomingExam}
          onUpdateDailyGoal={handleUpdateDailyGoal}
          onDismissWhatsAppCard={handleDismissWhatsAppCard}
          onShareStreak={openStreakShareModal}
          onOpenFlashcards={(wsId) => setFlashcardsWorkspaceId(wsId)}
          onShareWorkspace={(wsId) => setShareSpaceWorkspaceId(wsId)}
        />
      )}

      {view === 'explore' && (
        <ExploreCoursesView
          user={user}
          workspaces={workspaces}
          onOpenCourse={handleOpenPreparedCourse}
          onCreateWorkspace={() => navigateWithGuard('create-workspace')}
        />
      )}

      {view === 'leaderboard' && (
        <LeaderboardView
          user={user}
          habitProfile={habitProfile}
          onToggleOptIn={(nextOptIn) =>
            handleUpdateUser({
              ...user,
              settings: {
                ...user.settings,
                leaderboardOptIn: nextOptIn,
              },
            })
          }
          onShareRank={(entry, scopeLabel, totalParticipants) =>
            setShareMilestonePayload({
              kind: 'streak',
              headline: `${scopeLabel} Weekly League`,
              bigStat: `#${entry.rank}`,
              bigStatLabel: `Out of ${totalParticipants} Active ${totalParticipants === 1 ? 'Scholar' : 'Scholars'}`,
              subStatLeftLabel: 'Weekly XP',
              subStatLeftValue: `${entry.weeklyXp} XP`,
              subStatRightLabel: 'Study Streak',
              subStatRightValue: `${entry.currentStreak}d`,
              courseLabel: entry.department || entry.institution,
            })
          }
          onStartStudying={() => {
            if (workspaces[0]) {
              handleOpenWorkspace(workspaces[0].id);
            } else {
              setView('create-workspace');
            }
          }}
        />
      )}

      {view === 'create-workspace' && (
        <CreateWorkspaceView
          ownerId={user.id}
          planName={activePlanName}
          maxUploadSizeMb={activeMaxUploadSizeMb}
          onCancel={() => setView('home')}
          onOpenUpgrade={handleOpenUpgrade}
          onCreated={handleCreatedWorkspace}
        />
      )}

      {view === 'learning' && activeWorkspace && (
        <LandingOrLearningWorkspaceView
          workspace={activeWorkspace}
          userSettings={user.settings}
          learningStyle={user.learningStyle || 'step_by_step'}
          studyGoal={user.studyGoal || 'ace_exams'}
          onChangeLearningStyle={(nextStyle) =>
            handleUpdateUser({
              ...user,
              learningStyle: nextStyle,
            })
          }
          studentId={user.id}
          planName={activePlanName}
          maxUploadSizeMb={activeMaxUploadSizeMb}
          onOpenUpgrade={handleOpenUpgrade}
          pendingRevisionPriorities={pendingRevisionPriorities}
          onConsumePendingRevision={() => setPendingRevisionPriorities(null)}
          onBack={() => setView('home')}
          onUpdateWorkspace={handleUpdateWorkspace}
          onDeleteWorkspace={handleDeleteWorkspace}
          onOpenExamSetup={(preset) => {
            setExamSetupPreset(preset || null);
            setView('exam-setup');
          }}
          onOpenFlashcards={() => setFlashcardsWorkspaceId(activeWorkspace.id)}
          onShareWorkspace={() => setShareSpaceWorkspaceId(activeWorkspace.id)}
          onStudyMilestone={(kind, label) => {
            triggerStudyActivity(kind, label, activeWorkspace.courseCode);
          }}
          onFeedbackMilestone={(ctx) => {
            if (!user || feedbackPrompt) return;
            if (!canAutoPromptFeedback(user.id)) return;
            setFeedbackPrompt(ctx);
          }}
        />
      )}

      {view === 'exam-setup' && activeWorkspace && (
        <ExamSetupView
          workspace={activeWorkspace}
          defaultFormat={user.settings.defaultExamFormat}
          studyLevel={user.studyLevel}
          initialPreset={examSetupPreset}
          onClearPreset={() => setExamSetupPreset(null)}
          onBack={() => {
            setExamSetupPreset(null);
            setView('learning');
          }}
          onOpenUpgrade={handleOpenUpgrade}
          onStartExam={(att) => {
            setExamSetupPreset(null);
            handleStartExam(att);
          }}
          onViewAttemptResults={(att) => {
            setExamSetupPreset(null);
            setActiveAttemptId(att.id);
            setView('exam-results');
          }}
        />
      )}

      {view === 'exam-active' && activeWorkspace && activeAttempt && (
        <ExamActiveView
          workspace={activeWorkspace}
          attempt={activeAttempt}
          userSettings={user.settings}
          onSaveAttempt={handleSaveAttempt}
          onCompleteAttempt={handleCompleteAttempt}
          onExitWithoutSubmit={() => setView('learning')}
        />
      )}

      {view === 'exam-results' && activeWorkspace && activeAttempt && (
        <ExamResultsView
          workspace={activeWorkspace}
          attempt={activeAttempt}
          onBackToWorkspace={() => setView('learning')}
          onUpdateAttempt={handleSaveAttempt}
          onStartTargetedRevision={handleStartTargetedRevision}
          onRetakeExam={() => setView('exam-setup')}
          onShareExamScore={({ percent, earned, total, modeLabel }) =>
            setShareMilestonePayload({
              kind: 'exam',
              headline: `${modeLabel} Complete`,
              bigStat: `${percent}%`,
              bigStatLabel: `${earned} / ${total} Marks Scored`,
              subStatLeftLabel: 'Study Streak',
              subStatLeftValue: `${habitProfile.currentStreak}d`,
              subStatRightLabel: 'Weekly XP',
              subStatRightValue: `${habitProfile.weeklyXp} XP`,
              courseLabel: activeWorkspace.courseCode || activeWorkspace.title,
            })
          }
          onCreateFlashcardsFromMissed={handleCreateFlashcardsFromMissedAttempt}
          onFeedbackMilestone={(ctx) => {
            if (!user || feedbackPrompt) return;
            if (!canAutoPromptFeedback(user.id)) return;
            setFeedbackPrompt(ctx);
          }}
        />
      )}

      {view === 'targeted-revision' && activeWorkspace && activeAttempt && (
        <TargetedRevisionView
          workspace={activeWorkspace}
          attempt={activeAttempt}
          userSettings={user.settings}
          learningStyle={user.learningStyle || 'step_by_step'}
          studyGoal={user.studyGoal || 'ace_exams'}
          studentId={user.id}
          onBackToResults={() => setView('exam-results')}
          onBackToStudySpace={() => setView('learning')}
          onRetakeExam={() => setView('exam-setup')}
          onUpdateWorkspace={handleUpdateWorkspace}
        />
      )}

      {view === 'settings' && (
        <SettingsView
          user={user}
          habitProfile={habitProfile}
          subscription={subscription}
          plans={plans}
          invoices={invoices}
          referralDiscount={referralDiscount}
          paystackConfigured={paystackConfigured}
          workspacesCount={workspaces.length}
          paymentNotice={paymentNotice}
          onDismissPaymentNotice={() => setPaymentNotice(null)}
          onSubscriptionUpdated={(nextSub, nextInvoices, nextDiscount) => {
            if (nextSub) applySubscriptionToUser(nextSub);
            if (Array.isArray(nextInvoices)) setInvoices(nextInvoices);
            if (nextDiscount !== undefined) setReferralDiscount(nextDiscount);
            setPaymentNotice({
              kind: 'success',
              message: `Plan updated to ${nextSub?.planDisplayName || 'your new tier'}. New allowances are active immediately.`,
            });
          }}
          onUpdateUser={handleUpdateUser}
          onOpenShareMilestone={openStreakShareModal}
          onReplayOnboarding={() => setView('onboarding')}
          onReplayTour={handleReplayTour}
          onOpenFeedback={() =>
            setFeedbackPrompt({
              triggerSource: 'manual_settings',
              courseTitle: activeWorkspace?.title,
              workspaceId: activeWorkspace?.id,
              manual: true,
            })
          }
          initialOpenUpgradeModal={openUpgradeModalOnSettings}
          onConsumedUpgradeModal={() => setOpenUpgradeModalOnSettings(false)}
          onSignOut={handleSignOut}
          onDeleteAccount={handleDeleteAccount}
        />
      )}

      {feedbackPrompt && view !== 'exam-active' && (
        <FeedbackPromptCard
          context={feedbackPrompt}
          studentName={user.fullName}
          hasWhatsAppPhone={Boolean(user.whatsappPhone)}
          onWhatsAppSaved={(phone) => {
            setUser((prev) => {
              if (!prev) return prev;
              const next = { ...prev, whatsappPhone: phone };
              updateStoredUser(next);
              return next;
            });
          }}
          onDismiss={() => {
            if (!feedbackPrompt.manual) {
              markFeedbackDismissed(user.id);
            }
            setFeedbackPrompt(null);
          }}
          onSubmitted={() => {
            markFeedbackSubmitted(user.id);
          }}
        />
      )}

      <XpCelebrationToast
        item={view === 'exam-active' ? null : xpCelebration}
        onDismiss={() => setXpCelebration(null)}
      />

      {shareMilestonePayload && (
        <MilestoneShareModal
          open={Boolean(shareMilestonePayload)}
          user={user}
          habitProfile={habitProfile}
          payload={shareMilestonePayload}
          onClose={() => setShareMilestonePayload(null)}
        />
      )}

      {flashcardsWorkspace && (
        <FlashcardsDeckModal
          open={Boolean(flashcardsWorkspace)}
          workspace={flashcardsWorkspace}
          onClose={() => setFlashcardsWorkspaceId(null)}
          onUpdateWorkspace={handleUpdateWorkspace}
          onReviewSessionComplete={(reviewedCount) =>
            triggerStudyActivity(
              'flashcard_review',
              `Reviewed ${reviewedCount} flashcard${reviewedCount === 1 ? '' : 's'} in ${flashcardsWorkspace.courseCode || flashcardsWorkspace.title}`,
              flashcardsWorkspace.courseCode
            )
          }
        />
      )}

      {shareSpaceWorkspace && (
        <ShareSpaceModal
          open={Boolean(shareSpaceWorkspace)}
          workspace={shareSpaceWorkspace}
          user={user}
          habitProfile={habitProfile}
          onClose={() => setShareSpaceWorkspaceId(null)}
          onCourseShared={(code) =>
            triggerStudyActivity('course_shared', `Shared ${code} with classmates`, code)
          }
        />
      )}

      {pendingSharedSpace && (
        <SharedSpaceImportModal
          space={pendingSharedSpace}
          isCloning={isCloningSharedSpace}
          error={cloneSharedSpaceError}
          onConfirmClone={handleConfirmCloneSharedSpace}
          onDismiss={() => {
            setPendingSharedSpace(null);
            setCloneSharedSpaceError(null);
            try {
              window.localStorage.removeItem('apexstudy_pending_share_code_v1');
            } catch {
              // Ignore storage error
            }
          }}
        />
      )}

      <SpotlightTourOverlay
        open={showSpotlightTour && view === 'home'}
        isFirstYear={isFirstYearLevel(user.studyLevel)}
        institution={user.institution || 'your school'}
        pendingDraftTitle={pendingDraftMeta?.title || null}
        onClose={handleCloseSpotlightTour}
        onNavigateAndClose={(targetView) => {
          setShowSpotlightTour(false);
          if (user?.id) {
            try {
              window.localStorage.setItem(`apex_tour_completed_ny_v2:${user.id}`, '1');
            } catch {
              // Ignore storage error
            }
          }
          if (targetView === 'create-workspace') {
            autoOpenedDraftRef.current = true;
          }
          navigateWithGuard(targetView);
        }}
      />

      <PWAInstallPrompt
        variant="modal"
        open={showPostTourInstallModal && view === 'home'}
        onClose={() => setShowPostTourInstallModal(false)}
      />

      {showSharedShellHeader && (
        <MobileBottomNav activeView={view} onNavigate={navigateWithGuard} />
      )}
    </div>
  );
}

// Alias for LearningWorkspaceView to keep component naming clean
const LandingOrLearningWorkspaceView = LearningWorkspaceView;

export default function App() {
  return <ClerkRootContent />;
}

function ClerkRootContent() {
  useThemeSync();
  const { isLoaded, isSignedIn } = useAuth();
  const { user: clerkUser } = useUser();
  // Skip the extra signed-in splash delay when returning directly from a Google / OAuth redirect callback
  // so Clerk finalizes the session and enters onboarding or home immediately.
  const [splashDone, setSplashDone] = useState(() => isClerkCallbackUrl());
  const [hasSeenV2Landing, setHasSeenV2Landing] = useState(() => {
    if (isClerkCallbackUrl()) return true;
    try {
      return window.localStorage.getItem('apex_seen_ny_launch_2027_v1') === '1';
    } catch {
      return true;
    }
  });

  const [openDraftOnEnter, setOpenDraftOnEnter] = useState(false);

  const handleSplashComplete = useCallback(() => {
    setSplashDone(true);
  }, []);

  const handleContinueFromV2Landing = useCallback(() => {
    try {
      window.localStorage.setItem('apex_seen_ny_launch_2027_v1', '1');
    } catch {
      // Ignore storage error
    }
    setHasSeenV2Landing(true);
    setSplashDone(true);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const handleContinueWithDraftFromV2Landing = useCallback(() => {
    setOpenDraftOnEnter(true);
    handleContinueFromV2Landing();
  }, [handleContinueFromV2Landing]);

  // Capture /?share=<code> before auth so classmates who sign up from WhatsApp links get the course ready to clone immediately
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const code = params.get('share')?.trim();
      if (code && /^[A-Za-z0-9_-]{6,32}$/.test(code)) {
        window.localStorage.setItem('apexstudy_pending_share_code_v1', code);
      }
    } catch {
      // Ignore storage error
    }
  }, []);

  const returningFirstName = (
    clerkUser?.firstName ||
    clerkUser?.fullName?.split(/\s+/)[0] ||
    'Student'
  ).trim();

  // For this v2 update, show returning signed-in students the refreshed Landing Page ONCE
  // with a 1-tap "Continue to Dashboard" button (no re-login). Every future visit goes straight to their Dashboard.
  const showOneTimeReturningLanding = Boolean(isLoaded && isSignedIn && !hasSeenV2Landing);

  // Hold the seamless branded preloader while Clerk determines session state,
  // then transition smoothly into the landing page (visitors) or signed-in workspace (returning students).
  const isBootingAuth = !isLoaded;
  const showSignedInSplash = isLoaded && isSignedIn && !showOneTimeReturningLanding && !splashDone;

  return (
    <>
      <ClerkFailed>
        <div className="fixed inset-0 z-[60] min-h-screen flex flex-col items-center justify-center p-6 bg-light-surface dark:bg-dark-surface text-center">
          <div className="w-full max-w-md rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-6 flex flex-col items-center gap-3">
            <h1 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
              Unable to load authentication
            </h1>
            <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Verify that your Clerk publishable key in Secrets is valid and refresh the page.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-2 font-label text-label-lg"
            >
              Retry
            </button>
          </div>
        </div>
      </ClerkFailed>

      <AnimatePresence>
        {(isBootingAuth || showSignedInSplash) && (
          <SplashScreen
            key="apexstudy-splash"
            instantLockup
            statusText={isBootingAuth ? 'Study smarter. Master every exam.' : 'Opening your study spaces…'}
            onComplete={showSignedInSplash ? handleSplashComplete : undefined}
          />
        )}
      </AnimatePresence>

      {isLoaded &&
        (isSignedIn ? (
          showOneTimeReturningLanding ? (
            <ApexLandingPage
              invitedBy={null}
              returningUser={{
                firstName: returningFirstName,
                onContinueToDashboard: handleContinueFromV2Landing,
                onContinueWithDraft: handleContinueWithDraftFromV2Landing,
              }}
              onStartSignUp={handleContinueFromV2Landing}
              onStartSignIn={handleContinueFromV2Landing}
              onDraftSignUp={handleContinueWithDraftFromV2Landing}
            />
          ) : (
            <AuthenticatedApp openDraftOnReady={openDraftOnEnter} />
          )
        ) : (
          <WelcomeAuthView />
        ))}
    </>
  );
}
