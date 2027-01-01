import { LearningStyle, StudyGoal, UserAccount } from '../types';

export const STUDY_GOAL_OPTIONS: Array<{
  id: StudyGoal;
  title: string;
  description: string;
  icon: string;
}> = [
  {
    id: 'first_class',
    title: 'Boost my CGPA & aim for First Class',
    description: 'Understand topics deeply and write answers that score high marks.',
    icon: 'workspace_premium',
  },
  {
    id: 'ace_exams',
    title: 'Pass my tests & semester exams well',
    description: 'Focus on likely exam questions, past papers, and timed practice.',
    icon: 'quiz',
  },
  {
    id: 'understand_basics',
    title: 'Understand hard courses clearly',
    description: 'Simple, patient explanations from the very basics with zero pressure.',
    icon: 'lightbulb',
  },
  {
    id: 'stay_consistent',
    title: 'Read a little every week',
    description: 'Short daily study sessions so exams never catch me off guard.',
    icon: 'calendar_month',
  },
];

export const LEARNING_STYLE_OPTIONS: Array<{
  id: LearningStyle;
  title: string;
  description: string;
  promptRule: string;
  icon: string;
}> = [
  {
    id: 'step_by_step',
    title: 'Simple & step-by-step',
    description: 'Start with easy everyday English, then build up to full university level.',
    promptRule:
      'Open every concept with a simple, plain-English anchor and clear objectives, then build step by step into substantial university-level depth, concrete examples, and key takeaways.',
    icon: 'stairs',
  },
  {
    id: 'exam_focused',
    title: 'Straight to exam points',
    description: 'Show key points lecturers look for, common traps, and exam-style answers.',
    promptRule:
      'Deliver well-organized university depth focused on exam readiness: clear definitions, core principles, marking-scheme keywords, common traps, and applied exam questions.',
    icon: 'target',
  },
  {
    id: 'interactive_quiz',
    title: 'Teach & test me as we go',
    description: 'Break topics into small parts and ask quick questions after each one.',
    promptRule:
      'Teach one clearly organized sub-topic at a time from simple foundations to full university mastery, pairing it with a subject-appropriate visual when helpful and a grounded applied check before moving on.',
    icon: 'quiz',
  },
  {
    id: 'deep_rigorous',
    title: 'Full textbook depth',
    description: 'Detailed explanations, full proofs, formulas, and complete steps.',
    promptRule:
      'Begin with a lucid conceptual framing, then provide thorough, rigorous university-level depth with complete derivations, mechanisms, authorities, and precise academic terminology.',
    icon: 'functions',
  },
];

export const UNIVERSITY_QUICK_PICKS = [
  'University of Benin (UNIBEN)',
  'University of Lagos (UNILAG)',
  'University of Ibadan (UI)',
  'Obafemi Awolowo University (OAU)',
  'University of Nigeria, Nsukka (UNN)',
  'Ahmadu Bello University (ABU)',
  'Federal University of Technology, Akure (FUTA)',
  'Lagos State University (LASU)',
  'University of Port Harcourt (UNIPORT)',
  'Covenant University',
];

export const DAILY_GOAL_OPTIONS: Array<{
  minutes: number;
  label: string;
  tagline: string;
}> = [
  { minutes: 10, label: '10 min', tagline: 'Easy daily habit' },
  { minutes: 20, label: '20 min', tagline: 'Steady progress' },
  { minutes: 30, label: '30 min', tagline: 'Serious exam prep' },
];

export const LEVEL_OPTIONS = [
  '100 Level',
  '200 Level',
  '300 Level',
  '400 Level',
  '500 Level+',
];

export const FACULTY_OPTIONS = [
  'Computing',
  'Physical Sciences',
  'Life Sciences',
  'Engineering',
  'Medicine & Dentistry',
  'Pharmacy',
  'Management Sciences',
  'Social Sciences',
  'Arts & Law',
  'Education',
  'Other',
];

const DEPARTMENT_PLACEHOLDERS: Record<string, string> = {
  Computing: 'e.g. Computer Science, Software Engineering, Cybersecurity, Data Science',
  'Physical Sciences': 'e.g. Mathematics, Physics, Chemistry, Geology, Statistics',
  'Life Sciences': 'e.g. Biochemistry, Microbiology, Plant Biology, Zoology',
  Engineering: 'e.g. Electrical Engineering, Mechanical Engineering, Civil Engineering',
  'Medicine & Dentistry': 'e.g. Medicine & Surgery, Anatomy, Physiology, Nursing, Dentistry',
  Pharmacy: 'e.g. Pharmacy, Pharmacology, Pharmaceutical Chemistry',
  'Management Sciences': 'e.g. Accounting, Business Administration, Banking & Finance',
  'Social Sciences': 'e.g. Economics, Political Science, Mass Communication, Sociology',
  'Arts & Law': 'e.g. Law, English & Literature, History, Linguistics, Theatre Arts',
  Education: 'e.g. Science Education, Educational Foundations, Guidance & Counselling',
  Other: 'e.g. Agriculture, Architecture, Environmental Sciences, Veterinary Medicine',
};

export function getDepartmentPlaceholderForFaculty(faculty?: string): string {
  if (!faculty) return 'e.g. Computer Science, Biochemistry, Law, Electrical Engineering';
  return DEPARTMENT_PLACEHOLDERS[faculty] || 'e.g. Type your department or programme';
}

export function getLearningStyleLabel(style?: LearningStyle): string {
  return LEARNING_STYLE_OPTIONS.find((o) => o.id === style)?.title || 'Simple & step-by-step';
}

export function getStudyGoalLabel(goal?: StudyGoal): string {
  return STUDY_GOAL_OPTIONS.find((o) => o.id === goal)?.title || 'Pass my tests & semester exams well';
}

/**
 * Extracts numeric university level (100, 200, 300, 400, 500) from a student's studyLevel string.
 */
export function parseAcademicLevelNumber(studyLevel?: string | null): number | null {
  if (!studyLevel) return null;
  const match = String(studyLevel).match(/\b([1-6]00)\s*(?:level|l)?\b/i);
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isFinite(num) ? num : null;
}

/**
 * Returns true ONLY for 100-level students (or students who haven't chosen a level yet).
 * Students in 200L, 300L, 400L, 500L+ return false so 100L starter courses are hidden for them.
 */
export function isFirstYearLevel(studyLevel?: string | null): boolean {
  const num = parseAcademicLevelNumber(studyLevel);
  return num === null || num <= 100;
}

export function getShortLevelLabel(studyLevel?: string | null): string {
  const num = parseAcademicLevelNumber(studyLevel);
  if (!num) return 'University';
  return num >= 500 ? '500L+' : `${num}L`;
}

/**
 * Converts a student's saved onboarding profile into concise, natural tutor instructions
 * so every AI tutor response automatically adapts to their level, faculty, goal, and style.
 */
export function buildTutorPreferencePrompt(user: UserAccount): string {
  const parts: string[] = [];

  const academicContext = [user.institution, user.studyLevel, user.faculty, user.department]
    .map((v) => (v || '').trim())
    .filter((v) => v && v !== 'University' && v !== 'Undergraduate');

  if (academicContext.length > 0) {
    parts.push(`Student context: ${academicContext.join(' · ')}.`);
  }

  const goal = STUDY_GOAL_OPTIONS.find((g) => g.id === user.studyGoal);
  if (goal) {
    parts.push(`Primary goal: ${goal.title}.`);
  }

  const style = LEARNING_STYLE_OPTIONS.find((s) => s.id === user.learningStyle);
  if (style) {
    parts.push(`Preferred teaching style: ${style.promptRule}`);
  }

  return parts.join(' ');
}
