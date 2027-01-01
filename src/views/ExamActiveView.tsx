import { ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import { ExamAttempt, TopicPerformance, UserSettings, Workspace } from '../types';
import { gradeTheoryApi } from '../lib/api';
import { prepareImageUpload } from '../lib/imageUtils';
import { useVoiceDictation } from '../lib/useVoiceDictation';
import { OptionRichText, QuestionRichText } from '../components/QuestionRichText';

interface ExamActiveViewProps {
  workspace: Workspace;
  attempt: ExamAttempt;
  userSettings: UserSettings;
  onSaveAttempt: (updated: ExamAttempt) => void;
  onCompleteAttempt: (completed: ExamAttempt) => void;
  onExitWithoutSubmit: () => void;
}

const MATH_SYMBOLS = ['λ', 'ℝ', '∈', '⁻¹', '×', '→', '≠', '∑', '∫', '≤', '≥'];

function formatCountdown(seconds: number): string {
  const clamped = Math.max(0, seconds);
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function ExamActiveView({
  workspace,
  attempt,
  userSettings,
  onSaveAttempt,
  onCompleteAttempt,
  onExitWithoutSubmit,
}: ExamActiveViewProps) {
  const hasObjective = attempt.objectiveQuestions.length > 0;
  const hasTheory = attempt.theoryQuestions.length > 0;
  const isMixed = hasObjective && hasTheory;

  const [section, setSection] = useState<'objective' | 'theory'>(
    hasObjective ? 'objective' : 'theory'
  );
  const [questionIdx, setQuestionIdx] = useState(0);
  const [showSubmitConfirm, setShowSubmitConfirm] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const activeDictationTargetRef = useRef<string | null>(null);

  const [elapsedSeconds, setElapsedSeconds] = useState(attempt.timeUsedSeconds || 0);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const attemptRef = useRef(attempt);
  attemptRef.current = attempt;

  const elapsedRef = useRef(elapsedSeconds);
  elapsedRef.current = elapsedSeconds;

  const hasAutoSubmittedRef = useRef(false);

  // Live timer & autosave
  useEffect(() => {
    const interval = window.setInterval(() => {
      setElapsedSeconds((prev) => {
        const next = prev + 1;
        if (
          attemptRef.current.timeLimitSeconds !== null &&
          next >= attemptRef.current.timeLimitSeconds &&
          !hasAutoSubmittedRef.current
        ) {
          hasAutoSubmittedRef.current = true;
          void handleFinalizeExam(true, next);
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Periodic autosave of elapsed time every 10 seconds
  useEffect(() => {
    const saver = window.setInterval(() => {
      if (attemptRef.current.status === 'in_progress') {
        onSaveAttempt({ ...attemptRef.current, timeUsedSeconds: elapsedRef.current });
      }
    }, 10000);
    return () => window.clearInterval(saver);
  }, [onSaveAttempt]);

  const activeList =
    section === 'objective' ? attempt.objectiveQuestions : attempt.theoryQuestions;
  const currentQuestion = activeList[questionIdx] || activeList[0];

  const isObjAnswered = (id: string) => attempt.objectiveAnswers[id] !== undefined;
  const isTheoryAnswered = (id: string) => {
    const ans = attempt.theoryAnswers[id];
    return Boolean(ans && (ans.text.trim().length > 0 || ans.attachmentBase64));
  };

  const totalCount = attempt.objectiveQuestions.length + attempt.theoryQuestions.length;
  const answeredCount = useMemo(() => {
    const objDone = attempt.objectiveQuestions.filter((q) => isObjAnswered(q.id)).length;
    const thDone = attempt.theoryQuestions.filter((q) => isTheoryAnswered(q.id)).length;
    return objDone + thDone;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt.objectiveAnswers, attempt.theoryAnswers, attempt.objectiveQuestions, attempt.theoryQuestions]);

  const unansweredCount = totalCount - answeredCount;

  const provenanceBadgeLabel = useMemo(() => {
    const all = [...attempt.objectiveQuestions, ...attempt.theoryQuestions];
    const hasVerified = all.some((q) => q.provenance === 'verified_past_question');
    const hasPastStyle = all.some((q) => q.provenance === 'past_paper_style');
    const hasNotePractice = all.some((q) => q.provenance === 'course_note_practice');
    const hasGen = all.some((q) => q.provenance === 'generated_practice');

    if (hasVerified && (hasPastStyle || hasNotePractice || hasGen)) return 'Mixed provenance';
    if (hasVerified) return 'Verified past paper';
    if (hasPastStyle && hasNotePractice) return 'Past-style + note practice';
    if (hasPastStyle) return 'Past-paper style';
    if (hasNotePractice) return 'Course-note practice';
    return 'AI-generated practice';
  }, [attempt.objectiveQuestions, attempt.theoryQuestions]);

  const handleSelectObjectiveOption = (qId: string, optionIdx: number) => {
    onSaveAttempt({
      ...attempt,
      timeUsedSeconds: elapsedSeconds,
      objectiveAnswers: {
        ...attempt.objectiveAnswers,
        [qId]: optionIdx,
      },
    });
  };

  const handleUpdateTheoryText = (qId: string, text: string) => {
    const prev = attempt.theoryAnswers[qId] || { text: '' };
    onSaveAttempt({
      ...attempt,
      timeUsedSeconds: elapsedSeconds,
      theoryAnswers: {
        ...attempt.theoryAnswers,
        [qId]: { ...prev, text },
      },
    });
  };

  const handleInsertSymbol = (qId: string, symbol: string) => {
    const el = textareaRef.current;
    const currentText = attempt.theoryAnswers[qId]?.text || '';
    if (!el) {
      handleUpdateTheoryText(qId, currentText + symbol);
      return;
    }
    const start = el.selectionStart ?? currentText.length;
    const end = el.selectionEnd ?? currentText.length;
    const next = currentText.slice(0, start) + symbol + currentText.slice(end);
    handleUpdateTheoryText(qId, next);
    window.requestAnimationFrame(() => {
      el.focus();
      const pos = start + symbol.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const handleTheoryImageUpload = async (qId: string, e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setSubmitError('');
    try {
      const prepared = await prepareImageUpload(file);
      const prev = attempt.theoryAnswers[qId] || { text: '' };
      onSaveAttempt({
        ...attempt,
        timeUsedSeconds: elapsedSeconds,
        theoryAnswers: {
          ...attempt.theoryAnswers,
          [qId]: {
            ...prev,
            attachmentName: prepared.name,
            attachmentBase64: prepared.base64,
            attachmentMimeType: prepared.mimeType,
            attachmentSizeLabel: prepared.sizeLabel,
          },
        },
      });
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Could not attach handwritten image. Please try another file.'
      );
    }
  };

  const handleRemoveTheoryImage = (qId: string) => {
    const prev = attempt.theoryAnswers[qId];
    if (!prev) return;
    onSaveAttempt({
      ...attempt,
      timeUsedSeconds: elapsedSeconds,
      theoryAnswers: {
        ...attempt.theoryAnswers,
        [qId]: {
          text: prev.text,
        },
      },
    });
  };

  const handleToggleFlag = (qId: string) => {
    const flagged = attempt.flaggedIds.includes(qId);
    const nextFlags = flagged
      ? attempt.flaggedIds.filter((id) => id !== qId)
      : [...attempt.flaggedIds, qId];
    onSaveAttempt({
      ...attempt,
      timeUsedSeconds: elapsedSeconds,
      flaggedIds: nextFlags,
    });
  };

  const voice = useVoiceDictation({
    workspaceId: workspace.id,
    onTranscript: (transcript) => {
      const targetId = activeDictationTargetRef.current || currentQuestion?.id;
      if (!targetId) return;
      const prevAns = attemptRef.current.theoryAnswers[targetId] || { text: '' };
      const nextText = prevAns.text ? `${prevAns.text} ${transcript}` : transcript;
      onSaveAttempt({
        ...attemptRef.current,
        timeUsedSeconds: elapsedRef.current,
        theoryAnswers: {
          ...attemptRef.current.theoryAnswers,
          [targetId]: { ...prevAns, text: nextText },
        },
      });
    },
    onError: (message) => {
      setSubmitError(message);
    },
  });

  const toggleDictation = (qId: string) => {
    setSubmitError('');
    activeDictationTargetRef.current = qId;
    void voice.toggleDictation();
  };

  const handleFinalizeExam = async (expiredByTimer = false, overrideElapsed?: number) => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    setSubmitError('');
    setShowSubmitConfirm(false);

    const current = attemptRef.current;
    const finalElapsed = overrideElapsed ?? elapsedRef.current;

    try {
      // 1. Score Objective Questions deterministically
      let objScore: ExamAttempt['objectiveScore'] = undefined;
      if (current.objectiveQuestions.length > 0) {
        let earned = 0;
        let total = 0;
        let correct = 0;
        let incorrect = 0;
        let unanswered = 0;

        for (const q of current.objectiveQuestions) {
          total += q.marks;
          const ans = current.objectiveAnswers[q.id];
          if (ans === undefined) {
            unanswered += 1;
          } else if (ans === q.correctIndex) {
            earned += q.marks;
            correct += 1;
          } else {
            incorrect += 1;
          }
        }
        objScore = { earned, total, correct, incorrect, unanswered };
      }

      // 2. Grade Theory Questions via AI against marking guide
      let theoryScore: ExamAttempt['theoryScore'] = undefined;
      if (current.theoryQuestions.length > 0) {
        const res = await gradeTheoryApi({
          items: current.theoryQuestions.map((q) => {
            const ans = current.theoryAnswers[q.id];
            return {
              id: q.id,
              topicTitle: q.topicTitle,
              partAPrompt: q.partAPrompt,
              partBPrompt: q.partBPrompt,
              subParts: q.subParts,
              maxMarks: q.marks,
              markingGuide: q.markingGuide,
              studentAnswer: ans?.text || '',
              imageBase64: ans?.attachmentBase64,
              imageMimeType: ans?.attachmentMimeType,
            };
          }),
        });

        const perQuestion: Record<string, { marksAwarded: number; maxMarks: number; feedback: string }> = {};
        let earned = 0;
        let total = 0;

        for (const g of res.graded) {
          perQuestion[g.id] = {
            marksAwarded: g.marksAwarded,
            maxMarks: g.maxMarks,
            feedback: g.feedback,
          };
          earned += g.marksAwarded;
          total += g.maxMarks;
        }

        theoryScore = {
          earned,
          total,
          aiAssisted: true,
          perQuestion,
        };
      }

      // 3. Aggregate Topic-level scores strictly from tagged topicTitle
      const topicMap = new Map<string, { earned: number; total: number }>();
      for (const q of current.objectiveQuestions) {
        if (!q.topicTitle) continue;
        const entry = topicMap.get(q.topicTitle) || { earned: 0, total: 0 };
        entry.total += q.marks;
        if (current.objectiveAnswers[q.id] === q.correctIndex) {
          entry.earned += q.marks;
        }
        topicMap.set(q.topicTitle, entry);
      }
      for (const q of current.theoryQuestions) {
        if (!q.topicTitle) continue;
        const entry = topicMap.get(q.topicTitle) || { earned: 0, total: 0 };
        entry.total += q.marks;
        entry.earned += theoryScore?.perQuestion[q.id]?.marksAwarded ?? 0;
        topicMap.set(q.topicTitle, entry);
      }

      const topicResults: TopicPerformance[] = Array.from(topicMap.entries()).map(
        ([topicTitle, data]) => ({
          topicTitle,
          earnedMarks: data.earned,
          totalMarks: data.total,
          percent: data.total > 0 ? Math.round((data.earned / data.total) * 100) : 0,
        })
      );

      const completed: ExamAttempt = {
        ...current,
        status: expiredByTimer ? 'expired' : 'submitted',
        submittedAt: new Date().toISOString(),
        timeUsedSeconds: finalElapsed,
        objectiveScore: objScore,
        theoryScore,
        topicResults,
      };

      onCompleteAttempt(completed);
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : 'Could not complete theory grading right now. Your answers remain autosaved—please try submitting again.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const remainingSeconds =
    attempt.timeLimitSeconds !== null
      ? Math.max(0, attempt.timeLimitSeconds - elapsedSeconds)
      : null;

  const isLowTime = remainingSeconds !== null && remainingSeconds <= 300;
  const isQuiz = attempt.config.mode === 'quiz';
  const headerTitle =
    attempt.config.format === 'theory'
      ? `${workspace.courseCode || workspace.title} — ${isQuiz ? 'Theory Topic Quiz' : 'Theory Practice Exam'}`
      : `${workspace.courseCode || workspace.title} — ${isQuiz ? 'Topic Quiz' : 'Practice Exam'}`;

  const totalTheoryMarks = attempt.theoryQuestions.reduce((acc, q) => acc + q.marks, 0);

  return (
    <div className="min-h-screen flex flex-col bg-light-surface dark:bg-dark-surface">
      {/* Dedicated Distraction-Free Exam Header */}
      <header className="sticky top-0 z-30 pt-[env(safe-area-inset-top)] bg-light-surface-container-lowest dark:bg-dark-surface-container-low border-b border-light-outline-variant dark:border-dark-outline-variant">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 h-14 md:h-16 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={onExitWithoutSubmit}
              aria-label="Save and exit exam"
              className="inline-flex items-center justify-center w-10 h-10 rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container shrink-0"
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                arrow_back
              </span>
            </button>
            <h1 className="font-headline text-body-lg sm:text-headline-sm font-semibold text-light-on-surface dark:text-dark-on-surface truncate">
              {headerTitle}
            </h1>
            <span
              role="status"
              className="hidden lg:inline-flex items-center gap-1.5 rounded-full bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant px-3 py-1 font-label text-label-md shrink-0"
            >
              {provenanceBadgeLabel}
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-4 md:gap-5 shrink-0">
            <div className="hidden lg:flex items-center gap-1.5 text-light-on-surface-variant dark:text-dark-on-surface-variant">
              <span
                className="material-symbols-outlined text-[18px] text-light-primary dark:text-dark-primary"
                aria-hidden="true"
              >
                cloud_done
              </span>
              <span className="font-body text-body-sm">Autosaved</span>
            </div>

            <div
              className={`inline-flex items-center gap-1.5 sm:gap-2 rounded-full border px-2.5 sm:px-4 py-1 sm:py-1.5 ${
                isLowTime
                  ? 'bg-light-secondary-container border-light-secondary text-light-on-secondary-container'
                  : 'bg-light-surface-container-low dark:bg-dark-surface-container border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface'
              }`}
            >
              <span className="material-symbols-outlined text-[16px] sm:text-[18px]" aria-hidden="true">
                timer
              </span>
              <span className="font-mono text-mono-sm sm:text-mono-md tabular-nums">
                {remainingSeconds !== null ? formatCountdown(remainingSeconds) : formatCountdown(elapsedSeconds)}
              </span>
            </div>

            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => {
                if (unansweredCount > 0) {
                  setShowSubmitConfirm(true);
                } else {
                  void handleFinalizeExam(false);
                }
              }}
              className="inline-flex items-center justify-center gap-2 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-3.5 sm:px-5 py-1.5 sm:py-2 font-label text-label-md sm:text-label-lg transition-colors duration-state-change ease-state-change hover:bg-light-primary-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary disabled:opacity-60 whitespace-nowrap"
            >
              {isSubmitting ? (
                <span>Grading...</span>
              ) : (
                <>
                  <span className="sm:hidden">Submit</span>
                  <span className="hidden sm:inline">Submit exam</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Exam Workspace Grid */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 pt-4 pb-28 md:py-8 grid grid-cols-1 md:grid-cols-12 gap-5 lg:gap-8 items-start">
        {/* Left: Question Area (7 cols on tablet, 8 cols on desktop) */}
        <div className="md:col-span-7 lg:col-span-8 flex flex-col gap-5 lg:gap-6 min-w-0">
          {/* Mobile Provenance & Autosave Strip */}
          <div className="flex lg:hidden items-center justify-between gap-2">
            <span
              role="status"
              className="inline-flex items-center rounded-full bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant px-2.5 py-0.5 font-label text-label-md"
            >
              {provenanceBadgeLabel}
            </span>
            <div className="flex items-center gap-1 text-light-on-surface-variant dark:text-dark-on-surface-variant">
              <span className="material-symbols-outlined text-[16px] text-light-primary dark:text-dark-primary" aria-hidden="true">
                cloud_done
              </span>
              <span className="font-body text-body-sm">Autosaved</span>
            </div>
          </div>

          {/* Section Switcher / Paper Header Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4 pb-3 lg:pb-4 border-b border-light-outline-variant dark:border-dark-outline-variant">
            {isMixed ? (
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar max-w-full" role="tablist" aria-label="Exam sections">
                <button
                  type="button"
                  role="tab"
                  aria-selected={section === 'objective'}
                  onClick={() => {
                    setSection('objective');
                    setQuestionIdx(0);
                  }}
                  className={
                    section === 'objective'
                      ? 'rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-4 py-1.5 font-label text-label-md whitespace-nowrap'
                      : 'rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant px-4 py-1.5 font-label text-label-md hover:bg-light-surface-container-low whitespace-nowrap'
                  }
                >
                  Section A: Objective ({attempt.objectiveQuestions.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={section === 'theory'}
                  onClick={() => {
                    setSection('theory');
                    setQuestionIdx(0);
                  }}
                  className={
                    section === 'theory'
                      ? 'rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-4 py-1.5 font-label text-label-md whitespace-nowrap'
                      : 'rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant px-4 py-1.5 font-label text-label-md hover:bg-light-surface-container-low whitespace-nowrap'
                  }
                >
                  Section B: Theory ({attempt.theoryQuestions.length})
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-3">
                <span className="rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-4 py-1.5 font-label text-label-md">
                  {section === 'theory'
                    ? `Theory Paper · ${attempt.theoryQuestions.length} Questions`
                    : `Objective Paper · ${attempt.objectiveQuestions.length} Questions`}
                </span>
                {section === 'theory' && (
                  <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                    {totalTheoryMarks} marks total
                  </span>
                )}
              </div>
            )}

            <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
              {unansweredCount} unanswered overall
            </span>
          </div>

          {submitError && (
            <div
              role="alert"
              className="rounded-DEFAULT bg-light-error-container text-light-on-error-container px-4 py-3 font-body text-body-sm"
            >
              {submitError}
            </div>
          )}

          {/* Question Card */}
          {currentQuestion && currentQuestion.kind === 'objective' && (
            <article className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 sm:p-6 md:p-8 flex flex-col gap-5 md:gap-6">
              <header className="flex flex-wrap items-center justify-between gap-3 sm:gap-4">
                <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-0.5 sm:gap-3 min-w-0">
                  <span className="font-label text-label-lg text-light-primary dark:text-dark-primary tabular-nums">
                    Question {questionIdx + 1} of {attempt.objectiveQuestions.length}
                  </span>
                  <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant break-words">
                    {currentQuestion.marks} marks · {currentQuestion.topicTitle}
                    <span className="hidden sm:inline"> · <span className="font-medium">{currentQuestion.provenanceNote}</span></span>
                  </span>
                </div>

                <button
                  type="button"
                  aria-pressed={attempt.flaggedIds.includes(currentQuestion.id)}
                  onClick={() => handleToggleFlag(currentQuestion.id)}
                  className={
                    attempt.flaggedIds.includes(currentQuestion.id)
                      ? 'inline-flex items-center gap-1.5 rounded-full bg-light-secondary-container text-light-on-secondary-container px-3 py-1 sm:px-3.5 sm:py-1.5 font-label text-label-md shrink-0'
                      : 'inline-flex items-center gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant px-3 py-1 sm:px-3.5 sm:py-1.5 font-label text-label-md hover:bg-light-surface-container-low shrink-0'
                  }
                >
                  <span
                    className="material-symbols-outlined text-[15px] sm:text-[16px]"
                    style={{
                      fontVariationSettings: attempt.flaggedIds.includes(currentQuestion.id)
                        ? "'FILL' 1"
                        : "'FILL' 0",
                    }}
                    aria-hidden="true"
                  >
                    flag
                  </span>
                  <span>
                    {attempt.flaggedIds.includes(currentQuestion.id) ? 'Flagged' : 'Flag'}
                  </span>
                </button>
              </header>

              <div className="font-body text-body-md sm:text-body-lg text-light-on-surface dark:text-dark-on-surface text-pretty min-w-0 max-w-full break-words">
                <QuestionRichText text={currentQuestion.prompt} />
              </div>

              <fieldset className="flex flex-col gap-2.5 sm:gap-3 min-w-0">
                <legend className="sr-only">Choose one answer for Question {questionIdx + 1}</legend>
                {currentQuestion.options.map((option, optIdx) => {
                  const letter = String.fromCharCode(65 + optIdx);
                  const checked = attempt.objectiveAnswers[currentQuestion.id] === optIdx;
                  return (
                    <label
                      key={optIdx}
                      className={`flex items-center gap-3 sm:gap-3.5 rounded-DEFAULT px-3.5 py-3 sm:px-4 sm:py-3.5 cursor-pointer transition-colors duration-state-change ease-state-change min-w-0 ${
                        checked
                          ? 'border-2 border-light-primary dark:border-dark-primary bg-light-surface-container-low dark:bg-dark-surface-container'
                          : 'border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low hover:bg-light-surface-container-low'
                      }`}
                    >
                      <input
                        type="radio"
                        name={currentQuestion.id}
                        checked={checked}
                        onChange={() => handleSelectObjectiveOption(currentQuestion.id, optIdx)}
                        className="w-4 h-4 shrink-0 text-light-primary border-light-outline focus:ring-light-primary"
                      />
                      <span
                        className={`font-mono text-mono-sm shrink-0 ${
                          checked
                            ? 'text-light-primary dark:text-dark-primary font-bold'
                            : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                        }`}
                      >
                        {letter}.
                      </span>
                      <span className="font-body text-body-md text-light-on-surface dark:text-dark-on-surface min-w-0 flex-1 break-words">
                        <OptionRichText text={option} />
                      </span>
                    </label>
                  );
                })}
              </fieldset>

              <footer className="hidden lg:flex items-center justify-between gap-4 pt-4 border-t border-light-surface-container dark:border-dark-surface-container">
                <button
                  type="button"
                  disabled={questionIdx === 0}
                  onClick={() => setQuestionIdx((i) => Math.max(0, i - 1))}
                  className="inline-flex items-center gap-2 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-5 py-2 font-label text-label-lg hover:bg-light-surface-container-low disabled:opacity-40"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    arrow_back
                  </span>
                  <span>Previous</span>
                </button>

                {questionIdx + 1 < attempt.objectiveQuestions.length ? (
                  <button
                    type="button"
                    onClick={() => setQuestionIdx((i) => i + 1)}
                    className="inline-flex items-center gap-2 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-2 font-label text-label-lg hover:bg-light-primary-container"
                  >
                    <span>Next question</span>
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                      arrow_forward
                    </span>
                  </button>
                ) : hasTheory ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSection('theory');
                      setQuestionIdx(0);
                    }}
                    className="inline-flex items-center gap-2 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-2 font-label text-label-lg hover:bg-light-primary-container"
                  >
                    <span>Continue to Section B: Theory</span>
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                      arrow_forward
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      unansweredCount > 0 ? setShowSubmitConfirm(true) : void handleFinalizeExam(false)
                    }
                    className="inline-flex items-center gap-2 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-2 font-label text-label-lg hover:bg-light-primary-container"
                  >
                    <span>Review &amp; submit</span>
                  </button>
                )}
              </footer>
            </article>
          )}

          {currentQuestion && currentQuestion.kind === 'theory' && (
            <article className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 sm:p-6 md:p-8 flex flex-col gap-4 sm:gap-6">
              <header className="flex flex-wrap items-center justify-between gap-3 sm:gap-4">
                <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-0.5 sm:gap-3 min-w-0">
                  <span className="font-label text-label-lg text-light-primary dark:text-dark-primary tabular-nums">
                    Question {questionIdx + 1} of {attempt.theoryQuestions.length}
                  </span>
                  <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums break-words">
                    {currentQuestion.marks} marks · {currentQuestion.topicTitle}
                    <span className="hidden sm:inline"> · <span className="font-medium">{currentQuestion.provenanceNote}</span></span>
                  </span>
                </div>

                <button
                  type="button"
                  aria-pressed={attempt.flaggedIds.includes(currentQuestion.id)}
                  onClick={() => handleToggleFlag(currentQuestion.id)}
                  className={
                    attempt.flaggedIds.includes(currentQuestion.id)
                      ? 'inline-flex items-center gap-1.5 rounded-full bg-light-secondary-container text-light-on-secondary-container px-3 py-1 sm:px-3.5 sm:py-1.5 font-label text-label-md shrink-0'
                      : 'inline-flex items-center gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant px-3 py-1 sm:px-3.5 sm:py-1.5 font-label text-label-md hover:bg-light-surface-container-low shrink-0'
                  }
                >
                  <span
                    className="material-symbols-outlined text-[15px] sm:text-[16px]"
                    style={{
                      fontVariationSettings: attempt.flaggedIds.includes(currentQuestion.id)
                        ? "'FILL' 1"
                        : "'FILL' 0",
                    }}
                    aria-hidden="true"
                  >
                    flag
                  </span>
                  <span>
                    {attempt.flaggedIds.includes(currentQuestion.id) ? 'Flagged' : 'Flag'}
                  </span>
                </button>
              </header>

              {/* Multi-part Paper Prompt ("babies" (a), (b), (c)...) */}
              <div className="flex flex-col gap-3 sm:gap-4">
                {(currentQuestion.subParts && currentQuestion.subParts.length > 0
                  ? currentQuestion.subParts
                  : [
                      { label: '(a)', prompt: currentQuestion.partAPrompt, marks: currentQuestion.partAMarks },
                      { label: '(b)', prompt: currentQuestion.partBPrompt, marks: currentQuestion.partBMarks },
                    ]
                ).map((sp, spIdx) => (
                  <div
                    key={spIdx}
                    className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container p-3.5 sm:p-5 flex flex-col gap-2 sm:gap-2.5"
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-label text-label-md sm:text-label-lg text-light-on-surface dark:text-dark-on-surface">
                        Part {sp.label.startsWith('(') ? sp.label : `(${sp.label})`}
                      </span>
                      <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                        [{sp.marks} marks]
                      </span>
                    </div>
                    <div className="font-body text-body-md sm:text-body-lg text-light-on-surface dark:text-dark-on-surface text-pretty whitespace-pre-line min-w-0 max-w-full break-words">
                      <QuestionRichText text={sp.prompt} />
                    </div>
                  </div>
                ))}
              </div>

              {/* Answer Input Workspace */}
              <section className="flex flex-col gap-2.5 sm:gap-3 pt-1 sm:pt-2">
                <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-4">
                  <label
                    htmlFor="theory-answer"
                    className="font-label text-label-md sm:text-label-lg text-light-on-surface dark:text-dark-on-surface"
                  >
                    Your written response
                  </label>

                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                    {userSettings.voiceDictation && (
                      <button
                        type="button"
                        disabled={voice.isTranscribing}
                        onClick={() => toggleDictation(currentQuestion.id)}
                        className={`inline-flex items-center gap-1 sm:gap-1.5 min-h-[38px] rounded-full border px-3 py-1.5 font-label text-label-sm sm:text-label-md ${
                          voice.isRecording
                            ? 'border-light-error bg-light-error-container text-light-error'
                            : voice.isTranscribing
                              ? 'border-light-primary/40 bg-light-surface-container text-light-primary'
                              : 'border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-low'
                        }`}
                      >
                        <span
                          className={`material-symbols-outlined text-[15px] sm:text-[16px] ${
                            voice.isRecording ? 'text-light-error' : 'text-light-primary dark:text-dark-primary'
                          }`}
                          aria-hidden="true"
                        >
                          {voice.isRecording
                            ? 'stop_circle'
                            : voice.isTranscribing
                              ? 'progress_activity'
                              : 'mic'}
                        </span>
                        <span>
                          {voice.isRecording
                            ? `Listening ${Math.floor(voice.recordingSeconds / 60)}:${String(voice.recordingSeconds % 60).padStart(2, '0')}`
                            : voice.isTranscribing
                              ? 'Transcribing...'
                              : 'Dictate'}
                        </span>
                      </button>
                    )}

                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={(e) => handleTheoryImageUpload(currentQuestion.id, e)}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1 sm:gap-1.5 min-h-[38px] rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-3 py-1.5 font-label text-label-sm sm:text-label-md hover:bg-light-surface-container-low"
                    >
                      <span
                        className="material-symbols-outlined text-[15px] sm:text-[16px] text-light-primary dark:text-dark-primary"
                        aria-hidden="true"
                      >
                        upload_file
                      </span>
                      <span className="sm:hidden">Upload</span>
                      <span className="hidden sm:inline">Upload handwritten work</span>
                    </button>
                  </div>
                </div>

                {/* Symbol Helper Bar */}
                {userSettings.mathSymbolHelperBar && (
                  <div className="flex flex-wrap items-center gap-1.5 rounded-t-DEFAULT border border-b-0 border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container px-3 py-2">
                    <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mr-1">
                      Insert symbol:
                    </span>
                    {MATH_SYMBOLS.map((sym) => (
                      <button
                        key={sym}
                        type="button"
                        onClick={() => handleInsertSymbol(currentQuestion.id, sym)}
                        className="min-w-[34px] min-h-[34px] sm:min-w-[28px] sm:min-h-[28px] inline-flex items-center justify-center rounded-sm bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-2 py-0.5 font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container"
                      >
                        {sym}
                      </button>
                    ))}
                  </div>
                )}

                <textarea
                  ref={textareaRef}
                  id="theory-answer"
                  rows={6}
                  value={attempt.theoryAnswers[currentQuestion.id]?.text || ''}
                  onChange={(e) => handleUpdateTheoryText(currentQuestion.id, e.target.value)}
                  placeholder="Write your derivation and explanation step by step..."
                  className={`w-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container p-4 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:ring-light-primary ${
                    userSettings.mathSymbolHelperBar ? 'rounded-b-DEFAULT rounded-t-none' : 'rounded-DEFAULT'
                  }`}
                />

                {/* Attached Handwritten Derivation */}
                {attempt.theoryAnswers[currentQuestion.id]?.attachmentName && (
                  <div className="flex items-center justify-between gap-3 rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container px-4 py-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {attempt.theoryAnswers[currentQuestion.id]?.attachmentBase64 ? (
                        <img
                          src={`data:${attempt.theoryAnswers[currentQuestion.id]?.attachmentMimeType || 'image/jpeg'};base64,${attempt.theoryAnswers[currentQuestion.id]?.attachmentBase64}`}
                          alt={attempt.theoryAnswers[currentQuestion.id]?.attachmentName || 'Handwritten solution'}
                          className="w-11 h-11 rounded-sm object-cover border border-light-outline-variant dark:border-dark-outline-variant shrink-0 bg-white"
                        />
                      ) : (
                        <span
                          className="material-symbols-outlined text-[20px] text-light-primary dark:text-dark-primary shrink-0"
                          aria-hidden="true"
                        >
                          image
                        </span>
                      )}
                      <div className="flex flex-col min-w-0">
                        <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface truncate">
                          {attempt.theoryAnswers[currentQuestion.id]?.attachmentName}
                        </span>
                        <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                          Handwritten step sheet ·{' '}
                          {attempt.theoryAnswers[currentQuestion.id]?.attachmentSizeLabel} · Ready for AI grading
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveTheoryImage(currentQuestion.id)}
                      className="rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low text-light-on-surface-variant dark:text-dark-on-surface-variant px-3 py-1 font-label text-label-md hover:bg-light-surface-container shrink-0"
                    >
                      Remove
                    </button>
                  </div>
                )}
              </section>

              <footer className="hidden lg:flex items-center justify-between gap-4 pt-4 border-t border-light-surface-container dark:border-dark-surface-container">
                <button
                  type="button"
                  disabled={questionIdx === 0 && !hasObjective}
                  onClick={() => {
                    if (questionIdx > 0) {
                      setQuestionIdx((i) => i - 1);
                    } else if (hasObjective) {
                      setSection('objective');
                      setQuestionIdx(attempt.objectiveQuestions.length - 1);
                    }
                  }}
                  className="inline-flex items-center gap-2 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-5 py-2 font-label text-label-lg hover:bg-light-surface-container-low disabled:opacity-40"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    arrow_back
                  </span>
                  <span>Previous</span>
                </button>

                {questionIdx + 1 < attempt.theoryQuestions.length ? (
                  <button
                    type="button"
                    onClick={() => setQuestionIdx((i) => i + 1)}
                    className="inline-flex items-center gap-2 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-2 font-label text-label-lg hover:opacity-90 transition-opacity"
                  >
                    <span>Next question</span>
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                      arrow_forward
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() =>
                      unansweredCount > 0 ? setShowSubmitConfirm(true) : void handleFinalizeExam(false)
                    }
                    className="inline-flex items-center gap-2 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-2 font-label text-label-lg hover:opacity-90 transition-opacity"
                  >
                    <span>{isSubmitting ? 'Grading...' : 'Submit exam'}</span>
                  </button>
                )}
              </footer>
            </article>
          )}

          {/* Compact Mobile Question Strip */}
          <section className="md:hidden flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Jump to question
              </span>
              <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                {unansweredCount} unanswered
              </span>
            </div>

            {section === 'objective' ? (
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1.5 px-1">
                {attempt.objectiveQuestions.map((q, idx) => {
                  const answered = isObjAnswered(q.id);
                  const flagged = attempt.flaggedIds.includes(q.id);
                  const isCurrent = questionIdx === idx;
                  return (
                    <button
                      key={q.id}
                      type="button"
                      aria-current={isCurrent ? 'true' : undefined}
                      aria-label={`Question ${idx + 1}, ${answered ? 'answered' : 'unanswered'}${flagged ? ', flagged' : ''}`}
                      onClick={() => setQuestionIdx(idx)}
                      className={`w-11 h-11 shrink-0 rounded-DEFAULT font-mono text-mono-sm tabular-nums flex items-center justify-center gap-0.5 ${
                        isCurrent ? 'ring-2 ring-light-primary dark:ring-dark-primary ' : ''
                      }${
                        flagged
                          ? 'bg-light-secondary-container text-light-on-secondary-container'
                          : answered
                            ? 'bg-light-surface-variant dark:bg-dark-surface-variant text-light-on-surface dark:text-dark-on-surface'
                            : 'border border-dashed border-light-outline dark:border-dark-outline text-light-on-surface-variant dark:text-dark-on-surface-variant'
                      }`}
                    >
                      <span>{idx + 1}</span>
                      {flagged ? (
                        <span className="material-symbols-outlined text-[12px]" aria-hidden="true">
                          flag
                        </span>
                      ) : answered ? (
                        <span className="material-symbols-outlined text-[12px] text-light-primary dark:text-dark-primary" aria-hidden="true">
                          check
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="grid grid-cols-4 sm:grid-cols-5 gap-2 py-1 px-0.5">
                {attempt.theoryQuestions.map((q, idx) => {
                  const answered = isTheoryAnswered(q.id);
                  const flagged = attempt.flaggedIds.includes(q.id);
                  const isCurrent = questionIdx === idx;
                  const label = isMixed
                    ? `Q${attempt.objectiveQuestions.length + idx + 1}`
                    : `Q${idx + 1}`;
                  return (
                    <button
                      key={q.id}
                      type="button"
                      aria-current={isCurrent ? 'true' : undefined}
                      onClick={() => setQuestionIdx(idx)}
                      className={`h-11 rounded-DEFAULT font-mono text-mono-sm tabular-nums flex items-center justify-center gap-1 ${
                        isCurrent ? 'ring-2 ring-light-primary dark:ring-dark-primary ' : ''
                      }${
                        flagged
                          ? 'bg-light-secondary-container text-light-on-secondary-container'
                          : answered
                            ? 'bg-light-surface-variant dark:bg-dark-surface-variant text-light-on-surface dark:text-dark-on-surface'
                            : 'border border-dashed border-light-outline dark:border-dark-outline text-light-on-surface-variant dark:text-dark-on-surface-variant'
                      }`}
                    >
                      <span>{label}</span>
                      {flagged ? (
                        <span className="material-symbols-outlined text-[12px]" aria-hidden="true">
                          flag
                        </span>
                      ) : answered ? (
                        <span className="material-symbols-outlined text-[12px] text-light-primary dark:text-dark-primary" aria-hidden="true">
                          check
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Right: Question Navigator (5 cols on tablet, 4 cols on desktop) */}
        <aside className="hidden md:flex md:col-span-5 lg:col-span-4 rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-5 lg:p-6 flex-col gap-5 md:sticky md:top-24">
          <header className="flex items-center justify-between gap-2">
            <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
              Question navigator
            </h2>
            <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
              {answeredCount} / {totalCount} done
            </span>
          </header>

          {hasObjective && (
            <div className="flex flex-col gap-2.5">
              <span className="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {isMixed ? 'Section A · Objective' : 'Objective Paper'} ({attempt.objectiveQuestions.length})
              </span>
              <div className="grid grid-cols-5 gap-2 max-h-64 overflow-y-auto pr-1">
                {attempt.objectiveQuestions.map((q, idx) => {
                  const answered = isObjAnswered(q.id);
                  const flagged = attempt.flaggedIds.includes(q.id);
                  const isCurrent = section === 'objective' && questionIdx === idx;
                  return (
                    <button
                      key={q.id}
                      type="button"
                      aria-current={isCurrent ? 'true' : undefined}
                      aria-label={`Question ${idx + 1}, ${answered ? 'answered' : 'unanswered'}${
                        flagged ? ', flagged' : ''
                      }`}
                      onClick={() => {
                        setSection('objective');
                        setQuestionIdx(idx);
                      }}
                      className={`h-10 rounded-DEFAULT font-mono text-mono-sm tabular-nums flex items-center justify-center gap-1 ${
                        isCurrent ? 'ring-2 ring-light-primary dark:ring-dark-primary ' : ''
                      }${
                        flagged
                          ? 'bg-light-secondary-container text-light-on-secondary-container'
                          : answered
                            ? 'bg-light-surface-variant dark:bg-dark-surface-variant text-light-on-surface dark:text-dark-on-surface'
                            : 'border border-dashed border-light-outline dark:border-dark-outline text-light-on-surface-variant dark:text-dark-on-surface-variant'
                      }`}
                    >
                      <span>{idx + 1}</span>
                      {flagged ? (
                        <span className="material-symbols-outlined text-[12px]" aria-hidden="true">
                          flag
                        </span>
                      ) : answered ? (
                        <span
                          className="material-symbols-outlined text-[12px] text-light-primary dark:text-dark-primary"
                          aria-hidden="true"
                        >
                          check
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {hasTheory && (
            <div className="flex flex-col gap-2.5">
              <span className="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {isMixed ? 'Section B · Theory' : 'Theory Paper'}
              </span>
              <div className="grid grid-cols-2 gap-2.5">
                {attempt.theoryQuestions.map((q, idx) => {
                  const answered = isTheoryAnswered(q.id);
                  const flagged = attempt.flaggedIds.includes(q.id);
                  const isCurrent = section === 'theory' && questionIdx === idx;
                  const label = isMixed
                    ? `Q${attempt.objectiveQuestions.length + idx + 1}`
                    : `Q${idx + 1} · ${q.marks}m`;
                  return (
                    <button
                      key={q.id}
                      type="button"
                      aria-current={isCurrent ? 'true' : undefined}
                      onClick={() => {
                        setSection('theory');
                        setQuestionIdx(idx);
                      }}
                      className={`h-11 rounded-DEFAULT px-3 font-mono text-mono-sm tabular-nums flex items-center justify-between ${
                        isCurrent ? 'ring-2 ring-light-primary dark:ring-dark-primary ' : ''
                      }${
                        flagged
                          ? 'bg-light-secondary-container text-light-on-secondary-container'
                          : answered
                            ? 'bg-light-surface-variant dark:bg-dark-surface-variant text-light-on-surface dark:text-dark-on-surface'
                            : 'border border-dashed border-light-outline dark:border-dark-outline text-light-on-surface-variant dark:text-dark-on-surface-variant'
                      }`}
                    >
                      <span>{label}</span>
                      {flagged ? (
                        <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                          flag
                        </span>
                      ) : answered ? (
                        <span
                          className="material-symbols-outlined text-[15px] text-light-primary dark:text-dark-primary"
                          aria-hidden="true"
                        >
                          check
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {hasTheory && (
            <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container p-4 flex items-start gap-2.5">
              <span
                className="material-symbols-outlined text-[18px] text-light-primary dark:text-dark-primary shrink-0 mt-0.5"
                aria-hidden="true"
              >
                fact_check
              </span>
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
                AI review grades partial credit across both typed steps and uploaded handwritten derivations.
              </p>
            </div>
          )}

          {/* Legend (Icon + Text, not color alone) */}
          <div className="pt-4 border-t border-light-surface-container dark:border-dark-surface-container grid grid-cols-2 gap-2.5">
            <div className="flex items-center gap-2">
              <span
                className="material-symbols-outlined text-[14px] text-light-primary dark:text-dark-primary"
                aria-hidden="true"
              >
                check
              </span>
              <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Answered
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span
                className="material-symbols-outlined text-[14px] text-light-secondary dark:text-dark-secondary"
                aria-hidden="true"
              >
                flag
              </span>
              <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Flagged
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span
                className="inline-block w-3.5 h-3.5 rounded-sm border border-dashed border-light-outline dark:border-dark-outline"
                aria-hidden="true"
              />
              <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Unanswered
              </span>
            </div>
          </div>
        </aside>
      </main>

      {/* Mobile Bottom Prev / Next Bar */}
      <div className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-light-surface-container-lowest dark:bg-dark-surface-container-low border-t border-light-outline-variant dark:border-dark-outline-variant px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="max-w-3xl mx-auto w-full flex items-center justify-between gap-3">
          <button
            type="button"
            disabled={questionIdx === 0 && (section === 'objective' || !hasObjective)}
            onClick={() => {
              if (questionIdx > 0) {
                setQuestionIdx((i) => i - 1);
              } else if (section === 'theory' && hasObjective) {
                setSection('objective');
                setQuestionIdx(attempt.objectiveQuestions.length - 1);
              }
            }}
            className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-4 py-2 font-label text-label-lg disabled:opacity-40"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              arrow_back
            </span>
            <span>Previous</span>
          </button>

          {section === 'objective' ? (
            questionIdx + 1 < attempt.objectiveQuestions.length ? (
              <button
                type="button"
                onClick={() => setQuestionIdx((i) => i + 1)}
                className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-2 font-label text-label-lg hover:bg-light-primary-container"
              >
                <span>Next</span>
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  arrow_forward
                </span>
              </button>
            ) : hasTheory ? (
              <button
                type="button"
                onClick={() => {
                  setSection('theory');
                  setQuestionIdx(0);
                }}
                className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-2 font-label text-label-lg hover:bg-light-primary-container"
              >
                <span>Section B</span>
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  arrow_forward
                </span>
              </button>
            ) : (
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() =>
                  unansweredCount > 0 ? setShowSubmitConfirm(true) : void handleFinalizeExam(false)
                }
                className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-2 font-label text-label-lg hover:bg-light-primary-container disabled:opacity-60"
              >
                <span>{isSubmitting ? 'Grading...' : 'Review & submit'}</span>
              </button>
            )
          ) : questionIdx + 1 < attempt.theoryQuestions.length ? (
            <button
              type="button"
              onClick={() => setQuestionIdx((i) => i + 1)}
              className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-2 font-label text-label-lg hover:bg-light-primary-container"
            >
              <span>Next</span>
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                arrow_forward
              </span>
            </button>
          ) : (
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() =>
                unansweredCount > 0 ? setShowSubmitConfirm(true) : void handleFinalizeExam(false)
              }
              className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-2 font-label text-label-lg hover:bg-light-primary-container disabled:opacity-60"
            >
              <span>{isSubmitting ? 'Grading...' : 'Submit exam'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Unanswered Questions Submission Warning Modal */}
      {showSubmitConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget && !isSubmitting) setShowSubmitConfirm(false);
          }}
          className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
        >
          <div className="max-w-md w-full rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-5 sm:p-6 flex flex-col gap-5 shadow-lg">
            <div className="flex items-start gap-3">
              <span className="material-symbols-outlined text-[24px] text-light-secondary shrink-0" aria-hidden="true">
                warning
              </span>
              <div className="flex flex-col gap-1 min-w-0">
                <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                  Submit with {unansweredCount} unanswered question{unansweredCount === 1 ? '' : 's'}?
                </h2>
                <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  You still have {unansweredCount} unanswered item{unansweredCount === 1 ? '' : 's'} in the
                  navigator. Unanswered items score 0 marks.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowSubmitConfirm(false)}
                className="rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-4 py-2 font-label text-label-lg text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-low"
              >
                Keep working
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => void handleFinalizeExam(false)}
                className="rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-2 font-label text-label-lg hover:bg-light-primary-container"
              >
                {isSubmitting ? 'Submitting...' : 'Submit exam'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
