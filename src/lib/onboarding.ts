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
    description: 'Clear plain-English foundations built smoothly into full university depth.',
    promptRule:
      'Open every concept with a simple, plain-English anchor and clear objectives, then build step by step into substantial university-level depth, concrete examples, and key takeaways.',
    icon: 'stairs',
  },
  {
    id: 'exam_focused',
    title: 'Exam-focused & sharp',
    description: 'Structured depth focused on exam patterns, marking-scheme keywords, and traps.',
    promptRule:
      'Deliver well-organized university depth focused on exam readiness: clear definitions, core principles, marking-scheme keywords, common traps, and applied exam questions.',
    icon: 'target',
  },
  {
    id: 'interactive_quiz',
    title: 'Interactive & quizzed',
    description: 'Teach one organized part at a time, with subject-fit visuals and grounded checks.',
    promptRule:
      'Teach one clearly organized sub-topic at a time from simple foundations to full university mastery, pairing it with a subject-appropriate visual when helpful and a grounded applied check before moving on.',
    icon: 'psychology',
  },
  {
    id: 'deep_rigorous',
    title: 'Deep & rigorous',
    description: 'Comprehensive derivations, mechanisms, authorities, and textbook precision.',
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
