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
    description: 'Plain English, relatable analogies, and gentle pacing.',
    promptRule:
      'Teach in clear, plain English using everyday analogies and step-by-step breakdowns before introducing heavy notation.',
    icon: 'stairs',
  },
  {
    id: 'exam_focused',
    title: 'Exam-focused & sharp',
    description: 'Past-question patterns, marking-scheme keywords, and timing tips.',
    promptRule:
      'Prioritize university exam readiness: highlight likely exam questions, marking-scheme keywords, common traps, and concise model answers.',
    icon: 'target',
  },
  {
    id: 'interactive_quiz',
    title: 'Interactive & quizzed',
    description: 'Explain a little, then test me right away so concepts stick.',
    promptRule:
      'Use an active Socratic style: keep each explanation concise and immediately follow with a quick diagnostic or practice check question.',
    icon: 'psychology',
  },
  {
    id: 'deep_rigorous',
    title: 'Deep & rigorous',
    description: 'Full mathematical derivations, proofs, and textbook precision.',
    promptRule:
      'Provide thorough, rigorous explanations with complete mathematical derivations, formal definitions, and precise scientific terminology.',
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
