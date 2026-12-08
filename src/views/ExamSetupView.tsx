import { useMemo, useState } from 'react';
import {
  ExamAttempt,
  ExamFormat,
  ExamQuestionObjective,
  ExamQuestionTheory,
  Workspace,
} from '../types';
import { PREPARED_COURSES } from '../data/preparedCourses';
import { generateExamQuestionsApi } from '../lib/api';

interface ExamSetupViewProps {
  workspace: Workspace;
  defaultFormat: ExamFormat;
  onBack: () => void;
  onStartExam: (attempt: ExamAttempt) => void;
  onViewAttemptResults: (attempt: ExamAttempt) => void;
}

const QUESTION_OPTIONS_BY_FORMAT: Record<
  ExamFormat,
  Array<{ count: number; label: string; summary: string }>
> = {
  objective: [
    { count: 5, label: '5 Qs', summary: '5 MCQs (10 marks)' },
    { count: 10, label: '10 Qs', summary: '10 MCQs (20 marks)' },
    { count: 15, label: '15 Qs', summary: '15 MCQs (30 marks)' },
  ],
  theory: [
    { count: 2, label: '2 Qs', summary: '2 theory (20 marks)' },
    { count: 3, label: '3 Qs', summary: '3 theory (30 marks)' },
    { count: 4, label: '4 Qs', summary: '4 theory (40 marks)' },
  ],
  mixed: [
    { count: 6, label: '6 Qs', summary: '4 MCQ + 2 theory (28 marks)' },
    { count: 12, label: '12 Qs', summary: '10 MCQ + 2 theory (40 marks)' },
  ],
};

function defaultCountForFormat(format: ExamFormat): number {
  if (format === 'objective') return 10;
  if (format === 'theory') return 4;
  return 12;
}

export function ExamSetupView({
  workspace,
  defaultFormat,
  onBack,
  onStartExam,
  onViewAttemptResults,
}: ExamSetupViewProps) {
  const initialFormat: ExamFormat =
    workspace.examStyle === 'objective'
      ? 'objective'
      : workspace.examStyle === 'theory'
        ? 'theory'
        : workspace.examStyle === 'both'
          ? defaultFormat
          : defaultFormat;

  const [format, setFormat] = useState<ExamFormat>(initialFormat);
  const [questionCount, setQuestionCount] = useState<number>(defaultCountForFormat(initialFormat));
  const [timeLimitMinutes, setTimeLimitMinutes] = useState<number | null>(60);
  const [selectedTopicIds, setSelectedTopicIds] = useState<string[]>(() => {
    const active = workspace.topics
      .filter((t) => t.status === 'completed' || t.status === 'in_progress')
      .map((t) => t.id);
    return active.length > 0 ? active : workspace.topics.slice(0, 3).map((t) => t.id);
  });

  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState('');

  const allSelected =
    workspace.topics.length > 0 && selectedTopicIds.length === workspace.topics.length;

  const handleFormatChange = (next: ExamFormat) => {
    setFormat(next);
    setQuestionCount(defaultCountForFormat(next));
  };

  const toggleTopic = (topicId: string) => {
    setSelectedTopicIds((prev) =>
      prev.includes(topicId) ? prev.filter((id) => id !== topicId) : [...prev, topicId]
    );
  };

  const toggleAllTopics = () => {
    if (allSelected) {
      setSelectedTopicIds(workspace.topics[0] ? [workspace.topics[0].id] : []);
    } else {
      setSelectedTopicIds(workspace.topics.map((t) => t.id));
    }
  };

  const selectedTopics = useMemo(
    () => workspace.topics.filter((t) => selectedTopicIds.includes(t.id)),
    [workspace.topics, selectedTopicIds]
  );

  const currentQuestionOpt = useMemo(() => {
    const opts = QUESTION_OPTIONS_BY_FORMAT[format];
    return opts.find((o) => o.count === questionCount) || opts[0];
  }, [format, questionCount]);

  const handleStartExam = async () => {
    if (selectedTopics.length === 0 || isGenerating) return;
    setError('');
    setIsGenerating(true);

    try {
      const groundingContext = workspace.materials
        .filter((m) => m.status === 'extracted' && m.extractedText)
        .map((m) => `[${m.filename}]: ${m.extractedText}`)
        .join('\n\n');

      const preparedCourse = PREPARED_COURSES.find((c) => c.id === workspace.preparedCourseId);

      // Include matching verified bank items if available, then fill the rest via Gemini API
      const matchingVerifiedObj = (preparedCourse?.verifiedObjectiveBank || []).filter((q) =>
        selectedTopics.some((t) => t.id === q.topicId || t.title === q.topicTitle)
      );
      const matchingVerifiedTheory = (preparedCourse?.verifiedTheoryBank || []).filter((q) =>
        selectedTopics.some((t) => t.id === q.topicId || t.title === q.topicTitle)
      );

      const targetObjCount =
        format === 'objective' ? questionCount : format === 'mixed' ? questionCount - 2 : 0;
      const targetTheoryCount = format === 'theory' ? questionCount : format === 'mixed' ? 2 : 0;

      const pickedVerifiedObj: ExamQuestionObjective[] = matchingVerifiedObj
        .slice(0, Math.min(2, targetObjCount))
        .map((q, idx) => ({
          ...q,
          id: `q-ver-obj-${Date.now()}-${idx}`,
        }));

      const pickedVerifiedTheory: ExamQuestionTheory[] = matchingVerifiedTheory
        .slice(0, Math.min(1, targetTheoryCount))
        .map((q, idx) => ({
          ...q,
          id: `q-ver-th-${Date.now()}-${idx}`,
        }));

      const remainingObj = Math.max(0, targetObjCount - pickedVerifiedObj.length);
      const remainingTheory = Math.max(0, targetTheoryCount - pickedVerifiedTheory.length);

      let generatedObj: ExamQuestionObjective[] = [];
      let generatedTheory: ExamQuestionTheory[] = [];

      if (remainingObj > 0 || remainingTheory > 0) {
        const apiFormat: ExamFormat =
          remainingObj > 0 && remainingTheory > 0
            ? 'mixed'
            : remainingObj > 0
              ? 'objective'
              : 'theory';
        const apiCount = remainingObj + remainingTheory;

        const generated = await generateExamQuestionsApi({
          courseTitle: workspace.title,
          courseCode: workspace.courseCode,
          format: apiFormat,
          questionCount: apiCount,
          topics: selectedTopics.map((t) => t.title),
          groundingContext:
            groundingContext || preparedCourse?.groundingNotes || workspace.summaryPreview,
        });

        generatedObj = (generated.objectiveQuestions || []).slice(0, remainingObj).map((q, idx) => {
          const matchedTopic =
            selectedTopics.find((t) => t.title.toLowerCase() === q.topicTitle?.toLowerCase()) ||
            selectedTopics[idx % selectedTopics.length];
          return {
            id: `q-gen-obj-${Date.now()}-${idx}`,
            kind: 'objective',
            topicId: matchedTopic.id,
            topicTitle: matchedTopic.title,
            marks: 2,
            prompt: q.prompt,
            options:
              Array.isArray(q.options) && q.options.length >= 2
                ? q.options.slice(0, 4)
                : ['Option A', 'Option B', 'Option C', 'Option D'],
            correctIndex: typeof q.correctIndex === 'number' ? q.correctIndex : 0,
            explanation: q.explanation || 'Review the topic formula and derivation.',
            provenance: 'generated_practice',
            provenanceNote: 'AI-generated practice',
          };
        });

        generatedTheory = (generated.theoryQuestions || [])
          .slice(0, remainingTheory)
          .map((q, idx) => {
            const matchedTopic =
              selectedTopics.find((t) => t.title.toLowerCase() === q.topicTitle?.toLowerCase()) ||
              selectedTopics[idx % selectedTopics.length];
            const partAMarks = q.partAMarks || 4;
            const partBMarks = q.partBMarks || 6;
            return {
              id: `q-gen-th-${Date.now()}-${idx}`,
              kind: 'theory',
              topicId: matchedTopic.id,
              topicTitle: matchedTopic.title,
              marks: partAMarks + partBMarks,
              partAPrompt: q.partAPrompt,
              partAMarks,
              partBPrompt: q.partBPrompt,
              partBMarks,
              markingGuide: q.markingGuide,
              provenance: 'generated_practice',
              provenanceNote: 'AI-generated practice',
            };
          });
      }

      const objectiveQuestions = [...pickedVerifiedObj, ...generatedObj];
      const theoryQuestions = [...pickedVerifiedTheory, ...generatedTheory];

      const attempt: ExamAttempt = {
        id: `att-${Date.now()}`,
        workspaceId: workspace.id,
        config: {
          format,
          selectedTopicIds,
          questionCount: objectiveQuestions.length + theoryQuestions.length,
          timeLimitMinutes,
        },
        startedAt: new Date().toISOString(),
        timeUsedSeconds: 0,
        timeLimitSeconds: timeLimitMinutes !== null ? timeLimitMinutes * 60 : null,
        status: 'in_progress',
        objectiveQuestions,
        theoryQuestions,
        objectiveAnswers: {},
        theoryAnswers: {},
        flaggedIds: [],
      };

      onStartExam(attempt);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not generate Practice Exam questions. Please check your connection and try again.'
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const completedAttempts = workspace.examAttempts.filter((a) => a.status !== 'in_progress');
  const latestAttempt = completedAttempts[completedAttempts.length - 1];

  return (
    <div className="min-h-screen flex flex-col bg-light-surface dark:bg-dark-surface">
      {/* Contextual Task Flow Header */}
      <header className="sticky top-0 z-30 bg-light-surface-container-lowest dark:bg-dark-surface-container-low border-b border-light-outline-variant dark:border-dark-outline-variant">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 sm:gap-4 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-3.5 py-1.5 font-label text-label-md transition-colors duration-state-change ease-state-change hover:bg-light-surface-container-low focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary shrink-0 whitespace-nowrap"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                arrow_back
              </span>
              <span>Back to {workspace.courseCode || 'Workspace'}</span>
            </button>

            <div className="flex items-center gap-3 min-w-0">
              <h1 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface truncate">
                Practice Exam Setup
              </h1>
              <span
                role="status"
                className="hidden sm:inline-flex items-center rounded-full bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant px-3 py-1 font-label text-label-md shrink-0"
              >
                AI-generated practice
              </span>
            </div>
          </div>

          <span className="hidden md:inline font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0">
            {workspace.title}
          </span>
        </div>
      </header>

      {/* Main Configuration Grid */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left: Configuration Form (8 cols) */}
        <div className="lg:col-span-8 flex flex-col gap-8">
          <section className="flex flex-col gap-2">
            <h2 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface text-balance">
              Configure your Practice Exam
            </h2>
            <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty max-w-prose">
              Questions are generated from your {workspace.courseCode || workspace.title} materials and past-paper
              patterns. Pick the format that matches your upcoming exam.
            </p>
          </section>

          {latestAttempt && (
            <section className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="material-symbols-outlined text-[20px] text-light-primary dark:text-dark-primary" aria-hidden="true">
                  history
                </span>
                <div className="flex flex-col">
                  <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                    Previous Practice Exam recorded
                  </span>
                  <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                    {latestAttempt.objectiveScore
                      ? `Objective ${latestAttempt.objectiveScore.earned}/${latestAttempt.objectiveScore.total}`
                      : ''}
                    {latestAttempt.objectiveScore && latestAttempt.theoryScore ? ' · ' : ''}
                    {latestAttempt.theoryScore
                      ? `Theory ${latestAttempt.theoryScore.earned}/${latestAttempt.theoryScore.total} (AI estimate)`
                      : ''}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onViewAttemptResults(latestAttempt)}
                className="rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low text-light-on-surface dark:text-dark-on-surface px-4 py-1.5 font-label text-label-md hover:bg-light-surface-container"
              >
                View last AI review
              </button>
            </section>
          )}

          {/* 1. Exam Format */}
          <section className="flex flex-col gap-3">
            <div className="flex flex-wrap items-baseline justify-between gap-4">
              <h3 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                Exam format
              </h3>
              <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Supports Objective-only, Theory-only, or Mixed papers
              </span>
            </div>

            <fieldset className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <legend className="sr-only">Choose Practice Exam format</legend>

              {(
                [
                  {
                    value: 'objective' as const,
                    icon: 'checklist',
                    title: 'Objective only',
                    desc: 'Multiple-choice questions with instant auto-grading.',
                  },
                  {
                    value: 'theory' as const,
                    icon: 'edit_note',
                    title: 'Theory only',
                    desc: 'Proofs and derivations via typing, voice, or paper upload.',
                  },
                  {
                    value: 'mixed' as const,
                    icon: 'view_agenda',
                    title: 'Mixed paper',
                    desc: 'Section A Objective plus Section B Theory questions.',
                  },
                ] as const
              ).map((opt) => {
                const selected = format === opt.value;
                return (
                  <label
                    key={opt.value}
                    className={`rounded-md p-5 flex flex-col gap-3 cursor-pointer transition-colors duration-state-change ease-state-change ${
                      selected
                        ? 'border-2 border-light-primary dark:border-dark-primary bg-light-surface-container-low dark:bg-dark-surface-container'
                        : 'border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low hover:bg-light-surface-container-low'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`material-symbols-outlined text-[22px] ${
                          selected
                            ? 'text-light-primary dark:text-dark-primary'
                            : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                        }`}
                        aria-hidden="true"
                      >
                        {opt.icon}
                      </span>
                      <input
                        type="radio"
                        name="exam-format"
                        value={opt.value}
                        checked={selected}
                        onChange={() => handleFormatChange(opt.value)}
                        className="w-4 h-4 text-light-primary border-light-outline focus:ring-light-primary"
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <span className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                        {opt.title}
                      </span>
                      <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
                        {opt.desc}
                      </p>
                    </div>
                  </label>
                );
              })}
            </fieldset>
          </section>

          {/* 2. Topic Scope */}
          <section className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-6 flex flex-col gap-4">
            <div className="flex items-center justify-between gap-4">
              <div className="flex flex-col gap-0.5">
                <h3 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                  Topics included
                </h3>
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Select specific outline topics or test across the full course.
                </p>
              </div>
              <button
                type="button"
                onClick={toggleAllTopics}
                className="rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-3.5 py-1.5 font-label text-label-md hover:bg-light-surface-container-low shrink-0 whitespace-nowrap"
              >
                {allSelected ? 'Deselect extras' : `Select all (${workspace.topics.length})`}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {workspace.topics.map((topic, idx) => {
                const checked = selectedTopicIds.includes(topic.id);
                const statusSub =
                  topic.status === 'completed'
                    ? `Completed${topic.masteryPercent ? ` · ${topic.masteryPercent}% mastery` : ''}`
                    : topic.status === 'in_progress'
                      ? 'In progress · Recommended focus'
                      : 'Not started yet';
                return (
                  <label
                    key={topic.id}
                    className={`flex items-center gap-3 rounded-DEFAULT px-4 py-3 cursor-pointer transition-colors duration-state-change ease-state-change ${
                      checked
                        ? 'border-2 border-light-primary dark:border-dark-primary bg-light-surface-container-low dark:bg-dark-surface-container'
                        : 'border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low hover:bg-light-surface-container-low'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleTopic(topic.id)}
                      className="w-4 h-4 rounded-sm text-light-primary border-light-outline focus:ring-light-primary shrink-0"
                    />
                    <div className="flex flex-col min-w-0">
                      <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface truncate">
                        {idx + 1}. {topic.title}
                      </span>
                      <span
                        className={`font-body text-body-sm ${
                          topic.status === 'in_progress'
                            ? 'text-light-secondary dark:text-dark-secondary'
                            : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                        }`}
                      >
                        {statusSub}
                      </span>
                    </div>
                  </label>
                );
              })}
            </div>
          </section>

          {/* 3. Question Count & Timer */}
          <section className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-6 grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div className="flex flex-col gap-3">
              <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                Number of questions
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {QUESTION_OPTIONS_BY_FORMAT[format].map((opt) => {
                  const pressed = questionCount === opt.count;
                  return (
                    <button
                      key={opt.count}
                      type="button"
                      aria-pressed={pressed}
                      onClick={() => setQuestionCount(opt.count)}
                      className={
                        pressed
                          ? 'rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-4 py-1.5 font-mono text-mono-sm tabular-nums'
                          : 'rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-4 py-1.5 font-mono text-mono-sm tabular-nums hover:bg-light-surface-container-low'
                      }
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {format === 'objective'
                  ? 'Each multiple-choice question carries 2 marks.'
                  : format === 'theory'
                    ? 'Each theory question includes multi-part sub-questions (10 marks each).'
                    : 'Combines objective Section A MCQs with multi-part Section B theory questions.'}
              </p>
            </div>

            <div className="flex flex-col gap-3">
              <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                Time limit
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    { value: 45, label: '45 min' },
                    { value: 60, label: '60 min' },
                    { value: null, label: 'Untimed' },
                  ] as const
                ).map((opt) => {
                  const pressed = timeLimitMinutes === opt.value;
                  return (
                    <button
                      key={String(opt.value)}
                      type="button"
                      aria-pressed={pressed}
                      onClick={() => setTimeLimitMinutes(opt.value)}
                      className={
                        pressed
                          ? 'rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-4 py-1.5 font-mono text-mono-sm tabular-nums'
                          : 'rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-4 py-1.5 font-mono text-mono-sm tabular-nums hover:bg-light-surface-container-low'
                      }
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Autosaves continuously while you work.
              </p>
            </div>
          </section>

          {error && (
            <div
              role="alert"
              className="rounded-DEFAULT bg-light-error-container text-light-on-error-container px-4 py-3 font-body text-body-sm"
            >
              {error}
            </div>
          )}
        </div>

        {/* Right: Exam Summary & Start CTA (4 cols) */}
        <aside className="lg:col-span-4 rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-6 flex flex-col gap-5 lg:sticky lg:top-24">
          <header className="flex flex-col gap-1 pb-4 border-b border-light-surface-container dark:border-dark-surface-container">
            <span className="font-label text-label-md text-light-secondary dark:text-dark-secondary">
              Ready to begin
            </span>
            <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
              Exam summary
            </h2>
          </header>

          <dl className="flex flex-col gap-3.5">
            <div className="flex items-center justify-between gap-4">
              <dt className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Course
              </dt>
              <dd className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                {workspace.courseCode || workspace.title}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Format
              </dt>
              <dd className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                {format === 'objective'
                  ? 'Objective only'
                  : format === 'theory'
                    ? 'Theory only'
                    : 'Mixed paper'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Topics
              </dt>
              <dd className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface tabular-nums">
                {selectedTopics.length} selected
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Questions
              </dt>
              <dd className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface tabular-nums">
                {currentQuestionOpt.summary}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Duration
              </dt>
              <dd className="font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface tabular-nums">
                {timeLimitMinutes !== null ? `${timeLimitMinutes}:00` : 'Untimed'}
              </dd>
            </div>
          </dl>

          <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container p-4 flex items-start gap-2.5">
            <span
              className="material-symbols-outlined text-[18px] text-light-primary dark:text-dark-primary shrink-0 mt-0.5"
              aria-hidden="true"
            >
              info
            </span>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
              {format === 'objective'
                ? 'Answers are autosaved as you navigate and graded immediately upon submission.'
                : 'You can type equations, dictate steps by voice, or upload photos of handwritten derivations.'}
            </p>
          </div>

          <button
            type="button"
            disabled={selectedTopics.length === 0 || isGenerating}
            onClick={handleStartExam}
            className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-6 py-3 font-label text-label-lg transition-colors duration-state-change ease-state-change hover:bg-light-primary-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary disabled:opacity-60 whitespace-nowrap"
          >
            <span>{isGenerating ? 'Preparing exam paper...' : 'Start Practice Exam'}</span>
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              arrow_forward
            </span>
          </button>
        </aside>
      </main>
    </div>
  );
}
