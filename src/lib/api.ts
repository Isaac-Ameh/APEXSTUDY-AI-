import {
  AIReviewReport,
  EvaluationFeedback,
  ExamFormat,
  ExamQuestionObjective,
  ExamQuestionTheory,
  LessonPayload,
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
  format: ExamFormat;
  questionCount: number;
  topics: string[];
  groundingContext?: string;
}): Promise<{
  objectiveQuestions: Array<
    Omit<ExamQuestionObjective, 'id' | 'kind' | 'topicId' | 'marks' | 'provenance' | 'provenanceNote'>
  >;
  theoryQuestions: Array<
    Omit<ExamQuestionTheory, 'id' | 'kind' | 'topicId' | 'marks' | 'provenance' | 'provenanceNote'>
  >;
}> {
  return postJson('/api/exams/generate', payload);
}

export async function gradeTheoryApi(payload: {
  items: Array<{
    id: string;
    topicTitle: string;
    partAPrompt: string;
    partBPrompt: string;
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
