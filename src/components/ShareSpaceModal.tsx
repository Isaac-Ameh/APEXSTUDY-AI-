import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { StudyHabitProfile, UserAccount, Workspace } from '../types';
import { createSharedSpaceApi } from '../lib/api';
import { getDisplayName, getVerifiedBadgeStatus, resolveStudentIdentity } from '../lib/studentIdentity';

interface ShareSpaceModalProps {
  open: boolean;
  workspace: Workspace;
  user: UserAccount;
  habitProfile: StudyHabitProfile;
  onClose: () => void;
  onCourseShared?: (courseCode: string) => void;
}

export function ShareSpaceModal({
  open,
  workspace,
  user,
  habitProfile,
  onClose,
  onCourseShared,
}: ShareSpaceModalProps) {
  const prefersReducedMotion = useReducedMotion();
  const [includeFlashcards, setIncludeFlashcards] = useState(true);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const flashcardCount = workspace.flashcards?.length || 0;

  useEffect(() => {
    if (!open) return;
    setShareUrl(null);
    setCopied(false);
    setError(null);
    setIncludeFlashcards(flashcardCount > 0);
  }, [open, workspace.id, flashcardCount]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const handleGenerateLink = async (): Promise<string | null> => {
    if (creating) return shareUrl;
    setCreating(true);
    setError(null);
    try {
      const identity = resolveStudentIdentity(user);
      const badgeStatus = getVerifiedBadgeStatus(user, habitProfile);
      const res = await createSharedSpaceApi({
        title: workspace.title,
        courseCode: workspace.courseCode,
        institutionContext: workspace.institutionContext,
        examStyle: workspace.examStyle,
        topics: workspace.topics.map((t) => ({
          order: t.order,
          title: t.title,
          summary: t.summary,
          parts: t.parts,
          sourceRef: t.sourceRef,
        })),
        flashcards: includeFlashcards
          ? (workspace.flashcards || []).map((c) => ({
              topicTitle: c.topicTitle,
              front: c.front,
              back: c.back,
              hint: c.hint,
              tag: c.tag,
            }))
          : [],
        includeFlashcards,
        creatorName: getDisplayName(user.fullName),
        creatorInstitution: user.institution || '',
        creatorVerified: badgeStatus.verified,
        creatorAvatarConfig: identity.avatarConfig,
      });

      const url = `${window.location.origin}/?share=${encodeURIComponent(res.shareCode)}`;
      setShareUrl(url);
      onCourseShared?.(workspace.courseCode || workspace.title);
      return url;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate share link right now.');
      return null;
    } finally {
      setCreating(false);
    }
  };

  const handleCopyLink = async () => {
    const url = shareUrl || (await handleGenerateLink());
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      setError('Could not copy automatically — please copy the link shown below.');
    }
  };

  const handleShareWhatsApp = async () => {
    const url = shareUrl || (await handleGenerateLink());
    if (!url) return;
    const cardsNote =
      includeFlashcards && flashcardCount > 0 ? ` + ${flashcardCount} active-recall flashcards` : '';
    const message = `Hey guys! I organized our ${workspace.courseCode ? `${workspace.courseCode} (${workspace.title})` : workspace.title} study outline (${workspace.topics.length} topics${cardsNote}) on ApexStudy AI. Tap to clone it into your Study Spaces for free:\n${url}`;
    const waUrl = `https://wa.me/?text=${encodeURIComponent(message)}`;
    const a = document.createElement('a');
    a.href = waUrl;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.click();
  };

  if (!open) return null;

  return (
    <AnimatePresence>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Share ${workspace.courseCode || workspace.title} with classmates`}
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/70 backdrop-blur-sm"
      >
        <motion.div
          initial={prefersReducedMotion ? false : { opacity: 0, y: 18, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={prefersReducedMotion ? undefined : { opacity: 0, y: 12, scale: 0.98 }}
          transition={{ duration: 0.2 }}
          className="w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#0A0A0C] border border-light-outline-variant dark:border-dark-outline-variant shadow-2xl overflow-hidden"
        >
          <header className="px-5 py-4 border-b border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface truncate">
                Share Course with Classmates
              </h2>
              <p className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                {workspace.courseCode ? `${workspace.courseCode} · ` : ''}
                {workspace.title}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close share dialog"
              className="w-9 h-9 rounded-full inline-flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container shrink-0"
            >
              <span className="material-symbols-outlined text-[20px]">close</span>
            </button>
          </header>

          <div className="p-5 flex flex-col gap-4">
            {/* Summary of what gets shared */}
            <div className="rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low/60 dark:bg-[#111114] p-4 flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-label text-sm text-light-on-surface dark:text-dark-on-surface">
                  Included in cloneable link
                </span>
                <span className="font-mono text-xs text-light-primary dark:text-dark-primary">
                  +20 XP on share
                </span>
              </div>
              <ul className="flex flex-col gap-1.5 font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                <li className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-[16px] text-emerald-600 dark:text-emerald-400">
                    check_circle
                  </span>
                  <span>
                    Complete topic roadmap ({workspace.topics.length}{' '}
                    {workspace.topics.length === 1 ? 'topic' : 'topics'}) &amp; exam format
                  </span>
                </li>
                {flashcardCount > 0 && (
                  <li className="flex items-center gap-2">
                    <input
                      id="share-include-cards"
                      type="checkbox"
                      checked={includeFlashcards}
                      onChange={(e) => {
                        setIncludeFlashcards(e.target.checked);
                        setShareUrl(null);
                      }}
                      className="rounded border-light-outline-variant text-light-primary focus:ring-light-primary"
                    />
                    <label htmlFor="share-include-cards" className="cursor-pointer text-light-on-surface dark:text-dark-on-surface">
                      Include my Smart Flashcards ({flashcardCount} cards)
                    </label>
                  </li>
                )}
              </ul>
              <p className="pt-2 border-t border-light-outline-variant/60 dark:border-dark-outline-variant/60 font-body text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[15px] text-light-primary dark:text-dark-primary">
                  lock
                </span>
                <span>Your private tutor chat, exam scores, and uploaded files are never shared.</span>
              </p>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl bg-light-error-container text-light-on-error-container px-3.5 py-2.5 font-body text-xs"
              >
                {error}
              </div>
            )}

            {shareUrl && (
              <div className="rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-black px-3.5 py-2.5 flex items-center justify-between gap-2">
                <span className="font-mono text-xs text-light-on-surface dark:text-dark-on-surface truncate">
                  {shareUrl}
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyLink()}
                  className="font-label text-xs text-light-primary dark:text-dark-primary hover:underline shrink-0"
                >
                  {copied ? 'Copied!' : 'Copy'}
                </button>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                disabled={creating}
                onClick={() => void handleShareWhatsApp()}
                className="flex-1 min-h-[46px] inline-flex items-center justify-center gap-2 rounded-full bg-[#16A34A] hover:bg-[#15803D] text-white px-5 py-2.5 font-label text-label-md disabled:opacity-60 transition-colors"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  share
                </span>
                <span>{creating ? 'Creating link...' : 'Share to WhatsApp Group'}</span>
              </button>
              <button
                type="button"
                disabled={creating}
                onClick={() => void handleCopyLink()}
                className="min-h-[46px] inline-flex items-center justify-center gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-5 py-2.5 font-label text-label-md text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container disabled:opacity-60"
              >
                <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                  {copied ? 'check' : 'content_copy'}
                </span>
                <span>{copied ? 'Copied!' : 'Copy Link'}</span>
              </button>
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
