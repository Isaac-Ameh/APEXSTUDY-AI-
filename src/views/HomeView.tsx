import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AppView, PreparedCourse, UserAccount, Workspace } from '../types';
import { PREPARED_COURSES } from '../data/preparedCourses';
import { CourseImage } from '../components/CourseImage';
import { SwipeableStudySpaceCard } from '../components/SwipeableStudySpaceCard';

interface HomeViewProps {
  user: UserAccount;
  workspaces: Workspace[];
  mode: 'home' | 'workspaces';
  onNavigate: (view: AppView) => void;
  onOpenWorkspace: (workspaceId: string) => void;
  onOpenPreparedCourse: (course: PreparedCourse) => void;
  onDeleteWorkspace?: (workspaceId: string) => void;
}

interface PendingDeleteItem {
  workspace: Workspace;
  timerId: number;
}

function scoreCourseForFaculty(course: PreparedCourse, faculty?: string): number {
  const f = (faculty || '').toLowerCase();
  if (!f) return 1;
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
  if (f.includes('arts') || f.includes('social') || f.includes('management') || f.includes('law')) {
    if (course.discipline === 'General Studies (GST)') return 3;
    return 1;
  }
  return 1;
}

export function HomeView({
  user,
  workspaces,
  mode,
  onNavigate,
  onOpenWorkspace,
  onOpenPreparedCourse,
  onDeleteWorkspace,
}: HomeViewProps) {
  const [pendingDeletes, setPendingDeletes] = useState<Record<string, PendingDeleteItem>>({});
  const [latestDeletedId, setLatestDeletedId] = useState<string | null>(null);
  const [showHowItWorks, setShowHowItWorks] = useState(false);
  const pendingDeletesRef = useRef<Record<string, PendingDeleteItem>>({});
  const onDeleteRef = useRef(onDeleteWorkspace);
  onDeleteRef.current = onDeleteWorkspace;

  useEffect(() => {
    pendingDeletesRef.current = pendingDeletes;
  }, [pendingDeletes]);

  // Commit any pending deletions if the user leaves HomeView before the undo window expires
  useEffect(() => {
    return () => {
      const entries = Object.values(pendingDeletesRef.current);
      for (const entry of entries) {
        window.clearTimeout(entry.timerId);
        onDeleteRef.current?.(entry.workspace.id);
      }
    };
  }, []);

  const queueSwipeDelete = (workspaceId: string) => {
    if (!onDeleteWorkspace) return;
    const target = workspaces.find((w) => w.id === workspaceId);
    if (!target) {
      onDeleteWorkspace(workspaceId);
      return;
    }

    const existing = pendingDeletesRef.current[workspaceId];
    if (existing) {
      window.clearTimeout(existing.timerId);
    }

    const timerId = window.setTimeout(() => {
      setPendingDeletes((prev) => {
        const next = { ...prev };
        delete next[workspaceId];
        return next;
      });
      setLatestDeletedId((curr) => (curr === workspaceId ? null : curr));
      onDeleteRef.current?.(workspaceId);
    }, 5000);

    setPendingDeletes((prev) => ({
      ...prev,
      [workspaceId]: { workspace: target, timerId },
    }));
    setLatestDeletedId(workspaceId);
  };

  const handleUndoDelete = (workspaceId: string) => {
    const entry = pendingDeletesRef.current[workspaceId];
    if (entry) {
      window.clearTimeout(entry.timerId);
    }
    setPendingDeletes((prev) => {
      const next = { ...prev };
      delete next[workspaceId];
      return next;
    });
    setLatestDeletedId((curr) => (curr === workspaceId ? null : curr));
  };

  const visibleWorkspaces = workspaces.filter((ws) => !pendingDeletes[ws.id]);
  const activeUndoItem = latestDeletedId ? pendingDeletes[latestDeletedId] : null;
  const firstName = user.fullName.split(/\s+/)[0] || user.fullName;
  const isFirstTime = visibleWorkspaces.length === 0 && Object.keys(pendingDeletes).length === 0;
  const isUpperLevel = /200|300|400|500|postgraduate/i.test(user.studyLevel || '');
  const sortedPreparedCourses = [...PREPARED_COURSES].sort((a, b) => {
    const diff = scoreCourseForFaculty(b, user.faculty) - scoreCourseForFaculty(a, user.faculty);
    if (diff !== 0) return diff;
    return a.code.localeCompare(b.code);
  });
  const featuredCourses = sortedPreparedCourses.slice(0, isUpperLevel ? 3 : 6);

  const renderUndoToast = () => (
    <AnimatePresence>
      {activeUndoItem && (
        <motion.div
          key={activeUndoItem.workspace.id}
          initial={{ opacity: 0, y: 20, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 14, scale: 0.96 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          role="status"
          aria-live="polite"
          className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-2rem)] max-w-md rounded-md bg-[#003629] dark:bg-[#112A23] text-white border border-white/10 shadow-xl overflow-hidden"
        >
          <div className="px-4 py-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="material-symbols-outlined text-[18px] text-[#F0B469] shrink-0" aria-hidden="true">
                delete_sweep
              </span>
              <span className="font-body text-body-sm truncate">
                Removed <strong className="font-medium">{activeUndoItem.workspace.title}</strong>
              </span>
            </div>
            <button
              type="button"
              onClick={() => handleUndoDelete(activeUndoItem.workspace.id)}
              className="shrink-0 min-h-[36px] px-3.5 rounded-sm bg-white/15 hover:bg-white/25 font-label text-label-md text-white transition-colors whitespace-nowrap"
            >
              Undo
            </button>
          </div>
          <motion.div
            initial={{ scaleX: 1 }}
            animate={{ scaleX: 0 }}
            transition={{ duration: 5, ease: 'linear' }}
            style={{ transformOrigin: 'left center' }}
            className="h-0.5 w-full bg-[#C87D32]"
          />
        </motion.div>
      )}
    </AnimatePresence>
  );

  if (mode === 'workspaces') {
    return (
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 md:px-6 pt-6 pb-24 md:py-10 flex flex-col gap-6 md:gap-8">
        <header className="flex flex-col md:flex-row md:items-end justify-between gap-4 md:gap-6 pb-5 md:pb-6 border-b border-light-outline-variant dark:border-dark-outline-variant">
          <div className="flex flex-col gap-1 md:gap-1.5 max-w-xl">
            <h1 className="font-headline text-headline-md md:text-headline-lg text-light-on-surface dark:text-dark-on-surface">
              My Study Spaces
            </h1>
            <p className="font-body text-body-sm md:text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
              All of your prepared courses and personal study spaces, synced with your conversation and progress.
            </p>
          </div>
          <div className="flex items-center gap-3 w-full md:w-auto">
            <button
              type="button"
              onClick={() => onNavigate('create-workspace')}
              className="w-full md:w-auto inline-flex items-center justify-center gap-2 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-3 md:py-2.5 font-label text-label-lg hover:bg-light-primary-container"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                add
              </span>
              <span>Create Study Space</span>
            </button>
          </div>
        </header>

        {visibleWorkspaces.length === 0 ? (
          <div className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-dashed border-light-outline-variant dark:border-dark-outline-variant p-6 md:p-10 text-center flex flex-col items-center gap-4">
            <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
              You have no study spaces yet
            </h2>
            <p className="font-body text-body-sm md:text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-md">
              Create a study space from your own lecture notes or open a prepared course from the catalogue.
            </p>
            <div className="w-full sm:w-auto flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5 sm:gap-3 pt-2">
              <button
                type="button"
                onClick={() => onNavigate('create-workspace')}
                className="inline-flex items-center justify-center gap-2 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-2.5 font-label text-label-lg hover:bg-light-primary-container"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  add
                </span>
                <span>Create Study Space</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('explore')}
                className="inline-flex items-center justify-center gap-2 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-5 py-2.5 font-label text-label-lg hover:bg-light-surface-container-low"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  menu_book
                </span>
                <span>Explore Courses</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-6 items-stretch">
            <AnimatePresence mode="popLayout">
              {visibleWorkspaces.map((ws) => (
                <SwipeableStudySpaceCard
                  key={ws.id}
                  workspace={ws}
                  compactMobileSummary={false}
                  onOpen={onOpenWorkspace}
                  onDelete={onDeleteWorkspace ? queueSwipeDelete : undefined}
                />
              ))}
            </AnimatePresence>
          </div>
        )}
        {renderUndoToast()}
      </main>
    );
  }

  return (
    <main className="flex-1 w-full min-w-0 max-w-6xl mx-auto px-4 md:px-6 pt-6 pb-24 md:py-12 flex flex-col gap-7 md:gap-12 overflow-x-hidden">
      {/* Hero & Primary Entry Points */}
      <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-5 lg:gap-6 pb-6 md:pb-8 border-b border-light-outline-variant dark:border-dark-outline-variant">
        <div className="flex flex-col gap-1.5 md:gap-2 max-w-xl">
          <h1 className="font-display text-display-lg-mobile md:text-display-lg text-light-on-surface dark:text-dark-on-surface text-balance">
            {isFirstTime ? `Welcome to ApexStudy, ${firstName}` : `Welcome back, ${firstName}`}
          </h1>
          <p className="font-body text-body-md md:text-body-lg text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
            {isFirstTime
              ? 'Type any course name, paste your syllabus, or upload PDF/Word/slide notes—and get a step-by-step AI tutor, visuals, and timed Practice Exams.'
              : 'Resume a Study Space below, create a new course (with or without notes), or explore ready-made courses.'}
          </p>
          {!isFirstTime && (
            <button
              type="button"
              onClick={() => setShowHowItWorks((v) => !v)}
              className="self-start mt-0.5 inline-flex items-center gap-1 font-label text-label-md text-light-primary dark:text-dark-primary hover:underline"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                {showHowItWorks ? 'expand_less' : 'help_outline'}
              </span>
              <span>{showHowItWorks ? 'Hide quick guide' : 'How ApexStudy works (3 steps)'}</span>
            </button>
          )}
        </div>

        <div className="w-full md:w-auto flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 md:gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('create-workspace')}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-6 py-3 md:py-2.5 font-label text-label-lg transition-colors duration-state-change ease-state-change hover:bg-light-primary-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary focus-visible:ring-offset-2 focus-visible:ring-offset-light-surface whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              add
            </span>
            <span>{isFirstTime ? 'Create your first Study Space' : 'Create Study Space'}</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('explore')}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-5 py-2.5 font-label text-label-lg transition-colors duration-state-change ease-state-change hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-[18px] text-light-on-surface-variant dark:text-dark-on-surface-variant" aria-hidden="true">
              menu_book
            </span>
            <span>Explore Courses</span>
          </button>
        </div>
      </section>

      {/* Returning User Continue Learning OR First-Time Empty State */}
      {isFirstTime ? (
        <section className="flex flex-col gap-3 md:gap-5">
          <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1 sm:gap-4">
            <h2 className="font-headline text-headline-sm md:text-headline-md text-light-on-surface dark:text-dark-on-surface">
              Your Study Spaces
            </h2>
            <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Ready for your first course
            </span>
          </div>

          <div className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-dashed border-light-outline-variant dark:border-dark-outline-variant p-4 md:p-8 flex flex-col gap-4 md:gap-6">
            <div className="flex flex-wrap items-start justify-between gap-4 md:gap-6">
              <div className="flex flex-col gap-1 md:gap-1.5 max-w-xl">
                <h3 className="font-label text-label-lg md:font-headline md:text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                  Build a Study Space for any course in 60 seconds
                </h3>
                <p className="font-body text-body-sm md:text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
                  Works for any level or discipline—with your lecture PDFs, pasted course topics, or just the course title alone.
                </p>
              </div>

              <button
                type="button"
                onClick={() => onNavigate('create-workspace')}
                className="hidden md:inline-flex items-center justify-center gap-2 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container text-light-primary dark:text-dark-primary px-5 py-2.5 font-label text-label-lg hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high shrink-0 whitespace-nowrap"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  auto_awesome
                </span>
                <span>Start a Study Space</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 md:gap-5 md:pt-4 md:border-t md:border-light-surface-container md:dark:border-dark-surface-container">
              <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container p-3 md:p-4 flex items-start md:flex-col gap-2.5 md:gap-1.5">
                <span className="material-symbols-outlined text-[18px] text-light-primary dark:text-dark-primary mt-0.5 md:hidden shrink-0" aria-hidden="true">
                  description
                </span>
                <div className="hidden md:flex items-center gap-2 text-light-primary dark:text-dark-primary">
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    description
                  </span>
                  <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                    1. Course name or notes
                  </span>
                </div>
                <div className="flex flex-col md:contents">
                  <span className="md:hidden font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                    1. Course name or notes
                  </span>
                  <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
                    Upload PDFs, DOCX, PPTX, or photos—or just paste topics / enter your course title. No file required.
                  </p>
                </div>
              </div>

              <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container p-3 md:p-4 flex items-start md:flex-col gap-2.5 md:gap-1.5">
                <span className="material-symbols-outlined text-[18px] text-light-primary dark:text-dark-primary mt-0.5 md:hidden shrink-0" aria-hidden="true">
                  list_alt
                </span>
                <div className="hidden md:flex items-center gap-2 text-light-primary dark:text-dark-primary">
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    list_alt
                  </span>
                  <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                    2. Review your topic roadmap
                  </span>
                </div>
                <div className="flex flex-col md:contents">
                  <span className="md:hidden font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                    2. Review your topic roadmap
                  </span>
                  <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
                    Reorder or refine the exact syllabus before your first lesson.
                  </p>
                </div>
              </div>

              <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container p-3 md:p-4 flex items-start md:flex-col gap-2.5 md:gap-1.5">
                <span className="material-symbols-outlined text-[18px] text-light-primary dark:text-dark-primary mt-0.5 md:hidden shrink-0" aria-hidden="true">
                  quiz
                </span>
                <div className="hidden md:flex items-center gap-2 text-light-primary dark:text-dark-primary">
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    quiz
                  </span>
                  <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                    3. Master &amp; test yourself
                  </span>
                </div>
                <div className="flex flex-col md:contents">
                  <span className="md:hidden font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                    3. Master &amp; test yourself
                  </span>
                  <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
                    Deep topic lessons, interactive checks, timed Practice Exams, and Targeted Revision.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>
      ) : (
        <>
          {showHowItWorks && (
            <section className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 md:p-5 grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="rounded-sm bg-light-surface-container-low dark:bg-dark-surface-container p-3 flex flex-col gap-1">
                <span className="font-label text-label-md text-light-primary dark:text-dark-primary">
                  1. Create or pick a course
                </span>
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Upload PDF/DOCX/PPTX notes, paste course topics, or just type your course name—ApexStudy builds your outline.
                </p>
              </div>
              <div className="rounded-sm bg-light-surface-container-low dark:bg-dark-surface-container p-3 flex flex-col gap-1">
                <span className="font-label text-label-md text-light-primary dark:text-dark-primary">
                  2. Learn topic by topic
                </span>
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Inside any Study Space, use <strong>Outline</strong> to jump topics, <strong>Materials</strong> to add notes, and ask questions anytime.
                </p>
              </div>
              <div className="rounded-sm bg-light-surface-container-low dark:bg-dark-surface-container p-3 flex flex-col gap-1">
                <span className="font-label text-label-md text-light-primary dark:text-dark-primary">
                  3. Take a Practice Exam
                </span>
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Tap <strong>Practice Exam</strong> inside any course for timed MCQ or written theory tests with instant AI review.
                </p>
              </div>
            </section>
          )}
        <section className="flex flex-col gap-4 md:gap-5">
          <div className="flex items-baseline justify-between gap-2 md:gap-4">
            <h2 className="font-headline text-headline-sm md:text-headline-md text-light-on-surface dark:text-dark-on-surface">
              Continue Learning
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('workspaces')}
              className="inline-flex items-center min-h-[44px] px-1 font-label text-label-md md:text-label-lg text-light-primary dark:text-dark-primary hover:underline shrink-0"
            >
              View all<span className="hidden md:inline">&nbsp;study spaces</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-6 items-stretch">
            <AnimatePresence mode="popLayout">
              {visibleWorkspaces.slice(0, 3).map((ws) => (
                <SwipeableStudySpaceCard
                  key={ws.id}
                  workspace={ws}
                  compactMobileSummary={true}
                  onOpen={onOpenWorkspace}
                  onDelete={onDeleteWorkspace ? queueSwipeDelete : undefined}
                />
              ))}
            </AnimatePresence>
          </div>
        </section>
        </>
      )}

      {/* Try Out Ready-Made 100-Level Courses */}
      <section className="flex flex-col gap-3 md:gap-5">
        <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1.5 sm:gap-4">
          <div className="flex flex-col gap-0.5 min-w-0">
            <h2 className="font-headline text-headline-sm md:text-headline-md text-light-on-surface dark:text-dark-on-surface">
              Try Out Ready-Made 100-Level Courses
            </h2>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {isUpperLevel
                ? 'Want to see how ApexStudy teaches before uploading your own notes? Try a ready-made 100-level sample course below, or upload materials for any level.'
                : 'No notes handy yet—or taking 100-level courses? Jump into a ready-made course with pre-loaded notes and past questions.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('explore')}
            className="self-start sm:self-auto inline-flex items-center min-h-[40px] sm:min-h-[44px] px-1 font-label text-label-md md:text-label-lg text-light-primary dark:text-dark-primary hover:underline shrink-0 whitespace-nowrap"
          >
            <span className="md:hidden">Browse all</span>
            <span className="hidden md:inline">Browse all {PREPARED_COURSES.length} courses</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 md:gap-6 items-stretch">
          {featuredCourses.map((course) => (
            <button
              key={course.id}
              type="button"
              onClick={() => onOpenPreparedCourse(course)}
              className="text-left h-full flex flex-row md:flex-col items-center md:items-stretch justify-between gap-3 md:gap-0 p-3 md:p-0 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant overflow-hidden transition-colors duration-state-change ease-state-change hover:bg-light-surface-container dark:hover:bg-dark-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary"
            >
              <div className="flex flex-row md:flex-col items-center md:items-stretch gap-3 md:gap-0 flex-1 min-w-0 w-full">
                <CourseImage
                  src={course.imageUrl}
                  alt={course.imageAlt}
                  code={course.code}
                  className="w-20 h-20 md:w-full md:h-40 rounded-sm md:rounded-none object-cover shrink-0"
                />
                <div className="flex flex-col gap-0.5 md:gap-1.5 min-w-0 flex-1 md:p-5 md:pb-3">
                  <span className="font-mono text-mono-sm text-light-primary dark:text-dark-primary truncate">
                    {course.code} · {course.tag}
                  </span>
                  <h3 className="font-body text-body-md font-medium md:font-headline md:text-headline-sm text-light-on-surface dark:text-dark-on-surface truncate md:whitespace-normal">
                    {course.title}
                  </h3>
                  <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                    {course.topics.length} topics · Notes &amp; Past Questions
                  </p>
                </div>
              </div>
              <span
                className="material-symbols-outlined text-[20px] text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0 md:hidden"
                aria-hidden="true"
              >
                chevron_right
              </span>
              <div className="hidden md:block px-5 pb-4 pt-2">
                <span className="font-label text-label-md text-light-primary dark:text-dark-primary">
                  Try this course →
                </span>
              </div>
            </button>
          ))}
        </div>
      </section>
      {renderUndoToast()}
    </main>
  );
}
