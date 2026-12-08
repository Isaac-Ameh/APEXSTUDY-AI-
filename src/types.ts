export type AppView =
  | 'loading'
  | 'auth'
  | 'home'
  | 'workspaces'
  | 'explore'
  | 'create-workspace'
  | 'learning'
  | 'exam-setup'
  | 'exam-active'
  | 'exam-results'
  | 'settings';

export type ExamFormat = 'objective' | 'theory' | 'mixed';
export type AssessmentPreference = 'theory' | 'objective' | 'both' | 'unsure';
export type DisciplineCategory =
  | 'All disciplines'
  | 'AI & Quantum'
  | 'Life Sciences'
  | 'Law & Policy'
  | 'Economics';

export interface UserSettings {
  defaultExamFormat: ExamFormat;
  mathSymbolHelperBar: boolean;
  voiceDictation: boolean;
  studyReminders: boolean;
  theme: 'light' | 'dark';
}

export interface UserAccount {
  id: string;
  fullName: string;
  email: string;
  institution: string;
  studyLevel: string;
  initials: string;
  planName: string;
  planStatus: string;
  renewsOn: string;
  isFirstTimeSeed?: boolean;
  settings: UserSettings;
  createdAt: string;
}

export interface OutlineTopic {
  id: string;
  order: number;
  title: string;
  summary: string;
  sourceRef?: string;
  status: 'not_started' | 'in_progress' | 'completed';
  masteryPercent?: number;
}

export interface UploadedMaterial {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  role: 'notes' | 'outline' | 'past_questions';
  status: 'processing' | 'extracted' | 'failed';
  label: string;
  extractedText?: string;
  errorMessage?: string;
}

export interface LessonFormulaRow {
  expression: string;
  note: string;
}

export interface LessonSection {
  heading: string;
  paragraphs: string[];
  formulaRows?: LessonFormulaRow[];
  matrixExample?: {
    leftLabel: string;
    leftRows: string[][];
    rightLabel: string;
    rightRows: string[][];
  };
  workedSteps?: string[];
}

export interface DiagramPayload {
  title: string;
  subtitle: string;
  topGroupLabel: string;
  topBlocks: string[];
  nodes: Array<{
    title: string;
    lines: string[];
  }>;
  caption: string;
}

export interface LessonPayload {
  topicTitle: string;
  subtitle: string;
  groundingSource: string;
  sections: LessonSection[];
  diagram?: DiagramPayload;
  recapTitle: string;
  recapRows: Array<{ concept: string; takeaway: string }>;
  checkFormatLabel: string;
  checkQuestions: string[];
}

export interface EvaluationFeedback {
  passed: boolean;
  badgeText: string;
  summaryLine: string;
  itemFeedback: Array<{
    label: string;
    isCorrect: boolean;
    text: string;
  }>;
  reteachingHeading?: string;
  reteachingBody?: string;
  recheckQuestion?: string;
}

export interface ConversationMessage {
  id: string;
  role: 'user' | 'tutor' | 'system';
  kind:
    | 'orientation'
    | 'user_text'
    | 'lesson'
    | 'diagram_followup'
    | 'evaluation'
    | 'hint'
    | 'revision'
    | 'course_complete';
  timestamp: string;
  topicId?: string;
  text?: string;
  attachedImageName?: string;
  attachedImageUrl?: string;
  lesson?: LessonPayload;
  diagram?: DiagramPayload;
  answerParagraphs?: string[];
  continuityTopicTitle?: string;
  continuityPrompt?: string;
  evaluation?: EvaluationFeedback;
  revisionData?: {
    heading: string;
    explanationParagraphs: string[];
    practiceQuestions: string[];
  };
}

export interface Workspace {
  id: string;
  ownerId: string;
  title: string;
  courseCode: string;
  institutionContext: string;
  sourceType: 'prepared' | 'personal';
  preparedCourseId?: string;
  examStyle: AssessmentPreference;
  customInstructions?: string;
  statusBadge: 'Check pending' | 'Prepared course' | 'Personal notes' | 'Outline ready' | 'Course complete';
  lastActivityLabel: string;
  updatedAt: string;
  summaryPreview: string;
  outlineConfirmed: boolean;
  outlineOrigin: 'prepared' | 'provided' | 'inferred';
  currentTopicIndex: number; // 0-based index
  pendingCheckQuestions: string[];
  materials: UploadedMaterial[];
  topics: OutlineTopic[];
  messages: ConversationMessage[];
  examAttempts: ExamAttempt[];
  activeRevisionSession?: {
    id: string;
    sourceAttemptId: string;
    targetedTopics: string[];
    startedAt: string;
    status: 'active' | 'completed';
  };
}

export interface ExamQuestionObjective {
  id: string;
  kind: 'objective';
  topicId: string;
  topicTitle: string;
  marks: number;
  prompt: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  provenance: 'verified_past_question' | 'generated_practice';
  provenanceNote: string;
}

export interface ExamQuestionTheory {
  id: string;
  kind: 'theory';
  topicId: string;
  topicTitle: string;
  marks: number;
  partAPrompt: string;
  partAMarks: number;
  partBPrompt: string;
  partBMarks: number;
  markingGuide: string;
  provenance: 'verified_past_question' | 'generated_practice';
  provenanceNote: string;
}

export interface ExamConfig {
  format: ExamFormat;
  selectedTopicIds: string[];
  questionCount: number;
  timeLimitMinutes: number | null; // null = Untimed
}

export interface TopicPerformance {
  topicTitle: string;
  earnedMarks: number;
  totalMarks: number;
  percent: number;
}

export interface AIReviewReport {
  attemptId: string;
  createdAt: string;
  observedPerformance: Array<{ label: string; detail: string }>;
  hypothesisSummary: string;
  priorities: Array<{ title: string; priorityLevel: string; topicTitle: string }>;
}

export interface ExamAttempt {
  id: string;
  workspaceId: string;
  config: ExamConfig;
  startedAt: string;
  submittedAt?: string;
  timeUsedSeconds: number;
  timeLimitSeconds: number | null;
  status: 'in_progress' | 'submitted' | 'expired';
  objectiveQuestions: ExamQuestionObjective[];
  theoryQuestions: ExamQuestionTheory[];
  objectiveAnswers: Record<string, number>; // questionId -> optionIndex
  theoryAnswers: Record<
    string,
    {
      text: string;
      attachmentName?: string;
      attachmentBase64?: string;
      attachmentMimeType?: string;
      attachmentSizeLabel?: string;
    }
  >;
  flaggedIds: string[];
  objectiveScore?: { earned: number; total: number; correct: number; incorrect: number; unanswered: number };
  theoryScore?: {
    earned: number;
    total: number;
    aiAssisted: true;
    perQuestion: Record<string, { marksAwarded: number; maxMarks: number; feedback: string }>;
  };
  topicResults?: TopicPerformance[];
  aiReview?: AIReviewReport;
}

export interface PreparedCourse {
  id: string;
  code: string;
  tag: string;
  discipline: Exclude<DisciplineCategory, 'All disciplines'>;
  title: string;
  shortTitle: string;
  description: string;
  institutionContext: string;
  examFormatLabel: string;
  supportedFormats: ExamFormat[];
  imageUrl: string;
  imageAlt: string;
  topics: Array<{
    id: string;
    title: string;
    summary: string;
    sourceRef: string;
  }>;
  groundingNotes: string;
  starterLesson?: LessonPayload;
  verifiedObjectiveBank: Omit<ExamQuestionObjective, 'id'>[];
  verifiedTheoryBank: Omit<ExamQuestionTheory, 'id'>[];
}
