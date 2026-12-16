import { useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { LearningStyle, PreparedCourse, StudyGoal, UserAccount } from '../types';
import { PREPARED_COURSES } from '../data/preparedCourses';
import { APEXSTUDY_SUPPORT_WHATSAPP_URL, ApexEmblem } from '../components/ApexBrandLogo';
import {
  FACULTY_OPTIONS,
  LEARNING_STYLE_OPTIONS,
  LEVEL_OPTIONS,
  STUDY_GOAL_OPTIONS,
  UNIVERSITY_QUICK_PICKS,
  getLearningStyleLabel,
  getStudyGoalLabel,
} from '../lib/onboarding';

export interface OnboardingCompletionResult {
  institution: string;
  studyLevel: string;
  faculty: string;
  department: string;
  studyGoal: StudyGoal;
  learningStyle: LearningStyle;
  starterCourseIds: string[];
  joinedWhatsApp: boolean;
}

interface OnboardingViewProps {
  user: UserAccount;
  maxStarterCourses: number;
  existingPreparedCourseIds: string[];
  onComplete: (result: OnboardingCompletionResult) => Promise<void> | void;
}

const TOTAL_STEPS = 5;

function scoreCourseForFaculty(course: PreparedCourse, faculty: string): number {
  const f = faculty.toLowerCase();
  if (f.includes('life') || f.includes('medicine') || f.includes('pharmacy')) {
    if (course.discipline === 'Biological Sciences') return 3;
    if (course.code.startsWith('CHM')) return 2.5;
    if (course.code.startsWith('PHY') || course.code.startsWith('GST')) return 1.5;
    return 1;
  }
  if (f.includes('engineering')) {
    if (course.code === 'GET 101' || course.code.startsWith('MTH') || course.code.startsWith('PHY')) return 3;
    if (course.code.startsWith('CHM')) return 2;
    return 1;
  }
  if (f.includes('physical')) {
    if (course.code.startsWith('MTH') || course.code.startsWith('PHY') || course.code.startsWith('CHM')) return 3;
    if (course.code.startsWith('GST')) return 1.5;
    return 1;
  }
  if (f.includes('arts') || f.includes('social') || f.includes('management')) {
    if (course.discipline === 'General Studies (GST)') return 3;
    return 1;
  }
  return 1;
}

export function OnboardingView({
  user,
  maxStarterCourses,
  existingPreparedCourseIds,
  onComplete,
}: OnboardingViewProps) {
  const prefersReducedMotion = useReducedMotion();
  const [step, setStep] = useState<number>(1);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [saving, setSaving] = useState(false);

  const initialUni =
    user.institution && user.institution !== 'University'
      ? user.institution
      : 'University of Benin (UNIBEN)';
  const isPresetUni = UNIVERSITY_QUICK_PICKS.includes(initialUni);

  const [selectedUniPreset, setSelectedUniPreset] = useState<string>(isPresetUni ? initialUni : 'Other');
  const [customInstitution, setCustomInstitution] = useState<string>(isPresetUni ? '' : initialUni);
  const [level, setLevel] = useState<string>(
    LEVEL_OPTIONS.includes(user.studyLevel) ? user.studyLevel : '100 Level'
  );
  const [faculty, setFaculty] = useState<string>(user.faculty || 'Physical Sciences');
  const [department, setDepartment] = useState<string>(user.department || '');
  const [studyGoal, setStudyGoal] = useState<StudyGoal>(user.studyGoal || 'ace_exams');
  const [learningStyle, setLearningStyle] = useState<LearningStyle>(
    user.learningStyle || 'step_by_step'
  );
  const [selectedCourseIds, setSelectedCourseIds] = useState<string[]>([]);
  const [joinedWhatsApp, setJoinedWhatsApp] = useState<boolean>(Boolean(user.joinedWhatsApp));

  const effectiveInstitution =
    selectedUniPreset === 'Other'
      ? customInstitution.trim() || 'University'
      : selectedUniPreset;

  const remainingSlots = Math.max(0, maxStarterCourses);

  const sortedCourses = useMemo(() => {
    return [...PREPARED_COURSES].sort((a, b) => {
      const diff = scoreCourseForFaculty(b, faculty) - scoreCourseForFaculty(a, faculty);
      if (diff !== 0) return diff;
      return a.code.localeCompare(b.code);
    });
  }, [faculty]);

  const firstName = (user.fullName || 'Student').trim().split(/\s+/)[0];

  const goNext = () => {
    setDirection(1);
    setStep((s) => Math.min(TOTAL_STEPS, s + 1));
  };

  const goBack = () => {
    setDirection(-1);
    setStep((s) => Math.max(1, s - 1));
  };

  const toggleCourse = (courseId: string) => {
    if (existingPreparedCourseIds.includes(courseId)) return;
    setSelectedCourseIds((prev) => {
      if (prev.includes(courseId)) {
        return prev.filter((id) => id !== courseId);
      }
      if (remainingSlots <= 0) return prev;
      if (prev.length >= remainingSlots) {
        // Replace oldest pick so tapping a new course always feels responsive
        return [...prev.slice(1), courseId];
      }
      return [...prev, courseId];
    });
  };

  const handleFinish = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const combinedStudyLevel = department.trim()
        ? `${level} · ${department.trim()}`
        : `${level} · ${faculty}`;
      await onComplete({
        institution: effectiveInstitution,
        studyLevel: combinedStudyLevel,
        faculty,
        department: department.trim(),
        studyGoal,
        learningStyle,
        starterCourseIds: selectedCourseIds,
        joinedWhatsApp,
      });
    } finally {
      setSaving(false);
    }
  };

  const progressPercent = (step / TOTAL_STEPS) * 100;

  return (
    <div className="min-h-[100dvh] w-full bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface flex flex-col">
      {/* Slim Top Progress Bar */}
      <header className="sticky top-0 z-20 bg-light-surface/95 dark:bg-dark-surface/95 backdrop-blur-sm border-b border-light-outline-variant/60 dark:border-dark-outline-variant/60">
        <div className="max-w-2xl mx-auto px-4 md:px-6 h-14 flex items-center gap-3">
          {step > 1 ? (
            <button
              type="button"
              onClick={goBack}
              aria-label="Previous step"
              className="w-10 h-10 -ml-2 inline-flex items-center justify-center rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container transition-colors shrink-0"
            >
              <span className="material-symbols-outlined text-[20px]">arrow_back</span>
            </button>
          ) : (
            <div className="w-8 h-8 flex items-center justify-center shrink-0">
              <ApexEmblem className="w-7 h-7" decorative />
            </div>
          )}

          <div
            className="flex-1 h-2 rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high overflow-hidden"
            role="progressbar"
            aria-valuemin={1}
            aria-valuemax={TOTAL_STEPS}
            aria-valuenow={step}
            aria-label={`Onboarding step ${step} of ${TOTAL_STEPS}`}
          >
            <motion.div
              className="h-full rounded-full bg-light-primary dark:bg-dark-primary"
              initial={false}
              animate={{ scaleX: progressPercent / 100 }}
              transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
              style={{ transformOrigin: 'left center' }}
            />
          </div>

          <span className="font-mono text-mono-sm tabular-nums text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0">
            {step}/{TOTAL_STEPS}
          </span>
        </div>
      </header>

      {/* Main Guided Step Content */}
      <main className="flex-1 w-full max-w-2xl mx-auto px-4 md:px-6 py-6 md:py-10 flex flex-col">
        <AnimatePresence mode="wait" initial={false}>
          {step === 1 && (
            <motion.section
              key="step-1"
              initial={prefersReducedMotion ? false : { opacity: 0, x: direction * 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={prefersReducedMotion ? undefined : { opacity: 0, x: direction * -20 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="flex flex-col gap-6"
            >
              <div className="flex flex-col gap-1.5">
                <p className="font-label text-label-md text-[#8E4E00] dark:text-[#FFB778]">
                  Welcome, {firstName}
                </p>
                <h1 className="font-headline text-headline-md md:text-headline-lg text-light-on-surface dark:text-dark-on-surface text-balance">
                  Tell us about your studies
                </h1>
                <p className="font-body text-body-sm md:text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  We use your level and faculty to surface the right courses and exam style.
                </p>
              </div>

              {/* University */}
              <div className="flex flex-col gap-2">
                <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                  University
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {[...UNIVERSITY_QUICK_PICKS, 'Other'].map((uni) => {
                    const active = selectedUniPreset === uni;
                    return (
                      <button
                        key={uni}
                        type="button"
                        onClick={() => setSelectedUniPreset(uni)}
                        className={`min-h-[44px] px-3.5 py-2.5 rounded-DEFAULT border text-left font-label text-label-md transition-colors flex items-center justify-between gap-2 ${
                          active
                            ? 'border-light-primary dark:border-dark-primary bg-light-secondary-container/45 dark:bg-dark-primary-container/50 text-light-on-surface dark:text-dark-on-surface'
                            : 'border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low text-light-on-surface-variant dark:text-dark-on-surface-variant hover:border-light-outline'
                        }`}
                      >
                        <span className="truncate">{uni === 'Other' ? 'Other university' : uni}</span>
                        {active && (
                          <span className="material-symbols-outlined text-[18px] text-light-primary dark:text-dark-primary shrink-0">
                            check_circle
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                {selectedUniPreset === 'Other' && (
                  <input
                    type="text"
                    value={customInstitution}
                    onChange={(e) => setCustomInstitution(e.target.value)}
                    placeholder="Enter your university or polytechnic"
                    className="mt-1 min-h-[44px] w-full rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container px-3.5 py-2.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:outline-none"
                  />
                )}
              </div>

              {/* Study Level */}
              <div className="flex flex-col gap-2">
                <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                  Current level
                </span>
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                  {LEVEL_OPTIONS.map((lvl) => {
                    const active = level === lvl;
                    return (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => setLevel(lvl)}
                        className={`min-h-[44px] px-2.5 py-2 rounded-DEFAULT border font-label text-label-md transition-colors whitespace-nowrap ${
                          active
                            ? 'border-light-primary dark:border-dark-primary bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                            : 'border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-low'
                        }`}
                      >
                        {lvl.replace(' Level', 'L')}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Faculty & Department */}
              <div className="flex flex-col gap-2">
                <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                  Faculty
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {FACULTY_OPTIONS.map((fac) => {
                    const active = faculty === fac;
                    return (
                      <button
                        key={fac}
                        type="button"
                        onClick={() => setFaculty(fac)}
                        className={`min-h-[44px] px-3 py-2 rounded-DEFAULT border text-left font-label text-label-md transition-colors flex items-center justify-between gap-1.5 ${
                          active
                            ? 'border-light-primary dark:border-dark-primary bg-light-secondary-container/45 dark:bg-dark-primary-container/50 text-light-on-surface dark:text-dark-on-surface'
                            : 'border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low text-light-on-surface-variant dark:text-dark-on-surface-variant hover:border-light-outline'
                        }`}
                      >
                        <span className="truncate">{fac}</span>
                        {active && (
                          <span className="material-symbols-outlined text-[16px] text-light-primary dark:text-dark-primary shrink-0">
                            check
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="onboarding-department"
                  className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface"
                >
                  Department <span className="font-normal text-light-on-surface-variant dark:text-dark-on-surface-variant">(optional)</span>
                </label>
                <input
                  id="onboarding-department"
                  type="text"
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  placeholder="e.g. Computer Science, Biochemistry, Electrical Engineering"
                  className="min-h-[44px] w-full rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container px-3.5 py-2.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:outline-none"
                />
              </div>
            </motion.section>
          )}

          {step === 2 && (
            <motion.section
              key="step-2"
              initial={prefersReducedMotion ? false : { opacity: 0, x: direction * 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={prefersReducedMotion ? undefined : { opacity: 0, x: direction * -20 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="flex flex-col gap-5"
            >
              <div className="flex flex-col gap-1.5">
                <p className="font-label text-label-md text-[#8E4E00] dark:text-[#FFB778]">
                  Your semester target
                </p>
                <h1 className="font-headline text-headline-md md:text-headline-lg text-light-on-surface dark:text-dark-on-surface text-balance">
                  What’s your main goal right now?
                </h1>
                <p className="font-body text-body-sm md:text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Pick the outcome that matters most—we’ll pace your study sessions around it.
                </p>
              </div>

              <div className="flex flex-col gap-3">
                {STUDY_GOAL_OPTIONS.map((option) => {
                  const active = studyGoal === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => setStudyGoal(option.id)}
                      className={`min-h-[72px] w-full p-4 rounded-md border text-left flex items-center gap-3.5 transition-colors ${
                        active
                          ? 'border-light-primary dark:border-dark-primary bg-light-secondary-container/45 dark:bg-dark-primary-container/50'
                          : 'border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low hover:border-light-outline'
                      }`}
                    >
                      <span
                        className={`w-11 h-11 rounded-DEFAULT inline-flex items-center justify-center shrink-0 ${
                          active
                            ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                            : 'bg-light-surface-container-low dark:bg-dark-surface-container text-light-primary dark:text-dark-primary'
                        }`}
                      >
                        <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                          {option.icon}
                        </span>
                      </span>
                      <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                        <span className="font-headline text-[16px] text-light-on-surface dark:text-dark-on-surface">
                          {option.title}
                        </span>
                        <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          {option.description}
                        </span>
                      </div>
                      <span
                        className={`material-symbols-outlined text-[22px] shrink-0 ${
                          active
                            ? 'text-light-primary dark:text-dark-primary'
                            : 'text-light-outline-variant dark:text-dark-outline-variant'
                        }`}
                        aria-hidden="true"
                      >
                        {active ? 'check_circle' : 'radio_button_unchecked'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </motion.section>
          )}

          {step === 3 && (
            <motion.section
              key="step-3"
              initial={prefersReducedMotion ? false : { opacity: 0, x: direction * 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={prefersReducedMotion ? undefined : { opacity: 0, x: direction * -20 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="flex flex-col gap-5"
            >
              <div className="flex flex-col gap-1.5">
                <p className="font-label text-label-md text-[#8E4E00] dark:text-[#FFB778]">
                  Tutor personalization
                </p>
                <h1 className="font-headline text-headline-md md:text-headline-lg text-light-on-surface dark:text-dark-on-surface text-balance">
                  How do you learn best?
                </h1>
                <p className="font-body text-body-sm md:text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Your AI tutor immediately adapts every explanation and practice check to this style.
                </p>
              </div>

              <div className="flex flex-col gap-3">
                {LEARNING_STYLE_OPTIONS.map((option) => {
                  const active = learningStyle === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => setLearningStyle(option.id)}
                      className={`min-h-[72px] w-full p-4 rounded-md border text-left flex items-center gap-3.5 transition-colors ${
                        active
                          ? 'border-light-primary dark:border-dark-primary bg-light-secondary-container/45 dark:bg-dark-primary-container/50'
                          : 'border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low hover:border-light-outline'
                      }`}
                    >
                      <span
                        className={`w-11 h-11 rounded-DEFAULT inline-flex items-center justify-center shrink-0 ${
                          active
                            ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                            : 'bg-light-surface-container-low dark:bg-dark-surface-container text-light-primary dark:text-dark-primary'
                        }`}
                      >
                        <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                          {option.icon}
                        </span>
                      </span>
                      <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                        <span className="font-headline text-[16px] text-light-on-surface dark:text-dark-on-surface">
                          {option.title}
                        </span>
                        <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          {option.description}
                        </span>
                      </div>
                      <span
                        className={`material-symbols-outlined text-[22px] shrink-0 ${
                          active
                            ? 'text-light-primary dark:text-dark-primary'
                            : 'text-light-outline-variant dark:text-dark-outline-variant'
                        }`}
                        aria-hidden="true"
                      >
                        {active ? 'check_circle' : 'radio_button_unchecked'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </motion.section>
          )}

          {step === 4 && (
            <motion.section
              key="step-4"
              initial={prefersReducedMotion ? false : { opacity: 0, x: direction * 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={prefersReducedMotion ? undefined : { opacity: 0, x: direction * -20 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="flex flex-col gap-5"
            >
              <div className="flex flex-col gap-1.5">
                <p className="font-label text-label-md text-[#8E4E00] dark:text-[#FFB778]">
                  Starter Study Spaces
                </p>
                <h1 className="font-headline text-headline-md md:text-headline-lg text-light-on-surface dark:text-dark-on-surface text-balance">
                  Pick up to {Math.max(1, remainingSlots)} starter {remainingSlots === 1 ? 'course' : 'courses'}
                </h1>
                <p className="font-body text-body-sm md:text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Sorted for {faculty}. We’ll add them to your dashboard right away—or skip if you plan to upload your own lecture PDFs first.
                </p>
              </div>

              <div className="flex items-center justify-between text-xs font-body text-light-on-surface-variant dark:text-dark-on-surface-variant">
                <span>
                  Selected {selectedCourseIds.length} of {remainingSlots} starter spaces
                </span>
                {selectedCourseIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedCourseIds([])}
                    className="font-label text-light-primary dark:text-dark-primary hover:underline"
                  >
                    Clear selection
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {sortedCourses.map((course) => {
                  const alreadyOwned = existingPreparedCourseIds.includes(course.id);
                  const selected = selectedCourseIds.includes(course.id);
                  return (
                    <button
                      key={course.id}
                      type="button"
                      disabled={alreadyOwned}
                      onClick={() => toggleCourse(course.id)}
                      className={`min-h-[76px] p-3.5 rounded-md border text-left flex items-start justify-between gap-3 transition-colors disabled:opacity-60 ${
                        selected
                          ? 'border-light-primary dark:border-dark-primary bg-light-secondary-container/45 dark:bg-dark-primary-container/50'
                          : 'border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low hover:border-light-outline'
                      }`}
                    >
                      <div className="flex flex-col gap-0.5 min-w-0">
                        <span className="font-headline text-[15px] text-light-on-surface dark:text-dark-on-surface truncate">
                          {course.code} · {course.shortTitle}
                        </span>
                        <span className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          {course.topics.length} topics · {course.discipline}
                        </span>
                        {alreadyOwned && (
                          <span className="font-label text-[11px] text-light-primary dark:text-dark-primary">
                            Already in your study spaces
                          </span>
                        )}
                      </div>
                      <span
                        className={`material-symbols-outlined text-[20px] shrink-0 mt-0.5 ${
                          selected || alreadyOwned
                            ? 'text-light-primary dark:text-dark-primary'
                            : 'text-light-outline-variant dark:text-dark-outline-variant'
                        }`}
                        aria-hidden="true"
                      >
                        {selected || alreadyOwned ? 'check_circle' : 'add_circle_outline'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </motion.section>
          )}

          {step === 5 && (
            <motion.section
              key="step-5"
              initial={prefersReducedMotion ? false : { opacity: 0, x: direction * 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={prefersReducedMotion ? undefined : { opacity: 0, x: direction * -20 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="flex flex-col gap-6"
            >
              <div className="flex flex-col gap-1.5">
                <p className="font-label text-label-md text-[#8E4E00] dark:text-[#FFB778]">
                  Almost ready, {firstName}
                </p>
                <h1 className="font-headline text-headline-md md:text-headline-lg text-light-on-surface dark:text-dark-on-surface text-balance">
                  Join the ApexStudy AI WhatsApp community
                </h1>
                <p className="font-body text-body-sm md:text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Get new course drops, exam prep tips, past-question updates, and quick support straight from the team.
                </p>
              </div>

              {/* WhatsApp Community Invite Card */}
              <div className="rounded-md border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-5 flex flex-col gap-4">
                <div className="flex items-start gap-3.5">
                  <span className="w-12 h-12 rounded-full bg-light-secondary-container dark:bg-dark-surface-container text-light-primary dark:text-dark-primary inline-flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-[24px]" aria-hidden="true">
                      forum
                    </span>
                  </span>
                  <div className="flex flex-col gap-1 min-w-0">
                    <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                      ApexStudy AI Support &amp; Study Group
                    </h2>
                    <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Connect with other students, request courses or past questions, and reach support anytime.
                    </p>
                  </div>
                </div>

                <a
                  href={APEXSTUDY_SUPPORT_WHATSAPP_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setJoinedWhatsApp(true)}
                  className="min-h-[48px] w-full inline-flex items-center justify-center gap-2 rounded-full border border-light-primary dark:border-dark-primary bg-light-secondary-container/45 dark:bg-dark-primary-container/50 text-light-primary dark:text-dark-primary px-5 py-2.5 font-label text-label-lg hover:bg-light-secondary-container transition-colors"
                >
                  <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                    {joinedWhatsApp ? 'check_circle' : 'open_in_new'}
                  </span>
                  <span>
                    {joinedWhatsApp ? 'WhatsApp group opened · Join anytime' : 'Join ApexStudy AI WhatsApp Group'}
                  </span>
                </a>
              </div>

              {/* Clean Summary of Personalization */}
              <div className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container p-4 flex flex-col gap-2.5">
                <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                  Your personalized studio
                </span>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-body-sm font-body">
                  <div className="flex flex-col">
                    <dt className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Academic profile
                    </dt>
                    <dd className="text-light-on-surface dark:text-dark-on-surface font-medium">
                      {effectiveInstitution} · {level} · {department.trim() || faculty}
                    </dd>
                  </div>
                  <div className="flex flex-col">
                    <dt className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Learning style
                    </dt>
                    <dd className="text-light-on-surface dark:text-dark-on-surface font-medium">
                      {getLearningStyleLabel(learningStyle)}
                    </dd>
                  </div>
                  <div className="flex flex-col">
                    <dt className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Main goal
                    </dt>
                    <dd className="text-light-on-surface dark:text-dark-on-surface font-medium">
                      {getStudyGoalLabel(studyGoal)}
                    </dd>
                  </div>
                  <div className="flex flex-col">
                    <dt className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Starter courses
                    </dt>
                    <dd className="text-light-on-surface dark:text-dark-on-surface font-medium">
                      {selectedCourseIds.length > 0
                        ? selectedCourseIds
                            .map((id) => PREPARED_COURSES.find((c) => c.id === id)?.code || id)
                            .join(', ')
                        : 'Ready to upload your own notes'}
                    </dd>
                  </div>
                </dl>
              </div>
            </motion.section>
          )}
        </AnimatePresence>
      </main>

      {/* Clean Sticky Footer Action Bar */}
      <footer className="sticky bottom-0 z-20 bg-light-surface/95 dark:bg-dark-surface/95 backdrop-blur-sm border-t border-light-outline-variant/60 dark:border-dark-outline-variant/60 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="max-w-2xl mx-auto px-4 md:px-6 pt-3 flex items-center justify-between gap-3">
          {step === 4 ? (
            <button
              type="button"
              onClick={() => {
                setSelectedCourseIds([]);
                goNext();
              }}
              className="min-h-[46px] px-4 rounded-full font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface whitespace-nowrap"
            >
              Skip for now
            </button>
          ) : step === 5 ? (
            <span className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
              You can update these anytime in Settings.
            </span>
          ) : (
            <span className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Takes under a minute
            </span>
          )}

          {step < TOTAL_STEPS ? (
            <button
              type="button"
              onClick={goNext}
              className="min-h-[46px] px-6 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-lg hover:bg-light-primary-container transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <span>Continue</span>
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                arrow_forward
              </span>
            </button>
          ) : (
            <button
              type="button"
              disabled={saving}
              onClick={handleFinish}
              className="min-h-[46px] px-6 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-lg hover:bg-light-primary-container transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              <span>{saving ? 'Setting up your studio...' : 'Enter my Study Studio'}</span>
              {!saving && (
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  arrow_forward
                </span>
              )}
            </button>
          )}
        </div>
      </footer>
    </div>
  );
}
