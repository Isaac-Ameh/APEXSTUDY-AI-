import { useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';

const DISMISS_KEY = 'apex_pwa_banner_dismissed_v1';

interface PWAInstallPromptProps {
  variant?: 'banner' | 'card';
}

export function PWAInstallPrompt({ variant = 'banner' }: PWAInstallPromptProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [dismissed, setDismissed] = useState(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(DISMISS_KEY) === '1';
    } catch {
      return false;
    }
  });

  if (isInstalled) {
    if (variant === 'card') {
      return (
        <div className="rounded-md border border-emerald-500/30 bg-emerald-500/8 px-4 py-3 flex items-center gap-3">
          <span className="material-symbols-outlined text-[20px] text-emerald-600 dark:text-emerald-400">
            install_mobile
          </span>
          <div className="min-w-0">
            <p className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
              ApexStudy AI app is installed
            </p>
            <p className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
              You’re running in full-screen standalone mode for faster offline-friendly studying.
            </p>
          </div>
        </div>
      );
    }
    return null;
  }

  // On Home banner, hide if dismissed or if browser doesn't expose install prompt and isn't iOS
  if (variant === 'banner' && (dismissed || (!isInstallable && !isIOS))) {
    return null;
  }

  // On Settings card, show actionable install button OR clean manual browser guidance if prompt hasn't fired yet
  const handleDismissBanner = () => {
    setDismissed(true);
    try {
      window.localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // Ignore storage errors
    }
  };

  return (
    <>
      <div
        className={`rounded-md border border-light-primary/25 dark:border-dark-primary/30 bg-white dark:bg-[#0E0E10] ${
          variant === 'banner' ? 'px-4 py-3' : 'p-4 sm:p-5'
        } flex flex-col sm:flex-row sm:items-center justify-between gap-3`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-10 h-10 rounded-md bg-light-primary/10 dark:bg-dark-primary/15 text-light-primary dark:text-dark-primary inline-flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-[21px]" aria-hidden="true">
              install_mobile
            </span>
          </span>
          <div className="min-w-0">
            <p className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
              Install ApexStudy AI on your home screen
            </p>
            <p className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Launch in 1 tap like a native app, save mobile data, and review cached notes even when campus network dips.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isInstallable ? (
            <button
              type="button"
              onClick={() => void install()}
              className="min-h-[38px] inline-flex items-center gap-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-4 py-1.5 font-label text-xs sm:text-label-sm hover:opacity-95 transition-opacity whitespace-nowrap"
            >
              <span className="material-symbols-outlined text-[16px]">download</span>
              <span>Install App</span>
            </button>
          ) : isIOS ? (
            <button
              type="button"
              onClick={() => setShowIOSGuide(true)}
              className="min-h-[38px] inline-flex items-center gap-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-4 py-1.5 font-label text-xs sm:text-label-sm hover:opacity-95 transition-opacity whitespace-nowrap"
            >
              <span className="material-symbols-outlined text-[16px]">ios_share</span>
              <span>Add to iPhone</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setShowIOSGuide(true)}
              className="min-h-[38px] inline-flex items-center gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-3.5 py-1.5 font-label text-xs text-light-on-surface dark:text-dark-on-surface hover:border-light-primary transition-colors whitespace-nowrap"
            >
              <span>How to install</span>
            </button>
          )}

          {variant === 'banner' && (
            <button
              type="button"
              onClick={handleDismissBanner}
              aria-label="Dismiss install prompt"
              className="w-8 h-8 rounded-full inline-flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
            >
              <span className="material-symbols-outlined text-[17px]">close</span>
            </button>
          )}
        </div>
      </div>

      {showIOSGuide && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowIOSGuide(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            className="w-full max-w-sm rounded-md border border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-[#0E0E10] p-6 shadow-xl flex flex-col gap-4"
          >
            <div className="flex items-start justify-between gap-2">
              <h3 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">
                {isIOS ? 'Install on iPhone or iPad' : 'Install ApexStudy AI'}
              </h3>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                aria-label="Close install instructions"
                className="w-8 h-8 rounded-full inline-flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            {isIOS ? (
              <ol className="flex flex-col gap-2.5 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant list-decimal pl-5">
                <li>
                  Tap the <strong className="text-light-on-surface dark:text-dark-on-surface">Share</strong> icon in Safari’s bottom toolbar.
                </li>
                <li>
                  Scroll down and tap{' '}
                  <strong className="text-light-on-surface dark:text-dark-on-surface">
                    Add to Home Screen
                  </strong>
                  .
                </li>
                <li>
                  Tap <strong className="text-light-on-surface dark:text-dark-on-surface">Add</strong> to launch ApexStudy AI like a native app.
                </li>
              </ol>
            ) : (
              <ol className="flex flex-col gap-2.5 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant list-decimal pl-5">
                <li>
                  Open your browser menu (<strong className="text-light-on-surface dark:text-dark-on-surface">⋮</strong> in Chrome/Edge).
                </li>
                <li>
                  Select <strong className="text-light-on-surface dark:text-dark-on-surface">Install app</strong> or{' '}
                  <strong className="text-light-on-surface dark:text-dark-on-surface">Add to Home screen</strong>.
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="min-h-[42px] w-full rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-md"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}
