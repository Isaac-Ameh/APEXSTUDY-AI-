import { useMemo, useState } from 'react';
import { DisciplineCategory, PreparedCourse, Workspace } from '../types';
import { PREPARED_COURSES } from '../data/preparedCourses';
import { CourseImage } from '../components/CourseImage';

interface ExploreCoursesViewProps {
  workspaces: Workspace[];
  onOpenCourse: (course: PreparedCourse) => void;
}

const DISCIPLINES: DisciplineCategory[] = [
  'All disciplines',
  'AI & Quantum',
  'Life Sciences',
  'Law & Policy',
  'Economics',
];

export function ExploreCoursesView({ workspaces, onOpenCourse }: ExploreCoursesViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDiscipline, setSelectedDiscipline] = useState<DisciplineCategory>('All disciplines');

  const filteredCourses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return PREPARED_COURSES.filter((course) => {
      const matchesDiscipline =
        selectedDiscipline === 'All disciplines' || course.discipline === selectedDiscipline;
      const matchesQuery =
        !q ||
        course.title.toLowerCase().includes(q) ||
        course.code.toLowerCase().includes(q) ||
        course.description.toLowerCase().includes(q) ||
        course.tag.toLowerCase().includes(q);
      return matchesDiscipline && matchesQuery;
    });
  }, [searchQuery, selectedDiscipline]);

  return (
    <main className="flex-1 w-full max-w-6xl mx-auto px-6 py-10 flex flex-col gap-8">
      <header className="flex flex-wrap items-end justify-between gap-6 pb-6 border-b border-light-outline-variant dark:border-dark-outline-variant">
        <div className="flex flex-col gap-1.5 max-w-xl">
          <h1 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface">
            Learn about big ideas today
          </h1>
          <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Simple, research-backed guides to what&apos;s shaping AI, science, law, and economics—built for curiosity.
          </p>
        </div>

        {/* Search Input */}
        <div className="w-full sm:w-80 relative flex items-center">
          <span
            className="material-symbols-outlined text-[20px] text-light-on-surface-variant dark:text-dark-on-surface-variant absolute left-3.5 pointer-events-none"
            aria-hidden="true"
          >
            search
          </span>
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search topics and courses"
            placeholder="Search AI, genetics, law..."
            className="w-full rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container pl-10 pr-4 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-outline focus:border-light-primary focus:ring-1 focus:ring-light-primary focus:outline-none"
          />
        </div>
      </header>

      {/* Subject Filter Chips */}
      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Course disciplines">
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
                  ? 'rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-4 py-1.5 font-label text-label-md whitespace-nowrap'
                  : 'rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-4 py-1.5 font-label text-label-md hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high whitespace-nowrap'
              }
            >
              {discipline}
            </button>
          );
        })}
      </div>

      {/* Course Grid */}
      {filteredCourses.length === 0 ? (
        <div className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-10 text-center flex flex-col items-center gap-3">
          <p className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
            No prepared courses match &ldquo;{searchQuery}&rdquo;
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setSelectedDiscipline('All disciplines');
            }}
            className="rounded-full border border-light-outline-variant px-4 py-1.5 font-label text-label-md text-light-primary hover:bg-light-surface-container-low"
          >
            Reset filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 items-stretch">
          {filteredCourses.map((course) => {
            const existingWs = workspaces.find((w) => w.preparedCourseId === course.id);
            const completedCount = existingWs
              ? existingWs.topics.filter((t) => t.status === 'completed').length
              : 0;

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
                    className="w-full h-44 object-cover"
                  />
                  <div className="p-6 pb-4 flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-mono-sm text-light-primary dark:text-dark-primary">
                        {course.code} · {course.tag}
                      </span>
                      <span className="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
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
                <div className="px-6 py-4 flex items-center justify-between border-t border-light-surface-container dark:border-dark-surface-container">
                  <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {course.examFormatLabel}
                  </span>
                  <button
                    type="button"
                    onClick={() => onOpenCourse(course)}
                    className="font-label text-label-lg text-light-primary dark:text-dark-primary hover:underline"
                  >
                    {existingWs ? 'Resume workspace →' : 'Open workspace →'}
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
