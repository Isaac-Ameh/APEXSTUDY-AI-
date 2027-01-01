import { useEffect, useState } from 'react';
import { APEXSTUDY_SUPPORT_WHATSAPP_URL } from './ApexBrandLogo';
import { ApexOwlAvatar, ApexOwlMood } from './ApexOwlAvatar';
import { FeedbackTriggerSource, submitFeedbackApi } from '../lib/api';
import { buildFounderWhatsAppUrl, detectDeviceType } from '../lib/feedbackPrompt';

export interface FeedbackPromptContext {
  triggerSource: FeedbackTriggerSource;
  courseTitle?: string;
  workspaceId?: string;
  manual?: boolean;
}

interface FeedbackPromptCardProps {
  context: FeedbackPromptContext;
  studentName?: string;
  hasWhatsAppPhone?: boolean;
  onWhatsAppSaved?: (phone: string) => void;
  onDismiss: () => void;
  onSubmitted: () => void;
}

const QUICK_TAGS = [
  'Clear explanations',
  'Great exam prep',
  'Loved the quiz',
  'Found a bug',
  'Too slow',
  'Feature idea',
] as const;

const RATING_LABELS: Record<number, string> = {
  1: 'Needs work',
  2: 'Could be better',
  3: 'Okay so far',
  4: 'Very helpful',
  5: 'Loved it',
};

function getPromptHeading(source: FeedbackTriggerSource): { title: string; subtitle: string } {
  switch (source) {
    case 'lesson_complete':
      return {
        title: 'How was that lesson?',
        subtitle: 'Takes 5 seconds — helps us make ApexStudy sharper for your courses.',
      };
    case 'exam_results':
      return {
        title: 'How was that practice exam?',
        subtitle: 'Tell us if the questions and grading felt accurate for your course.',
      };
    case 'ai_session':
      return {
        title: 'How is the AI tutor doing?',
        subtitle: 'Quick check-in — your honest feedback goes straight to the founder.',
      };
    case 'manual_settings':
      return {
        title: 'Share feedback with ApexStudy',
        subtitle: 'Report a bug, request a feature, or tell us how your study sessions feel.',
      };
  }
}

export function FeedbackPromptCard({
  context,
  studentName,
  hasWhatsAppPhone = false,
  onWhatsAppSaved,
  onDismiss,
  onSubmitted,
}: FeedbackPromptCardProps) {
  const [step, setStep] = useState<'form' | 'thanks'>('form');
  const [rating, setRating] = useState<number>(0);
  const [hoveredRating, setHoveredRating] = useState<number>(0);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [comment, setComment] = useState('');
  const [whatsappPhone, setWhatsappPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const heading = getPromptHeading(context.triggerSource);
  const displayRating = hoveredRating || rating;
  const needsDirectFounderHelp = rating > 0 && (rating <= 3 || selectedTags.includes('Found a bug'));

  useEffect(() => {
    if (!context.manual) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !submitting) {
        onDismiss();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [context.manual, submitting, onDismiss]);

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((item) => item !== tag) : prev.length < 5 ? [...prev, tag] : prev
    );
  };

  const handleSubmit = async () => {
    if (rating < 1 || rating > 5) {
      setError('Tap a star rating first so we know how it went.');
      return;
    }
    setSubmitting(true);
    setError(null);
    const trimmedPhone = whatsappPhone.trim();
    try {
      await submitFeedbackApi({
        rating,
        tags: selectedTags,
        comment: comment.trim(),
        triggerSource: context.triggerSource,
        courseTitle: context.courseTitle,
        workspaceId: context.workspaceId,
        deviceType: detectDeviceType(),
        studentName,
        ...(trimmedPhone ? { whatsappPhone: trimmedPhone } : {}),
      });
      if (trimmedPhone) {
        onWhatsAppSaved?.(trimmedPhone);
      }
      onSubmitted();
      setStep('thanks');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send feedback right now.');
    } finally {
      setSubmitting(false);
    }
  };

  const founderDirectUrl = buildFounderWhatsAppUrl({
    rating: rating || 3,
    tags: selectedTags,
    comment,
    courseTitle: context.courseTitle,
    studentName,
    triggerSource: context.triggerSource,
  });

  return (
    <div
      role="dialog"
      aria-modal={context.manual ? 'true' : undefined}
      aria-label={step === 'form' ? heading.title : 'Thank you for your feedback'}
      onClick={context.manual && !submitting ? onDismiss : undefined}
      className={
        context.manual
          ? 'fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4'
          : 'fixed inset-x-0 bottom-0 sm:inset-x-auto sm:right-5 sm:bottom-5 z-40 p-3 sm:p-0 pointer-events-none flex justify-center sm:justify-end'
      }
    >
      <div
        onClick={context.manual ? (e) => e.stopPropagation() : undefined}
        className={`pointer-events-auto w-full sm:w-[410px] max-h-[88dvh] overflow-y-auto rounded-t-lg sm:rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant shadow-lg p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:pb-5 flex flex-col gap-4 transition-transform duration-200 ${
          context.manual ? 'sm:max-w-md' : ''
        }`}
      >
        {step === 'form' ? (
          <>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <ApexOwlAvatar
                  mood={
                    (displayRating === 0
                      ? 'curious'
                      : displayRating >= 4
                        ? 'celebrating'
                        : 'encouraging') as ApexOwlMood
                  }
                  size="sm"
                  decorative
                  className="mt-0.5"
                />
                <div className="flex flex-col gap-0.5 min-w-0">
                  <h2 className="font-headline text-title-lg text-light-on-surface dark:text-dark-on-surface text-balance">
                    {heading.title}
                  </h2>
                  <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
                    {heading.subtitle}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close feedback prompt"
                onClick={onDismiss}
                className="inline-flex items-center justify-center w-10 h-10 -mr-2 -mt-1 rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition-colors shrink-0"
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  close
                </span>
              </button>
            </div>

            {/* 5-Star Interactive Selector */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-1.5" role="radiogroup" aria-label="Session rating">
                {[1, 2, 3, 4, 5].map((value) => {
                  const isFilled = value <= displayRating;
                  return (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={rating === value}
                      aria-label={`${value} out of 5 — ${RATING_LABELS[value]}`}
                      onMouseEnter={() => setHoveredRating(value)}
                      onMouseLeave={() => setHoveredRating(0)}
                      onClick={() => {
                        setRating(value);
                        setError(null);
                      }}
                      className={`flex-1 min-h-[46px] rounded-DEFAULT border flex items-center justify-center transition-colors focus-visible:outline-2 focus-visible:outline-light-primary ${
                        isFilled
                          ? 'border-light-primary/50 dark:border-dark-primary/50 bg-light-primary/10 dark:bg-dark-primary/15 text-[#C87D32] dark:text-[#E59B4C]'
                          : 'border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container text-light-on-surface-variant/60 dark:text-dark-on-surface-variant/60 hover:border-light-outline'
                      }`}
                    >
                      <span
                        className="material-symbols-outlined text-[24px]"
                        style={isFilled ? { fontVariationSettings: "'FILL' 1" } : undefined}
                        aria-hidden="true"
                      >
                        star
                      </span>
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center justify-between text-xs font-body text-light-on-surface-variant dark:text-dark-on-surface-variant min-h-[18px]">
                <span>{displayRating ? `${displayRating}/5 · ${RATING_LABELS[displayRating]}` : 'Tap a star to rate'}</span>
                {context.courseTitle && (
                  <span className="truncate max-w-[180px]" title={context.courseTitle}>
                    {context.courseTitle}
                  </span>
                )}
              </div>
            </div>

            {/* Quick interactive tag toggles */}
            <div className="flex flex-wrap gap-2">
              {QUICK_TAGS.map((tag) => {
                const active = selectedTags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleTag(tag)}
                    className={`min-h-[36px] px-3 py-1.5 rounded-DEFAULT border font-label text-label-sm transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary border-light-primary dark:border-dark-primary'
                        : 'bg-light-surface-container-low dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant border-light-outline-variant dark:border-dark-outline-variant hover:border-light-primary/50'
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>

            {/* Optional 1-line / short comment */}
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="apex-feedback-comment"
                className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant"
              >
                Anything we should improve or fix? (optional)
              </label>
              <textarea
                id="apex-feedback-comment"
                rows={2}
                maxLength={1200}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="E.g. loved the explanations, or noticed a bug on mobile..."
                className="w-full rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container px-3 py-2.5 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant/70 focus:outline-none focus:border-light-primary dark:focus:border-dark-primary resize-none"
              />
            </div>

            {!hasWhatsAppPhone && (
              <div className="flex flex-col gap-1">
                <label
                  htmlFor="apex-feedback-whatsapp"
                  className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant"
                >
                  WhatsApp number for group invite / follow-up (optional)
                </label>
                <input
                  id="apex-feedback-whatsapp"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  value={whatsappPhone}
                  onChange={(e) => setWhatsappPhone(e.target.value)}
                  placeholder="e.g. 0803 123 4567"
                  className="min-h-[40px] w-full rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container px-3 py-2 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant/70 focus:outline-none focus:border-light-primary dark:focus:border-dark-primary"
                />
              </div>
            )}

            {error && (
              <p className="font-body text-body-sm text-light-error dark:text-dark-error" role="alert">
                {error}
              </p>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={onDismiss}
                className="min-h-[44px] rounded-full px-4 py-2 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition-colors whitespace-nowrap"
              >
                Not now
              </button>
              <button
                type="button"
                disabled={submitting || rating === 0}
                onClick={() => void handleSubmit()}
                className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-2 font-label text-label-md hover:opacity-95 transition-opacity disabled:opacity-50 whitespace-nowrap"
              >
                <span>{submitting ? 'Sending…' : 'Send feedback'}</span>
                <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                  arrow_forward
                </span>
              </button>
            </div>
          </>
        ) : (
          /* Step 2: Smart Thank-You + WhatsApp Community Bridge */
          <div className="flex flex-col gap-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <ApexOwlAvatar
                  mood={needsDirectFounderHelp ? 'encouraging' : 'celebrating'}
                  size="sm"
                  decorative
                  className="mt-0.5"
                />
                <div className="flex flex-col gap-0.5 min-w-0">
                  <h2 className="font-headline text-title-lg text-light-on-surface dark:text-dark-on-surface">
                    {needsDirectFounderHelp
                      ? 'Thank you for telling us'
                      : 'Thank you for your feedback!'}
                  </h2>
                  <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
                    {needsDirectFounderHelp
                      ? 'Your note has been sent directly to the founder. Join our WhatsApp community for updates, or chat with me directly so I can fix this fast.'
                      : 'Your feedback helps make ApexStudy better for every student. Join our WhatsApp community for study tips, early feature drops & direct updates.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={onDismiss}
                className="inline-flex items-center justify-center w-10 h-10 -mr-2 -mt-1 rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition-colors shrink-0"
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  close
                </span>
              </button>
            </div>

            <div className="flex flex-col gap-2.5">
              <a
                href={APEXSTUDY_SUPPORT_WHATSAPP_URL}
                target="_blank"
                rel="noopener noreferrer"
                onClick={onDismiss}
                className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-2.5 font-label text-label-lg hover:opacity-95 transition-opacity whitespace-nowrap"
              >
                <span className="material-symbols-outlined text-[19px]" aria-hidden="true">
                  forum
                </span>
                <span>Join ApexStudy WhatsApp Group</span>
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  open_in_new
                </span>
              </a>

              {needsDirectFounderHelp && (
                <a
                  href={founderDirectUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={onDismiss}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-4 py-2 font-label text-label-md hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high transition-colors whitespace-nowrap"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    chat
                  </span>
                  <span>Chat directly with Founder on WhatsApp</span>
                </a>
              )}

              <button
                type="button"
                onClick={onDismiss}
                className="w-full min-h-[40px] rounded-full px-4 py-1.5 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition-colors"
              >
                Continue studying
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
