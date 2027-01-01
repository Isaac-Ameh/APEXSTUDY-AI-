import { FormEvent, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AppView,
  PreparedCourse,
  StudyHabitProfile,
  UpcomingExamItem,
  UserAccount,
  Workspace,
} from '../types';
import { PREPARED_COURSES } from '../data/preparedCourses';
import { CourseImage } from '../components/CourseImage';
import { SwipeableStudySpaceCard } from '../components/SwipeableStudySpaceCard';
import { APEXSTUDY_SUPPORT_WHATSAPP_URL } from '../components/ApexBrandLogo';
import { ExpressiveAvatar, VerifiedCheckBadge } from '../components/ExpressiveAvatar';
import { PWAInstallPrompt } from '../components/PWAInstallPrompt';
import { getVerifiedBadgeStatus, resolveStudentIdentity } from '../lib/studentIdentity';
import {
  DAILY_GOAL_OPTIONS,
  getShortLevelLabel,
  isFirstYearLevel,
} from '../lib/onboarding';
import { CourseRequestCard } from '../components/CourseRequestCard';
import {
  SCHOLAR_BADGES,
  computeNextBestStudyAction,
  getDaysUntilExam,
  getMonSunWeekStatus,
  getScholarLevelInfo,
} from '../lib/studyHabits';
import { getDueFlashcardsByWorkspace } from '../lib/flashcards';

interface HomeViewProps {
  user: UserAccount;
  workspaces: Workspace[];
  habitProfile: StudyHabitProfile;
  mode?: 'home' | 'workspaces';
  onNavigate: (view: AppView) => void;
  onOpenWorkspace: (workspaceId: string) => void;
  onQuickQuizWorkspace: (workspaceId: string) => void;
  onResumeRevision: (workspaceId: string) => void;
  onOpenPreparedCourse: (course: PreparedCourse) => void;
  onDeleteWorkspace?: (workspaceId: string) => void;
  onAddUpcomingExam: (exam: Omit<UpcomingExamItem, 'id'>) => void;
  onRemoveUpcomingExam: (examId: string) => void;
  onUpdateDailyGoal: (minutes: number) => void;
  onDismissWhatsAppCard: () => void;
  onShareStreak?: () => void;
  onOpenFlashcards?: (workspaceId: string) => void;
  onShareWorkspace?: (workspaceId: string) => void;
}

function getTimeOfDayGreeting(): { greeting: string; isEvening: boolean } {
  const hour = new Date().getHours();
  if (hour < 12) return { greeting: 'Good morning', isEvening: false };
  if (hour < 17) return { greeting: 'Good afternoon', isEvening: false };
  return { greeting: 'Good evening', isEvening: true };
}

function formatRelativeActivityTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.max(0, Math.floor(diffMs / 60000));
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

function rankCoursesForUser(faculty?: string): PreparedCourse[] {
  const f = (faculty || '').toLowerCase();
  const preferred: string[] = [];
  if (f.includes('life') || f.includes('medicine') || f.includes('pharmacy')) {
    preferred.push('Biological Sciences', 'Physical Sciences', 'General Studies (GST)');
  } else if (f.includes('physical') || f.includes('engineering') || f.includes('computing')) {
    preferred.push('Mathematics & Engineering', 'Physical Sciences', 'General Studies (GST)');
  } else {
    preferred.push('General Studies (GST)', 'Mathematics & Engineering', 'Biological Sciences');
  }
  return [...PREPARED_COURSES].sort((a, b) => {
    const ia = preferred.indexOf(a.discipline);
    const ib = preferred.indexOf(b.discipline);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });
}

export function HomeView({
  user,
  workspaces,
  habitProfile,
  mode = 'home',
  onNavigate,
  onOpenWorkspace,
  onQuickQuizWorkspace,
  onResumeRevision,
  onOpenPreparedCourse,
  onDeleteWorkspace,
  onAddUpcomingExam,
  onRemoveUpcomingExam,
  onUpdateDailyGoal,
  onDismissWhatsAppCard,
  onShareStreak,
  onOpenFlashcards,
  onShareWorkspace,
}: HomeViewProps) {
  const prefersReducedMotion = useReducedMotion();
  const isWorkspacesOnly = mode === 'workspaces';
  const [searchQuery, setSearchQuery] = useState('');
  const [showGoalEditor, setShowGoalEditor] = useState(false);
  const [showAddExamForm, setShowAddExamForm] = useState(false);
  const [newExamCourseCode, setNewExamCourseCode] = useState('');
  const [newExamTitle, setNewExamTitle] = useState('');
  const [newExamDate, setNewExamDate] = useState('');
  const [newExamWorkspaceId, setNewExamWorkspaceId] = useState('');

  const firstName = (user.fullName || 'Student').trim().split(/\s+/)[0];
  const displayName = (user.fullName || firstName).trim();
  const identity = resolveStudentIdentity(user);
  const badgeStatus = getVerifiedBadgeStatus(user, habitProfile);
  const { greeting, isEvening } = getTimeOfDayGreeting();
  const showFirstYearCatalog = isFirstYearLevel(user.studyLevel);
  const shortLevelLabel = getShortLevelLabel(user.studyLevel);

  const levelInfo = useMemo(() => getScholarLevelInfo(habitProfile.xpTotal), [habitProfile.xpTotal]);
  const weekDots = useMemo(() => getMonSunWeekStatus(habitProfile), [habitProfile]);
  const nextWin = useMemo(
    () => computeNextBestStudyAction(workspaces, habitProfile),
    [workspaces, habitProfile]
  );
  const dueFlashcards = useMemo(() => getDueFlashcardsByWorkspace(workspaces), [workspaces]);

  const rankedPreparedCourses = useMemo(
    () => (showFirstYearCatalog ? rankCoursesForUser(user.faculty).slice(0, 4) : []),
    [user.faculty, showFirstYearCatalog]
  );

  const filteredWorkspaces = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return workspaces;
    return workspaces.filter(
      (ws) =>
        ws.title.toLowerCase().includes(q) ||
        ws.courseCode.toLowerCase().includes(q) ||
        ws.institutionContext.toLowerCase().includes(q)
    );
  }, [workspaces, searchQuery]);

  const visibleWorkspaces = isWorkspacesOnly
    ? filteredWorkspaces
    : workspaces.slice(0, 3);

  const dailyGoalPercent = Math.min(
    100,
    Math.round((habitProfile.todayMinutes / Math.max(1, habitProfile.dailyGoalMinutes)) * 100)
  );
  const dailyGoalComplete = habitProfile.todayMinutes >= habitProfile.dailyGoalMinutes;
  const ringRadius = 26;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringDashOffset = ringCircumference * (1 - dailyGoalPercent / 100);

  const showStreakAtRiskBanner =
    !isWorkspacesOnly && isEvening && habitProfile.currentStreak > 0 && habitProfile.todayMinutes === 0;

  const upcomingExams = useMemo(
    () =>
      habitProfile.upcomingExams
        .map((exam) => ({ exam, daysLeft: getDaysUntilExam(exam.examDate) }))
        .filter((entry) => entry.daysLeft >= -1)
        .sort((a, b) => a.daysLeft - b.daysLeft),
    [habitProfile.upcomingExams]
  );

  const todayMinDate = new Date().toISOString().split('T')[0];

  const handlePrimaryNextWin = () => {
    if (nextWin.kind === 'start_first_course') {
      onNavigate('create-workspace');
      return;
    }
    if (!nextWin.workspaceId) {
      onNavigate('create-workspace');
      return;
    }
    if (nextWin.kind === 'targeted_revision') {
      onResumeRevision(nextWin.workspaceId);
      return;
    }
    if (nextWin.kind === 'flashcard_due' && onOpenFlashcards) {
      onOpenFlashcards(nextWin.workspaceId);
      return;
    }
    if (nextWin.kind === 'upcoming_exam_drill' || nextWin.kind === 'quick_quiz') {
      onQuickQuizWorkspace(nextWin.workspaceId);
      return;
    }
    onOpenWorkspace(nextWin.workspaceId);
  };

  const handleCreateExamSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!newExamCourseCode.trim() || !newExamDate) return;
    onAddUpcomingExam({
      courseCode: newExamCourseCode.trim().toUpperCase(),
      title: newExamTitle.trim() || newExamCourseCode.trim().toUpperCase(),
      examDate: newExamDate,
      workspaceId: newExamWorkspaceId || undefined,
    });
    setNewExamCourseCode('');
    setNewExamTitle('');
    setNewExamDate('');
    setNewExamWorkspaceId('');
    setShowAddExamForm(false);
  };

  const academicSubline = [user.institution, user.studyLevel]
    .map((v) => (v || '').trim())
    .filter((v) => v && v !== 'University' && v !== 'Undergraduate')
    .join(' · ');

  const showWhatsAppCard = !user.joinedWhatsApp && !habitProfile.dismissedWhatsAppCard;

  return (
    <main className="flex-1 w-full max-w-6xl mx-auto px-4 md:px-6 pt-5 md:pt-8 pb-24 md:pb-16 flex flex-col gap-7 md:gap-9">
      {/* Workspaces-Only Mode Header */}
      {isWorkspacesOnly ? (
        <section className="flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="flex flex-col gap-1">
              <p className="font-label text-label-md text-light-primary dark:text-dark-primary">
                Personal Library
              </p>
              <h1 className="font-headline text-headline-md md:text-headline-lg text-light-on-surface dark:text-dark-on-surface">
                My Study Spaces
              </h1>
              <p className="font-body text-body-sm md:text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Every course space keeps your lecture notes, tutor sessions, topic mastery, and practice exams organized in one place.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('create-workspace')}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-2.5 font-label text-label-lg hover:opacity-95 transition-opacity shrink-0"
            >
              <span className="material-symbols-outlined text-[20px]">add</span>
              <span>New Study Space</span>
            </button>
          </div>

          {workspaces.length > 0 && (
            <div className="relative max-w-md">
              <span className="material-symbols-outlined text-[19px] text-light-on-surface-variant dark:text-dark-on-surface-variant absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none">
                search
              </span>
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter by course code or title…"
                className="min-h-[44px] w-full rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-[#0E0E10] pl-10 pr-4 py-2 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface focus:border-light-primary dark:focus:border-dark-primary focus:outline-none"
              />
            </div>
          )}
        </section>
      ) : (
        /* Personal Study Home Hero + Live Habit Trio */
        <section className="flex flex-col gap-5">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
              <button
                type="button"
                onClick={() => onNavigate('settings')}
                aria-label={`Customize profile for ${displayName}`}
                title="Customize your expressive avatar"
                className="shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary"
              >
                <ExpressiveAvatar
                  fullName={displayName}
                  initials={user.initials}
                  config={identity.avatarConfig}
                  habitProfile={habitProfile}
                  size="md"
                  interactive
                />
              </button>
              <div className="flex flex-col gap-0.5 min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => onNavigate('settings')}
                    className="inline-flex items-center gap-1 font-headline text-sm sm:text-[15px] font-bold text-light-on-surface dark:text-white hover:text-light-primary dark:hover:text-dark-primary transition-colors"
                  >
                    <span>{displayName}</span>
                    {badgeStatus.verified && (
                      <VerifiedCheckBadge title={badgeStatus.reason} size="sm" />
                    )}
                  </button>
                  {academicSubline && (
                    <>
                      <span className="text-light-outline-variant dark:text-dark-outline-variant text-xs">·</span>
                      <p className="font-label text-xs sm:text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                        {academicSubline}
                      </p>
                    </>
                  )}
                </div>
                <h1 className="font-headline text-headline-md md:text-[32px] md:leading-[1.18] tracking-tight text-light-on-surface dark:text-dark-on-surface text-balance">
                  {greeting}, {firstName}
                  {dailyGoalComplete ? ' — daily goal complete.' : ` — let’s lock in ${habitProfile.dailyGoalMinutes} mins.`}
                </h1>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 shrink-0">
              <button
                type="button"
                data-tour="new-space"
                onClick={() => onNavigate('create-workspace')}
                className="flex-1 sm:flex-initial min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-4 sm:px-5 py-2 font-label text-label-md hover:opacity-95 transition-opacity whitespace-nowrap"
              >
                <span className="material-symbols-outlined text-[18px]">add</span>
                <span>New Study Space</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('explore')}
                className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-[#0E0E10] text-light-on-surface dark:text-dark-on-surface hover:border-light-primary dark:hover:border-dark-primary px-4 py-2 font-label text-label-md transition-colors whitespace-nowrap"
              >
                <span className="material-symbols-outlined text-[18px]">explore</span>
                <span>Courses</span>
              </button>
            </div>
          </div>

          {/* Gentle Evening Streak-at-Risk Nudge */}
          {showStreakAtRiskBanner && (
            <div className="rounded-md border border-amber-400/45 bg-amber-50/90 dark:bg-amber-950/30 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className="material-symbols-outlined text-[22px] text-amber-500 dark:text-amber-400 shrink-0"
                  style={{ fontVariationSettings: "'FILL' 1" }}
                >
                  local_fire_department
                </span>
                <p className="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface">
                  Still time to protect your{' '}
                  <strong className="font-label tabular-nums">{habitProfile.currentStreak}-day streak</strong> — a
                  quick 5-minute check-in keeps it alive.
                </p>
              </div>
              <button
                type="button"
                onClick={handlePrimaryNextWin}
                className="min-h-[38px] px-4 py-1.5 rounded-full bg-amber-500 text-white font-label text-xs sm:text-label-sm hover:bg-amber-600 transition-colors shrink-0"
              >
                Protect streak
              </button>
            </div>
          )}

          {/* Live Habit Trio: Streak + Daily Goal Ring + Scholar Level */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 md:gap-4">
            {/* 1. Study Streak + 7-Day Mon-Sun Dots */}
            <motion.div
              initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
              className="rounded-md border border-light-outline-variant/90 dark:border-dark-outline-variant bg-white dark:bg-[#0E0E10] p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col justify-between gap-3.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="font-label text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Study streak
                  </span>
                  <div className="flex items-baseline gap-1.5 mt-0.5">
                    <span className="font-headline text-2xl font-bold tabular-nums text-light-on-surface dark:text-dark-on-surface">
                      {habitProfile.currentStreak}
                    </span>
                    <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      {habitProfile.currentStreak === 1 ? 'day' : 'days'}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {onShareStreak && (
                    <button
                      type="button"
                      onClick={onShareStreak}
                      aria-label="Share your study streak card"
                      title="Share streak on WhatsApp Status"
                      className="min-h-[32px] inline-flex items-center gap-1 rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-2.5 py-1 font-label text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant hover:border-light-primary hover:text-light-primary dark:hover:border-dark-primary dark:hover:text-dark-primary transition-colors"
                    >
                      <span className="material-symbols-outlined text-[14px]">share</span>
                      <span>Share</span>
                    </button>
                  )}
                  <div
                    className={`w-10 h-10 rounded-full inline-flex items-center justify-center shrink-0 ${
                      habitProfile.todayMinutes > 0
                        ? 'bg-amber-500/15 text-amber-500 dark:text-amber-400'
                        : 'bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant'
                    }`}
                  >
                    <span
                      className="material-symbols-outlined text-[22px]"
                      style={
                        habitProfile.todayMinutes > 0
                          ? ({ fontVariationSettings: "'FILL' 1" } as const)
                          : undefined
                      }
                      aria-hidden="true"
                    >
                      local_fire_department
                    </span>
                  </div>
                </div>
              </div>

              {/* Mon-Sun Week Dots */}
              <div className="flex items-center justify-between gap-1" aria-label="This week study days">
                {weekDots.map((dot) => {
                  const circleClass =
                    dot.state === 'done' || dot.state === 'today_done'
                      ? 'bg-amber-500 dark:bg-amber-400 text-white dark:text-black border-transparent'
                      : dot.state === 'freeze'
                        ? 'bg-sky-100 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300 border-sky-300 dark:border-sky-700'
                        : dot.state === 'today_pending'
                          ? 'bg-transparent border-2 border-light-primary dark:border-dark-primary text-light-primary dark:text-dark-primary'
                          : 'bg-light-surface-container dark:bg-dark-surface-container border-transparent text-light-on-surface-variant/70 dark:text-dark-on-surface-variant/60';
                  return (
                    <div
                      key={dot.dateKey}
                      title={`${dot.fullLabel}: ${
                        dot.state === 'done' || dot.state === 'today_done'
                          ? 'Studied'
                          : dot.state === 'freeze'
                            ? 'Protected by Streak Freeze'
                            : dot.state === 'today_pending'
                              ? 'Today — study to lock in'
                              : dot.state === 'future'
                                ? 'Upcoming'
                                : 'Missed'
                      }`}
                      className="flex flex-col items-center gap-1"
                    >
                      <span
                        className={`w-7 h-7 rounded-full border inline-flex items-center justify-center text-[11px] font-label ${circleClass}`}
                      >
                        {dot.state === 'done' || dot.state === 'today_done' ? (
                          <span className="material-symbols-outlined text-[15px]">check</span>
                        ) : dot.state === 'freeze' ? (
                          <span className="material-symbols-outlined text-[14px]">ac_unit</span>
                        ) : (
                          dot.shortLabel
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-between text-[11px] font-body text-light-on-surface-variant dark:text-dark-on-surface-variant">
                <span className="tabular-nums">Best: {habitProfile.longestStreak}d</span>
                <span className="inline-flex items-center gap-1">
                  <span className="material-symbols-outlined text-[13px] text-sky-500">ac_unit</span>
                  {habitProfile.streakFreezesRemaining} weekly freeze left
                </span>
              </div>
            </motion.div>

            {/* 2. Daily Study Goal Ring */}
            <motion.div
              data-tour="daily-goal"
              initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.24, delay: 0.05, ease: [0.16, 1, 0.3, 1] }}
              className="rounded-md border border-light-outline-variant/90 dark:border-dark-outline-variant bg-white dark:bg-[#0E0E10] p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col justify-between gap-3"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <span className="font-label text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Today’s goal
                  </span>
                  <div className="flex items-baseline gap-1 mt-0.5">
                    <span className="font-headline text-2xl font-bold tabular-nums text-light-on-surface dark:text-dark-on-surface">
                      {habitProfile.todayMinutes}
                    </span>
                    <span className="font-body text-body-sm tabular-nums text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      / {habitProfile.dailyGoalMinutes} min
                    </span>
                  </div>
                  <p className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
                    {dailyGoalComplete
                      ? 'Goal reached — strong focus today.'
                      : `${Math.max(1, habitProfile.dailyGoalMinutes - habitProfile.todayMinutes)} min left to lock in today`}
                  </p>
                </div>

                {/* Animated SVG Progress Ring */}
                <div className="relative w-16 h-16 shrink-0 flex items-center justify-center">
                  <svg className="w-16 h-16 -rotate-90" viewBox="0 0 64 64" aria-hidden="true">
                    <circle
                      cx="32"
                      cy="32"
                      r={ringRadius}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="5"
                      className="text-light-surface-container dark:text-dark-surface-container"
                    />
                    <motion.circle
                      cx="32"
                      cy="32"
                      r={ringRadius}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="5"
                      strokeLinecap="round"
                      strokeDasharray={ringCircumference}
                      initial={false}
                      animate={{ strokeDashoffset: ringDashOffset }}
                      transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                      className={
                        dailyGoalComplete
                          ? 'text-emerald-500 dark:text-emerald-400'
                          : 'text-light-primary dark:text-dark-primary'
                      }
                    />
                  </svg>
                  <span className="absolute font-mono text-xs font-semibold tabular-nums text-light-on-surface dark:text-dark-on-surface">
                    {dailyGoalPercent}%
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                {showGoalEditor ? (
                  <div className="flex flex-wrap items-center gap-1.5 w-full">
                    {DAILY_GOAL_OPTIONS.map((opt) => (
                      <button
                        key={opt.minutes}
                        type="button"
                        onClick={() => {
                          onUpdateDailyGoal(opt.minutes);
                          setShowGoalEditor(false);
                        }}
                        className={`px-2.5 py-1 rounded-full text-xs font-label border transition-colors ${
                          habitProfile.dailyGoalMinutes === opt.minutes
                            ? 'bg-light-primary dark:bg-dark-primary text-white border-transparent'
                            : 'border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setShowGoalEditor(false)}
                      className="ml-auto text-xs font-label text-light-on-surface-variant dark:text-dark-on-surface-variant hover:underline"
                    >
                      Done
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowGoalEditor(true)}
                    className="font-label text-xs text-light-primary dark:text-dark-primary hover:underline inline-flex items-center gap-1"
                  >
                    <span className="material-symbols-outlined text-[14px]">tune</span>
                    <span>Adjust daily target</span>
                  </button>
                )}
              </div>
            </motion.div>

            {/* 3. Weekly XP & Level */}
            <motion.div
              data-tour="xp-card"
              initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.24, delay: 0.1, ease: [0.16, 1, 0.3, 1] }}
              className="rounded-md border border-light-outline-variant/90 dark:border-dark-outline-variant bg-white dark:bg-[#0E0E10] p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col justify-between gap-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="font-label text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Level {levelInfo.level} · {levelInfo.title}
                  </span>
                  <div className="flex items-baseline gap-1.5 mt-0.5">
                    <span className="font-headline text-2xl font-bold tabular-nums text-light-on-surface dark:text-dark-on-surface">
                      {habitProfile.weeklyXp}
                    </span>
                    <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      XP this week
                    </span>
                  </div>
                </div>
                <span className="w-10 h-10 rounded-full bg-light-primary/10 dark:bg-dark-primary/15 text-light-primary dark:text-dark-primary inline-flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-[21px]" aria-hidden="true">
                    workspace_premium
                  </span>
                </span>
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="h-2 w-full rounded-full bg-light-surface-container dark:bg-dark-surface-container overflow-hidden">
                  <div
                    className="h-full rounded-full bg-light-primary dark:bg-dark-primary transition-all duration-300"
                    style={{ width: `${Math.max(levelInfo.progressPercent, habitProfile.xpTotal > 0 ? 8 : 0)}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] font-body text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                  <span>{habitProfile.xpTotal} total XP</span>
                  <button
                    type="button"
                    onClick={() => onNavigate('leaderboard')}
                    className="inline-flex items-center gap-1 font-label text-xs text-light-primary dark:text-dark-primary hover:underline"
                  >
                    <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                      emoji_events
                    </span>
                    <span>Campus Ranks</span>
                  </button>
                </div>
              </div>
            </motion.div>
          </div>

          <PWAInstallPrompt variant="banner" />
        </section>
      )}

      {/* "Your Next 10-Minute Win" Focal Card (Home mode) */}
      {!isWorkspacesOnly && (
        <section aria-label="Recommended next study session">
          <div className="rounded-md border border-light-primary/25 dark:border-dark-primary/30 bg-white dark:bg-[#0E0E10] shadow-[0_6px_24px_-12px_rgba(29,78,216,0.18)] overflow-hidden">
            <div className="h-1 w-full bg-light-primary dark:bg-dark-primary" aria-hidden="true" />
            <div className="p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex flex-col gap-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-label text-xs uppercase tracking-wider text-light-primary dark:text-dark-primary">
                    {nextWin.eyebrow}
                  </span>
                  <span className="text-light-outline-variant dark:text-dark-outline-variant">·</span>
                  <span className="font-mono text-xs tabular-nums text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    ~{nextWin.estimatedMinutes} min
                  </span>
                </div>
                <h2 className="font-headline text-headline-sm md:text-[22px] text-light-on-surface dark:text-dark-on-surface text-balance">
                  {nextWin.title}
                </h2>
                <p className="font-body text-body-sm md:text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-2xl">
                  {nextWin.description}
                </p>
              </div>

              <button
                type="button"
                onClick={handlePrimaryNextWin}
                className="min-h-[46px] inline-flex items-center justify-center gap-2 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-6 py-2.5 font-label text-label-lg hover:opacity-95 transition-opacity shrink-0"
              >
                <span>{nextWin.ctaLabel}</span>
                <span className="material-symbols-outlined text-[19px]">arrow_forward</span>
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Quick Flashcards & Active Recall Card (always visible on Home for easy review & guided tour) */}
      {!isWorkspacesOnly && (
        <section data-tour="flashcards-area" aria-label="Flashcards quick review">
          {dueFlashcards.totalDue > 0 && onOpenFlashcards ? (
            <div className="rounded-md border border-amber-500/35 bg-white dark:bg-[#0E0E10] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3 min-w-0">
                <span className="w-10 h-10 rounded-xl bg-amber-500/12 text-amber-600 dark:text-amber-400 inline-flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                    style
                  </span>
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">
                      {dueFlashcards.totalDue} {dueFlashcards.totalDue === 1 ? 'flashcard' : 'flashcards'} ready to review
                    </h2>
                    <span className="rounded-full bg-amber-500/12 text-amber-700 dark:text-amber-300 px-2 py-0.5 font-mono text-[11px] font-semibold">
                      +25 XP
                    </span>
                  </div>
                  <p className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
                    Quick flashcards help formulas, definitions, and exam facts stick in your head.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {dueFlashcards.queues.slice(0, 2).map((q) => (
                  <button
                    key={q.workspace.id}
                    type="button"
                    onClick={() => onOpenFlashcards(q.workspace.id)}
                    className="min-h-[40px] inline-flex items-center gap-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-white px-4 py-2 font-label text-xs hover:opacity-95 transition-opacity whitespace-nowrap"
                  >
                    <span>Review {q.workspace.courseCode || q.workspace.title}</span>
                    <span className="font-mono opacity-90">({q.dueCount})</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="rounded-md border border-light-outline-variant/90 dark:border-dark-outline-variant bg-white dark:bg-[#0E0E10] px-4 py-3.5 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-light-primary/10 dark:bg-dark-primary/15 text-light-primary dark:text-dark-primary inline-flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-[19px]" aria-hidden="true">
                    style
                  </span>
                </span>
                <div className="min-w-0">
                  <h2 className="font-headline text-sm sm:text-[15px] font-bold text-light-on-surface dark:text-dark-on-surface">
                    Smart Flashcards
                  </h2>
                  <p className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Turn your notes or missed quiz questions into quick flip-cards and earn +25 XP per session.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (workspaces[0] && onOpenFlashcards) {
                    onOpenFlashcards(workspaces[0].id);
                  } else {
                    onNavigate('create-workspace');
                  }
                }}
                className="min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-4 py-1.5 font-label text-xs text-light-on-surface dark:text-dark-on-surface hover:border-light-primary dark:hover:border-dark-primary hover:text-light-primary dark:hover:text-dark-primary transition-colors whitespace-nowrap shrink-0"
              >
                <span>{workspaces[0] ? 'Open flashcards' : 'Add a course first'}</span>
                <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                  arrow_forward
                </span>
              </button>
            </div>
          )}
        </section>
      )}

      {/* Upcoming Exam Countdown Strip (Home mode) */}
      {!isWorkspacesOnly && (
        <section aria-labelledby="upcoming-exams-heading" className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <h2
              id="upcoming-exams-heading"
              className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface flex items-center gap-2"
            >
              <span className="material-symbols-outlined text-[20px] text-light-primary dark:text-dark-primary">
                event
              </span>
              Upcoming exams &amp; tests
            </h2>
            <button
              type="button"
              onClick={() => setShowAddExamForm((v) => !v)}
              className="min-h-[36px] inline-flex items-center gap-1 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-[#0E0E10] px-3.5 py-1 font-label text-xs text-light-on-surface dark:text-dark-on-surface hover:border-light-primary dark:hover:border-dark-primary transition-colors"
            >
              <span className="material-symbols-outlined text-[16px]">
                {showAddExamForm ? 'close' : 'add'}
              </span>
              <span>{showAddExamForm ? 'Cancel' : 'Add exam date'}</span>
            </button>
          </div>

          <AnimatePresence initial={false}>
            {showAddExamForm && (
              <motion.form
                initial={prefersReducedMotion ? false : { opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={prefersReducedMotion ? undefined : { opacity: 0, height: 0 }}
                onSubmit={handleCreateExamSubmit}
                className="overflow-hidden rounded-md border border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-[#0E0E10] p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
              >
                <div className="flex flex-col gap-1">
                  <label htmlFor="home-exam-code" className="font-label text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Course code
                  </label>
                  <input
                    id="home-exam-code"
                    type="text"
                    required
                    value={newExamCourseCode}
                    onChange={(e) => setNewExamCourseCode(e.target.value.toUpperCase())}
                    placeholder="e.g. CSC 201"
                    className="min-h-[42px] rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container px-3 py-2 font-mono text-body-sm uppercase text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:outline-none"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor="home-exam-title" className="font-label text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Label (optional)
                  </label>
                  <input
                    id="home-exam-title"
                    type="text"
                    value={newExamTitle}
                    onChange={(e) => setNewExamTitle(e.target.value)}
                    placeholder="e.g. Mid-semester CBT"
                    className="min-h-[42px] rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container px-3 py-2 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:outline-none"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor="home-exam-date" className="font-label text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Exam date
                  </label>
                  <input
                    id="home-exam-date"
                    type="date"
                    required
                    min={todayMinDate}
                    value={newExamDate}
                    onChange={(e) => setNewExamDate(e.target.value)}
                    className="min-h-[42px] rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container px-3 py-2 font-mono text-body-sm text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  className="min-h-[42px] rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-4 py-2 font-label text-label-md hover:opacity-95 transition-opacity"
                >
                  Save countdown
                </button>
              </motion.form>
            )}
          </AnimatePresence>

          {upcomingExams.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {upcomingExams.map(({ exam, daysLeft }) => {
                const matchedWs =
                  workspaces.find((w) => w.id === exam.workspaceId) ||
                  workspaces.find(
                    (w) =>
                      w.courseCode.replace(/\s+/g, '').toLowerCase() ===
                      exam.courseCode.replace(/\s+/g, '').toLowerCase()
                  );
                const urgent = daysLeft <= 3;
                const dayLabel =
                  daysLeft < 0
                    ? 'Yesterday'
                    : daysLeft === 0
                      ? 'Today'
                      : daysLeft === 1
                        ? 'Tomorrow'
                        : `In ${daysLeft} days`;
                return (
                  <div
                    key={exam.id}
                    className="rounded-md border border-light-outline-variant/90 dark:border-dark-outline-variant bg-white dark:bg-[#0E0E10] px-4 py-3.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`font-mono text-xs font-semibold tabular-nums ${
                            urgent
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {dayLabel}
                        </span>
                        <span className="text-light-outline-variant dark:text-dark-outline-variant">·</span>
                        <span className="font-mono text-xs font-semibold text-light-primary dark:text-dark-primary">
                          {exam.courseCode}
                        </span>
                      </div>
                      <p className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant truncate mt-0.5">
                        {exam.title}
                      </p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {matchedWs && (
                        <button
                          type="button"
                          onClick={() => onQuickQuizWorkspace(matchedWs.id)}
                          className="min-h-[34px] px-3 py-1 rounded-full bg-light-primary/10 dark:bg-dark-primary/15 text-light-primary dark:text-dark-primary font-label text-xs hover:bg-light-primary hover:text-white dark:hover:bg-dark-primary dark:hover:text-white transition-colors"
                        >
                          Drill
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onRemoveUpcomingExam(exam.id)}
                        aria-label={`Remove ${exam.courseCode} exam date`}
                        className="w-8 h-8 rounded-full inline-flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-error dark:hover:text-dark-error hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
                      >
                        <span className="material-symbols-outlined text-[16px]">close</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            !showAddExamForm && (
              <div className="rounded-md border border-dashed border-light-outline-variant dark:border-dark-outline-variant bg-white/60 dark:bg-[#0E0E10]/50 px-4 py-3 flex items-center justify-between gap-3">
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Add a test or semester exam date to get automatic countdown drills on your dashboard.
                </p>
              </div>
            )
          )}
        </section>
      )}

      {/* Study Spaces Grid */}
      <section data-tour="study-spaces" aria-labelledby="study-spaces-heading" className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-baseline gap-2.5">
            <h2
              id="study-spaces-heading"
              className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface"
            >
              {isWorkspacesOnly ? `All Study Spaces (${filteredWorkspaces.length})` : 'My Study Spaces'}
            </h2>
            {!isWorkspacesOnly && workspaces.length > 0 && (
              <span className="font-mono text-xs tabular-nums text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {workspaces.length} active
              </span>
            )}
          </div>

          {!isWorkspacesOnly && workspaces.length > 3 && (
            <button
              type="button"
              onClick={() => onNavigate('workspaces')}
              className="font-label text-label-md text-light-primary dark:text-dark-primary hover:underline inline-flex items-center gap-1"
            >
              <span>View all ({workspaces.length})</span>
              <span className="material-symbols-outlined text-[17px]">arrow_forward</span>
            </button>
          )}
        </div>

        {visibleWorkspaces.length === 0 ? (
          <div className="rounded-md border border-dashed border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-[#0E0E10] p-8 text-center flex flex-col items-center gap-3">
            <span className="w-12 h-12 rounded-full bg-light-primary/10 dark:bg-dark-primary/15 text-light-primary dark:text-dark-primary inline-flex items-center justify-center">
              <span className="material-symbols-outlined text-[24px]">menu_book</span>
            </span>
            <div className="max-w-md">
              <h3 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">
                {searchQuery.trim() ? 'No matching Study Spaces' : 'Create your first Study Space'}
              </h3>
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
                {searchQuery.trim()
                  ? 'Try another course code or clear your search filter.'
                  : showFirstYearCatalog
                    ? 'Upload your lecturer’s PDF, slides, or past questions—or pick a ready-made 100-level course below.'
                    : `Upload your ${shortLevelLabel} lecturer’s PDF, handout, or past questions to turn it into visual notes, flashcards, and practice exams.`}
              </p>
            </div>
            {!searchQuery.trim() && (
              <button
                type="button"
                onClick={() => onNavigate('create-workspace')}
                className="min-h-[44px] mt-1 inline-flex items-center gap-2 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-2 font-label text-label-md"
              >
                <span className="material-symbols-outlined text-[18px]">add</span>
                <span>New Study Space</span>
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <AnimatePresence initial={false}>
              {visibleWorkspaces.map((ws) => (
                <SwipeableStudySpaceCard
                  key={ws.id}
                  workspace={ws}
                  compactMobileSummary={!isWorkspacesOnly}
                  onOpen={onOpenWorkspace}
                  onQuickQuiz={onQuickQuizWorkspace}
                  onOpenFlashcards={onOpenFlashcards}
                  onShare={onShareWorkspace}
                  onDelete={onDeleteWorkspace}
                />
              ))}
            </AnimatePresence>
          </div>
        )}
      </section>

      {/* Home Mode: Recent Activity & Badges + Optional WhatsApp Community Invite */}
      {!isWorkspacesOnly && (
        <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div
            className={`${
              showWhatsAppCard ? 'lg:col-span-2' : 'lg:col-span-3'
            } rounded-md border border-light-outline-variant/90 dark:border-dark-outline-variant bg-white dark:bg-[#0E0E10] p-5 flex flex-col gap-4`}
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">
                Milestones &amp; recent progress
              </h2>
              <span className="font-mono text-xs tabular-nums text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {habitProfile.unlockedBadgeIds.length}/{SCHOLAR_BADGES.length} badges
              </span>
            </div>

            {/* Compact Scholar Badges Strip */}
            <div className="flex flex-wrap gap-2">
              {SCHOLAR_BADGES.map((badge) => {
                const earned = habitProfile.unlockedBadgeIds.includes(badge.id);
                return (
                  <div
                    key={badge.id}
                    title={badge.description}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-label ${
                      earned
                        ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : 'border-light-outline-variant/80 dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container/60 text-light-on-surface-variant/70 dark:text-dark-on-surface-variant/65'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                      {earned ? badge.icon : 'lock'}
                    </span>
                    <span>{badge.title}</span>
                  </div>
                );
              })}
            </div>

            {/* Last 3 Study Activity Events */}
            {habitProfile.recentActivity.length > 0 ? (
              <ul className="divide-y divide-light-outline-variant/60 dark:divide-dark-outline-variant/60">
                {habitProfile.recentActivity.slice(0, 3).map((evt) => (
                  <li key={evt.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface truncate">
                        {evt.label}
                      </p>
                      <p className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                        {evt.courseCode ? `${evt.courseCode} · ` : ''}
                        {formatRelativeActivityTime(evt.createdAt)}
                      </p>
                    </div>
                    <span className="font-mono text-xs font-semibold tabular-nums text-amber-600 dark:text-amber-400 shrink-0">
                      +{evt.xpEarned} XP
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Complete a topic check, quick quiz, or practice exam to start logging your study milestones and earning XP.
              </p>
            )}
          </div>

          {/* Optional, Dismissible Campus WhatsApp Community Card (replaces old mandatory gate) */}
          {showWhatsAppCard && (
            <div className="rounded-md border border-light-outline-variant/90 dark:border-dark-outline-variant bg-white dark:bg-[#0E0E10] p-5 flex flex-col justify-between gap-4">
              <div className="flex flex-col gap-2">
                <div className="flex items-start justify-between gap-2">
                  <span className="w-10 h-10 rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 inline-flex items-center justify-center">
                    <span className="material-symbols-outlined text-[20px]">forum</span>
                  </span>
                  <button
                    type="button"
                    onClick={onDismissWhatsAppCard}
                    aria-label="Dismiss WhatsApp invite"
                    className="w-8 h-8 rounded-full inline-flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
                  >
                    <span className="material-symbols-outlined text-[16px]">close</span>
                  </button>
                </div>
                <h3 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">
                  Join the student study group
                </h3>
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Optional WhatsApp group for course requests, past-question drops, and direct support from the ApexStudy team.
                </p>
              </div>
              <a
                href={APEXSTUDY_SUPPORT_WHATSAPP_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[42px] w-full inline-flex items-center justify-center gap-2 rounded-full border border-light-primary/50 dark:border-dark-primary/50 text-light-primary dark:text-dark-primary hover:bg-light-primary hover:text-white dark:hover:bg-dark-primary dark:hover:text-white px-4 py-2 font-label text-label-md transition-colors"
              >
                <span>Join WhatsApp Group</span>
                <span className="material-symbols-outlined text-[17px]">open_in_new</span>
              </a>
            </div>
          )}
        </section>
      )}

      {/* Home Mode: Level-Aware Courses (100L gets ready-made 100L catalog; 200L+ gets custom Study Space & course request card) */}
      {!isWorkspacesOnly &&
        (showFirstYearCatalog ? (
          <section
            data-tour="courses-section"
            aria-labelledby="ready-courses-heading"
            className="flex flex-col gap-4"
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2
                  id="ready-courses-heading"
                  className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface"
                >
                  Ready-made 100-level courses
                </h2>
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {user.faculty
                    ? `Ready for ${user.faculty} students — open any course in one tap.`
                    : 'Ready-made topics, clear summaries, and university past questions.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('explore')}
                className="font-label text-label-md text-light-primary dark:text-dark-primary hover:underline inline-flex items-center gap-1 shrink-0"
              >
                <span>All courses</span>
                <span className="material-symbols-outlined text-[17px]">arrow_forward</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {rankedPreparedCourses.map((course) => {
                const alreadyAdded = workspaces.some((w) => w.preparedCourseId === course.id);
                return (
                  <article
                    key={course.id}
                    className="group rounded-md border border-light-outline-variant/90 dark:border-dark-outline-variant bg-white dark:bg-[#0E0E10] overflow-hidden flex flex-col justify-between hover:border-light-primary/50 dark:hover:border-dark-primary/50 transition-all shadow-[0_1px_2px_rgba(9,9,11,0.04)]"
                  >
                    <div>
                      <div className="aspect-[16/9] w-full overflow-hidden bg-light-surface-container dark:bg-dark-surface-container">
                        <CourseImage
                          src={course.imageUrl}
                          alt={course.imageAlt}
                          code={course.code}
                          className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                        />
                      </div>
                      <div className="p-4 flex flex-col gap-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-semibold text-light-primary dark:text-dark-primary">
                            {course.code}
                          </span>
                          <span className="font-body text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                            {course.topics.length} topics
                          </span>
                        </div>
                        <h3 className="font-headline text-[15px] leading-snug text-light-on-surface dark:text-dark-on-surface line-clamp-2">
                          {course.shortTitle || course.title}
                        </h3>
                        <p className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant line-clamp-2">
                          {course.description}
                        </p>
                      </div>
                    </div>
                    <div className="px-4 pb-4 pt-1">
                      <button
                        type="button"
                        onClick={() => onOpenPreparedCourse(course)}
                        className="min-h-[40px] w-full inline-flex items-center justify-center gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface group-hover:border-light-primary dark:group-hover:border-dark-primary group-hover:text-light-primary dark:group-hover:text-dark-primary font-label text-xs transition-colors"
                      >
                        <span>{alreadyAdded ? 'Continue course' : 'Start course'}</span>
                        <span className="material-symbols-outlined text-[15px]">arrow_forward</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        ) : (
          <CourseRequestCard
            user={user}
            onCreateWorkspace={() => onNavigate('create-workspace')}
            compact
          />
        ))}
    </main>
  );
}
