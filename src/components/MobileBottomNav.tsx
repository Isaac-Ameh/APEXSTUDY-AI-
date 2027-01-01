import { AppView } from '../types';

interface MobileBottomNavProps {
  activeView: AppView;
  onNavigate: (view: AppView) => void;
}

export function MobileBottomNav({ activeView, onNavigate }: MobileBottomNavProps) {
  const itemClass = (isActive: boolean) =>
    isActive
      ? 'flex flex-col items-center justify-center gap-0.5 text-light-primary dark:text-dark-primary min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary'
      : 'flex flex-col items-center justify-center gap-0.5 text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary';

  const pillClass = (isActive: boolean) =>
    isActive
      ? 'px-3.5 py-0.5 rounded-full bg-light-primary/12 dark:bg-dark-primary/18 inline-flex items-center justify-center transition-colors'
      : 'px-3.5 py-0.5 rounded-full inline-flex items-center justify-center transition-colors';

  const iconStyle = (isActive: boolean) =>
    isActive ? ({ fontVariationSettings: "'FILL' 1" } as const) : undefined;

  return (
    <nav
      aria-label="Mobile primary navigation"
      className="md:hidden fixed bottom-0 inset-x-0 z-30 pb-[env(safe-area-inset-bottom)] bg-white/95 dark:bg-black/95 backdrop-blur-md border-t border-light-outline-variant/85 dark:border-dark-outline-variant/85"
    >
      <div className="grid grid-cols-5 h-16">
        <button
          type="button"
          onClick={() => onNavigate('home')}
          aria-current={activeView === 'home' ? 'page' : undefined}
          className={itemClass(activeView === 'home')}
        >
          <span className={pillClass(activeView === 'home')}>
            <span
              className="material-symbols-outlined text-[21px]"
              style={iconStyle(activeView === 'home')}
              aria-hidden="true"
            >
              home
            </span>
          </span>
          <span className="font-label text-[11px]">Home</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('workspaces')}
          aria-current={activeView === 'workspaces' ? 'page' : undefined}
          className={itemClass(activeView === 'workspaces')}
        >
          <span className={pillClass(activeView === 'workspaces')}>
            <span
              className="material-symbols-outlined text-[21px]"
              style={iconStyle(activeView === 'workspaces')}
              aria-hidden="true"
            >
              folder_open
            </span>
          </span>
          <span className="font-label text-[11px]">Spaces</span>
        </button>

        <button
          type="button"
          data-tour="nav-rankings"
          onClick={() => onNavigate('leaderboard')}
          aria-current={activeView === 'leaderboard' ? 'page' : undefined}
          className={itemClass(activeView === 'leaderboard')}
        >
          <span className={pillClass(activeView === 'leaderboard')}>
            <span
              className="material-symbols-outlined text-[21px]"
              style={iconStyle(activeView === 'leaderboard')}
              aria-hidden="true"
            >
              emoji_events
            </span>
          </span>
          <span className="font-label text-[11px]">Ranks</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('explore')}
          aria-current={activeView === 'explore' ? 'page' : undefined}
          className={itemClass(activeView === 'explore')}
        >
          <span className={pillClass(activeView === 'explore')}>
            <span
              className="material-symbols-outlined text-[21px]"
              style={iconStyle(activeView === 'explore')}
              aria-hidden="true"
            >
              explore
            </span>
          </span>
          <span className="font-label text-[11px]">Explore</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('settings')}
          aria-current={activeView === 'settings' ? 'page' : undefined}
          className={itemClass(activeView === 'settings')}
        >
          <span className={pillClass(activeView === 'settings')}>
            <span
              className="material-symbols-outlined text-[21px]"
              style={iconStyle(activeView === 'settings')}
              aria-hidden="true"
            >
              settings
            </span>
          </span>
          <span className="font-label text-[11px]">Settings</span>
        </button>
      </div>
    </nav>
  );
}
