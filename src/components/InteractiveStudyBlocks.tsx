import { Fragment, ReactNode, useEffect, useMemo, useState } from 'react';
import {
  CaseBriefPayload,
  CaseBriefSection,
  CompareMatrixPayload,
  FlashcardDeckPayload,
  QuizCheckPayload,
  QuizCheckQuestion,
  TimelinePayload,
} from '../types';

/**
 * Lightweight inline formatter for **bold**, *italic*, and `code` inside JSON-backed interactive cards.
 * Uses pure React nodes (no raw HTML injection) so stray markdown asterisks never appear in quizzes/cards.
 */
function InlineRichText({ text }: { text: string }) {
  if (!text) return null;
  const tokens: ReactNode[] = [];
  const pattern = /(\*\*[^*\n]+\*\*|`[^`\n]+`|\*[^*\n]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(<Fragment key={key++}>{text.slice(lastIndex, match.index)}</Fragment>);
    }
    const raw = match[0];
    if (raw.startsWith('**') && raw.endsWith('**')) {
      tokens.push(
        <strong key={key++} className="font-semibold text-light-on-surface dark:text-dark-on-surface">
          {raw.slice(2, -2)}
        </strong>
      );
    } else if (raw.startsWith('`') && raw.endsWith('`')) {
      tokens.push(
        <code
          key={key++}
          className="rounded-sm bg-light-surface-container dark:bg-dark-surface-container px-1 py-0.5 font-mono text-[0.9em]"
        >
          {raw.slice(1, -1)}
        </code>
      );
    } else if (raw.startsWith('*') && raw.endsWith('*')) {
      tokens.push(
        <em key={key++} className="italic">
          {raw.slice(1, -1)}
        </em>
      );
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    tokens.push(<Fragment key={key++}>{text.slice(lastIndex)}</Fragment>);
  }

  return <>{tokens}</>;
}

/**
 * 1. QuickCheckBlock (`apex-quiz`)
 * Tappable inline multiple-choice or true/false understanding check with instant rationale.
 */
export function QuickCheckBlock({ payload }: { payload: QuizCheckPayload }) {
  const questions = useMemo<QuizCheckQuestion[]>(() => {
    if (Array.isArray(payload.questions) && payload.questions.length > 0) {
      return payload.questions.filter(
        (q) => q && typeof q.question === 'string' && Array.isArray(q.options) && q.options.length >= 2
      );
    }
    if (
      typeof payload.question === 'string' &&
      Array.isArray(payload.options) &&
      payload.options.length >= 2
    ) {
      return [
        {
          question: payload.question,
          options: payload.options,
          correctIndex: typeof payload.correctIndex === 'number' ? payload.correctIndex : 0,
          explanation: payload.explanation || '',
          hint: payload.hint,
        },
      ];
    }
    return [];
  }, [payload]);

  const [activeIndex, setActiveIndex] = useState(0);
  const [selectedByIdx, setSelectedByIdx] = useState<Record<number, number>>({});
  const [showHintByIdx, setShowHintByIdx] = useState<Record<number, boolean>>({});

  if (questions.length === 0) return null;

  const q = questions[Math.min(activeIndex, questions.length - 1)];
  const selectedOption = selectedByIdx[activeIndex];
  const hasAnswered = typeof selectedOption === 'number';
  const safeCorrectIdx =
    q.correctIndex >= 0 && q.correctIndex < q.options.length ? q.correctIndex : 0;
  const isCorrect = hasAnswered && selectedOption === safeCorrectIdx;

  const answeredCount = Object.keys(selectedByIdx).length;
  const correctCount = questions.reduce((acc, item, idx) => {
    const sel = selectedByIdx[idx];
    const corr = item.correctIndex >= 0 && item.correctIndex < item.options.length ? item.correctIndex : 0;
    return acc + (sel === corr ? 1 : 0);
  }, 0);

  return (
    <section
      aria-label={payload.title || 'Quick understanding check'}
      className="my-3 md:my-4 rounded-md border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-4 sm:p-5 flex flex-col gap-3.5 min-w-0"
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-light-outline-variant/60 dark:border-dark-outline-variant/60 pb-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="material-symbols-outlined text-[18px] text-light-primary dark:text-dark-primary shrink-0"
            aria-hidden="true"
          >
            task_alt
          </span>
          <div className="min-w-0">
            <div className="font-label text-label-sm uppercase tracking-wider text-light-primary dark:text-dark-primary">
              {payload.title || 'Quick check'}
            </div>
            {payload.subtitle && (
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                {payload.subtitle}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {questions.length > 1 && (
            <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
              {activeIndex + 1} / {questions.length}
              {answeredCount > 0 ? ` · ${correctCount}/${answeredCount} right` : ''}
            </span>
          )}
          {answeredCount > 0 && (
            <button
              type="button"
              onClick={() => {
                setSelectedByIdx({});
                setShowHintByIdx({});
                setActiveIndex(0);
              }}
              className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-primary dark:hover:text-dark-primary"
            >
              Reset
            </button>
          )}
        </div>
      </header>

      <p className="font-body text-body-md font-medium text-light-on-surface dark:text-dark-on-surface text-pretty leading-[1.6]">
        <InlineRichText text={q.question} />
      </p>

      <div className="flex flex-col gap-2" role="radiogroup" aria-label="Answer choices">
        {q.options.map((opt, optIdx) => {
          const isPicked = selectedOption === optIdx;
          const isRightOption = optIdx === safeCorrectIdx;
          const letter = String.fromCharCode(65 + optIdx);

          let rowStyle =
            'border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface hover:border-light-primary/60 dark:hover:border-dark-primary/60 text-light-on-surface dark:text-dark-on-surface';

          if (hasAnswered) {
            if (isRightOption) {
              rowStyle =
                'border-light-primary dark:border-dark-primary bg-light-primary/10 dark:bg-dark-primary/15 text-light-on-surface dark:text-dark-on-surface';
            } else if (isPicked && !isRightOption) {
              rowStyle =
                'border-light-error dark:border-red-400 bg-light-error-container/50 dark:bg-red-950/40 text-light-on-surface dark:text-dark-on-surface';
            } else {
              rowStyle =
                'border-light-outline-variant/60 dark:border-dark-outline-variant/60 bg-light-surface/60 dark:bg-dark-surface/50 text-light-on-surface-variant dark:text-dark-on-surface-variant opacity-75';
            }
          }

          return (
            <button
              key={optIdx}
              type="button"
              disabled={hasAnswered}
              onClick={() =>
                setSelectedByIdx((prev) => ({
                  ...prev,
                  [activeIndex]: optIdx,
                }))
              }
              className={`min-h-[44px] w-full text-left rounded-DEFAULT border px-3.5 py-2.5 flex items-start gap-3 transition-colors duration-state-change ease-state-change ${rowStyle} disabled:cursor-default`}
            >
              <span
                className={`mt-0.5 inline-flex items-center justify-center w-6 h-6 rounded-full font-mono text-mono-sm shrink-0 border ${
                  hasAnswered && isRightOption
                    ? 'border-light-primary bg-light-primary text-light-on-primary dark:border-dark-primary dark:bg-dark-primary dark:text-dark-on-primary'
                    : hasAnswered && isPicked && !isRightOption
                      ? 'border-light-error bg-light-error text-light-on-error'
                      : 'border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant'
                }`}
              >
                {hasAnswered && isRightOption ? '✓' : hasAnswered && isPicked ? '✕' : letter}
              </span>
              <span className="font-body text-body-sm sm:text-body-md text-pretty flex-1 leading-[1.5]">
                <InlineRichText text={opt} />
              </span>
            </button>
          );
        })}
      </div>

      {!hasAnswered && q.hint && (
        <div className="flex flex-col gap-1.5">
          <button
            type="button"
            onClick={() =>
              setShowHintByIdx((prev) => ({ ...prev, [activeIndex]: !prev[activeIndex] }))
            }
            className="self-start inline-flex items-center gap-1.5 font-label text-label-sm text-light-secondary dark:text-dark-secondary hover:underline min-h-[36px]"
          >
            <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
              lightbulb
            </span>
            <span>{showHintByIdx[activeIndex] ? 'Hide hint' : 'Need a hint?'}</span>
          </button>
          {showHintByIdx[activeIndex] && (
            <p className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 px-3.5 py-2.5 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              <InlineRichText text={q.hint} />
            </p>
          )}
        </div>
      )}

      {hasAnswered && (
        <div
          role="status"
          className={`rounded-DEFAULT border px-3.5 py-3 flex flex-col gap-1 ${
            isCorrect
              ? 'border-light-primary/40 dark:border-dark-primary/40 bg-light-primary/5 dark:bg-dark-primary/10'
              : 'border-light-secondary/40 dark:border-dark-secondary/40 bg-light-surface-container-low dark:bg-dark-surface-container'
          }`}
        >
          <div className="flex items-center gap-1.5 font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
            <span
              className={`material-symbols-outlined text-[17px] ${
                isCorrect
                  ? 'text-light-primary dark:text-dark-primary'
                  : 'text-light-secondary dark:text-dark-secondary'
              }`}
              aria-hidden="true"
            >
              {isCorrect ? 'check_circle' : 'info'}
            </span>
            <span>
              {isCorrect
                ? 'Spot on!'
                : `Not quite — option ${String.fromCharCode(65 + safeCorrectIdx)} is correct.`}
            </span>
          </div>
          {q.explanation && (
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant leading-[1.6]">
              <InlineRichText text={q.explanation} />
            </p>
          )}
        </div>
      )}

      {questions.length > 1 && (
        <footer className="flex items-center justify-between gap-2 pt-1">
          <button
            type="button"
            disabled={activeIndex <= 0}
            onClick={() => setActiveIndex((i) => Math.max(0, i - 1))}
            className="min-h-[38px] rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-3.5 py-1 font-label text-label-sm text-light-on-surface dark:text-dark-on-surface disabled:opacity-40"
          >
            Previous
          </button>
          <button
            type="button"
            disabled={activeIndex >= questions.length - 1}
            onClick={() => setActiveIndex((i) => Math.min(questions.length - 1, i + 1))}
            className="min-h-[38px] rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-4 py-1 font-label text-label-sm disabled:opacity-40"
          >
            Next question
          </button>
        </footer>
      )}
    </section>
  );
}

/**
 * 2. FlashcardDeckBlock (`apex-flashcards`)
 * Tap-to-flip active recall cards for terms, Latin legal maxims, case citations, or biological definitions.
 */
export function FlashcardDeckBlock({ payload }: { payload: FlashcardDeckPayload }) {
  const cards = Array.isArray(payload.cards)
    ? payload.cards.filter((c) => c && typeof c.front === 'string' && typeof c.back === 'string')
    : [];

  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [mastered, setMastered] = useState<Record<number, boolean>>({});
  const [order, setOrder] = useState<number[]>(() => cards.map((_, i) => i));

  useEffect(() => {
    setOrder(cards.map((_, i) => i));
    setIndex(0);
    setFlipped(false);
    setMastered({});
  }, [payload.title, cards.length]);

  if (cards.length === 0) return null;

  const actualCardIdx = order[index] ?? 0;
  const card = cards[actualCardIdx] || cards[0];
  const masteredCount = Object.values(mastered).filter(Boolean).length;

  const goTo = (nextIdx: number) => {
    setFlipped(false);
    setIndex(nextIdx);
  };

  const handleShuffle = () => {
    const next = [...order];
    for (let i = next.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [next[i], next[j]] = [next[j], next[i]];
    }
    setOrder(next);
    setIndex(0);
    setFlipped(false);
  };

  return (
    <section
      aria-label={payload.title || 'Active recall flashcards'}
      className="my-3 md:my-4 rounded-md border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-4 sm:p-5 flex flex-col gap-3.5 min-w-0"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="font-label text-label-sm uppercase tracking-wider text-light-primary dark:text-dark-primary">
            Flashcards · Active recall
          </div>
          <h4 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
            {payload.title}
          </h4>
          {payload.subtitle && (
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {payload.subtitle}
            </p>
          )}
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
            {index + 1} / {cards.length}
            {masteredCount > 0 ? ` · ${masteredCount} mastered` : ''}
          </span>
          {cards.length > 1 && (
            <button
              type="button"
              onClick={handleShuffle}
              className="min-h-[36px] inline-flex items-center gap-1 rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-2.5 py-1 font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-primary dark:hover:text-dark-primary"
            >
              <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                shuffle
              </span>
              <span>Shuffle</span>
            </button>
          )}
        </div>
      </header>

      <button
        type="button"
        onClick={() => setFlipped((f) => !f)}
        aria-pressed={flipped}
        className={`w-full min-h-[168px] rounded-md border p-5 sm:p-6 text-left flex flex-col justify-between gap-4 transition-colors duration-state-change ease-state-change cursor-pointer ${
          flipped
            ? 'border-light-primary/60 dark:border-dark-primary/60 bg-light-primary/[0.05] dark:bg-dark-primary/10'
            : 'border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface hover:border-light-primary/50 dark:hover:border-dark-primary/50'
        }`}
      >
        <div className="flex items-center justify-between gap-2 w-full">
          <span className="font-label text-label-sm uppercase tracking-wider text-light-secondary dark:text-dark-secondary">
            {flipped ? 'Answer / Explanation' : card.tag || 'Prompt — think before flipping'}
          </span>
          {mastered[actualCardIdx] && (
            <span className="inline-flex items-center gap-1 font-label text-label-sm text-light-primary dark:text-dark-primary">
              <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                check_circle
              </span>
              <span>Got it</span>
            </span>
          )}
        </div>

        <div className="font-body text-body-md sm:text-body-lg text-light-on-surface dark:text-dark-on-surface text-pretty leading-[1.6]">
          <InlineRichText text={flipped ? card.back : card.front} />
        </div>

        <div className="flex items-center justify-between gap-2 w-full text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-sm">
          <span>
            {!flipped && card.hint ? (
              <>
                Hint: <InlineRichText text={card.hint} />
              </>
            ) : (
              ''
            )}
          </span>
          <span className="inline-flex items-center gap-1 shrink-0">
            <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
              flip
            </span>
            <span>{flipped ? 'Tap to see prompt' : 'Tap to reveal answer'}</span>
          </span>
        </div>
      </button>

      <footer className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={index <= 0}
            onClick={() => goTo(Math.max(0, index - 1))}
            className="min-h-[40px] rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-3.5 py-1.5 font-label text-label-sm text-light-on-surface dark:text-dark-on-surface disabled:opacity-40"
          >
            Prev
          </button>
          <button
            type="button"
            disabled={index >= cards.length - 1}
            onClick={() => goTo(Math.min(cards.length - 1, index + 1))}
            className="min-h-[40px] rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-3.5 py-1.5 font-label text-label-sm text-light-on-surface dark:text-dark-on-surface disabled:opacity-40"
          >
            Next
          </button>
        </div>

        {flipped && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setMastered((prev) => ({ ...prev, [actualCardIdx]: false }));
                if (index < cards.length - 1) goTo(index + 1);
                else setFlipped(false);
              }}
              className="min-h-[40px] rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-3.5 py-1.5 font-label text-label-sm text-light-secondary dark:text-dark-secondary hover:bg-light-surface-container"
            >
              Review again
            </button>
            <button
              type="button"
              onClick={() => {
                setMastered((prev) => ({ ...prev, [actualCardIdx]: true }));
                if (index < cards.length - 1) goTo(index + 1);
                else setFlipped(false);
              }}
              className="min-h-[40px] rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-4 py-1.5 font-label text-label-sm hover:opacity-95"
            >
              Got it
            </button>
          </div>
        )}
      </footer>
    </section>
  );
}

/**
 * 3. CaseBriefBlock (`apex-case`)
 * Law Case Brief (Facts -> Issue -> Ratio -> Obiter -> Held) & IRAC problem walkthrough
 * with active Recall Mode (tap sections to test yourself) and interactive Element Checklist.
 */
export function CaseBriefBlock({ payload }: { payload: CaseBriefPayload }) {
  const sections = useMemo<CaseBriefSection[]>(() => {
    if (Array.isArray(payload.sections) && payload.sections.length > 0) {
      return payload.sections.filter((s) => s && s.label && s.content);
    }
    const built: CaseBriefSection[] = [];
    if (payload.facts) built.push({ label: 'Facts', content: payload.facts });
    if (payload.issue) built.push({ label: 'Issue', content: payload.issue });
    if (payload.rule) built.push({ label: 'Rule / Legal Principle', content: payload.rule });
    if (payload.ratio) built.push({ label: 'Ratio Decidendi', content: payload.ratio });
    if (payload.obiter) built.push({ label: 'Obiter Dicta', content: payload.obiter });
    if (payload.application) built.push({ label: 'Application', content: payload.application });
    if (payload.held) built.push({ label: 'Held / Decision', content: payload.held });
    if (payload.conclusion) built.push({ label: 'Conclusion', content: payload.conclusion });
    return built;
  }, [payload]);

  const elements = Array.isArray(payload.elements) ? payload.elements : [];
  const [recallMode, setRecallMode] = useState(false);
  const [revealedIdx, setRevealedIdx] = useState<Record<number, boolean>>({});
  const [checkedElements, setCheckedElements] = useState<Record<number, boolean>>(() => {
    const init: Record<number, boolean> = {};
    elements.forEach((el, idx) => {
      if (el.satisfied) init[idx] = true;
    });
    return init;
  });

  if (sections.length === 0 && elements.length === 0) return null;

  const modeLabel =
    payload.mode === 'irac'
      ? 'IRAC Problem Walkthrough'
      : payload.mode === 'checklist'
        ? 'Elements & Legal Test'
        : 'Case Brief & Legal Analysis';

  return (
    <section
      aria-label={payload.title || modeLabel}
      className="my-3 md:my-4 rounded-md border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-4 sm:p-5 flex flex-col gap-4 min-w-0"
    >
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-light-outline-variant/60 dark:border-dark-outline-variant/60 pb-3">
        <div className="min-w-0 flex-1">
          <div className="font-label text-label-sm uppercase tracking-wider text-light-secondary dark:text-dark-secondary">
            {modeLabel}
            {payload.courtOrContext ? ` · ${payload.courtOrContext}` : ''}
          </div>
          <h4 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface mt-0.5 text-pretty">
            {payload.title}
          </h4>
          {payload.citation && (
            <p className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
              {payload.citation}
            </p>
          )}
        </div>

        {sections.length > 1 && (
          <button
            type="button"
            onClick={() => {
              setRecallMode((prev) => !prev);
              setRevealedIdx({});
            }}
            className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 font-label text-label-sm shrink-0 transition-colors ${
              recallMode
                ? 'border-light-primary bg-light-primary text-light-on-primary dark:border-dark-primary dark:bg-dark-primary dark:text-dark-on-primary'
                : 'border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container'
            }`}
          >
            <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
              {recallMode ? 'visibility' : 'psychology_alt'}
            </span>
            <span>{recallMode ? 'Show all' : 'Self-test recall'}</span>
          </button>
        )}
      </header>

      {sections.length > 0 && (
        <div className="flex flex-col gap-2.5">
          {sections.map((sec, idx) => {
            // Keep the first section (Facts) visible in Recall Mode so the student has context to recall Issue/Rule/Ratio/Held
            const isHidden = recallMode && idx > 0 && !revealedIdx[idx];
            return (
              <div
                key={`${sec.label}-${idx}`}
                className="rounded-DEFAULT border border-light-outline-variant/70 dark:border-dark-outline-variant/70 bg-light-surface dark:bg-dark-surface p-3.5 flex flex-col gap-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-label text-label-sm uppercase tracking-wider text-light-primary dark:text-dark-primary">
                    {sec.label}
                  </span>
                  {recallMode && idx > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setRevealedIdx((prev) => ({ ...prev, [idx]: !prev[idx] }))
                      }
                      className="font-label text-label-sm text-light-secondary dark:text-dark-secondary hover:underline"
                    >
                      {isHidden ? 'Tap to reveal' : 'Hide'}
                    </button>
                  )}
                </div>

                {isHidden ? (
                  <button
                    type="button"
                    onClick={() => setRevealedIdx((prev) => ({ ...prev, [idx]: true }))}
                    className="min-h-[42px] w-full text-left rounded-sm border border-dashed border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low/70 dark:bg-dark-surface-container/60 px-3 py-2 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:border-light-primary/60"
                  >
                    Recall the {sec.label.toLowerCase()} in your head first, then tap to check...
                  </button>
                ) : (
                  <p className="font-body text-body-sm sm:text-body-md text-light-on-surface dark:text-dark-on-surface leading-[1.6] text-pretty">
                    <InlineRichText text={sec.content} />
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {elements.length > 0 && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-label text-label-sm uppercase tracking-wider text-light-primary dark:text-dark-primary">
              Required elements checklist
            </span>
            <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
              {Object.values(checkedElements).filter(Boolean).length} / {elements.length} checked
            </span>
          </div>
          <div className="flex flex-col gap-1.5">
            {elements.map((el, idx) => {
              const checked = Boolean(checkedElements[idx]);
              return (
                <button
                  key={`${el.label}-${idx}`}
                  type="button"
                  onClick={() =>
                    setCheckedElements((prev) => ({ ...prev, [idx]: !prev[idx] }))
                  }
                  className={`min-h-[44px] w-full text-left rounded-DEFAULT border px-3.5 py-2.5 flex items-start gap-3 transition-colors ${
                    checked
                      ? 'border-light-primary/50 dark:border-dark-primary/50 bg-light-primary/[0.06] dark:bg-dark-primary/10'
                      : 'border-light-outline-variant/70 dark:border-dark-outline-variant/70 bg-light-surface dark:bg-dark-surface'
                  }`}
                >
                  <span
                    className={`material-symbols-outlined text-[20px] mt-0.5 shrink-0 ${
                      checked
                        ? 'text-light-primary dark:text-dark-primary'
                        : 'text-light-outline dark:text-dark-outline'
                    }`}
                    aria-hidden="true"
                  >
                    {checked ? 'check_box' : 'check_box_outline_blank'}
                  </span>
                  <div className="flex flex-col gap-0.5 min-w-0">
                    <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                      {el.label}
                    </span>
                    {el.detail && (
                      <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        {el.detail}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {payload.takeaway && (
        <p className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container px-3.5 py-2.5 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface">
          <strong className="font-medium text-light-primary dark:text-dark-primary">Exam takeaway: </strong>
          <InlineRichText text={payload.takeaway} />
        </p>
      )}
    </section>
  );
}

/**
 * 4. CompareMatrixBlock (`apex-compare`)
 * Side-by-side comparison cards/table for Biology, Law, Economics, Humanities, etc.
 * Includes a "Quiz me on differences" recall toggle that hides cells until tapped.
 */
export function CompareMatrixBlock({ payload }: { payload: CompareMatrixPayload }) {
  const rows = Array.isArray(payload.rows)
    ? payload.rows.filter((r) => r && r.criterion && (r.left || r.right))
    : [];

  const [quizMode, setQuizMode] = useState(false);
  const [revealedCells, setRevealedCells] = useState<Record<string, boolean>>({});

  if (rows.length === 0) return null;

  const toggleCell = (key: string) => {
    setRevealedCells((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <section
      aria-label={payload.title || 'Comparison matrix'}
      className="my-3 md:my-4 rounded-md border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-4 sm:p-5 flex flex-col gap-3.5 min-w-0"
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="font-label text-label-sm uppercase tracking-wider text-light-primary dark:text-dark-primary">
            Compare &amp; contrast
          </div>
          <h4 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
            {payload.title}
          </h4>
          {payload.subtitle && (
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {payload.subtitle}
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            setQuizMode((prev) => !prev);
            setRevealedCells({});
          }}
          className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 font-label text-label-sm shrink-0 transition-colors ${
            quizMode
              ? 'border-light-primary bg-light-primary text-light-on-primary dark:border-dark-primary dark:bg-dark-primary dark:text-dark-on-primary'
              : 'border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container'
          }`}
        >
          <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
            {quizMode ? 'visibility' : 'quiz'}
          </span>
          <span>{quizMode ? 'Reveal all' : 'Test differences'}</span>
        </button>
      </header>

      <div className="flex flex-col gap-2.5">
        <div className="hidden sm:grid grid-cols-12 gap-3 px-3 py-2 rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container font-label text-label-sm uppercase tracking-wider text-light-on-surface-variant dark:text-dark-on-surface-variant">
          <span className="col-span-3">Dimension</span>
          <span className="col-span-4 text-light-primary dark:text-dark-primary">
            {payload.leftTitle}
          </span>
          <span className="col-span-5 text-light-secondary dark:text-dark-secondary">
            {payload.rightTitle}
          </span>
        </div>

        {rows.map((row, idx) => {
          const leftKey = `L-${idx}`;
          const rightKey = `R-${idx}`;
          const hideLeft = quizMode && !revealedCells[leftKey];
          const hideRight = quizMode && !revealedCells[rightKey];

          return (
            <div
              key={`${row.criterion}-${idx}`}
              className="rounded-DEFAULT border border-light-outline-variant/70 dark:border-dark-outline-variant/70 bg-light-surface dark:bg-dark-surface p-3 grid grid-cols-1 sm:grid-cols-12 gap-2.5 sm:gap-3 items-start"
            >
              <div className="sm:col-span-3 font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                <InlineRichText text={row.criterion} />
              </div>

              <div className="sm:col-span-4 flex flex-col gap-1">
                <span className="sm:hidden font-label text-label-sm text-light-primary dark:text-dark-primary">
                  {payload.leftTitle}
                </span>
                {hideLeft ? (
                  <button
                    type="button"
                    onClick={() => toggleCell(leftKey)}
                    className="min-h-[38px] w-full text-left rounded-sm border border-dashed border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low/70 dark:bg-dark-surface-container/60 px-2.5 py-1.5 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:border-light-primary/60"
                  >
                    Tap to reveal
                  </button>
                ) : (
                  <p className="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface leading-[1.55]">
                    <InlineRichText text={row.left} />
                  </p>
                )}
              </div>

              <div className="sm:col-span-5 flex flex-col gap-1">
                <span className="sm:hidden font-label text-label-sm text-light-secondary dark:text-dark-secondary">
                  {payload.rightTitle}
                </span>
                {hideRight ? (
                  <button
                    type="button"
                    onClick={() => toggleCell(rightKey)}
                    className="min-h-[38px] w-full text-left rounded-sm border border-dashed border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low/70 dark:bg-dark-surface-container/60 px-2.5 py-1.5 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:border-light-secondary/60"
                  >
                    Tap to reveal
                  </button>
                ) : (
                  <p className="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface leading-[1.55]">
                    <InlineRichText text={row.right} />
                  </p>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {payload.takeaway && (
        <p className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container px-3.5 py-2.5 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface">
          <strong className="font-medium text-light-primary dark:text-dark-primary">Key distinction: </strong>
          <InlineRichText text={payload.takeaway} />
        </p>
      )}
    </section>
  );
}

/**
 * 5. TimelineProcessBlock (`apex-timeline`)
 * Interactive step-through scrubber + Play/Pause for biological cycles, physiological mechanisms,
 * constitutional/historical timelines, or procedural stages.
 */
export function TimelineProcessBlock({ payload }: { payload: TimelinePayload }) {
  const steps = Array.isArray(payload.steps)
    ? payload.steps.filter((s) => s && s.title && s.summary)
    : [];

  const [activeIdx, setActiveIdx] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);

  useEffect(() => {
    setActiveIdx(0);
    setIsPlaying(false);
  }, [payload.title, steps.length]);

  useEffect(() => {
    if (!isPlaying || steps.length <= 1) return;
    const timer = window.setInterval(() => {
      setActiveIdx((prev) => {
        if (prev + 1 >= steps.length) {
          if (payload.isCycle) return 0;
          setIsPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 2400);
    return () => window.clearInterval(timer);
  }, [isPlaying, steps.length, payload.isCycle]);

  if (steps.length === 0) return null;

  const current = steps[Math.min(activeIdx, steps.length - 1)];

  return (
    <section
      aria-label={payload.title || 'Interactive process timeline'}
      className="my-3 md:my-4 rounded-md border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-4 sm:p-5 flex flex-col gap-4 min-w-0"
    >
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="font-label text-label-sm uppercase tracking-wider text-light-primary dark:text-dark-primary">
            {payload.isCycle ? 'Interactive cycle' : 'Process & timeline'}
          </div>
          <h4 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
            {payload.title}
          </h4>
          {payload.subtitle && (
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {payload.subtitle}
            </p>
          )}
        </div>
        <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums shrink-0">
          Stage {activeIdx + 1} / {steps.length}
        </span>
      </header>

      {/* Stage selector rail */}
      <div className="flex items-stretch gap-2 overflow-x-auto pb-1">
        {steps.map((st, idx) => {
          const isActive = idx === activeIdx;
          const isPast = idx < activeIdx;
          return (
            <button
              key={`${st.stage}-${idx}`}
              type="button"
              onClick={() => {
                setIsPlaying(false);
                setActiveIdx(idx);
              }}
              className={`min-h-[44px] shrink-0 rounded-DEFAULT border px-3 py-2 text-left flex flex-col justify-center gap-0.5 transition-colors ${
                isActive
                  ? 'border-light-primary dark:border-dark-primary bg-light-primary text-light-on-primary dark:bg-dark-primary dark:text-dark-on-primary'
                  : isPast
                    ? 'border-light-primary/40 dark:border-dark-primary/40 bg-light-primary/[0.06] dark:bg-dark-primary/10 text-light-on-surface dark:text-dark-on-surface'
                    : 'border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-light-on-surface-variant dark:text-dark-on-surface-variant hover:border-light-primary/50'
              }`}
            >
              <span className="font-mono text-[11px] opacity-85">
                {st.stage || `Step ${idx + 1}`}
              </span>
              <span className="font-label text-label-sm whitespace-nowrap">{st.title}</span>
            </button>
          );
        })}
      </div>

      {/* Active stage detail card */}
      <div className="rounded-DEFAULT border border-light-outline-variant/80 dark:border-dark-outline-variant/80 bg-light-surface dark:bg-dark-surface p-4 flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-mono-sm text-light-secondary dark:text-dark-secondary">
            {current.stage || `Stage ${activeIdx + 1}`}
          </span>
          <span className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
            {current.title}
          </span>
        </div>
        <p className="font-body text-body-md text-light-on-surface dark:text-dark-on-surface leading-[1.6] text-pretty">
          <InlineRichText text={current.summary} />
        </p>
        {current.keyDetail && (
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant border-l-2 border-light-primary dark:border-dark-primary pl-3 mt-1">
            <InlineRichText text={current.keyDetail} />
          </p>
        )}
        {current.outcome && (
          <div className="font-label text-label-sm text-light-primary dark:text-dark-primary pt-1">
            Result → <InlineRichText text={current.outcome} />
          </div>
        )}
      </div>

      {/* Playback & scrubber controls */}
      <footer className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (!payload.isCycle && activeIdx >= steps.length - 1) setActiveIdx(0);
              setIsPlaying((p) => !p);
            }}
            className="min-h-[38px] inline-flex items-center gap-1 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-3.5 py-1.5 font-label text-label-sm"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              {isPlaying ? 'pause' : 'play_arrow'}
            </span>
            <span>{isPlaying ? 'Pause' : 'Play'}</span>
          </button>
          <button
            type="button"
            disabled={activeIdx <= 0}
            onClick={() => {
              setIsPlaying(false);
              setActiveIdx((i) => Math.max(0, i - 1));
            }}
            className="min-h-[38px] rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-3 py-1.5 font-label text-label-sm text-light-on-surface dark:text-dark-on-surface disabled:opacity-40"
          >
            Prev
          </button>
          <button
            type="button"
            disabled={!payload.isCycle && activeIdx >= steps.length - 1}
            onClick={() => {
              setIsPlaying(false);
              setActiveIdx((i) => (i + 1 >= steps.length ? 0 : i + 1));
            }}
            className="min-h-[38px] rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-3 py-1.5 font-label text-label-sm text-light-on-surface dark:text-dark-on-surface disabled:opacity-40"
          >
            Next stage
          </button>
        </div>

        <input
          type="range"
          min={0}
          max={Math.max(0, steps.length - 1)}
          step={1}
          value={activeIdx}
          aria-label={`Timeline stage ${activeIdx + 1} of ${steps.length}`}
          onChange={(e) => {
            setIsPlaying(false);
            setActiveIdx(Number(e.target.value));
          }}
          className="flex-1 min-w-[140px] max-w-xs accent-light-primary dark:accent-dark-primary cursor-pointer"
        />
      </footer>

      {payload.caption && (
        <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
          {payload.caption}
        </p>
      )}
    </section>
  );
}
