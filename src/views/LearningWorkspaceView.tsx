import { ChangeEvent, FormEvent, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AssessmentPreference,
  ConversationMessage,
  LearningState,
  TutorLoadingStage,
  TutorStreamStatePayload,
  UserSettings,
  Workspace,
} from '../types';
import { extractMaterialApi, StreamTutorRequest, streamTutorApi } from '../lib/api';
import { DiagramCard } from '../components/DiagramCard';
import { MarkdownRenderer } from '../components/MarkdownRenderer';

interface LearningWorkspaceViewProps {
  workspace: Workspace;
  userSettings: UserSettings;
  studentId?: string;
  pendingRevisionPriorities?: string[] | null;
  onConsumePendingRevision?: () => void;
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
  if (m.kind === 'tutor_stream') return (m.markdown || m.text || '').slice(0, 1200);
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
  onConfirmOutlineAndStart: () => void;
  onStartTopicLesson: (idx: number) => void;
  onOpenOutlineDrawer: () => void;
  onRequestHint: () => void;
  onOpenExamSetup: () => void;
  onContinueMessage: (msgId: string) => void;
  onRetryMessage: (msgId: string) => void;
  onEditAndResendUserMessage: (msgId: string, newText: string) => void;
  onReportMessage: (msgId: string, reason: string) => void;
}

const ConversationMessageRow = memo(function ConversationMessageRow({
  msg,
  workspace,
  isLatestTutorMsg,
  hasLessonStarted,
  isStreaming,
  onConfirmOutlineAndStart,
  onStartTopicLesson,
  onOpenOutlineDrawer,
  onRequestHint,
  onOpenExamSetup,
  onContinueMessage,
  onRetryMessage,
  onEditAndResendUserMessage,
  onReportMessage,
}: MessageRowProps) {
  const [copiedMsg, setCopiedMsg] = useState(false);
  const [isEditingUser, setIsEditingUser] = useState(false);
  const [editDraft, setEditDraft] = useState(msg.text || '');
  const [showReportMenu, setShowReportMenu] = useState(false);
  const [showModelAnswer, setShowModelAnswer] = useState(false);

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
      <article className="flex flex-col gap-6">
        <p className="font-body text-body-lg text-light-on-surface dark:text-dark-on-surface text-pretty max-w-prose leading-[1.7]">
          {msg.text}
        </p>

        {!workspace.outlineConfirmed && (
          <div className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-6 flex flex-col gap-4">
            <div className="flex items-center justify-between gap-3">
              <span className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                Proposed course sequence
              </span>
              <span className="rounded-full bg-light-surface-container dark:bg-dark-surface-container px-3 py-1 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {workspace.topics.length} topics
              </span>
            </div>
            <ol className="flex flex-col gap-2">
              {workspace.topics.map((t, i) => (
                <li
                  key={t.id}
                  className="flex items-baseline gap-3 font-body text-body-md text-light-on-surface dark:text-dark-on-surface"
                >
                  <span className="font-mono text-mono-sm text-light-primary dark:text-dark-primary tabular-nums">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <span>{t.title}</span>
                </li>
              ))}
            </ol>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                disabled={isStreaming}
                onClick={onConfirmOutlineAndStart}
                className="inline-flex items-center justify-center gap-2 rounded-full bg-light-primary text-light-on-primary px-6 py-2.5 font-label text-label-lg hover:bg-light-primary-container disabled:opacity-60"
              >
                <span>Confirm outline &amp; begin Topic 1</span>
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  arrow_forward
                </span>
              </button>
              <button
                type="button"
                onClick={onOpenOutlineDrawer}
                className="inline-flex items-center justify-center gap-2 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-5 py-2.5 font-label text-label-lg hover:bg-light-surface-container-low"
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
              <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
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
                disabled={isStreaming}
                onClick={() => onStartTopicLesson(workspace.currentTopicIndex)}
                className="inline-flex items-center justify-center gap-2 rounded-full bg-light-primary text-light-on-primary px-6 py-2.5 font-label text-label-lg hover:bg-light-primary-container disabled:opacity-60"
              >
                <span>{isStreaming ? 'Starting lesson...' : `Begin Topic ${workspace.currentTopicIndex + 1}`}</span>
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  arrow_forward
                </span>
              </button>
              <button
                type="button"
                onClick={onOpenOutlineDrawer}
                className="inline-flex items-center justify-center gap-2 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-5 py-2.5 font-label text-label-lg hover:bg-light-surface-container-low"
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
            className="w-full max-w-[580px] rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-primary dark:border-dark-primary p-4 flex flex-col gap-3 shadow-sm"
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
              {msg.editedAt && (
                <span className="font-label text-label-sm text-light-outline dark:text-dark-outline self-end">
                  Edited
                </span>
              )}
            </div>

            <div className="flex items-center gap-3 px-1 opacity-85 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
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

    return (
      <article className="flex flex-col gap-4">
        {isThinking ? (
          <div className="flex items-center gap-3 text-light-on-surface-variant dark:text-dark-on-surface-variant py-2" role="status">
            <span className="material-symbols-outlined text-[18px] text-light-primary dark:text-dark-primary animate-spin" aria-hidden="true">
              progress_activity
            </span>
            <span className="font-body text-body-sm">{stageLabels[loadingStage]}</span>
          </div>
        ) : (
          <MarkdownRenderer content={content} isStreaming={status === 'streaming'} />
        )}

        {status === 'streaming' && content.length > 0 && (
          <div className="flex items-center gap-2 text-light-on-surface-variant dark:text-dark-on-surface-variant pt-1" role="status">
            <span className="material-symbols-outlined text-[16px] text-light-primary dark:text-dark-primary animate-spin" aria-hidden="true">
              progress_activity
            </span>
            <span className="font-body text-body-sm">
              {loadingStage === 'generating_3d' || loadingStage === 'generating_visual'
                ? stageLabels[loadingStage]
                : 'Streaming explanation...'}
            </span>
          </div>
        )}

        {status === 'aborted' && (
          <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-4 py-2.5 flex items-center justify-between gap-3">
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
          <div
            role="alert"
            className="rounded-DEFAULT bg-light-error-container text-light-on-error-container px-4 py-3 font-body text-body-sm flex items-center justify-between gap-3"
          >
            <span>{msg.errorText || 'The response was interrupted before finishing.'}</span>
            <div className="flex items-center gap-3 shrink-0">
              {content.length > 0 && (
                <button
                  type="button"
                  disabled={isStreaming}
                  onClick={() => onContinueMessage(msg.id)}
                  className="font-label text-label-md underline shrink-0 disabled:opacity-50"
                >
                  Continue
                </button>
              )}
              <button
                type="button"
                disabled={isStreaming}
                onClick={() => onRetryMessage(msg.id)}
                className="font-label text-label-md underline shrink-0 disabled:opacity-50"
              >
                {content.length > 0 ? 'Regenerate' : 'Retry'}
              </button>
            </div>
          </div>
        )}

        {status === 'complete' && (
          <div className="flex flex-col gap-2.5 pt-2 border-t border-light-outline-variant/60 dark:border-dark-outline-variant/60">
            {/* Source Provenance & Warning */}
            {msg.citations && msg.citations.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2 text-light-on-surface-variant dark:text-dark-on-surface-variant font-body text-body-sm">
                <span className="material-symbols-outlined text-[15px] text-light-primary dark:text-dark-primary" aria-hidden="true">
                  menu_book
                </span>
                <span>
                  From uploaded course notes: <strong className="font-medium text-light-on-surface dark:text-dark-on-surface">{msg.citations.join(', ')}</strong>
                  {msg.usedGeneralKnowledge ? ' · Supplemented with general academic knowledge' : ''}
                </span>
              </div>
            ) : (msg.usedGeneralKnowledge || workspace.materials.length === 0) && content.length > 140 ? (
              <div className="flex flex-wrap items-center gap-2 text-light-secondary dark:text-dark-secondary font-body text-body-sm">
                <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                  info
                </span>
                <span>
                  Source note: Explained using general academic knowledge{workspace.materials.length > 0 ? ' (no direct file excerpt matched this turn)' : ' — upload notes to ground replies in your syllabus'}.
                </span>
              </div>
            ) : null}

            {/* Tutor Message Utility Bar: Copy, Regenerate, Report */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={() => handleCopyText(content)}
                  className="inline-flex items-center gap-1 font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-primary dark:hover:text-dark-primary"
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
                  className="inline-flex items-center gap-1 font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-primary dark:hover:text-dark-primary disabled:opacity-50"
                >
                  <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                    refresh
                  </span>
                  <span>Regenerate</span>
                </button>
                {msg.reported ? (
                  <span className="inline-flex items-center gap-1 font-label text-label-sm text-light-secondary dark:text-dark-secondary">
                    <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                      flag
                    </span>
                    <span>Reported ({msg.reportReason || 'flagged'})</span>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowReportMenu((prev) => !prev)}
                    className="inline-flex items-center gap-1 font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-secondary dark:hover:text-dark-secondary"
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
          <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-4 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Reply below in your own words, or attach a photo of your steps.
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {modelAnswers.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowModelAnswer((v) => !v)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low text-light-on-surface dark:text-dark-on-surface px-4 py-1.5 font-label text-label-md hover:bg-light-surface-container"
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
                  className="inline-flex items-center justify-center gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low text-light-on-surface dark:text-dark-on-surface px-4 py-1.5 font-label text-label-md transition-colors duration-state-change ease-state-change hover:bg-light-surface-container disabled:opacity-50"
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
              className="inline-flex items-center gap-2 rounded-full bg-light-primary text-light-on-primary px-5 py-2 font-label text-label-lg hover:bg-light-primary-container disabled:opacity-50"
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
      <article className="flex flex-col gap-8">
        <header className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface text-balance">
              {lesson.topicTitle}
            </h2>
            <span className="font-body text-body-sm text-light-on-surface-variant">
              Grounded in <span className="font-medium text-light-on-surface dark:text-dark-on-surface">{lesson.groundingSource}</span>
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
                disabled={isStreaming}
                onClick={onRequestHint}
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
      <article className="flex flex-col gap-5">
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
              disabled={isStreaming}
              onClick={() => onStartTopicLesson(workspace.currentTopicIndex)}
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
      <div className="rounded-md bg-light-secondary-container text-light-on-secondary-container px-5 py-4 flex items-start gap-3">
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
      <article className="flex flex-col gap-6">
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
                disabled={isStreaming}
                onClick={() => onStartTopicLesson(workspace.currentTopicIndex + 1)}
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
      <article className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-6 flex flex-col gap-4">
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
      <article className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-6 flex flex-col gap-4">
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
            onClick={onOpenOutlineDrawer}
            className="rounded-full border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface px-5 py-2.5 font-label text-label-lg hover:bg-light-surface-container"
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
  studentId,
  pendingRevisionPriorities,
  onConsumePendingRevision,
  onBack,
  onUpdateWorkspace,
  onOpenExamSetup,
}: LearningWorkspaceViewProps) {
  const [composerText, setComposerText] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [aiError, setAiError] = useState('');
  const [userScrolledUp, setUserScrolledUp] = useState(false);
  const [showReturnBanner, setShowReturnBanner] = useState(false);

  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(workspace.title);
  const [confirmClearChat, setConfirmClearChat] = useState(false);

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

  const workspaceRef = useRef(workspace);
  workspaceRef.current = workspace;

  const userScrolledUpRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const lastStreamArgsRef = useRef<Map<string, StreamTutorRequest>>(new Map());
  const revisionConsumedRef = useRef(false);

  const currentTopic = workspace.topics[workspace.currentTopicIndex] || workspace.topics[0];
  const allTopicsCompleted = workspace.topics.length > 0 && workspace.topics.every((t) => t.status === 'completed');
  const hasLessonStarted = workspace.messages.some((m) => m.kind !== 'orientation');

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

  // Track user scroll position so we never yank them downward if they scroll up to re-read
  useEffect(() => {
    const handleScroll = () => {
      const doc = document.documentElement;
      const distanceFromBottom = doc.scrollHeight - (window.scrollY + window.innerHeight);
      if (distanceFromBottom > 96) {
        userScrolledUpRef.current = true;
        setUserScrolledUp(true);
      } else if (distanceFromBottom <= 48) {
        userScrolledUpRef.current = false;
        setUserScrolledUp(false);
      }
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Scroll to bottom on message count increase when user hasn't scrolled up
  useEffect(() => {
    if (!userScrolledUpRef.current) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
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

      setAiError('');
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

      const enrichedRequest: StreamTutorRequest = {
        ...request,
        requestId: attemptRequestId,
        idempotencyKey: attemptIdempotencyKey,
        studentId,
        workspaceId: latestBefore.id,
        continuationMode,
        partialAssistantText: continuationMode === 'continue' && preservedPrefix ? preservedPrefix : undefined,
      };
      lastStreamArgsRef.current.set(streamMsgId, request);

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
        applyWorkspaceUpdate((latest) => {
          const finalTopicIdx =
            streamStateMeta.advanceToNextTopic && targetTopicIdx + 1 < latest.topics.length
              ? targetTopicIdx + 1
              : targetTopicIdx;

          const updatedTopics = latest.topics.map((t, idx) => {
            if (idx !== targetTopicIdx) return t;
            if (streamStateMeta.topicCompleted || streamStateMeta.evaluationPassed) {
              return { ...t, status: 'completed' as const, masteryPercent: Math.max(t.masteryPercent || 0, 88) };
            }
            if (t.status === 'not_started') {
              return { ...t, status: 'in_progress' as const, masteryPercent: t.masteryPercent || 35 };
            }
            return t;
          });

          const allDoneNow = updatedTopics.length > 0 && updatedTopics.every((t) => t.status === 'completed');

          const nextPendingQuestions =
            streamStateMeta.evaluationPassed || streamStateMeta.topicCompleted
              ? []
              : Array.isArray(streamStateMeta.checkQuestions) && streamStateMeta.checkQuestions.length > 0
                ? streamStateMeta.checkQuestions
                : streamStateMeta.understandingCheckPending === false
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
            (streamStateMeta.topicCompleted || streamStateMeta.evaluationPassed) &&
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
      } catch (err) {
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
        const isAbort =
          controller.signal.aborted || (err instanceof Error && err.name === 'AbortError');
        const errorMessage = err instanceof Error ? err.message : 'Unable to reach tutor.';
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
    [applyWorkspaceUpdate, studentId]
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
    (topicIdx: number) => {
      const latest = workspaceRef.current;
      const topic = latest.topics[topicIdx];
      if (!topic || isStreaming) return;
      setActiveDrawer('none');

      const triggerMsg: ConversationMessage = {
        id: `msg-u-${Date.now()}`,
        role: 'user',
        kind: 'user_text',
        timestamp: new Date().toISOString(),
        topicId: topic.id,
        text: `Let's start Topic ${topicIdx + 1}: ${topic.title}.`,
      };
      const recentHistory = latest.messages
        .slice(-8)
        .map((m) => ({ role: m.role, text: getMessageSummaryText(m) }))
        .filter((h) => h.text);

      void runTutorStream({
        userMessageToAppend: triggerMsg,
        targetTopicIdx: topicIdx,
        request: {
          requestType: 'lesson',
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
    setAiError('');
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
    applyWorkspaceUpdate((latest) => ({
      ...latest,
      materials: [...latest.materials, pending],
    }));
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
      applyWorkspaceUpdate((latest) => ({
        ...latest,
        materials: latest.materials.map((m) => (m.id === matId ? { ...pending, ...res } : m)),
      }));
    } catch (err) {
      applyWorkspaceUpdate((latest) => ({
        ...latest,
        materials: latest.materials.map((m) =>
          m.id === matId
            ? {
                ...pending,
                status: 'failed',
                label: err instanceof Error ? err.message : 'Failed to extract',
              }
            : m
        ),
      }));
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

  const latestTutorMsgId = useMemo(() => {
    for (let i = workspace.messages.length - 1; i >= 0; i--) {
      if (workspace.messages[i].role === 'tutor') return workspace.messages[i].id;
    }
    return null;
  }, [workspace.messages]);

  const handleOpenOutlineDrawer = useCallback(() => setActiveDrawer('outline'), []);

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
                      applyWorkspaceUpdate((latest) => ({ ...latest, title: titleDraft.trim() }));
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
                    className="rounded-sm border border-light-primary bg-light-surface-container-lowest dark:bg-dark-surface-container px-2.5 py-1 font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface focus:outline-none"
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

            {hasLessonStarted && (
              <button
                type="button"
                onClick={() => setConfirmClearChat(true)}
                aria-label="Clear chat and start fresh"
                className="inline-flex items-center justify-center gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant px-3 sm:px-3.5 py-1.5 font-label text-label-lg transition-colors duration-state-change ease-state-change hover:bg-light-surface-container-low hover:text-light-on-surface whitespace-nowrap"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  restart_alt
                </span>
                <span className="hidden lg:inline">Clear chat</span>
              </button>
            )}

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
                            disabled={isStreaming}
                            onClick={() => handleStartTopicLesson(idx)}
                            className="rounded-full border border-light-outline-variant bg-light-surface-container-lowest px-3 py-1 font-label text-label-md text-light-primary hover:bg-light-surface-container shrink-0 disabled:opacity-50"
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
                        applyWorkspaceUpdate((latest) => ({
                          ...latest,
                          examStyle: e.target.value as AssessmentPreference,
                        }))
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
                        {workspace.examAttempts.length} attempt(s) saved in this workspace.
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
              <span className="material-symbols-outlined text-[18px] text-light-primary dark:text-dark-primary" aria-hidden="true">
                menu_book
              </span>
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

        {/* Non-blocking Clear Chat Confirmation */}
        {confirmClearChat && (
          <div
            role="region"
            aria-label="Confirm clear chat"
            className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-5 py-4 flex flex-wrap items-center justify-between gap-3"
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
          <div className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-5 py-4 flex flex-wrap items-center justify-between gap-3">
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
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={isStreaming}
                onClick={() => {
                  setShowReturnBanner(false);
                  sendStudentPrompt(
                    workspace.pendingCheckQuestions.length > 0
                      ? 'Can you remind me where we paused and give me a quick recap before I answer?'
                      : `Let's continue with Topic ${workspace.currentTopicIndex + 1}: ${currentTopic?.title || ''}.`
                  );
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
            onConfirmOutlineAndStart={handleConfirmOutlineAndStart}
            onStartTopicLesson={handleStartTopicLesson}
            onOpenOutlineDrawer={handleOpenOutlineDrawer}
            onRequestHint={handleRequestHint}
            onOpenExamSetup={onOpenExamSetup}
            onContinueMessage={handleContinueMessage}
            onRetryMessage={handleRetryMessage}
            onEditAndResendUserMessage={handleEditAndResendUserMessage}
            onReportMessage={handleReportMessage}
          />
        ))}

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
        <div className="max-w-[780px] mx-auto pointer-events-auto flex flex-col gap-2">
          {isStreaming && userScrolledUp && (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => {
                  userScrolledUpRef.current = false;
                  setUserScrolledUp(false);
                  bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
                }}
                className="inline-flex items-center gap-1.5 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant shadow-md px-3.5 py-1.5 font-label text-label-md text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-low"
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  arrow_downward
                </span>
                <span>Jump to latest</span>
              </button>
            </div>
          )}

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
                  : 'Ask a question, say hello, or discuss the current topic...'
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

              {isStreaming ? (
                <button
                  type="button"
                  onClick={handleStopGeneration}
                  aria-label="Stop generating"
                  className="inline-flex items-center justify-center gap-2 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-4 py-2 font-label text-label-lg transition-colors duration-state-change ease-state-change hover:bg-light-surface-container"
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
                  className="inline-flex items-center justify-center gap-2 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-2 font-label text-label-lg transition-colors duration-state-change ease-state-change hover:bg-light-primary-container disabled:opacity-50"
                >
                  <span>Send</span>
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    arrow_upward
                  </span>
                </button>
              )}
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
