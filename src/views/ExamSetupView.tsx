import { useMemo, useState } from 'react';
import {
  AssessmentMode,
  ExamAttempt,
  ExamFormat,
  ExamQuestionObjective,
  ExamQuestionTheory,
  ExamSetupPreset,
  OutlineTopic,
  Workspace,
} from '../types';
import { PREPARED_COURSES } from '../data/preparedCourses';
import { generateExamQuestionsApi } from '../lib/api';
import { FriendlyErrorInfo, classifyAppError } from '../lib/errorHelpers';
import { SmartErrorBanner } from '../components/SmartErrorBanner';
import { ApexOwlAvatar } from '../components/ApexOwlAvatar';

function getTopicLearntInfo(topic: OutlineTopic): {
  isLearnt: boolean;
  learntCount: number;
  totalParts: number;
  badgeText: string;
} {
  const totalParts = Array.isArray(topic.parts) ? topic.parts.length : 0;
  const learntSet = new Set<number>(Array.isArray(topic.completedParts) ? topic.completedParts : []);
  if (typeof topic.currentPartIndex === 'number' && topic.currentPartIndex > 0) {
    for (let i = 0; i < topic.currentPartIndex; i++) {
      learntSet.add(i);
    }
  }
  if (topic.status === 'completed') {
    if (totalParts > 0) {
      for (let i = 0; i < totalParts; i++) learntSet.add(i);
    }
    return {
      isLearnt: true,
      learntCount: totalParts || 1,
      totalParts,
      badgeText: totalParts > 0 ? `Learnt · ${totalParts}/${totalParts} parts` : 'Learnt',
    };
  }
  const learntCount =
    totalParts > 0
      ? Array.from(learntSet).filter((idx) => idx >= 0 && idx < totalParts).length
      : learntSet.size;
  if (learntCount > 0) {
    return {
      isLearnt: true,
      learntCount,
      totalParts,
      badgeText: totalParts > 0 ? `Learnt · ${learntCount}/${totalParts} parts` : 'Learnt',
    };
  }
  return { isLearnt: false, learntCount: 0, totalParts, badgeText: '' };
}

interface ExamSetupViewProps {
  workspace: Workspace;
  defaultFormat: ExamFormat;
  studyLevel?: string;
  initialPreset?: ExamSetupPreset | null;
  onClearPreset?: () => void;
  onBack: () => void;
  onOpenUpgrade?: () => void;
  onStartExam: (attempt: ExamAttempt) => void;
  onViewAttemptResults: (attempt: ExamAttempt) => void;
}

const EXAM_OBJ_COUNTS = [40, 50, 60] as const;
const QUIZ_OBJ_COUNTS = [15, 20, 25, 30] as const;
const THEORY_COUNTS_EXAM = [3, 4, 5] as const;
const THEORY_COUNTS_QUIZ = [1, 2, 3, 4, 5] as const;

const TIMER_PRESETS_EXAM: Array<{ value: number | null; label: string }> = [
  { value: 45, label: '45 min' },
  { value: 60, label: '60 min' },
  { value: 90, label: '90 min' },
  { value: 120, label: '120 min' },
  { value: null, label: 'Untimed' },
];

const TIMER_PRESETS_QUIZ: Array<{ value: number | null; label: string }> = [
  { value: 15, label: '15 min' },
  { value: 20, label: '20 min' },
  { value: 30, label: '30 min' },
  { value: 45, label: '45 min' },
  { value: null, label: 'Untimed' },
];

export function ExamSetupView({
  workspace,
  defaultFormat,
  studyLevel,
  initialPreset,
  onClearPreset,
  onBack,
  onOpenUpgrade,
  onStartExam,
  onViewAttemptResults,
}: ExamSetupViewProps) {
  const initialFormat: ExamFormat = initialPreset?.subTopicTitle
    ? 'objective'
    : workspace.examStyle === 'objective'
      ? 'objective'
      : workspace.examStyle === 'theory'
        ? 'theory'
        : defaultFormat;

  const isPresetQuiz = initialPreset?.mode === 'quiz' || Boolean(initialPreset?.subTopicTitle);

  const [mode, setMode] = useState<AssessmentMode>(isPresetQuiz ? 'quiz' : 'exam');
  const [format, setFormat] = useState<ExamFormat>(initialFormat);
  const [objectiveCount, setObjectiveCount] = useState<number>(isPresetQuiz ? 15 : 40);
  const [theoryCount, setTheoryCount] = useState<number>(isPresetQuiz ? 2 : 5);
  const [timeLimitMinutes, setTimeLimitMinutes] = useState<number | null>(isPresetQuiz ? 15 : 90);
  const [customMinutesInput, setCustomMinutesInput] = useState<string>('');
  const [focusedSubTopic, setFocusedSubTopic] = useState<string>(
    initialPreset?.subTopicTitle?.trim() || ''
  );

  const learntTopicIds = useMemo(
    () => workspace.topics.filter((t) => getTopicLearntInfo(t).isLearnt).map((t) => t.id),
    [workspace.topics]
  );

  const [selectedTopicIds, setSelectedTopicIds] = useState<string[]>(() => {
    if (initialPreset?.topicId && workspace.topics.some((t) => t.id === initialPreset.topicId)) {
      return [initialPreset.topicId];
    }
    const learnt = workspace.topics.filter((t) => getTopicLearntInfo(t).isLearnt).map((t) => t.id);
    if (learnt.length > 0) return learnt;
    const active = workspace.topics
      .filter((t) => t.status === 'completed' || t.status === 'in_progress')
      .map((t) => t.id);
    if (active.length > 0) return active;
    return workspace.topics.map((t) => t.id);
  });

  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<FriendlyErrorInfo | null>(null);

  const allSelected =
    workspace.topics.length > 0 && selectedTopicIds.length === workspace.topics.length;
  const onlyLearntSelected =
    learntTopicIds.length > 0 &&
    selectedTopicIds.length === learntTopicIds.length &&
    learntTopicIds.every((id) => selectedTopicIds.includes(id));

  const activeObjCount = format === 'theory' ? 0 : objectiveCount;
  const activeTheoryCount = format === 'objective' ? 0 : theoryCount;
  const totalQuestionCount = activeObjCount + activeTheoryCount;
  const totalEstimatedMarks = activeObjCount * 2 + activeTheoryCount * 10;

  const handleModeChange = (nextMode: AssessmentMode) => {
    setMode(nextMode);
    if (nextMode === 'exam') {
      setObjectiveCount(40);
      setTheoryCount(5);
      setTimeLimitMinutes(format === 'theory' ? 60 : 90);
    } else {
      setObjectiveCount(20);
      setTheoryCount(2);
      setTimeLimitMinutes(20);
    }
    setCustomMinutesInput('');
  };

  const handleFormatChange = (next: ExamFormat) => {
    setFormat(next);
    if (mode === 'exam') {
      if (next === 'objective') setObjectiveCount(40);
      if (next === 'theory') setTheoryCount(5);
    } else {
      if (next === 'objective') setObjectiveCount(20);
      if (next === 'theory') setTheoryCount(2);
    }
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

  const preparedCourse = useMemo(
    () => PREPARED_COURSES.find((c) => c.id === workspace.preparedCourseId),
    [workspace.preparedCourseId]
  );

  const topicCoverage = useMemo(() => {
    const pastText = workspace.materials
      .filter((m) => m.status === 'extracted' && m.extractedText && m.role === 'past_questions')
      .map((m) => m.extractedText || '')
      .join(' ')
      .toLowerCase();

    const covered: string[] = [];
    const sparse: string[] = [];

    for (const t of selectedTopics) {
      const hasVerifiedObj = (preparedCourse?.verifiedObjectiveBank || []).some(
        (q) => q.topicId === t.id || q.topicTitle === t.title
      );
      const hasVerifiedTheory = (preparedCourse?.verifiedTheoryBank || []).some(
        (q) => q.topicId === t.id || q.topicTitle === t.title
      );
      const topicKeywords = t.title
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 4);
      const matchedPastMat =
        pastText.length > 0 && topicKeywords.some((kw) => pastText.includes(kw));

      if (hasVerifiedObj || hasVerifiedTheory || matchedPastMat) {
        covered.push(t.title);
      } else {
        sparse.push(t.title);
      }
    }
    return { covered, sparse };
  }, [selectedTopics, preparedCourse, workspace.materials]);

  const summaryQuestionsLabel = useMemo(() => {
    if (format === 'objective') {
      return `${activeObjCount} MCQs (${activeObjCount * 2} marks)`;
    }
    if (format === 'theory') {
      return `Q1–Q${activeTheoryCount} multi-part (${activeTheoryCount * 10} marks)`;
    }
    return `${activeObjCount} MCQ + ${activeTheoryCount} Theory (${totalEstimatedMarks} marks)`;
  }, [format, activeObjCount, activeTheoryCount, totalEstimatedMarks]);

  const handleStartExam = async () => {
    if (selectedTopics.length === 0 || isGenerating) return;
    setError(null);
    setIsGenerating(true);

    try {
      const notesMaterials = workspace.materials
        .filter((m) => m.status === 'extracted' && m.extractedText && m.role !== 'past_questions')
        .map((m) => `[${m.filename}]: ${m.extractedText}`)
        .join('\n\n');

      const pastMaterials = workspace.materials
        .filter((m) => m.status === 'extracted' && m.extractedText && m.role === 'past_questions')
        .map((m) => `[Past Paper: ${m.filename}]: ${m.extractedText}`)
        .join('\n\n');

      const preparedCourse = PREPARED_COURSES.find((c) => c.id === workspace.preparedCourseId);

      // Include all matching verified past questions for the selected topics first
      const matchingVerifiedObj = (preparedCourse?.verifiedObjectiveBank || []).filter((q) =>
        selectedTopics.some((t) => t.id === q.topicId || t.title === q.topicTitle)
      );
      const matchingVerifiedTheory = (preparedCourse?.verifiedTheoryBank || []).filter((q) =>
        selectedTopics.some((t) => t.id === q.topicId || t.title === q.topicTitle)
      );

      const pickedVerifiedObj: ExamQuestionObjective[] = matchingVerifiedObj
        .slice(0, activeObjCount)
        .map((q, idx) => ({
          ...q,
          id: `q-ver-obj-${Date.now()}-${idx}`,
        }));

      const pickedVerifiedTheory: ExamQuestionTheory[] = matchingVerifiedTheory
        .slice(0, activeTheoryCount)
        .map((q, idx) => ({
          ...q,
          subParts: q.subParts || [
            { label: '(a)', prompt: q.partAPrompt, marks: q.partAMarks || 4 },
            { label: '(b)', prompt: q.partBPrompt, marks: q.partBMarks || 6 },
          ],
          id: `q-ver-th-${Date.now()}-${idx}`,
        }));

      const remainingObj = Math.max(0, activeObjCount - pickedVerifiedObj.length);
      const remainingTheory = Math.max(0, activeTheoryCount - pickedVerifiedTheory.length);

      let generatedObj: ExamQuestionObjective[] = [];
      let generatedTheory: ExamQuestionTheory[] = [];

      if (remainingObj > 0 || remainingTheory > 0) {
        const apiFormat: ExamFormat =
          remainingObj > 0 && remainingTheory > 0
            ? 'mixed'
            : remainingObj > 0
              ? 'objective'
              : 'theory';

        // Give the AI real examples of this course's past questions + Drive past-paper names so generated items closely mirror them
        const verifiedExemplars = [
          ...matchingVerifiedObj
            .slice(0, 5)
            .map((q, i) => `Past OBJ ${i + 1} (${q.topicTitle}): ${q.prompt} | Options: ${q.options.join(' / ')}`),
          ...matchingVerifiedTheory
            .slice(0, 3)
            .map(
              (q, i) =>
                `Past Theory ${i + 1} (${q.topicTitle}): (a) ${q.partAPrompt} (${bTrim(q.partBPrompt)})`
            ),
          ...(preparedCourse?.driveMaterials || [])
            .filter((m) => m.role === 'past_questions')
            .map((m) => `Past question paper reference: ${m.title}`),
        ].join('\n');

        const topicDetails = selectedTopics.map((t) => ({
          title: t.title,
          summary: (t.summary || '').trim(),
          parts: Array.isArray(t.parts) ? t.parts.map((p) => p.trim()).filter(Boolean).slice(0, 12) : [],
          sourceRef: (t.sourceRef || '').trim(),
        }));

        const pastQuestionsContext = [pastMaterials, verifiedExemplars]
          .filter(Boolean)
          .join('\n\n')
          .slice(0, 40_000);

        const groundingContext = [
          notesMaterials,
          preparedCourse?.groundingNotes,
          workspace.summaryPreview,
        ]
          .filter(Boolean)
          .join('\n\n')
          .slice(0, 80_000);

        const generated = await generateExamQuestionsApi({
          courseTitle: workspace.title,
          courseCode: workspace.courseCode,
          studyLevel,
          workspaceId: workspace.id,
          mode,
          format: apiFormat,
          questionCount: remainingObj + remainingTheory,
          objectiveCount: remainingObj,
          theoryCount: remainingTheory,
          topics: selectedTopics.map((t) => t.title),
          topicDetails,
          focusedSubTopic: focusedSubTopic || undefined,
          coveredTopics: topicCoverage.covered,
          sparseTopics: topicCoverage.sparse,
          groundingContext,
          pastQuestionsContext,
          existingObjectivePrompts: pickedVerifiedObj.map((q) => q.prompt).filter(Boolean),
          existingObjectiveItems: pickedVerifiedObj
            .filter((q) => Boolean(q.prompt))
            .map((q) => ({
              topicTitle: q.topicTitle,
              prompt: q.prompt,
              correctOption: q.options?.[q.correctIndex] || '',
            })),
          existingTheoryPrompts: pickedVerifiedTheory.map((q) => q.partAPrompt).filter(Boolean),
        });

        const resolveProvenance = (
          sourceBasis: 'past_paper_style' | 'course_note_practice' | undefined,
          topicTitle: string
        ) => {
          const isSparse = topicCoverage.sparse.includes(topicTitle);
          if (sourceBasis === 'past_paper_style' || (!sourceBasis && !isSparse && pastQuestionsContext.trim())) {
            return {
              provenance: 'past_paper_style' as const,
              provenanceNote: 'Past-paper style (AI)',
            };
          }
          if (sourceBasis === 'course_note_practice' || isSparse || notesMaterials.trim()) {
            return {
              provenance: 'course_note_practice' as const,
              provenanceNote: 'Course-note practice (AI)',
            };
          }
          return {
            provenance: 'generated_practice' as const,
            provenanceNote: 'AI-generated practice',
          };
        };

        generatedObj = (generated.objectiveQuestions || []).slice(0, remainingObj).map((q, idx) => {
          const matchedTopic =
            selectedTopics.find((t) => t.title.toLowerCase() === q.topicTitle?.toLowerCase()) ||
            selectedTopics[idx % selectedTopics.length];
          const prov = resolveProvenance(q.sourceBasis, matchedTopic.title);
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
            provenance: prov.provenance,
            provenanceNote: prov.provenanceNote,
          };
        });

        generatedTheory = (generated.theoryQuestions || [])
          .slice(0, remainingTheory)
          .map((q, idx) => {
            const matchedTopic =
              selectedTopics.find((t) => t.title.toLowerCase() === q.topicTitle?.toLowerCase()) ||
              selectedTopics[idx % selectedTopics.length];
            const cleanSubs =
              Array.isArray(q.subParts) && q.subParts.length > 0
                ? q.subParts
                : [
                    { label: '(a)', prompt: q.partAPrompt, marks: q.partAMarks || 4 },
                    { label: '(b)', prompt: q.partBPrompt, marks: q.partBMarks || 6 },
                  ];
            const totalMarks = cleanSubs.reduce((sum, sp) => sum + (sp.marks || 0), 0) || 10;
            const prov = resolveProvenance(q.sourceBasis, matchedTopic.title);
            return {
              id: `q-gen-th-${Date.now()}-${idx}`,
              kind: 'theory',
              topicId: matchedTopic.id,
              topicTitle: matchedTopic.title,
              marks: totalMarks,
              partAPrompt: q.partAPrompt || cleanSubs[0]?.prompt || '',
              partAMarks: q.partAMarks || cleanSubs[0]?.marks || 4,
              partBPrompt: q.partBPrompt || cleanSubs[1]?.prompt || '',
              partBMarks: q.partBMarks || cleanSubs[1]?.marks || 6,
              subParts: cleanSubs,
              markingGuide: q.markingGuide,
              provenance: prov.provenance,
              provenanceNote: prov.provenanceNote,
            };
          });
      }

      const objectiveQuestions = [...pickedVerifiedObj, ...generatedObj];
      const theoryQuestions = [...pickedVerifiedTheory, ...generatedTheory];

      if (objectiveQuestions.length === 0 && theoryQuestions.length === 0) {
        throw new Error('No questions were generated for this exam. Please tap Start again to retry.');
      }

      const attempt: ExamAttempt = {
        id: `att-${Date.now()}`,
        workspaceId: workspace.id,
        config: {
          mode,
          format,
          selectedTopicIds,
          questionCount: objectiveQuestions.length + theoryQuestions.length,
          objectiveCount: objectiveQuestions.length,
          theoryCount: theoryQuestions.length,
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
        classifyAppError(
          err,
          'Could not generate assessment questions. Please check your connection and try again.'
        )
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const completedAttempts = workspace.examAttempts.filter((a) => a.status !== 'in_progress');
  const latestAttempt = completedAttempts[completedAttempts.length - 1];
  const timerPresets = mode === 'exam' ? TIMER_PRESETS_EXAM : TIMER_PRESETS_QUIZ;
  const objCountOptions = mode === 'exam' ? EXAM_OBJ_COUNTS : QUIZ_OBJ_COUNTS;
  const theoryCountOptions = mode === 'exam' ? THEORY_COUNTS_EXAM : THEORY_COUNTS_QUIZ;

  return (
    <div className="min-h-screen flex flex-col bg-light-surface dark:bg-dark-surface">
      {/* Contextual Task Flow Header */}
      <header className="sticky top-0 z-30 pt-[env(safe-area-inset-top)] bg-light-surface-container-lowest dark:bg-dark-surface-container-low border-b border-light-outline-variant dark:border-dark-outline-variant">
        <div className="max-w-6xl mx-auto px-4 md:px-6 h-14 md:h-16 flex items-center justify-between gap-2 md:gap-4">
          <div className="flex items-center gap-2 md:gap-4 min-w-0">
            <button
              type="button"
              onClick={onBack}
              aria-label={`Back to ${workspace.courseCode || 'Workspace'}`}
              className="inline-flex items-center justify-center w-10 h-10 md:w-auto md:h-auto gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface md:px-3.5 md:py-1.5 font-label text-label-md transition-colors duration-state-change ease-state-change hover:bg-light-surface-container-low focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary shrink-0 whitespace-nowrap"
            >
              <span className="material-symbols-outlined text-[18px] md:text-[16px]" aria-hidden="true">
                arrow_back
              </span>
              <span className="hidden md:inline">Back to {workspace.courseCode || 'Workspace'}</span>
            </button>

            <div className="flex items-center gap-3 min-w-0">
              <h1 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface truncate">
                {mode === 'quiz' ? 'Topic Quiz Setup' : 'Practice Exam Setup'}
              </h1>
              <span
                role="status"
                className="hidden xl:inline-flex items-center rounded-full bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant px-3 py-1 font-label text-label-md shrink-0"
              >
                Past-question &amp; material grounded
              </span>
            </div>
          </div>

          <span className="md:hidden font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0 truncate max-w-[140px]">
            {workspace.courseCode || 'Course'}
          </span>
          <span className="hidden md:inline font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0 truncate max-w-[220px] lg:max-w-[260px]">
            {workspace.title}
          </span>
        </div>
      </header>

      {/* Main Configuration Grid */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 md:px-6 pt-5 pb-32 md:py-8 grid grid-cols-1 md:grid-cols-12 gap-6 lg:gap-8 items-start">
        {/* Left: Configuration Form (7 cols on tablet, 8 cols on desktop) */}
        <div className="md:col-span-7 lg:col-span-8 flex flex-col gap-6 md:gap-7">
          {/* Mode Switch: Full Practice Exam vs Topic Quiz */}
          <section className="flex flex-col gap-3">
            <div className="flex items-start gap-3">
              <ApexOwlAvatar mood="focused" size="sm" decorative className="mt-0.5" />
              <div className="flex flex-col gap-1 min-w-0">
                <h2 className="font-headline text-headline-md md:text-headline-lg text-light-on-surface dark:text-dark-on-surface text-balance">
                  Choose Practice Exam or Topic Quiz
                </h2>
                <p className="font-body text-body-sm md:text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty max-w-prose">
                  Draws directly from {workspace.courseCode || workspace.title} past questions and generates tightly modeled
                  variations across your selected topics.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                aria-pressed={mode === 'exam'}
                onClick={() => handleModeChange('exam')}
                className={`text-left rounded-md p-4 sm:p-5 flex items-start gap-3 transition-colors ${
                  mode === 'exam'
                    ? 'border-2 border-light-primary dark:border-dark-primary bg-light-surface-container-low dark:bg-dark-surface-container'
                    : 'border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low hover:bg-light-surface-container-low'
                }`}
              >
                <span
                  className={`material-symbols-outlined text-[22px] mt-0.5 ${
                    mode === 'exam' ? 'text-light-primary dark:text-dark-primary' : 'text-light-on-surface-variant'
                  }`}
                  aria-hidden="true"
                >
                  assignment
                </span>
                <div className="flex flex-col gap-1">
                  <span className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                    Practice Exam (Full Paper)
                  </span>
                  <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    40–60 Objective MCQs and/or Theory Q1–Q5 with multi-part (a), (b), (c) sub-questions.
                  </span>
                </div>
              </button>

              <button
                type="button"
                aria-pressed={mode === 'quiz'}
                onClick={() => handleModeChange('quiz')}
                className={`text-left rounded-md p-4 sm:p-5 flex items-start gap-3 transition-colors ${
                  mode === 'quiz'
                    ? 'border-2 border-light-primary dark:border-dark-primary bg-light-surface-container-low dark:bg-dark-surface-container'
                    : 'border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low hover:bg-light-surface-container-low'
                }`}
              >
                <span
                  className={`material-symbols-outlined text-[22px] mt-0.5 ${
                    mode === 'quiz' ? 'text-light-primary dark:text-dark-primary' : 'text-light-on-surface-variant'
                  }`}
                  aria-hidden="true"
                >
                  quiz
                </span>
                <div className="flex flex-col gap-1">
                  <span className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                    Topic Quiz (15–30 Qs)
                  </span>
                  <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Focused 15–30 MCQ or short Theory drill with your choice of topics and timer.
                  </span>
                </div>
              </button>
            </div>
          </section>

          {latestAttempt && (
            <section className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="material-symbols-outlined text-[20px] text-light-primary dark:text-dark-primary" aria-hidden="true">
                  history
                </span>
                <div className="flex flex-col">
                  <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                    Previous {latestAttempt.config.mode === 'quiz' ? 'Topic Quiz' : 'Practice Exam'} recorded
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

          {/* 1. Paper Format */}
          <section className="flex flex-col gap-2.5 md:gap-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2 md:gap-4">
              <h3 className="font-label text-label-lg md:font-headline md:text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                Paper format
              </h3>
              <span className="hidden md:inline font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Objective-only, Theory-only, or Mixed paper
              </span>
            </div>

            <fieldset className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-4">
              <legend className="sr-only">Choose assessment format</legend>

              {(
                [
                  {
                    value: 'objective' as const,
                    icon: 'checklist',
                    title: 'Objective only',
                    desc:
                      mode === 'exam'
                        ? '40–60 past-question MCQs with instant grading.'
                        : '15–30 topic MCQs with instant grading.',
                  },
                  {
                    value: 'theory' as const,
                    icon: 'edit_note',
                    title: 'Theory only',
                    desc:
                      mode === 'exam'
                        ? 'Questions 1–5 with multi-part (a), (b), (c) babies.'
                        : '1–5 multi-part theory questions for written practice.',
                  },
                  {
                    value: 'mixed' as const,
                    icon: 'view_agenda',
                    title: 'Mixed paper',
                    desc: 'Section A Objective plus Section B multi-part Theory.',
                  },
                ] as const
              ).map((opt) => {
                const selected = format === opt.value;
                return (
                  <label
                    key={opt.value}
                    className={`rounded-md p-4 sm:p-5 flex flex-row sm:flex-col items-start sm:items-stretch gap-3 cursor-pointer transition-colors duration-state-change ease-state-change ${
                      selected
                        ? 'border-2 border-light-primary dark:border-dark-primary bg-light-surface-container-low dark:bg-dark-surface-container'
                        : 'border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low hover:bg-light-surface-container-low'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 pt-0.5 sm:pt-0">
                      <span
                        className={`hidden sm:inline-block material-symbols-outlined text-[22px] ${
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
                    <div className="flex flex-col gap-0.5 sm:gap-1">
                      <span className="font-label text-label-lg sm:font-headline sm:text-headline-sm text-light-on-surface dark:text-dark-on-surface">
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
          <section className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 md:p-6 flex flex-col gap-3 md:gap-4">
            {focusedSubTopic && (
              <div className="rounded-DEFAULT border border-light-primary/35 dark:border-dark-primary/40 bg-light-primary/[0.06] dark:bg-dark-primary/12 px-3.5 py-2.5 flex items-center justify-between gap-2.5">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="material-symbols-outlined text-[18px] text-light-primary dark:text-dark-primary shrink-0"
                    aria-hidden="true"
                  >
                    target
                  </span>
                  <span className="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface truncate">
                    Diagnostic focus:{' '}
                    <strong className="font-medium text-light-primary dark:text-dark-primary">
                      {focusedSubTopic}
                    </strong>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setFocusedSubTopic('');
                    onClearPreset?.();
                  }}
                  className="font-label text-xs text-light-on-surface-variant hover:text-light-on-surface shrink-0"
                >
                  Clear
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2.5 md:gap-4">
              <div className="flex flex-col gap-0.5 min-w-0">
                <h3 className="font-label text-label-lg md:font-headline md:text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                  Topics included
                </h3>
                <p className="hidden md:block font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Topics you have already learnt are auto-highlighted and pre-selected.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {learntTopicIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedTopicIds(learntTopicIds)}
                    className={`min-h-[38px] inline-flex items-center gap-1 rounded-full border px-3 py-1.5 font-label text-label-sm whitespace-nowrap transition-colors ${
                      onlyLearntSelected
                        ? 'border-light-primary dark:border-dark-primary bg-light-primary/10 dark:bg-dark-primary/20 text-light-primary dark:text-dark-primary'
                        : 'border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-low'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                      check_circle
                    </span>
                    <span>Learnt ({learntTopicIds.length})</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={toggleAllTopics}
                  className="min-h-[38px] rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-3.5 py-1.5 font-label text-label-sm hover:bg-light-surface-container-low whitespace-nowrap"
                >
                  {allSelected ? 'Keep only Topic 1' : `Select all (${workspace.topics.length})`}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 md:gap-3">
              {workspace.topics.map((topic, idx) => {
                const checked = selectedTopicIds.includes(topic.id);
                const learnt = getTopicLearntInfo(topic);
                const statusSub =
                  topic.status === 'completed'
                    ? `Completed${topic.masteryPercent ? ` · ${topic.masteryPercent}% mastery` : ''}`
                    : topic.status === 'in_progress'
                      ? 'In progress · Active study topic'
                      : 'Course outline topic';
                return (
                  <label
                    key={topic.id}
                    className={`flex items-start gap-3 rounded-DEFAULT px-3.5 md:px-4 py-3 cursor-pointer transition-colors duration-state-change ease-state-change ${
                      checked
                        ? 'border-2 border-light-primary dark:border-dark-primary bg-light-primary/[0.05] dark:bg-dark-primary/12'
                        : learnt.isLearnt
                          ? 'border border-emerald-600/40 dark:border-emerald-400/35 bg-emerald-50/40 dark:bg-emerald-950/20 hover:bg-emerald-50/70'
                          : 'border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low hover:bg-light-surface-container-low'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleTopic(topic.id)}
                      className="w-5 h-5 sm:w-4 sm:h-4 mt-0.5 rounded-sm text-light-primary border-light-outline focus:ring-light-primary shrink-0"
                    />
                    <div className="flex flex-col gap-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="font-body text-body-md md:font-label md:text-label-lg text-light-on-surface dark:text-dark-on-surface line-clamp-2 sm:truncate min-w-0">
                          {idx + 1}. {topic.title}
                        </span>
                        {learnt.isLearnt && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-700/12 dark:bg-emerald-400/15 text-emerald-800 dark:text-emerald-300 px-2 py-0.5 font-label text-[11px] shrink-0 whitespace-nowrap">
                            <span className="material-symbols-outlined text-[13px]" aria-hidden="true">
                              check_circle
                            </span>
                            <span>{learnt.badgeText}</span>
                          </span>
                        )}
                      </div>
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
            {topicCoverage.sparse.length > 0 && (
              <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 px-3.5 py-2.5 flex items-start gap-2.5">
                <span
                  className="material-symbols-outlined text-[18px] text-light-primary dark:text-dark-primary shrink-0 mt-0.5"
                  aria-hidden="true"
                >
                  info
                </span>
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
                  {topicCoverage.covered.length > 0
                    ? `${topicCoverage.sparse.length} selected topic${topicCoverage.sparse.length === 1 ? ' lacks' : 's lack'} past-question coverage (${topicCoverage.sparse.slice(0, 2).join(', ')}${topicCoverage.sparse.length > 2 ? '…' : ''}). ApexStudy will mirror past-question style where available and generate note-grounded practice using your course notation where needed.`
                    : `No uploaded past questions match your selected topics yet. ApexStudy will generate exam-style practice directly from your course notes and outline, tagged honestly as course-note practice.`}
                </p>
              </div>
            )}
          </section>

          {/* 3. Question Counts & Timer */}
          <section className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 md:p-6 flex flex-col gap-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {format !== 'theory' && (
                <div className="flex flex-col gap-2.5">
                  <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                    {format === 'mixed' ? 'Section A · Objective questions' : 'Objective questions'}
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    {objCountOptions.map((cnt) => {
                      const pressed = objectiveCount === cnt;
                      return (
                        <button
                          key={cnt}
                          type="button"
                          aria-pressed={pressed}
                          onClick={() => setObjectiveCount(cnt)}
                          className={
                            pressed
                              ? 'min-h-[40px] rounded-DEFAULT bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-3.5 py-1.5 font-mono text-mono-sm tabular-nums'
                              : 'min-h-[40px] rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-3.5 py-1.5 font-mono text-mono-sm tabular-nums hover:bg-light-surface-container-low'
                          }
                        >
                          {cnt} MCQs
                        </button>
                      );
                    })}
                  </div>
                  <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {mode === 'exam'
                      ? 'Standard 40–60 question university CBT / objective section.'
                      : 'Focused 15–30 question MCQ topic quiz.'}
                  </p>
                </div>
              )}

              {format !== 'objective' && (
                <div className="flex flex-col gap-2.5">
                  <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                    {format === 'mixed' ? 'Section B · Theory questions (1–5)' : 'Theory questions (1–5)'}
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    {theoryCountOptions.map((cnt) => {
                      const pressed = theoryCount === cnt;
                      return (
                        <button
                          key={cnt}
                          type="button"
                          aria-pressed={pressed}
                          onClick={() => setTheoryCount(cnt)}
                          className={
                            pressed
                              ? 'min-h-[40px] rounded-DEFAULT bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-3.5 py-1.5 font-mono text-mono-sm tabular-nums'
                              : 'min-h-[40px] rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-3.5 py-1.5 font-mono text-mono-sm tabular-nums hover:bg-light-surface-container-low'
                          }
                        >
                          {cnt === 1 ? '1 Q' : `1–${cnt} (${cnt} Qs)`}
                        </button>
                      );
                    })}
                  </div>
                  <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Each numbered question includes structured (a), (b), (c) sub-parts ("babies").
                  </p>
                </div>
              )}
            </div>

            {/* Timer Selection */}
            <div className="pt-4 border-t border-light-surface-container dark:border-dark-surface-container flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                  Time limit
                </span>
                <div className="flex items-center gap-2">
                  <label
                    htmlFor="custom-minutes"
                    className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant"
                  >
                    Custom (min):
                  </label>
                  <input
                    id="custom-minutes"
                    type="number"
                    min={1}
                    max={180}
                    placeholder="e.g. 25"
                    value={customMinutesInput}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setCustomMinutesInput(raw);
                      const num = Number(raw);
                      if (raw.trim() && Number.isFinite(num) && num >= 1 && num <= 180) {
                        setTimeLimitMinutes(Math.round(num));
                      }
                    }}
                    className="w-24 min-h-[40px] rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container px-2.5 py-1.5 font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {timerPresets.map((opt) => {
                  const pressed = timeLimitMinutes === opt.value && !customMinutesInput;
                  return (
                    <button
                      key={String(opt.value)}
                      type="button"
                      aria-pressed={pressed}
                      onClick={() => {
                        setCustomMinutesInput('');
                        setTimeLimitMinutes(opt.value);
                      }}
                      className={
                        pressed
                          ? 'min-h-[40px] rounded-DEFAULT bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-3.5 py-1.5 font-mono text-mono-sm tabular-nums'
                          : 'min-h-[40px] rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-3.5 py-1.5 font-mono text-mono-sm tabular-nums hover:bg-light-surface-container-low'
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
            <SmartErrorBanner
              error={error}
              onOpenUpgrade={onOpenUpgrade}
              onRetry={() => void handleStartExam()}
              onDismiss={() => setError(null)}
            />
          )}
        </div>

        {/* Right: Assessment Summary & Start CTA (5 cols on tablet, 4 cols on desktop) */}
        <aside className="hidden md:flex md:col-span-5 lg:col-span-4 rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-5 lg:p-6 flex-col gap-5 md:sticky md:top-24">
          <header className="flex flex-col gap-1 pb-4 border-b border-light-surface-container dark:border-dark-surface-container">
            <span className="font-label text-label-md text-light-secondary dark:text-dark-secondary">
              {mode === 'quiz' ? 'Focused Topic Quiz' : 'Full Exam Simulation'}
            </span>
            <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
              {mode === 'quiz' ? 'Quiz summary' : 'Exam summary'}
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
              <dd className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface tabular-nums text-right">
                {summaryQuestionsLabel}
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
              {totalQuestionCount >= 40
                ? 'Generating 40–60 past-question-style MCQs and multi-part theory items takes ~8–15 seconds.'
                : format === 'objective'
                  ? 'Answers are autosaved as you navigate and graded immediately upon submission.'
                  : 'Answer every (a), (b), (c) sub-part by typing, dictating, or uploading handwritten sheets.'}
            </p>
          </div>

          <button
            type="button"
            disabled={selectedTopics.length === 0 || isGenerating}
            onClick={handleStartExam}
            className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-6 py-3 font-label text-label-lg transition-colors duration-state-change ease-state-change hover:bg-light-primary-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary disabled:opacity-60 whitespace-nowrap"
          >
            <span>
              {isGenerating
                ? mode === 'quiz'
                  ? 'Preparing Topic Quiz...'
                  : 'Preparing Exam Paper...'
                : mode === 'quiz'
                  ? 'Start Topic Quiz'
                  : 'Start Practice Exam'}
            </span>
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              arrow_forward
            </span>
          </button>
        </aside>
      </main>

      {/* Fixed Mobile Bottom Summary & Start Bar */}
      <div className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-light-surface-container-lowest dark:bg-dark-surface-container-low border-t border-light-outline-variant dark:border-dark-outline-variant px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="max-w-3xl mx-auto w-full flex items-center justify-between gap-3">
          <div className="flex flex-col min-w-0">
            <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface tabular-nums truncate">
              {mode === 'quiz' ? 'Quiz' : 'Exam'} · {summaryQuestionsLabel}
            </span>
            <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
              {timeLimitMinutes !== null ? `${timeLimitMinutes} min timed` : 'Untimed'} · {selectedTopics.length} topics
            </span>
          </div>

          <button
            type="button"
            disabled={selectedTopics.length === 0 || isGenerating}
            onClick={handleStartExam}
            className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-2.5 font-label text-label-lg shrink-0 disabled:opacity-60 whitespace-nowrap"
          >
            <span>{isGenerating ? 'Preparing...' : mode === 'quiz' ? 'Start quiz' : 'Start exam'}</span>
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              arrow_forward
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}

function bTrim(s?: string): string {
  return (s || '').replace(/\s+/g, ' ').trim().slice(0, 140);
}
