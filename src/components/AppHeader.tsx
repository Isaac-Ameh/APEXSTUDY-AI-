import { AppView, UserAccount } from '../types';
import { ApexBrandLogo, APEXSTUDY_SUPPORT_WHATSAPP_URL } from './ApexBrandLogo';

interface AppHeaderProps {
  activeView: AppView;
  user: UserAccount;
  onNavigate: (view: AppView) => void;
}

export function AppHeader({ activeView, user, onNavigate }: AppHeaderProps) {
  const navBtnClass = (isCurrent: boolean) =>
    isCurrent
      ? 'rounded-full bg-light-surface-container dark:bg-dark-surface-container px-4 py-1.5 font-label text-label-lg text-light-on-surface dark:text-dark-on-surface whitespace-nowrap shrink-0'
      : 'rounded-full px-4 py-1.5 font-label text-label-lg text-light-on-surface-variant dark:text-dark-on-surface-variant transition-colors duration-state-change ease-state-change hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-low hover:text-light-on-surface dark:hover:text-dark-on-surface whitespace-nowrap shrink-0';

  return (
    <header className="sticky top-0 z-30 bg-light-surface dark:bg-dark-surface border-b border-light-outline-variant dark:border-dark-outline-variant">
      <div className="max-w-6xl mx-auto px-4 md:px-6 h-14 md:h-16 flex items-center justify-between gap-3 md:gap-6">
        <div className="flex items-center gap-4 md:gap-8 min-w-0">
          <button
            type="button"
            onClick={() => onNavigate('home')}
            aria-label="ApexStudy AI Home"
            className="flex items-center min-h-[44px] pr-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary rounded-sm shrink-0"
          >
            <ApexBrandLogo size="sm" />
          </button>

          <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-2">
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
              My Study Spaces
            </button>
            <button
              type="button"
              onClick={() => onNavigate('explore')}
              aria-current={activeView === 'explore' ? 'page' : undefined}
              className={navBtnClass(activeView === 'explore')}
            >
              Explore Courses
            </button>
          </nav>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <a
            href={APEXSTUDY_SUPPORT_WHATSAPP_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="ApexStudy AI Support on WhatsApp"
            title="ApexStudy AI Support"
            className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-2.5 md:px-3.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-low hover:text-light-primary dark:hover:text-dark-primary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              support_agent
            </span>
            <span className="hidden sm:inline font-label text-label-md whitespace-nowrap">
              Support
            </span>
          </a>

          <button
            type="button"
            onClick={() => onNavigate('settings')}
            aria-current={activeView === 'settings' ? 'page' : undefined}
            aria-label={`Account settings for ${user.fullName}`}
            className={
              activeView === 'settings'
                ? 'inline-flex items-center justify-center w-10 h-10 md:w-9 md:h-9 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary ring-2 ring-light-primary dark:ring-dark-primary ring-offset-2 ring-offset-light-surface dark:ring-offset-dark-surface font-label text-label-md'
                : 'inline-flex items-center justify-center w-10 h-10 md:w-9 md:h-9 rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface font-label text-label-md transition-colors duration-state-change ease-state-change hover:bg-light-surface-variant dark:hover:bg-dark-surface-variant focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary'
            }
          >
            {user.initials}
          </button>
        </div>
      </div>
    </header>
  );
}
