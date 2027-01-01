import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ConversationMessage,
  ExamAttempt,
  LearningStyle,
  RevisionSession,
  StudyGoal,
  TutorLoadingStage,
  TutorStreamStatePayload,
  UserSettings,
  Workspace,
} from '../types';
import { RevisionContextPayload, StreamTutorRequest, streamTutorApi } from '../lib/api';
import { prepareImageUpload, PreparedImageUpload } from '../lib/imageUtils';
import { useVoiceDictation } from '../lib/useVoiceDictation';
import { MarkdownRenderer } from '../components/MarkdownRenderer';
import {
  ApexOwlAvatar,
  ApexOwlMood,
  ApexOwlStatusPill,
  useOwlReactionMood,
} from '../components/ApexOwlAvatar';

interface TargetedRevisionViewProps {
  workspace: Workspace;
  attempt: ExamAttempt;
  userSettings: UserSettings;
  learningStyle?: LearningStyle;
  studyGoal?: StudyGoal;
  studentId?: string;
  onBackToResults: () => void;
  onBackToStudySpace: () => void;
  onRetakeExam: () => void;
  onUpdateWorkspace: (updated: Workspace) => void;
}

interface NormalizedPriority {
  title: string;
  priorityLevel: 'High priority' | 'Review next';
  topicTitle: string;
}

interface MissedExamItem {
  id: string;
  kind: 'objective' | 'theory';
  numberLabel: string;
  topicTitle: string;
  prompt: string;
  studentChoice?: string;
  correctChoice?: string;
  feedback?: string;
  statusLabel: string;
}

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function normalizePriorityLabel(raw: string | undefined, idx: number): 'High priority' | 'Review next' {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return idx === 0 ? 'High priority' : 'Review next';
  if (s.startsWith('high') || s.includes('urgent') || s.includes('critical')) return 'High priority';
  return 'Review next';
}

function topicMatchesPriority(itemTopic: string, priorityTopic: string, priorityTitle: string): boolean {
  const normItem = itemTopic.toLowerCase().trim();
  const normPrioTopic = priorityTopic.toLowerCase().trim();
  const normPrioTitle = priorityTitle.toLowerCase().trim();
  if (!normItem) return false;
  if (normPrioTopic && (normItem.includes(normPrioTopic) || normPrioTopic.includes(normItem))) return true;
  const keywords = `${normPrioTopic} ${normPrioTitle}`
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4 && !['review', 'practice', 'topic', 'basic', 'study', 'work'].includes(w));
  return keywords.some((kw) => normItem.includes(kw));
}

export function TargetedRevisionView({
  workspace,
  attempt,
  userSettings,
  learningStyle = 'step_by_step',
  studyGoal = 'ace_exams',
  studentId,
  onBackToResults,
  onBackToStudySpace,
  onRetakeExam,
  onUpdateWorkspace,
}: TargetedRevisionViewProps) {
  // Derive structured revision priorities from AI Review (or weak topics fallback)
  const priorities: NormalizedPriority[] = useMemo(() => {
    const aiPrios = attempt.aiReview?.priorities || [];
    if (aiPrios.length > 0) {
      return aiPrios.map((p, idx) => ({
        title: p.title,
        priorityLevel: normalizePriorityLabel(p.priorityLevel, idx),
        topicTitle: p.topicTitle || workspace.title,
      }));
    }
    const weakTopics = [...(attempt.topicResults || [])]
      .sort((a, b) => a.percent - b.percent)
      .filter((t) => t.percent < 85)
      .slice(0, 3);
    if (weakTopics.length > 0) {
      return weakTopics.map((t, idx) => ({
        title: `Strengthen ${t.topicTitle}`,
        priorityLevel: idx === 0 ? 'High priority' : 'Review next',
        topicTitle: t.topicTitle,
      }));
    }
    return [
      {
        title: `Review missed concepts in ${workspace.title}`,
        priorityLevel: 'High priority',
        topicTitle: workspace.topics[0]?.title || workspace.title,
      },
    ];
  }, [attempt.aiReview?.priorities, attempt.topicResults, workspace.title, workspace.topics]);

  // Extract all missed/unanswered objective & partial/unanswered theory items
  const allMissedItems: MissedExamItem[] = useMemo(() => {
    const items: MissedExamItem[] = [];
    attempt.objectiveQuestions.forEach((q, idx) => {
      const selected = attempt.objectiveAnswers[q.id];
      const isUnanswered = selected === undefined;
      const isCorrect = !isUnanswered && selected === q.correctIndex;
      if (isCorrect) return;
      items.push({
        id: `obj-${q.id}`,
        kind: 'objective',
        numberLabel: `Q${idx + 1}`,
        topicTitle: q.topicTitle,
        prompt: q.prompt,
        studentChoice: isUnanswered
          ? 'Unanswered'
          : `${String.fromCharCode(65 + selected)}. ${q.options[selected] || ''}`,
        correctChoice: `${String.fromCharCode(65 + q.correctIndex)}. ${q.options[q.correctIndex] || ''}`,
        feedback: q.explanation,
        statusLabel: isUnanswered ? 'Skipped' : 'Incorrect',
      });
    });

    attempt.theoryQuestions.forEach((q, idx) => {
      const score = attempt.theoryScore?.perQuestion[q.id];
      const earned = score?.marksAwarded ?? 0;
      if (earned >= q.marks) return;
      const qNum = attempt.objectiveQuestions.length + idx + 1;
      const formattedPrompt =
        Array.isArray(q.subParts) && q.subParts.length > 0
          ? q.subParts.map((sp) => `${sp.label} ${sp.prompt}`).join(' ')
          : `${q.partAPrompt} ${q.partBPrompt}`;
      items.push({
        id: `th-${q.id}`,
        kind: 'theory',
        numberLabel: `Q${qNum} (Theory)`,
        topicTitle: q.topicTitle,
        prompt: formattedPrompt,
        feedback: score?.feedback || q.markingGuide,
        statusLabel: `${earned}/${q.marks} marks`,
      });
    });

    return items;
  }, [attempt]);

  const sessionForAttempt: RevisionSession = useMemo(() => {
    const existing = workspace.activeRevisionSession;
    if (existing && existing.sourceAttemptId === attempt.id) {
      return existing;
    }
    return {
      id: `rev-${attempt.id}`,
      sourceAttemptId: attempt.id,
      targetedTopics: priorities.map((p) => `${p.title} (${p.topicTitle})`),
      startedAt: new Date().toISOString(),
      status: 'active',
      activePriorityIndex: 0,
      completedPriorityIndices: [],
      messages: [],
    };
  }, [workspace.activeRevisionSession, attempt.id, priorities]);

  const [messages, setMessages] = useState<ConversationMessage[]>(() => sessionForAttempt.messages || []);
  const [activePriorityIdx, setActivePriorityIdx] = useState<number>(() =>
    Math.min(Math.max(0, sessionForAttempt.activePriorityIndex ?? 0), Math.max(0, priorities.length - 1))
  );
  const [completedIndices, setCompletedIndices] = useState<number[]>(
    () => sessionForAttempt.completedPriorityIndices || []
  );
  const [inputValue, setInputValue] = useState('');
  const [attachedImage, setAttachedImage] = useState<PreparedImageUpload | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingMsgId, setStreamingMsgId] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState('');
  const [mobilePanelOpen, setMobilePanelOpen] = useState(false);
  const [showAllMissed, setShowAllMissed] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [userScrolledUp, setUserScrolledUp] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const autoStartedRef = useRef<string | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const userScrolledUpRef = useRef(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const workspaceRef = useRef(workspace);
  workspaceRef.current = workspace;
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const activePriorityIdxRef = useRef(activePriorityIdx);
  activePriorityIdxRef.current = activePriorityIdx;
  const completedIndicesRef = useRef(completedIndices);
  completedIndicesRef.current = completedIndices;

  const totalEarned = (attempt.objectiveScore?.earned || 0) + (attempt.theoryScore?.earned || 0);
  const totalPossible = (attempt.objectiveScore?.total || 0) + (attempt.theoryScore?.total || 0);
  const overallPercent = totalPossible > 0 ? Math.round((totalEarned / totalPossible) * 100) : 0;
  const scoreSummary = `${totalEarned}/${totalPossible} marks (${overallPercent}%)`;
  const timeUsedLabel = formatDuration(attempt.timeUsedSeconds);

  const activePriority = priorities[activePriorityIdx] || priorities[0];

  const relevantMissedItems = useMemo(() => {
    if (!activePriority) return allMissedItems;
    const matched = allMissedItems.filter((item) =>
      topicMatchesPriority(item.topicTitle, activePriority.topicTitle, activePriority.title)
    );
    return matched.length > 0 ? matched : allMissedItems;
  }, [allMissedItems, activePriority]);

  const displayedMissedItems = showAllMissed ? allMissedItems : relevantMissedItems;
  const allMastered = priorities.length > 0 && completedIndices.length >= priorities.length;
  const masteryPercent = priorities.length > 0 ? Math.round((completedIndices.length / priorities.length) * 100) : 0;
  const owlReaction = useOwlReactionMood();
  const activeStreamingMsg = streamingMsgId ? messages.find((m) => m.id === streamingMsgId) : undefined;
  const isThinkingNow = isStreaming && !(activeStreamingMsg?.markdown || '').trim();
  const revisionOwlMood: ApexOwlMood = owlReaction.mood
    ? owlReaction.mood
    : isThinkingNow
      ? 'thinking'
      : isStreaming
        ? 'teaching'
        : allMastered
          ? 'celebrating'
          : 'focused';

  // Persist revision session state back onto workspace cleanly
  const persistSession = useCallback(
    (nextMessages: ConversationMessage[], nextActiveIdx: number, nextCompleted: number[]) => {
      const ws = workspaceRef.current;
      const uniqueCompleted = Array.from(new Set(nextCompleted)).filter((i) => i >= 0 && i < priorities.length);
      const isComplete = priorities.length > 0 && uniqueCompleted.length >= priorities.length;
      const nextSession: RevisionSession = {
        id: ws.activeRevisionSession?.sourceAttemptId === attempt.id ? ws.activeRevisionSession.id : `rev-${attempt.id}`,
        sourceAttemptId: attempt.id,
        targetedTopics: priorities.map((p) => `${p.title} (${p.topicTitle})`),
        startedAt: ws.activeRevisionSession?.startedAt || new Date().toISOString(),
        status: isComplete ? 'completed' : 'active',
        activePriorityIndex: nextActiveIdx,
        completedPriorityIndices: uniqueCompleted,
        messages: nextMessages,
      };
      onUpdateWorkspace({
        ...ws,
        lastActivityLabel: 'Just now',
        updatedAt: new Date().toISOString(),
        summaryPreview: isComplete
          ? `Targeted revision completed (${uniqueCompleted.length}/${priorities.length} priorities mastered).`
          : `Targeted revision: ${priorities[nextActiveIdx]?.title || 'Priority drill'}.`,
        activeRevisionSession: nextSession,
      });
    },
    [attempt.id, onUpdateWorkspace, priorities]
  );

  // Build rich structured revisionContext for /api/chat
  const buildRevisionContext = useCallback(
    (focusIdx: number, specificMissed?: MissedExamItem): RevisionContextPayload => {
      const focusPrio = priorities[focusIdx] || priorities[0];
      const matched = focusPrio
        ? allMissedItems.filter((item) =>
            topicMatchesPriority(item.topicTitle, focusPrio.topicTitle, focusPrio.title)
          )
        : allMissedItems;
      const pool = specificMissed
        ? [specificMissed, ...matched.filter((m) => m.id !== specificMissed.id)]
        : matched.length > 0
          ? matched
          : allMissedItems;

      return {
        attemptId: attempt.id,
        scoreSummary,
        timeUsedLabel,
        observedPerformance: attempt.aiReview?.observedPerformance?.slice(0, 4),
        hypothesisSummary: attempt.aiReview?.hypothesisSummary,
        activePriority: focusPrio
          ? {
              index: focusIdx,
              title: focusPrio.title,
              priorityLevel: focusPrio.priorityLevel,
              topicTitle: focusPrio.topicTitle,
            }
          : undefined,
        allPriorities: priorities.map((p, idx) => ({
          title: p.title,
          priorityLevel: p.priorityLevel,
          topicTitle: p.topicTitle,
          mastered: completedIndicesRef.current.includes(idx),
        })),
        missedQuestions: pool.slice(0, 5).map((item) => ({
          kind: item.kind,
          topicTitle: item.topicTitle,
          prompt: item.prompt.slice(0, 220),
          studentChoice: item.studentChoice,
          correctChoice: item.correctChoice,
          feedback: item.feedback?.slice(0, 180),
        })),
      };
    },
    [allMissedItems, attempt.aiReview, attempt.id, priorities, scoreSummary, timeUsedLabel]
  );

  const scrollToBottom = useCallback((force = false) => {
    if (force) {
      userScrolledUpRef.current = false;
      setUserScrolledUp(false);
    }
    if (!force && userScrolledUpRef.current) return;
    const el = scrollContainerRef.current;
    if (el) {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    } else {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, []);

  const handleChatScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - (el.scrollTop + el.clientHeight);
    if (distanceFromBottom > 120) {
      userScrolledUpRef.current = true;
      setUserScrolledUp(true);
    } else if (distanceFromBottom <= 50) {
      userScrolledUpRef.current = false;
      setUserScrolledUp(false);
    }
  }, []);

  useEffect(() => {
    scrollToBottom(false);
  }, [messages.length, scrollToBottom]);

  // Core streaming runner for Targeted Revision turns
  const runRevisionTurn = useCallback(
    async (opts: {
      requestType: 'revision' | 'chat';
      studentMessage: string;
      focusIdx: number;
      showUserBubble?: boolean;
      specificMissed?: MissedExamItem;
      image?: PreparedImageUpload | null;
      continuationTargetId?: string;
    }) => {
      if (isStreaming) return;
      setErrorBanner('');

      const ws = workspaceRef.current;
      const focusPrio = priorities[opts.focusIdx] || priorities[0];
      const matchedTopicIdx = ws.topics.findIndex(
        (t) =>
          focusPrio &&
          (t.title.toLowerCase().includes(focusPrio.topicTitle.toLowerCase()) ||
            focusPrio.topicTitle.toLowerCase().includes(t.title.toLowerCase()))
      );
      const topicIdxZeroBased = matchedTopicIdx >= 0 ? matchedTopicIdx : ws.currentTopicIndex;
      const topicObj = ws.topics[topicIdxZeroBased];

      let baseMessages = [...messagesRef.current];
      const nowIso = new Date().toISOString();

      if (opts.showUserBubble && !opts.continuationTargetId) {
        const userMsg: ConversationMessage = {
          id: `rev-u-${Date.now()}`,
          role: 'user',
          kind: 'user_text',
          timestamp: nowIso,
          text: opts.studentMessage,
          attachedImageName: opts.image?.name,
          attachedImageUrl: opts.image?.dataUrl,
        };
        baseMessages = [...baseMessages, userMsg];
      }

      const targetMsgId = opts.continuationTargetId || `rev-t-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const existingPartial = opts.continuationTargetId
        ? baseMessages.find((m) => m.id === opts.continuationTargetId)?.markdown || ''
        : '';

      if (!opts.continuationTargetId) {
        const placeholder: ConversationMessage = {
          id: targetMsgId,
          role: 'tutor',
          kind: 'tutor_stream',
          timestamp: nowIso,
          markdown: '',
          streamingStatus: 'streaming',
          loadingStage: 'thinking',
        };
        baseMessages = [...baseMessages, placeholder];
      } else {
        baseMessages = baseMessages.map((m) =>
          m.id === targetMsgId
            ? { ...m, streamingStatus: 'streaming', loadingStage: 'thinking', errorText: undefined }
            : m
        );
      }

      setMessages(baseMessages);
      messagesRef.current = baseMessages;
      setIsStreaming(true);
      setStreamingMsgId(targetMsgId);

      const controller = new AbortController();
      abortRef.current = controller;

      const recentHistory = baseMessages
        .filter((m) => m.id !== targetMsgId)
        .slice(-6)
        .map((m) => ({
          role: m.role === 'user' ? 'user' : 'assistant',
          text: (m.markdown || m.text || '').slice(0, 750),
        }))
        .filter((m) => m.text.trim().length > 0);

      const payload: StreamTutorRequest = {
        requestId: `rev-req-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        studentId,
        workspaceId: ws.id,
        requestType: opts.requestType,
        continuationMode: opts.continuationTargetId ? 'continue' : 'fresh',
        partialAssistantText: opts.continuationTargetId ? existingPartial : undefined,
        learningStyle,
        studyGoal,
        courseTitle: ws.title,
        courseCode: ws.courseCode,
        institutionContext: ws.institutionContext,
        customInstructions: ws.customInstructions,
        examStyle: ws.examStyle,
        topicIndex: topicIdxZeroBased + 1,
        totalTopics: Math.max(1, ws.topics.length),
        topicTitle: focusPrio?.topicTitle || topicObj?.title || ws.title,
        topicSummary: topicObj?.summary,
        outlineTitles: ws.topics.map((t) => t.title),
        learningState: ws.learningState,
        materials: ws.materials,
        recentHistory,
        studentMessage: opts.studentMessage,
        imageBase64: opts.image?.base64,
        imageMimeType: opts.image?.mimeType,
        revisionPriorities: priorities.map((p) => `${p.title} (${p.topicTitle})`),
        revisionContext: buildRevisionContext(opts.focusIdx, opts.specificMissed),
      };

      let accumulated = existingPartial;
      const stateBox: { value: TutorStreamStatePayload | null } = { value: null };
      let providerMeta: { provider: string; model: string } | undefined;

      try {
        await streamTutorApi(payload, {
          signal: controller.signal,
          onStatus: ({ stage }) => {
            setMessages((prev) =>
              prev.map((m) => (m.id === targetMsgId ? { ...m, loadingStage: stage as TutorLoadingStage } : m))
            );
          },
          onMeta: (meta) => {
            providerMeta = { provider: meta.provider, model: meta.model };
          },
          onToken: (delta) => {
            accumulated += delta;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === targetMsgId
                  ? { ...m, markdown: accumulated, loadingStage: undefined }
                  : m
              )
            );
          },
          onState: (state) => {
            stateBox.value = state;
          },
        });

        const finalState = stateBox.value;
        const finalMessages = messagesRef.current.map((m) =>
          m.id === targetMsgId
            ? {
                ...m,
                markdown: accumulated,
                streamingStatus: 'complete' as const,
                loadingStage: undefined,
                providerMeta,
                citations: finalState?.citations,
                usedGeneralKnowledge: finalState?.usedGeneralKnowledge,
              }
            : m
        );

        let nextCompleted = completedIndicesRef.current;
        if (finalState?.evaluationPassed && !nextCompleted.includes(opts.focusIdx)) {
          nextCompleted = [...nextCompleted, opts.focusIdx];
          setCompletedIndices(nextCompleted);
          completedIndicesRef.current = nextCompleted;
        }

        setMessages(finalMessages);
        messagesRef.current = finalMessages;
        persistSession(finalMessages, opts.focusIdx, nextCompleted);
      } catch (err) {
        const isAbort =
          controller.signal.aborted ||
          (err instanceof Error && (err.name === 'AbortError' || err.message.toLowerCase().includes('abort')));
        const errorText = isAbort
          ? 'Response paused.'
          : err instanceof Error
            ? err.message
            : 'Unable to reach the tutor right now.';

        const finalMessages = messagesRef.current.map((m) =>
          m.id === targetMsgId
            ? {
                ...m,
                markdown: accumulated,
                streamingStatus: isAbort ? ('aborted' as const) : ('error' as const),
                loadingStage: undefined,
                errorText,
              }
            : m
        );
        setMessages(finalMessages);
        messagesRef.current = finalMessages;
        persistSession(finalMessages, opts.focusIdx, completedIndicesRef.current);
        if (!isAbort) setErrorBanner(errorText);
      } finally {
        setIsStreaming(false);
        setStreamingMsgId(null);
        abortRef.current = null;
      }
    },
    [
      buildRevisionContext,
      isStreaming,
      learningStyle,
      persistSession,
      priorities,
      studentId,
      studyGoal,
    ]
  );

  // Auto-launch Priority #1 diagnostic drill on first open of a fresh session
  useEffect(() => {
    if (messages.length > 0) return;
    if (autoStartedRef.current === attempt.id) return;
    autoStartedRef.current = attempt.id;
    const firstPrio = priorities[0];
    void runRevisionTurn({
      requestType: 'revision',
      focusIdx: 0,
      showUserBubble: false,
      studentMessage: firstPrio
        ? `Start targeted revision for Priority 1: ${firstPrio.title} (${firstPrio.topicTitle}).`
        : 'Start targeted revision based on my practice exam AI Review.',
    });
  }, [attempt.id, messages.length, priorities, runRevisionTurn]);

  // Cleanup active stream on unmount
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const { isRecording, isTranscribing, recordingSeconds, toggleDictation } = useVoiceDictation({
    onTranscript: (text) => setInputValue((prev) => (prev ? `${prev} ${text}` : text)),
    onError: (msg) => setErrorBanner(msg),
    studentId,
    workspaceId: workspace.id,
  });

  const handleSelectPriority = (idx: number, autoDrill = false) => {
    setActivePriorityIdx(idx);
    activePriorityIdxRef.current = idx;
    persistSession(messagesRef.current, idx, completedIndicesRef.current);
    setMobilePanelOpen(false);

    if (autoDrill && !isStreaming) {
      const target = priorities[idx];
      if (!target) return;
      void runRevisionTurn({
        requestType: 'revision',
        focusIdx: idx,
        showUserBubble: true,
        studentMessage: `Let's focus on Priority ${idx + 1}: ${target.title} (${target.topicTitle}).`,
      });
    }
  };

  const handleToggleMastered = (idx: number) => {
    const exists = completedIndices.includes(idx);
    const next = exists ? completedIndices.filter((i) => i !== idx) : [...completedIndices, idx];
    setCompletedIndices(next);
    completedIndicesRef.current = next;
    persistSession(messagesRef.current, activePriorityIdxRef.current, next);
  };

  const handleDrillMissedQuestion = (item: MissedExamItem) => {
    if (isStreaming) return;
    setMobilePanelOpen(false);
    void runRevisionTurn({
      requestType: 'chat',
      focusIdx: activePriorityIdx,
      showUserBubble: true,
      specificMissed: item,
      studentMessage: `Walk me through ${item.numberLabel} (${item.topicTitle}) that I ${
        item.statusLabel.toLowerCase() === 'skipped' ? 'left unanswered' : 'missed'
      }: "${item.prompt.slice(0, 150)}"`,
    });
  };

  const handleSendSubmit = (e?: FormEvent) => {
    e?.preventDefault();
    const trimmed = inputValue.trim();
    if ((!trimmed && !attachedImage) || isStreaming) return;
    const msgToSend = trimmed || 'Please review my handwritten attempt and tell me where I went right or wrong.';
    const imgToSend = attachedImage;
    setInputValue('');
    setAttachedImage(null);
    void runRevisionTurn({
      requestType: 'chat',
      focusIdx: activePriorityIdx,
      showUserBubble: true,
      studentMessage: msgToSend,
      image: imgToSend,
    });
  };

  const handleImagePick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const prepared = await prepareImageUpload(file);
      setAttachedImage(prepared);
      setErrorBanner('');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to attach image.');
    }
  };

  const handleStopStream = () => {
    abortRef.current?.abort();
  };

  const handleContinueMessage = (msgId: string) => {
    if (isStreaming) return;
    void runRevisionTurn({
      requestType: 'chat',
      focusIdx: activePriorityIdx,
      showUserBubble: false,
      studentMessage: 'Continue seamlessly from where you paused.',
      continuationTargetId: msgId,
    });
  };

  const handleCopyMessage = async (msgId: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(msgId);
      setTimeout(() => setCopiedId((curr) => (curr === msgId ? null : curr)), 1800);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  const nextUnmasteredIdx = useMemo(() => {
    for (let i = 0; i < priorities.length; i++) {
      if (i !== activePriorityIdx && !completedIndices.includes(i)) return i;
    }
    return -1;
  }, [activePriorityIdx, completedIndices, priorities.length]);

  const diagnosticRailContent = (
    <div className="flex flex-col gap-5 p-4 md:p-5">
      {/* Attempt Diagnostic Card */}
      <section className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 flex flex-col gap-3">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">
            Exam diagnostic
          </h2>
          <span className="font-mono text-mono-sm text-light-primary dark:text-dark-primary tabular-nums font-medium">
            {scoreSummary}
          </span>
        </div>

        <p className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
          Time used: {timeUsedLabel}
          {attempt.objectiveScore
            ? ` · ${attempt.objectiveScore.correct} correct · ${attempt.objectiveScore.incorrect} wrong · ${attempt.objectiveScore.unanswered} skipped`
            : ''}
        </p>

        {attempt.aiReview?.observedPerformance && attempt.aiReview.observedPerformance.length > 0 && (
          <ul className="flex flex-col gap-1.5 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface border-t border-light-outline-variant/60 dark:border-dark-outline-variant/60 pt-2.5">
            {attempt.aiReview.observedPerformance.slice(0, 3).map((obs, idx) => (
              <li key={idx} className="leading-snug">
                <span className="font-medium">{obs.label}: </span>
                <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">{obs.detail}</span>
              </li>
            ))}
          </ul>
        )}

        {attempt.aiReview?.hypothesisSummary && (
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed border-t border-light-outline-variant/60 dark:border-dark-outline-variant/60 pt-2.5">
            {attempt.aiReview.hypothesisSummary}
          </p>
        )}
      </section>

      {/* Priority Revision Checklist */}
      <section className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">
            Priority checklist
          </h2>
          <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
            {completedIndices.length}/{priorities.length} mastered
          </span>
        </div>

        <div className="h-1.5 w-full rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high overflow-hidden">
          <div
            className="h-full rounded-full bg-light-primary dark:bg-dark-primary transition-all duration-300"
            style={{ width: `${masteryPercent}%` }}
          />
        </div>

        <div className="flex flex-col gap-2 pt-0.5">
          {priorities.map((pr, idx) => {
            const isActive = idx === activePriorityIdx;
            const isMastered = completedIndices.includes(idx);
            return (
              <div
                key={`${pr.topicTitle}-${idx}`}
                className={`rounded-md border p-3 transition-colors ${
                  isActive
                    ? 'border-light-primary dark:border-dark-primary bg-light-surface-container-lowest dark:bg-dark-surface-container-low'
                    : 'border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low/60 dark:bg-dark-surface-container/60 hover:bg-light-surface-container-lowest dark:hover:bg-dark-surface-container-low'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleToggleMastered(idx)}
                    aria-label={isMastered ? `Unmark priority ${idx + 1} mastered` : `Mark priority ${idx + 1} mastered`}
                    className={`mt-0.5 shrink-0 transition-colors ${
                      isMastered
                        ? 'text-light-primary dark:text-dark-primary'
                        : 'text-light-on-surface-variant/60 dark:text-dark-on-surface-variant/60 hover:text-light-primary dark:hover:text-dark-primary'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[20px]">
                      {isMastered ? 'check_circle' : 'radio_button_unchecked'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSelectPriority(idx, false)}
                    className="flex-1 text-left min-w-0 flex flex-col gap-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                        Priority {idx + 1}
                      </span>
                      <span
                        className={`font-label text-label-sm shrink-0 ${
                          isMastered
                            ? 'text-light-primary dark:text-dark-primary'
                            : pr.priorityLevel === 'High priority'
                              ? 'text-light-error dark:text-dark-error'
                              : 'text-light-secondary dark:text-dark-secondary'
                        }`}
                      >
                        {isMastered ? 'Mastered' : pr.priorityLevel}
                      </span>
                    </div>
                    <p
                      className={`font-body text-body-sm leading-snug ${
                        isMastered
                          ? 'line-through text-light-on-surface-variant dark:text-dark-on-surface-variant'
                          : 'text-light-on-surface dark:text-dark-on-surface font-medium'
                      }`}
                    >
                      {pr.title}
                    </p>
                    <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                      {pr.topicTitle}
                    </span>
                  </button>
                </div>

                {isActive && !isMastered && (
                  <div className="mt-2.5 pt-2 border-t border-light-outline-variant/60 dark:border-dark-outline-variant/60 flex items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={isStreaming}
                      onClick={() => handleSelectPriority(idx, true)}
                      className="inline-flex items-center gap-1.5 rounded-full bg-light-primary/10 dark:bg-dark-primary/15 text-light-primary dark:text-dark-primary px-3 py-1 font-label text-label-sm hover:bg-light-primary/20 dark:hover:bg-dark-primary/25 disabled:opacity-50 whitespace-nowrap"
                    >
                      <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                        play_arrow
                      </span>
                      <span>Drill this priority</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Actual Missed / Skipped Exam Items */}
      {allMissedItems.length > 0 && (
        <section className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">
              Missed exam items
            </h2>
            {allMissedItems.length > relevantMissedItems.length && (
              <button
                type="button"
                onClick={() => setShowAllMissed((v) => !v)}
                className="font-label text-label-sm text-light-primary dark:text-dark-primary hover:underline whitespace-nowrap"
              >
                {showAllMissed ? 'Active priority only' : `Show all (${allMissedItems.length})`}
              </button>
            )}
          </div>

          <div className="flex flex-col gap-2">
            {displayedMissedItems.slice(0, showAllMissed ? 18 : 6).map((item) => (
              <article
                key={item.id}
                className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-3 flex flex-col gap-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-label text-label-sm text-light-on-surface dark:text-dark-on-surface tabular-nums">
                    {item.numberLabel} · {item.statusLabel}
                  </span>
                  <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate max-w-[160px]">
                    {item.topicTitle}
                  </span>
                </div>
                <p className="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface line-clamp-3 leading-snug">
                  {item.prompt}
                </p>
                {item.kind === 'objective' && (
                  <p className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant line-clamp-2">
                    Yours: {item.studentChoice} · Key: {item.correctChoice}
                  </p>
                )}
                <div className="pt-1 flex justify-end">
                  <button
                    type="button"
                    disabled={isStreaming}
                    onClick={() => handleDrillMissedQuestion(item)}
                    className="inline-flex items-center gap-1 font-label text-label-sm text-light-primary dark:text-dark-primary hover:underline disabled:opacity-50 whitespace-nowrap"
                  >
                    <span>Walk me through this</span>
                    <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                      arrow_forward
                    </span>
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );

  return (
    <div className="h-[100dvh] flex flex-col bg-light-surface dark:bg-dark-surface overflow-hidden">
      {/* Top Studio Header */}
      <header className="shrink-0 z-30 pt-[env(safe-area-inset-top)] bg-light-surface dark:bg-dark-surface border-b border-light-outline-variant dark:border-dark-outline-variant">
        <div className="w-full px-3 md:px-5 h-14 md:h-16 flex items-center justify-between gap-2 md:gap-4">
          <div className="flex items-center gap-2 md:gap-3 min-w-0">
            <button
              type="button"
              onClick={onBackToResults}
              aria-label="Back to exam results"
              className="inline-flex items-center justify-center w-9 h-9 rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container shrink-0"
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                arrow_back
              </span>
            </button>

            <div className="min-w-0 flex flex-col">
              <h1 className="font-headline text-title-md md:text-headline-sm text-light-on-surface dark:text-dark-on-surface truncate">
                {workspace.courseCode || workspace.title} — Targeted Revision
              </h1>
              <p className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate tabular-nums">
                Score {scoreSummary} · {completedIndices.length}/{priorities.length} priorities mastered
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setMobilePanelOpen((v) => !v)}
              className="md:hidden min-h-[36px] inline-flex items-center gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container px-2.5 sm:px-3 py-1.5 font-label text-label-sm text-light-on-surface dark:text-dark-on-surface whitespace-nowrap shrink-0"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                analytics
              </span>
              <span>Plan ({completedIndices.length}/{priorities.length})</span>
            </button>

            <button
              type="button"
              onClick={onBackToStudySpace}
              className="hidden lg:inline-flex items-center gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-3.5 py-1.5 font-label text-label-md hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high whitespace-nowrap shrink-0"
            >
              <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                menu_book
              </span>
              <span>Study Space</span>
            </button>

            <button
              type="button"
              onClick={onRetakeExam}
              className="min-h-[36px] inline-flex items-center gap-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-3 sm:px-4 py-1.5 md:py-2 font-label text-label-sm sm:text-label-md hover:bg-light-primary-container whitespace-nowrap shrink-0"
            >
              <span className="material-symbols-outlined text-[16px] sm:text-[17px]" aria-hidden="true">
                quiz
              </span>
              <span className="sm:hidden">Retake</span>
              <span className="hidden sm:inline">Retake exam</span>
            </button>
          </div>
        </div>
      </header>

      {/* Two-Zone Revision Clinic Body */}
      <div className="flex-1 min-h-0 flex relative overflow-hidden">
        {/* Tablet & Desktop Diagnostic & Priority Rail */}
        <aside className="hidden md:block w-[290px] lg:w-[360px] xl:w-[380px] shrink-0 border-r border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low/50 dark:bg-dark-surface-container/30 overflow-y-auto">
          {diagnosticRailContent}
        </aside>

        {/* Mobile Diagnostic Drawer */}
        {mobilePanelOpen && (
          <div className="md:hidden fixed inset-0 z-40 flex">
            <div
              className="fixed inset-0 bg-black/40"
              onClick={() => setMobilePanelOpen(false)}
              aria-hidden="true"
            />
            <div className="relative z-10 w-[90vw] max-w-sm sm:max-w-md h-full bg-light-surface dark:bg-dark-surface border-r border-light-outline-variant dark:border-dark-outline-variant flex flex-col overflow-hidden shadow-xl">
              <div className="h-14 px-4 border-b border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between shrink-0">
                <span className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">
                  Exam Diagnostic &amp; Plan
                </span>
                <button
                  type="button"
                  onClick={() => setMobilePanelOpen(false)}
                  aria-label="Close diagnostic panel"
                  className="w-10 h-10 inline-flex items-center justify-center rounded-full hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
                >
                  <span className="material-symbols-outlined text-[20px]">close</span>
                </button>
              </div>
              <div className="flex-1 overflow-y-auto pb-4">{diagnosticRailContent}</div>
              <div className="shrink-0 border-t border-light-outline-variant dark:border-dark-outline-variant px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-light-surface-container-lowest dark:bg-dark-surface-container-low">
                <button
                  type="button"
                  onClick={() => {
                    setMobilePanelOpen(false);
                    onBackToStudySpace();
                  }}
                  className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface px-4 py-2 font-label text-label-md hover:bg-light-surface-container-low"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    menu_book
                  </span>
                  <span>Back to Study Space</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Dedicated Revision Chat Column */}
        <main className="flex-1 min-w-0 flex flex-col bg-light-surface dark:bg-dark-surface">
          {/* Active Focus Strip */}
          {activePriority && (
            <div className="shrink-0 border-b border-light-outline-variant/70 dark:border-dark-outline-variant/70 bg-light-surface-container-lowest/80 dark:bg-dark-surface-container-low/80 px-4 md:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 flex items-center gap-2.5">
                <ApexOwlAvatar mood={revisionOwlMood} size="xs" />
                <p className="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface truncate">
                  <span className="font-semibold">Focus #{activePriorityIdx + 1}: </span>
                  {activePriority.title}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleToggleMastered(activePriorityIdx)}
                  className="inline-flex items-center gap-1 rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-3 py-1 font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container whitespace-nowrap"
                >
                  <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                    {completedIndices.includes(activePriorityIdx) ? 'check_circle' : 'task_alt'}
                  </span>
                  <span>
                    {completedIndices.includes(activePriorityIdx) ? 'Mastered' : 'Mark mastered'}
                  </span>
                </button>
                {nextUnmasteredIdx !== -1 && (
                  <button
                    type="button"
                    disabled={isStreaming}
                    onClick={() => handleSelectPriority(nextUnmasteredIdx, true)}
                    className="inline-flex items-center gap-1 rounded-full bg-light-secondary-container text-light-on-secondary-container px-3 py-1 font-label text-label-sm hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
                  >
                    <span>Next priority</span>
                    <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                      arrow_forward
                    </span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Scrollable Revision Conversation */}
          <div
            ref={scrollContainerRef}
            onScroll={handleChatScroll}
            className="flex-1 overflow-y-auto overflow-x-hidden px-4 md:px-6 py-5 md:py-6"
          >
            <div className="max-w-3xl mx-auto flex flex-col gap-5 min-w-0">
              {errorBanner && (
                <div
                  role="alert"
                  className="rounded-md bg-light-error-container text-light-on-error-container px-4 py-3 font-body text-body-sm flex items-center justify-between gap-3"
                >
                  <span className="min-w-0 break-words">{errorBanner}</span>
                  <button
                    type="button"
                    onClick={() => setErrorBanner('')}
                    aria-label="Dismiss error"
                    className="shrink-0 opacity-80 hover:opacity-100"
                  >
                    <span className="material-symbols-outlined text-[18px]">close</span>
                  </button>
                </div>
              )}

              {messages.map((msg) => {
                const isUser = msg.role === 'user';
                if (isUser) {
                  return (
                    <div key={msg.id} className="flex justify-end">
                      <div className="max-w-[88%] sm:max-w-[85%] rounded-2xl bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-4 py-3 flex flex-col gap-2 min-w-0">
                        {msg.attachedImageUrl && (
                          <img
                            src={msg.attachedImageUrl}
                            alt={msg.attachedImageName || 'Attached handwritten work'}
                            className="max-h-56 rounded-md object-contain border border-light-outline-variant dark:border-dark-outline-variant"
                          />
                        )}
                        <p className="font-body text-body-md whitespace-pre-wrap break-words">{msg.text}</p>
                      </div>
                    </div>
                  );
                }

                const isCurrentlyStreaming = isStreaming && streamingMsgId === msg.id;
                const stageLabel =
                  msg.loadingStage === 'searching'
                    ? 'Checking your course materials...'
                    : msg.loadingStage === 'retrieving'
                      ? 'Pulling relevant notes for your missed topics...'
                      : 'Analyzing your exam attempt & preparing drill...';

                return (
                  <article
                    key={msg.id}
                    className="flex flex-col gap-2.5 text-light-on-surface dark:text-dark-on-surface"
                  >
                    {(!msg.markdown || msg.markdown.trim().length === 0) && isCurrentlyStreaming ? (
                      <div className="py-1.5" role="status">
                        <ApexOwlStatusPill mood="thinking" label={stageLabel} size="sm" />
                      </div>
                    ) : (
                      <div className="min-w-0 flex flex-col gap-2">
                        <div className="flex items-center gap-2">
                          <ApexOwlAvatar
                            mood={
                              isCurrentlyStreaming
                                ? 'teaching'
                                : /\b(mastered|nailed it|great job|well done|spot on)\b/i.test(msg.markdown || '')
                                  ? 'celebrating'
                                  : 'focused'
                            }
                            size="xs"
                            decorative
                          />
                          <span className="font-label text-xs font-semibold text-light-on-surface dark:text-dark-on-surface">
                            ApexStudy AI
                          </span>
                          <span className="font-body text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                            · Revision Coach
                          </span>
                        </div>
                        <MarkdownRenderer content={msg.markdown || ''} isStreaming={isCurrentlyStreaming} />
                        {isCurrentlyStreaming && (
                          <div className="pt-1" role="status">
                            <ApexOwlStatusPill mood="teaching" label="Coaching step by step..." size="xs" />
                          </div>
                        )}
                      </div>
                    )}

                    {msg.errorText && (
                      <div className="flex flex-wrap items-center gap-3 pt-1">
                        <span className="font-body text-body-sm text-light-error dark:text-dark-error">
                          {msg.errorText}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleContinueMessage(msg.id)}
                          className="inline-flex items-center gap-1 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-3.5 py-1 font-label text-label-sm"
                        >
                          <span className="material-symbols-outlined text-[15px]">resume</span>
                          <span>Continue</span>
                        </button>
                      </div>
                    )}

                    {!isCurrentlyStreaming && msg.markdown && msg.markdown.trim().length > 0 && (
                      <div className="flex items-center gap-3 pt-0.5 text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        <button
                          type="button"
                          onClick={() => void handleCopyMessage(msg.id, msg.markdown || '')}
                          className="inline-flex items-center gap-1 font-label text-label-sm hover:text-light-on-surface dark:hover:text-dark-on-surface"
                        >
                          <span className="material-symbols-outlined text-[15px]">
                            {copiedId === msg.id ? 'check' : 'content_copy'}
                          </span>
                          <span>{copiedId === msg.id ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}

              {/* All Priorities Mastered Completion Card */}
              {allMastered && !isStreaming && (
                <section className="rounded-md border border-light-primary/40 dark:border-dark-primary/40 bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <ApexOwlAvatar mood="celebrating" size="md" />
                    <div className="flex flex-col gap-1 min-w-0">
                      <div className="flex items-center gap-2 text-light-primary dark:text-dark-primary">
                        <span className="material-symbols-outlined text-[20px]">verified</span>
                        <h3 className="font-headline text-title-md">All revision priorities mastered</h3>
                      </div>
                      <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        You have worked through every weak area from your {scoreSummary} attempt. Retake a fresh practice exam to lock in your score gain.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onRetakeExam}
                    className="inline-flex items-center justify-center gap-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-2.5 font-label text-label-md hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
                  >
                    <span className="material-symbols-outlined text-[18px]">quiz</span>
                    <span>Retake Practice Exam</span>
                  </button>
                </section>
              )}

              <div ref={messagesEndRef} />
            </div>
          </div>

          {/* Quick Revision Prompts & Composer */}
          <div className="relative shrink-0 border-t border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface px-3 md:px-6 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <div className="max-w-3xl mx-auto flex flex-col gap-2">
              {userScrolledUp && messages.length > 0 && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => scrollToBottom(true)}
                    className="min-h-[32px] inline-flex items-center gap-1 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary shadow-sm px-3 py-1 font-label text-xs hover:opacity-90 transition-opacity whitespace-nowrap"
                  >
                    <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                      arrow_downward
                    </span>
                    <span>Latest</span>
                  </button>
                </div>
              )}
              {/* Focused Quick Actions */}
              <div className="flex items-center gap-2 overflow-x-auto pb-0.5 no-scrollbar">
                <button
                  type="button"
                  disabled={isStreaming}
                  onClick={() =>
                    void runRevisionTurn({
                      requestType: 'chat',
                      focusIdx: activePriorityIdx,
                      showUserBubble: true,
                      studentMessage: `Give me a fresh 2-question university re-test on ${activePriority?.topicTitle || workspace.title} so I can prove I've mastered this priority.`,
                    })
                  }
                  className="rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container px-3 py-1 font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  Fresh re-test quiz
                </button>
                {relevantMissedItems[0] && (
                  <button
                    type="button"
                    disabled={isStreaming}
                    onClick={() => handleDrillMissedQuestion(relevantMissedItems[0])}
                    className="rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container px-3 py-1 font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    Explain {relevantMissedItems[0].numberLabel} I missed
                  </button>
                )}
                <button
                  type="button"
                  disabled={isStreaming}
                  onClick={() =>
                    void runRevisionTurn({
                      requestType: 'chat',
                      focusIdx: activePriorityIdx,
                      showUserBubble: true,
                      studentMessage: 'Show me a step-by-step worked example and the most common exam trap for this topic.',
                    })
                  }
                  className="rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container px-3 py-1 font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  Worked example &amp; traps
                </button>
              </div>

              {attachedImage && (
                <div className="flex items-center gap-2 rounded-md border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container px-3 py-2">
                  <img
                    src={attachedImage.dataUrl}
                    alt={attachedImage.name}
                    className="w-10 h-10 rounded object-cover shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-label text-label-sm text-light-on-surface dark:text-dark-on-surface truncate">
                      {attachedImage.name}
                    </p>
                    <p className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      {attachedImage.sizeLabel}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAttachedImage(null)}
                    aria-label="Remove attached image"
                    className="w-8 h-8 inline-flex items-center justify-center rounded-full hover:bg-black/5"
                  >
                    <span className="material-symbols-outlined text-[18px]">close</span>
                  </button>
                </div>
              )}

              {owlReaction.mood && owlReaction.note && (
                <div className="flex justify-start pl-1" role="status" aria-live="polite">
                  <ApexOwlStatusPill
                    mood={owlReaction.mood}
                    label={owlReaction.note}
                    size="xs"
                    className="shadow-sm"
                  />
                </div>
              )}

              <form
                onSubmit={handleSendSubmit}
                className="flex items-end gap-2 rounded-2xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low px-3 py-2 focus-within:border-light-primary dark:focus-within:border-dark-primary transition-colors"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleImagePick}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={isStreaming}
                  onClick={() => fileInputRef.current?.click()}
                  aria-label="Upload handwritten working"
                  title="Upload photo of handwritten working"
                  className="w-9 h-9 inline-flex items-center justify-center rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container disabled:opacity-50 shrink-0"
                >
                  <span className="material-symbols-outlined text-[20px]">add_photo_alternate</span>
                </button>

                {userSettings.voiceDictation && (
                  <button
                    type="button"
                    disabled={isStreaming || isTranscribing}
                    onClick={() => void toggleDictation()}
                    aria-label={isRecording ? 'Stop voice recording' : 'Voice dictation'}
                    className={`w-9 h-9 inline-flex items-center justify-center rounded-full shrink-0 transition-colors ${
                      isRecording
                        ? 'bg-light-error text-white'
                        : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[20px]">
                      {isTranscribing ? 'hourglass_top' : isRecording ? 'stop' : 'mic'}
                    </span>
                  </button>
                )}

                <textarea
                  value={inputValue}
                  onChange={(e) => setInputValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSendSubmit();
                    }
                  }}
                  rows={1}
                  placeholder={
                    isRecording
                      ? `Listening (${recordingSeconds}s)...`
                      : `Ask about ${activePriority?.topicTitle || 'this priority'} or paste your answer...`
                  }
                  className="flex-1 min-w-0 max-h-32 overflow-y-auto no-scrollbar resize-none bg-transparent py-1.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant/70 dark:placeholder:text-dark-on-surface-variant/70 focus:outline-none"
                />

                {isStreaming ? (
                  <button
                    type="button"
                    onClick={handleStopStream}
                    aria-label="Stop generating"
                    className="w-9 h-9 inline-flex items-center justify-center rounded-full bg-light-error-container text-light-on-error-container hover:opacity-90 shrink-0"
                  >
                    <span className="material-symbols-outlined text-[20px]">stop</span>
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!inputValue.trim() && !attachedImage}
                    aria-label="Send message"
                    className="w-9 h-9 inline-flex items-center justify-center rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary disabled:opacity-40 hover:opacity-90 transition-opacity shrink-0"
                  >
                    <span className="material-symbols-outlined text-[19px]">arrow_upward</span>
                  </button>
                )}
              </form>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
