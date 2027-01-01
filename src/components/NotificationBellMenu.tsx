import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { AppView, StudentNotification } from '../types';

interface NotificationBellMenuProps {
  notifications: StudentNotification[];
  unreadCount: number;
  onMarkRead: (notificationId: string) => void;
  onMarkAllRead: () => void;
  onNavigate: (view: AppView) => void;
  onReplayTour?: () => void;
}

function formatNotifTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.max(0, Math.floor(diffMs / 60000));
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

export function NotificationBellMenu({
  notifications,
  unreadCount,
  onMarkRead,
  onMarkAllRead,
  onNavigate,
  onReplayTour,
}: NotificationBellMenuProps) {
  const [open, setOpen] = useState(false);
  const [browserPermission, setBrowserPermission] = useState<
    'default' | 'granted' | 'denied' | 'unsupported'
  >(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return window.Notification.permission;
  });
  const containerRef = useRef<HTMLDivElement>(null);
  const prefersReducedMotion = useReducedMotion();

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  const enableBrowserAlerts = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setBrowserPermission('unsupported');
      return;
    }
    try {
      const result = await window.Notification.requestPermission();
      setBrowserPermission(result);
      if (result === 'granted') {
        new window.Notification('🦉 ApexStudy AI Alerts On!', {
          body: 'We will remind you right where you stopped studying and cheer you on when your rank climbs 🔥',
          icon: '/pwa-192x192.png',
        });
      }
    } catch {
      setBrowserPermission('denied');
    }
  };

  return (
    <div ref={containerRef} className="relative shrink-0" data-tour="notifications-bell">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={unreadCount > 0 ? `Notifications (${unreadCount} unread)` : 'Notifications'}
        aria-expanded={open}
        title="Notifications"
        className="relative inline-flex items-center justify-center w-8 h-8 sm:w-9 sm:h-9 rounded-full border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-black text-zinc-900 dark:text-white hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black dark:focus-visible:ring-white"
      >
        <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
          {unreadCount > 0 ? 'notifications_active' : 'notifications'}
        </span>
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-black text-white dark:bg-white dark:text-black font-mono text-[10px] font-bold inline-flex items-center justify-center tabular-nums ring-2 ring-white dark:ring-black">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, y: 8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReducedMotion ? undefined : { opacity: 0, y: 6, scale: 0.98 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="fixed inset-x-3 top-16 sm:inset-x-auto sm:absolute sm:right-0 sm:top-12 z-50 sm:w-[376px] max-w-[calc(100vw-24px)] rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-black text-black dark:text-white shadow-2xl overflow-hidden flex flex-col max-h-[78dvh]"
          >
            {/* Pure White & Pure Black Header */}
            <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 bg-white dark:bg-black flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-headline text-sm font-bold text-black dark:text-white">
                  Notifications
                </span>
                {unreadCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-black text-white dark:bg-white dark:text-black font-mono text-[11px] font-semibold tabular-nums">
                    {unreadCount} new
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={onMarkAllRead}
                    className="min-h-[32px] px-2 font-label text-xs text-black dark:text-white hover:underline underline-offset-2"
                  >
                    Mark all read
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close notifications"
                  className="w-8 h-8 rounded-full inline-flex items-center justify-center text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900 hover:text-black dark:hover:text-white transition-colors"
                >
                  <span className="material-symbols-outlined text-[17px]">close</span>
                </button>
              </div>
            </div>

            {/* Browser Alerts Banner (Strict Pure Black & White) */}
            {browserPermission === 'default' && (
              <div className="px-4 py-2.5 bg-zinc-50 dark:bg-zinc-950 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-3">
                <span className="font-body text-xs text-zinc-800 dark:text-zinc-200 leading-snug">
                  Turn on browser alerts for rank &amp; streak reminders 🔔
                </span>
                <button
                  type="button"
                  onClick={() => void enableBrowserAlerts()}
                  className="min-h-[34px] px-3 py-1 rounded-full bg-black text-white dark:bg-white dark:text-black font-label text-[11px] font-semibold whitespace-nowrap shrink-0 hover:opacity-90 transition-opacity"
                >
                  Turn on
                </button>
              </div>
            )}

            {/* Notifications Feed */}
            <div className="overflow-y-auto divide-y divide-zinc-200 dark:divide-zinc-800">
              {notifications.length === 0 ? (
                <div className="p-6 text-center flex flex-col items-center gap-1.5 bg-white dark:bg-black">
                  <span className="text-2xl" aria-hidden="true">🎉</span>
                  <p className="font-label text-sm text-black dark:text-white">
                    You are all caught up!
                  </p>
                  <p className="font-body text-xs text-zinc-600 dark:text-zinc-400">
                    We will let you know when your school rank moves or when you win Free Pro.
                  </p>
                </div>
              ) : (
                notifications.map((notif) => (
                  <div
                    key={notif.id}
                    className={`px-4 py-3.5 flex items-start gap-3 transition-colors ${
                      notif.read
                        ? 'bg-white dark:bg-black'
                        : 'bg-zinc-50 dark:bg-zinc-950'
                    }`}
                  >
                    <span
                      className="w-9 h-9 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 inline-flex items-center justify-center text-lg shrink-0"
                      aria-hidden="true"
                    >
                      {notif.emoji || '🔔'}
                    </span>
                    <div className="min-w-0 flex-1 flex flex-col gap-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-1.5 min-w-0">
                          {!notif.read && (
                            <span
                              className="mt-1.5 w-1.5 h-1.5 rounded-full bg-black dark:bg-white shrink-0"
                              aria-label="Unread"
                            />
                          )}
                          <p className="font-label text-xs sm:text-sm font-semibold text-black dark:text-white leading-snug break-words">
                            {notif.title}
                          </p>
                        </div>
                        <span className="font-mono text-[10px] text-zinc-500 dark:text-zinc-400 whitespace-nowrap shrink-0">
                          {formatNotifTime(notif.createdAt)}
                        </span>
                      </div>
                      <p className="font-body text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed break-words">
                        {notif.body}
                      </p>
                      <div className="flex flex-wrap items-center gap-3 pt-1">
                        {notif.actionView && (
                          <button
                            type="button"
                            onClick={() => {
                              if (!notif.read) onMarkRead(notif.id);
                              setOpen(false);
                              onNavigate(notif.actionView!);
                            }}
                            className="min-h-[30px] inline-flex items-center font-label text-xs font-semibold text-black dark:text-white underline underline-offset-4 hover:opacity-80"
                          >
                            {notif.actionLabel || 'Open'} →
                          </button>
                        )}
                        {!notif.read && (
                          <button
                            type="button"
                            onClick={() => onMarkRead(notif.id)}
                            className="min-h-[30px] inline-flex items-center font-body text-[11px] text-zinc-500 dark:text-zinc-400 hover:text-black dark:hover:text-white"
                          >
                            Mark read
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            {onReplayTour && (
              <div className="px-4 py-2.5 border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 flex items-center justify-between gap-2">
                <span className="font-body text-[11px] text-zinc-600 dark:text-zinc-400">
                  Need a quick refresher?
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onReplayTour();
                  }}
                  className="min-h-[32px] px-2 font-label text-xs font-semibold text-black dark:text-white hover:underline underline-offset-2 whitespace-nowrap"
                >
                  Replay App Tour
                </button>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
