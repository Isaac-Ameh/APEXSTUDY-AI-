import { ChangeEvent, FormEvent, useEffect, useRef, useState } from 'react';
import {
  AssessmentPreference,
  ConversationMessage,
  DiagramPayload,
  UserSettings,
  Workspace,
} from '../types';
import { extractMaterialApi, generateLessonApi, sendTutorMessageApi } from '../lib/api';

interface LearningWorkspaceViewProps {
  workspace: Workspace;
  userSettings: UserSettings;
  onBack: () => void;
  onUpdateWorkspace: (updated: Workspace) => void;
  onOpenExamSetup: () => void;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.readAsDataURL(file);
  });
}

function DiagramCard({ diagram }: { diagram: DiagramPayload }) {
  return (
    <figure className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-6 flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <span className="font-label text-label-md text-light-primary dark:text-dark-primary">
          {diagram.title}
        </span>
        <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
          {diagram.subtitle}
        </span>
      </div>

      <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-5 grid grid-cols-1 sm:grid-cols-3 gap-4 items-center">
        {/* Shared Top Region */}
        <div className="sm:col-span-3 rounded-DEFAULT bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 flex flex-col gap-2">
          <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
            {diagram.topGroupLabel}
          </span>
          <div className="grid grid-cols-3 gap-2">
            {diagram.topBlocks.map((block, idx) => (
              <div
                key={idx}
                className={
                  idx === diagram.topBlocks.length - 1
                    ? 'rounded-sm bg-light-secondary-container px-3 py-2 text-center font-mono text-mono-sm text-light-on-secondary-container'
                    : 'rounded-sm bg-light-surface-variant dark:bg-dark-surface-variant px-3 py-2 text-center font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface'
                }
              >
                {block}
              </div>
            ))}
          </div>
        </div>

        {/* Lower Nodes */}
        {diagram.nodes.length === 2 ? (
          <>
            <div className="sm:col-span-1 rounded-DEFAULT bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-primary dark:border-dark-primary p-3.5 flex flex-col gap-1.5">
              <span className="font-label text-label-md text-light-primary dark:text-dark-primary">
                {diagram.nodes[0].title}
              </span>
              {diagram.nodes[0].lines.map((line, i) => (
                <span
                  key={i}
                  className={`font-mono text-mono-sm ${
                    i === 0
                      ? 'text-light-on-surface dark:text-dark-on-surface'
                      : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                  }`}
                >
                  {line}
                </span>
              ))}
            </div>

            <div className="sm:col-span-1 flex flex-col items-center justify-center gap-1 text-light-on-surface-variant dark:text-dark-on-surface-variant">
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                sync_alt
              </span>
              <span className="font-body text-body-sm">Independent</span>
            </div>

            <div className="sm:col-span-1 rounded-DEFAULT bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-primary dark:border-dark-primary p-3.5 flex flex-col gap-1.5">
              <span className="font-label text-label-md text-light-primary dark:text-dark-primary">
                {diagram.nodes[1].title}
              </span>
              {diagram.nodes[1].lines.map((line, i) => (
                <span
                  key={i}
                  className={`font-mono text-mono-sm ${
                    i === 0
                      ? 'text-light-on-surface dark:text-dark-on-surface'
                      : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                  }`}
                >
                  {line}
                </span>
              ))}
            </div>
          </>
        ) : (
          diagram.nodes.map((node, idx) => (
            <div
              key={idx}
              className="rounded-DEFAULT bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-primary dark:border-dark-primary p-3.5 flex flex-col gap-1.5"
            >
              <span className="font-label text-label-md text-light-primary dark:text-dark-primary">
                {node.title}
              </span>
              {node.lines.map((line, i) => (
                <span key={i} className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {line}
                </span>
              ))}
            </div>
          ))
        )}
      </div>

      <figcaption className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
        {diagram.caption}
      </figcaption>
    </figure>
  );
}

export function LearningWorkspaceView({
  workspace,
  userSettings,
  onBack,
  onUpdateWorkspace,
  onOpenExamSetup,
}: LearningWorkspaceViewProps) {
  const [composerText, setComposerText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [aiError, setAiError] = useState('');

  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(workspace.title);

  const [activeDrawer, setActiveDrawer] = useState<'none' | 'outline' | 'materials' | 'settings'>('none');
  const [attachedImage, setAttachedImage] = useState<{
    name: string;
    base64: string;
    mimeType: string;
    previewUrl: string;
  } | null>(null);
  const [isListening, setIsListening] = useState(false);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const materialInputRef = useRef<HTMLInputElement | null>(null);

  const currentTopic = workspace.topics[workspace.currentTopicIndex] || workspace.topics[0];
  const allTopicsCompleted = workspace.topics.length > 0 && workspace.topics.every((t) => t.status === 'completed');

  useEffect(() => {
    setTitleDraft(workspace.title);
  }, [workspace.title]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [workspace.messages.length, isSending]);

  const buildGroundingContext = () => {
    return workspace.materials
      .filter((m) => m.status === 'extracted' && m.extractedText)
      .map((m) => `[${m.filename}]: ${m.extractedText}`)
      .join('\n\n');
  };

  const handleConfirmOutlineAndStart = () => {
    onUpdateWorkspace({
      ...workspace,
      outlineConfirmed: true,
      lastActivityLabel: 'Just now',
      updatedAt: new Date().toISOString(),
    });
    void handleStartTopicLesson(0);
  };

  const handleStartTopicLesson = async (topicIdx: number) => {
    const topic = workspace.topics[topicIdx];
    if (!topic) return;
    setAiError('');
    setIsSending(true);
    setActiveDrawer('none');

    try {
      const updatedTopics = workspace.topics.map((t, i) =>
        i === topicIdx && t.status === 'not_started' ? { ...t, status: 'in_progress' as const } : t
      );

      const userTriggerMsg: ConversationMessage = {
        id: `msg-u-${Date.now()}`,
        role: 'user',
        kind: 'user_text',
        timestamp: new Date().toISOString(),
        topicId: topic.id,
        text: `Let's start Topic ${topicIdx + 1}: ${topic.title}.`,
      };

      const res = await generateLessonApi({
        courseTitle: workspace.title,
        courseCode: workspace.courseCode,
        institutionContext: workspace.institutionContext,
        customInstructions: workspace.customInstructions,
        examStyle: workspace.examStyle,
        topicIndex: topicIdx + 1,
        totalTopics: workspace.topics.length,
        topicTitle: topic.title,
        topicSummary: topic.summary,
        groundingContext: buildGroundingContext(),
      });

      const lessonMsg: ConversationMessage = {
        id: `msg-t-${Date.now() + 1}`,
        role: 'tutor',
        kind: 'lesson',
        timestamp: new Date().toISOString(),
        topicId: topic.id,
        lesson: {
          ...res.lesson,
          topicTitle: topic.title,
        },
      };

      onUpdateWorkspace({
        ...workspace,
        outlineConfirmed: true,
        currentTopicIndex: topicIdx,
        topics: updatedTopics,
        pendingCheckQuestions: res.lesson.checkQuestions || [],
        statusBadge: (res.lesson.checkQuestions?.length || 0) > 0 ? 'Check pending' : workspace.statusBadge,
        summaryPreview: `Topic ${topicIdx + 1} lesson ready. ${
          res.lesson.checkQuestions?.length || 0
        } understanding check questions waiting.`,
        lastActivityLabel: 'Just now',
        updatedAt: new Date().toISOString(),
        messages: [...workspace.messages, userTriggerMsg, lessonMsg],
      });
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to generate lesson.');
    } finally {
      setIsSending(false);
    }
  };

  const handleRequestHint = async () => {
    if (!currentTopic || isSending) return;
    setAiError('');
    setIsSending(true);
    try {
      const res = await sendTutorMessageApi({
        mode: 'hint',
        courseTitle: workspace.title,
        topicTitle: currentTopic.title,
        topicIndex: workspace.currentTopicIndex + 1,
        totalTopics: workspace.topics.length,
        checkQuestions: workspace.pendingCheckQuestions,
        studentMessage: 'Can I have a hint?',
      });
      if (res.kind === 'hint') {
        const hintMsg: ConversationMessage = {
          id: `msg-hint-${Date.now()}`,
          role: 'tutor',
          kind: 'hint',
          timestamp: new Date().toISOString(),
          topicId: currentTopic.id,
          text: res.hintText,
        };
        onUpdateWorkspace({
          ...workspace,
          lastActivityLabel: 'Just now',
          updatedAt: new Date().toISOString(),
          messages: [...workspace.messages, hintMsg],
        });
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Could not fetch hint.');
    } finally {
      setIsSending(false);
    }
  };

  const handleSubmitMessage = async (e: FormEvent) => {
    e.preventDefault();
    const text = composerText.trim();
    if ((!text && !attachedImage) || isSending || !currentTopic) return;

    setAiError('');
    setIsSending(true);

    const userMsg: ConversationMessage = {
      id: `msg-u-${Date.now()}`,
      role: 'user',
      kind: 'user_text',
      timestamp: new Date().toISOString(),
      topicId: currentTopic.id,
      text: text || 'Uploaded handwritten solution for review.',
      attachedImageName: attachedImage?.name,
      attachedImageUrl: attachedImage?.previewUrl,
    };

    const nextMessagesBase = [...workspace.messages, userMsg];
    setComposerText('');
    const currentImage = attachedImage;
    setAttachedImage(null);

    try {
      const recentHistory = nextMessagesBase.slice(-6).map((m) => ({
        role: m.role,
        text: m.text || m.lesson?.topicTitle || m.answerParagraphs?.join(' ') || '',
      }));

      const res = await sendTutorMessageApi({
        mode: workspace.pendingCheckQuestions.length > 0 ? 'auto' : 'auto',
        courseTitle: workspace.title,
        topicTitle: currentTopic.title,
        topicIndex: workspace.currentTopicIndex + 1,
        totalTopics: workspace.topics.length,
        checkQuestions: workspace.pendingCheckQuestions,
        studentMessage: userMsg.text || '',
        imageBase64: currentImage?.base64,
        imageMimeType: currentImage?.mimeType,
        recentHistory,
        groundingContext: buildGroundingContext(),
      });

      if (res.kind === 'evaluation') {
        const evalMsg: ConversationMessage = {
          id: `msg-eval-${Date.now()}`,
          role: 'tutor',
          kind: 'evaluation',
          timestamp: new Date().toISOString(),
          topicId: currentTopic.id,
          evaluation: {
            passed: Boolean(res.passed),
            badgeText: res.badgeText || (res.passed ? 'Topic passed' : 'Needs one quick fix'),
            summaryLine: res.summaryLine || 'Evaluated response',
            itemFeedback: res.itemFeedback || [],
            reteachingHeading: res.reteachingHeading,
            reteachingBody: res.reteachingBody,
            recheckQuestion: res.recheckQuestion,
          },
        };

        const updatedTopics = workspace.topics.map((t, idx) => {
          if (idx !== workspace.currentTopicIndex) return t;
          return res.passed
            ? { ...t, status: 'completed' as const, masteryPercent: 88 }
            : { ...t, status: 'in_progress' as const, masteryPercent: 65 };
        });

        const allDoneNow = updatedTopics.every((t) => t.status === 'completed');
        const extraMessages: ConversationMessage[] = [evalMsg];

        if (res.passed && allDoneNow) {
          extraMessages.push({
            id: `msg-complete-${Date.now() + 2}`,
            role: 'tutor',
            kind: 'course_complete',
            timestamp: new Date().toISOString(),
            text: `You've completed all ${updatedTopics.length} topics in ${workspace.title}. Completing lessons is a strong foundation—next, test your recall and timing under real exam conditions.`,
          });
        }

        onUpdateWorkspace({
          ...workspace,
          topics: updatedTopics,
          pendingCheckQuestions: res.passed
            ? []
            : res.recheckQuestion
              ? [res.recheckQuestion]
              : workspace.pendingCheckQuestions,
          statusBadge: allDoneNow
            ? 'Course complete'
            : res.passed
              ? workspace.sourceType === 'prepared'
                ? 'Prepared course'
                : 'Personal notes'
              : 'Check pending',
          summaryPreview: allDoneNow
            ? 'All topics completed. Practice Exam recommended.'
            : res.passed
              ? `Topic ${workspace.currentTopicIndex + 1} passed. Ready for next topic.`
              : 'Quick re-check ready before advancing.',
          lastActivityLabel: 'Just now',
          updatedAt: new Date().toISOString(),
          messages: [...nextMessagesBase, ...extraMessages],
        });
      } else if (res.kind === 'followup') {
        const followupMsg: ConversationMessage = {
          id: `msg-fu-${Date.now()}`,
          role: 'tutor',
          kind: 'diagram_followup',
          timestamp: new Date().toISOString(),
          topicId: currentTopic.id,
          answerParagraphs: res.answerParagraphs || [],
          continuityTopicTitle: `Resuming Topic ${workspace.currentTopicIndex + 1}:`,
          continuityPrompt: currentTopic.title,
        };
        onUpdateWorkspace({
          ...workspace,
          lastActivityLabel: 'Just now',
          updatedAt: new Date().toISOString(),
          messages: [...nextMessagesBase, followupMsg],
        });
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to send message.');
    } finally {
      setIsSending(false);
    }
  };

  const handleImagePick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const base64 = await readFileAsBase64(file);
    const previewUrl = URL.createObjectURL(file);
    setAttachedImage({
      name: file.name,
      base64,
      mimeType: file.type || 'image/jpeg',
      previewUrl,
    });
    e.target.value = '';
  };

  const handleMaterialUploadInDrawer = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const matId = `mat-${Date.now()}`;
    const pending = {
      id: matId,
      filename: file.name,
      mimeType: file.type || 'application/octet-stream',
      sizeBytes: file.size,
      role: 'notes' as const,
      status: 'processing' as const,
      label: 'Processing uploaded material...',
    };
    onUpdateWorkspace({
      ...workspace,
      materials: [...workspace.materials, pending],
    });
    try {
      const lower = file.name.toLowerCase();
      const isText = file.type.startsWith('text/') || lower.endsWith('.txt') || lower.endsWith('.md');
      const res = await extractMaterialApi({
        filename: file.name,
        mimeType: file.type || 'application/pdf',
        textContent: isText ? await file.text() : undefined,
        base64Data: !isText ? await readFileAsBase64(file) : undefined,
        fileRole: 'notes',
      });
      onUpdateWorkspace({
        ...workspace,
        materials: [...workspace.materials, { ...pending, ...res }],
      });
    } catch (err) {
      onUpdateWorkspace({
        ...workspace,
        materials: [
          ...workspace.materials,
          {
            ...pending,
            status: 'failed',
            label: err instanceof Error ? err.message : 'Failed to extract',
          },
        ],
      });
    }
    e.target.value = '';
  };

  const toggleVoiceDictation = () => {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;

    if (!SpeechRec) {
      setAiError('Voice dictation is not supported in this browser; please type or upload handwritten work.');
      return;
    }

    if (isListening) {
      setIsListening(false);
      return;
    }

    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const recognition = new (SpeechRec as any)();
      recognition.lang = 'en-US';
      recognition.interimResults = false;
      recognition.onresult = (event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => {
        const transcript = event.results[0]?.[0]?.transcript || '';
        if (transcript) {
          setComposerText((prev) => (prev ? `${prev} ${transcript}` : transcript));
        }
        setIsListening(false);
      };
      recognition.onerror = () => setIsListening(false);
      recognition.onend = () => setIsListening(false);
      setIsListening(true);
      recognition.start();
    } catch {
      setIsListening(false);
    }
  };

  const hasLessonStarted = workspace.messages.some((m) => m.kind !== 'orientation');

  return (
    <div className="min-h-screen flex flex-col bg-light-surface dark:bg-dark-surface">
      {/* Discreet Top Header */}
      <header className="sticky top-0 z-30 bg-light-surface dark:bg-dark-surface border-b border-light-outline-variant dark:border-dark-outline-variant">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to workspaces"
              className="inline-flex items-center justify-center w-10 h-10 rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant transition-colors duration-state-change ease-state-change hover:bg-light-surface-container dark:hover:bg-dark-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary shrink-0"
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                arrow_back
              </span>
            </button>

            <div className="flex items-center gap-2 min-w-0">
              {isEditingTitle ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (titleDraft.trim()) {
                      onUpdateWorkspace({ ...workspace, title: titleDraft.trim() });
                    }
                    setIsEditingTitle(false);
                  }}
                  className="flex items-center gap-1.5"
                >
                  <input
                    type="text"
                    value={titleDraft}
                    onChange={(e) => setTitleDraft(e.target.value)}
                    autoFocus
                    className="rounded-sm border border-light-primary bg-light-surface-container-lowest px-2.5 py-1 font-headline text-headline-sm text-light-on-surface focus:outline-none"
                  />
                  <button type="submit" className="font-label text-label-md text-light-primary px-2 py-1">
                    Save
                  </button>
                </form>
              ) : (
                <>
                  <h1 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface truncate">
                    {workspace.title}
                  </h1>
                  <button
                    type="button"
                    onClick={() => setIsEditingTitle(true)}
                    aria-label="Rename workspace"
                    className="inline-flex items-center justify-center w-7 h-7 rounded-full text-light-outline transition-colors duration-state-change ease-state-change hover:bg-light-surface-container hover:text-light-on-surface shrink-0"
                  >
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                      edit
                    </span>
                  </button>
                </>
              )}
            </div>
          </div>

          <nav aria-label="Workspace tools" className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setActiveDrawer((d) => (d === 'outline' ? 'none' : 'outline'))}
              className="inline-flex items-center justify-center gap-2 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-3.5 sm:px-4 py-1.5 font-label text-label-lg transition-colors duration-state-change ease-state-change hover:bg-light-surface-container-low whitespace-nowrap"
            >
              <span className="material-symbols-outlined text-[18px] text-light-on-surface-variant" aria-hidden="true">
                list_alt
              </span>
              <span className="hidden sm:inline">Outline</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveDrawer((d) => (d === 'materials' ? 'none' : 'materials'))}
              className="inline-flex items-center justify-center gap-2 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-3.5 sm:px-4 py-1.5 font-label text-label-lg transition-colors duration-state-change ease-state-change hover:bg-light-surface-container-low whitespace-nowrap"
            >
              <span className="material-symbols-outlined text-[18px] text-light-on-surface-variant" aria-hidden="true">
                folder_open
              </span>
              <span className="hidden sm:inline">Materials</span>
              <span
                role="status"
                className="inline-flex items-center justify-center min-w-[20px] h-[20px] rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface px-1.5 font-label text-label-sm tabular-nums"
              >
                {workspace.materials.length}
              </span>
            </button>

            <button
              type="button"
              onClick={onOpenExamSetup}
              className="inline-flex items-center justify-center gap-2 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-3.5 sm:px-4 py-1.5 font-label text-label-lg transition-colors duration-state-change ease-state-change hover:bg-light-surface-container-low whitespace-nowrap"
            >
              <span className="material-symbols-outlined text-[18px] text-light-primary dark:text-dark-primary" aria-hidden="true">
                quiz
              </span>
              <span className="hidden md:inline">Practice Exam</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveDrawer((d) => (d === 'settings' ? 'none' : 'settings'))}
              aria-label="Workspace settings"
              className="inline-flex items-center justify-center w-9 h-9 rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant transition-colors duration-state-change ease-state-change hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                tune
              </span>
            </button>
          </nav>
        </div>
      </header>

      {/* Slide-over Compact Secondary Drawers (Outline / Materials / Settings) */}
      {activeDrawer !== 'none' && (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/25">
          <div className="w-full max-w-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border-l border-light-outline-variant dark:border-dark-outline-variant h-full flex flex-col">
            <div className="px-6 h-16 border-b border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between">
              <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                {activeDrawer === 'outline'
                  ? 'Course outline & progress'
                  : activeDrawer === 'materials'
                    ? 'Course materials'
                    : 'Workspace settings'}
              </h2>
              <button
                type="button"
                onClick={() => setActiveDrawer('none')}
                aria-label="Close panel"
                className="p-2 rounded-full hover:bg-light-surface-container text-light-on-surface-variant"
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  close
                </span>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 flex flex-col gap-4">
              {activeDrawer === 'outline' && (
                <>
                  <div className="flex items-center justify-between gap-2 pb-2">
                    <span className="font-label text-label-md text-light-on-surface-variant">
                      Origin:{' '}
                      {workspace.outlineOrigin === 'prepared'
                        ? 'Prepared course syllabus'
                        : workspace.outlineOrigin === 'provided'
                          ? 'Uploaded outline'
                          : 'Inferred proposal'}
                    </span>
                    <span className="font-mono text-mono-sm text-light-primary tabular-nums">
                      {workspace.topics.filter((t) => t.status === 'completed').length}/{workspace.topics.length} done
                    </span>
                  </div>
                  <ol className="flex flex-col gap-2.5">
                    {workspace.topics.map((topic, idx) => {
                      const isCurrent = idx === workspace.currentTopicIndex;
                      return (
                        <li
                          key={topic.id}
                          className={`rounded-DEFAULT border p-4 flex items-center justify-between gap-3 ${
                            isCurrent
                              ? 'border-2 border-light-primary bg-light-surface-container-low dark:bg-dark-surface-container'
                              : 'border-light-outline-variant bg-light-surface dark:bg-dark-surface-container-low'
                          }`}
                        >
                          <div className="flex flex-col gap-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-mono-sm text-light-primary tabular-nums">
                                {String(idx + 1).padStart(2, '0')}
                              </span>
                              <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface truncate">
                                {topic.title}
                              </span>
                            </div>
                            <span className="font-body text-body-sm text-light-on-surface-variant">
                              {topic.status === 'completed'
                                ? `Completed${topic.masteryPercent ? ` · ${topic.masteryPercent}% mastery` : ''}`
                                : topic.status === 'in_progress'
                                  ? 'In progress'
                                  : 'Not started'}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleStartTopicLesson(idx)}
                            className="rounded-full border border-light-outline-variant bg-light-surface-container-lowest px-3 py-1 font-label text-label-md text-light-primary hover:bg-light-surface-container shrink-0"
                          >
                            {topic.status === 'completed' ? 'Revisit' : isCurrent ? 'Teach' : 'Start'}
                          </button>
                        </li>
                      );
                    })}
                  </ol>
                </>
              )}

              {activeDrawer === 'materials' && (
                <>
                  <div className="flex items-center justify-between gap-3">
                    <p className="font-body text-body-sm text-light-on-surface-variant">
                      Source files used to ground lessons and practice questions.
                    </p>
                    <input
                      ref={materialInputRef}
                      type="file"
                      accept=".pdf,.docx,.txt,.md,.png,.jpg,.jpeg,.webp"
                      onChange={handleMaterialUploadInDrawer}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => materialInputRef.current?.click()}
                      className="rounded-full bg-light-primary text-light-on-primary px-3.5 py-1.5 font-label text-label-md shrink-0"
                    >
                      + Add file
                    </button>
                  </div>
                  <div className="flex flex-col gap-2.5">
                    {workspace.materials.length === 0 ? (
                      <p className="font-body text-body-sm text-light-on-surface-variant py-6 text-center">
                        No personal files uploaded yet; lessons use curated prepared course content.
                      </p>
                    ) : (
                      workspace.materials.map((m) => (
                        <div
                          key={m.id}
                          className="rounded-DEFAULT border border-light-outline-variant p-3.5 flex items-start gap-3"
                        >
                          <span
                            className={`material-symbols-outlined text-[18px] mt-0.5 ${
                              m.status === 'failed' ? 'text-light-error' : 'text-light-primary'
                            }`}
                            aria-hidden="true"
                          >
                            {m.status === 'failed' ? 'error' : 'check_circle'}
                          </span>
                          <div className="flex flex-col min-w-0">
                            <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface truncate">
                              {m.filename}
                            </span>
                            <span className="font-body text-body-sm text-light-on-surface-variant">{m.label}</span>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </>
              )}

              {activeDrawer === 'settings' && (
                <div className="flex flex-col gap-5">
                  <label className="flex flex-col gap-1.5">
                    <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                      Assessment &amp; exam style
                    </span>
                    <select
                      value={workspace.examStyle}
                      onChange={(e) =>
                        onUpdateWorkspace({ ...workspace, examStyle: e.target.value as AssessmentPreference })
                      }
                      className="rounded-DEFAULT border border-light-outline-variant bg-light-surface px-3.5 py-2 font-body text-body-md text-light-on-surface"
                    >
                      <option value="both">Both (Theory &amp; Objective)</option>
                      <option value="theory">Theory only</option>
                      <option value="objective">Objective only</option>
                      <option value="unsure">Not sure yet</option>
                    </select>
                  </label>

                  <label className="flex flex-col gap-1.5">
                    <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                      Custom learning instructions
                    </span>
                    <textarea
                      rows={3}
                      value={workspace.customInstructions || ''}
                      onChange={(e) => onUpdateWorkspace({ ...workspace, customInstructions: e.target.value })}
                      placeholder="e.g. Focus on intuition before derivations..."
                      className="rounded-DEFAULT border border-light-outline-variant bg-light-surface p-3 font-body text-body-md text-light-on-surface"
                    />
                  </label>

                  {workspace.examAttempts.length > 0 && (
                    <div className="rounded-DEFAULT bg-light-surface-container-low p-4 flex flex-col gap-1">
                      <span className="font-label text-label-md text-light-on-surface">Exam attempts recorded</span>
                      <span className="font-body text-body-sm text-light-on-surface-variant tabular-nums">
                        {workspace.examAttempts.length} attempt(s) saved in this workspace.
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Single Continuous Learning Conversation */}
      <main className="flex-1 w-full max-w-[780px] mx-auto px-6 pt-8 pb-48 flex flex-col gap-10">
        {/* Top Context Banner */}
        {!hasLessonStarted && !workspace.outlineConfirmed ? (
          <div className="flex items-center justify-between gap-4 pb-4 border-b border-light-outline-variant dark:border-dark-outline-variant">
            <div className="flex items-center gap-2.5">
              <span className="material-symbols-outlined text-[18px] text-light-secondary" aria-hidden="true">
                list_alt
              </span>
              <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Confirm course outline · {workspace.topics.length} topics
              </span>
            </div>
            <span className="font-body text-body-sm text-light-on-surface-variant">
              {workspace.outlineOrigin === 'prepared' ? 'Prepared course' : 'Inferred proposal'}
            </span>
          </div>
        ) : !hasLessonStarted ? (
          <div className="flex items-center justify-between gap-4 pb-4 border-b border-light-outline-variant dark:border-dark-outline-variant">
            <div className="flex items-center gap-2.5">
              <span className="material-symbols-outlined text-[18px] text-light-primary dark:text-dark-primary" aria-hidden="true">
                check_circle
              </span>
              <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface tabular-nums">
                Outline confirmed · {workspace.topics.length} topics
              </span>
            </div>
            <span className="font-body text-body-sm text-light-on-surface-variant">
              {workspace.materials.length > 0 ? `${workspace.materials.length} sources ready` : 'Prepared course'} ·{' '}
              {workspace.examStyle === 'theory'
                ? 'Theory'
                : workspace.examStyle === 'objective'
                  ? 'Objective'
                  : 'Theory & Objective'}
            </span>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-light-outline-variant dark:border-dark-outline-variant">
            <div className="flex items-center gap-2.5">
              <span
                role="status"
                aria-label="Active topic"
                className="inline-block w-2 h-2 rounded-full bg-accent"
              />
              <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface tabular-nums">
                Topic {workspace.currentTopicIndex + 1} of {workspace.topics.length} · {currentTopic?.title}
              </span>
            </div>
            <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {workspace.sourceType === 'prepared'
                ? `Prepared course · ${workspace.courseCode}`
                : `Grounded in ${workspace.materials[0]?.filename || 'your course materials'}`}
            </span>
          </div>
        )}

        {/* Render Conversation Messages */}
        {workspace.messages.map((msg) => {
          if (msg.kind === 'orientation') {
            const firstTopic = workspace.topics[0];
            return (
              <article key={msg.id} className="flex flex-col gap-6">
                <header className="flex flex-col gap-2">
                  <h2 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface text-balance">
                    Your {workspace.courseCode || workspace.title} workspace is ready
                  </h2>
                  <p className="font-body text-body-lg text-light-on-surface dark:text-dark-on-surface text-pretty max-w-prose">
                    {msg.text}
                  </p>
                </header>

                <div className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-6 flex flex-col gap-4">
                  <ol className="flex flex-col gap-3 font-body text-body-md text-light-on-surface dark:text-dark-on-surface list-decimal list-inside">
                    <li>
                      We&apos;ll cover <span className="font-semibold">one topic at a time</span> in full—with
                      derivations, diagrams, and worked examples—before moving on.
                    </li>
                    <li>
                      You can <span className="font-semibold">ask follow-up questions anytime</span> without losing your
                      place in the lesson.
                    </li>
                    <li>
                      At the end of each topic, I&apos;ll give you a short{' '}
                      <span className="font-semibold">understanding check</span> and revisit any gaps before advancing.
                    </li>
                  </ol>
                </div>

                {!workspace.outlineConfirmed && (
                  <div className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-6 flex flex-col gap-4">
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                        Proposed course sequence
                      </span>
                      <span className="rounded-full bg-light-surface-container px-3 py-1 font-label text-label-md text-light-on-surface-variant">
                        {workspace.topics.length} topics
                      </span>
                    </div>
                    <ol className="flex flex-col gap-2">
                      {workspace.topics.map((t, i) => (
                        <li key={t.id} className="flex items-baseline gap-3 font-body text-body-md text-light-on-surface dark:text-dark-on-surface">
                          <span className="font-mono text-mono-sm text-light-primary tabular-nums">
                            {String(i + 1).padStart(2, '0')}
                          </span>
                          <span>{t.title}</span>
                        </li>
                      ))}
                    </ol>
                    <div className="flex flex-wrap items-center gap-3 pt-2">
                      <button
                        type="button"
                        disabled={isSending}
                        onClick={handleConfirmOutlineAndStart}
                        className="inline-flex items-center justify-center gap-2 rounded-full bg-light-primary text-light-on-primary px-6 py-2.5 font-label text-label-lg hover:bg-light-primary-container disabled:opacity-60"
                      >
                        <span>Confirm outline &amp; begin Topic 1</span>
                        <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                          arrow_forward
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveDrawer('outline')}
                        className="inline-flex items-center justify-center gap-2 rounded-full border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface px-5 py-2.5 font-label text-label-lg hover:bg-light-surface-container-low"
                      >
                        <span>Adjust outline</span>
                      </button>
                    </div>
                  </div>
                )}

                {workspace.outlineConfirmed && firstTopic && !hasLessonStarted && (
                  <article className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-6 flex flex-col gap-4">
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-label text-label-md text-light-primary dark:text-dark-primary tabular-nums">
                        Up first · Topic {workspace.currentTopicIndex + 1} of {workspace.topics.length}
                      </span>
                      <span className="font-body text-body-sm text-light-on-surface-variant">
                        {currentTopic?.sourceRef || workspace.materials[0]?.filename || workspace.courseCode}
                      </span>
                    </div>
                    <h3 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
                      {currentTopic?.title}
                    </h3>
                    <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
                      {currentTopic?.summary}
                    </p>
                    <div className="flex flex-wrap items-center gap-3 pt-2">
                      <button
                        type="button"
                        disabled={isSending}
                        onClick={() => handleStartTopicLesson(workspace.currentTopicIndex)}
                        className="inline-flex items-center justify-center gap-2 rounded-full bg-light-primary text-light-on-primary px-6 py-2.5 font-label text-label-lg hover:bg-light-primary-container disabled:opacity-60"
                      >
                        <span>{isSending ? 'Preparing lesson...' : `Begin Topic ${workspace.currentTopicIndex + 1}`}</span>
                        <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                          arrow_forward
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveDrawer('outline')}
                        className="inline-flex items-center justify-center gap-2 rounded-full border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface px-5 py-2.5 font-label text-label-lg hover:bg-light-surface-container-low"
                      >
                        <span>Adjust outline</span>
                      </button>
                    </div>
                  </article>
                )}
              </article>
            );
          }

          if (msg.role === 'user') {
            return (
              <div key={msg.id} className="flex justify-end">
                <div className="max-w-[560px] rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-5 py-3.5 flex flex-col gap-2">
                  {msg.attachedImageUrl && (
                    <img
                      src={msg.attachedImageUrl}
                      alt={msg.attachedImageName || 'Uploaded handwritten work'}
                      className="rounded-sm max-h-48 object-contain border border-light-outline-variant"
                    />
                  )}
                  <p className="font-body text-body-md text-light-on-surface dark:text-dark-on-surface text-pretty whitespace-pre-line">
                    {msg.text}
                  </p>
                </div>
              </div>
            );
          }

          if (msg.kind === 'lesson' && msg.lesson) {
            const lesson = msg.lesson;
            return (
              <article key={msg.id} className="flex flex-col gap-8">
                <header className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface text-balance">
                      {lesson.topicTitle}
                    </h2>
                    <span className="font-body text-body-sm text-light-on-surface-variant">
                      Grounded in <span className="font-medium text-light-on-surface">{lesson.groundingSource}</span>
                    </span>
                  </div>
                  <p className="font-body text-body-lg text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
                    {lesson.subtitle}
                  </p>
                </header>

                {lesson.sections.map((sec, sIdx) => (
                  <section key={sIdx} className="flex flex-col gap-4">
                    <h3 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface text-balance">
                      {sec.heading}
                    </h3>
                    {sec.paragraphs.map((p, pIdx) => (
                      <p
                        key={pIdx}
                        className="font-body text-body-lg text-light-on-surface dark:text-dark-on-surface text-pretty max-w-prose"
                      >
                        {p}
                      </p>
                    ))}

                    {sec.formulaRows && sec.formulaRows.length > 0 && (
                      <div className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-6 flex flex-col gap-4">
                        <div className="flex flex-col gap-2 font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface tabular-nums">
                          {sec.formulaRows.map((row, rIdx) => (
                            <div
                              key={rIdx}
                              className={`flex items-center justify-between gap-4 py-1 ${
                                rIdx > 0 ? 'border-t border-light-surface-container dark:border-dark-surface-container' : ''
                              }`}
                            >
                              <span className={rIdx === sec.formulaRows!.length - 1 ? 'text-light-primary dark:text-dark-primary font-bold' : ''}>
                                {row.expression}
                              </span>
                              <span className="font-body text-body-sm text-light-on-surface-variant">{row.note}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {(sec.matrixExample || (sec.workedSteps && sec.workedSteps.length > 0)) && (
                      <div className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-6 flex flex-col gap-5">
                        {sec.matrixExample && (
                          <div className="flex flex-wrap items-center gap-6 font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface tabular-nums">
                            <div className="flex items-center gap-3">
                              <span className="font-bold">{sec.matrixExample.leftLabel}</span>
                              <div className="inline-grid grid-cols-2 gap-x-4 gap-y-1 px-3 py-1.5 border-l-2 border-r-2 border-light-on-surface rounded-sm text-center">
                                {sec.matrixExample.leftRows.flat().map((cell, cIdx) => (
                                  <span key={cIdx}>{cell}</span>
                                ))}
                              </div>
                            </div>
                            <span className="text-light-on-surface-variant">→</span>
                            <div className="flex items-center gap-3">
                              <span>{sec.matrixExample.rightLabel}</span>
                              <div className="inline-grid grid-cols-2 gap-x-4 gap-y-1 px-3 py-1.5 border-l-2 border-r-2 border-light-on-surface rounded-sm text-center">
                                {sec.matrixExample.rightRows.flat().map((cell, cIdx) => (
                                  <span key={cIdx}>{cell}</span>
                                ))}
                              </div>
                            </div>
                          </div>
                        )}
                        {sec.workedSteps && sec.workedSteps.length > 0 && (
                          <ol className="flex flex-col gap-2.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface list-decimal list-inside">
                            {sec.workedSteps.map((step, stIdx) => (
                              <li key={stIdx}>{step}</li>
                            ))}
                          </ol>
                        )}
                      </div>
                    )}
                  </section>
                ))}

                {lesson.diagram && lesson.diagram.nodes?.length > 0 && <DiagramCard diagram={lesson.diagram} />}

                {lesson.recapRows && lesson.recapRows.length > 0 && (
                  <article className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-6 flex flex-col gap-4">
                    <header className="flex items-center justify-between gap-4">
                      <h3 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                        {lesson.recapTitle}
                      </h3>
                      <span className="font-label text-label-md text-light-on-surface-variant tabular-nums">
                        {workspace.courseCode}
                      </span>
                    </header>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-light-outline-variant dark:border-dark-outline-variant">
                            <th className="py-2 pr-4 font-label text-label-md text-light-on-surface-variant">Concept</th>
                            <th className="py-2 font-label text-label-md text-light-on-surface-variant">Key takeaway</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-light-surface-container dark:divide-dark-surface-container font-body text-body-md text-light-on-surface dark:text-dark-on-surface">
                          {lesson.recapRows.map((row, rIdx) => (
                            <tr key={rIdx}>
                              <td className="py-2.5 pr-4 font-medium">{row.concept}</td>
                              <td className="py-2.5 font-mono text-mono-sm">{row.takeaway}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </article>
                )}

                {lesson.checkQuestions && lesson.checkQuestions.length > 0 && (
                  <article className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-6 flex flex-col gap-5">
                    <header className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <span
                          role="status"
                          className="inline-flex items-center gap-1.5 rounded-full bg-light-secondary-container text-light-on-secondary-container px-3 py-1 font-label text-label-md"
                        >
                          Understanding check
                        </span>
                        <span className="font-body text-body-sm text-light-on-surface-variant">
                          {lesson.checkFormatLabel}
                        </span>
                      </div>
                    </header>

                    <div className="flex flex-col gap-3">
                      {lesson.checkQuestions.map((q, qIdx) => (
                        <p key={qIdx} className="font-body text-body-md text-light-on-surface dark:text-dark-on-surface">
                          {q}
                        </p>
                      ))}
                    </div>

                    <footer className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-light-outline-variant dark:border-dark-outline-variant">
                      <span className="font-body text-body-sm text-light-on-surface-variant">
                        Reply below in your own words, or upload a photo of your steps.
                      </span>
                      <button
                        type="button"
                        disabled={isSending}
                        onClick={handleRequestHint}
                        className="inline-flex items-center justify-center gap-1.5 rounded-full border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface px-4 py-1.5 font-label text-label-md transition-colors duration-state-change ease-state-change hover:bg-light-surface-container"
                      >
                        <span className="material-symbols-outlined text-[16px] text-light-secondary" aria-hidden="true">
                          lightbulb
                        </span>
                        <span>Request a hint</span>
                      </button>
                    </footer>
                  </article>
                )}
              </article>
            );
          }

          if (msg.kind === 'diagram_followup') {
            return (
              <article key={msg.id} className="flex flex-col gap-5">
                {msg.text && (
                  <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
                    {msg.text}
                  </h2>
                )}
                {msg.answerParagraphs?.map((para, idx) => (
                  <p
                    key={idx}
                    className="font-body text-body-lg text-light-on-surface dark:text-dark-on-surface text-pretty max-w-prose"
                  >
                    {para}
                  </p>
                ))}
                {msg.diagram && <DiagramCard diagram={msg.diagram} />}
                {msg.continuityPrompt && (
                  <div className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <span className="material-symbols-outlined text-[18px] text-light-primary dark:text-dark-primary" aria-hidden="true">
                        bookmark
                      </span>
                      <span className="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface">
                        {msg.continuityTopicTitle} <span className="font-semibold">{msg.continuityPrompt}</span>
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={isSending}
                      onClick={() => handleStartTopicLesson(workspace.currentTopicIndex)}
                      className="rounded-full bg-light-primary text-light-on-primary px-4 py-1.5 font-label text-label-md hover:bg-light-primary-container"
                    >
                      Continue lesson →
                    </button>
                  </div>
                )}
              </article>
            );
          }

          if (msg.kind === 'hint') {
            return (
              <div
                key={msg.id}
                className="rounded-md bg-light-secondary-container text-light-on-secondary-container px-5 py-4 flex items-start gap-3"
              >
                <span className="material-symbols-outlined text-[20px] shrink-0 mt-0.5" aria-hidden="true">
                  lightbulb
                </span>
                <p className="font-body text-body-md">{msg.text}</p>
              </div>
            );
          }

          if (msg.kind === 'evaluation' && msg.evaluation) {
            const ev = msg.evaluation;
            const hasNextTopic = workspace.currentTopicIndex + 1 < workspace.topics.length;
            return (
              <article key={msg.id} className="flex flex-col gap-6">
                <div className="flex items-center gap-2.5 text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  <span className="material-symbols-outlined text-[18px] text-light-primary dark:text-dark-primary" aria-hidden="true">
                    fact_check
                  </span>
                  <span className="font-body text-body-sm">{ev.summaryLine}</span>
                </div>

                <div className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-6 flex flex-col gap-4">
                  <header className="flex items-center justify-between gap-3">
                    <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                      Feedback on your check
                    </h2>
                    <span
                      className={
                        ev.passed
                          ? 'inline-flex items-center rounded-full bg-light-surface-variant text-light-primary px-3 py-1 font-label text-label-md'
                          : 'inline-flex items-center rounded-full bg-light-secondary-container text-light-on-secondary-container px-3 py-1 font-label text-label-md'
                      }
                    >
                      {ev.badgeText}
                    </span>
                  </header>

                  <div className="flex flex-col gap-3">
                    {ev.itemFeedback.map((item, i) => (
                      <div key={i} className="flex items-start gap-2.5">
                        <span
                          className={`material-symbols-outlined text-[18px] mt-0.5 shrink-0 ${
                            item.isCorrect ? 'text-light-primary' : 'text-light-secondary'
                          }`}
                          aria-hidden="true"
                        >
                          {item.isCorrect ? 'check_circle' : 'error_outline'}
                        </span>
                        <p className="font-body text-body-md text-light-on-surface dark:text-dark-on-surface">
                          <span className="font-semibold">{item.label}: </span>
                          {item.text}
                        </p>
                      </div>
                    ))}
                  </div>

                  {ev.passed && hasNextTopic && (
                    <div className="pt-2 flex items-center justify-end">
                      <button
                        type="button"
                        disabled={isSending}
                        onClick={() => handleStartTopicLesson(workspace.currentTopicIndex + 1)}
                        className="inline-flex items-center gap-2 rounded-full bg-light-primary text-light-on-primary px-5 py-2 font-label text-label-lg hover:bg-light-primary-container"
                      >
                        <span>Continue to Topic {workspace.currentTopicIndex + 2}</span>
                        <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                          arrow_forward
                        </span>
                      </button>
                    </div>
                  )}
                </div>

                {!ev.passed && ev.reteachingHeading && (
                  <section className="flex flex-col gap-3">
                    <h3 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
                      {ev.reteachingHeading}
                    </h3>
                    <p className="font-body text-body-lg text-light-on-surface dark:text-dark-on-surface text-pretty max-w-prose">
                      {ev.reteachingBody}
                    </p>
                  </section>
                )}

                {!ev.passed && ev.recheckQuestion && (
                  <article className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-5 flex flex-col gap-3">
                    <span className="font-label text-label-md text-light-on-secondary-container">
                      Quick re-check before Topic {workspace.currentTopicIndex + 2}
                    </span>
                    <p className="font-body text-body-md text-light-on-surface dark:text-dark-on-surface">
                      {ev.recheckQuestion}
                    </p>
                  </article>
                )}
              </article>
            );
          }

          if (msg.kind === 'revision' && msg.revisionData) {
            return (
              <article
                key={msg.id}
                className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-6 flex flex-col gap-4"
              >
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-light-secondary-container text-light-on-secondary-container px-3 py-1 font-label text-label-md">
                    Targeted revision
                  </span>
                </div>
                <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
                  {msg.revisionData.heading}
                </h2>
                {msg.revisionData.explanationParagraphs.map((p, i) => (
                  <p key={i} className="font-body text-body-md text-light-on-surface dark:text-dark-on-surface">
                    {p}
                  </p>
                ))}
                <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container p-4 flex flex-col gap-2">
                  <span className="font-label text-label-md text-light-primary">Fresh practice questions</span>
                  {msg.revisionData.practiceQuestions.map((q, i) => (
                    <p key={i} className="font-body text-body-md text-light-on-surface dark:text-dark-on-surface">
                      {i + 1}. {q}
                    </p>
                  ))}
                </div>
                <div className="flex items-center justify-end">
                  <button
                    type="button"
                    onClick={onOpenExamSetup}
                    className="inline-flex items-center gap-2 rounded-full bg-light-primary text-light-on-primary px-5 py-2 font-label text-label-lg hover:bg-light-primary-container"
                  >
                    <span>Take another Practice Exam</span>
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                      arrow_forward
                    </span>
                  </button>
                </div>
              </article>
            );
          }

          if (msg.kind === 'course_complete') {
            return (
              <article
                key={msg.id}
                className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-6 flex flex-col gap-4"
              >
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-[20px] text-light-primary" aria-hidden="true">
                    workspace_premium
                  </span>
                  <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
                    Course sequence complete
                  </h2>
                </div>
                <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {msg.text}
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={onOpenExamSetup}
                    className="inline-flex items-center gap-2 rounded-full bg-light-primary text-light-on-primary px-5 py-2.5 font-label text-label-lg hover:bg-light-primary-container"
                  >
                    <span>Take Practice Exam</span>
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                      arrow_forward
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveDrawer('outline')}
                    className="rounded-full border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface px-5 py-2.5 font-label text-label-lg hover:bg-light-surface-container"
                  >
                    Review topics first
                  </button>
                </div>
              </article>
            );
          }

          return null;
        })}

        {allTopicsCompleted && !workspace.messages.some((m) => m.kind === 'course_complete') && (
          <article className="rounded-md bg-light-surface-container-low border border-light-outline-variant p-6 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-col gap-1">
              <span className="font-headline text-headline-sm text-light-on-surface">All topics completed</span>
              <span className="font-body text-body-sm text-light-on-surface-variant">
                Ready for a timed Practice Exam? You can also revisit any topic in the Outline.
              </span>
            </div>
            <button
              type="button"
              onClick={onOpenExamSetup}
              className="rounded-full bg-light-primary text-light-on-primary px-5 py-2 font-label text-label-lg hover:bg-light-primary-container"
            >
              Take Practice Exam →
            </button>
          </article>
        )}

        {isSending && (
          <div className="flex items-center gap-3 text-light-on-surface-variant py-2" role="status">
            <span className="material-symbols-outlined text-[18px] text-light-primary animate-spin" aria-hidden="true">
              progress_activity
            </span>
            <span className="font-body text-body-sm">ApexStudy tutor is thinking...</span>
          </div>
        )}

        {aiError && (
          <div
            role="alert"
            className="rounded-DEFAULT bg-light-error-container text-light-on-error-container px-4 py-3 font-body text-body-sm flex items-center justify-between gap-3"
          >
            <span>{aiError}</span>
            <button type="button" onClick={() => setAiError('')} className="font-label text-label-md underline">
              Dismiss
            </button>
          </div>
        )}

        <div ref={bottomRef} />
      </main>

      {/* Floating Modern Composer */}
      <div className="fixed bottom-0 inset-x-0 z-30 pointer-events-none pb-6 px-4 sm:px-6">
        <div className="max-w-[780px] mx-auto pointer-events-auto">
          <form
            onSubmit={handleSubmitMessage}
            className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant shadow-lg px-4 py-3 flex flex-col gap-2"
          >
            {attachedImage && (
              <div className="flex items-center justify-between gap-2 rounded-DEFAULT bg-light-surface-container-low px-3 py-1.5">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="material-symbols-outlined text-[16px] text-light-primary" aria-hidden="true">
                    image
                  </span>
                  <span className="font-label text-label-md text-light-on-surface truncate">{attachedImage.name}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setAttachedImage(null)}
                  className="text-light-on-surface-variant hover:text-light-on-surface text-xs"
                >
                  Remove
                </button>
              </div>
            )}

            <label htmlFor="tutor-composer" className="sr-only">
              Reply to ApexStudy tutor
            </label>
            <textarea
              id="tutor-composer"
              rows={2}
              value={composerText}
              onChange={(e) => setComposerText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSubmitMessage(e);
                }
              }}
              placeholder={
                workspace.pendingCheckQuestions.length > 0
                  ? 'Answer the understanding check or ask a follow-up question...'
                  : 'Ask a follow-up question or discuss the current topic...'
              }
              className="w-full resize-none border-0 bg-transparent p-1 font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-outline focus:ring-0 focus:outline-none"
            />
            <div className="flex items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-1">
                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleImagePick}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => setActiveDrawer('materials')}
                  aria-label="Attach course material"
                  className="inline-flex items-center justify-center w-9 h-9 rounded-full text-light-on-surface-variant transition-colors duration-state-change ease-state-change hover:bg-light-surface-container"
                >
                  <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                    attach_file
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  aria-label="Upload handwritten work image"
                  className="inline-flex items-center justify-center w-9 h-9 rounded-full text-light-on-surface-variant transition-colors duration-state-change ease-state-change hover:bg-light-surface-container"
                >
                  <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                    image
                  </span>
                </button>
                {userSettings.voiceDictation && (
                  <button
                    type="button"
                    onClick={toggleVoiceDictation}
                    aria-label="Dictate answer"
                    className={`inline-flex items-center justify-center w-9 h-9 rounded-full transition-colors duration-state-change ease-state-change hover:bg-light-surface-container ${
                      isListening ? 'bg-light-secondary-container text-light-secondary' : 'text-light-on-surface-variant'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                      mic
                    </span>
                  </button>
                )}
              </div>

              <button
                type="submit"
                disabled={isSending || (!composerText.trim() && !attachedImage)}
                aria-label="Send response"
                className="inline-flex items-center justify-center gap-2 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-2 font-label text-label-lg transition-colors duration-state-change ease-state-change hover:bg-light-primary-container disabled:opacity-50"
              >
                <span>Send</span>
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  arrow_upward
                </span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
