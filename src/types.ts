export type AppView =
  | 'loading'
  | 'auth'
  | 'onboarding'
  | 'home'
  | 'workspaces'
  | 'explore'
  | 'create-workspace'
  | 'learning'
  | 'exam-setup'
  | 'exam-active'
  | 'exam-results'
  | 'targeted-revision'
  | 'leaderboard'
  | 'settings';

export type StudyGoal =
  | 'first_class'
  | 'ace_exams'
  | 'understand_basics'
  | 'stay_consistent';

export type LearningStyle =
  | 'step_by_step'
  | 'exam_focused'
  | 'interactive_quiz'
  | 'deep_rigorous';

export interface OnboardingProfile {
  completed: boolean;
  level?: string;
  faculty?: string;
  department?: string;
  studyGoal?: StudyGoal;
  studyGoals?: StudyGoal[];
  learningStyle?: LearningStyle;
  joinedWhatsApp?: boolean;
  whatsappPhone?: string;
  starterCourseIds?: string[];
  completedAt?: string;
}

export type ExamFormat = 'objective' | 'theory' | 'mixed';
export type AssessmentPreference = 'theory' | 'objective' | 'both' | 'unsure';
export type DisciplineCategory =
  | 'All courses'
  | 'Biological Sciences'
  | 'Physical Sciences'
  | 'Mathematics & Engineering'
  | 'General Studies (GST)';

export interface UserSettings {
  defaultExamFormat: ExamFormat;
  mathSymbolHelperBar: boolean;
  voiceDictation: boolean;
  studyReminders: boolean;
  studyReminderTime?: string;
  studyReminderTimezone?: string;
  theme: 'light' | 'dark';
  leaderboardOptIn?: boolean;
}

export type StudyActivityKind =
  | 'lesson_part'
  | 'quiz_pass'
  | 'exam_complete'
  | 'revision_step'
  | 'space_created'
  | 'flashcard_review'
  | 'course_shared';

export interface StudyActivityEvent {
  id: string;
  kind: StudyActivityKind;
  label: string;
  courseCode?: string;
  xpEarned: number;
  minutesEarned: number;
  createdAt: string;
}

export interface UpcomingExamItem {
  id: string;
  courseCode: string;
  title: string;
  examDate: string; // YYYY-MM-DD
  workspaceId?: string;
}

export interface StudyHabitProfile {
  dailyGoalMinutes: number;
  currentStreak: number;
  longestStreak: number;
  lastStudiedDate: string | null; // YYYY-MM-DD
  weekActivityDates: string[]; // YYYY-MM-DD
  todayMinutes: number;
  todayDate: string; // YYYY-MM-DD
  xpTotal: number;
  weeklyXp: number;
  weekKey: string; // YYYY-MM-DD of Monday
  streakFreezesRemaining: number;
  streakFreezeWeekKey: string;
  streakFreezeUsedDate?: string | null;
  unlockedBadgeIds: string[];
  recentActivity: StudyActivityEvent[];
  upcomingExams: UpcomingExamItem[];
  dismissedWhatsAppCard?: boolean;
}

export type PlanId = 'free' | 'pro' | 'plus';
export type BillingCycle = 'monthly' | 'semester' | 'yearly';

export interface SubscriptionPlanPublic {
  id: PlanId;
  name: string;
  tagline: string;
  monthlyPriceNgn: number;
  semesterPriceNgn: number;
  yearlyPriceNgn: number;
  maxWorkspaces: number;
  dailyMessages: number;
  monthlyTokenBudget: number;
  maxExamsWeekly: number;
  maxQuizzesWeekly: number;
  maxMediaTurnsWeekly: number;
  maxUploadSizeMb: number;
  modelTier: string;
  fallbackBudgetNgn: number;
  highlights: string[];
}

export interface SubscriptionUsageStatus {
  planId: PlanId;
  planName: string;
  planDisplayName: string;
  planStatusBadge: string;
  billingCycle: BillingCycle;
  status: string;
  tokensUsed: number;
  tokenBudget: number;
  tokenPercent: number;
  dailyMessagesUsed: number;
  dailyMessageLimit: number;
  weeklyExamsUsed: number;
  maxExamsWeekly: number;
  weeklyQuizzesUsed: number;
  maxQuizzesWeekly: number;
  weeklyMediaUsed: number;
  maxMediaTurnsWeekly: number;
  workspacesCount: number;
  maxWorkspaces: number;
  maxUploadSizeMb: number;
  monthlyCostUsd: number;
  monthlyCostNgn: number;
  fallbackSpendNgn: number;
  fallbackBudgetNgn: number;
  fallbackAvailable: boolean;
  ecoModeActive: boolean;
  warningLevel: 'normal' | 'warning_75' | 'eco_mode' | 'warning_90' | 'exhausted';
  resetDate: string;
  dailyResetLabel: string;
  weeklyResetLabel: string;
  isLocked: boolean;
  modelTier: string;
}

export interface PaymentInvoiceRecord {
  id: string;
  reference: string;
  amount_ngn: number;
  currency: string;
  channel: string | null;
  status: string;
  plan_id: string;
  billing_cycle: string;
  created_at: string;
}

export type AvatarEyeStyle = 'happy' | 'focused' | 'glasses' | 'wink' | 'starry';
export type AvatarOrbStyle = 'midnight' | 'cobalt' | 'slate' | 'emerald';
export type AvatarRingColor = 'cobalt' | 'sky' | 'amber' | 'emerald';

export interface StudentAvatarConfig {
  eyeStyle: AvatarEyeStyle;
  orbStyle: AvatarOrbStyle;
  ringColor: AvatarRingColor;
  moodReactive: boolean;
  customPhotoUrl?: string;
}

export interface UserAccount {
  id: string;
  fullName: string;
  handle?: string;
  avatarConfig?: StudentAvatarConfig;
  email: string;
  institution: string;
  studyLevel: string;
  faculty?: string;
  department?: string;
  studyGoal?: StudyGoal;
  studyGoals?: StudyGoal[];
  learningStyle?: LearningStyle;
  onboardingCompleted?: boolean;
  joinedWhatsApp?: boolean;
  whatsappPhone?: string;
  referredByCode?: string;
  initials: string;
  planId?: PlanId;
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
  parts?: string[];
  currentPartIndex?: number;
  completedParts?: number[];
  sourceRef?: string;
  status: 'not_started' | 'in_progress' | 'completed';
  masteryPercent?: number;
}

export interface ExamSetupPreset {
  mode?: 'exam' | 'quiz';
  topicId?: string;
  subTopicTitle?: string;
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

export type PedagogicalAction =
  | 'EXPLAIN'
  | 'SIMPLIFY'
  | 'GIVE_EXAMPLE'
  | 'ASK_DIAGNOSTIC'
  | 'GIVE_HINT'
  | 'PRACTICE'
  | 'ASSESS'
  | 'REVIEW'
  | 'RETEST'
  | 'ADVANCE';

export interface LearningState {
  conceptsTaught: string[];
  demonstratedUnderstanding: string[];
  misconceptions: string[];
  conceptsRequiringRevision: string[];
  lastSessionSummary?: string;
  lastActiveTopicId?: string;
  sessionCount?: number;
  lastUpdatedAt?: string;
}

export type TutorLoadingStage =
  | 'thinking'
  | 'searching'
  | 'retrieving'
  | 'generating_visual'
  | 'generating_3d'
  | 'generating_interactive'
  | 'generating';

export type LessonActionMode = 'start' | 'continue' | 'quiz' | 'restart';

export interface QuizCheckQuestion {
  kind?: 'objective' | 'theory';
  question: string;
  options?: string[];
  correctIndex?: number;
  explanation?: string;
  modelAnswer?: string;
  keyPoints?: string[];
  reasonNote?: string;
  hint?: string;
}

export interface QuizCheckPayload {
  title?: string;
  subtitle?: string;
  /** Single-question shorthand */
  kind?: 'objective' | 'theory';
  question?: string;
  options?: string[];
  correctIndex?: number;
  explanation?: string;
  modelAnswer?: string;
  keyPoints?: string[];
  reasonNote?: string;
  hint?: string;
  /** Optional multi-question quick drill (can mix objective and theory slides) */
  questions?: QuizCheckQuestion[];
}

export interface FlashcardItem {
  front: string;
  back: string;
  tag?: string;
  hint?: string;
}

export interface FlashcardDeckPayload {
  title: string;
  subtitle?: string;
  cards: FlashcardItem[];
}

export type FlashcardRating = 'again' | 'good' | 'easy';

export interface SpacedFlashcard {
  id: string;
  workspaceId: string;
  topicId?: string;
  topicTitle: string;
  front: string;
  back: string;
  hint?: string;
  tag?: string;
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  nextReviewDate: string; // YYYY-MM-DD
  lastReviewedAt?: string;
  createdAt: string;
  source: 'topic' | 'missed_exam' | 'manual' | 'shared';
}

export interface LeaderboardEntry {
  rank: number;
  studentId: string;
  displayName: string;
  initials: string;
  institution: string;
  department?: string;
  weeklyXp: number;
  xpTotal: number;
  currentStreak: number;
  level: number;
  levelTitle: string;
  verified: boolean;
  avatarConfig?: StudentAvatarConfig;
  isCurrentUser?: boolean;
}

export interface LeaderboardResponse {
  weekKey: string;
  scope: 'campus' | 'all';
  campusName: string;
  entries: LeaderboardEntry[];
  currentUserEntry: LeaderboardEntry | null;
  totalParticipants: number;
  optedIn: boolean;
  top3RewardInfo?: {
    daysGranted: number;
    nextAwardDay: string;
    currentUserWonLastWeek?: boolean;
    lastWeekRank?: number;
    proRewardExpiresAt?: string;
  };
}

export interface StudentNotification {
  id: string;
  dedupeKey: string;
  kind: 'rank_nudge' | 'top3_pro_won' | 'streak' | 'app_update' | 'xp_tip';
  emoji: string;
  title: string;
  body: string;
  actionView?: AppView;
  actionLabel?: string;
  read: boolean;
  createdAt: string;
}

export interface NotificationsResponse {
  ok: boolean;
  notifications: StudentNotification[];
  unreadCount: number;
  myRank: number | null;
  totalCampusStudents: number;
}

export interface SharedStudySpacePreview {
  shareCode: string;
  title: string;
  courseCode: string;
  institutionContext: string;
  examStyle: AssessmentPreference;
  topics: Array<{
    order: number;
    title: string;
    summary: string;
    parts?: string[];
    sourceRef?: string;
  }>;
  flashcards: Array<{
    topicTitle: string;
    front: string;
    back: string;
    hint?: string;
    tag?: string;
  }>;
  creatorName: string;
  creatorInitials: string;
  creatorInstitution?: string;
  creatorVerified: boolean;
  creatorAvatarConfig?: StudentAvatarConfig;
  cloneCount: number;
  createdAt: string;
}

export interface CaseBriefSection {
  label: string;
  content: string;
}

export interface CaseBriefPayload {
  mode?: 'case_brief' | 'irac' | 'checklist' | 'scenario' | 'cause_effect';
  title: string;
  citation?: string;
  courtOrContext?: string;
  /** Standard Case Brief fields */
  facts?: string;
  issue?: string;
  rule?: string;
  ratio?: string;
  obiter?: string;
  application?: string;
  held?: string;
  conclusion?: string;
  /** Optional custom ordered sections */
  sections?: CaseBriefSection[];
  /** Optional interactive statutory / diagnostic elements checklist */
  elements?: Array<{
    label: string;
    detail?: string;
    satisfied?: boolean;
  }>;
  takeaway?: string;
}

export interface CompareMatrixPayload {
  title: string;
  subtitle?: string;
  leftTitle: string;
  rightTitle: string;
  rows: Array<{
    criterion: string;
    left: string;
    right: string;
  }>;
  takeaway?: string;
}

export interface TimelineStepItem {
  stage: string;
  title: string;
  summary: string;
  keyDetail?: string;
  outcome?: string;
}

export interface TimelinePayload {
  title: string;
  subtitle?: string;
  isCycle?: boolean;
  steps: TimelineStepItem[];
  caption?: string;
}

export interface CalloutPayload {
  variant?: 'definition' | 'takeaways' | 'warning' | 'note' | 'formula';
  title: string;
  body?: string;
  items?: string[];
  sourceNote?: string;
}

export interface TracePayload {
  title: string;
  subtitle?: string;
  pseudocode: string[];
  variables: string[];
  steps: Array<{
    step: number;
    line: number;
    values: Record<string, string | number | boolean>;
    note: string;
  }>;
}

export interface ProofPayload {
  title: string;
  statement?: string;
  steps: Array<{
    title?: string;
    math?: string;
    explanation: string;
  }>;
  conclusion?: string;
}

export interface VisualSliderSpec {
  id: string;
  label: string;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  unit?: string;
}

export interface VisualPartSpec {
  id: string;
  label: string;
  description: string;
  shape?: 'box' | 'circle' | 'diamond' | 'ellipse' | 'pill' | 'pin';
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  color?: 'primary' | 'secondary' | 'neutral' | 'accent';
  sublabel?: string;
}

export interface VisualEdgeSpec {
  from: string;
  to: string;
  label?: string;
  dashed?: boolean;
}

export type VennRegionKey =
  | 'none'
  | 'onlyA'
  | 'onlyB'
  | 'intersection'
  | 'union'
  | 'complement'
  | 'complement_union'
  | 'complement_intersection'
  | 'symmetric_diff'
  | 'all';

export interface VisualPayload {
  kind:
    | 'flowchart'
    | 'cs_structure'
    | 'math_plot'
    | 'venn_diagram'
    | 'concept_map'
    | 'accounting_sheet'
    | 'physics_circuit'
    | 'physics_diagram'
    | 'biology_diagram'
    | 'chemistry_reaction'
    | 'annotated_figure';
  title: string;
  subtitle?: string;
  caption?: string;
  sliders?: VisualSliderSpec[];
  parts?: VisualPartSpec[];
  edges?: VisualEdgeSpec[];
  steps?: Array<{
    title: string;
    description: string;
    highlightIds?: string[];
    sliderOverrides?: Record<string, number>;
    activeOperation?: VennRegionKey;
  }>;
  mathConfig?: {
    xMin?: number;
    xMax?: number;
    yMin?: number;
    yMax?: number;
    xLabel?: string;
    yLabel?: string;
    curves: Array<{
      label: string;
      expr: string;
      color?: 'primary' | 'secondary' | 'accent';
    }>;
    points?: Array<{
      x: number;
      y: number;
      label: string;
    }>;
  };
  vennConfig?: {
    mode?: 'set_theory' | 'conceptual';
    universalLabel?: string;
    setA?: { label: string; elements?: string[] };
    setB?: { label: string; elements?: string[] };
    regions?: {
      onlyA?: string[];
      intersection?: string[];
      onlyB?: string[];
      outside?: string[];
    };
    activeOperation?: VennRegionKey;
  };
  conceptMapConfig?: {
    centerLabel: string;
    centerSummary?: string;
    layout?: 'pillars' | 'cause_effect';
    branches: Array<{
      id: string;
      label: string;
      summary: string;
      details?: string[];
      example?: string;
      examTip?: string;
      tone?: 'primary' | 'secondary' | 'accent';
    }>;
  };
  accountingConfig?: {
    mode: 't_account' | 'equation' | 'statement';
    accountTitle?: string;
    currency?: string;
    debitEntries?: Array<{ date?: string; particulars: string; amount: string }>;
    creditEntries?: Array<{ date?: string; particulars: string; amount: string }>;
    debitTotal?: string;
    creditTotal?: string;
    equation?: {
      assetsLabel?: string;
      assetsValue: string;
      assetsItems?: string[];
      liabilitiesLabel?: string;
      liabilitiesValue: string;
      liabilitiesItems?: string[];
      equityLabel?: string;
      equityValue: string;
      equityItems?: string[];
    };
    columns?: string[];
    rows?: Array<{
      label: string;
      values: string[];
      isSubtotal?: boolean;
      isTotal?: boolean;
      isSectionHeader?: boolean;
    }>;
    summaryNote?: string;
  };
  physicsConfig?: {
    mode?: 'series_circuit' | 'parallel_circuit' | 'wave' | 'vectors' | 'projectile';
    voltageDefault?: number;
    resistance1Default?: number;
    resistance2Default?: number;
    amplitudeDefault?: number;
    frequencyDefault?: number;
    angleDefault?: number;
  };
  chemistryConfig?: {
    mode?: 'reaction_pathway' | 'molecule_2d';
    reactantsLabel?: string;
    productsLabel?: string;
    activationEnergy?: number;
    enthalpyChange?: number;
    catalyzed?: boolean;
    atoms?: Array<{ id: string; symbol: string; x: number; y: number; charge?: string; note?: string }>;
    bonds?: Array<{ from: string; to: string; order?: 1 | 2 | 3 }>;
  };
  biologyConfig?: {
    mode?: 'cell' | 'pathway';
  };
}

export interface Model3DPartSpec {
  id: string;
  label: string;
  description: string;
  shape: 'sphere' | 'box' | 'cylinder' | 'cone' | 'torus' | 'ring';
  position: [number, number, number];
  rotation?: [number, number, number];
  scale?: [number, number, number];
  color?: string;
  opacity?: number;
  explodeVector?: [number, number, number];
}

export interface SimulatorQuizItem {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export type Model3DPreset =
  | 'atom_bohr'
  | 'molecule'
  | 'crystal_lattice'
  | 'vector_3d'
  | 'geometry_solid'
  | 'cell_3d'
  | 'organ_heart'
  | 'dna_helix'
  | 'anatomy_body'
  | 'circuit_3d'
  | 'solar_orbit'
  | 'custom';

export interface Model3DPayload {
  preset: Model3DPreset;
  title: string;
  subtitle?: string;
  caption?: string;
  elementOrFormula?: string;
  solidType?: 'cube' | 'sphere' | 'cylinder' | 'cone' | 'torus' | 'pyramid';
  vectors?: Array<{ label: string; components: [number, number, number]; color?: string; description?: string }>;
  parts?: Model3DPartSpec[];
  quiz?: SimulatorQuizItem[];
}

export type SimulationLabKind =
  | 'accounting_equation'
  | 'supply_demand'
  | 'law_irac'
  | 'dbms_pipeline'
  | 'cause_effect_lab';

export interface SimulationLabPayload {
  kind: SimulationLabKind;
  title: string;
  subtitle?: string;
  caption?: string;
  initialScenario?: string;
  customContext?: {
    domainLabel?: string;
    caseTitle?: string;
    drivers?: Array<{
      id: string;
      label: string;
      description: string;
      impactSummary: string;
      outcomeShift: number;
      defaultActive?: boolean;
    }>;
    baselineOutcome?: string;
    shiftedOutcome?: string;
  };
  quiz?: SimulatorQuizItem[];
}

export interface TutorStreamStatePayload {
  action?: PedagogicalAction;
  topicCompleted?: boolean;
  advanceToNextTopic?: boolean;
  topicParts?: string[];
  currentPartIndex?: number;
  understandingCheckPending?: boolean;
  checkQuestions?: string[];
  checkModelAnswers?: string[];
  conceptsTaught?: string[];
  demonstratedUnderstanding?: string[];
  misconceptions?: string[];
  conceptsRequiringRevision?: string[];
  citations?: string[];
  usedGeneralKnowledge?: boolean;
  sessionSummary?: string;
  evaluationPassed?: boolean;
}

export interface ConversationMessage {
  id: string;
  role: 'user' | 'tutor' | 'system';
  kind:
    | 'orientation'
    | 'user_text'
    | 'lesson'
    | 'tutor_stream'
    | 'diagram_followup'
    | 'evaluation'
    | 'hint'
    | 'revision'
    | 'course_complete';
  timestamp: string;
  topicId?: string;
  text?: string;
  markdown?: string;
  streamingStatus?: 'streaming' | 'complete' | 'error' | 'aborted';
  loadingStage?: TutorLoadingStage;
  errorText?: string;
  requestId?: string;
  retryCount?: number;
  providerMeta?: { provider: string; model: string };
  previousVersions?: Array<{ markdown: string; timestamp: string }>;
  citations?: string[];
  usedGeneralKnowledge?: boolean;
  actionUsed?: PedagogicalAction;
  checkQuestions?: string[];
  checkModelAnswers?: string[];
  editedAt?: string;
  reported?: boolean;
  reportReason?: string;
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
  learningState?: LearningState;
  materials: UploadedMaterial[];
  topics: OutlineTopic[];
  messages: ConversationMessage[];
  examAttempts: ExamAttempt[];
  flashcards?: SpacedFlashcard[];
  activeRevisionSession?: RevisionSession;
  allowAnonymousCourseSharing?: boolean;
}

export interface RevisionSession {
  id: string;
  sourceAttemptId: string;
  targetedTopics: string[];
  startedAt: string;
  status: 'active' | 'completed';
  activePriorityIndex?: number;
  completedPriorityIndices?: number[];
  messages?: ConversationMessage[];
}

export type QuestionProvenance =
  | 'verified_past_question'
  | 'past_paper_style'
  | 'course_note_practice'
  | 'generated_practice';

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
  provenance: QuestionProvenance;
  provenanceNote: string;
}

export interface ExamQuestionTheorySubPart {
  label: string;
  prompt: string;
  marks: number;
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
  subParts?: ExamQuestionTheorySubPart[];
  markingGuide: string;
  provenance: QuestionProvenance;
  provenanceNote: string;
}

export type AssessmentMode = 'exam' | 'quiz';

export interface ExamConfig {
  mode?: AssessmentMode;
  format: ExamFormat;
  selectedTopicIds: string[];
  questionCount: number;
  objectiveCount?: number;
  theoryCount?: number;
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

export interface PreparedCourseDriveMaterial {
  title: string;
  role: 'notes' | 'outline' | 'past_questions';
  driveUrl: string;
}

export interface PreparedCourse {
  id: string;
  code: string;
  tag: string;
  discipline: Exclude<DisciplineCategory, 'All courses'>;
  title: string;
  shortTitle: string;
  description: string;
  institutionContext: string;
  examFormatLabel: string;
  supportedFormats: ExamFormat[];
  imageUrl: string;
  imageAlt: string;
  driveFolderUrl?: string;
  driveMaterials?: PreparedCourseDriveMaterial[];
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
