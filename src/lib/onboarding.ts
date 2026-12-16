import { LearningStyle, StudyGoal, UserAccount } from '../types';

export const STUDY_GOAL_OPTIONS: Array<{
  id: StudyGoal;
  title: string;
  description: string;
  icon: string;
}> = [
  {
    id: 'first_class',
    title: 'Hit First Class & boost my CGPA',
    description: 'Build deep mastery and structure answers that earn top marks.',
    icon: 'workspace_premium',
  },
  {
    id: 'ace_exams',
    title: 'Ace upcoming tests & semester exams',
    description: 'Focus on high-yield concepts, past-question styles, and timed drills.',
    icon: 'quiz',
  },
  {
    id: 'understand_basics',
    title: 'Understand tough courses from scratch',
    description: 'Clear, patient explanations with zero assumed background.',
    icon: 'lightbulb',
  },
  {
    id: 'stay_consistent',
    title: 'Stay consistent week by week',
    description: 'Guided bite-sized sessions that keep me ahead of lectures.',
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
    description: 'Detailed explanations built from plain analogies into full university depth.',
    promptRule:
      'Deliver a detailed, thorough step-by-step teaching process: build from everyday analogies straight into full university-level mechanisms, terminology, and worked examples without skimming.',
    icon: 'stairs',
  },
  {
    id: 'exam_focused',
    title: 'Exam-focused & sharp',
    description: 'Full depth focused on exam patterns, marking-scheme keywords, and traps.',
    promptRule:
      'Deliver full university depth focused on exam readiness: teach mechanisms thoroughly alongside marking-scheme keywords, common traps, and applied exam questions.',
    icon: 'target',
  },
  {
    id: 'interactive_quiz',
    title: 'Interactive & quizzed',
    description: 'Teach one part deeply at a time, with interactive visuals and applied checks.',
    promptRule:
      'Never give a shallow overview. Teach one sub-topic at a time in full university depth, pair it with an interactive visual or model, and follow with a university-level applied check before advancing to the next part.',
    icon: 'psychology',
  },
  {
    id: 'deep_rigorous',
    title: 'Deep & rigorous',
    description: 'Full mathematical derivations, mechanisms, authorities, and textbook precision.',
    promptRule:
      'Provide thorough, rigorous explanations with complete derivations, mechanisms, formal authorities/definitions, and precise academic terminology.',
    icon: 'functions',
  },
];

export const UNIVERSITY_QUICK_PICKS = [
  'University of Benin (UNIBEN)',
  'University of Lagos (UNILAG)',
  'University of Ibadan (UI)',
  'Obafemi Awolowo University (OAU)',
  'University of Nigeria, Nsukka (UNN)',
];

export const LEVEL_OPTIONS = [
  '100 Level',
  '200 Level',
  '300 Level',
  '400 Level',
  '500 Level+',
];

export const FACULTY_OPTIONS = [
  'Physical Sciences',
  'Life Sciences',
  'Engineering',
  'Medicine & Dentistry',
  'Pharmacy',
  'Management Sciences',
  'Social Sciences',
  'Arts & Law',
  'Education / Other',
];

export function getLearningStyleLabel(style?: LearningStyle): string {
  return LEARNING_STYLE_OPTIONS.find((o) => o.id === style)?.title || 'Simple & step-by-step';
}

export function getStudyGoalLabel(goal?: StudyGoal): string {
  return STUDY_GOAL_OPTIONS.find((o) => o.id === goal)?.title || 'Ace upcoming tests & semester exams';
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
