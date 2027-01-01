import { useMemo, useState } from 'react';
import { DisciplineCategory, PreparedCourse, UserAccount, Workspace } from '../types';
import { PREPARED_COURSES } from '../data/preparedCourses';
import { CourseImage } from '../components/CourseImage';
import { CourseRequestCard } from '../components/CourseRequestCard';
import { getShortLevelLabel, isFirstYearLevel } from '../lib/onboarding';

interface ExploreCoursesViewProps {
  user: UserAccount;
  workspaces: Workspace[];
  onOpenCourse: (course: PreparedCourse) => void;
  onCreateWorkspace: () => void;
}

const DISCIPLINES: DisciplineCategory[] = [
  'All courses',
  'Biological Sciences',
  'Physical Sciences',
  'Mathematics & Engineering',
  'General Studies (GST)',
];

export function ExploreCoursesView({
  user,
  workspaces,
  onOpenCourse,
  onCreateWorkspace,
}: ExploreCoursesViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDiscipline, setSelectedDiscipline] = useState<DisciplineCategory>('All courses');
  const showFirstYearCatalog = isFirstYearLevel(user.studyLevel);
  const shortLevelLabel = getShortLevelLabel(user.studyLevel);

  const filteredCourses = useMemo(() => {
    if (!showFirstYearCatalog) return [];
    const q = searchQuery.trim().toLowerCase();
    return PREPARED_COURSES.filter((course) => {
      const matchesDiscipline =
        selectedDiscipline === 'All courses' || course.discipline === selectedDiscipline;
      const matchesQuery =
        !q ||
        course.title.toLowerCase().includes(q) ||
        course.code.toLowerCase().includes(q) ||
        course.description.toLowerCase().includes(q) ||
        course.tag.toLowerCase().includes(q) ||
        course.institutionContext.toLowerCase().includes(q);
      return matchesDiscipline && matchesQuery;
    });
  }, [searchQuery, selectedDiscipline, showFirstYearCatalog]);

  if (!showFirstYearCatalog) {
    const hasSchool = Boolean(user.institution && user.institution !== 'University');
    return (
      <main className="flex-1 w-full max-w-5xl mx-auto px-4 md:px-6 pt-6 pb-24 md:py-10 flex flex-col gap-6">
        <header className="flex flex-col gap-1.5 pb-4 border-b border-light-outline-variant dark:border-dark-outline-variant">
          <span className="font-label text-xs text-zinc-600 dark:text-zinc-400">
            {hasSchool ? `${user.institution} · ${shortLevelLabel}` : shortLevelLabel}
          </span>
          <h1 className="font-headline text-headline-md md:text-headline-lg text-light-on-surface dark:text-dark-on-surface">
            Your {shortLevelLabel} Courses
          </h1>
          <p className="font-body text-body-sm md:text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-2xl">
            Upload your {shortLevelLabel} handouts, slides, or past questions to study right away, or tell us which courses you want added for your department.
          </p>
        </header>

        <CourseRequestCard user={user} onCreateWorkspace={onCreateWorkspace} />
      </main>
    );
  }

  return (
    <main className="flex-1 w-full max-w-6xl mx-auto px-4 md:px-6 pt-5 pb-24 md:py-10 flex flex-col gap-5 md:gap-8">
      <header className="flex flex-col md:flex-row md:items-end justify-between gap-4 md:gap-6 pb-0 md:pb-6 border-b-0 md:border-b border-light-outline-variant dark:border-dark-outline-variant">
        <div className="flex flex-col gap-1 md:gap-1.5 max-w-xl">
          <h1 className="font-headline text-headline-md md:text-headline-lg text-light-on-surface dark:text-dark-on-surface">
            100-Level University Courses
          </h1>
          <p className="font-body text-body-sm md:text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Ready-made 100-level courses loaded with lecture notes, simple summaries, and university past questions.
          </p>
        </div>

        {/* Search Input */}
        <div className="w-full md:w-80 relative flex items-center shrink-0">
          <span
            className="material-symbols-outlined text-[18px] md:text-[20px] text-light-on-surface-variant dark:text-dark-on-surface-variant absolute left-3.5 pointer-events-none"
            aria-hidden="true"
          >
            search
          </span>
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search 100-level courses"
            placeholder="Search BIO 101, CHM 101, PHY 101, MTH..."
            className="w-full rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container pl-10 pr-4 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-outline focus:border-light-primary focus:ring-1 focus:ring-light-primary focus:outline-none"
          />
        </div>
      </header>

      {/* Faculty / Discipline Filter Chips */}
      <div
        className="flex items-center gap-2 overflow-x-auto -mx-4 px-4 pb-1 no-scrollbar md:mx-0 md:px-0 md:flex-wrap md:overflow-visible md:pb-0"
        role="tablist"
        aria-label="Course disciplines"
      >
        {DISCIPLINES.map((discipline) => {
          const active = selectedDiscipline === discipline;
          return (
            <button
              key={discipline}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSelectedDiscipline(discipline)}
              className={
                active
                  ? 'min-h-[40px] rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-4 py-1.5 font-label text-label-md whitespace-nowrap shrink-0'
                  : 'min-h-[40px] rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-4 py-1.5 font-label text-label-md hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high whitespace-nowrap shrink-0'
              }
            >
              {discipline}
            </button>
          );
        })}
      </div>

      {/* Course Grid */}
      {filteredCourses.length === 0 ? (
        <div className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-8 md:p-10 text-center flex flex-col items-center gap-3">
          <p className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
            No 100-level courses match &ldquo;{searchQuery}&rdquo;
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setSelectedDiscipline('All courses');
            }}
            className="rounded-full border border-light-outline-variant px-4 py-1.5 font-label text-label-md text-light-primary dark:text-dark-primary hover:bg-light-surface-container-low"
          >
            Reset filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-6 items-stretch">
          {filteredCourses.map((course) => {
            const existingWs = workspaces.find((w) => w.preparedCourseId === course.id);
            const completedCount = existingWs
              ? existingWs.topics.filter((t) => t.status === 'completed').length
              : 0;
            const driveCount = course.driveMaterials?.length || 0;

            return (
              <article
                key={course.id}
                className="h-full rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant overflow-hidden flex flex-col justify-between"
              >
                <div>
                  <CourseImage
                    src={course.imageUrl}
                    alt={course.imageAlt}
                    code={course.code}
                    className="w-full h-36 md:h-40 object-cover"
                  />
                  <div className="p-4 md:p-6 md:pb-4 flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-mono-sm text-light-primary dark:text-dark-primary truncate">
                        {course.code} · {course.tag}
                      </span>
                      <span className="font-body text-body-sm md:font-label md:text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums shrink-0">
                        {existingWs
                          ? `${completedCount}/${course.topics.length} completed`
                          : `${course.topics.length} topics`}
                      </span>
                    </div>
                    <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                      {course.title}
                    </h2>
                    <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
                      {course.description}
                    </p>
                    <p className="font-body text-label-sm text-light-outline dark:text-dark-outline pt-1">
                      {course.institutionContext}
                    </p>
                  </div>
                </div>
                <div className="px-4 py-2.5 md:px-6 md:py-4 flex flex-wrap items-center justify-between gap-2 border-t border-light-surface-container dark:border-dark-surface-container">
                  <div className="flex items-center gap-2 text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    <span>{driveCount > 0 ? `${driveCount} Drive PDFs` : course.examFormatLabel}</span>
                    {course.driveFolderUrl && (
                      <a
                        href={course.driveFolderUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center min-h-[40px] px-1 font-label text-label-sm text-light-primary dark:text-dark-primary hover:underline"
                      >
                        Drive ↗
                      </a>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenCourse(course)}
                    className="inline-flex items-center min-h-[40px] font-label text-label-lg text-light-primary dark:text-dark-primary hover:underline whitespace-nowrap"
                  >
                    {existingWs ? 'Resume study space →' : 'Open study space →'}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
}
