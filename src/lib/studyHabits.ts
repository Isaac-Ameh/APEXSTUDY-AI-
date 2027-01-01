import {
  StudyActivityEvent,
  StudyActivityKind,
  StudyHabitProfile,
  UpcomingExamItem,
  Workspace,
} from '../types';

const STORAGE_PREFIX = 'apex_study_habits_v1_';

export const ACTIVITY_REWARDS: Record<
  StudyActivityKind,
  { xp: number; minutes: number; verb: string }
> = {
  lesson_part: { xp: 20, minutes: 5, verb: 'Completed lesson check' },
  quiz_pass: { xp: 30, minutes: 6, verb: 'Passed quick quiz' },
  exam_complete: { xp: 75, minutes: 15, verb: 'Completed practice exam' },
  revision_step: { xp: 50, minutes: 8, verb: 'Closed a weak-topic gap' },
  space_created: { xp: 15, minutes: 3, verb: 'Set up study space' },
  flashcard_review: { xp: 25, minutes: 4, verb: 'Completed active-recall deck' },
  course_shared: { xp: 20, minutes: 1, verb: 'Shared study space with classmates' },
};

export interface ScholarBadgeDef {
  id: string;
  title: string;
  description: string;
  icon: string;
}

export const SCHOLAR_BADGES: ScholarBadgeDef[] = [
  {
    id: 'first_win',
    title: 'First Win',
    description: 'Completed your first study milestone on ApexStudy AI.',
    icon: 'bolt',
  },
  {
    id: 'streak_3',
    title: '3-Day Rhythm',
    description: 'Studied three consecutive days without breaking focus.',
    icon: 'local_fire_department',
  },
  {
    id: 'streak_7',
    title: '7-Day Consistency',
    description: 'Kept a full week of study momentum alive.',
    icon: 'workspace_premium',
  },
  {
    id: 'exam_ready',
    title: 'Exam Ready',
    description: 'Completed a timed Objective or Theory practice exam.',
    icon: 'assignment_turned_in',
  },
  {
    id: 'gap_closer',
    title: 'Gap Closer',
    description: 'Used Targeted Revision to repair a weak exam topic.',
    icon: 'auto_fix_high',
  },
  {
    id: 'card_master',
    title: 'Active Recall Ace',
    description: 'Reviewed a spaced-repetition flashcard deck to lock in memory.',
    icon: 'style',
  },
];

export interface ScholarLevelInfo {
  level: number;
  title: string;
  xpTotal: number;
  currentBandStart: number;
  nextBandTarget: number;
  xpIntoBand: number;
  xpNeededForNext: number;
  progressPercent: number;
}

const SCHOLAR_LEVELS: Array<{ level: number; title: string; minXp: number }> = [
  { level: 1, title: 'Freshman', minXp: 0 },
  { level: 2, title: 'Focused Scholar', minXp: 150 },
  { level: 3, title: 'Course Ace', minXp: 400 },
  { level: 4, title: "Dean's List", minXp: 800 },
  { level: 5, title: 'Honours Fellow', minXp: 1400 },
  { level: 6, title: 'Apex Scholar', minXp: 2200 },
];

export function getScholarLevelInfo(xpTotal: number): ScholarLevelInfo {
  const safeXp = Math.max(0, Math.floor(xpTotal));
  let activeIdx = 0;
  for (let i = 0; i < SCHOLAR_LEVELS.length; i += 1) {
    if (safeXp >= SCHOLAR_LEVELS[i].minXp) {
      activeIdx = i;
    }
  }
  const current = SCHOLAR_LEVELS[activeIdx];
  const next = SCHOLAR_LEVELS[activeIdx + 1];
  if (!next) {
    return {
      level: current.level,
      title: current.title,
      xpTotal: safeXp,
      currentBandStart: current.minXp,
      nextBandTarget: current.minXp,
      xpIntoBand: safeXp - current.minXp,
      xpNeededForNext: 0,
      progressPercent: 100,
    };
  }
  const span = Math.max(1, next.minXp - current.minXp);
  const into = Math.max(0, safeXp - current.minXp);
  return {
    level: current.level,
    title: current.title,
    xpTotal: safeXp,
    currentBandStart: current.minXp,
    nextBandTarget: next.minXp,
    xpIntoBand: into,
    xpNeededForNext: Math.max(0, next.minXp - safeXp),
    progressPercent: Math.min(100, Math.round((into / span) * 100)),
  };
}

export function toLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseLocalDateKey(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

export function diffDaysBetweenKeys(earlierKey: string, laterKey: string): number {
  const a = parseLocalDateKey(earlierKey);
  const b = parseLocalDateKey(laterKey);
  return Math.round((b.getTime() - a.getTime()) / (1000 * 60 * 60 * 24));
}

/** Returns the YYYY-MM-DD key for Monday of the given local date's week. */
export function getMondayWeekKey(date: Date = new Date()): string {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12, 0, 0, 0);
  const day = copy.getDay(); // 0=Sun, 1=Mon, ...
  const diffToMonday = day === 0 ? -6 : 1 - day;
  copy.setDate(copy.getDate() + diffToMonday);
  return toLocalDateKey(copy);
}

export function createDefaultStudyHabits(dailyGoalMinutes = 20): StudyHabitProfile {
  const todayKey = toLocalDateKey();
  const weekKey = getMondayWeekKey();
  return {
    dailyGoalMinutes,
    currentStreak: 0,
    longestStreak: 0,
    lastStudiedDate: null,
    weekActivityDates: [],
    todayMinutes: 0,
    todayDate: todayKey,
    xpTotal: 0,
    weeklyXp: 0,
    weekKey,
    streakFreezesRemaining: 1,
    streakFreezeWeekKey: weekKey,
    streakFreezeUsedDate: null,
    unlockedBadgeIds: [],
    recentActivity: [],
    upcomingExams: [],
    dismissedWhatsAppCard: false,
  };
}

/** Reconciles calendar day rollover, weekly XP/freeze refresh, and automatic Streak Freeze protection. */
export function reconcileStudyHabits(
  raw: StudyHabitProfile,
  now: Date = new Date()
): StudyHabitProfile {
  const todayKey = toLocalDateKey(now);
  const currentWeekKey = getMondayWeekKey(now);

  let next: StudyHabitProfile = {
    ...createDefaultStudyHabits(raw.dailyGoalMinutes || 20),
    ...raw,
    weekActivityDates: Array.isArray(raw.weekActivityDates) ? [...raw.weekActivityDates] : [],
    unlockedBadgeIds: Array.isArray(raw.unlockedBadgeIds) ? [...raw.unlockedBadgeIds] : [],
    recentActivity: Array.isArray(raw.recentActivity) ? [...raw.recentActivity] : [],
    upcomingExams: Array.isArray(raw.upcomingExams) ? [...raw.upcomingExams] : [],
  };

  // New calendar week: reset weekly XP, clean week activity list, refresh 1 free weekly Streak Freeze
  if (next.weekKey !== currentWeekKey) {
    next.weekKey = currentWeekKey;
    next.weeklyXp = 0;
    next.weekActivityDates = next.weekActivityDates.filter(
      (d) => diffDaysBetweenKeys(currentWeekKey, d) >= 0
    );
  }
  if (next.streakFreezeWeekKey !== currentWeekKey) {
    next.streakFreezeWeekKey = currentWeekKey;
    next.streakFreezesRemaining = 1;
  }

  // New calendar day: reset today's minutes counter
  if (next.todayDate !== todayKey) {
    next.todayDate = todayKey;
    next.todayMinutes = 0;
  }

  // Check streak continuity
  if (next.lastStudiedDate && next.currentStreak > 0) {
    const gap = diffDaysBetweenKeys(next.lastStudiedDate, todayKey);
    if (gap === 2) {
      // Missed exactly yesterday — apply weekly Streak Freeze automatically if available
      const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12);
      const yesterdayKey = toLocalDateKey(yesterday);
      if (next.streakFreezeUsedDate === yesterdayKey) {
        // Already frozen for yesterday
      } else if (next.streakFreezesRemaining > 0) {
        next.streakFreezesRemaining -= 1;
        next.streakFreezeUsedDate = yesterdayKey;
      } else {
        next.currentStreak = 0;
      }
    } else if (gap > 2) {
      next.currentStreak = 0;
    }
  }

  return next;
}

export function loadStudyHabits(userId: string): StudyHabitProfile {
  if (typeof window === 'undefined') return createDefaultStudyHabits();
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${userId}`);
    if (!raw) return createDefaultStudyHabits();
    const parsed = JSON.parse(raw) as StudyHabitProfile;
    const reconciled = reconcileStudyHabits(parsed);
    saveStudyHabits(userId, reconciled);
    return reconciled;
  } catch {
    return createDefaultStudyHabits();
  }
}

export function saveStudyHabits(userId: string, profile: StudyHabitProfile): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${userId}`, JSON.stringify(profile));
  } catch {
    // Storage quota or private browsing mode
  }
}

export interface RecordActivityResult {
  profile: StudyHabitProfile;
  xpEarned: number;
  minutesEarned: number;
  streakExtended: boolean;
  dailyGoalJustMet: boolean;
  newlyUnlockedBadge: ScholarBadgeDef | null;
}

export function recordStudyActivity(
  userId: string,
  input: {
    kind: StudyActivityKind;
    label: string;
    courseCode?: string;
    xpOverride?: number;
    minutesOverride?: number;
  }
): RecordActivityResult {
  const current = reconcileStudyHabits(loadStudyHabits(userId));
  const todayKey = toLocalDateKey();
  const reward = ACTIVITY_REWARDS[input.kind];
  const xpEarned = input.xpOverride ?? reward.xp;
  const minutesEarned = input.minutesOverride ?? reward.minutes;

  const wasDailyGoalMet = current.todayMinutes >= current.dailyGoalMinutes;
  const nextTodayMinutes = current.todayMinutes + minutesEarned;
  const dailyGoalJustMet = !wasDailyGoalMet && nextTodayMinutes >= current.dailyGoalMinutes;

  let nextStreak = current.currentStreak;
  let streakExtended = false;

  if (current.lastStudiedDate !== todayKey) {
    if (!current.lastStudiedDate) {
      nextStreak = 1;
    } else {
      const gap = diffDaysBetweenKeys(current.lastStudiedDate, todayKey);
      if (gap === 1) {
        nextStreak = current.currentStreak + 1;
      } else if (gap === 2 && current.streakFreezeUsedDate) {
        nextStreak = current.currentStreak + 1;
      } else {
        nextStreak = 1;
      }
    }
    streakExtended = true;
  }

  const nextLongest = Math.max(current.longestStreak, nextStreak);
  const nextWeekDates = current.weekActivityDates.includes(todayKey)
    ? current.weekActivityDates
    : [...current.weekActivityDates, todayKey];

  const event: StudyActivityEvent = {
    id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    kind: input.kind,
    label: input.label,
    courseCode: input.courseCode,
    xpEarned,
    minutesEarned,
    createdAt: new Date().toISOString(),
  };

  const badgeSet = new Set(current.unlockedBadgeIds);
  let newlyUnlockedBadge: ScholarBadgeDef | null = null;
  const tryUnlock = (id: string) => {
    if (!badgeSet.has(id)) {
      badgeSet.add(id);
      if (!newlyUnlockedBadge) {
        newlyUnlockedBadge = SCHOLAR_BADGES.find((b) => b.id === id) || null;
      }
    }
  };

  tryUnlock('first_win');
  if (nextStreak >= 3) tryUnlock('streak_3');
  if (nextStreak >= 7) tryUnlock('streak_7');
  if (input.kind === 'exam_complete') tryUnlock('exam_ready');
  if (input.kind === 'revision_step') tryUnlock('gap_closer');
  if (input.kind === 'flashcard_review') tryUnlock('card_master');

  const updated: StudyHabitProfile = {
    ...current,
    currentStreak: nextStreak,
    longestStreak: nextLongest,
    lastStudiedDate: todayKey,
    todayDate: todayKey,
    todayMinutes: nextTodayMinutes,
    weekActivityDates: nextWeekDates,
    xpTotal: current.xpTotal + xpEarned,
    weeklyXp: current.weeklyXp + xpEarned,
    unlockedBadgeIds: Array.from(badgeSet),
    recentActivity: [event, ...current.recentActivity].slice(0, 12),
  };

  saveStudyHabits(userId, updated);
  return {
    profile: updated,
    xpEarned,
    minutesEarned,
    streakExtended,
    dailyGoalJustMet,
    newlyUnlockedBadge,
  };
}

export function updateDailyGoalMinutes(userId: string, minutes: number): StudyHabitProfile {
  const safe = Math.max(5, Math.min(180, Math.round(minutes)));
  const current = reconcileStudyHabits(loadStudyHabits(userId));
  const next: StudyHabitProfile = { ...current, dailyGoalMinutes: safe };
  saveStudyHabits(userId, next);
  return next;
}

export function addUpcomingExam(
  userId: string,
  exam: Omit<UpcomingExamItem, 'id'>
): StudyHabitProfile {
  const current = reconcileStudyHabits(loadStudyHabits(userId));
  const cleanCode = exam.courseCode.trim().toUpperCase();
  const cleanTitle = exam.title.trim() || cleanCode;
  if (!cleanCode || !exam.examDate) return current;

  const newItem: UpcomingExamItem = {
    id: `exam-date-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    courseCode: cleanCode,
    title: cleanTitle,
    examDate: exam.examDate,
    workspaceId: exam.workspaceId,
  };

  const nextExams = [...current.upcomingExams, newItem]
    .sort((a, b) => a.examDate.localeCompare(b.examDate))
    .slice(0, 8);

  const next: StudyHabitProfile = { ...current, upcomingExams: nextExams };
  saveStudyHabits(userId, next);
  return next;
}

export function removeUpcomingExam(userId: string, examId: string): StudyHabitProfile {
  const current = reconcileStudyHabits(loadStudyHabits(userId));
  const next: StudyHabitProfile = {
    ...current,
    upcomingExams: current.upcomingExams.filter((item) => item.id !== examId),
  };
  saveStudyHabits(userId, next);
  return next;
}

export function dismissWhatsAppCard(userId: string): StudyHabitProfile {
  const current = reconcileStudyHabits(loadStudyHabits(userId));
  const next: StudyHabitProfile = { ...current, dismissedWhatsAppCard: true };
  saveStudyHabits(userId, next);
  return next;
}

export interface WeekDayDot {
  shortLabel: string;
  fullLabel: string;
  dateKey: string;
  state: 'done' | 'today_done' | 'today_pending' | 'freeze' | 'missed' | 'future';
}

const WEEKDAY_SHORT = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const WEEKDAY_FULL = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function getMonSunWeekStatus(
  profile: StudyHabitProfile,
  now: Date = new Date()
): WeekDayDot[] {
  const todayKey = toLocalDateKey(now);
  const monday = parseLocalDateKey(getMondayWeekKey(now));
  const activeSet = new Set(profile.weekActivityDates);

  return WEEKDAY_SHORT.map((shortLabel, idx) => {
    const d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + idx, 12);
    const dateKey = toLocalDateKey(d);
    const isToday = dateKey === todayKey;
    const isFuture = diffDaysBetweenKeys(todayKey, dateKey) > 0;
    const studied = activeSet.has(dateKey);

    let state: WeekDayDot['state'];
    if (isToday) {
      state = studied || profile.todayMinutes > 0 ? 'today_done' : 'today_pending';
    } else if (isFuture) {
      state = 'future';
    } else if (studied) {
      state = 'done';
    } else if (profile.streakFreezeUsedDate === dateKey) {
      state = 'freeze';
    } else {
      state = 'missed';
    }

    return {
      shortLabel,
      fullLabel: WEEKDAY_FULL[idx],
      dateKey,
      state,
    };
  });
}

export function getDaysUntilExam(examDateKey: string, now: Date = new Date()): number {
  return diffDaysBetweenKeys(toLocalDateKey(now), examDateKey);
}

export interface NextBestStudyAction {
  kind:
    | 'targeted_revision'
    | 'flashcard_due'
    | 'upcoming_exam_drill'
    | 'continue_lesson'
    | 'quick_quiz'
    | 'start_first_course';
  eyebrow: string;
  title: string;
  description: string;
  ctaLabel: string;
  estimatedMinutes: number;
  workspaceId?: string;
}

export function computeNextBestStudyAction(
  workspaces: Workspace[],
  profile: StudyHabitProfile
): NextBestStudyAction {
  const todayKey = toLocalDateKey();

  // 1. Active weak-topic revision session
  const wsWithRevision = workspaces.find(
    (w) => w.activeRevisionSession && w.activeRevisionSession.status === 'active'
  );
  if (wsWithRevision) {
    const weakTopic = wsWithRevision.activeRevisionSession?.targetedTopics?.[0] || 'priority topics';
    return {
      kind: 'targeted_revision',
      eyebrow: `${wsWithRevision.courseCode || 'Revision'} · Close exam gap`,
      title: `Fix "${weakTopic}" in 8 minutes`,
      description: `Finish your targeted revision loop in ${wsWithRevision.title} before your next mock attempt.`,
      ctaLabel: 'Resume Revision',
      estimatedMinutes: 8,
      workspaceId: wsWithRevision.id,
    };
  }

  // 1b. Due spaced-repetition flashcards (high-yield 3-minute active recall)
  let topDueWs: Workspace | null = null;
  let topDueCount = 0;
  for (const w of workspaces) {
    const due = (w.flashcards || []).filter((c) => !c.nextReviewDate || c.nextReviewDate <= todayKey).length;
    if (due > topDueCount) {
      topDueCount = due;
      topDueWs = w;
    }
  }
  if (topDueWs && topDueCount >= 3) {
    return {
      kind: 'flashcard_due',
      eyebrow: `${topDueWs.courseCode || 'Active Recall'} · ${topDueCount} cards due today`,
      title: `Review ${topDueCount} due flashcards in ${topDueWs.courseCode || topDueWs.title}`,
      description: 'Lock key concepts into long-term memory with spaced repetition and earn +25 XP.',
      ctaLabel: 'Review Cards Now',
      estimatedMinutes: Math.max(3, Math.min(8, Math.ceil(topDueCount * 0.6))),
      workspaceId: topDueWs.id,
    };
  }

  // 2. Upcoming exam within 14 days linked to a workspace
  const soonExam = profile.upcomingExams
    .map((exam) => ({ exam, daysLeft: getDaysUntilExam(exam.examDate) }))
    .filter((entry) => entry.daysLeft >= 0 && entry.daysLeft <= 14)
    .sort((a, b) => a.daysLeft - b.daysLeft)[0];

  if (soonExam) {
    const matchedWs =
      workspaces.find((w) => w.id === soonExam.exam.workspaceId) ||
      workspaces.find(
        (w) =>
          w.courseCode.replace(/\s+/g, '').toLowerCase() ===
          soonExam.exam.courseCode.replace(/\s+/g, '').toLowerCase()
      );
    if (matchedWs) {
      const dayPhrase =
        soonExam.daysLeft === 0
          ? 'today'
          : soonExam.daysLeft === 1
            ? 'tomorrow'
            : `in ${soonExam.daysLeft} days`;
      return {
        kind: 'upcoming_exam_drill',
        eyebrow: `Exam ${dayPhrase} · ${soonExam.exam.courseCode}`,
        title: `Run a 10-minute ${soonExam.exam.courseCode} CBT drill`,
        description: `Sharpen speed and catch weak spots on ${matchedWs.title} before exam day.`,
        ctaLabel: 'Start Quick Quiz',
        estimatedMinutes: 10,
        workspaceId: matchedWs.id,
      };
    }
  }

  // 3. Continue an active Study Space with pending check or in-progress topic
  if (workspaces.length > 0) {
    const recentWs = workspaces[0];
    const currentTopic =
      recentWs.topics[recentWs.currentTopicIndex] ||
      recentWs.topics.find((t) => t.status === 'in_progress') ||
      recentWs.topics[0];

    if (recentWs.pendingCheckQuestions.length > 0 && currentTopic) {
      return {
        kind: 'continue_lesson',
        eyebrow: `${recentWs.courseCode || 'Study Space'} · Check pending`,
        title: `Complete your check on ${currentTopic.title}`,
        description: `Answer your quick understanding check to lock in mastery and earn +20 XP.`,
        ctaLabel: 'Answer Check',
        estimatedMinutes: 5,
        workspaceId: recentWs.id,
      };
    }

    const completedCount = recentWs.topics.filter((t) => t.status === 'completed').length;
    if (completedCount >= 1 && recentWs.examAttempts.length === 0) {
      return {
        kind: 'quick_quiz',
        eyebrow: `${recentWs.courseCode || 'Active course'} · Ready to test`,
        title: `Test yourself on ${recentWs.courseCode || recentWs.title}`,
        description: `You’ve covered ${completedCount} topic${completedCount > 1 ? 's' : ''}. Lock it in with a short quiz (+30 XP).`,
        ctaLabel: 'Take Quick Quiz',
        estimatedMinutes: 8,
        workspaceId: recentWs.id,
      };
    }

    return {
      kind: 'continue_lesson',
      eyebrow: `${recentWs.courseCode || 'Continue studying'} · Next step`,
      title: currentTopic
        ? `Continue Topic ${currentTopic.order}: ${currentTopic.title}`
        : `Continue ${recentWs.title}`,
      description: `Pick up right where you paused and move closer to your ${profile.dailyGoalMinutes}-minute daily goal.`,
      ctaLabel: 'Continue Learning',
      estimatedMinutes: 10,
      workspaceId: recentWs.id,
    };
  }

  // 4. First-time user with zero Study Spaces
  return {
    kind: 'start_first_course',
    eyebrow: 'Your first 10-minute win',
    title: 'Upload a lecture handout or open a ready-made course',
    description:
      'Turn any PDF, slide deck, or past question into a guided study space tailored to your university exam format.',
    ctaLabel: 'Create Study Space',
    estimatedMinutes: 10,
  };
}
