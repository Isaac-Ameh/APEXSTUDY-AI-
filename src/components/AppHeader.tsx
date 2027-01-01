import { AppView, StudentNotification, StudyHabitProfile, UserAccount } from '../types';
import { ApexBrandLogo, APEXSTUDY_SUPPORT_WHATSAPP_URL } from './ApexBrandLogo';
import { ExpressiveAvatar } from './ExpressiveAvatar';
import { NotificationBellMenu } from './NotificationBellMenu';
import { resolveStudentIdentity } from '../lib/studentIdentity';

interface AppHeaderProps {
  activeView: AppView;
  user: UserAccount;
  habitProfile?: StudyHabitProfile | null;
  planName?: string;
  streakCount?: number;
  studiedToday?: boolean;
  notifications?: StudentNotification[];
  unreadNotificationsCount?: number;
  onMarkNotificationRead?: (notificationId: string) => void;
  onMarkAllNotificationsRead?: () => void;
  onReplayTour?: () => void;
  onToggleTheme?: () => void;
  onNavigate: (view: AppView) => void;
  onOpenUpgrade?: () => void;
}

export function AppHeader({
  activeView,
  user,
  habitProfile,
  planName = 'Free',
  streakCount = 0,
  studiedToday = false,
  notifications = [],
  unreadNotificationsCount = 0,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onReplayTour,
  onToggleTheme,
  onNavigate,
  onOpenUpgrade,
}: AppHeaderProps) {
  const navBtnClass = (isCurrent: boolean) =>
    isCurrent
      ? 'rounded-full bg-light-primary/10 dark:bg-dark-primary/15 px-3.5 lg:px-4 py-1.5 font-label text-label-md lg:text-label-lg text-light-primary dark:text-dark-primary whitespace-nowrap shrink-0'
      : 'rounded-full px-3.5 lg:px-4 py-1.5 font-label text-label-md lg:text-label-lg text-light-on-surface-variant dark:text-dark-on-surface-variant transition-colors duration-state-change ease-state-change hover:bg-light-surface-container dark:hover:bg-dark-surface-container hover:text-light-on-surface dark:hover:text-dark-on-surface whitespace-nowrap shrink-0';

  const isFreePlan = planName.toLowerCase() === 'free';
  const isDark = user.settings.theme === 'dark';
  const identity = resolveStudentIdentity(user);

  return (
    <header className="sticky top-0 z-30 w-full bg-white/95 dark:bg-black/95 backdrop-blur-md border-b border-light-outline-variant/85 dark:border-dark-outline-variant/85">
      <div className="max-w-6xl mx-auto px-3 sm:px-4 md:px-6 h-14 md:h-16 flex items-center justify-between gap-2 sm:gap-3 md:gap-4">
        <div className="flex items-center gap-2 sm:gap-3 md:gap-5 lg:gap-8 min-w-0">
          <button
            type="button"
            onClick={() => onNavigate('home')}
            aria-label="ApexStudy AI Home"
            className="flex items-center min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary rounded-sm shrink-0"
          >
            <ApexBrandLogo size="sm" compactMobile />
          </button>

          <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-1 lg:gap-1.5 min-w-0">
            <button
              type="button"
              onClick={() => onNavigate('home')}
              aria-current={activeView === 'home' ? 'page' : undefined}
              className={navBtnClass(activeView === 'home')}
            >
              Home
            </button>
            <button
              type="button"
              onClick={() => onNavigate('workspaces')}
              aria-current={activeView === 'workspaces' ? 'page' : undefined}
              className={navBtnClass(activeView === 'workspaces')}
            >
              <span className="lg:hidden">Study Spaces</span>
              <span className="hidden lg:inline">My Study Spaces</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('explore')}
              aria-current={activeView === 'explore' ? 'page' : undefined}
              className={navBtnClass(activeView === 'explore')}
            >
              <span className="lg:hidden">Explore</span>
              <span className="hidden lg:inline">Explore Courses</span>
            </button>
            <button
              type="button"
              data-tour="nav-rankings"
              onClick={() => onNavigate('leaderboard')}
              aria-current={activeView === 'leaderboard' ? 'page' : undefined}
              className={navBtnClass(activeView === 'leaderboard')}
            >
              <span className="lg:hidden">Ranks</span>
              <span className="hidden lg:inline">Rankings</span>
            </button>
          </nav>
        </div>

        <div className="flex items-center gap-1 min-[360px]:gap-1.5 sm:gap-2 shrink-0">
          {/* Compact Live Streak Counter */}
          <button
            type="button"
            onClick={() => onNavigate('home')}
            title={
              streakCount > 0
                ? `${streakCount}-day study streak${studiedToday ? ' (protected today)' : ' — study today to keep it alive'}`
                : 'Start your study streak today'
            }
            aria-label={`Study streak: ${streakCount} days`}
            className={`inline-flex items-center gap-1 min-h-[32px] sm:min-h-[36px] px-2 sm:px-2.5 rounded-full border font-mono text-xs font-semibold tabular-nums transition-colors shrink-0 ${
              studiedToday && streakCount > 0
                ? 'border-amber-400/50 bg-amber-500/12 text-amber-700 dark:text-amber-300'
                : streakCount > 0
                  ? 'border-amber-500/35 bg-amber-50/70 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300'
                  : 'border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container'
            }`}
          >
            <span
              className={`material-symbols-outlined text-[15px] sm:text-[16px] ${
                streakCount > 0
                  ? 'text-amber-500 dark:text-amber-400'
                  : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
              }`}
              style={
                studiedToday && streakCount > 0
                  ? ({ fontVariationSettings: "'FILL' 1" } as const)
                  : undefined
              }
              aria-hidden="true"
            >
              local_fire_department
            </span>
            <span>{streakCount}</span>
          </button>

          {onOpenUpgrade && (
            <button
              type="button"
              onClick={onOpenUpgrade}
              className={
                isFreePlan
                  ? 'inline-flex items-center justify-center gap-1 min-h-[32px] sm:min-h-[36px] px-2 min-[380px]:px-2.5 sm:px-3.5 rounded-full bg-black text-white dark:bg-white dark:text-black hover:opacity-90 transition-opacity font-label text-[11px] sm:text-label-md whitespace-nowrap shrink-0'
                  : 'inline-flex items-center justify-center gap-1 min-h-[32px] sm:min-h-[36px] px-2 min-[380px]:px-2.5 sm:px-3 rounded-full border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container font-label text-[11px] sm:text-label-md whitespace-nowrap shrink-0'
              }
              title={isFreePlan ? 'Upgrade your ApexStudy plan' : `Current plan: ${planName}`}
            >
              <span className="material-symbols-outlined text-[15px] sm:text-[16px]" aria-hidden="true">
                {isFreePlan ? 'bolt' : 'workspace_premium'}
              </span>
              <span className="hidden min-[380px]:inline">{isFreePlan ? 'Upgrade' : planName}</span>
            </button>
          )}

          {onMarkNotificationRead && onMarkAllNotificationsRead && (
            <NotificationBellMenu
              notifications={notifications}
              unreadCount={unreadNotificationsCount}
              onMarkRead={onMarkNotificationRead}
              onMarkAllRead={onMarkAllNotificationsRead}
              onNavigate={onNavigate}
              onReplayTour={onReplayTour}
            />
          )}

          {onToggleTheme && (
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="inline-flex items-center justify-center w-8 h-8 sm:w-9 sm:h-9 rounded-full border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container hover:text-light-primary dark:hover:text-dark-primary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary shrink-0"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                {isDark ? 'light_mode' : 'dark_mode'}
              </span>
            </button>
          )}

          <a
            href={APEXSTUDY_SUPPORT_WHATSAPP_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="ApexStudy AI Support on WhatsApp"
            title="ApexStudy AI Support"
            className="hidden sm:inline-flex items-center justify-center gap-1.5 w-9 h-9 lg:w-auto lg:px-3 rounded-full border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container hover:text-light-primary dark:hover:text-dark-primary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary shrink-0"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              support_agent
            </span>
            <span className="hidden lg:inline font-label text-label-md whitespace-nowrap">
              Support
            </span>
          </a>

          <button
            type="button"
            onClick={() => onNavigate('settings')}
            aria-current={activeView === 'settings' ? 'page' : undefined}
            aria-label={`Profile and settings for ${user.fullName}`}
            title={`${user.fullName} · Profile & Settings`}
            className={`inline-flex items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary shrink-0 ${
              activeView === 'settings'
                ? 'ring-2 ring-light-primary dark:ring-dark-primary ring-offset-2 ring-offset-white dark:ring-offset-black'
                : ''
            }`}
          >
            <ExpressiveAvatar
              fullName={user.fullName}
              initials={user.initials}
              config={identity.avatarConfig}
              habitProfile={habitProfile}
              size="sm"
              interactive
            />
          </button>
        </div>
      </div>
    </header>
  );
}
