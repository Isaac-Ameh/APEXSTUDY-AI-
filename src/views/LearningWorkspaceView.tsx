import { ChangeEvent, FormEvent, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AssessmentPreference,
  ConversationMessage,
  ExamSetupPreset,
  LearningState,
  LearningStyle,
  LessonActionMode,
  StudyGoal,
  TutorLoadingStage,
  TutorStreamStatePayload,
  UserSettings,
  Workspace,
} from '../types';
import { extractMaterialApi, generateOutlineApi, StreamTutorRequest, streamTutorApi } from '../lib/api';
import { isSupportedMaterialFile, prepareMaterialForUpload } from '../lib/documentExtractor';
import { FriendlyErrorInfo, classifyAppError } from '../lib/errorHelpers';
import { prepareImageUpload } from '../lib/imageUtils';
import { useVoiceDictation } from '../lib/useVoiceDictation';
import { getLearningStyleLabel, LEARNING_STYLE_OPTIONS } from '../lib/onboarding';
import { DiagramCard } from '../components/DiagramCard';
import { MarkdownRenderer } from '../components/MarkdownRenderer';
import { SmartErrorBanner } from '../components/SmartErrorBanner';
import { StudySpaceGuideCard } from '../components/StudySpaceGuideCard';
import { TopicVideoPanel } from '../components/TopicVideoPanel';
import { VisualStorySlides } from '../components/VisualStorySlides';
import {
  ApexOwlAvatar,
  ApexOwlMood,
  ApexOwlStatusPill,
  useOwlReactionMood,
} from '../components/ApexOwlAvatar';
import { stopGlobalSpeech, useSpeechReader } from '../lib/speechReader';
import { getWorkspaceFlashcardStats } from '../lib/flashcards';

interface LearningWorkspaceViewProps {
  workspace: Workspace;
  userSettings: UserSettings;
  learningStyle?: LearningStyle;
  studyGoal?: StudyGoal;
  onChangeLearningStyle?: (style: LearningStyle) => void;
  studentId?: string;
  planName?: string;
  maxUploadSizeMb?: number;
  onOpenUpgrade?: () => void;
  pendingRevisionPriorities?: string[] | null;
  onConsumePendingRevision?: () => void;
  onBack: () => void;
  onUpdateWorkspace: (updated: Workspace) => void;
  onDeleteWorkspace?: (workspaceId: string) => void;
  onOpenExamSetup: (preset?: ExamSetupPreset) => void;
  onOpenFlashcards?: () => void;
  onShareWorkspace?: () => void;
  onStudyMilestone?: (kind: 'lesson_part' | 'quiz_pass', label: string) => void;
  onFeedbackMilestone?: (ctx: {
    triggerSource: 'lesson_complete' | 'ai_session';
    courseTitle: string;
    workspaceId: string;
  }) => void;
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

function mergeUniqueStrings(existing: string[] | undefined, incoming: string[] | undefined, maxItems = 24): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of [...(existing || []), ...(incoming || [])]) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(trimmed);
    }
  }
  return out.slice(-maxItems);
}

function getMessageSummaryText(m: ConversationMessage): string {
  if (m.kind === 'tutor_stream') {
    const raw = (m.markdown || m.text || '')
      .replace(/```apex-(?:visual|3d|sim|flashcards|timeline|compare|case|trace|proof|diagram|quiz)\b[\s\S]*?```/gi, '[Interactive study block]')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    if (raw.length <= 1500) return raw;
    return `${raw.slice(0, 720)}\n[...]\n${raw.slice(-720)}`;
  }
  if (m.text) return m.text.slice(0, 1200);
  if (m.lesson) {
    const firstSec = m.lesson.sections?.[0]?.paragraphs?.[0] || '';
    return `${m.lesson.topicTitle}: ${firstSec}`.slice(0, 1200);
  }
  if (m.answerParagraphs?.length) return m.answerParagraphs.join(' ').slice(0, 1200);
  if (m.evaluation) return `${m.evaluation.summaryLine} ${m.evaluation.reteachingBody || ''}`.slice(0, 1200);
  if (m.revisionData) return `${m.revisionData.heading}: ${m.revisionData.explanationParagraphs.join(' ')}`.slice(0, 1200);
  return '';
}

interface MessageRowProps {
  msg: ConversationMessage;
  workspace: Workspace;
  isLatestTutorMsg: boolean;
  hasLessonStarted: boolean;
  isStreaming: boolean;
  isRefreshingOutline?: boolean;
  outlineRefreshError?: string;
  onConfirmOutlineAndStart: () => void;
  onRefreshOutlineWithAI?: () => void;
  onStartTopicLesson: (idx: number, mode?: LessonActionMode) => void;
  onOpenOutlineDrawer: () => void;
  onRequestHint: () => void;
  onOpenExamSetup: () => void;
  onOpenUpgrade?: () => void;
  onContinueMessage: (msgId: string) => void;
  onRetryMessage: (msgId: string) => void;
  onEditAndResendUserMessage: (msgId: string, newText: string) => void;
  onReportMessage: (msgId: string, reason: string) => void;
  onOpenVideoDrawer: () => void;
  onSimplifyLesson: (topicTitle?: string) => void;
}

function isShortRefusalText(content: string): boolean {
  const trimmed = content.trim();
  if (!trimmed || trimmed.length > 260) return false;
  return /\b(can'?t help with that|cannot help with that|can'?t assist with|unable to help with|won'?t be able to help)\b/i.test(
    trimmed
  );
}

function isSubstantiveLessonReply(content: string): boolean {
  const trimmed = content.trim();
  if (!trimmed || isShortRefusalText(trimmed)) return false;
  // Interactive study blocks or explicit markdown headings always indicate real teaching content
  if (/```apex-(?:quiz|visual|3d|sim|flashcards|timeline|compare|case|trace|proof|diagram|callout)\b/i.test(trimmed)) {
    return true;
  }
  if (/^#{1,4}\s+\S/m.test(trimmed) && trimmed.length >= 260) {
    // Exclude brief "Who I Am / What I Can Do" meta intros from showing Visual Slides / Watch Video
    if (/\bwho i am\b/i.test(trimmed) && /\bwhat i can do\b/i.test(trimmed)) {
      return false;
    }
    return true;
  }
  // Longer structured teaching explanations (multi-paragraph / bulleted breakdown)
  const hasStructuredList = /(?:^|\n)\s*(?:[-*•]|\d+\.)\s+\S/.test(trimmed);
  if (hasStructuredList && trimmed.length >= 340 && !/\bwhat i can do\b/i.test(trimmed)) {
    return true;
  }
  return trimmed.length >= 520 && !/\bwho i am\b/i.test(trimmed);
}

function inferTutorMessageOwlMood(
  content: string,
  actionUsed?: string,
  status?: string,
  isSpeaking?: boolean
): ApexOwlMood {
  if (status === 'streaming' && !content.trim()) return 'thinking';
  if (status === 'streaming' || isSpeaking) return 'teaching';
  if (isShortRefusalText(content)) return 'encouraging';
  if (
    actionUsed === 'ADVANCE' ||
    /\b(congratulations|well done|nailed it|spot on|great job|all topics completed)\b/i.test(content)
  ) {
    return 'celebrating';
  }
  if (isSubstantiveLessonReply(content)) return 'teaching';
  return 'curious';
}

const ConversationMessageRow = memo(function ConversationMessageRow({
  msg,
  workspace,
  isLatestTutorMsg,
  hasLessonStarted,
  isStreaming,
  isRefreshingOutline,
  outlineRefreshError,
  onConfirmOutlineAndStart,
  onRefreshOutlineWithAI,
  onStartTopicLesson,
  onOpenOutlineDrawer,
  onRequestHint,
  onOpenExamSetup,
  onOpenUpgrade,
  onContinueMessage,
  onRetryMessage,
  onEditAndResendUserMessage,
  onReportMessage,
  onOpenVideoDrawer,
  onSimplifyLesson,
}: MessageRowProps) {
  const [copiedMsg, setCopiedMsg] = useState(false);
  const [isEditingUser, setIsEditingUser] = useState(false);
  const [editDraft, setEditDraft] = useState(msg.text || '');
  const [showReportMenu, setShowReportMenu] = useState(false);
  const [showModelAnswer, setShowModelAnswer] = useState(false);
  const [showVisualSlides, setShowVisualSlides] = useState(false);
  const [showCitations, setShowCitations] = useState(false);
  const speech = useSpeechReader(`tutor-msg-${msg.id}`);

  const currentTopic = workspace.topics[workspace.currentTopicIndex] || workspace.topics[0];

  const handleCopyText = (textToCopy: string) => {
    if (!textToCopy) return;
    void navigator.clipboard?.writeText(textToCopy).then(() => {
      setCopiedMsg(true);
      window.setTimeout(() => setCopiedMsg(false), 1600);
    });
  };

  if (msg.kind === 'orientation') {
    const firstTopic = workspace.topics[0];
    return (
      <article className="flex flex-col gap-4 md:gap-6 min-w-0">
        <div className="flex flex-col items-center text-center gap-2.5 pt-1 pb-0.5">
          <ApexOwlAvatar mood="curious" size="lg" />
          <div className="flex flex-col gap-0.5">
            <h2 className="font-headline text-headline-sm sm:text-headline-md text-light-on-surface dark:text-dark-on-surface tracking-tight">
              Ask anything about {workspace.courseCode || workspace.title}
            </h2>
            <p className="font-label text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Your ApexStudy AI tutor · ready to teach step by step
            </p>
          </div>
        </div>
        <p className="font-body text-body-md md:text-body-lg text-light-on-surface dark:text-dark-on-surface text-pretty max-w-prose leading-[1.65] md:leading-[1.7]">
          {msg.text}
        </p>

        {!workspace.outlineConfirmed && (
          <div className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 md:p-6 flex flex-col gap-3.5 md:gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2 md:gap-3">
              <span className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                Proposed course sequence
              </span>
              <span className="rounded-full bg-light-surface-container dark:bg-dark-surface-container px-3 py-1 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {workspace.topics.length} topics
              </span>
            </div>
            <ol className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-2">
              {workspace.topics.map((t, i) => (
                <li
                  key={t.id}
                  className="flex items-baseline gap-2.5 font-body text-body-sm md:text-body-md text-light-on-surface dark:text-dark-on-surface min-w-0"
                >
                  <span className="font-mono text-mono-sm text-light-primary dark:text-dark-primary tabular-nums shrink-0">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <span className="min-w-0 text-pretty">{t.title}</span>
                </li>
              ))}
            </ol>
            {outlineRefreshError && (
              <p role="alert" className="font-body text-body-sm text-light-error">
                {outlineRefreshError}
              </p>
            )}
            <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 sm:gap-3 pt-1 md:pt-2">
              <button
                type="button"
                disabled={isStreaming || isRefreshingOutline}
                onClick={onConfirmOutlineAndStart}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-full bg-light-primary text-light-on-primary px-5 md:px-6 py-2.5 font-label text-label-lg hover:bg-light-primary-container disabled:opacity-60"
              >
                <span>Confirm outline &amp; begin Topic 1</span>
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  arrow_forward
                </span>
              </button>
              <button
                type="button"
                disabled={isStreaming || isRefreshingOutline}
                onClick={onOpenOutlineDrawer}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-5 py-2 md:py-2.5 font-label text-label-md md:text-label-lg hover:bg-light-surface-container-low disabled:opacity-60"
              >
                <span>Adjust outline</span>
              </button>
              {onRefreshOutlineWithAI && (
                <button
                  type="button"
                  disabled={isStreaming || isRefreshingOutline}
                  onClick={onRefreshOutlineWithAI}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-full px-4 py-2 font-label text-label-md text-light-primary dark:text-dark-primary hover:bg-light-surface-container disabled:opacity-60"
                >
                  <span
                    className={`material-symbols-outlined text-[17px] ${isRefreshingOutline ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  >
                    {isRefreshingOutline ? 'progress_activity' : 'refresh'}
                  </span>
                  <span>
                    {isRefreshingOutline
                      ? 'Analyzing materials & past questions...'
                      : 'Re-analyze topics from materials (AI)'}
                  </span>
                </button>
              )}
            </div>
          </div>
        )}

        {workspace.outlineConfirmed && firstTopic && !hasLessonStarted && (
          <article className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 md:p-6 flex flex-col gap-3.5 md:gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2 md:gap-3">
              <span className="font-label text-label-md text-light-primary dark:text-dark-primary tabular-nums">
                Up first · Topic {workspace.currentTopicIndex + 1} of {workspace.topics.length}
              </span>
              <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate max-w-full">
                {currentTopic?.sourceRef || workspace.materials[0]?.filename || workspace.courseCode}
              </span>
            </div>
            <h3 className="font-headline text-headline-sm md:text-headline-md text-light-on-surface dark:text-dark-on-surface">
              {currentTopic?.title}
            </h3>
            <p className="font-body text-body-sm md:text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
              {currentTopic?.summary}
            </p>
            <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 sm:gap-3 pt-1 md:pt-2">
              <button
                type="button"
                disabled={isStreaming}
                onClick={() => onStartTopicLesson(workspace.currentTopicIndex)}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-full bg-light-primary text-light-on-primary px-5 md:px-6 py-2.5 font-label text-label-lg hover:bg-light-primary-container disabled:opacity-60"
              >
                <span>{isStreaming ? 'Starting lesson...' : `Begin Topic ${workspace.currentTopicIndex + 1}`}</span>
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  arrow_forward
                </span>
              </button>
              <button
                type="button"
                onClick={onOpenOutlineDrawer}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-5 py-2 md:py-2.5 font-label text-label-md md:text-label-lg hover:bg-light-surface-container-low"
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
      <div className="flex flex-col items-end gap-1.5 group">
        {isEditingUser ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const trimmed = editDraft.trim();
              if (!trimmed) return;
              setIsEditingUser(false);
              onEditAndResendUserMessage(msg.id, trimmed);
            }}
            className="w-full max-w-[92%] md:max-w-[580px] rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-primary dark:border-dark-primary p-3.5 md:p-4 flex flex-col gap-3 shadow-sm"
          >
            <label htmlFor={`edit-msg-${msg.id}`} className="font-label text-label-sm text-light-primary dark:text-dark-primary">
              Edit message &amp; resend from here
            </label>
            <textarea
              id={`edit-msg-${msg.id}`}
              rows={3}
              value={editDraft}
              onChange={(e) => setEditDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setIsEditingUser(false);
                  setEditDraft(msg.text || '');
                } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  const trimmed = editDraft.trim();
                  if (!trimmed) return;
                  setIsEditingUser(false);
                  onEditAndResendUserMessage(msg.id, trimmed);
                }
              }}
              autoFocus
              className="w-full resize-y rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface p-3 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:outline-none focus:border-light-primary"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setIsEditingUser(false);
                  setEditDraft(msg.text || '');
                }}
                className="rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-4 py-1.5 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!editDraft.trim()}
                className="inline-flex items-center gap-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-4 py-1.5 font-label text-label-md hover:bg-light-primary-container disabled:opacity-50"
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  send
                </span>
                <span>Save &amp; Resend</span>
              </button>
            </div>
          </form>
        ) : (
          <>
            <div className="max-w-[86%] md:max-w-[560px] rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-4 py-3 md:px-5 md:py-3.5 flex flex-col gap-2 min-w-0">
              {msg.attachedImageUrl && (
                <img
                  src={msg.attachedImageUrl}
                  alt={msg.attachedImageName || 'Uploaded handwritten work'}
                  className="rounded-sm max-h-48 object-contain border border-light-outline-variant"
                />
              )}
              <p className="font-body text-body-md text-light-on-surface dark:text-dark-on-surface text-pretty whitespace-pre-line break-words">
                {msg.text}
              </p>
              {msg.editedAt && (
                <span className="font-label text-label-sm text-light-outline dark:text-dark-outline self-end">
                  Edited
                </span>
              )}
            </div>

            <div className="flex items-center gap-3 px-1 opacity-90 md:opacity-0 md:group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
              <button
                type="button"
                onClick={() => handleCopyText(msg.text || '')}
                className="inline-flex items-center gap-1 font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-primary dark:hover:text-dark-primary"
              >
                <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                  {copiedMsg ? 'check' : 'content_copy'}
                </span>
                <span>{copiedMsg ? 'Copied' : 'Copy'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditDraft(msg.text || '');
                  setIsEditingUser(true);
                }}
                className="inline-flex items-center gap-1 font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-primary dark:hover:text-dark-primary"
              >
                <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                  edit
                </span>
                <span>Edit</span>
              </button>
            </div>
          </>
        )}
      </div>
    );
  }

  if (msg.kind === 'tutor_stream') {
    const status = msg.streamingStatus || 'complete';
    const content = msg.markdown || msg.text || '';
    const isThinking = status === 'streaming' && content.length === 0;
    const loadingStage: TutorLoadingStage = msg.loadingStage || 'thinking';
    const stageLabels: Record<TutorLoadingStage, string> = {
      searching: 'Searching your uploaded course materials...',
      retrieving: 'Retrieving relevant excerpts...',
      thinking: 'ApexStudy tutor is thinking...',
      generating_visual: 'Generating interactive diagram / simulation...',
      generating_3d: 'Building interactive 3D model...',
      generating_interactive: 'Preparing interactive study card...',
      generating: 'Writing explanation...',
    };
    const hasPendingCheck = workspace.pendingCheckQuestions.length > 0;
    const topicIdx = workspace.topics.findIndex((t) => t.id === msg.topicId);
    const activeTopicObj = topicIdx >= 0 ? workspace.topics[topicIdx] : currentTopic;
    const hasNextTopic = workspace.currentTopicIndex + 1 < workspace.topics.length;
    const canOfferNextTopic =
      status === 'complete' &&
      isLatestTutorMsg &&
      hasNextTopic &&
      (msg.actionUsed === 'ADVANCE' || (activeTopicObj?.status === 'completed' && !hasPendingCheck));
    const modelAnswers = msg.checkModelAnswers || [];
    const isSubstantiveLesson = isSubstantiveLessonReply(content);
    const isRefusalReply = isShortRefusalText(content);
    const tutorMsgMood = inferTutorMessageOwlMood(content, msg.actionUsed, status, speech.isSpeaking);

    return (
      <article className="flex flex-col gap-3 md:gap-3.5 min-w-0">
        {isThinking ? (
          <div className="py-1.5" role="status">
            <ApexOwlStatusPill mood="thinking" label={stageLabels[loadingStage]} size="sm" />
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2">
              <ApexOwlAvatar mood={tutorMsgMood} size="xs" decorative />
              <span className="font-label text-xs font-semibold text-light-on-surface dark:text-dark-on-surface">
                ApexStudy AI
              </span>
            </div>
            {showVisualSlides && status === 'complete' ? (
              <VisualStorySlides
                messageId={msg.id}
                markdown={content}
                topicTitle={activeTopicObj?.title || workspace.title}
                isStreaming={isStreaming}
                onExitSlides={() => setShowVisualSlides(false)}
                onOpenVideos={onOpenVideoDrawer}
                onSimplifyEvenMore={() => {
                  setShowVisualSlides(false);
                  onSimplifyLesson(activeTopicObj?.title);
                }}
              />
            ) : (
              <MarkdownRenderer content={content} isStreaming={status === 'streaming'} />
            )}
          </>
        )}

        {status === 'streaming' && content.length > 0 && (
          <div className="pt-1.5" role="status">
            <ApexOwlStatusPill
              mood="teaching"
              label={
                loadingStage === 'generating_3d' ||
                loadingStage === 'generating_visual' ||
                loadingStage === 'generating_interactive'
                  ? stageLabels[loadingStage]
                  : 'Explaining step by step...'
              }
              size="xs"
            />
          </div>
        )}

        {status === 'aborted' && (
          <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
            <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {content.length > 0
                ? 'Response paused — partial explanation saved.'
                : 'Response stopped before completion.'}
            </span>
            <div className="flex items-center gap-3 shrink-0">
              {content.length > 0 && (
                <button
                  type="button"
                  disabled={isStreaming}
                  onClick={() => onContinueMessage(msg.id)}
                  className="font-label text-label-md text-light-primary dark:text-dark-primary hover:underline disabled:opacity-50"
                >
                  Continue
                </button>
              )}
              <button
                type="button"
                disabled={isStreaming}
                onClick={() => onRetryMessage(msg.id)}
                className="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant hover:underline disabled:opacity-50"
              >
                {content.length > 0 ? 'Regenerate' : 'Retry'}
              </button>
            </div>
          </div>
        )}

        {status === 'error' && (
          <SmartErrorBanner
            error={msg.errorText || 'The response was interrupted before finishing.'}
            onOpenUpgrade={onOpenUpgrade}
            onRetry={!isStreaming ? () => onRetryMessage(msg.id) : undefined}
            secondaryAction={
              content.length > 0 && !isStreaming
                ? { label: 'Continue response', onClick: () => onContinueMessage(msg.id) }
                : undefined
            }
          />
        )}

        {status === 'complete' && (
          <div className="flex flex-col gap-2.5 pt-2 border-t border-light-outline-variant/60 dark:border-dark-outline-variant/60">
            {/* Course Grounding & Citation Trust Bar */}
            {msg.citations && msg.citations.length > 0 ? (
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => setShowCitations((v) => !v)}
                  aria-expanded={showCitations}
                  className={`self-start inline-flex items-center gap-2 rounded-full border px-3 py-1 text-left transition-colors ${
                    msg.usedGeneralKnowledge
                      ? 'border-light-primary/30 dark:border-dark-primary/35 bg-light-primary/8 dark:bg-dark-primary/12 text-light-primary dark:text-dark-primary hover:bg-light-primary/14'
                      : 'border-emerald-500/35 dark:border-emerald-400/35 bg-emerald-500/10 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/16'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      msg.usedGeneralKnowledge
                        ? 'bg-light-primary dark:bg-dark-primary'
                        : 'bg-emerald-500 dark:bg-emerald-400'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="font-label text-xs">
                    {msg.usedGeneralKnowledge
                      ? `Your ${workspace.courseCode || 'course'} notes + University curriculum`
                      : `Grounded in your ${workspace.courseCode || 'course'} notes`}
                  </span>
                  <span className="font-mono text-[11px] opacity-80 tabular-nums">
                    ({msg.citations.length} {msg.citations.length === 1 ? 'source' : 'sources'})
                  </span>
                  <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                    {showCitations ? 'expand_less' : 'expand_more'}
                  </span>
                </button>

                {showCitations && (
                  <div className="rounded-DEFAULT border border-light-outline-variant/80 dark:border-dark-outline-variant bg-white dark:bg-[#0E0E10] px-3.5 py-2.5 flex flex-col gap-1.5">
                    <span className="font-label text-[11px] uppercase tracking-wider text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Cited course material
                    </span>
                    <ul className="flex flex-wrap gap-1.5">
                      {msg.citations.map((cite, idx) => (
                        <li
                          key={`${cite}-${idx}`}
                          className="inline-flex items-center gap-1.5 rounded-sm bg-light-surface-container dark:bg-dark-surface-container px-2.5 py-1 font-body text-xs text-light-on-surface dark:text-dark-on-surface"
                        >
                          <span className="material-symbols-outlined text-[14px] text-emerald-600 dark:text-emerald-400" aria-hidden="true">
                            menu_book
                          </span>
                          <span>{cite}</span>
                        </li>
                      ))}
                    </ul>
                    {msg.usedGeneralKnowledge && (
                      <p className="font-body text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        Supplemented with verified university curriculum context where your handout was brief.
                      </p>
                    )}
                  </div>
                )}
              </div>
            ) : (msg.usedGeneralKnowledge || workspace.materials.length === 0) && isSubstantiveLesson ? (
              <div className="inline-flex flex-wrap items-center gap-2 self-start rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container/60 dark:bg-dark-surface-container/70 px-3 py-1 text-light-on-surface-variant dark:text-dark-on-surface-variant font-body text-xs">
                <span className="w-2 h-2 rounded-full border border-current shrink-0" aria-hidden="true" />
                <span>
                  General university curriculum
                  {workspace.materials.length > 0
                    ? ' · No direct note excerpt matched this question'
                    : ' · Upload lecture handouts for lecturer-exact alignment'}
                </span>
              </div>
            ) : null}

            {/* Tutor Message Utility Bar: Visual Slides, Listen, Watch Video, Copy, Regenerate, Report */}
            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                {isSubstantiveLesson && (
                  <button
                    type="button"
                    onClick={() => {
                      speech.stop();
                      setShowVisualSlides((prev) => !prev);
                    }}
                    className={`min-h-[34px] inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-label text-label-sm whitespace-nowrap transition-colors ${
                      showVisualSlides
                        ? 'border-light-primary dark:border-dark-primary bg-light-primary/10 dark:bg-dark-primary/20 text-light-primary dark:text-dark-primary'
                        : 'border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface hover:border-light-primary'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                      {showVisualSlides ? 'article' : 'view_carousel'}
                    </span>
                    <span>{showVisualSlides ? 'Full notes' : 'Visual slides'}</span>
                  </button>
                )}

                {speech.supported && !isRefusalReply && content.length >= 140 && !showVisualSlides && (
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => speech.toggle(content)}
                      className={`min-h-[34px] inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-label text-label-sm whitespace-nowrap transition-colors ${
                        speech.isActive
                          ? 'border-light-primary dark:border-dark-primary bg-light-primary/10 dark:bg-dark-primary/20 text-light-primary dark:text-dark-primary'
                          : 'border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface hover:border-light-primary'
                      }`}
                    >
                      {speech.isSpeaking ? (
                        <ApexOwlAvatar mood="teaching" size="xs" decorative className="!w-5 !h-5" />
                      ) : (
                        <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                          volume_up
                        </span>
                      )}
                      <span>
                        {speech.isSpeaking ? 'Pause audio' : speech.isPaused ? 'Resume' : 'Listen'}
                      </span>
                    </button>
                    {speech.isActive && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            const nextRate = speech.rate < 1 ? 1 : speech.rate < 1.25 ? 1.25 : 0.85;
                            speech.setRate(nextRate, content);
                          }}
                          title="Change playback speed"
                          className="min-h-[34px] rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-2.5 py-1 font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-primary whitespace-nowrap"
                        >
                          {speech.rate}×
                        </button>
                        <button
                          type="button"
                          onClick={speech.stop}
                          aria-label="Stop listening"
                          className="inline-flex items-center justify-center w-8 h-8 rounded-full border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant hover:text-light-on-surface"
                        >
                          <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                            stop
                          </span>
                        </button>
                      </>
                    )}
                  </div>
                )}

                {isSubstantiveLesson && (
                  <button
                    type="button"
                    onClick={onOpenVideoDrawer}
                    className="min-h-[34px] inline-flex items-center gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container px-3 py-1 font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:border-light-primary whitespace-nowrap"
                  >
                    <span className="material-symbols-outlined text-[15px] text-light-secondary dark:text-dark-secondary" aria-hidden="true">
                      smart_display
                    </span>
                    <span>Watch video</span>
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-0.5 sm:pt-0">
                <button
                  type="button"
                  onClick={() => handleCopyText(content)}
                  className="min-h-[32px] inline-flex items-center gap-1 font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-primary dark:hover:text-dark-primary whitespace-nowrap"
                >
                  <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                    {copiedMsg ? 'check' : 'content_copy'}
                  </span>
                  <span>{copiedMsg ? 'Copied' : 'Copy'}</span>
                </button>
                <button
                  type="button"
                  disabled={isStreaming}
                  onClick={() => onRetryMessage(msg.id)}
                  className="min-h-[32px] inline-flex items-center gap-1 font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-primary dark:hover:text-dark-primary disabled:opacity-50 whitespace-nowrap"
                >
                  <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                    refresh
                  </span>
                  <span>Regenerate</span>
                </button>
                {msg.reported ? (
                  <span className="min-h-[32px] inline-flex items-center gap-1 font-label text-label-sm text-light-secondary dark:text-dark-secondary whitespace-nowrap">
                    <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                      flag
                    </span>
                    <span>Reported ({msg.reportReason || 'flagged'})</span>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowReportMenu((prev) => !prev)}
                    className="min-h-[32px] inline-flex items-center gap-1 font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-secondary dark:hover:text-dark-secondary whitespace-nowrap"
                  >
                    <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                      flag
                    </span>
                    <span>Report</span>
                  </button>
                )}
              </div>
            </div>

            {showReportMenu && !msg.reported && (
              <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-3 flex flex-wrap items-center gap-2">
                <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mr-1">
                  Report an issue with this reply:
                </span>
                {['Inaccurate explanation', 'Diagram / 3D issue', 'Missing source citation', 'Off-topic'].map((reason) => (
                  <button
                    key={reason}
                    type="button"
                    onClick={() => {
                      onReportMessage(msg.id, reason);
                      setShowReportMenu(false);
                    }}
                    className="rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low px-3 py-1 font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container"
                  >
                    {reason}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setShowReportMenu(false)}
                  className="font-label text-label-sm text-light-on-surface-variant hover:underline ml-auto"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        )}

        {status === 'complete' && isLatestTutorMsg && hasPendingCheck && (
          <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-3.5 md:p-4 flex flex-col gap-3">
            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2.5 sm:gap-3">
              <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Reply below in your own words, or attach a photo of your steps.
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {modelAnswers.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowModelAnswer((v) => !v)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low text-light-on-surface dark:text-dark-on-surface px-3.5 md:px-4 py-1.5 font-label text-label-md hover:bg-light-surface-container"
                  >
                    <span className="material-symbols-outlined text-[16px] text-light-primary dark:text-dark-primary" aria-hidden="true">
                      {showModelAnswer ? 'visibility_off' : 'visibility'}
                    </span>
                    <span>{showModelAnswer ? 'Hide model answer' : 'Reveal model answer'}</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={isStreaming}
                  onClick={onRequestHint}
                  className="inline-flex items-center justify-center gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low text-light-on-surface dark:text-dark-on-surface px-3.5 md:px-4 py-1.5 font-label text-label-md transition-colors duration-state-change ease-state-change hover:bg-light-surface-container disabled:opacity-50"
                >
                  <span className="material-symbols-outlined text-[16px] text-light-secondary" aria-hidden="true">
                    lightbulb
                  </span>
                  <span>Request a hint</span>
                </button>
              </div>
            </div>

            {showModelAnswer && modelAnswers.length > 0 && (
              <div className="rounded-DEFAULT bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-primary/30 dark:border-dark-primary/30 p-3.5 flex flex-col gap-2">
                <span className="font-label text-label-md text-light-primary dark:text-dark-primary">
                  Model answer &amp; key points
                </span>
                {modelAnswers.map((ans, idx) => (
                  <p key={idx} className="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface">
                    {modelAnswers.length > 1 ? `${idx + 1}. ` : ''}
                    {ans}
                  </p>
                ))}
              </div>
            )}
          </div>
        )}

        {canOfferNextTopic && (
          <div className="pt-2 flex items-center justify-end">
            <button
              type="button"
              disabled={isStreaming}
              onClick={() => onStartTopicLesson(workspace.currentTopicIndex + 1)}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-full bg-light-primary text-light-on-primary px-5 py-2 font-label text-label-lg hover:bg-light-primary-container disabled:opacity-50"
            >
              <span>Continue to Topic {workspace.currentTopicIndex + 2}</span>
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                arrow_forward
              </span>
            </button>
          </div>
        )}
      </article>
    );
  }

  if (msg.kind === 'lesson' && msg.lesson) {
    const lesson = msg.lesson;
    return (
      <article className="flex flex-col gap-6 md:gap-8 min-w-0">
        <header className="flex flex-col gap-1.5 md:gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-headline text-headline-md md:text-headline-lg text-light-on-surface dark:text-dark-on-surface text-balance">
              {lesson.topicTitle}
            </h2>
            <span className="font-body text-body-sm text-light-on-surface-variant">
              Grounded in <span className="font-medium text-light-on-surface dark:text-dark-on-surface">{lesson.groundingSource}</span>
            </span>
          </div>
          <p className="font-body text-body-md md:text-body-lg text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
            {lesson.subtitle}
          </p>
        </header>

        {lesson.sections.map((sec, sIdx) => (
          <section key={sIdx} className="flex flex-col gap-3 md:gap-4 min-w-0">
            <h3 className="font-headline text-headline-sm md:text-headline-md text-light-on-surface dark:text-dark-on-surface text-balance">
              {sec.heading}
            </h3>
            {sec.paragraphs.map((p, pIdx) => (
              <p
                key={pIdx}
                className="font-body text-body-md md:text-body-lg text-light-on-surface dark:text-dark-on-surface text-pretty max-w-prose"
              >
                {p}
              </p>
            ))}

            {sec.formulaRows && sec.formulaRows.length > 0 && (
              <div className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 md:p-6 flex flex-col gap-3 md:gap-4 overflow-x-auto max-w-full">
                <div className="flex flex-col gap-2 font-mono text-mono-sm md:text-mono-md text-light-on-surface dark:text-dark-on-surface tabular-nums">
                  {sec.formulaRows.map((row, rIdx) => (
                    <div
                      key={rIdx}
                      className={`flex items-center justify-between gap-3 md:gap-4 py-1 ${
                        rIdx > 0 ? 'border-t border-light-surface-container dark:border-dark-surface-container' : ''
                      }`}
                    >
                      <span className={rIdx === sec.formulaRows!.length - 1 ? 'text-light-primary dark:text-dark-primary font-bold' : ''}>
                        {row.expression}
                      </span>
                      <span className="font-body text-body-sm text-light-on-surface-variant shrink-0">{row.note}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {(sec.matrixExample || (sec.workedSteps && sec.workedSteps.length > 0)) && (
              <div className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 md:p-6 flex flex-col gap-4 md:gap-5 overflow-x-auto max-w-full">
                {sec.matrixExample && (
                  <div className="flex flex-wrap items-center gap-4 md:gap-6 font-mono text-mono-sm md:text-mono-md text-light-on-surface dark:text-dark-on-surface tabular-nums">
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
          <article className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 md:p-6 flex flex-col gap-3 md:gap-4 min-w-0 max-w-full">
            <header className="flex items-center justify-between gap-2 md:gap-4">
              <h3 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                {lesson.recapTitle}
              </h3>
              <span className="font-label text-label-md text-light-on-surface-variant tabular-nums shrink-0">
                {workspace.courseCode}
              </span>
            </header>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-light-outline-variant dark:border-dark-outline-variant">
                    <th className="py-2 pr-3 md:pr-4 font-label text-label-md text-light-on-surface-variant">Concept</th>
                    <th className="py-2 font-label text-label-md text-light-on-surface-variant">Key takeaway</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-light-surface-container dark:divide-dark-surface-container font-body text-body-sm md:text-body-md text-light-on-surface dark:text-dark-on-surface">
                  {lesson.recapRows.map((row, rIdx) => (
                    <tr key={rIdx}>
                      <td className="py-2 md:py-2.5 pr-3 md:pr-4 font-medium">{row.concept}</td>
                      <td className="py-2 md:py-2.5 font-mono text-mono-sm">{row.takeaway}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>
        )}

        {lesson.checkQuestions && lesson.checkQuestions.length > 0 && (
          <article className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-4 md:p-6 flex flex-col gap-4 md:gap-5">
            <header className="flex flex-wrap items-center justify-between gap-2 md:gap-3">
              <div className="flex flex-wrap items-center gap-2 md:gap-2.5">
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

            <footer className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3 pt-2 border-t border-light-outline-variant dark:border-dark-outline-variant">
              <span className="font-body text-body-sm text-light-on-surface-variant">
                Reply below in your own words, or upload a photo of your steps.
              </span>
              <button
                type="button"
                disabled={isStreaming}
                onClick={onRequestHint}
                className="self-start sm:self-auto inline-flex items-center justify-center gap-1.5 rounded-full border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface px-4 py-1.5 font-label text-label-md transition-colors duration-state-change ease-state-change hover:bg-light-surface-container"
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
      <article className="flex flex-col gap-4 md:gap-5 min-w-0">
        {msg.text && (
          <h2 className="font-headline text-headline-sm md:text-headline-md text-light-on-surface dark:text-dark-on-surface">
            {msg.text}
          </h2>
        )}
        {msg.answerParagraphs?.map((para, idx) => (
          <p
            key={idx}
            className="font-body text-body-md md:text-body-lg text-light-on-surface dark:text-dark-on-surface text-pretty max-w-prose"
          >
            {para}
          </p>
        ))}
        {msg.diagram && <DiagramCard diagram={msg.diagram} />}
        {msg.continuityPrompt && (
          <div className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-4 flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="material-symbols-outlined text-[18px] text-light-primary dark:text-dark-primary shrink-0" aria-hidden="true">
                bookmark
              </span>
              <span className="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface">
                {msg.continuityTopicTitle} <span className="font-semibold">{msg.continuityPrompt}</span>
              </span>
            </div>
            <button
              type="button"
              disabled={isStreaming}
              onClick={() => onStartTopicLesson(workspace.currentTopicIndex)}
              className="w-full sm:w-auto rounded-full bg-light-primary text-light-on-primary px-4 py-2 sm:py-1.5 font-label text-label-md hover:bg-light-primary-container shrink-0"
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
      <div className="rounded-md bg-light-secondary-container text-light-on-secondary-container px-4 py-3.5 md:px-5 md:py-4 flex items-start gap-3">
        <ApexOwlAvatar mood="encouraging" size="xs" decorative className="mt-0.5" />
        <p className="font-body text-body-md">{msg.text}</p>
      </div>
    );
  }

  if (msg.kind === 'evaluation' && msg.evaluation) {
    const ev = msg.evaluation;
    const hasNextTopic = workspace.currentTopicIndex + 1 < workspace.topics.length;
    return (
      <article className="flex flex-col gap-4 md:gap-6 min-w-0">
        <div className="flex items-center gap-2.5 text-light-on-surface-variant dark:text-dark-on-surface-variant">
          <span className="material-symbols-outlined text-[18px] text-light-primary dark:text-dark-primary shrink-0" aria-hidden="true">
            fact_check
          </span>
          <span className="font-body text-body-sm">{ev.summaryLine}</span>
        </div>

        <div className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 md:p-6 flex flex-col gap-3.5 md:gap-4">
          <header className="flex flex-wrap items-center justify-between gap-2 md:gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <ApexOwlAvatar mood={ev.passed ? 'celebrating' : 'encouraging'} size="sm" decorative />
              <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                Feedback on your check
              </h2>
            </div>
            <span
              className={
                ev.passed
                  ? 'inline-flex items-center rounded-full bg-light-surface-variant text-light-primary px-3 py-1 font-label text-label-md shrink-0'
                  : 'inline-flex items-center rounded-full bg-light-secondary-container text-light-on-secondary-container px-3 py-1 font-label text-label-md shrink-0'
              }
            >
              {ev.badgeText}
            </span>
          </header>

          <div className="flex flex-col gap-2.5 md:gap-3">
            {ev.itemFeedback.map((item, i) => (
              <div key={i} className="flex items-start gap-2 md:gap-2.5">
                <span
                  className={`material-symbols-outlined text-[18px] mt-0.5 shrink-0 ${
                    item.isCorrect ? 'text-light-primary' : 'text-light-secondary'
                  }`}
                  aria-hidden="true"
                >
                  {item.isCorrect ? 'check_circle' : 'error_outline'}
                </span>
                <p className="font-body text-body-sm md:text-body-md text-light-on-surface dark:text-dark-on-surface">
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
                disabled={isStreaming}
                onClick={() => onStartTopicLesson(workspace.currentTopicIndex + 1)}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-full bg-light-primary text-light-on-primary px-5 py-2 font-label text-label-lg hover:bg-light-primary-container"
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
          <section className="flex flex-col gap-2 md:gap-3">
            <h3 className="font-headline text-headline-sm md:text-headline-md text-light-on-surface dark:text-dark-on-surface">
              {ev.reteachingHeading}
            </h3>
            <p className="font-body text-body-md md:text-body-lg text-light-on-surface dark:text-dark-on-surface text-pretty max-w-prose">
              {ev.reteachingBody}
            </p>
          </section>
        )}

        {!ev.passed && ev.recheckQuestion && (
          <article className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-4 md:p-5 flex flex-col gap-2.5 md:gap-3">
            <span className="font-label text-label-md text-light-on-secondary-container">
              Quick re-check before Topic {workspace.currentTopicIndex + 2}
            </span>
            <p className="font-body text-body-sm md:text-body-md text-light-on-surface dark:text-dark-on-surface">
              {ev.recheckQuestion}
            </p>
          </article>
        )}
      </article>
    );
  }

  if (msg.kind === 'revision' && msg.revisionData) {
    return (
      <article className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 md:p-6 flex flex-col gap-3.5 md:gap-4">
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-light-secondary-container text-light-on-secondary-container px-3 py-1 font-label text-label-md">
            Targeted revision
          </span>
        </div>
        <h2 className="font-headline text-headline-sm md:text-headline-md text-light-on-surface dark:text-dark-on-surface">
          {msg.revisionData.heading}
        </h2>
        {msg.revisionData.explanationParagraphs.map((p, i) => (
          <p key={i} className="font-body text-body-sm md:text-body-md text-light-on-surface dark:text-dark-on-surface">
            {p}
          </p>
        ))}
        <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container p-3.5 md:p-4 flex flex-col gap-2">
          <span className="font-label text-label-md text-light-primary">Fresh practice questions</span>
          {msg.revisionData.practiceQuestions.map((q, i) => (
            <p key={i} className="font-body text-body-sm md:text-body-md text-light-on-surface dark:text-dark-on-surface">
              {i + 1}. {q}
            </p>
          ))}
        </div>
        <div className="flex items-center justify-end">
          <button
            type="button"
            onClick={onOpenExamSetup}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-full bg-light-primary text-light-on-primary px-5 py-2 font-label text-label-lg hover:bg-light-primary-container"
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
      <article className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-4 md:p-6 flex flex-col gap-4">
        <div className="flex items-center gap-2">
          <span className="material-symbols-outlined text-[20px] text-light-primary" aria-hidden="true">
            workspace_premium
          </span>
          <h2 className="font-headline text-headline-sm md:text-headline-md text-light-on-surface dark:text-dark-on-surface">
            Course sequence complete
          </h2>
        </div>
        <p className="font-body text-body-sm md:text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
          {msg.text}
        </p>
        <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 sm:gap-3">
          <button
            type="button"
            onClick={onOpenExamSetup}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-full bg-light-primary text-light-on-primary px-5 py-2.5 font-label text-label-lg hover:bg-light-primary-container"
          >
            <span>Take Practice Exam</span>
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              arrow_forward
            </span>
          </button>
          <button
            type="button"
            onClick={onOpenOutlineDrawer}
            className="w-full sm:w-auto rounded-full border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface px-5 py-2.5 font-label text-label-lg hover:bg-light-surface-container"
          >
            Review topics first
          </button>
        </div>
      </article>
    );
  }

  return null;
});

export function LearningWorkspaceView({
  workspace,
  userSettings,
  learningStyle = 'step_by_step',
  studyGoal,
  onChangeLearningStyle,
  studentId,
  planName = 'Free',
  maxUploadSizeMb = 35,
  onOpenUpgrade,
  pendingRevisionPriorities,
  onConsumePendingRevision,
  onBack,
  onUpdateWorkspace,
  onDeleteWorkspace,
  onOpenExamSetup,
  onOpenFlashcards,
  onShareWorkspace,
  onStudyMilestone,
  onFeedbackMilestone,
}: LearningWorkspaceViewProps) {
  const flashcardStats = useMemo(() => getWorkspaceFlashcardStats(workspace), [workspace]);
  const completedAiRepliesRef = useRef(0);
  const [composerText, setComposerText] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [isRefreshingOutline, setIsRefreshingOutline] = useState(false);
  const [outlineRefreshError, setOutlineRefreshError] = useState('');
  const [aiError, setAiError] = useState<FriendlyErrorInfo | null>(null);
  const [materialDrawerError, setMaterialDrawerError] = useState<FriendlyErrorInfo | null>(null);
  const [userScrolledUp, setUserScrolledUp] = useState(false);
  const [showReturnBanner, setShowReturnBanner] = useState(false);
  const [showStudyGuide, setShowStudyGuide] = useState(() => {
    try {
      return window.localStorage.getItem('apexstudy_study_guide_dismissed_v1') !== '1';
    } catch {
      return true;
    }
  });

  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(workspace.title);
  const [confirmClearChat, setConfirmClearChat] = useState(false);
  const [confirmDeleteSpace, setConfirmDeleteSpace] = useState(false);

  const [activeDrawer, setActiveDrawer] = useState<'none' | 'outline' | 'materials' | 'videos' | 'settings'>('none');
  const [showMobileMenu, setShowMobileMenu] = useState(false);
  const [showInlineVideo, setShowInlineVideo] = useState(false);
  const [easyMode, setEasyMode] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('apexstudy_easy_mode') === '1';
    } catch {
      return false;
    }
  });
  const [showEasyModeOffer, setShowEasyModeOffer] = useState(false);

  useEffect(() => {
    return () => {
      stopGlobalSpeech();
    };
  }, [workspace.id]);
  const [attachedImage, setAttachedImage] = useState<{
    name: string;
    base64: string;
    mimeType: string;
    previewUrl: string;
    sizeLabel?: string;
  } | null>(null);

  const voice = useVoiceDictation({
    studentId,
    workspaceId: workspace.id,
    onTranscript: (transcript) => {
      setComposerText((prev) => (prev ? `${prev} ${transcript}` : transcript));
    },
    onError: (message) => {
      setAiError(classifyAppError(message));
    },
  });

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const materialInputRef = useRef<HTMLInputElement | null>(null);
  const mobileMenuRef = useRef<HTMLDivElement | null>(null);

  const workspaceRef = useRef(workspace);
  workspaceRef.current = workspace;

  const userScrolledUpRef = useRef(false);
  const prevMessageCountRef = useRef(workspace.messages.length);
  const abortControllerRef = useRef<AbortController | null>(null);
  const lastStreamArgsRef = useRef<Map<string, StreamTutorRequest>>(new Map());
  const revisionConsumedRef = useRef(false);

  const currentTopic = workspace.topics[workspace.currentTopicIndex] || workspace.topics[0];
  const allTopicsCompleted = workspace.topics.length > 0 && workspace.topics.every((t) => t.status === 'completed');
  const hasLessonStarted = workspace.messages.some((m) => m.kind !== 'orientation');
  const owlReaction = useOwlReactionMood();
  const latestMessage = workspace.messages[workspace.messages.length - 1];
  const isThinkingNow =
    isStreaming &&
    latestMessage?.kind === 'tutor_stream' &&
    !(latestMessage.markdown || latestMessage.text || '').trim();
  const liveOwlMood: ApexOwlMood = owlReaction.mood
    ? owlReaction.mood
    : isThinkingNow
      ? 'thinking'
      : isStreaming
        ? 'teaching'
        : allTopicsCompleted
          ? 'celebrating'
          : 'curious';

  const currentTopicParts = currentTopic?.parts || [];
  const activePartIdx =
    currentTopicParts.length > 0 && typeof currentTopic?.currentPartIndex === 'number'
      ? Math.min(Math.max(0, currentTopic.currentPartIndex), currentTopicParts.length - 1)
      : 0;
  const activeSubTopicTitle =
    currentTopicParts[activePartIdx] || currentTopic?.title || workspace.title;

  const currentTopicLearntSet = useMemo(() => {
    const set = new Set<number>();
    if (!currentTopic || currentTopic.status === 'not_started') return set;
    if (Array.isArray(currentTopic.completedParts)) {
      currentTopic.completedParts.forEach((p) => set.add(p));
    }
    const total = currentTopicParts.length;
    if (currentTopic.status === 'completed') {
      if (total > 0) {
        for (let i = 0; i < total; i++) set.add(i);
      } else {
        set.add(0);
      }
    } else if (
      !Array.isArray(currentTopic.completedParts) &&
      typeof currentTopic.currentPartIndex === 'number' &&
      currentTopic.currentPartIndex > 0
    ) {
      for (let i = 0; i < currentTopic.currentPartIndex; i++) {
        set.add(i);
      }
    }
    return set;
  }, [currentTopic, currentTopicParts.length]);

  useEffect(() => {
    // Collapse inline video strip whenever topic or sub-topic changes to save mobile data
    setShowInlineVideo(false);
  }, [currentTopic?.id, activePartIdx]);

  const applyWorkspaceUpdate = useCallback(
    (updater: (latest: Workspace) => Workspace) => {
      const next = updater(workspaceRef.current);
      workspaceRef.current = next;
      onUpdateWorkspace(next);
      return next;
    },
    [onUpdateWorkspace]
  );

  useEffect(() => {
    setTitleDraft(workspace.title);
  }, [workspace.title]);

  useEffect(() => {
    if (!showMobileMenu) return;
    const handleClickOutside = (event: MouseEvent | TouchEvent) => {
      if (mobileMenuRef.current && !mobileMenuRef.current.contains(event.target as Node)) {
        setShowMobileMenu(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setShowMobileMenu(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [showMobileMenu]);

  // Show contextual returning-session strip only if student is returning to an active workspace
  useEffect(() => {
    const started = workspace.messages.some((m) => m.kind !== 'orientation');
    const sessions = workspace.learningState?.sessionCount || 1;
    if (started && sessions > 1) {
      setShowReturnBanner(true);
    } else {
      setShowReturnBanner(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspace.id]);

  const handleDismissStudyGuide = useCallback(() => {
    setShowStudyGuide(false);
    try {
      window.localStorage.setItem('apexstudy_study_guide_dismissed_v1', '1');
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleToggleStudyGuide = useCallback(() => {
    setShowStudyGuide((prev) => {
      const next = !prev;
      try {
        if (next) {
          window.localStorage.removeItem('apexstudy_study_guide_dismissed_v1');
        } else {
          window.localStorage.setItem('apexstudy_study_guide_dismissed_v1', '1');
        }
      } catch {
        // ignore storage errors
      }
      if (next) {
        window.requestAnimationFrame(() => {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        });
      }
      return next;
    });
  }, []);

  // Track user scroll position so we never yank them downward and always offer "Jump to latest"
  useEffect(() => {
    const checkScrollPosition = () => {
      const scrollHeight = Math.max(
        document.documentElement.scrollHeight,
        document.body.scrollHeight
      );
      const distanceFromBottom = scrollHeight - (window.scrollY + window.innerHeight);
      if (distanceFromBottom > 140) {
        userScrolledUpRef.current = true;
        setUserScrolledUp(true);
      } else if (distanceFromBottom <= 60) {
        userScrolledUpRef.current = false;
        setUserScrolledUp(false);
      }
    };

    checkScrollPosition();
    const timer = window.setTimeout(checkScrollPosition, 220);
    window.addEventListener('scroll', checkScrollPosition, { passive: true });
    window.addEventListener('resize', checkScrollPosition, { passive: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('scroll', checkScrollPosition);
      window.removeEventListener('resize', checkScrollPosition);
    };
  }, [workspace.messages.length, showStudyGuide]);

  // Scroll to bottom when new messages arrive (and on initial entry only if the Study Space guide is already hidden)
  useEffect(() => {
    const prevCount = prevMessageCountRef.current;
    const currentCount = workspace.messages.length;
    prevMessageCountRef.current = currentCount;

    if (currentCount > prevCount) {
      if (!userScrolledUpRef.current) {
        bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
      }
    } else if (!showStudyGuide && currentCount > 1) {
      bottomRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspace.messages.length]);

  // Abort active SSE connection on unmount
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const runTutorStream = useCallback(
    async ({
      userMessageToAppend,
      existingStreamMsgId,
      continuationMode = 'fresh',
      request,
      targetTopicIdx,
    }: {
      userMessageToAppend?: ConversationMessage;
      existingStreamMsgId?: string;
      continuationMode?: 'fresh' | 'continue';
      request: StreamTutorRequest;
      targetTopicIdx: number;
    }) => {
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setAiError(null);
      setIsStreaming(true);
      setShowReturnBanner(false);
      userScrolledUpRef.current = false;
      setUserScrolledUp(false);

      const streamMsgId = existingStreamMsgId || `msg-stream-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const attemptRequestId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const attemptIdempotencyKey =
        continuationMode === 'continue' ? `${streamMsgId}-cont-${Date.now()}` : `${streamMsgId}-${attemptRequestId}`;

      const latestBefore = workspaceRef.current;
      const existingMsg = existingStreamMsgId
        ? latestBefore.messages.find((m) => m.id === existingStreamMsgId)
        : undefined;
      const preservedPrefix = continuationMode === 'continue' ? existingMsg?.markdown || '' : '';

      const targetTopicBefore = latestBefore.topics[targetTopicIdx];
      const enrichedRequest: StreamTutorRequest = {
        ...request,
        learningStyle: request.learningStyle || learningStyle || 'step_by_step',
        easyMode: typeof request.easyMode === 'boolean' ? request.easyMode : easyMode,
        studyGoal: request.studyGoal || studyGoal,
        topicStatus: request.topicStatus || targetTopicBefore?.status,
        topicParts: request.topicParts ?? targetTopicBefore?.parts,
        currentPartIndex:
          typeof request.currentPartIndex === 'number'
            ? request.currentPartIndex
            : targetTopicBefore?.currentPartIndex,
        requestId: attemptRequestId,
        idempotencyKey: attemptIdempotencyKey,
        studentId,
        workspaceId: latestBefore.id,
        continuationMode,
        partialAssistantText: continuationMode === 'continue' && preservedPrefix ? preservedPrefix : undefined,
      };
      lastStreamArgsRef.current.set(streamMsgId, enrichedRequest);

      applyWorkspaceUpdate((latest) => {
        const updatedTopics = latest.topics.map((t, i) =>
          i === targetTopicIdx && t.status === 'not_started' ? { ...t, status: 'in_progress' as const } : t
        );

        let nextMessages = [...latest.messages];
        if (userMessageToAppend) {
          nextMessages.push(userMessageToAppend);
        }

        if (existingStreamMsgId) {
          nextMessages = nextMessages.map((m) => {
            if (m.id !== existingStreamMsgId) return m;
            const archivedVersions =
              continuationMode === 'fresh' && m.markdown?.trim()
                ? [...(m.previousVersions || []), { markdown: m.markdown, timestamp: new Date().toISOString() }].slice(
                    -3
                  )
                : m.previousVersions;
            return {
              ...m,
              markdown: continuationMode === 'continue' ? preservedPrefix : '',
              streamingStatus: 'streaming',
              errorText: undefined,
              requestId: attemptRequestId,
              previousVersions: archivedVersions,
              citations: continuationMode === 'continue' ? m.citations : undefined,
            };
          });
        } else {
          nextMessages.push({
            id: streamMsgId,
            role: 'tutor',
            kind: 'tutor_stream',
            timestamp: new Date().toISOString(),
            topicId: updatedTopics[targetTopicIdx]?.id,
            markdown: '',
            streamingStatus: 'streaming',
            requestId: attemptRequestId,
          });
        }

        return {
          ...latest,
          outlineConfirmed: true,
          currentTopicIndex: targetTopicIdx,
          topics: updatedTopics,
          lastActivityLabel: 'Just now',
          updatedAt: new Date().toISOString(),
          messages: nextMessages,
        };
      });

      let accumulatedMarkdown = preservedPrefix;
      let needsSeparator =
        continuationMode === 'continue' &&
        preservedPrefix.length > 0 &&
        !/\s$/.test(preservedPrefix);
      let streamStateMeta: TutorStreamStatePayload = {};
      let attemptMeta: { provider: string; model: string; retryCount?: number } | null = null;
      let currentLoadingStage: TutorLoadingStage = 'thinking';
      let rafId: number | null = null;
      let dirty = false;

      const detectInFlightBlockStage = (text: string): TutorLoadingStage => {
        const fences = text.match(/```/g);
        if (fences && fences.length % 2 === 1) {
          const tail = text.slice(text.lastIndexOf('```') + 3).trimStart();
          if (tail.startsWith('apex-3d')) return 'generating_3d';
          if (tail.startsWith('apex-visual') || tail.startsWith('apex-diagram')) return 'generating_visual';
          if (
            tail.startsWith('apex-quiz') ||
            tail.startsWith('apex-flashcards') ||
            tail.startsWith('apex-case') ||
            tail.startsWith('apex-compare') ||
            tail.startsWith('apex-timeline')
          ) {
            return 'generating_interactive';
          }
        }
        return 'generating';
      };

      const flushTokensToState = () => {
        rafId = null;
        if (!dirty) return;
        dirty = false;
        const snapshot = accumulatedMarkdown;
        const detectedStage = detectInFlightBlockStage(snapshot);
        currentLoadingStage = detectedStage;
        applyWorkspaceUpdate((latest) => ({
          ...latest,
          messages: latest.messages.map((m) =>
            m.id === streamMsgId ? { ...m, markdown: snapshot, loadingStage: detectedStage } : m
          ),
        }));
        if (!userScrolledUpRef.current) {
          window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'auto' });
        }
      };

      const scheduleFlush = () => {
        dirty = true;
        if (rafId === null) {
          rafId = window.requestAnimationFrame(flushTokensToState);
        }
      };

      try {
        await streamTutorApi(enrichedRequest, {
          signal: controller.signal,
          onStatus: ({ stage }) => {
            if (accumulatedMarkdown.length === 0 && stage !== currentLoadingStage) {
              currentLoadingStage = stage;
              applyWorkspaceUpdate((latest) => ({
                ...latest,
                messages: latest.messages.map((m) =>
                  m.id === streamMsgId ? { ...m, loadingStage: stage } : m
                ),
              }));
            }
          },
          onMeta: (meta) => {
            attemptMeta = meta;
          },
          onToken: (delta) => {
            if (needsSeparator) {
              needsSeparator = false;
              if (delta && !/^\s/.test(delta) && !/^[.,;:!?)]/.test(delta)) {
                accumulatedMarkdown += ' ';
              }
            }
            accumulatedMarkdown += delta;
            scheduleFlush();
          },
          onState: (meta) => {
            streamStateMeta = meta;
          },
        });

        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }

        // Finalize cleanly after full SSE completion
        let lessonTopicAdvanced = false;
        applyWorkspaceUpdate((latest) => {
          const finalTopicIdx =
            streamStateMeta.advanceToNextTopic && targetTopicIdx + 1 < latest.topics.length
              ? targetTopicIdx + 1
              : targetTopicIdx;

          const updatedTopics = latest.topics.map((t, idx) => {
            const incomingParts =
              Array.isArray(streamStateMeta.topicParts) && streamStateMeta.topicParts.length > 0
                ? streamStateMeta.topicParts
                : undefined;
            const incomingPartIdx =
              typeof streamStateMeta.currentPartIndex === 'number' && streamStateMeta.currentPartIndex >= 0
                ? streamStateMeta.currentPartIndex
                : undefined;

            if (finalTopicIdx !== targetTopicIdx) {
              lessonTopicAdvanced = true;
              if (idx === targetTopicIdx) {
                const allPartIdxs =
                  Array.isArray(t.parts) && t.parts.length > 0
                    ? t.parts.map((_, pIdx) => pIdx)
                    : [0];
                return {
                  ...t,
                  completedParts: allPartIdxs,
                  status: 'completed' as const,
                  masteryPercent: Math.max(t.masteryPercent || 0, 90),
                };
              }
              if (idx === finalTopicIdx) {
                return {
                  ...t,
                  parts: incomingParts || t.parts,
                  currentPartIndex: incomingPartIdx ?? 0,
                  status: t.status === 'completed' ? ('completed' as const) : ('in_progress' as const),
                  masteryPercent: t.masteryPercent || 35,
                };
              }
              return t;
            }

            if (idx !== targetTopicIdx) return t;
            const nextParts = incomingParts || t.parts;
            const nextPartIndex = incomingPartIdx !== undefined ? incomingPartIdx : t.currentPartIndex;
            const partProgressMastery =
              nextParts && nextParts.length > 0 && typeof nextPartIndex === 'number'
                ? Math.min(88, Math.round(((nextPartIndex + 1) / nextParts.length) * 85))
                : undefined;

            const isCasualChatTurn =
              request.requestType === 'chat' &&
              !streamStateMeta.topicCompleted &&
              !streamStateMeta.advanceToNextTopic &&
              !streamStateMeta.evaluationPassed &&
              !isSubstantiveLessonReply(accumulatedMarkdown);

            if (isCasualChatTurn) {
              return t;
            }

            const mergedCompletedParts = new Set<number>(
              Array.isArray(t.completedParts) ? t.completedParts : []
            );
            const shouldAdvancePartCompletion =
              request.requestType === 'lesson' ||
              Boolean(streamStateMeta.evaluationPassed) ||
              Boolean(streamStateMeta.topicCompleted) ||
              Boolean(streamStateMeta.advanceToNextTopic);
            if (shouldAdvancePartCompletion && typeof nextPartIndex === 'number' && nextPartIndex > 0) {
              for (let p = 0; p < nextPartIndex; p++) {
                mergedCompletedParts.add(p);
              }
            }
            if (streamStateMeta.evaluationPassed && typeof nextPartIndex === 'number') {
              mergedCompletedParts.add(nextPartIndex);
            }
            if (streamStateMeta.topicCompleted) {
              if (nextParts && nextParts.length > 0) {
                nextParts.forEach((_, pIdx) => mergedCompletedParts.add(pIdx));
              } else {
                mergedCompletedParts.add(0);
              }
            }
            const nextCompletedParts = Array.from(mergedCompletedParts).sort((a, b) => a - b);

            if (streamStateMeta.topicCompleted) {
              return {
                ...t,
                parts: nextParts,
                currentPartIndex: nextPartIndex,
                completedParts: nextCompletedParts,
                status: 'completed' as const,
                masteryPercent: Math.max(t.masteryPercent || 0, 90),
              };
            }
            if (streamStateMeta.evaluationPassed) {
              const nextMastery = Math.min(
                82,
                Math.max(t.masteryPercent || 35, partProgressMastery || 35, (t.masteryPercent || 35) + 20)
              );
              return {
                ...t,
                parts: nextParts,
                currentPartIndex: nextPartIndex,
                completedParts: nextCompletedParts,
                status: t.status === 'completed' ? ('completed' as const) : ('in_progress' as const),
                masteryPercent: nextMastery,
              };
            }
            if (t.status === 'not_started' || incomingParts || incomingPartIdx !== undefined) {
              return {
                ...t,
                parts: nextParts,
                currentPartIndex: nextPartIndex,
                completedParts: nextCompletedParts,
                status: t.status === 'completed' ? ('completed' as const) : ('in_progress' as const),
                masteryPercent: Math.max(t.masteryPercent || 0, partProgressMastery || 35),
              };
            }
            return t;
          });

          const allDoneNow = updatedTopics.length > 0 && updatedTopics.every((t) => t.status === 'completed');

          const stateAction = String(streamStateMeta.action || '').toUpperCase();
          const isFreshTeachingTurn =
            stateAction === 'EXPLAIN' ||
            stateAction === 'ADVANCE' ||
            stateAction === 'PRACTICE' ||
            stateAction === 'ASSESS' ||
            stateAction === 'REVIEW';

          const nextPendingQuestions =
            streamStateMeta.evaluationPassed || streamStateMeta.topicCompleted
              ? []
              : Array.isArray(streamStateMeta.checkQuestions) && streamStateMeta.checkQuestions.length > 0
                ? streamStateMeta.checkQuestions
                : streamStateMeta.understandingCheckPending === false || isFreshTeachingTurn
                  ? []
                  : latest.pendingCheckQuestions;

          const prevLs: LearningState = latest.learningState || {
            conceptsTaught: [],
            demonstratedUnderstanding: [],
            misconceptions: [],
            conceptsRequiringRevision: [],
          };

          const nextLearningState: LearningState = {
            conceptsTaught: mergeUniqueStrings(prevLs.conceptsTaught, streamStateMeta.conceptsTaught),
            demonstratedUnderstanding: mergeUniqueStrings(
              prevLs.demonstratedUnderstanding,
              streamStateMeta.demonstratedUnderstanding
            ),
            misconceptions: mergeUniqueStrings(prevLs.misconceptions, streamStateMeta.misconceptions),
            conceptsRequiringRevision: mergeUniqueStrings(
              prevLs.conceptsRequiringRevision,
              streamStateMeta.conceptsRequiringRevision
            ),
            lastSessionSummary: streamStateMeta.sessionSummary || prevLs.lastSessionSummary,
            lastActiveTopicId: updatedTopics[finalTopicIdx]?.id || prevLs.lastActiveTopicId,
            sessionCount: prevLs.sessionCount || 1,
            lastUpdatedAt: new Date().toISOString(),
          };

          let nextMessages: ConversationMessage[] = latest.messages.map((m) =>
            m.id === streamMsgId
              ? {
                  ...m,
                  markdown: accumulatedMarkdown,
                  streamingStatus: 'complete',
                  errorText: undefined,
                  requestId: attemptRequestId,
                  retryCount: attemptMeta?.retryCount ?? m.retryCount,
                  providerMeta: attemptMeta
                    ? { provider: attemptMeta.provider, model: attemptMeta.model }
                    : m.providerMeta,
                  citations: streamStateMeta.citations,
                  usedGeneralKnowledge: Boolean(streamStateMeta.usedGeneralKnowledge),
                  actionUsed: streamStateMeta.action,
                  checkQuestions: streamStateMeta.checkQuestions,
                  checkModelAnswers: streamStateMeta.checkModelAnswers,
                  loadingStage: undefined,
                }
              : m
          );

          if (
            streamStateMeta.topicCompleted &&
            allDoneNow &&
            !nextMessages.some((m) => m.kind === 'course_complete')
          ) {
            nextMessages = [
              ...nextMessages,
              {
                id: `msg-complete-${Date.now()}`,
                role: 'tutor',
                kind: 'course_complete',
                timestamp: new Date().toISOString(),
                text: `You've worked through all ${updatedTopics.length} topics in ${latest.title}. When you're ready, try a Practice Exam to test recall and timing across the whole course.`,
              },
            ];
          }

          const activeTopic = updatedTopics[finalTopicIdx] || updatedTopics[targetTopicIdx];
          return {
            ...latest,
            currentTopicIndex: finalTopicIdx,
            topics: updatedTopics,
            pendingCheckQuestions: nextPendingQuestions,
            learningState: nextLearningState,
            statusBadge: allDoneNow
              ? 'Course complete'
              : nextPendingQuestions.length > 0
                ? 'Check pending'
                : latest.sourceType === 'prepared'
                  ? 'Prepared course'
                  : 'Personal notes',
            summaryPreview:
              streamStateMeta.sessionSummary ||
              (allDoneNow
                ? 'All topics completed. Practice Exam ready.'
                : nextPendingQuestions.length > 0
                  ? `Topic ${finalTopicIdx + 1}: understanding check waiting.`
                  : `Working on Topic ${finalTopicIdx + 1}: ${activeTopic?.title || ''}`),
            lastActivityLabel: 'Just now',
            updatedAt: new Date().toISOString(),
            messages: nextMessages,
          };
        });

        completedAiRepliesRef.current += 1;
        const lessonMilestoneHit = Boolean(
          streamStateMeta.topicCompleted ||
            streamStateMeta.evaluationPassed ||
            lessonTopicAdvanced
        );
        const activeTopicTitle =
          workspaceRef.current.topics[workspaceRef.current.currentTopicIndex]?.title ||
          workspaceRef.current.title;
        if (streamStateMeta.evaluationPassed) {
          onStudyMilestone?.('quiz_pass', `Passed check on ${activeTopicTitle}`);
        } else if (streamStateMeta.topicCompleted || lessonTopicAdvanced) {
          onStudyMilestone?.('lesson_part', `Completed ${activeTopicTitle}`);
        } else if (completedAiRepliesRef.current === 2) {
          onStudyMilestone?.('lesson_part', `Studied ${activeTopicTitle}`);
        }
        if (lessonMilestoneHit) {
          onFeedbackMilestone?.({
            triggerSource: 'lesson_complete',
            courseTitle: workspaceRef.current.title,
            workspaceId: workspaceRef.current.id,
          });
        } else if (completedAiRepliesRef.current >= 3) {
          onFeedbackMilestone?.({
            triggerSource: 'ai_session',
            courseTitle: workspaceRef.current.title,
            workspaceId: workspaceRef.current.id,
          });
        }
      } catch (err) {
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
        const isAbort =
          controller.signal.aborted || (err instanceof Error && err.name === 'AbortError');
        const classified = classifyAppError(err, 'ApexStudy AI is experiencing high traffic right now. Please try again in a few seconds.');
        const errorMessage = classified.message;
        applyWorkspaceUpdate((latest) => ({
          ...latest,
          lastActivityLabel: 'Just now',
          updatedAt: new Date().toISOString(),
          messages: latest.messages.map((m) =>
            m.id === streamMsgId
              ? {
                  ...m,
                  markdown: accumulatedMarkdown,
                  streamingStatus: isAbort ? 'aborted' : 'error',
                  errorText: isAbort ? undefined : errorMessage,
                  requestId: attemptRequestId,
                  retryCount: attemptMeta?.retryCount ?? m.retryCount,
                  providerMeta: attemptMeta
                    ? { provider: attemptMeta.provider, model: attemptMeta.model }
                    : m.providerMeta,
                  loadingStage: undefined,
                }
              : m
          ),
        }));
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
          setIsStreaming(false);
        }
      }
    },
    [applyWorkspaceUpdate, easyMode, learningStyle, studentId, studyGoal]
  );

  // Trigger streamed targeted revision if routed here from Practice Exam AI Review
  useEffect(() => {
    if (!pendingRevisionPriorities || pendingRevisionPriorities.length === 0 || revisionConsumedRef.current) {
      return;
    }
    revisionConsumedRef.current = true;
    const latest = workspaceRef.current;
    const topic = latest.topics[latest.currentTopicIndex] || latest.topics[0];
    const recentHistory = latest.messages
      .slice(-8)
      .map((m) => ({ role: m.role, text: getMessageSummaryText(m) }))
      .filter((h) => h.text);

    onConsumePendingRevision?.();

    void runTutorStream({
      targetTopicIdx: latest.currentTopicIndex,
      request: {
        requestType: 'revision',
        courseTitle: latest.title,
        courseCode: latest.courseCode,
        institutionContext: latest.institutionContext,
        customInstructions: latest.customInstructions,
        examStyle: latest.examStyle,
        topicIndex: latest.currentTopicIndex + 1,
        totalTopics: latest.topics.length,
        topicTitle: topic?.title || latest.title,
        topicSummary: topic?.summary,
        outlineTitles: latest.topics.map((t) => t.title),
        checkQuestions: latest.pendingCheckQuestions,
        learningState: latest.learningState,
        materials: latest.materials,
        recentHistory,
        studentMessage: `Start targeted revision on: ${pendingRevisionPriorities.join(', ')}`,
        revisionPriorities: pendingRevisionPriorities,
      },
    });
  }, [pendingRevisionPriorities, onConsumePendingRevision, runTutorStream]);

  const handleConfirmOutlineAndStart = useCallback(() => {
    const latest = workspaceRef.current;
    const topic = latest.topics[0];
    if (!topic) return;
    const triggerMsg: ConversationMessage = {
      id: `msg-u-${Date.now()}`,
      role: 'user',
      kind: 'user_text',
      timestamp: new Date().toISOString(),
      topicId: topic.id,
      text: `Let's start Topic 1: ${topic.title}.`,
    };
    const recentHistory = latest.messages
      .slice(-8)
      .map((m) => ({ role: m.role, text: getMessageSummaryText(m) }))
      .filter((h) => h.text);

    void runTutorStream({
      userMessageToAppend: triggerMsg,
      targetTopicIdx: 0,
      request: {
        requestType: 'lesson',
        courseTitle: latest.title,
        courseCode: latest.courseCode,
        institutionContext: latest.institutionContext,
        customInstructions: latest.customInstructions,
        examStyle: latest.examStyle,
        topicIndex: 1,
        totalTopics: latest.topics.length,
        topicTitle: topic.title,
        topicSummary: topic.summary,
        outlineTitles: latest.topics.map((t) => t.title),
        learningState: latest.learningState,
        materials: latest.materials,
        recentHistory,
        studentMessage: triggerMsg.text || '',
      },
    });
  }, [runTutorStream]);

  const handleStartTopicLesson = useCallback(
    (topicIdx: number, explicitMode?: LessonActionMode) => {
      const latest = workspaceRef.current;
      const topic = latest.topics[topicIdx];
      if (!topic || isStreaming) return;
      setActiveDrawer('none');

      const hasTaughtTopic = latest.messages.some(
        (m) =>
          m.topicId === topic.id &&
          m.role === 'tutor' &&
          m.kind !== 'orientation' &&
          Boolean((m.text || '').trim() || m.lesson)
      );

      const resolvedMode: LessonActionMode =
        explicitMode === 'quiz' || explicitMode === 'restart'
          ? explicitMode
          : !hasTaughtTopic
            ? 'start'
            : explicitMode || (topic.status === 'not_started' ? 'start' : 'continue');

      const studentPromptByMode: Record<LessonActionMode, string> = {
        start: `Let's start Topic ${topicIdx + 1}: ${topic.title}.`,
        continue: `Let's continue Topic ${topicIdx + 1}: ${topic.title} from where we left off.`,
        quiz: `Quiz me on Topic ${topicIdx + 1}: ${topic.title}.`,
        restart: `Let's restart Topic ${topicIdx + 1}: ${topic.title} from the beginning.`,
      };

      const triggerMsg: ConversationMessage = {
        id: `msg-u-${Date.now()}`,
        role: 'user',
        kind: 'user_text',
        timestamp: new Date().toISOString(),
        topicId: topic.id,
        text: studentPromptByMode[resolvedMode],
      };
      const recentHistory = latest.messages
        .slice(-10)
        .map((m) => ({ role: m.role, text: getMessageSummaryText(m) }))
        .filter((h) => h.text);

      void runTutorStream({
        userMessageToAppend: triggerMsg,
        targetTopicIdx: topicIdx,
        request: {
          requestType: 'lesson',
          lessonMode: resolvedMode,
          topicStatus: topic.status,
          courseTitle: latest.title,
          courseCode: latest.courseCode,
          institutionContext: latest.institutionContext,
          customInstructions: latest.customInstructions,
          examStyle: latest.examStyle,
          topicIndex: topicIdx + 1,
          totalTopics: latest.topics.length,
          topicTitle: topic.title,
          topicSummary: topic.summary,
          outlineTitles: latest.topics.map((t) => t.title),
          learningState: latest.learningState,
          materials: latest.materials,
          recentHistory,
          studentMessage: triggerMsg.text || '',
        },
      });
    },
    [isStreaming, runTutorStream]
  );

  const handleRequestHint = useCallback(() => {
    const latest = workspaceRef.current;
    const topic = latest.topics[latest.currentTopicIndex] || latest.topics[0];
    if (!topic || isStreaming) return;
    const recentHistory = latest.messages
      .slice(-8)
      .map((m) => ({ role: m.role, text: getMessageSummaryText(m) }))
      .filter((h) => h.text);

    void runTutorStream({
      targetTopicIdx: latest.currentTopicIndex,
      request: {
        requestType: 'hint',
        courseTitle: latest.title,
        courseCode: latest.courseCode,
        institutionContext: latest.institutionContext,
        customInstructions: latest.customInstructions,
        examStyle: latest.examStyle,
        topicIndex: latest.currentTopicIndex + 1,
        totalTopics: latest.topics.length,
        topicTitle: topic.title,
        topicSummary: topic.summary,
        outlineTitles: latest.topics.map((t) => t.title),
        checkQuestions: latest.pendingCheckQuestions,
        learningState: latest.learningState,
        materials: latest.materials,
        recentHistory,
        studentMessage: 'Can I have a hint?',
      },
    });
  }, [isStreaming, runTutorStream]);

  const sendStudentPrompt = useCallback(
    (textToSend: string, imageOverride?: typeof attachedImage) => {
      const latest = workspaceRef.current;
      const topic = latest.topics[latest.currentTopicIndex] || latest.topics[0];
      if ((!textToSend && !imageOverride) || isStreaming || !topic) return;

      const userMsg: ConversationMessage = {
        id: `msg-u-${Date.now()}`,
        role: 'user',
        kind: 'user_text',
        timestamp: new Date().toISOString(),
        topicId: topic.id,
        text: textToSend || 'Uploaded handwritten solution for review.',
        attachedImageName: imageOverride?.name,
        attachedImageUrl: imageOverride?.previewUrl,
      };

      const recentHistory = [...latest.messages, userMsg]
        .slice(-10)
        .map((m) => ({ role: m.role, text: getMessageSummaryText(m) }))
        .filter((h) => h.text);

      void runTutorStream({
        userMessageToAppend: userMsg,
        targetTopicIdx: latest.currentTopicIndex,
        request: {
          requestType: 'chat',
          courseTitle: latest.title,
          courseCode: latest.courseCode,
          institutionContext: latest.institutionContext,
          customInstructions: latest.customInstructions,
          examStyle: latest.examStyle,
          topicIndex: latest.currentTopicIndex + 1,
          totalTopics: latest.topics.length,
          topicTitle: topic.title,
          topicSummary: topic.summary,
          outlineTitles: latest.topics.map((t) => t.title),
          checkQuestions: latest.pendingCheckQuestions,
          learningState: latest.learningState,
          materials: latest.materials,
          recentHistory,
          studentMessage: userMsg.text || '',
          imageBase64: imageOverride?.base64,
          imageMimeType: imageOverride?.mimeType,
        },
      });
    },
    [isStreaming, runTutorStream]
  );

  const handleSubmitMessage = (e: FormEvent) => {
    e.preventDefault();
    const text = composerText.trim();
    if ((!text && !attachedImage) || isStreaming || !currentTopic) return;
    const currentImage = attachedImage;
    setComposerText('');
    setAttachedImage(null);
    sendStudentPrompt(text, currentImage);
  };

  const buildFallbackStreamRequest = useCallback(
    (msgId: string): StreamTutorRequest | null => {
      const latest = workspaceRef.current;
      const msgIdx = latest.messages.findIndex((m) => m.id === msgId);
      const priorUserMsg =
        msgIdx > 0 ? [...latest.messages.slice(0, msgIdx)].reverse().find((m) => m.role === 'user') : undefined;
      const topic = latest.topics[latest.currentTopicIndex] || latest.topics[0];
      if (!topic) return null;
      return {
        requestType: 'chat',
        courseTitle: latest.title,
        courseCode: latest.courseCode,
        institutionContext: latest.institutionContext,
        customInstructions: latest.customInstructions,
        examStyle: latest.examStyle,
        topicIndex: latest.currentTopicIndex + 1,
        totalTopics: latest.topics.length,
        topicTitle: topic.title,
        topicSummary: topic.summary,
        outlineTitles: latest.topics.map((t) => t.title),
        checkQuestions: latest.pendingCheckQuestions,
        learningState: latest.learningState,
        materials: latest.materials,
        recentHistory: latest.messages
          .slice(0, Math.max(0, msgIdx))
          .slice(-10)
          .map((m) => ({ role: m.role, text: getMessageSummaryText(m) }))
          .filter((h) => h.text),
        studentMessage: priorUserMsg?.text || `Please explain ${topic.title}.`,
      };
    },
    []
  );

  const handleContinueMessage = useCallback(
    (msgId: string) => {
      if (isStreaming) return;
      const latest = workspaceRef.current;
      const savedReq = lastStreamArgsRef.current.get(msgId) || buildFallbackStreamRequest(msgId);
      if (!savedReq) return;
      void runTutorStream({
        existingStreamMsgId: msgId,
        continuationMode: 'continue',
        targetTopicIdx: latest.currentTopicIndex,
        request: savedReq,
      });
    },
    [buildFallbackStreamRequest, isStreaming, runTutorStream]
  );

  const handleRetryMessage = useCallback(
    (msgId: string) => {
      if (isStreaming) return;
      const latest = workspaceRef.current;
      const savedReq = lastStreamArgsRef.current.get(msgId) || buildFallbackStreamRequest(msgId);
      if (!savedReq) return;
      void runTutorStream({
        existingStreamMsgId: msgId,
        continuationMode: 'fresh',
        targetTopicIdx: latest.currentTopicIndex,
        request: savedReq,
      });
    },
    [buildFallbackStreamRequest, isStreaming, runTutorStream]
  );

  const handleStopGeneration = () => {
    abortControllerRef.current?.abort();
  };

  const handleEditAndResendUserMessage = useCallback(
    (msgId: string, newText: string) => {
      abortControllerRef.current?.abort();
      const latest = workspaceRef.current;
      const targetIdx = latest.messages.findIndex((m) => m.id === msgId);
      if (targetIdx < 0) return;

      const targetMsg = latest.messages[targetIdx];
      const truncatedBefore = latest.messages.slice(0, targetIdx);
      const updatedUserMsg: ConversationMessage = {
        ...targetMsg,
        text: newText,
        editedAt: new Date().toISOString(),
        timestamp: new Date().toISOString(),
      };

      const topicIdx = Math.max(
        0,
        targetMsg.topicId
          ? latest.topics.findIndex((t) => t.id === targetMsg.topicId)
          : latest.currentTopicIndex
      );
      const topic = latest.topics[topicIdx] || latest.topics[0];
      if (!topic) return;

      const nextMessages = [...truncatedBefore, updatedUserMsg];
      applyWorkspaceUpdate((curr) => ({
        ...curr,
        messages: nextMessages,
        pendingCheckQuestions: [],
        lastActivityLabel: 'Just now',
        updatedAt: new Date().toISOString(),
      }));

      const recentHistory = nextMessages
        .slice(-10)
        .map((m) => ({ role: m.role, text: getMessageSummaryText(m) }))
        .filter((h) => h.text);

      void runTutorStream({
        targetTopicIdx: topicIdx,
        request: {
          requestType: 'chat',
          courseTitle: latest.title,
          courseCode: latest.courseCode,
          institutionContext: latest.institutionContext,
          customInstructions: latest.customInstructions,
          examStyle: latest.examStyle,
          topicIndex: topicIdx + 1,
          totalTopics: latest.topics.length,
          topicTitle: topic.title,
          topicSummary: topic.summary,
          outlineTitles: latest.topics.map((t) => t.title),
          checkQuestions: [],
          learningState: latest.learningState,
          materials: latest.materials,
          recentHistory,
          studentMessage: newText,
          imageBase64: undefined,
          imageMimeType: undefined,
        },
      });
    },
    [applyWorkspaceUpdate, runTutorStream]
  );

  const handleReportMessage = useCallback(
    (msgId: string, reason: string) => {
      applyWorkspaceUpdate((latest) => ({
        ...latest,
        messages: latest.messages.map((m) =>
          m.id === msgId ? { ...m, reported: true, reportReason: reason } : m
        ),
      }));
    },
    [applyWorkspaceUpdate]
  );

  const handleClearChatFresh = useCallback(() => {
    abortControllerRef.current?.abort();
    setConfirmClearChat(false);
    setAiError(null);
    setComposerText('');
    setAttachedImage(null);
    setActiveDrawer('none');

    applyWorkspaceUpdate((latest) => {
      const existingOrientation = latest.messages.find((m) => m.kind === 'orientation');
      const freshOpener: ConversationMessage = existingOrientation || {
        id: `msg-orient-${Date.now()}`,
        role: 'tutor',
        kind: 'orientation',
        timestamp: new Date().toISOString(),
        text: `Welcome back to ${latest.title}. We can start fresh from Topic 1 or jump to any question you'd like to explore.`,
      };
      const resetTopics = latest.topics.map((t) => ({
        ...t,
        status: 'not_started' as const,
        currentPartIndex: 0,
        completedParts: [],
        masteryPercent: undefined,
      }));
      return {
        ...latest,
        currentTopicIndex: 0,
        pendingCheckQuestions: [],
        topics: resetTopics,
        learningState: {
          conceptsTaught: [],
          demonstratedUnderstanding: [],
          misconceptions: [],
          conceptsRequiringRevision: [],
          sessionCount: (latest.learningState?.sessionCount || 1) + 1,
          lastUpdatedAt: new Date().toISOString(),
        },
        statusBadge: latest.outlineConfirmed
          ? latest.sourceType === 'prepared'
            ? 'Prepared course'
            : 'Personal notes'
          : 'Outline ready',
        summaryPreview: 'Fresh conversation ready.',
        lastActivityLabel: 'Just now',
        updatedAt: new Date().toISOString(),
        messages: [freshOpener],
      };
    });
  }, [applyWorkspaceUpdate]);

  const handleImagePick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setAiError(null);
    try {
      const prepared = await prepareImageUpload(file);
      setAttachedImage({
        name: prepared.name,
        base64: prepared.base64,
        mimeType: prepared.mimeType,
        previewUrl: prepared.dataUrl,
        sizeLabel: prepared.sizeLabel,
      });
    } catch (err) {
      setAiError(classifyAppError(err, 'Could not prepare this image. Try PNG or JPG.'));
    }
  };

  const handleMaterialUploadInDrawer = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setMaterialDrawerError(null);

    if (!isSupportedMaterialFile(file)) {
      setMaterialDrawerError({
        kind: 'upload_error',
        title: 'Unsupported file type',
        message: 'Upload PDF, DOCX, PPTX, TXT, MD, or clear photos (PNG, JPG, WEBP).',
        showUpgradeCta: false,
        upgradeLabel: 'Upgrade Plan',
        canRetry: false,
      });
      e.target.value = '';
      return;
    }

    const maxBytes = Math.max(5, maxUploadSizeMb) * 1024 * 1024;
    if (file.size > maxBytes) {
      const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
      setMaterialDrawerError({
        kind: 'plan_limit',
        title: `File exceeds your ${planName} limit (${maxUploadSizeMb} MB)`,
        message: `"${file.name}" is ${sizeMb} MB. Upgrade to Pro (70 MB) or Plus (175 MB) to upload larger course files.`,
        showUpgradeCta: maxUploadSizeMb < 175,
        upgradeLabel: 'Upgrade Plan',
        canRetry: false,
        code: 'upload_limit_exceeded',
      });
      e.target.value = '';
      return;
    }

    const matId = `mat-${Date.now()}`;
    const pending = {
      id: matId,
      filename: file.name,
      mimeType: file.type || 'application/octet-stream',
      sizeBytes: file.size,
      role: 'notes' as const,
      status: 'processing' as const,
      label: 'Reading file in browser...',
    };
    applyWorkspaceUpdate((latest) => ({
      ...latest,
      materials: [...latest.materials, pending],
    }));
    try {
      const prepared = await prepareMaterialForUpload(file, (progressText) => {
        applyWorkspaceUpdate((latest) => ({
          ...latest,
          materials: latest.materials.map((m) =>
            m.id === matId && m.status === 'processing' ? { ...m, label: progressText } : m
          ),
        }));
      });

      const res = await extractMaterialApi({
        filename: prepared.filename,
        mimeType: prepared.mimeType,
        textContent: prepared.textContent,
        base64Data: prepared.base64Data,
        fileRole: 'notes',
        originalFileSizeBytes: prepared.originalFileSizeBytes,
        clientExtracted: prepared.clientExtracted,
        pageCount: prepared.pageCount,
        scannedSampleImages: prepared.scannedSampleImages,
      });
      applyWorkspaceUpdate((latest) => ({
        ...latest,
        materials: latest.materials.map((m) => (m.id === matId ? { ...pending, ...res } : m)),
      }));
      if (res.status === 'failed') {
        setMaterialDrawerError(classifyAppError(res.errorMessage || res.label));
      }
    } catch (err) {
      const classified = classifyAppError(err, 'Failed to extract uploaded file.');
      setMaterialDrawerError(classified);
      applyWorkspaceUpdate((latest) => ({
        ...latest,
        materials: latest.materials.map((m) =>
          m.id === matId
            ? {
                ...pending,
                status: 'failed',
                label: classified.title,
                errorMessage: classified.message,
              }
            : m
        ),
      }));
    }
    e.target.value = '';
  };

  const latestTutorMsgId = useMemo(() => {
    for (let i = workspace.messages.length - 1; i >= 0; i--) {
      if (workspace.messages[i].role === 'tutor') return workspace.messages[i].id;
    }
    return null;
  }, [workspace.messages]);

  const handleRefreshOutlineWithAI = useCallback(async () => {
    if (isRefreshingOutline || isStreaming) return;
    const latest = workspaceRef.current;
    setOutlineRefreshError('');
    setIsRefreshingOutline(true);
    try {
      const res = await generateOutlineApi({
        workspaceName: latest.title,
        courseCode: latest.courseCode,
        institutionContext: latest.institutionContext,
        materials: latest.materials,
      });
      if (!res.topics || res.topics.length === 0) {
        setOutlineRefreshError('No topics were returned from your materials.');
        return;
      }
      applyWorkspaceUpdate((cur) => {
        const previousByTitle = new Map(
          cur.topics.map((t) => [t.title.trim().toLowerCase(), t])
        );
        const rebuiltTopics = res.topics.map((t, idx) => {
          const prev = previousByTitle.get(t.title.trim().toLowerCase());
          return {
            id: prev?.id || `topic-ai-${Date.now()}-${idx}`,
            order: idx + 1,
            title: t.title,
            summary: t.summary,
            parts: Array.isArray(t.parts) && t.parts.length > 0 ? t.parts : prev?.parts,
            currentPartIndex: prev?.currentPartIndex,
            sourceRef: t.sourceRef,
            status: prev?.status || ('not_started' as const),
            masteryPercent: prev?.masteryPercent,
          };
        });
        return {
          ...cur,
          outlineOrigin: res.origin,
          topics: rebuiltTopics,
          currentTopicIndex: Math.min(cur.currentTopicIndex, Math.max(0, rebuiltTopics.length - 1)),
          summaryPreview: `Outline updated (${rebuiltTopics.length} topics from notes & past questions).`,
          lastActivityLabel: 'Just now',
          updatedAt: new Date().toISOString(),
        };
      });
    } catch (err) {
      setOutlineRefreshError(err instanceof Error ? err.message : 'Unable to refresh outline.');
    } finally {
      setIsRefreshingOutline(false);
    }
  }, [applyWorkspaceUpdate, isRefreshingOutline, isStreaming]);

  const handleOpenOutlineDrawer = useCallback(() => setActiveDrawer('outline'), []);
  const handleOpenVideoDrawer = useCallback(() => setActiveDrawer('videos'), []);
  const handleSimplifyLesson = useCallback(
    (topicTitle?: string) => {
      setShowEasyModeOffer(false);
      const target = topicTitle || currentTopic?.title || workspaceRef.current.title;
      sendStudentPrompt(
        `I'm feeling tired and stressed right now. Give me a super simple 30-second gist of "${target}" using one everyday Nigerian analogy, 3 ultra-short bullet takeaways, and zero heavy jargon.`
      );
    },
    [currentTopic?.title, sendStudentPrompt]
  );

  const handleToggleEasyMode = useCallback(() => {
    setEasyMode((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('apexstudy_easy_mode', next ? '1' : '0');
      } catch {
        // ignore storage restrictions
      }
      if (next && hasLessonStarted) {
        setShowEasyModeOffer(true);
      } else {
        setShowEasyModeOffer(false);
      }
      return next;
    });
  }, [hasLessonStarted]);

  return (
    <div className="min-h-screen flex flex-col bg-light-surface dark:bg-dark-surface">
      {/* Discreet Top Header with Course & Grounding Context */}
      <header className="sticky top-0 z-30 pt-[env(safe-area-inset-top)] bg-white/92 dark:bg-black/92 backdrop-blur-md border-b border-light-outline-variant/85 dark:border-dark-outline-variant/85">
        <div className="max-w-6xl mx-auto px-3 md:px-6 h-14 md:h-16 flex items-center justify-between gap-2 md:gap-4">
          <div className="flex items-center gap-1.5 md:gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to study spaces"
              className="inline-flex items-center justify-center w-10 h-10 rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant transition-colors duration-state-change ease-state-change hover:bg-light-surface-container dark:hover:bg-dark-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary shrink-0"
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                arrow_back
              </span>
            </button>

            <div className="flex items-center gap-2 min-w-0 flex-1">
              {isEditingTitle ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (titleDraft.trim()) {
                      applyWorkspaceUpdate((latest) => ({ ...latest, title: titleDraft.trim() }));
                    }
                    setIsEditingTitle(false);
                  }}
                  className="flex items-center gap-1.5 min-w-0 flex-1"
                >
                  <input
                    type="text"
                    value={titleDraft}
                    onChange={(e) => setTitleDraft(e.target.value)}
                    autoFocus
                    className="w-full max-w-[180px] sm:max-w-xs rounded-sm border border-light-primary bg-light-surface-container-lowest dark:bg-dark-surface-container px-2.5 py-1 font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface focus:outline-none"
                  />
                  <button type="submit" className="font-label text-label-md text-light-primary px-2 py-1 shrink-0">
                    Save
                  </button>
                </form>
              ) : (
                <div className="min-w-0 flex flex-col">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <h1 className="font-headline text-[15px] md:text-headline-sm text-light-on-surface dark:text-dark-on-surface truncate leading-tight">
                      {workspace.title}
                    </h1>
                    <button
                      type="button"
                      onClick={() => setIsEditingTitle(true)}
                      aria-label="Rename study space"
                      className="hidden lg:inline-flex items-center justify-center w-6 h-6 rounded-full text-light-outline transition-colors duration-state-change ease-state-change hover:bg-light-surface-container hover:text-light-on-surface shrink-0"
                    >
                      <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                        edit
                      </span>
                    </button>
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] font-body text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                    {workspace.courseCode && (
                      <span className="font-mono font-semibold text-light-primary dark:text-dark-primary shrink-0">
                        {workspace.courseCode}
                      </span>
                    )}
                    {workspace.institutionContext && (
                      <>
                        {workspace.courseCode && <span aria-hidden="true">·</span>}
                        <span className="truncate">{workspace.institutionContext}</span>
                      </>
                    )}
                    {workspace.materials.length > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 shrink-0 tabular-nums">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400" aria-hidden="true" />
                          {workspace.materials.filter((m) => m.status === 'extracted').length || workspace.materials.length}{' '}
                          {workspace.materials.length === 1 ? 'note' : 'notes'} grounded
                        </span>
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          <nav aria-label="Study Space tools" className="flex items-center shrink-0">
            {/* Desktop Tool Controls (>= 1024px) */}
            <div className="hidden lg:flex items-center gap-1.5 xl:gap-2">
              <button
                type="button"
                role="switch"
                aria-checked={easyMode}
                onClick={handleToggleEasyMode}
                title={easyMode ? 'Easy Mode is On — simpler language & analogies' : 'Turn on Easy Mode for simpler, jargon-free explanations'}
                className={`inline-flex items-center justify-center gap-1.5 rounded-full border px-3 xl:px-3.5 py-1.5 font-label text-label-md transition-colors duration-state-change ease-state-change whitespace-nowrap shrink-0 ${
                  easyMode
                    ? 'border-amber-600/45 dark:border-amber-400/50 bg-amber-500/12 dark:bg-amber-400/15 text-amber-900 dark:text-amber-200'
                    : 'border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface'
                }`}
              >
                <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                  lightbulb
                </span>
                <span>{easyMode ? 'Easy: On' : 'Easy Mode'}</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveDrawer((d) => (d === 'outline' ? 'none' : 'outline'))}
                className="inline-flex items-center justify-center gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-3.5 py-1.5 font-label text-label-md xl:text-label-lg transition-colors duration-state-change ease-state-change hover:bg-light-surface-container-low whitespace-nowrap"
              >
                <span className="material-symbols-outlined text-[18px] text-light-on-surface-variant" aria-hidden="true">
                  list_alt
                </span>
                <span>Outline</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveDrawer((d) => (d === 'materials' ? 'none' : 'materials'))}
                className="inline-flex items-center justify-center gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-3.5 py-1.5 font-label text-label-md xl:text-label-lg transition-colors duration-state-change ease-state-change hover:bg-light-surface-container-low whitespace-nowrap"
              >
                <span className="material-symbols-outlined text-[18px] text-light-on-surface-variant" aria-hidden="true">
                  folder_open
                </span>
                <span>Materials</span>
                <span
                  role="status"
                  className="inline-flex items-center justify-center min-w-[20px] h-[20px] rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface px-1.5 font-label text-label-sm tabular-nums"
                >
                  {workspace.materials.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveDrawer((d) => (d === 'videos' ? 'none' : 'videos'))}
                className="inline-flex items-center justify-center gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-3.5 py-1.5 font-label text-label-md xl:text-label-lg transition-colors duration-state-change ease-state-change hover:bg-light-surface-container-low whitespace-nowrap"
              >
                <span className="material-symbols-outlined text-[18px] text-light-secondary dark:text-dark-secondary" aria-hidden="true">
                  smart_display
                </span>
                <span>Videos</span>
              </button>

              <button
                type="button"
                onClick={() => onOpenExamSetup()}
                className="inline-flex items-center justify-center gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-3.5 py-1.5 font-label text-label-md xl:text-label-lg transition-colors duration-state-change ease-state-change hover:bg-light-surface-container-low whitespace-nowrap"
              >
                <span className="material-symbols-outlined text-[18px] text-light-primary dark:text-dark-primary" aria-hidden="true">
                  quiz
                </span>
                <span>Practice Exam</span>
              </button>

              {hasLessonStarted && (
                <button
                  type="button"
                  onClick={() => setConfirmClearChat(true)}
                  aria-label="Clear chat and start fresh"
                  title="Clear chat and start fresh"
                  className="inline-flex items-center justify-center gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant px-2.5 xl:px-3.5 py-1.5 font-label text-label-md transition-colors duration-state-change ease-state-change hover:bg-light-surface-container-low hover:text-light-on-surface whitespace-nowrap"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    restart_alt
                  </span>
                  <span className="hidden xl:inline">Clear chat</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleToggleStudyGuide}
                aria-label={showStudyGuide ? 'Hide Study Space guide' : 'Show Study Space guide'}
                aria-pressed={showStudyGuide}
                title={showStudyGuide ? 'Hide Study Space guide' : 'How this Study Space works'}
                className={`inline-flex items-center justify-center w-9 h-9 rounded-full transition-colors duration-state-change ease-state-change ${
                  showStudyGuide
                    ? 'bg-light-primary/12 dark:bg-dark-primary/20 text-light-primary dark:text-dark-primary'
                    : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container'
                }`}
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  help
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveDrawer((d) => (d === 'settings' ? 'none' : 'settings'))}
                aria-label="Study Space settings"
                title="Study Space settings"
                className="inline-flex items-center justify-center w-9 h-9 rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant transition-colors duration-state-change ease-state-change hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  tune
                </span>
              </button>
            </div>

            {/* Mobile & Tablet Tool Strip (< 1024px) */}
            <div className="flex lg:hidden items-center gap-1 relative" ref={mobileMenuRef}>
              <button
                type="button"
                role="switch"
                aria-checked={easyMode}
                aria-label={easyMode ? 'Easy Mode is On. Tap to turn off' : 'Turn on Easy Mode'}
                onClick={() => {
                  setShowMobileMenu(false);
                  handleToggleEasyMode();
                }}
                className={`inline-flex items-center justify-center gap-1 rounded-full border px-2.5 sm:px-3 h-8 sm:h-9 font-label text-[11.5px] sm:text-label-md transition-colors whitespace-nowrap shrink-0 ${
                  easyMode
                    ? 'border-amber-600/45 dark:border-amber-400/50 bg-amber-500/12 dark:bg-amber-400/15 text-amber-900 dark:text-amber-200 font-semibold'
                    : 'border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant'
                }`}
              >
                <span className="material-symbols-outlined text-[15px] sm:text-[16px]" aria-hidden="true">
                  lightbulb
                </span>
                <span>{easyMode ? 'Easy On' : 'Easy'}</span>
              </button>

              {/* Outline visible directly on tablets (>= 640px); tucked into More menu on narrow phones so the course title never crushes */}
              <button
                type="button"
                aria-label="View outline"
                onClick={() => {
                  setShowMobileMenu(false);
                  setActiveDrawer((d) => (d === 'outline' ? 'none' : 'outline'));
                }}
                className="hidden sm:inline-flex items-center justify-center gap-1.5 rounded-full md:border md:border-light-outline-variant md:dark:border-dark-outline-variant md:bg-light-surface-container-lowest md:dark:bg-dark-surface-container w-9 h-9 md:w-auto md:px-3 text-light-on-surface-variant md:text-light-on-surface dark:text-dark-on-surface-variant md:dark:text-dark-on-surface font-label text-label-md transition-colors duration-state-change ease-state-change hover:bg-light-surface-container dark:hover:bg-dark-surface-container whitespace-nowrap"
              >
                <span className="material-symbols-outlined text-[19px]" aria-hidden="true">
                  list_alt
                </span>
                <span className="hidden md:inline">Outline</span>
              </button>

              <button
                type="button"
                aria-label="Watch topic videos"
                onClick={() => {
                  setShowMobileMenu(false);
                  setActiveDrawer((d) => (d === 'videos' ? 'none' : 'videos'));
                }}
                className="inline-flex items-center justify-center gap-1.5 rounded-full md:border md:border-light-outline-variant md:dark:border-dark-outline-variant md:bg-light-surface-container-lowest md:dark:bg-dark-surface-container w-9 h-9 md:w-auto md:px-3 text-light-secondary dark:text-dark-secondary font-label text-label-md transition-colors duration-state-change ease-state-change hover:bg-light-surface-container dark:hover:bg-dark-surface-container whitespace-nowrap"
              >
                <span className="material-symbols-outlined text-[20px] md:text-[18px]" aria-hidden="true">
                  smart_display
                </span>
                <span className="hidden md:inline text-light-on-surface dark:text-dark-on-surface">Videos</span>
              </button>

              {onOpenFlashcards && (
                <button
                  type="button"
                  aria-label="Open Smart Flashcards"
                  onClick={() => {
                    setShowMobileMenu(false);
                    onOpenFlashcards();
                  }}
                  className="relative inline-flex items-center justify-center gap-1.5 rounded-full md:border md:border-light-outline-variant md:dark:border-dark-outline-variant md:bg-light-surface-container-lowest md:dark:bg-dark-surface-container w-9 h-9 md:w-auto md:px-3 text-amber-600 dark:text-amber-400 font-label text-label-md transition-colors duration-state-change ease-state-change hover:bg-light-surface-container dark:hover:bg-dark-surface-container whitespace-nowrap"
                >
                  <span className="material-symbols-outlined text-[20px] md:text-[18px]" aria-hidden="true">
                    style
                  </span>
                  <span className="hidden md:inline text-light-on-surface dark:text-dark-on-surface">
                    Cards
                  </span>
                  {flashcardStats.dueCount > 0 && (
                    <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-amber-500 text-white font-mono text-[10px] font-bold tabular-nums">
                      {flashcardStats.dueCount > 9 ? '9+' : flashcardStats.dueCount}
                    </span>
                  )}
                </button>
              )}

              {onShareWorkspace && (
                <button
                  type="button"
                  aria-label="Share course with classmates"
                  title="Share course outline & flashcards with classmates"
                  onClick={() => {
                    setShowMobileMenu(false);
                    onShareWorkspace();
                  }}
                  className="hidden sm:inline-flex items-center justify-center gap-1.5 rounded-full md:border md:border-light-outline-variant md:dark:border-dark-outline-variant md:bg-light-surface-container-lowest md:dark:bg-dark-surface-container w-9 h-9 md:w-auto md:px-3 text-light-on-surface-variant md:text-light-on-surface dark:text-dark-on-surface-variant md:dark:text-dark-on-surface font-label text-label-md transition-colors duration-state-change ease-state-change hover:bg-light-surface-container dark:hover:bg-dark-surface-container whitespace-nowrap"
                >
                  <span className="material-symbols-outlined text-[19px]" aria-hidden="true">
                    share
                  </span>
                  <span className="hidden lg:inline">Share</span>
                </button>
              )}

              <button
                type="button"
                aria-label="Practice Exam"
                onClick={() => {
                  setShowMobileMenu(false);
                  onOpenExamSetup();
                }}
                className="inline-flex items-center justify-center gap-1.5 rounded-full md:border md:border-light-outline-variant md:dark:border-dark-outline-variant md:bg-light-surface-container-lowest md:dark:bg-dark-surface-container w-9 h-9 md:w-auto md:px-3 text-light-primary dark:text-dark-primary font-label text-label-md transition-colors duration-state-change ease-state-change hover:bg-light-surface-container dark:hover:bg-dark-surface-container whitespace-nowrap"
              >
                <span className="material-symbols-outlined text-[20px] md:text-[18px]" aria-hidden="true">
                  quiz
                </span>
                <span className="hidden md:inline text-light-on-surface dark:text-dark-on-surface">Exam</span>
              </button>

              <button
                type="button"
                aria-label={showStudyGuide ? 'Hide Study Space guide' : 'Show Study Space guide'}
                aria-pressed={showStudyGuide}
                onClick={() => {
                  setShowMobileMenu(false);
                  handleToggleStudyGuide();
                }}
                className={`hidden sm:inline-flex items-center justify-center w-9 h-9 rounded-full transition-colors duration-state-change ease-state-change ${
                  showStudyGuide
                    ? 'bg-light-primary/12 dark:bg-dark-primary/20 text-light-primary dark:text-dark-primary'
                    : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container'
                }`}
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  help
                </span>
              </button>

              <button
                type="button"
                aria-label="More study space tools and settings"
                aria-expanded={showMobileMenu}
                onClick={() => setShowMobileMenu((open) => !open)}
                className="inline-flex items-center justify-center w-9 h-9 rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant transition-colors duration-state-change ease-state-change hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  more_vert
                </span>
              </button>

              {showMobileMenu && (
                <div
                  role="menu"
                  aria-label="More study space options"
                  className="absolute right-0 top-12 z-40 w-60 max-w-[calc(100vw-1rem)] rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant shadow-lg py-1.5 flex flex-col"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowMobileMenu(false);
                      setActiveDrawer('outline');
                    }}
                    className="sm:hidden px-4 py-2.5 text-left flex items-center gap-2.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container"
                  >
                    <span className="material-symbols-outlined text-[18px] text-light-on-surface-variant" aria-hidden="true">
                      list_alt
                    </span>
                    <span>Course outline</span>
                  </button>

                  {onShareWorkspace && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setShowMobileMenu(false);
                        onShareWorkspace();
                      }}
                      className="sm:hidden px-4 py-2.5 text-left flex items-center gap-2.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container"
                    >
                      <span className="material-symbols-outlined text-[18px] text-light-primary dark:text-dark-primary" aria-hidden="true">
                        share
                      </span>
                      <span>Share with classmates</span>
                    </button>
                  )}

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowMobileMenu(false);
                      setActiveDrawer('materials');
                    }}
                    className="px-4 py-2.5 text-left flex items-center justify-between gap-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container"
                  >
                    <span className="flex items-center gap-2.5">
                      <span className="material-symbols-outlined text-[18px] text-light-on-surface-variant" aria-hidden="true">
                        folder_open
                      </span>
                      <span>Materials</span>
                    </span>
                    <span className="rounded-full bg-light-surface-container dark:bg-dark-surface-container px-2 py-0.5 font-mono text-mono-sm tabular-nums">
                      {workspace.materials.length}
                    </span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowMobileMenu(false);
                      handleToggleStudyGuide();
                    }}
                    className="px-4 py-2.5 text-left flex items-center gap-2.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container"
                  >
                    <span className="material-symbols-outlined text-[18px] text-light-primary dark:text-dark-primary" aria-hidden="true">
                      help
                    </span>
                    <span>{showStudyGuide ? 'Hide Study Space guide' : 'Study Space guide'}</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowMobileMenu(false);
                      setActiveDrawer('settings');
                    }}
                    className="px-4 py-2.5 text-left flex items-center gap-2.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container"
                  >
                    <span className="material-symbols-outlined text-[18px] text-light-on-surface-variant" aria-hidden="true">
                      tune
                    </span>
                    <span>Study Space settings</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowMobileMenu(false);
                      setIsEditingTitle(true);
                    }}
                    className="px-4 py-2.5 text-left flex items-center gap-2.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container"
                  >
                    <span className="material-symbols-outlined text-[18px] text-light-on-surface-variant" aria-hidden="true">
                      edit
                    </span>
                    <span>Rename course</span>
                  </button>

                  {hasLessonStarted && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setShowMobileMenu(false);
                        setConfirmClearChat(true);
                      }}
                      className="px-4 py-2.5 text-left flex items-center gap-2.5 font-body text-body-md text-light-secondary dark:text-dark-secondary hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container border-t border-light-surface-container dark:border-dark-surface-container mt-1 pt-2.5"
                    >
                      <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                        restart_alt
                      </span>
                      <span>Clear chat &amp; start fresh</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </nav>
        </div>
      </header>

      {/* Slide-over Compact Secondary Drawers (Outline / Materials / Videos / Settings) */}
      {activeDrawer !== 'none' && (
        <div
          className="fixed inset-0 z-40 flex justify-end bg-black/30"
          onClick={(e) => {
            if (e.target === e.currentTarget) setActiveDrawer('none');
          }}
        >
          <div
            className={`w-full max-w-[94vw] ${
              activeDrawer === 'videos' ? 'sm:max-w-lg' : 'sm:max-w-md'
            } bg-light-surface-container-lowest dark:bg-dark-surface-container-low border-l border-light-outline-variant dark:border-dark-outline-variant h-full flex flex-col shadow-xl`}
          >
            <div className="px-4 sm:px-6 h-14 sm:h-16 border-b border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between shrink-0">
              <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                {activeDrawer === 'outline'
                  ? 'Course outline & progress'
                  : activeDrawer === 'materials'
                    ? 'Course materials'
                    : activeDrawer === 'videos'
                      ? 'Topic videos'
                      : 'Study Space settings'}
              </h2>
              <button
                type="button"
                onClick={() => setActiveDrawer('none')}
                aria-label="Close panel"
                className="inline-flex items-center justify-center w-11 h-11 -mr-2 rounded-full hover:bg-light-surface-container text-light-on-surface-variant"
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  close
                </span>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] flex flex-col gap-4">
              {activeDrawer === 'outline' && (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
                    <span className="font-label text-label-md text-light-on-surface-variant">
                      Origin:{' '}
                      {workspace.outlineOrigin === 'prepared'
                        ? 'Prepared course syllabus'
                        : workspace.outlineOrigin === 'provided'
                          ? 'Uploaded outline'
                          : 'AI analyzed from materials'}
                    </span>
                    <span className="font-mono text-mono-sm text-light-primary tabular-nums">
                      {workspace.topics.filter((t) => t.status === 'completed').length}/{workspace.topics.length} done
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-light-outline-variant/60 dark:border-dark-outline-variant/60">
                    <button
                      type="button"
                      disabled={isStreaming || isRefreshingOutline}
                      onClick={handleRefreshOutlineWithAI}
                      className="inline-flex items-center gap-1.5 min-h-[40px] text-left font-label text-label-md text-light-primary dark:text-dark-primary hover:underline disabled:opacity-50"
                    >
                      <span
                        className={`material-symbols-outlined text-[16px] ${isRefreshingOutline ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      >
                        {isRefreshingOutline ? 'progress_activity' : 'refresh'}
                      </span>
                      <span>
                        {isRefreshingOutline
                          ? 'Extracting full topics...'
                          : 'Rebuild topics from notes & past questions (AI)'}
                      </span>
                    </button>
                  </div>
                  {outlineRefreshError && (
                    <p role="alert" className="font-body text-body-sm text-light-error">
                      {outlineRefreshError}
                    </p>
                  )}
                  <ol className="flex flex-col gap-2.5">
                    {workspace.topics.map((topic, idx) => {
                      const isCurrent = idx === workspace.currentTopicIndex;
                      const isStarted = topic.status === 'in_progress' || topic.status === 'completed';
                      return (
                        <li
                          key={topic.id}
                          className={`rounded-DEFAULT border p-3.5 sm:p-4 flex flex-col gap-3 ${
                            isCurrent
                              ? 'border-2 border-light-primary bg-light-surface-container-low dark:bg-dark-surface-container'
                              : 'border-light-outline-variant bg-light-surface dark:bg-dark-surface-container-low'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex flex-col gap-1 min-w-0">
                              <div className="flex items-start gap-2">
                                <span className="font-mono text-mono-sm text-light-primary dark:text-dark-primary tabular-nums shrink-0 mt-0.5">
                                  {String(idx + 1).padStart(2, '0')}
                                </span>
                                <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface line-clamp-2">
                                  {topic.title}
                                </span>
                              </div>
                              <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                                {topic.status === 'completed'
                                  ? `Completed${topic.masteryPercent ? ` · ${topic.masteryPercent}% mastery` : ''}`
                                  : topic.status === 'in_progress'
                                    ? 'In progress'
                                    : 'Not started'}
                              </span>
                            </div>

                            {!isStarted && (
                              <button
                                type="button"
                                disabled={isStreaming}
                                onClick={() => handleStartTopicLesson(idx, 'start')}
                                className="min-h-[40px] rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container px-3.5 py-1.5 font-label text-label-md text-light-primary dark:text-dark-primary hover:bg-light-surface-container shrink-0 disabled:opacity-50"
                              >
                                Start
                              </button>
                            )}
                          </div>

                          {isStarted && (
                            <div className="flex flex-wrap items-center gap-2 pt-0.5">
                              <button
                                type="button"
                                disabled={isStreaming}
                                onClick={() => handleStartTopicLesson(idx, 'continue')}
                                className="min-h-[38px] inline-flex items-center gap-1 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-3.5 py-1 font-label text-label-sm hover:opacity-95 disabled:opacity-50"
                              >
                                <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                                  play_arrow
                                </span>
                                <span>{topic.status === 'completed' ? 'Go deeper' : 'Continue'}</span>
                              </button>
                              <button
                                type="button"
                                disabled={isStreaming}
                                onClick={() => handleStartTopicLesson(idx, 'quiz')}
                                className="min-h-[38px] inline-flex items-center gap-1 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container px-3.5 py-1 font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container disabled:opacity-50"
                              >
                                <span className="material-symbols-outlined text-[15px] text-light-secondary dark:text-dark-secondary" aria-hidden="true">
                                  quiz
                                </span>
                                <span>Quiz me</span>
                              </button>
                              <button
                                type="button"
                                disabled={isStreaming}
                                onClick={() => handleStartTopicLesson(idx, 'restart')}
                                className="min-h-[38px] inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-primary dark:hover:text-dark-primary disabled:opacity-50"
                              >
                                <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                                  restart_alt
                                </span>
                                <span>Restart</span>
                              </button>
                            </div>
                          )}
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
                      PDF, DOCX, PPTX, TXT, or photos (up to {maxUploadSizeMb} MB on {planName}).
                    </p>
                    <input
                      ref={materialInputRef}
                      type="file"
                      accept=".pdf,.docx,.pptx,.txt,.md,.csv,.png,.jpg,.jpeg,.webp"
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
                  {materialDrawerError && (
                    <SmartErrorBanner
                      error={materialDrawerError}
                      onOpenUpgrade={onOpenUpgrade}
                      onDismiss={() => setMaterialDrawerError(null)}
                      compact
                    />
                  )}
                  <div className="flex flex-col gap-2.5">
                    {workspace.materials.length === 0 ? (
                      <p className="font-body text-body-sm text-light-on-surface-variant py-6 text-center">
                        No personal files uploaded yet; lessons use the ready-made course content.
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

              {activeDrawer === 'videos' && (
                <TopicVideoPanel
                  courseCode={workspace.courseCode}
                  courseTitle={workspace.title}
                  topicTitle={currentTopic?.title}
                  subTopicTitle={activeSubTopicTitle}
                  onConnectToNotes={(videoTitle, subTopic) => {
                    setActiveDrawer('none');
                    if (isStreaming) return;
                    sendStudentPrompt(
                      `I just watched "${videoTitle}" on "${subTopic}". Connect this directly to my course notes and highlight the key exam points I must remember.`
                    );
                  }}
                  onTestMeOnThis={(subTopic) => {
                    setActiveDrawer('none');
                    onOpenExamSetup({
                      mode: 'quiz',
                      topicId: currentTopic?.id,
                      subTopicTitle: subTopic,
                    });
                  }}
                />
              )}

              {activeDrawer === 'settings' && (
                <div className="flex flex-col gap-5">
                  {onChangeLearningStyle && (
                    <div className="flex flex-col gap-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                          Tutor learning style
                        </span>
                        <span className="font-body text-body-sm text-light-primary dark:text-dark-primary">
                          Applies live
                        </span>
                      </div>
                      <div className="grid grid-cols-1 gap-2">
                        {LEARNING_STYLE_OPTIONS.map((opt) => {
                          const selected = learningStyle === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => onChangeLearningStyle(opt.id)}
                              className={`min-h-[44px] w-full text-left rounded-DEFAULT border px-3.5 py-2.5 flex items-start gap-3 transition-colors ${
                                selected
                                  ? 'border-light-primary dark:border-dark-primary bg-light-primary/[0.08] dark:bg-dark-primary/15'
                                  : 'border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface hover:border-light-primary/50'
                              }`}
                            >
                              <span
                                className={`material-symbols-outlined text-[19px] mt-0.5 shrink-0 ${
                                  selected
                                    ? 'text-light-primary dark:text-dark-primary'
                                    : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                                }`}
                                aria-hidden="true"
                              >
                                {opt.icon}
                              </span>
                              <div className="flex flex-col gap-0.5 min-w-0">
                                <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                                  {opt.title}
                                </span>
                                <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                                  {opt.description}
                                </span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <label className="flex flex-col gap-1.5">
                    <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                      Assessment &amp; exam style
                    </span>
                    <select
                      value={workspace.examStyle}
                      onChange={(e) =>
                        applyWorkspaceUpdate((latest) => ({
                          ...latest,
                          examStyle: e.target.value as AssessmentPreference,
                        }))
                      }
                      className="rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface px-3.5 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface"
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
                      onChange={(e) =>
                        applyWorkspaceUpdate((latest) => ({ ...latest, customInstructions: e.target.value }))
                      }
                      placeholder="e.g. Focus on intuition before derivations..."
                      className="rounded-DEFAULT border border-light-outline-variant bg-light-surface p-3 font-body text-body-md text-light-on-surface"
                    />
                  </label>

                  {workspace.examAttempts.length > 0 && (
                    <div className="rounded-DEFAULT bg-light-surface-container-low p-4 flex flex-col gap-1">
                      <span className="font-label text-label-md text-light-on-surface">Exam attempts recorded</span>
                      <span className="font-body text-body-sm text-light-on-surface-variant tabular-nums">
                        {workspace.examAttempts.length} attempt(s) saved in this study space.
                      </span>
                    </div>
                  )}

                  <div className="pt-3 border-t border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-2">
                    <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                      Conversation history
                    </span>
                    <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Clear current tutor messages and start fresh while keeping your uploaded notes and course outline.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveDrawer('none');
                        setConfirmClearChat(true);
                      }}
                      className="self-start inline-flex items-center gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-4 py-1.5 font-label text-label-md text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container"
                    >
                      <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                        restart_alt
                      </span>
                      <span>Clear chat &amp; start fresh</span>
                    </button>
                  </div>

                  {onDeleteWorkspace && (
                    <div className="pt-3 border-t border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-2">
                      <span className="font-label text-label-md text-light-error dark:text-red-400">
                        Delete study space
                      </span>
                      <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        Permanently remove this study space, its conversation history, and its uploaded files from your account.
                      </p>
                      {confirmDeleteSpace ? (
                        <div className="rounded-DEFAULT border border-light-error/30 bg-light-error-container/50 dark:bg-red-950/30 p-3 flex items-center justify-between gap-2">
                          <span className="font-body text-body-sm text-light-on-error-container dark:text-red-200">
                            Confirm delete?
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteSpace(false)}
                              className="rounded-full px-3 py-1 font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:bg-black/5"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteSpace(false);
                                setActiveDrawer('none');
                                onDeleteWorkspace(workspace.id);
                              }}
                              className="rounded-full bg-light-error text-light-on-error px-3.5 py-1 font-label text-label-sm hover:opacity-90"
                            >
                              Delete
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteSpace(true)}
                          className="self-start inline-flex items-center gap-1.5 rounded-full border border-light-error/40 px-4 py-1.5 font-label text-label-md text-light-error dark:text-red-400 hover:bg-light-error-container/40"
                        >
                          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                            delete_outline
                          </span>
                          <span>Delete study space</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Single Continuous Learning Conversation */}
      <main className="flex-1 w-full max-w-[780px] mx-auto px-4 sm:px-6 pt-5 pb-44 md:pt-8 md:pb-48 flex flex-col gap-6 md:gap-10 min-w-0 overflow-x-hidden">
        {/* Top Context Banner */}
        {!hasLessonStarted && !workspace.outlineConfirmed ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-4 pb-3.5 md:pb-4 border-b border-light-outline-variant dark:border-dark-outline-variant">
            <div className="flex items-center gap-2 sm:gap-2.5">
              <span className="material-symbols-outlined text-[18px] text-light-secondary shrink-0" aria-hidden="true">
                list_alt
              </span>
              <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Confirm course outline · {workspace.topics.length} topics
              </span>
            </div>
            <span className="font-body text-body-sm text-light-on-surface-variant pl-6 sm:pl-0">
              {workspace.outlineOrigin === 'prepared' ? 'Prepared course' : 'Inferred proposal'}
            </span>
          </div>
        ) : !hasLessonStarted ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-4 pb-3.5 md:pb-4 border-b border-light-outline-variant dark:border-dark-outline-variant">
            <div className="flex items-center gap-2 sm:gap-2.5">
              <span className="material-symbols-outlined text-[18px] text-light-primary dark:text-dark-primary shrink-0" aria-hidden="true">
                check_circle
              </span>
              <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface tabular-nums">
                Outline confirmed · {workspace.topics.length} topics
              </span>
            </div>
            <span className="font-body text-body-sm text-light-on-surface-variant pl-6 sm:pl-0">
              {workspace.materials.length > 0 ? `${workspace.materials.length} sources ready` : 'Prepared course'} ·{' '}
              {workspace.examStyle === 'theory'
                ? 'Theory'
                : workspace.examStyle === 'objective'
                  ? 'Objective'
                  : 'Theory & Objective'}
            </span>
          </div>
        ) : (
          <div className="flex flex-col gap-3 pb-3.5 md:pb-4 border-b border-light-outline-variant dark:border-dark-outline-variant min-w-0">
            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-1.5 sm:gap-3 min-w-0">
              <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
                <span className="inline-block md:hidden w-2 h-2 rounded-full bg-accent shrink-0" aria-hidden="true" />
                <span className="hidden md:inline-block material-symbols-outlined text-[18px] text-light-primary dark:text-dark-primary shrink-0" aria-hidden="true">
                  menu_book
                </span>
                <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface tabular-nums truncate">
                  Topic {workspace.currentTopicIndex + 1} of {workspace.topics.length} · {currentTopic?.title}
                  {currentTopicParts.length > 0
                    ? ` · Part ${activePartIdx + 1} of ${currentTopicParts.length}`
                    : ''}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pl-4 md:pl-0">
                {onChangeLearningStyle && (
                  <button
                    type="button"
                    onClick={() => setActiveDrawer('settings')}
                    className="inline-flex items-center gap-1 font-label text-label-sm text-light-primary dark:text-dark-primary hover:underline"
                  >
                    <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                      tune
                    </span>
                    <span>{getLearningStyleLabel(learningStyle)}</span>
                  </button>
                )}
                <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate max-w-full">
                  {workspace.sourceType === 'prepared'
                    ? `Prepared course · ${workspace.courseCode}`
                    : workspace.materials.length > 0
                      ? `Grounded in ${workspace.materials[0].filename}${workspace.materials.length > 1 ? ` +${workspace.materials.length - 1} more` : ''}`
                      : 'General syllabus mode · Upload notes anytime'}
                </span>
              </div>
            </div>

            {/* 1. Part-by-Part Progress Bar (marks sub-topics as 'Learnt' & syncs with Quiz Generator) */}
            {currentTopic && (() => {
              const displayParts =
                currentTopicParts.length > 0 ? currentTopicParts : [currentTopic.title];
              const totalCount = displayParts.length;
              const learntCount = displayParts.filter((_, idx) => currentTopicLearntSet.has(idx)).length;
              const progressPct = totalCount > 0 ? Math.round((learntCount / totalCount) * 100) : 0;

              const togglePartLearnt = (partIdx: number) => {
                applyWorkspaceUpdate((latest) => {
                  const targetIdx = latest.currentTopicIndex;
                  const updatedTopics = latest.topics.map((t, idx) => {
                    if (idx !== targetIdx) return t;
                    const partsTotal = Array.isArray(t.parts) && t.parts.length > 0 ? t.parts.length : 1;
                    const nextSet = new Set<number>(Array.isArray(t.completedParts) ? t.completedParts : []);
                    if (t.status === 'completed') {
                      for (let i = 0; i < partsTotal; i++) nextSet.add(i);
                    } else if (typeof t.currentPartIndex === 'number' && t.currentPartIndex > 0) {
                      for (let i = 0; i < t.currentPartIndex; i++) nextSet.add(i);
                    }
                    if (nextSet.has(partIdx)) {
                      nextSet.delete(partIdx);
                    } else {
                      nextSet.add(partIdx);
                    }
                    const nextArr = Array.from(nextSet)
                      .filter((n) => n >= 0 && n < partsTotal)
                      .sort((a, b) => a - b);
                    const isAllLearnt = nextArr.length >= partsTotal;
                    return {
                      ...t,
                      completedParts: nextArr,
                      status: isAllLearnt ? ('completed' as const) : ('in_progress' as const),
                      masteryPercent: isAllLearnt
                        ? Math.max(t.masteryPercent || 0, 90)
                        : Math.max(t.masteryPercent || 35, Math.round((nextArr.length / partsTotal) * 85)),
                    };
                  });
                  return {
                    ...latest,
                    topics: updatedTopics,
                    updatedAt: new Date().toISOString(),
                  };
                });
              };

              return (
                <div className="rounded-DEFAULT border border-light-outline-variant/75 dark:border-dark-outline-variant/75 bg-light-surface-container-low/65 dark:bg-dark-surface-container/80 px-3 py-2.5 flex flex-col gap-2 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className="material-symbols-outlined text-[15px] text-emerald-700 dark:text-emerald-400 shrink-0"
                        aria-hidden="true"
                      >
                        task_alt
                      </span>
                      <span className="font-label text-label-sm text-light-on-surface dark:text-dark-on-surface truncate">
                        Lesson progress
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-emerald-800 dark:text-emerald-300 tabular-nums shrink-0">
                      {learntCount}/{totalCount} Learnt
                    </span>
                  </div>

                  <div
                    role="progressbar"
                    aria-valuenow={progressPct}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label="Sub-topic lesson progress"
                    className="h-1.5 w-full rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high overflow-hidden"
                  >
                    <div
                      className="h-full rounded-full bg-emerald-700 dark:bg-emerald-400 transition-all duration-300"
                      style={{ width: `${Math.max(progressPct, learntCount > 0 ? 12 : 0)}%` }}
                    />
                  </div>

                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 max-w-full">
                    {displayParts.map((partTitle, idx) => {
                      const isLearnt = currentTopicLearntSet.has(idx);
                      const isCurrent = idx === activePartIdx && !isLearnt;
                      return (
                        <button
                          key={`${currentTopic.id}-part-${idx}`}
                          type="button"
                          onClick={() => togglePartLearnt(idx)}
                          title={isLearnt ? 'Marked as Learnt (tap to unmark)' : 'Tap to mark this sub-topic as Learnt'}
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-label text-[11px] shrink-0 max-w-[230px] transition-colors ${
                            isLearnt
                              ? 'border-emerald-700/35 dark:border-emerald-400/40 bg-emerald-700/10 dark:bg-emerald-400/15 text-emerald-800 dark:text-emerald-300'
                              : isCurrent
                                ? 'border-light-primary/45 dark:border-dark-primary/45 bg-light-surface-container-lowest dark:bg-dark-surface-container-low text-light-primary dark:text-dark-primary'
                                : 'border-light-outline-variant/80 dark:border-dark-outline-variant/80 bg-transparent text-light-on-surface-variant dark:text-dark-on-surface-variant hover:border-light-primary/40'
                          }`}
                        >
                          <span className="material-symbols-outlined text-[14px] shrink-0" aria-hidden="true">
                            {isLearnt ? 'check_circle' : isCurrent ? 'radio_button_checked' : 'radio_button_unchecked'}
                          </span>
                          <span className="truncate">
                            {totalCount > 1 ? `P${idx + 1}: ` : ''}
                            {partTitle}
                          </span>
                          {isLearnt && <span className="font-semibold shrink-0">· Learnt</span>}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            {/* 2. Collapsible Sub-Topic Video + Mastery Loop (collapsed by default for fast mobile data) */}
            {currentTopic && (
              <div className="rounded-DEFAULT border border-light-outline-variant/75 dark:border-dark-outline-variant/75 bg-light-surface-container-lowest dark:bg-dark-surface-container-low overflow-hidden min-w-0">
                <button
                  type="button"
                  aria-expanded={showInlineVideo}
                  onClick={() => setShowInlineVideo((prev) => !prev)}
                  className="w-full min-h-[42px] px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-light-surface-container-low/70 dark:hover:bg-dark-surface-container transition-colors"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="material-symbols-outlined text-[18px] text-light-secondary dark:text-dark-secondary shrink-0"
                      aria-hidden="true"
                    >
                      smart_display
                    </span>
                    <span className="font-label text-label-sm text-light-on-surface dark:text-dark-on-surface truncate">
                      Watch sub-topic video:{' '}
                      <span className="font-normal text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        {activeSubTopicTitle}
                      </span>
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="hidden sm:inline rounded-full bg-light-surface-container dark:bg-dark-surface-container px-2 py-0.5 font-mono text-[10px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      1–20 min
                    </span>
                    <span
                      className="material-symbols-outlined text-[18px] text-light-on-surface-variant dark:text-dark-on-surface-variant"
                      aria-hidden="true"
                    >
                      {showInlineVideo ? 'expand_less' : 'expand_more'}
                    </span>
                  </div>
                </button>

                {showInlineVideo && (
                  <div className="px-3 pb-3 pt-1 border-t border-light-outline-variant/50 dark:border-dark-outline-variant/50">
                    <TopicVideoPanel
                      compact
                      courseCode={workspace.courseCode}
                      courseTitle={workspace.title}
                      topicTitle={currentTopic.title}
                      subTopicTitle={activeSubTopicTitle}
                      onConnectToNotes={(videoTitle, subTopic) => {
                        setShowInlineVideo(false);
                        if (isStreaming) return;
                        sendStudentPrompt(
                          `I just watched "${videoTitle}" on "${subTopic}". Connect this directly to my course notes and highlight the key exam points I must remember.`
                        );
                      }}
                      onTestMeOnThis={(subTopic) => {
                        onOpenExamSetup({
                          mode: 'quiz',
                          topicId: currentTopic.id,
                          subTopicTitle: subTopic,
                        });
                      }}
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Study Space Feature Guide (visible on entry for everyone until dismissed; reopenable via ? Guide button) */}
        {showStudyGuide && <StudySpaceGuideCard onDismiss={handleDismissStudyGuide} />}

        {/* Non-blocking Clear Chat Confirmation */}
        {confirmClearChat && (
          <div
            role="region"
            aria-label="Confirm clear chat"
            className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-4 py-3.5 md:px-5 md:py-4 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex flex-col gap-0.5 min-w-0">
              <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Start a fresh conversation?
              </span>
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                This clears the chat history so you can begin fresh. Your uploaded course materials and outline stay intact.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setConfirmClearChat(false)}
                className="rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-4 py-1.5 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleClearChatFresh}
                className="rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-4 py-1.5 font-label text-label-md hover:bg-light-primary-container"
              >
                Clear chat
              </button>
            </div>
          </div>
        )}

        {/* Returning-session continuation strip (only shown when returning to an existing workspace) */}
        {showReturnBanner && hasLessonStarted && (
          <div className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-4 py-3.5 md:px-5 md:py-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <ApexOwlAvatar mood="curious" size="sm" decorative />
              <div className="flex flex-col gap-0.5 min-w-0">
                <span className="font-label text-label-md text-light-primary dark:text-dark-primary">
                  Welcome back
                </span>
                <p className="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface">
                  {workspace.pendingCheckQuestions.length > 0
                    ? `You have an understanding check waiting on Topic ${workspace.currentTopicIndex + 1}: ${currentTopic?.title}.`
                    : workspace.learningState?.lastSessionSummary ||
                      `Picking up at Topic ${workspace.currentTopicIndex + 1}: ${currentTopic?.title}.`}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={isStreaming}
                onClick={() => {
                  setShowReturnBanner(false);
                  if (workspace.pendingCheckQuestions.length > 0) {
                    sendStudentPrompt(
                      'Can you remind me where we paused and give me a quick 2-sentence recap before I answer?'
                    );
                  } else {
                    handleStartTopicLesson(workspace.currentTopicIndex, 'continue');
                  }
                }}
                className="rounded-full bg-light-primary text-light-on-primary px-4 py-1.5 font-label text-label-md hover:bg-light-primary-container disabled:opacity-50"
              >
                Continue
              </button>
              <button
                type="button"
                onClick={() => setShowReturnBanner(false)}
                aria-label="Dismiss welcome back banner"
                className="p-1.5 rounded-full text-light-on-surface-variant hover:bg-light-surface-container"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  close
                </span>
              </button>
            </div>
          </div>
        )}

        {/* Render Conversation Messages */}
        {workspace.messages.map((msg) => (
          <ConversationMessageRow
            key={msg.id}
            msg={msg}
            workspace={workspace}
            isLatestTutorMsg={msg.id === latestTutorMsgId}
            hasLessonStarted={hasLessonStarted}
            isStreaming={isStreaming}
            isRefreshingOutline={isRefreshingOutline}
            outlineRefreshError={outlineRefreshError}
            onConfirmOutlineAndStart={handleConfirmOutlineAndStart}
            onRefreshOutlineWithAI={handleRefreshOutlineWithAI}
            onStartTopicLesson={handleStartTopicLesson}
            onOpenOutlineDrawer={handleOpenOutlineDrawer}
            onRequestHint={handleRequestHint}
            onOpenExamSetup={() => onOpenExamSetup()}
            onOpenUpgrade={onOpenUpgrade}
            onContinueMessage={handleContinueMessage}
            onRetryMessage={handleRetryMessage}
            onEditAndResendUserMessage={handleEditAndResendUserMessage}
            onReportMessage={handleReportMessage}
            onOpenVideoDrawer={handleOpenVideoDrawer}
            onSimplifyLesson={handleSimplifyLesson}
          />
        ))}

        {allTopicsCompleted && !workspace.messages.some((m) => m.kind === 'course_complete') && (
          <article className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-4 md:p-6 flex flex-wrap items-center justify-between gap-3 md:gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <ApexOwlAvatar mood="celebrating" size="md" />
              <div className="flex flex-col gap-1 min-w-0">
                <span className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">All topics completed</span>
                <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Ready for a timed Practice Exam? You can also revisit any topic in the Outline.
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onOpenExamSetup()}
              className="w-full sm:w-auto rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-2 font-label text-label-lg hover:opacity-90 transition-opacity"
            >
              Take Practice Exam →
            </button>
          </article>
        )}

        {aiError && (
          <SmartErrorBanner
            error={aiError}
            onOpenUpgrade={onOpenUpgrade}
            onDismiss={() => setAiError(null)}
          />
        )}

        <div ref={bottomRef} />
      </main>

      {/* Floating Modern Composer */}
      <div className="fixed bottom-0 inset-x-0 z-30 pointer-events-none pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:pb-6 px-3 sm:px-6">
        <div className="max-w-[780px] mx-auto pointer-events-auto flex flex-col gap-2">
          {userScrolledUp && workspace.messages.length > 0 && (
            <div className="flex justify-end pr-1">
              <button
                type="button"
                onClick={() => {
                  userScrolledUpRef.current = false;
                  setUserScrolledUp(false);
                  window.scrollTo({
                    top: Math.max(
                      document.documentElement.scrollHeight,
                      document.body.scrollHeight
                    ),
                    behavior: 'smooth',
                  });
                }}
                aria-label="Jump to latest message"
                className="min-h-[34px] inline-flex items-center gap-1 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary shadow-md px-3 py-1 font-label text-xs hover:opacity-90 transition-opacity whitespace-nowrap"
              >
                <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                  arrow_downward
                </span>
                <span>Latest</span>
              </button>
            </div>
          )}

          {showEasyModeOffer && easyMode && !isStreaming && (
            <div
              role="status"
              className="rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-amber-600/35 dark:border-amber-400/35 shadow-sm px-3 py-2 flex items-center justify-between gap-2"
            >
              <span className="font-body text-[12.5px] text-light-on-surface dark:text-dark-on-surface min-w-0 truncate">
                Easy Mode on · Next replies will stay simple.
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => handleSimplifyLesson(currentTopic?.title)}
                  className="rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-3 py-1 font-label text-[11.5px] whitespace-nowrap hover:opacity-95"
                >
                  Simplify this part
                </button>
                <button
                  type="button"
                  onClick={() => setShowEasyModeOffer(false)}
                  aria-label="Dismiss Easy Mode notice"
                  className="inline-flex items-center justify-center w-6 h-6 rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
                >
                  <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                    close
                  </span>
                </button>
              </div>
            </div>
          )}

          {owlReaction.mood && owlReaction.note && (
            <div className="flex justify-start pl-1" role="status" aria-live="polite">
              <ApexOwlStatusPill
                mood={owlReaction.mood}
                label={owlReaction.note}
                size="xs"
                className="shadow-md"
              />
            </div>
          )}

          <form
            onSubmit={handleSubmitMessage}
            className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant shadow-lg px-3.5 py-2.5 md:px-4 md:py-3 flex flex-col gap-2"
          >
            {attachedImage && (
              <div className="flex items-center justify-between gap-2 rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container px-3 py-1.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <img
                    src={attachedImage.previewUrl}
                    alt={attachedImage.name}
                    className="w-9 h-9 rounded-sm object-cover border border-light-outline-variant dark:border-dark-outline-variant shrink-0 bg-white"
                  />
                  <div className="flex flex-col min-w-0">
                    <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface truncate">
                      {attachedImage.name}
                    </span>
                    {attachedImage.sizeLabel && (
                      <span className="font-body text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        {attachedImage.sizeLabel} · Ready for review
                      </span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setAttachedImage(null)}
                  className="text-light-on-surface-variant hover:text-light-on-surface text-xs shrink-0 min-h-[36px] px-2"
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
                  : 'Ask a question, say hello, or discuss the current topic...'
              }
              className="w-full max-h-36 overflow-y-auto no-scrollbar resize-none border-0 bg-transparent p-1 font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-outline focus:ring-0 focus:outline-none"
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
                  className="inline-flex items-center justify-center w-10 h-10 rounded-full text-light-on-surface-variant transition-colors duration-state-change ease-state-change hover:bg-light-surface-container"
                >
                  <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                    attach_file
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  aria-label="Upload handwritten work image"
                  className="inline-flex items-center justify-center w-10 h-10 rounded-full text-light-on-surface-variant transition-colors duration-state-change ease-state-change hover:bg-light-surface-container"
                >
                  <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                    image
                  </span>
                </button>
                {userSettings.voiceDictation && (
                  <button
                    type="button"
                    disabled={voice.isTranscribing}
                    onClick={() => void voice.toggleDictation()}
                    aria-label={voice.isRecording ? 'Stop recording' : 'Dictate message'}
                    className={`inline-flex items-center justify-center gap-1.5 h-10 rounded-full transition-colors duration-state-change ease-state-change hover:bg-light-surface-container ${
                      voice.isRecording
                        ? 'px-3 bg-light-error-container text-light-error'
                        : voice.isTranscribing
                          ? 'px-3 bg-light-surface-container text-light-primary'
                          : 'w-10 text-light-on-surface-variant'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                      {voice.isRecording
                        ? 'stop_circle'
                        : voice.isTranscribing
                          ? 'progress_activity'
                          : 'mic'}
                    </span>
                    {voice.isRecording && (
                      <span className="font-label text-label-sm tabular-nums">
                        {Math.floor(voice.recordingSeconds / 60)}:{String(voice.recordingSeconds % 60).padStart(2, '0')}
                      </span>
                    )}
                    {voice.isTranscribing && (
                      <span className="font-label text-label-sm">Transcribing...</span>
                    )}
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <ApexOwlAvatar mood={liveOwlMood} size="xs" />
                {isStreaming ? (
                  <button
                    type="button"
                    onClick={handleStopGeneration}
                    aria-label="Stop generating"
                    className="inline-flex items-center justify-center gap-2 min-h-[40px] rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-4 py-2 font-label text-label-lg transition-colors duration-state-change ease-state-change hover:bg-light-surface-container"
                  >
                    <span className="material-symbols-outlined text-[18px] text-light-error" aria-hidden="true">
                      stop_circle
                    </span>
                    <span>Stop</span>
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!composerText.trim() && !attachedImage}
                    aria-label="Send response"
                    className="inline-flex items-center justify-center gap-1.5 md:gap-2 min-h-[40px] rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-4 md:px-5 py-2 font-label text-label-md md:text-label-lg transition-opacity hover:opacity-90 disabled:opacity-50"
                  >
                    <span>Send</span>
                    <span className="material-symbols-outlined text-[16px] md:text-[18px]" aria-hidden="true">
                      arrow_upward
                    </span>
                  </button>
                )}
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
