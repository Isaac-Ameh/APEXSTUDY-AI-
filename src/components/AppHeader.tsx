import { AppView, UserAccount } from '../types';
import { ApexBrandLogo, APEXSTUDY_SUPPORT_WHATSAPP_URL } from './ApexBrandLogo';

interface AppHeaderProps {
  activeView: AppView;
  user: UserAccount;
  planName?: string;
  onNavigate: (view: AppView) => void;
  onOpenUpgrade?: () => void;
}

export function AppHeader({
  activeView,
  user,
  planName = 'Free',
  onNavigate,
  onOpenUpgrade,
}: AppHeaderProps) {
  const navBtnClass = (isCurrent: boolean) =>
    isCurrent
      ? 'rounded-full bg-light-surface-container dark:bg-dark-surface-container px-3 lg:px-4 py-1.5 font-label text-label-md lg:text-label-lg text-light-on-surface dark:text-dark-on-surface whitespace-nowrap shrink-0'
      : 'rounded-full px-3 lg:px-4 py-1.5 font-label text-label-md lg:text-label-lg text-light-on-surface-variant dark:text-dark-on-surface-variant transition-colors duration-state-change ease-state-change hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-low hover:text-light-on-surface dark:hover:text-dark-on-surface whitespace-nowrap shrink-0';

  const isFreePlan = planName.toLowerCase() === 'free';

  return (
    <header className="sticky top-0 z-30 w-full bg-light-surface dark:bg-dark-surface border-b border-light-outline-variant dark:border-dark-outline-variant">
      <div className="max-w-6xl mx-auto px-3 sm:px-4 md:px-6 h-14 md:h-16 flex items-center justify-between gap-2 sm:gap-3 md:gap-4">
        <div className="flex items-center gap-2 sm:gap-3 md:gap-5 lg:gap-8 min-w-0">
          <button
            type="button"
            onClick={() => onNavigate('home')}
            aria-label="ApexStudy AI Home"
            className="flex items-center min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary rounded-sm shrink-0"
          >
            <ApexBrandLogo size="sm" />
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
          </nav>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {onOpenUpgrade && (
            <button
              type="button"
              onClick={onOpenUpgrade}
              className={
                isFreePlan
                  ? 'inline-flex items-center justify-center gap-1 min-h-[34px] sm:min-h-[38px] px-2.5 sm:px-3.5 rounded-full bg-light-primary/10 dark:bg-dark-primary/20 text-light-primary dark:text-dark-primary hover:bg-light-primary/20 transition-colors font-label text-[12px] sm:text-label-md whitespace-nowrap shrink-0'
                  : 'inline-flex items-center justify-center gap-1 min-h-[34px] sm:min-h-[38px] px-2.5 sm:px-3 rounded-full border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container-low font-label text-[12px] sm:text-label-md whitespace-nowrap shrink-0'
              }
              title={isFreePlan ? 'Upgrade your ApexStudy plan' : `Current plan: ${planName}`}
            >
              <span className="material-symbols-outlined text-[15px] sm:text-[16px]" aria-hidden="true">
                {isFreePlan ? 'bolt' : 'workspace_premium'}
              </span>
              <span>{isFreePlan ? 'Upgrade' : planName}</span>
            </button>
          )}

          <a
            href={APEXSTUDY_SUPPORT_WHATSAPP_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="ApexStudy AI Support on WhatsApp"
            title="ApexStudy AI Support"
            className="hidden min-[400px]:inline-flex items-center justify-center gap-1.5 min-h-[34px] sm:min-h-[38px] w-8 sm:w-auto sm:px-2.5 lg:px-3 rounded-full border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-low hover:text-light-primary dark:hover:text-dark-primary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary shrink-0"
          >
            <span className="material-symbols-outlined text-[17px] sm:text-[18px]" aria-hidden="true">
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
            aria-label={`Account settings for ${user.fullName}`}
            title="Account & Plan Settings"
            className={
              activeView === 'settings'
                ? 'inline-flex items-center justify-center w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary ring-2 ring-light-primary dark:ring-dark-primary ring-offset-1 ring-offset-light-surface dark:ring-offset-dark-surface font-label text-xs sm:text-label-md shrink-0'
                : 'inline-flex items-center justify-center w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface font-label text-xs sm:text-label-md transition-colors duration-state-change ease-state-change hover:bg-light-surface-variant dark:hover:bg-dark-surface-variant focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary shrink-0'
            }
          >
            {user.initials}
          </button>
        </div>
      </div>
    </header>
  );
}
