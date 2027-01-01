import { useEffect, useRef, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';

/**
 * Monochrome PWA lifecycle banners:
 * 1. Automatic update detector after Vercel deploys ("New update ready · Refresh")
 * 2. Minimal offline connectivity notice when campus data drops
 */
export function PWAStatusBanners() {
  const [updateReady, setUpdateReady] = useState(false);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const updateSwRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    let registrationRef: ServiceWorkerRegistration | undefined;

    try {
      const updateSW = registerSW({
        immediate: true,
        onNeedRefresh() {
          setUpdateReady(true);
        },
        onRegisteredSW(_swUrl, registration) {
          registrationRef = registration;
        },
      });
      updateSwRef.current = updateSW;
    } catch {
      // Ignore in environments without Service Worker support
    }

    const checkForUpdate = () => {
      if (registrationRef && typeof registrationRef.update === 'function') {
        void registrationRef.update().catch(() => {});
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkForUpdate();
      }
    };

    window.addEventListener('focus', checkForUpdate);
    document.addEventListener('visibilitychange', handleVisibility);
    const interval = window.setInterval(checkForUpdate, 30 * 60 * 1000);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('focus', checkForUpdate);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.clearInterval(interval);
    };
  }, []);

  if (!updateReady && isOnline) return null;

  return (
    <div className="fixed bottom-[max(4.75rem,calc(env(safe-area-inset-bottom)+4.25rem))] md:bottom-5 left-1/2 -translate-x-1/2 z-[75] flex flex-col items-center gap-2 px-3 w-full max-w-md pointer-events-none">
      {updateReady && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-auto w-full sm:w-auto flex items-center justify-between gap-3 rounded-full bg-[#09090B] dark:bg-white text-white dark:text-[#09090B] border border-white/15 dark:border-zinc-200 shadow-xl px-4 py-2"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="material-symbols-outlined text-[18px] shrink-0" aria-hidden="true">
              system_update
            </span>
            <span className="font-label text-xs sm:text-[13px] font-medium truncate">
              New ApexStudy update ready
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (updateSwRef.current) {
                  void updateSwRef.current(true);
                } else {
                  window.location.reload();
                }
              }}
              className="min-h-[32px] px-3 rounded-full bg-white text-[#09090B] dark:bg-[#09090B] dark:text-white font-label text-xs font-semibold hover:opacity-90 transition-opacity"
            >
              Refresh
            </button>
            <button
              type="button"
              onClick={() => setUpdateReady(false)}
              aria-label="Dismiss update notification"
              className="w-7 h-7 rounded-full inline-flex items-center justify-center opacity-70 hover:opacity-100 transition-opacity"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                close
              </span>
            </button>
          </div>
        </div>
      )}

      {!isOnline && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-auto inline-flex items-center gap-2 rounded-full bg-[#09090B] dark:bg-[#18181B] text-white border border-white/15 shadow-lg px-3.5 py-1.5"
        >
          <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse shrink-0" aria-hidden="true" />
          <span className="font-label text-xs font-medium">
            Offline mode · Viewing cached study data
          </span>
        </div>
      )}
    </div>
  );
}
