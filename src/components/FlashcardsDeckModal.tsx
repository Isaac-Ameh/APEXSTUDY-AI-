import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { FlashcardRating, SpacedFlashcard, Workspace } from '../types';
import {
  createSpacedFlashcard,
  getWorkspaceFlashcardStats,
  isFlashcardDue,
  mergeFlashcards,
  previewNextIntervalLabel,
  scheduleFlashcardReview,
} from '../lib/flashcards';
import { generateFlashcardsApi } from '../lib/api';
import { MathText } from './MathText';

interface FlashcardsDeckModalProps {
  open: boolean;
  workspace: Workspace;
  initialTopicId?: string;
  onClose: () => void;
  onUpdateWorkspace: (updated: Workspace) => void;
  onReviewSessionComplete?: (reviewedCount: number) => void;
}

type DeckMode = 'review' | 'manage' | 'add';

export function FlashcardsDeckModal({
  open,
  workspace,
  initialTopicId,
  onClose,
  onUpdateWorkspace,
  onReviewSessionComplete,
}: FlashcardsDeckModalProps) {
  const prefersReducedMotion = useReducedMotion();
  const [mode, setMode] = useState<DeckMode>('review');
  const [studyScope, setStudyScope] = useState<'due' | 'all'>('due');
  const [selectedTopicId, setSelectedTopicId] = useState<string>(
    initialTopicId || workspace.topics[workspace.currentTopicIndex]?.id || workspace.topics[0]?.id || ''
  );
  const [queueIds, setQueueIds] = useState<string[]>([]);
  const [isFlipped, setIsFlipped] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [reviewedCount, setReviewedCount] = useState(0);
  const [sessionDone, setSessionDone] = useState(false);
  const [sessionRewarded, setSessionRewarded] = useState(false);

  const [isGenerating, setIsGenerating] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Manual card creation form
  const [newFront, setNewFront] = useState('');
  const [newBack, setNewBack] = useState('');
  const [newHint, setNewHint] = useState('');
  const [newTag, setNewTag] = useState('Key Concept');

  const allCards = useMemo(() => workspace.flashcards || [], [workspace.flashcards]);
  const stats = useMemo(() => getWorkspaceFlashcardStats(workspace), [workspace]);

  const cardById = useMemo(() => {
    const map = new Map<string, SpacedFlashcard>();
    for (const c of allCards) map.set(c.id, c);
    return map;
  }, [allCards]);

  const rebuildQueue = useCallback(
    (cards: SpacedFlashcard[], scope: 'due' | 'all') => {
      const filtered = scope === 'due' ? cards.filter((c) => isFlashcardDue(c)) : cards;
      const effective = filtered.length > 0 ? filtered : scope === 'due' ? [] : cards;
      setQueueIds(effective.map((c) => c.id));
      setIsFlipped(false);
      setShowHint(false);
      setSessionDone(false);
    },
    []
  );

  useEffect(() => {
    if (!open) return;
    const targetTopic =
      initialTopicId || workspace.topics[workspace.currentTopicIndex]?.id || workspace.topics[0]?.id || '';
    setSelectedTopicId(targetTopic);
    const dueCards = allCards.filter((c) => isFlashcardDue(c));
    const initialScope: 'due' | 'all' = dueCards.length > 0 ? 'due' : 'all';
    setStudyScope(initialScope);
    setMode('review');
    setReviewedCount(0);
    setSessionRewarded(false);
    setErrorMessage(null);
    setStatusMessage(null);
    rebuildQueue(allCards, initialScope);
    // Only reset on modal open or workspace switch
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, workspace.id, initialTopicId]);

  const activeCard = queueIds.length > 0 ? cardById.get(queueIds[0]) || null : null;

  const handleRateCard = useCallback(
    (rating: FlashcardRating) => {
      if (!activeCard) return;
      const updatedCard = scheduleFlashcardReview(activeCard, rating);
      const nextCards = allCards.map((c) => (c.id === updatedCard.id ? updatedCard : c));

      onUpdateWorkspace({
        ...workspace,
        flashcards: nextCards,
        updatedAt: new Date().toISOString(),
        lastActivityLabel: 'Just now',
      });

      const rest = queueIds.slice(1);
      const nextQueue = rating === 'again' ? [...rest, activeCard.id] : rest;
      const nextReviewed = reviewedCount + 1;
      setReviewedCount(nextReviewed);
      setQueueIds(nextQueue);
      setIsFlipped(false);
      setShowHint(false);

      if (nextQueue.length === 0) {
        setSessionDone(true);
        if (!sessionRewarded && nextReviewed >= 1) {
          setSessionRewarded(true);
          onReviewSessionComplete?.(nextReviewed);
        }
      }
    },
    [
      activeCard,
      allCards,
      onReviewSessionComplete,
      onUpdateWorkspace,
      queueIds,
      reviewedCount,
      sessionRewarded,
      workspace,
    ]
  );

  // Keyboard shortcuts during review (Space/Enter = flip, 1/2/3 = rate, Escape = close)
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (mode !== 'review' || !activeCard) return;
      if (e.code === 'Space' || e.key === 'Enter') {
        e.preventDefault();
        setIsFlipped((prev) => !prev);
      } else if (isFlipped && e.key === '1') {
        e.preventDefault();
        handleRateCard('again');
      } else if (isFlipped && e.key === '2') {
        e.preventDefault();
        handleRateCard('good');
      } else if (isFlipped && e.key === '3') {
        e.preventDefault();
        handleRateCard('easy');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeCard, handleRateCard, isFlipped, mode, onClose, open]);

  const handleGenerateAiCards = async () => {
    if (isGenerating) return;
    setErrorMessage(null);
    setStatusMessage(null);
    setIsGenerating(true);

    try {
      const topic =
        workspace.topics.find((t) => t.id === selectedTopicId) ||
        workspace.topics[workspace.currentTopicIndex] ||
        workspace.topics[0];

      const groundingContext = workspace.materials
        .filter((m) => m.status === 'extracted' && m.extractedText)
        .map((m) => `--- ${m.filename} ---\n${(m.extractedText || '').slice(0, 3500)}`)
        .join('\n\n')
        .slice(0, 8500);

      const res = await generateFlashcardsApi({
        courseTitle: workspace.title,
        courseCode: workspace.courseCode,
        institutionContext: workspace.institutionContext,
        topicTitle: topic?.title || workspace.title,
        topicSummary: topic?.summary,
        groundingContext,
        count: 8,
        existingFronts: allCards.slice(0, 25).map((c) => c.front),
        workspaceId: workspace.id,
      });

      const incoming = (res.cards || []).map((c) =>
        createSpacedFlashcard({
          workspaceId: workspace.id,
          topicId: topic?.id,
          topicTitle: topic?.title || workspace.title,
          front: c.front,
          back: c.back,
          hint: c.hint,
          tag: c.tag,
          source: 'topic',
        })
      );

      if (incoming.length === 0) {
        setErrorMessage('Could not generate new cards for this topic. Try another topic or add a custom card.');
        return;
      }

      const { merged, addedCount } = mergeFlashcards(allCards, incoming);
      onUpdateWorkspace({
        ...workspace,
        flashcards: merged,
        updatedAt: new Date().toISOString(),
        lastActivityLabel: 'Just now',
      });

      setStudyScope('due');
      setMode('review');
      rebuildQueue(merged, 'due');
      setStatusMessage(
        addedCount > 0
          ? `Added ${addedCount} active-recall cards for "${topic?.title || workspace.title}".`
          : 'All generated cards were already in your deck.'
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to generate flashcards right now.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleAddManualCard = (e: FormEvent) => {
    e.preventDefault();
    if (!newFront.trim() || !newBack.trim()) return;
    const topic =
      workspace.topics.find((t) => t.id === selectedTopicId) ||
      workspace.topics[workspace.currentTopicIndex] ||
      workspace.topics[0];

    const created = createSpacedFlashcard({
      workspaceId: workspace.id,
      topicId: topic?.id,
      topicTitle: topic?.title || workspace.title,
      front: newFront,
      back: newBack,
      hint: newHint || undefined,
      tag: newTag || 'Custom',
      source: 'manual',
    });

    const { merged } = mergeFlashcards(allCards, [created]);
    onUpdateWorkspace({
      ...workspace,
      flashcards: merged,
      updatedAt: new Date().toISOString(),
      lastActivityLabel: 'Just now',
    });

    setNewFront('');
    setNewBack('');
    setNewHint('');
    setStatusMessage('Card added to your spaced-repetition queue.');
    setMode('review');
    setStudyScope('due');
    rebuildQueue(merged, 'due');
  };

  const handleDeleteCard = (cardId: string) => {
    const nextCards = allCards.filter((c) => c.id !== cardId);
    onUpdateWorkspace({
      ...workspace,
      flashcards: nextCards,
      updatedAt: new Date().toISOString(),
    });
    setQueueIds((prev) => prev.filter((id) => id !== cardId));
  };

  if (!open) return null;

  return (
    <AnimatePresence>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Smart Flashcards — ${workspace.courseCode || workspace.title}`}
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/70 backdrop-blur-sm"
      >
        <motion.div
          initial={prefersReducedMotion ? false : { opacity: 0, y: 18, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={prefersReducedMotion ? undefined : { opacity: 0, y: 12, scale: 0.98 }}
          transition={{ duration: 0.22 }}
          className="w-full sm:max-w-2xl max-h-[94dvh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#0A0A0C] border border-light-outline-variant dark:border-dark-outline-variant shadow-2xl overflow-hidden"
        >
          {/* Header */}
          <header className="shrink-0 px-4 sm:px-6 py-4 border-b border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between gap-3">
            <div className="min-w-0 flex items-center gap-2.5">
              <span className="w-9 h-9 rounded-xl bg-light-primary/10 dark:bg-dark-primary/15 text-light-primary dark:text-dark-primary inline-flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  style
                </span>
              </span>
              <div className="min-w-0">
                <h2 className="font-headline text-title-md sm:text-headline-sm text-light-on-surface dark:text-dark-on-surface truncate">
                  Smart Flashcards · {workspace.courseCode || workspace.title}
                </h2>
                <p className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                  {stats.dueCount} due today · {stats.masteredCount} mastered · {stats.total} total
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close flashcards"
              className="w-9 h-9 rounded-full inline-flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container shrink-0"
            >
              <span className="material-symbols-outlined text-[20px]">close</span>
            </button>
          </header>

          {/* Top Toolbar: Mode Switch + Card Generator (stacks cleanly on mobile) */}
          <div className="shrink-0 px-4 sm:px-6 py-3 border-b border-light-outline-variant/70 dark:border-dark-outline-variant/70 bg-light-surface-container-low/60 dark:bg-black flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="inline-flex items-center self-start rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-[#111114] p-0.5 shrink-0">
              {(
                [
                  { id: 'review', label: 'Review' },
                  { id: 'manage', label: `Deck (${stats.total})` },
                  { id: 'add', label: '+ Card' },
                ] as Array<{ id: DeckMode; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setMode(tab.id)}
                  className={`px-3 py-1.5 rounded-full font-label text-xs transition-colors whitespace-nowrap ${
                    mode === tab.id
                      ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                      : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 min-w-0 w-full sm:w-auto sm:justify-end">
              {workspace.topics.length > 0 && (
                <select
                  aria-label="Topic for flashcards"
                  value={selectedTopicId}
                  onChange={(e) => setSelectedTopicId(e.target.value)}
                  className="flex-1 min-w-0 sm:flex-initial sm:max-w-[200px] truncate rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-[#111114] px-3 py-1.5 font-body text-xs text-light-on-surface dark:text-dark-on-surface"
                >
                  {workspace.topics.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.order}. {t.title}
                    </option>
                  ))}
                </select>
              )}

              <button
                type="button"
                disabled={isGenerating}
                onClick={handleGenerateAiCards}
                className="inline-flex items-center gap-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-3.5 py-1.5 font-label text-xs hover:opacity-95 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <span
                  className={`material-symbols-outlined text-[15px] ${isGenerating ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                >
                  {isGenerating ? 'progress_activity' : 'style'}
                </span>
                <span>{isGenerating ? 'Generating...' : 'Generate'}</span>
              </button>
            </div>
          </div>

          {/* Feedback Banners */}
          {(statusMessage || errorMessage) && (
            <div className="shrink-0 px-4 sm:px-6 pt-3">
              {errorMessage && (
                <div
                  role="alert"
                  className="rounded-xl bg-light-error-container text-light-on-error-container px-3.5 py-2.5 font-body text-xs flex items-center justify-between gap-2"
                >
                  <span>{errorMessage}</span>
                  <button type="button" onClick={() => setErrorMessage(null)} aria-label="Dismiss error">
                    <span className="material-symbols-outlined text-[16px]">close</span>
                  </button>
                </div>
              )}
              {statusMessage && !errorMessage && (
                <div
                  role="status"
                  className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 px-3.5 py-2 font-body text-xs flex items-center justify-between gap-2"
                >
                  <span>{statusMessage}</span>
                  <button type="button" onClick={() => setStatusMessage(null)} aria-label="Dismiss status">
                    <span className="material-symbols-outlined text-[16px]">close</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Main Scrollable Body */}
          <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-5 pb-8 sm:pb-6">
            {mode === 'review' && (
              <>
                {allCards.length === 0 ? (
                  <div className="py-8 flex flex-col items-center text-center gap-4">
                    <div className="w-14 h-14 rounded-2xl bg-light-primary/10 dark:bg-dark-primary/15 text-light-primary dark:text-dark-primary inline-flex items-center justify-center">
                      <span className="material-symbols-outlined text-[28px]" aria-hidden="true">
                        style
                      </span>
                    </div>
                    <div className="max-w-md flex flex-col gap-1.5">
                      <h3 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                        Build your active-recall deck in 1 tap
                      </h3>
                      <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        Generate high-yield flashcards grounded in your topic notes with SM-2 spaced repetition so formulas and definitions stick until exam day.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                      <button
                        type="button"
                        disabled={isGenerating}
                        onClick={handleGenerateAiCards}
                        className="inline-flex items-center gap-2 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-2.5 font-label text-label-md hover:opacity-95 disabled:opacity-60"
                      >
                        <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                          style
                        </span>
                        <span>{isGenerating ? 'Generating 8 cards...' : 'Generate 8 Flashcards'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setMode('add')}
                        className="inline-flex items-center gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-4 py-2.5 font-label text-label-md text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
                      >
                        <span>Add custom card</span>
                      </button>
                    </div>
                  </div>
                ) : sessionDone || !activeCard ? (
                  <div className="py-10 flex flex-col items-center text-center gap-4">
                    <div className="w-14 h-14 rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 inline-flex items-center justify-center">
                      <span className="material-symbols-outlined text-[30px]" aria-hidden="true">
                        verified
                      </span>
                    </div>
                    <div className="max-w-md flex flex-col gap-1.5">
                      <h3 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                        {reviewedCount > 0 ? 'Active-recall session complete!' : 'All caught up for today!'}
                      </h3>
                      <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        {reviewedCount > 0
                          ? `You reviewed ${reviewedCount} card${reviewedCount === 1 ? '' : 's'} (+25 XP). Your next review intervals are automatically scheduled.`
                          : `You have ${stats.total} card${stats.total === 1 ? '' : 's'} in this deck and zero overdue right now.`}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setStudyScope('all');
                          setReviewedCount(0);
                          rebuildQueue(allCards, 'all');
                        }}
                        className="inline-flex items-center gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-4 py-2.5 font-label text-label-md text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
                      >
                        <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                          replay
                        </span>
                        <span>Practice all {stats.total} cards</span>
                      </button>
                      <button
                        type="button"
                        disabled={isGenerating}
                        onClick={handleGenerateAiCards}
                        className="inline-flex items-center gap-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-2.5 font-label text-label-md hover:opacity-95 disabled:opacity-60"
                      >
                        <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                          add
                        </span>
                        <span>Generate more cards</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col gap-4">
                    {/* Queue Progress Strip */}
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="inline-flex items-center rounded-full bg-light-surface-container dark:bg-dark-surface-container px-2.5 py-0.5 font-label text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant truncate max-w-[220px]">
                          {activeCard.topicTitle}
                        </span>
                        {activeCard.tag && (
                          <span className="inline-flex items-center rounded-full bg-light-primary/10 dark:bg-dark-primary/15 text-light-primary dark:text-dark-primary px-2.5 py-0.5 font-label text-[11px] shrink-0">
                            {activeCard.tag}
                          </span>
                        )}
                      </div>
                      <span className="font-mono text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums shrink-0">
                        {queueIds.length} remaining · {studyScope === 'due' ? 'Due queue' : 'Full deck'}
                      </span>
                    </div>

                    {/* Flip Card Surface */}
                    <button
                      type="button"
                      onClick={() => setIsFlipped((prev) => !prev)}
                      className="group w-full min-h-[250px] sm:min-h-[280px] rounded-2xl border-2 border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-[#111114] hover:border-light-primary/60 dark:hover:border-dark-primary/60 p-6 sm:p-8 flex flex-col justify-between text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-label text-[11px] uppercase tracking-wider text-light-primary dark:text-dark-primary">
                          {isFlipped ? 'Answer' : 'Prompt'}
                        </span>
                        <span className="inline-flex items-center gap-1 font-label text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                            flip
                          </span>
                          <span>Tap or press Space</span>
                        </span>
                      </div>

                      <div className="my-5 font-body text-base sm:text-lg leading-relaxed text-light-on-surface dark:text-dark-on-surface whitespace-pre-line break-words">
                        <MathText text={isFlipped ? activeCard.back : activeCard.front} />
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-light-outline-variant/60 dark:border-dark-outline-variant/60">
                        {!isFlipped && activeCard.hint ? (
                          <span
                            role="button"
                            tabIndex={0}
                            onClick={(ev) => {
                              ev.stopPropagation();
                              setShowHint((h) => !h);
                            }}
                            onKeyDown={(ev) => {
                              if (ev.key === 'Enter' || ev.key === ' ') {
                                ev.preventDefault();
                                ev.stopPropagation();
                                setShowHint((h) => !h);
                              }
                            }}
                            className="inline-flex items-center gap-1 font-label text-xs text-amber-600 dark:text-amber-400 hover:underline"
                          >
                            <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                              lightbulb
                            </span>
                            <span>{showHint ? activeCard.hint : 'Show hint'}</span>
                          </span>
                        ) : (
                          <span className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                            {isFlipped ? 'Rate how well you recalled this' : 'Try recalling the answer before flipping'}
                          </span>
                        )}
                      </div>
                    </button>

                    {/* Rating Controls */}
                    {isFlipped ? (
                      <div className="grid grid-cols-3 gap-2.5">
                        <button
                          type="button"
                          onClick={() => handleRateCard('again')}
                          className="min-h-[54px] rounded-xl border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/18 text-rose-700 dark:text-rose-300 px-3 py-2 flex flex-col items-center justify-center gap-0.5 transition-colors"
                        >
                          <span className="font-label text-sm">1 · Again</span>
                          <span className="font-mono text-[11px] opacity-80">
                            {previewNextIntervalLabel(activeCard, 'again')}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRateCard('good')}
                          className="min-h-[54px] rounded-xl border border-light-primary/40 bg-light-primary/10 dark:bg-dark-primary/15 hover:bg-light-primary/18 text-light-primary dark:text-dark-primary px-3 py-2 flex flex-col items-center justify-center gap-0.5 transition-colors"
                        >
                          <span className="font-label text-sm">2 · Good</span>
                          <span className="font-mono text-[11px] opacity-80">
                            {previewNextIntervalLabel(activeCard, 'good')}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRateCard('easy')}
                          className="min-h-[54px] rounded-xl border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/18 text-emerald-700 dark:text-emerald-300 px-3 py-2 flex flex-col items-center justify-center gap-0.5 transition-colors"
                        >
                          <span className="font-label text-sm">3 · Easy</span>
                          <span className="font-mono text-[11px] opacity-80">
                            {previewNextIntervalLabel(activeCard, 'easy')}
                          </span>
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setIsFlipped(true)}
                        className="w-full min-h-[48px] rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-lg hover:opacity-95 transition-opacity"
                      >
                        Reveal Answer
                      </button>
                    )}
                  </div>
                )}
              </>
            )}

            {mode === 'manage' && (
              <div className="flex flex-col gap-2.5">
                {allCards.length === 0 ? (
                  <p className="py-8 text-center font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    No flashcards in this Study Space yet. Tap Generate or + Card above to start.
                  </p>
                ) : (
                  allCards.map((card) => {
                    const due = isFlashcardDue(card);
                    return (
                      <article
                        key={card.id}
                        className="rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-[#111114] p-3.5 flex items-start justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1 flex flex-col gap-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-label text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                              {card.topicTitle}
                            </span>
                            <span
                              className={`font-mono text-[10px] px-2 py-0.5 rounded-full ${
                                due
                                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                  : 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                              }`}
                            >
                              {due ? 'Due today' : `Next: ${card.nextReviewDate}`}
                            </span>
                          </div>
                          <p className="font-label text-sm text-light-on-surface dark:text-dark-on-surface line-clamp-2">
                            <MathText text={card.front} />
                          </p>
                          <p className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant line-clamp-2">
                            <MathText text={card.back} />
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteCard(card.id)}
                          aria-label="Delete flashcard"
                          className="w-8 h-8 rounded-full inline-flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-error dark:hover:text-dark-error hover:bg-light-surface-container dark:hover:bg-dark-surface-container shrink-0"
                        >
                          <span className="material-symbols-outlined text-[18px]">delete</span>
                        </button>
                      </article>
                    );
                  })
                )}
              </div>
            )}

            {mode === 'add' && (
              <form onSubmit={handleAddManualCard} className="flex flex-col gap-3.5">
                <div className="flex flex-col gap-1">
                  <label htmlFor="fc-front" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                    Front (Question / Concept)
                  </label>
                  <textarea
                    id="fc-front"
                    required
                    rows={3}
                    value={newFront}
                    onChange={(e) => setNewFront(e.target.value)}
                    placeholder="e.g. State Bayes' Theorem and define each term."
                    className="rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-[#111114] px-3.5 py-2.5 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface focus:border-light-primary"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor="fc-back" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                    Back (Answer / Formula)
                  </label>
                  <textarea
                    id="fc-back"
                    required
                    rows={3}
                    value={newBack}
                    onChange={(e) => setNewBack(e.target.value)}
                    placeholder="e.g. $P(A|B) = \frac{P(B|A)P(A)}{P(B)}$ where $P(A)$ is the prior..."
                    className="rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-[#111114] px-3.5 py-2.5 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface focus:border-light-primary"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1">
                    <label htmlFor="fc-hint" className="font-label text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Memory hint (optional)
                    </label>
                    <input
                      id="fc-hint"
                      type="text"
                      value={newHint}
                      onChange={(e) => setNewHint(e.target.value)}
                      placeholder="Short cue"
                      className="rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-[#111114] px-3 py-2 font-body text-sm text-light-on-surface dark:text-dark-on-surface"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label htmlFor="fc-tag" className="font-label text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Tag
                    </label>
                    <input
                      id="fc-tag"
                      type="text"
                      value={newTag}
                      onChange={(e) => setNewTag(e.target.value)}
                      placeholder="Formula, Law, Definition"
                      className="rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-[#111114] px-3 py-2 font-body text-sm text-light-on-surface dark:text-dark-on-surface"
                    />
                  </div>
                </div>
                <div className="pt-1 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setMode('review')}
                    className="rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-4 py-2 font-label text-sm text-light-on-surface dark:text-dark-on-surface"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-2 font-label text-sm hover:opacity-95"
                  >
                    Save Flashcard
                  </button>
                </div>
              </form>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
