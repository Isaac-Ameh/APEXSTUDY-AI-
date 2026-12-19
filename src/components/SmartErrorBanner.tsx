import { FriendlyErrorInfo, classifyAppError } from '../lib/errorHelpers';

interface SmartErrorBannerProps {
  error: FriendlyErrorInfo | string | null;
  onOpenUpgrade?: () => void;
  onRetry?: () => void;
  onDismiss?: () => void;
  secondaryAction?: {
    label: string;
    onClick: () => void;
  };
  compact?: boolean;
}

export function SmartErrorBanner({
  error,
  onOpenUpgrade,
  onRetry,
  onDismiss,
  secondaryAction,
  compact = false,
}: SmartErrorBannerProps) {
  if (!error) return null;
  const info: FriendlyErrorInfo =
    typeof error === 'string' ? classifyAppError(error) : error;

  const isAmberTone = info.kind === 'plan_limit' || info.kind === 'high_traffic';

  const containerClass = isAmberTone
    ? 'border-amber-500/40 bg-amber-50/90 dark:bg-amber-950/35 text-light-on-surface dark:text-dark-on-surface'
    : 'border-light-error/30 bg-light-error-container/90 dark:bg-red-950/40 text-light-on-error-container dark:text-red-100';

  const iconName =
    info.kind === 'plan_limit'
      ? 'workspace_premium'
      : info.kind === 'high_traffic'
        ? 'bolt'
        : 'error_outline';

  const iconColor = isAmberTone
    ? 'text-amber-700 dark:text-amber-300'
    : 'text-light-error dark:text-red-300';

  return (
    <div
      role="alert"
      className={`rounded-md border ${containerClass} ${compact ? 'px-3.5 py-2.5' : 'px-4 py-3.5'} flex flex-col gap-2.5`}
    >
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex items-start gap-2.5 min-w-0">
          <span
            className={`material-symbols-outlined text-[20px] shrink-0 mt-0.5 ${iconColor}`}
            aria-hidden="true"
          >
            {iconName}
          </span>
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="font-label text-label-lg leading-snug">{info.title}</span>
            <p className="font-body text-body-sm opacity-90 leading-relaxed break-words">
              {info.message}
            </p>
          </div>
        </div>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss message"
            className="w-7 h-7 rounded-full inline-flex items-center justify-center shrink-0 hover:bg-black/5 dark:hover:bg-white/10"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              close
            </span>
          </button>
        )}
      </div>

      {(info.showUpgradeCta || (info.canRetry && onRetry) || secondaryAction) && (
        <div className="flex flex-wrap items-center gap-2 pl-7">
          {info.showUpgradeCta && onOpenUpgrade && (
            <button
              type="button"
              onClick={onOpenUpgrade}
              className="inline-flex items-center gap-1.5 min-h-[34px] rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-4 py-1.5 font-label text-label-md hover:opacity-95 transition-opacity"
            >
              <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                bolt
              </span>
              <span>{info.upgradeLabel}</span>
            </button>
          )}
          {info.canRetry && onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1.5 min-h-[34px] rounded-full border border-current/25 bg-white/60 dark:bg-black/20 px-3.5 py-1.5 font-label text-label-md hover:bg-white/90 dark:hover:bg-black/30 transition-colors"
            >
              <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                refresh
              </span>
              <span>Try again</span>
            </button>
          )}
          {secondaryAction && (
            <button
              type="button"
              onClick={secondaryAction.onClick}
              className="inline-flex items-center gap-1.5 min-h-[34px] rounded-full border border-current/25 bg-white/60 dark:bg-black/20 px-3.5 py-1.5 font-label text-label-md hover:bg-white/90 dark:hover:bg-black/30 transition-colors"
            >
              <span>{secondaryAction.label}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
