import { useEffect, useMemo, useState } from 'react';
import { AIReviewReport, ExamAttempt, Workspace } from '../types';
import { generateAIReviewApi } from '../lib/api';

interface ExamResultsViewProps {
  workspace: Workspace;
  attempt: ExamAttempt;
  onBackToWorkspace: () => void;
  onUpdateAttempt: (updated: ExamAttempt) => void;
  onStartTargetedRevision: (attempt: ExamAttempt, priorities: string[]) => Promise<void>;
  onRetakeExam: () => void;
  onFeedbackMilestone?: (ctx: {
    triggerSource: 'exam_results';
    courseTitle: string;
    workspaceId: string;
  }) => void;
}

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatPriorityLabel(raw: string | undefined, idx: number): 'High priority' | 'Review next' {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return idx === 0 ? 'High priority' : 'Review next';
  if (s.startsWith('high') || s.includes('urgent') || s.includes('critical')) return 'High priority';
  return 'Review next';
}

export function ExamResultsView({
  workspace,
  attempt,
  onBackToWorkspace,
  onUpdateAttempt,
  onStartTargetedRevision,
  onRetakeExam,
  onFeedbackMilestone,
}: ExamResultsViewProps) {
  const [isGeneratingReview, setIsGeneratingReview] = useState(false);
  const [isStartingRevision, setIsStartingRevision] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!onFeedbackMilestone) return;
    const timer = window.setTimeout(() => {
      onFeedbackMilestone({
        triggerSource: 'exam_results',
        courseTitle: workspace.title,
        workspaceId: workspace.id,
      });
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [attempt.id, onFeedbackMilestone, workspace.id, workspace.title]);

  const hasActiveRevision = Boolean(
    workspace.activeRevisionSession &&
      workspace.activeRevisionSession.sourceAttemptId === attempt.id &&
      (workspace.activeRevisionSession.messages?.length || 0) > 0
  );

  const obj = attempt.objectiveScore;
  const th = attempt.theoryScore;

  const totalEarned = (obj?.earned || 0) + (th?.earned || 0);
  const totalPossible = (obj?.total || 0) + (th?.total || 0);
  const overallPercent = totalPossible > 0 ? Math.round((totalEarned / totalPossible) * 100) : 0;

  // Attempt comparison if prior completed attempt exists
  const previousAttempt = useMemo(() => {
    const completed = workspace.examAttempts.filter(
      (a) => a.status !== 'in_progress' && a.id !== attempt.id
    );
    return completed.length > 0 ? completed[completed.length - 1] : null;
  }, [workspace.examAttempts, attempt.id]);

  const prevPercent = useMemo(() => {
    if (!previousAttempt) return null;
    const e = (previousAttempt.objectiveScore?.earned || 0) + (previousAttempt.theoryScore?.earned || 0);
    const t = (previousAttempt.objectiveScore?.total || 0) + (previousAttempt.theoryScore?.total || 0);
    return t > 0 ? Math.round((e / t) * 100) : null;
  }, [previousAttempt]);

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

  const handleRequestAIReview = async (): Promise<AIReviewReport | null> => {
    if (isGeneratingReview) return attempt.aiReview || null;
    setError('');
    setIsGeneratingReview(true);

    try {
      const attemptSummary = {
        format: attempt.config.format,
        timeUsedSeconds: attempt.timeUsedSeconds,
        objectiveScore: attempt.objectiveScore,
        theoryScore: attempt.theoryScore,
        topicResults: attempt.topicResults,
        missedObjectiveItems: attempt.objectiveQuestions
          .filter((q) => attempt.objectiveAnswers[q.id] !== q.correctIndex)
          .slice(0, 15)
          .map((q) => ({
            topicTitle: q.topicTitle,
            prompt: q.prompt.slice(0, 180),
            studentChoice:
              attempt.objectiveAnswers[q.id] === undefined
                ? 'Unanswered'
                : (q.options[attempt.objectiveAnswers[q.id]] || '').slice(0, 90),
            correctChoice: (q.options[q.correctIndex] || '').slice(0, 90),
          })),
        theoryItems: attempt.theoryQuestions.slice(0, 8).map((q) => ({
          topicTitle: q.topicTitle,
          marksAwarded: attempt.theoryScore?.perQuestion[q.id]?.marksAwarded ?? 0,
          maxMarks: q.marks,
          feedback: (attempt.theoryScore?.perQuestion[q.id]?.feedback || '').slice(0, 180),
          studentResponse: (attempt.theoryAnswers[q.id]?.text || '(unanswered)').slice(0, 180),
        })),
      };

      const res = await generateAIReviewApi({
        courseTitle: workspace.title,
        attemptSummary,
      });

      if (!res?.review) {
        throw new Error('AI Review returned an empty analysis. Please tap Generate AI Review to try again.');
      }

      const report: AIReviewReport = {
        attemptId: attempt.id,
        createdAt: new Date().toISOString(),
        observedPerformance: Array.isArray(res.review.observedPerformance) ? res.review.observedPerformance : [],
        hypothesisSummary: res.review.hypothesisSummary || '',
        priorities: Array.isArray(res.review.priorities) ? res.review.priorities : [],
      };

      onUpdateAttempt({
        ...attempt,
        aiReview: report,
      });

      return report;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate AI Review right now.');
      return null;
    } finally {
      setIsGeneratingReview(false);
    }
  };

  const handleTargetedRevisionClick = async () => {
    if (isStartingRevision) return;
    setError('');
    setIsStartingRevision(true);
    try {
      let review = attempt.aiReview;
      if (!review) {
        review = (await handleRequestAIReview()) || undefined;
      }
      const priorities = review?.priorities?.length
        ? review.priorities.map((p) => `${p.title} (${p.topicTitle})`)
        : (attempt.topicResults || [])
            .filter((t) => t.percent < 80)
            .map((t) => `${t.topicTitle} (${t.percent}%)`);

      await onStartTargetedRevision(
        review ? { ...attempt, aiReview: review } : attempt,
        priorities.length > 0 ? priorities : [workspace.topics[0]?.title || workspace.title]
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not launch targeted revision.');
      setIsStartingRevision(false);
    }
  };

  // Build ordered answer-level review list (issues first)
  const reviewItems = useMemo(() => {
    type ReviewEntry =
      | {
          kind: 'objective';
          sortOrder: number;
          numberLabel: string;
          status: 'correct' | 'incorrect' | 'unanswered';
          marksEarned: number;
          marksTotal: number;
          topicTitle: string;
          provenanceNote: string;
          prompt: string;
          studentAnswerLabel: string;
          correctAnswerLabel: string;
          explanation: string;
        }
      | {
          kind: 'theory';
          sortOrder: number;
          numberLabel: string;
          status: 'full' | 'partial' | 'unanswered';
          marksEarned: number;
          marksTotal: number;
          topicTitle: string;
          provenanceNote: string;
          prompt: string;
          studentText: string;
          feedback: string;
        };

    const list: ReviewEntry[] = [];

    attempt.objectiveQuestions.forEach((q, idx) => {
      const selected = attempt.objectiveAnswers[q.id];
      const isUnanswered = selected === undefined;
      const isCorrect = !isUnanswered && selected === q.correctIndex;
      const status = isUnanswered ? 'unanswered' : isCorrect ? 'correct' : 'incorrect';
      list.push({
        kind: 'objective',
        sortOrder: status === 'incorrect' ? 0 : status === 'unanswered' ? 1 : 4,
        numberLabel: `Question ${idx + 1}`,
        status,
        marksEarned: isCorrect ? q.marks : 0,
        marksTotal: q.marks,
        topicTitle: q.topicTitle,
        provenanceNote: q.provenanceNote,
        prompt: q.prompt,
        studentAnswerLabel: isUnanswered
          ? 'Unanswered'
          : `${String.fromCharCode(65 + selected)}. ${q.options[selected]}`,
        correctAnswerLabel: `${String.fromCharCode(65 + q.correctIndex)}. ${q.options[q.correctIndex]}`,
        explanation: q.explanation,
      });
    });

    attempt.theoryQuestions.forEach((q, idx) => {
      const qNum = attempt.objectiveQuestions.length + idx + 1;
      const score = attempt.theoryScore?.perQuestion[q.id];
      const earned = score?.marksAwarded ?? 0;
      const ans = attempt.theoryAnswers[q.id];
      const hasAnswer = Boolean(ans && (ans.text.trim() || ans.attachmentName));
      const status = !hasAnswer ? 'unanswered' : earned >= q.marks ? 'full' : 'partial';
      const formattedPrompt =
        Array.isArray(q.subParts) && q.subParts.length > 0
          ? q.subParts.map((sp) => `${sp.label} [${sp.marks}m]: ${sp.prompt}`).join('\n')
          : `(a) ${q.partAPrompt}\n(b) ${q.partBPrompt}`;
      list.push({
        kind: 'theory',
        sortOrder: status === 'partial' ? 2 : status === 'unanswered' ? 1 : 5,
        numberLabel: `Question ${qNum} (Theory)`,
        status,
        marksEarned: earned,
        marksTotal: q.marks,
        topicTitle: q.topicTitle,
        provenanceNote: q.provenanceNote,
        prompt: formattedPrompt,
        studentText: ans?.text || (ans?.attachmentName ? `[Handwritten upload: ${ans.attachmentName}]` : ''),
        feedback: score?.feedback || q.markingGuide,
      });
    });

    return list.sort((a, b) => a.sortOrder - b.sortOrder);
  }, [attempt]);

  const timeSubtext =
    attempt.status === 'expired'
      ? 'Time limit reached · Auto-submitted'
      : attempt.timeLimitSeconds !== null
        ? `Submitted with ${formatDuration(Math.max(0, attempt.timeLimitSeconds - attempt.timeUsedSeconds))} remaining`
        : 'Untimed session';

  return (
    <div className="min-h-screen flex flex-col bg-light-surface dark:bg-dark-surface">
      {/* Top Header */}
      <header className="sticky top-0 z-30 bg-light-surface dark:bg-dark-surface border-b border-light-outline-variant dark:border-dark-outline-variant">
        <div className="max-w-5xl mx-auto px-3 md:px-6 h-14 md:h-16 flex items-center justify-between gap-2 md:gap-4">
          <div className="flex items-center gap-1.5 md:gap-3 min-w-0">
            <button
              type="button"
              onClick={onBackToWorkspace}
              aria-label={`Back to ${workspace.courseCode || workspace.title} workspace`}
              className="inline-flex items-center justify-center w-9 h-9 md:w-10 md:h-10 rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant transition-colors duration-state-change ease-state-change hover:bg-light-surface-container shrink-0"
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                arrow_back
              </span>
            </button>
            <div className="flex items-center gap-3 min-w-0">
              <h1 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface truncate">
                <span className="md:hidden">
                  {attempt.config.mode === 'quiz' ? 'Quiz Results' : 'Exam Results'}
                </span>
                <span className="hidden md:inline">
                  {workspace.courseCode || workspace.title} —{' '}
                  {attempt.config.mode === 'quiz' ? 'Topic Quiz Results' : 'Practice Exam Results'}
                </span>
              </h1>
              <span className="hidden md:inline-flex items-center rounded-full bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant px-3 py-1 font-label text-label-md shrink-0">
                {provenanceBadgeLabel}
              </span>
            </div>
          </div>

          <span className="md:hidden inline-flex items-center rounded-full bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant px-2.5 py-0.5 font-label text-label-md shrink-0">
            {provenanceBadgeLabel}
          </span>

          <div className="hidden md:flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onRetakeExam}
              className="inline-flex items-center justify-center rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-4 py-2 font-label text-label-md hover:bg-light-surface-container-low whitespace-nowrap"
            >
              New exam
            </button>
            <button
              type="button"
              disabled={isStartingRevision}
              onClick={handleTargetedRevisionClick}
              className="inline-flex items-center justify-center gap-2 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-2 font-label text-label-lg transition-colors duration-state-change ease-state-change hover:bg-light-primary-container disabled:opacity-60 whitespace-nowrap"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                auto_awesome
              </span>
              <span>
                {isStartingRevision
                  ? 'Preparing revision...'
                  : hasActiveRevision
                    ? 'Resume targeted revision'
                    : 'Start targeted revision'}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Results & AI Review */}
      <main className="flex-1 w-full max-w-5xl mx-auto px-4 md:px-6 pt-5 pb-24 md:py-10 flex flex-col gap-6 md:gap-10">
        {error && (
          <div
            role="alert"
            className="rounded-DEFAULT bg-light-error-container text-light-on-error-container px-4 py-3 font-body text-body-sm"
          >
            {error}
          </div>
        )}

        {/* Score Summary Row */}
        <section
          className={`grid grid-cols-2 ${
            obj && th ? 'md:grid-cols-3' : 'md:grid-cols-2'
          } gap-3 md:gap-6 items-stretch`}
        >
          {obj && (
            <article className="h-full rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 md:p-6 flex flex-col justify-between gap-1.5 md:gap-3">
              <span className="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Objective<span className="hidden md:inline"> section</span>
              </span>
              <div className="flex flex-wrap items-baseline gap-1.5 md:gap-2">
                <span className="font-headline text-headline-md sm:text-headline-lg md:font-display md:text-display-lg text-light-primary dark:text-dark-primary tabular-nums">
                  {obj.earned} / {obj.total}
                </span>
                <span className="hidden md:inline font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                  ({obj.total > 0 ? Math.round((obj.earned / obj.total) * 100) : 0}%)
                </span>
              </div>
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                <span className="md:hidden">
                  {obj.total > 0 ? Math.round((obj.earned / obj.total) * 100) : 0}%
                  {obj.unanswered > 0 ? ` · ${obj.unanswered} skipped` : ''}
                </span>
                <span className="hidden md:inline">
                  {obj.correct} correct · {obj.incorrect} incorrect · {obj.unanswered} unanswered
                </span>
              </p>
            </article>
          )}

          {th && (
            <article className="h-full rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 md:p-6 flex flex-col justify-between gap-1.5 md:gap-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Theory <span className="md:hidden">(Est.)</span><span className="hidden md:inline">section</span>
                </span>
                <span className="hidden md:inline font-label text-label-sm text-light-secondary dark:text-dark-secondary">
                  AI-assisted estimate
                </span>
              </div>
              <div className="flex flex-wrap items-baseline gap-1.5 md:gap-2">
                <span className="font-headline text-headline-md sm:text-headline-lg md:font-display md:text-display-lg text-light-on-surface dark:text-dark-on-surface tabular-nums">
                  {th.earned} / {th.total}
                </span>
                <span className="hidden md:inline font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                  ({th.total > 0 ? Math.round((th.earned / th.total) * 100) : 0}%)
                </span>
              </div>
              <p className="font-body text-body-sm text-light-secondary md:text-light-on-surface-variant dark:text-dark-secondary md:dark:text-dark-on-surface-variant text-balance">
                <span className="md:hidden">AI-assisted</span>
                <span className="hidden md:inline">Graded against uploaded marking guide</span>
              </p>
            </article>
          )}

          <article
            className={`h-full rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 md:p-6 flex flex-col justify-between gap-1.5 md:gap-3 ${
              obj && th ? 'col-span-2 md:col-span-1' : ''
            }`}
          >
            <span className="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Time used
            </span>
            <div className="flex items-baseline gap-2">
              <span className="font-headline text-headline-md sm:text-headline-lg md:font-display md:text-display-lg text-light-on-surface dark:text-dark-on-surface tabular-nums">
                {formatDuration(attempt.timeUsedSeconds)}
              </span>
            </div>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
              {timeSubtext}
            </p>
          </article>
        </section>

        {/* Attempt Comparison Banner (if multiple attempts exist) */}
        {prevPercent !== null && (
          <section className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-6 py-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <span className="material-symbols-outlined text-[20px] text-light-primary dark:text-dark-primary" aria-hidden="true">
                trending_up
              </span>
              <span className="font-body text-body-md text-light-on-surface dark:text-dark-on-surface">
                Overall score{' '}
                <span className="font-semibold tabular-nums">{overallPercent}%</span> compared to{' '}
                <span className="font-semibold tabular-nums">{prevPercent}%</span> on your previous attempt (
                {overallPercent - prevPercent >= 0
                  ? `+${overallPercent - prevPercent}%`
                  : `${overallPercent - prevPercent}%`}
                ).
              </span>
            </div>
          </section>
        )}

        {/* Topic Breakdown (only shown where topic tags exist) */}
        {attempt.topicResults && attempt.topicResults.length > 0 && (
          <section className="flex flex-col gap-3">
            <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
              Performance by topic
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {attempt.topicResults.map((tr) => (
                <div
                  key={tr.topicTitle}
                  className="rounded-DEFAULT bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 flex flex-col gap-1.5"
                >
                  <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface truncate">
                    {tr.topicTitle}
                  </span>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-mono text-mono-md text-light-primary dark:text-dark-primary tabular-nums">
                      {tr.earnedMarks} / {tr.totalMarks} marks
                    </span>
                    <span className="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                      {tr.percent}%
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* AI Review: Observed Facts vs Qualified Hypotheses */}
        <section className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-4 md:p-8 flex flex-col gap-4 md:gap-6">
          <header className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 md:gap-2.5">
              <span
                role="status"
                className="inline-flex items-center gap-1.5 rounded-full bg-light-secondary-container text-light-on-secondary-container px-2.5 md:px-3 py-0.5 md:py-1 font-label text-label-md"
              >
                AI Review
              </span>
              <h2 className="font-headline text-headline-sm md:text-headline-md text-light-on-surface dark:text-dark-on-surface">
                Attempt analysis &amp; revision priorities
              </h2>
            </div>

            {!attempt.aiReview && (
              <button
                type="button"
                disabled={isGeneratingReview}
                onClick={() => void handleRequestAIReview()}
                className="rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-4 md:px-5 py-2 font-label text-label-md md:text-label-lg hover:bg-light-primary-container disabled:opacity-60"
              >
                {isGeneratingReview ? 'Analyzing attempt...' : 'Generate AI Review'}
              </button>
            )}
          </header>

          {attempt.aiReview ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6">
              {/* Observed Performance */}
              <div className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 md:p-5 flex flex-col gap-2.5 md:gap-3">
                <h3 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                  Observed performance
                </h3>
                <ul className="flex flex-col gap-2 md:gap-2.5 font-body text-body-sm md:text-body-md text-light-on-surface dark:text-dark-on-surface list-disc list-inside">
                  {attempt.aiReview.observedPerformance.map((obs, i) => (
                    <li key={i}>
                      <span className="font-medium">{obs.label}: </span>
                      {obs.detail}
                    </li>
                  ))}
                </ul>
              </div>

              {/* Possible Patterns & Priority Topics */}
              <div className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 md:p-5 flex flex-col gap-2.5 md:gap-3">
                <h3 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                  Priority revision topics
                </h3>
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
                  {attempt.aiReview.hypothesisSummary}
                </p>
                <div className="flex flex-col gap-2 pt-1">
                  {attempt.aiReview.priorities.map((pr, idx) => {
                    const normalizedLevel = formatPriorityLabel(pr.priorityLevel, idx);
                    return (
                      <div
                        key={idx}
                        className="flex items-center justify-between gap-3 rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container px-3 md:px-3.5 py-2 md:py-2.5"
                      >
                        <span className="font-body text-body-sm md:text-body-md text-light-on-surface dark:text-dark-on-surface">
                          {pr.title}
                        </span>
                        <span
                          className={`font-label text-label-md shrink-0 whitespace-nowrap ${
                            normalizedLevel === 'High priority'
                              ? 'text-light-primary dark:text-dark-primary'
                              : 'text-light-secondary dark:text-dark-secondary'
                          }`}
                        >
                          {normalizedLevel}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            <p className="font-body text-body-sm md:text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Request an AI Review to separate observed question/topic performance from prioritized revision
              recommendations, or jump straight into targeted revision.
            </p>
          )}
        </section>

        {/* Answer-Level Review */}
        <section className="flex flex-col gap-3 md:gap-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2 md:gap-4">
            <h2 className="font-headline text-headline-sm md:text-headline-md text-light-on-surface dark:text-dark-on-surface">
              Answer review
            </h2>
            <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Showing items needing attention first
            </span>
          </div>

          <div className="flex flex-col gap-3 md:gap-4">
            {reviewItems.map((item, idx) => {
              if (item.kind === 'objective') {
                const iconName =
                  item.status === 'correct'
                    ? 'check_circle'
                    : item.status === 'unanswered'
                      ? 'remove_circle_outline'
                      : 'cancel';
                const iconClass =
                  item.status === 'correct'
                    ? 'text-light-primary dark:text-dark-primary'
                    : item.status === 'unanswered'
                      ? 'text-light-secondary dark:text-dark-secondary'
                      : 'text-light-error dark:text-dark-error';
                const statusLabel =
                  item.status === 'correct'
                    ? 'Correct'
                    : item.status === 'unanswered'
                      ? 'Unanswered'
                      : 'Incorrect';

                return (
                  <article
                    key={idx}
                    className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 md:p-6 flex flex-col gap-2.5 md:gap-3"
                  >
                    <header className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-1.5 sm:gap-2 md:gap-3">
                      <div className="flex items-center gap-2 md:gap-2.5">
                        <span className={`material-symbols-outlined text-[18px] md:text-[20px] ${iconClass}`} aria-hidden="true">
                          {iconName}
                        </span>
                        <span className="font-label text-label-md md:text-label-lg text-light-on-surface dark:text-dark-on-surface tabular-nums">
                          {item.numberLabel} · {statusLabel} ({item.marksEarned} / {item.marksTotal})
                        </span>
                      </div>
                      <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        {item.topicTitle} · {item.provenanceNote}
                      </span>
                    </header>
                    <p className="font-body text-body-sm md:text-body-md text-light-on-surface dark:text-dark-on-surface">
                      {item.prompt}
                    </p>
                    {item.status !== 'unanswered' && (
                      <p className="font-body text-body-sm md:text-body-md text-light-on-surface dark:text-dark-on-surface">
                        Your answer: <span className="font-mono text-mono-sm">{item.studentAnswerLabel}</span> · Correct:{' '}
                        <span className="font-mono text-mono-sm text-light-primary dark:text-dark-primary">
                          {item.correctAnswerLabel}
                        </span>
                      </p>
                    )}
                    <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
                      {item.explanation}
                    </p>
                  </article>
                );
              }

              return (
                <article
                  key={idx}
                  className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 md:p-6 flex flex-col gap-2.5 md:gap-3"
                >
                  <header className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-1.5 sm:gap-2 md:gap-3">
                    <div className="flex items-center gap-2 md:gap-2.5">
                      <span
                        className={`material-symbols-outlined text-[18px] md:text-[20px] ${
                          item.status === 'full'
                            ? 'text-light-primary dark:text-dark-primary'
                            : 'text-light-secondary dark:text-dark-secondary'
                        }`}
                        aria-hidden="true"
                      >
                        {item.status === 'full' ? 'check_circle' : 'fact_check'}
                      </span>
                      <span className="font-label text-label-md md:text-label-lg text-light-on-surface dark:text-dark-on-surface tabular-nums">
                        {item.numberLabel} · AI-assisted estimate ({item.marksEarned} / {item.marksTotal})
                      </span>
                    </div>
                    <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      {item.topicTitle} · {item.provenanceNote}
                    </span>
                  </header>
                  <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-pre-line">
                    {item.prompt}
                  </p>
                  {item.studentText && (
                    <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container p-3 md:p-3.5 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface whitespace-pre-line">
                      <span className="font-semibold">Your response: </span>
                      {item.studentText}
                    </div>
                  )}
                  <p className="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface text-pretty">
                    <span className="font-semibold">Marking guide review: </span>
                    {item.feedback}
                  </p>
                </article>
              );
            })}
          </div>
        </section>
      </main>

      {/* Bottom Targeted Revision Bar (Mobile) */}
      <div className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-light-surface-container-lowest dark:bg-dark-surface-container-low border-t border-light-outline-variant dark:border-dark-outline-variant px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] flex items-center gap-2.5">
        <button
          type="button"
          onClick={onRetakeExam}
          className="min-h-[44px] inline-flex items-center justify-center rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-4 py-2.5 font-label text-label-md shrink-0 whitespace-nowrap"
        >
          New exam
        </button>
        <button
          type="button"
          disabled={isStartingRevision}
          onClick={handleTargetedRevisionClick}
          className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-4 py-2.5 font-label text-label-lg disabled:opacity-60 whitespace-nowrap"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            auto_awesome
          </span>
          <span className="truncate">
            {isStartingRevision
              ? 'Preparing...'
              : hasActiveRevision
                ? 'Resume revision'
                : 'Start targeted revision'}
          </span>
        </button>
      </div>
    </div>
  );
}
