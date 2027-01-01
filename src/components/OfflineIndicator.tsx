import { useOnlineStatus } from '../hooks/usePWAInstall';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 md:bottom-5 left-4 z-50 flex items-center gap-2 rounded-full border border-amber-400/50 bg-amber-600 text-white px-3.5 py-2 shadow-lg font-label text-xs"
    >
      <span className="h-2 w-2 rounded-full bg-white animate-pulse shrink-0" aria-hidden="true" />
      <span>Offline Mode — Cached study spaces stay readable</span>
    </div>
  );
}
