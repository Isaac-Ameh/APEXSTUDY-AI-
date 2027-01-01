import { useCallback, useEffect, useRef, useState } from 'react';
import { LeaderboardEntry, LeaderboardResponse, StudyHabitProfile, UserAccount } from '../types';
import { fetchLeaderboardApi, syncLeaderboardApi } from '../lib/api';
import { ExpressiveAvatar, VerifiedCheckBadge } from '../components/ExpressiveAvatar';
import { getDisplayName, getVerifiedBadgeStatus, resolveStudentIdentity } from '../lib/studentIdentity';
import { getScholarLevelInfo } from '../lib/studyHabits';

interface LeaderboardViewProps {
  user: UserAccount;
  habitProfile: StudyHabitProfile;
  onToggleOptIn: (nextOptIn: boolean) => void;
  onShareRank?: (entry: LeaderboardEntry, scopeLabel: string, totalParticipants: number) => void;
  onStartStudying: () => void;
}

function getDaysUntilMondayReset(): string {
  const now = new Date();
  const day = now.getDay(); // 0=Sun, 1=Mon
  const daysLeft = day === 0 ? 1 : 8 - day;
  return daysLeft === 1 ? 'Resets tomorrow' : `Resets in ${daysLeft} days`;
}

export function LeaderboardView({
  user,
  habitProfile,
  onToggleOptIn,
  onShareRank,
  onStartStudying,
}: LeaderboardViewProps) {
  const [scope, setScope] = useState<'campus' | 'all'>('campus');
  const [data, setData] = useState<LeaderboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatingOptIn, setUpdatingOptIn] = useState(false);

  const optedIn = user.settings.leaderboardOptIn !== false;
  const levelInfo = getScholarLevelInfo(habitProfile.xpTotal);
  const identity = resolveStudentIdentity(user);
  const badgeStatus = getVerifiedBadgeStatus(user, habitProfile);
  const campusLabel = user.institution?.trim() || 'My Campus';

  const latestRef = useRef({
    user,
    habitProfile,
    levelInfo,
    identity,
    badgeStatus,
    optedIn,
  });
  latestRef.current = {
    user,
    habitProfile,
    levelInfo,
    identity,
    badgeStatus,
    optedIn,
  };

  const loadBoard = useCallback(async (targetScope: 'campus' | 'all', syncFirst = false) => {
    setLoading(true);
    setError(null);
    const snap = latestRef.current;
    try {
      if (syncFirst) {
        await syncLeaderboardApi({
          displayName: getDisplayName(snap.user.fullName),
          institution: snap.user.institution || 'University',
          department: snap.user.department || '',
          weeklyXp: snap.habitProfile.weeklyXp,
          xpTotal: snap.habitProfile.xpTotal,
          currentStreak: snap.habitProfile.currentStreak,
          level: snap.levelInfo.level,
          levelTitle: snap.levelInfo.title,
          verified: snap.badgeStatus.verified,
          optedIn: snap.optedIn,
          avatarConfig: snap.identity.avatarConfig,
        }).catch(() => undefined);
      }
      const res = await fetchLeaderboardApi({
        scope: targetScope,
        institution: snap.user.institution || '',
      });
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the weekly leaderboard.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBoard(scope, true);
  }, [loadBoard, scope, user.id, habitProfile.weeklyXp, optedIn]);

  const handleToggleVisibility = async () => {
    if (updatingOptIn) return;
    const nextVal = !optedIn;
    setUpdatingOptIn(true);
    onToggleOptIn(nextVal);
    try {
      await syncLeaderboardApi({
        displayName: getDisplayName(user.fullName),
        institution: user.institution || 'University',
        department: user.department || '',
        weeklyXp: habitProfile.weeklyXp,
        xpTotal: habitProfile.xpTotal,
        currentStreak: habitProfile.currentStreak,
        level: levelInfo.level,
        levelTitle: levelInfo.title,
        verified: badgeStatus.verified,
        optedIn: nextVal,
        avatarConfig: identity.avatarConfig,
      });
      await loadBoard(scope, false);
    } finally {
      setUpdatingOptIn(false);
    }
  };

  const entries = data?.entries || [];
  const currentEntry = data?.currentUserEntry || null;
  const scopeLabel = scope === 'campus' ? campusLabel : 'All Universities';

  return (
    <main className="flex-1 w-full max-w-5xl mx-auto px-3.5 sm:px-4 md:px-6 pt-5 pb-24 md:py-9 flex flex-col gap-5 md:gap-7">
      {/* Header Banner */}
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="flex flex-col gap-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/12 text-amber-700 dark:text-amber-300 px-2.5 py-0.5 font-label text-xs">
              <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                emoji_events
              </span>
              <span>Weekly Study League</span>
            </span>
            <span className="font-mono text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {getDaysUntilMondayReset()}
            </span>
          </div>
          <h1 className="font-headline text-headline-md md:text-headline-lg text-light-on-surface dark:text-dark-on-surface">
            School Rankings
          </h1>
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Every registered student at your school starts on the board (even at 0 XP). Study lessons, flashcards, quizzes, and exams to climb up!
          </p>
        </div>

        {/* Scope Switcher */}
        <div className="inline-flex items-center rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-[#111114] p-1 self-start sm:self-auto shrink-0">
          <button
            type="button"
            onClick={() => setScope('campus')}
            className={`px-4 py-1.5 rounded-full font-label text-xs sm:text-label-md transition-colors whitespace-nowrap ${
              scope === 'campus'
                ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
            }`}
          >
            My School
          </button>
          <button
            type="button"
            onClick={() => setScope('all')}
            className={`px-4 py-1.5 rounded-full font-label text-xs sm:text-label-md transition-colors whitespace-nowrap ${
              scope === 'all'
                ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
            }`}
          >
            All Schools
          </button>
        </div>
      </section>

      {/* Top 3 Automatic Free Pro Reward Banner */}
      <section
        aria-label="Top 3 weekly reward"
        className={`rounded-2xl border p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 ${
          data?.top3RewardInfo?.currentUserWonLastWeek
            ? 'border-emerald-500/40 bg-emerald-50/80 dark:bg-emerald-950/25'
            : 'border-amber-500/35 bg-amber-50/75 dark:bg-amber-950/20'
        }`}
      >
        <div className="flex items-start gap-3 min-w-0">
          <span
            className={`w-10 h-10 rounded-xl inline-flex items-center justify-center shrink-0 ${
              data?.top3RewardInfo?.currentUserWonLastWeek
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
            }`}
          >
            <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
              {data?.top3RewardInfo?.currentUserWonLastWeek ? 'workspace_premium' : 'emoji_events'}
            </span>
          </span>
          <div className="min-w-0">
            <h2 className="font-headline text-sm sm:text-title-md font-bold text-light-on-surface dark:text-white">
              {data?.top3RewardInfo?.currentUserWonLastWeek
                ? 'Congrats! You finished in last week’s Top 3 — 3 Days of Free Pro unlocked 🏆'
                : 'Finish in your school’s Top 3 → Win 3 Days of Free Pro 🏆'}
            </h2>
            <p className="font-body text-xs sm:text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
              Every Monday, the top 3 students in each school automatically receive 3 full days of ApexStudy Pro — no payment needed.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onStartStudying}
          className="min-h-[40px] px-4 py-2 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-xs hover:opacity-95 transition-opacity whitespace-nowrap shrink-0 self-start sm:self-center"
        >
          Earn XP now
        </button>
      </section>

      {/* Current Student Status & Privacy Card */}
      <section className="rounded-2xl border border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-[#0D0D10] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <ExpressiveAvatar
            fullName={getDisplayName(user.fullName)}
            initials={user.initials}
            config={identity.avatarConfig}
            habitProfile={habitProfile}
            size="md"
            distinctBadge
            interactive
            className="shrink-0"
          />
          <div className="min-w-0 flex flex-col gap-0.5">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface truncate">
                {getDisplayName(user.fullName)}
              </span>
              {badgeStatus.verified && <VerifiedCheckBadge size="sm" />}
            </div>
            <p className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
              {optedIn
                ? currentEntry
                  ? `Ranked #${currentEntry.rank} in ${scopeLabel} · ${habitProfile.weeklyXp} XP this week`
                  : `${habitProfile.weeklyXp} XP this week · ${campusLabel}`
                : 'Hidden from leaderboard — opt in anytime to compete'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {optedIn && currentEntry && onShareRank && (
            <button
              type="button"
              onClick={() => onShareRank(currentEntry, scopeLabel, data?.totalParticipants || entries.length)}
              className="inline-flex items-center gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-3.5 py-2 font-label text-xs text-light-on-surface dark:text-dark-on-surface hover:border-light-primary hover:text-light-primary dark:hover:border-dark-primary dark:hover:text-dark-primary transition-colors"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                share
              </span>
              <span>Share Rank</span>
            </button>
          )}

          <button
            type="button"
            disabled={updatingOptIn}
            onClick={() => void handleToggleVisibility()}
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 font-label text-xs border transition-colors ${
              optedIn
                ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : 'border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
            }`}
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              {optedIn ? 'visibility' : 'visibility_off'}
            </span>
            <span>{optedIn ? 'Show my name' : 'Hidden'}</span>
          </button>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="rounded-xl bg-light-error-container text-light-on-error-container px-4 py-3 font-body text-body-sm"
        >
          {error}
        </div>
      )}

      {/* Rankings List */}
      <section className="rounded-2xl border border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-[#0A0A0C] overflow-hidden">
        <div className="px-4 sm:px-6 py-3.5 border-b border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between gap-2">
          <h2 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">
            {scope === 'campus' ? `${campusLabel} Rankings` : 'All Schools Rankings'}
          </h2>
          <span className="font-mono text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
            {data?.totalParticipants ?? entries.length}{' '}
            {(data?.totalParticipants ?? entries.length) === 1 ? 'student' : 'students'}
          </span>
        </div>

        {loading ? (
          <div className="p-8 flex items-center justify-center gap-2.5 text-light-on-surface-variant dark:text-dark-on-surface-variant">
            <span className="material-symbols-outlined text-[20px] animate-spin text-light-primary dark:text-dark-primary">
              progress_activity
            </span>
            <span className="font-body text-body-sm">Loading this week’s rankings...</span>
          </div>
        ) : entries.length === 0 ? (
          <div className="p-8 sm:p-10 flex flex-col items-center text-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/12 text-amber-600 dark:text-amber-400 inline-flex items-center justify-center">
              <span className="material-symbols-outlined text-[26px]" aria-hidden="true">
                emoji_events
              </span>
            </div>
            <h3 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">
              Be the first on your campus board this week
            </h3>
            <p className="max-w-md font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {optedIn
                ? 'Complete a lesson, flashcard session, or practice exam to put your score on the board and invite your coursemates.'
                : 'Turn on leaderboard visibility above to appear in weekly campus rankings.'}
            </p>
            <button
              type="button"
              onClick={onStartStudying}
              className="mt-1 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-2.5 font-label text-label-md hover:opacity-95"
            >
              Start Studying to Earn XP
            </button>
          </div>
        ) : (
          <ul className="divide-y divide-light-outline-variant/70 dark:divide-dark-outline-variant/70">
            {entries.map((entry) => {
              const rankStyle =
                entry.rank === 1
                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/40'
                  : entry.rank === 2
                    ? 'bg-zinc-200/80 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border-zinc-400/40'
                    : entry.rank === 3
                      ? 'bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/40'
                      : 'bg-light-surface-container-low dark:bg-[#141418] text-light-on-surface-variant dark:text-dark-on-surface-variant border-transparent';

              return (
                <li
                  key={`${entry.rank}-${entry.studentId}`}
                  className={`px-4 sm:px-6 py-3.5 flex items-center justify-between gap-3 transition-colors ${
                    entry.isCurrentUser
                      ? 'bg-light-primary/[0.06] dark:bg-dark-primary/[0.12]'
                      : 'hover:bg-light-surface-container-low/50 dark:hover:bg-[#111115]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`w-8 h-8 rounded-full border font-mono text-xs font-bold inline-flex items-center justify-center tabular-nums shrink-0 ${rankStyle}`}
                    >
                      {entry.rank}
                    </span>

                    <ExpressiveAvatar
                      fullName={entry.displayName}
                      initials={entry.initials}
                      config={entry.avatarConfig}
                      size="sm"
                      distinctBadge
                      interactive
                      className="shrink-0"
                    />

                    <div className="min-w-0 flex flex-col">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-label text-sm sm:text-label-lg text-light-on-surface dark:text-dark-on-surface truncate">
                          {entry.displayName}
                        </span>
                        {entry.verified && <VerifiedCheckBadge size="sm" />}
                        {entry.isCurrentUser && (
                          <span className="rounded-full bg-light-primary/12 dark:bg-dark-primary/20 text-light-primary dark:text-dark-primary px-2 py-0.5 font-label text-[10px] shrink-0">
                            You
                          </span>
                        )}
                        {entry.rank <= 3 && entry.weeklyXp > 0 && (
                          <span className="hidden sm:inline-flex items-center gap-0.5 rounded-full bg-amber-500/12 text-amber-700 dark:text-amber-300 px-2 py-0.5 font-label text-[10px] shrink-0">
                            Free Pro zone 🏆
                          </span>
                        )}
                      </div>
                      <span className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                        {entry.department ? `${entry.department} · ` : ''}
                        {entry.institution} · Lv.{entry.level} {entry.levelTitle}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 sm:gap-5 shrink-0">
                    <div
                      title={`${entry.currentStreak}-day study streak`}
                      className="hidden sm:inline-flex items-center gap-1 font-mono text-xs text-amber-600 dark:text-amber-400 tabular-nums"
                    >
                      <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                        local_fire_department
                      </span>
                      <span>{entry.currentStreak}d</span>
                    </div>

                    <div className="text-right">
                      <span className="block font-mono text-sm sm:text-base font-bold text-light-on-surface dark:text-dark-on-surface tabular-nums">
                        {entry.weeklyXp.toLocaleString()} XP
                      </span>
                      <span className="block font-body text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        this week
                      </span>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </main>
  );
}
