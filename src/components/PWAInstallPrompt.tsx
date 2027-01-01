import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { ApexOwlAvatar } from './ApexOwlAvatar';

const SNOOZE_STORAGE_KEY = 'apex_pwa_install_snooze_until_v2';
const SNOOZE_DURATION_MS = 3 * 24 * 60 * 60 * 1000; // Gentle reminder again after 3 days if still not installed

export function isPWAInstallSnoozed(): boolean {
  try {
    const raw = window.localStorage.getItem(SNOOZE_STORAGE_KEY);
    if (!raw) return false;
    const until = Number(raw);
    return Number.isFinite(until) && Date.now() < until;
  } catch {
    return false;
  }
}

export function snoozePWAInstallPrompt(days = 3): void {
  try {
    const until = Date.now() + days * 24 * 60 * 60 * 1000;
    window.localStorage.setItem(SNOOZE_STORAGE_KEY, String(until));
  } catch {
    // Ignore storage restrictions
  }
}

interface PWAInstallPromptProps {
  variant?: 'banner' | 'card' | 'modal' | 'onboarding';
  open?: boolean;
  onClose?: () => void;
}

function PhoneInstallSteps({ platform }: { platform: 'ios' | 'android' }) {
  if (platform === 'ios') {
    return (
      <ol className="flex flex-col gap-2.5 text-left">
        <li className="flex items-start gap-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111115] p-3">
          <span className="w-7 h-7 rounded-lg bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 inline-flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              ios_share
            </span>
          </span>
          <div className="min-w-0">
            <p className="font-label text-xs font-bold text-zinc-950 dark:text-white">
              1. Tap the Share button in Safari
            </p>
            <p className="font-body text-[11.5px] text-zinc-600 dark:text-zinc-400 mt-0.5">
              Look for the square-with-arrow icon at the bottom bar of your iPhone screen.
            </p>
          </div>
        </li>
        <li className="flex items-start gap-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111115] p-3">
          <span className="w-7 h-7 rounded-lg bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 inline-flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              add_box
            </span>
          </span>
          <div className="min-w-0">
            <p className="font-label text-xs font-bold text-zinc-950 dark:text-white">
              2. Scroll down &amp; tap &ldquo;Add to Home Screen&rdquo;
            </p>
            <p className="font-body text-[11.5px] text-zinc-600 dark:text-zinc-400 mt-0.5">
              You will see the black ApexStudy icon ready to be pinned.
            </p>
          </div>
        </li>
        <li className="flex items-start gap-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111115] p-3">
          <span className="w-7 h-7 rounded-lg bg-amber-500 text-zinc-950 inline-flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              check_circle
            </span>
          </span>
          <div className="min-w-0">
            <p className="font-label text-xs font-bold text-zinc-950 dark:text-white">
              3. Tap &ldquo;Add&rdquo; at the top right
            </p>
            <p className="font-body text-[11.5px] text-zinc-600 dark:text-zinc-400 mt-0.5">
              Done! Launch ApexStudy straight from your iPhone home screen anytime.
            </p>
          </div>
        </li>
      </ol>
    );
  }

  return (
    <ol className="flex flex-col gap-2.5 text-left">
      <li className="flex items-start gap-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111115] p-3">
        <span className="w-7 h-7 rounded-lg bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 inline-flex items-center justify-center shrink-0">
          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
            more_vert
          </span>
        </span>
        <div className="min-w-0">
          <p className="font-label text-xs font-bold text-zinc-950 dark:text-white">
            1. Open your Chrome menu (⋮)
          </p>
          <p className="font-body text-[11.5px] text-zinc-600 dark:text-zinc-400 mt-0.5">
            Tap the three dots at the top-right corner of Chrome on your Android phone.
          </p>
        </div>
      </li>
      <li className="flex items-start gap-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111115] p-3">
        <span className="w-7 h-7 rounded-lg bg-amber-500 text-zinc-950 inline-flex items-center justify-center shrink-0">
          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
            install_mobile
          </span>
        </span>
        <div className="min-w-0">
          <p className="font-label text-xs font-bold text-zinc-950 dark:text-white">
            2. Tap &ldquo;Install app&rdquo; or &ldquo;Add to Home screen&rdquo;
          </p>
          <p className="font-body text-[11.5px] text-zinc-600 dark:text-zinc-400 mt-0.5">
            Confirm Install — the ApexStudy icon drops right onto your phone home screen.
          </p>
        </div>
      </li>
    </ol>
  );
}

export function PWAInstallPrompt({
  variant = 'banner',
  open = true,
  onClose,
}: PWAInstallPromptProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const prefersReducedMotion = useReducedMotion();
  const [dismissed, setDismissed] = useState(() => isPWAInstallSnoozed());
  const [showGuideInline, setShowGuideInline] = useState(false);
  const [selectedPlatform, setSelectedPlatform] = useState<'ios' | 'android'>(() =>
    isIOS ? 'ios' : 'android'
  );
  const [justInstalled, setJustInstalled] = useState(false);

  useEffect(() => {
    setSelectedPlatform(isIOS ? 'ios' : 'android');
  }, [isIOS]);

  const handleDismiss = () => {
    setDismissed(true);
    snoozePWAInstallPrompt(Math.round(SNOOZE_DURATION_MS / (24 * 60 * 60 * 1000)));
    onClose?.();
  };

  const handleInstallClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (accepted) {
        setJustInstalled(true);
        window.setTimeout(() => onClose?.(), 1200);
      }
      return;
    }
    setShowGuideInline(true);
  };

  // Post-tour Phone Install Guide Modal
  if (variant === 'modal') {
    if (isInstalled) return null;

    return (
      <AnimatePresence>
        {open && (
          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={prefersReducedMotion ? undefined : { opacity: 0 }}
            className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-3 sm:p-5 bg-black/65 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pwa-modal-title"
          >
            <motion.div
              initial={prefersReducedMotion ? false : { opacity: 0, y: 24, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={prefersReducedMotion ? undefined : { opacity: 0, y: 16, scale: 0.97 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="w-full max-w-md rounded-3xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] text-zinc-950 dark:text-white shadow-2xl overflow-hidden max-h-[90dvh] flex flex-col"
            >
              {/* Top Obsidian Header with Owl */}
              <div className="bg-zinc-950 dark:bg-black px-5 pt-5 pb-4 border-b border-zinc-800 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <ApexOwlAvatar mood={justInstalled ? 'celebrating' : 'curious'} size="sm" />
                  <div className="min-w-0">
                    <p className="font-label text-[10.5px] font-bold uppercase tracking-[0.09em] text-amber-400">
                      10-SECOND PHONE SETUP
                    </p>
                    <h2 id="pwa-modal-title" className="font-headline text-base sm:text-lg font-bold text-white leading-tight">
                      {justInstalled ? 'ApexStudy installed! 🎉' : 'Put ApexStudy on your phone'}
                    </h2>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleDismiss}
                  aria-label="Close install guide"
                  className="w-8 h-8 rounded-full inline-flex items-center justify-center text-zinc-400 hover:bg-zinc-800 hover:text-white transition-colors shrink-0"
                >
                  <span className="material-symbols-outlined text-[18px]">close</span>
                </button>
              </div>

              <div className="p-5 overflow-y-auto flex flex-col gap-4">
                {isInstallable && (
                  <button
                    type="button"
                    onClick={() => void handleInstallClick()}
                    className="w-full min-h-[48px] px-5 rounded-full bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 font-label text-sm font-bold inline-flex items-center justify-center gap-2 hover:opacity-90 transition-opacity shadow-sm"
                  >
                    <span className="material-symbols-outlined text-[19px]" aria-hidden="true">
                      download
                    </span>
                    <span>Install ApexStudy App Now</span>
                  </button>
                )}

                {/* iPhone / Android Switcher */}
                <div className="flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-label text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                      {isInstallable ? 'Or follow phone steps:' : 'Quick phone guide:'}
                    </span>
                    <div className="inline-flex rounded-full border border-zinc-200 dark:border-zinc-800 p-0.5 bg-zinc-100 dark:bg-zinc-900">
                      <button
                        type="button"
                        onClick={() => setSelectedPlatform('android')}
                        className={`px-3 py-1 rounded-full font-label text-[11px] font-semibold transition-colors ${
                          selectedPlatform === 'android'
                            ? 'bg-zinc-950 dark:bg-white text-white dark:text-zinc-950'
                            : 'text-zinc-600 dark:text-zinc-400'
                        }`}
                      >
                        Android
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedPlatform('ios')}
                        className={`px-3 py-1 rounded-full font-label text-[11px] font-semibold transition-colors ${
                          selectedPlatform === 'ios'
                            ? 'bg-zinc-950 dark:bg-white text-white dark:text-zinc-950'
                            : 'text-zinc-600 dark:text-zinc-400'
                        }`}
                      >
                        iPhone
                      </button>
                    </div>
                  </div>

                  <PhoneInstallSteps platform={selectedPlatform} />
                </div>

                <div className="flex items-center justify-between gap-3 pt-1">
                  <button
                    type="button"
                    onClick={handleDismiss}
                    className="w-full min-h-[42px] px-4 rounded-full border border-zinc-200 dark:border-zinc-800 font-label text-xs font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors"
                  >
                    {justInstalled ? 'Awesome, continue' : 'Maybe later'}
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    );
  }

  // Subtle Optional Card inside Onboarding Step 6
  if (variant === 'onboarding') {
    if (isInstalled) return null;

    return (
      <div className="rounded-2xl border border-amber-500/30 dark:border-amber-400/25 bg-amber-500/[0.05] dark:bg-amber-400/[0.06] p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/pwa-192x192.png"
              alt="ApexStudy AI app icon"
              className="w-11 h-11 rounded-xl ring-1 ring-black/10 dark:ring-white/15 shrink-0"
            />
            <div className="min-w-0">
              <p className="font-headline text-sm font-bold text-light-on-surface dark:text-dark-on-surface">
                Add ApexStudy to your phone (optional)
              </p>
              <p className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
                {isInstallable
                  ? 'Install in one tap for faster study sessions & reminders.'
                  : 'Pin the app icon to your home screen in 10 seconds.'}
              </p>
            </div>
          </div>
          {isInstallable ? (
            <button
              type="button"
              onClick={() => void handleInstallClick()}
              className="min-h-[38px] px-3.5 rounded-full bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 font-label text-xs font-semibold whitespace-nowrap shrink-0 hover:opacity-90 transition-opacity"
            >
              Install
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setShowGuideInline((v) => !v)}
              className="min-h-[38px] px-3.5 rounded-full border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-950 dark:text-white font-label text-xs font-semibold whitespace-nowrap shrink-0 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
            >
              {showGuideInline ? 'Hide steps' : 'How to add'}
            </button>
          )}
        </div>

        {showGuideInline && !isInstallable && (
          <div className="pt-1 flex flex-col gap-2.5">
            <div className="inline-flex self-start rounded-full border border-zinc-200 dark:border-zinc-800 p-0.5 bg-white dark:bg-zinc-900">
              <button
                type="button"
                onClick={() => setSelectedPlatform('android')}
                className={`px-3 py-1 rounded-full font-label text-[11px] font-semibold transition-colors ${
                  selectedPlatform === 'android'
                    ? 'bg-zinc-950 dark:bg-white text-white dark:text-zinc-950'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                Android
              </button>
              <button
                type="button"
                onClick={() => setSelectedPlatform('ios')}
                className={`px-3 py-1 rounded-full font-label text-[11px] font-semibold transition-colors ${
                  selectedPlatform === 'ios'
                    ? 'bg-zinc-950 dark:bg-white text-white dark:text-zinc-950'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                iPhone
              </button>
            </div>
            <PhoneInstallSteps platform={selectedPlatform} />
          </div>
        )}
      </div>
    );
  }

  // Settings View Install Card
  if (variant === 'card') {
    return (
      <section className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-5 flex flex-col gap-4">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <img
              src="/pwa-192x192.png"
              alt="ApexStudy AI app icon"
              className="w-12 h-12 rounded-xl ring-1 ring-black/10 dark:ring-white/15 shrink-0"
            />
            <div className="flex flex-col gap-1 min-w-0">
              <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                {isInstalled ? 'ApexStudy App Installed' : 'Install ApexStudy on Your Phone'}
              </h2>
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {isInstalled
                  ? 'You are running ApexStudy AI as an installed home-screen app with faster loading and offline note access.'
                  : 'Add ApexStudy AI to your phone home screen for instant one-tap launch, full-screen study focus, and study reminders.'}
              </p>
            </div>
          </div>

          {!isInstalled && isInstallable && (
            <button
              type="button"
              onClick={() => void handleInstallClick()}
              className="shrink-0 inline-flex items-center gap-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-4 py-2 font-label text-label-md hover:opacity-90 transition-opacity whitespace-nowrap"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                download
              </span>
              <span>Install App</span>
            </button>
          )}
        </div>

        {!isInstalled && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-label text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Phone install guide:
              </span>
              <div className="inline-flex rounded-full border border-light-outline-variant dark:border-dark-outline-variant p-0.5 bg-light-surface-container-low dark:bg-dark-surface-container">
                <button
                  type="button"
                  onClick={() => setSelectedPlatform('android')}
                  className={`px-3 py-1 rounded-full font-label text-[11px] font-semibold transition-colors ${
                    selectedPlatform === 'android'
                      ? 'bg-zinc-950 dark:bg-white text-white dark:text-zinc-950'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  Android
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedPlatform('ios')}
                  className={`px-3 py-1 rounded-full font-label text-[11px] font-semibold transition-colors ${
                    selectedPlatform === 'ios'
                      ? 'bg-zinc-950 dark:bg-white text-white dark:text-zinc-950'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  iPhone
                </button>
              </div>
            </div>
            <PhoneInstallSteps platform={selectedPlatform} />
          </div>
        )}
      </section>
    );
  }

  // Home Dashboard Periodic Banner (auto-hides if installed or snoozed for 3 days)
  if (isInstalled || dismissed) {
    return null;
  }

  return (
    <div className="rounded-2xl bg-white dark:bg-[#0D0D10] border border-zinc-200 dark:border-zinc-800 px-4 py-3.5 flex flex-col gap-3 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <img
            src="/pwa-192x192.png"
            alt="ApexStudy AI icon"
            className="w-10 h-10 rounded-[11px] ring-1 ring-black/10 dark:ring-white/15 shrink-0"
          />
          <div className="min-w-0">
            <p className="font-headline text-sm font-bold text-zinc-950 dark:text-white leading-snug">
              Get the ApexStudy phone app
            </p>
            <p className="font-body text-xs text-zinc-600 dark:text-zinc-400 leading-snug mt-0.5">
              Pin the same ApexStudy icon to your home screen for instant launch &amp; study nudges.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleInstallClick()}
            className="min-h-[36px] inline-flex items-center gap-1.5 rounded-full bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 px-4 py-1.5 font-label text-xs font-semibold hover:opacity-90 transition-opacity whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
              {isInstallable ? 'download' : 'install_mobile'}
            </span>
            <span>{isInstallable ? 'Install App' : showGuideInline ? 'Hide guide' : 'Show phone guide'}</span>
          </button>

          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Remind me later"
            title="Remind me later"
            className="inline-flex items-center justify-center w-8 h-8 rounded-full text-zinc-500 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
          >
            <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
              close
            </span>
          </button>
        </div>
      </div>

      {showGuideInline && !isInstallable && (
        <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-label text-xs font-semibold text-zinc-700 dark:text-zinc-300">
              Pick your phone:
            </span>
            <div className="inline-flex rounded-full border border-zinc-200 dark:border-zinc-800 p-0.5 bg-zinc-100 dark:bg-zinc-900">
              <button
                type="button"
                onClick={() => setSelectedPlatform('android')}
                className={`px-3 py-1 rounded-full font-label text-[11px] font-semibold transition-colors ${
                  selectedPlatform === 'android'
                    ? 'bg-zinc-950 dark:bg-white text-white dark:text-zinc-950'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                Android
              </button>
              <button
                type="button"
                onClick={() => setSelectedPlatform('ios')}
                className={`px-3 py-1 rounded-full font-label text-[11px] font-semibold transition-colors ${
                  selectedPlatform === 'ios'
                    ? 'bg-zinc-950 dark:bg-white text-white dark:text-zinc-950'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                iPhone
              </button>
            </div>
          </div>
          <PhoneInstallSteps platform={selectedPlatform} />
        </div>
      )}
    </div>
  );
}
