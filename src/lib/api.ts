import {
  AIReviewReport,
  EvaluationFeedback,
  ExamFormat,
  ExamQuestionObjective,
  ExamQuestionTheory,
  LearningState,
  LessonPayload,
  TutorLoadingStage,
  TutorStreamStatePayload,
  UploadedMaterial,
} from '../types';

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export interface StreamTutorRequest {
  requestId?: string;
  idempotencyKey?: string;
  studentId?: string;
  workspaceId?: string;
  continuationMode?: 'fresh' | 'continue';
  partialAssistantText?: string;
  requestType: 'lesson' | 'chat' | 'hint' | 'revision';
  courseTitle: string;
  courseCode?: string;
  institutionContext?: string;
  customInstructions?: string;
  examStyle?: string;
  topicIndex: number;
  totalTopics: number;
  topicTitle: string;
  topicSummary?: string;
  outlineTitles?: string[];
  checkQuestions?: string[];
  learningState?: LearningState;
  materials?: UploadedMaterial[];
  recentHistory?: Array<{ role: string; text: string }>;
  studentMessage: string;
  imageBase64?: string;
  imageMimeType?: string;
  revisionPriorities?: string[];
}

export class StreamApiError extends Error {
  code?: string;
  requestId?: string;
  afterFirstToken: boolean;
  partialPreserved: boolean;

  constructor(
    message: string,
    opts?: { code?: string; requestId?: string; afterFirstToken?: boolean; partialPreserved?: boolean }
  ) {
    super(message);
    this.name = 'StreamApiError';
    this.code = opts?.code;
    this.requestId = opts?.requestId;
    this.afterFirstToken = Boolean(opts?.afterFirstToken);
    this.partialPreserved = Boolean(opts?.partialPreserved);
  }
}

export async function streamTutorApi(
  payload: StreamTutorRequest,
  handlers: {
    onToken: (delta: string) => void;
    onStatus?: (status: { stage: TutorLoadingStage; label?: string }) => void;
    onMeta?: (meta: { provider: string; model: string; retryCount?: number }) => void;
    onState?: (state: TutorStreamStatePayload) => void;
    onUsage?: (usage: {
      inputTokens: number;
      outputTokens: number;
      totalTokens: number;
      model?: string;
      provider?: string;
      estimatedCostUsd?: number;
    }) => void;
    signal?: AbortSignal;
  }
): Promise<void> {
  const res = await fetch('/api/tutor/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: handlers.signal,
  });

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new StreamApiError(data?.error || `Stream request failed (${res.status})`, {
      code: data?.code,
      requestId: data?.requestId,
      afterFirstToken: false,
      partialPreserved: false,
    });
  }

  if (!res.body) {
    throw new Error('Streaming response body is unavailable.');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let receivedDone = false;
  let emittedAnyToken = false;

  const processFrame = (frame: string) => {
    const lines = frame.split('\n');
    let eventName = 'message';
    const dataLines: string[] = [];

    for (const line of lines) {
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }

    if (dataLines.length === 0) return;
    const rawData = dataLines.join('\n');
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(rawData) as Record<string, unknown>;
    } catch {
      return;
    }

    if (eventName === 'token' && typeof parsed.delta === 'string') {
      if (parsed.delta.length > 0) emittedAnyToken = true;
      handlers.onToken(parsed.delta);
    } else if (eventName === 'status' && typeof parsed.stage === 'string') {
      handlers.onStatus?.({
        stage: parsed.stage as TutorLoadingStage,
        label: typeof parsed.label === 'string' ? parsed.label : undefined,
      });
    } else if (eventName === 'meta') {
      handlers.onMeta?.(parsed as unknown as { provider: string; model: string; retryCount?: number });
    } else if (eventName === 'state') {
      handlers.onState?.(parsed as unknown as TutorStreamStatePayload);
    } else if (eventName === 'usage') {
      handlers.onUsage?.(
        parsed as unknown as {
          inputTokens: number;
          outputTokens: number;
          totalTokens: number;
          model?: string;
          provider?: string;
          estimatedCostUsd?: number;
        }
      );
    } else if (eventName === 'error') {
      throw new StreamApiError(typeof parsed.message === 'string' ? parsed.message : 'Streaming failed.', {
        code: typeof parsed.code === 'string' ? parsed.code : undefined,
        requestId: typeof parsed.requestId === 'string' ? parsed.requestId : undefined,
        afterFirstToken: Boolean(parsed.afterFirstToken ?? emittedAnyToken),
        partialPreserved: Boolean(parsed.partialPreserved ?? emittedAnyToken),
      });
    } else if (eventName === 'done') {
      receivedDone = true;
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');

    let boundary = buffer.indexOf('\n\n');
    while (boundary !== -1) {
      const frame = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      if (frame.trim()) {
        processFrame(frame);
      }
      boundary = buffer.indexOf('\n\n');
    }
  }

  if (buffer.trim()) {
    processFrame(buffer);
  }

  if (!receivedDone) {
    throw new StreamApiError('Connection closed before the response finished generating.', {
      code: 'incomplete_stream',
      afterFirstToken: emittedAnyToken,
      partialPreserved: emittedAnyToken,
    });
  }
}

export async function extractMaterialApi(payload: {
  filename: string;
  mimeType: string;
  base64Data?: string;
  textContent?: string;
  fileRole: 'notes' | 'outline' | 'past_questions';
}): Promise<{
  status: 'extracted' | 'failed';
  extractedText?: string;
  label: string;
  errorMessage?: string;
}> {
  return postJson('/api/materials/extract', payload);
}

export async function generateOutlineApi(payload: {
  workspaceName: string;
  courseCode?: string;
  institutionContext?: string;
  materials: UploadedMaterial[];
}): Promise<{
  origin: 'provided' | 'inferred';
  topics: Array<{ title: string; summary: string; sourceRef: string }>;
}> {
  return postJson('/api/outlines/generate', payload);
}

export async function generateLessonApi(payload: {
  courseTitle: string;
  courseCode?: string;
  institutionContext?: string;
  customInstructions?: string;
  examStyle?: string;
  topicIndex: number;
  totalTopics: number;
  topicTitle: string;
  topicSummary?: string;
  groundingContext?: string;
}): Promise<{ lesson: LessonPayload }> {
  return postJson('/api/tutor/lesson', payload);
}

export async function sendTutorMessageApi(payload: {
  mode: 'auto' | 'evaluate' | 'hint' | 'revision';
  courseTitle: string;
  topicTitle: string;
  topicIndex: number;
  totalTopics: number;
  checkQuestions?: string[];
  studentMessage: string;
  imageBase64?: string;
  imageMimeType?: string;
  recentHistory?: Array<{ role: string; text: string }>;
  groundingContext?: string;
  revisionPriorities?: string[];
}): Promise<
  | { kind: 'hint'; hintText: string }
  | {
      kind: 'revision';
      revision: {
        heading: string;
        explanationParagraphs: string[];
        practiceQuestions: string[];
      };
    }
  | {
      kind: 'followup';
      answerParagraphs?: string[];
      continuityTopicTitle?: string;
    }
  | ({ kind: 'evaluation' } & EvaluationFeedback)
> {
  return postJson('/api/tutor/respond', payload);
}

export async function generateExamQuestionsApi(payload: {
  courseTitle: string;
  courseCode?: string;
  mode?: 'exam' | 'quiz';
  format: ExamFormat;
  questionCount: number;
  objectiveCount?: number;
  theoryCount?: number;
  topics: string[];
  coveredTopics?: string[];
  sparseTopics?: string[];
  groundingContext?: string;
  pastQuestionsContext?: string;
}): Promise<{
  objectiveQuestions: Array<
    Omit<ExamQuestionObjective, 'id' | 'kind' | 'topicId' | 'marks' | 'provenance' | 'provenanceNote'> & {
      sourceBasis?: 'past_paper_style' | 'course_note_practice';
    }
  >;
  theoryQuestions: Array<
    Omit<ExamQuestionTheory, 'id' | 'kind' | 'topicId' | 'marks' | 'provenance' | 'provenanceNote'> & {
      sourceBasis?: 'past_paper_style' | 'course_note_practice';
    }
  >;
}> {
  return postJson('/api/exams/generate', payload);
}

export async function transcribeAudioApi(payload: {
  audioBase64: string;
  mimeType: string;
  filename?: string;
  language?: string;
  studentId?: string;
  workspaceId?: string;
}): Promise<{ text: string; provider: string; model: string }> {
  return postJson('/api/audio/transcribe', payload);
}

export async function gradeTheoryApi(payload: {
  items: Array<{
    id: string;
    topicTitle: string;
    partAPrompt: string;
    partBPrompt: string;
    subParts?: Array<{ label: string; prompt: string; marks: number }>;
    maxMarks: number;
    markingGuide: string;
    studentAnswer: string;
    imageBase64?: string;
    imageMimeType?: string;
  }>;
}): Promise<{
  graded: Array<{ id: string; marksAwarded: number; maxMarks: number; feedback: string }>;
}> {
  return postJson('/api/exams/grade-theory', payload);
}

export async function generateAIReviewApi(payload: {
  courseTitle: string;
  attemptSummary: unknown;
}): Promise<{ review: Omit<AIReviewReport, 'attemptId' | 'createdAt'> }> {
  return postJson('/api/exams/review', payload);
}
