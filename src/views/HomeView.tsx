import { AppView, PreparedCourse, UserAccount, Workspace } from '../types';
import { PREPARED_COURSES } from '../data/preparedCourses';
import { CourseImage } from '../components/CourseImage';

interface HomeViewProps {
  user: UserAccount;
  workspaces: Workspace[];
  mode: 'home' | 'workspaces';
  onNavigate: (view: AppView) => void;
  onOpenWorkspace: (workspaceId: string) => void;
  onOpenPreparedCourse: (course: PreparedCourse) => void;
  onDeleteWorkspace?: (workspaceId: string) => void;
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
  const firstName = user.fullName.split(/\s+/)[0] || user.fullName;
  const isFirstTime = workspaces.length === 0;
  const featuredCourses = PREPARED_COURSES.slice(0, 6);

  if (mode === 'workspaces') {
    return (
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 md:px-6 pt-6 pb-24 md:py-10 flex flex-col gap-6 md:gap-8">
        <header className="flex flex-col md:flex-row md:items-end justify-between gap-4 md:gap-6 pb-5 md:pb-6 border-b border-light-outline-variant dark:border-dark-outline-variant">
          <div className="flex flex-col gap-1 md:gap-1.5 max-w-xl">
            <h1 className="font-headline text-headline-md md:text-headline-lg text-light-on-surface dark:text-dark-on-surface">
              My Workspaces
            </h1>
            <p className="font-body text-body-sm md:text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
              All of your prepared courses and personal study workspaces, synced with your conversation and progress.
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
              <span>Create Workspace</span>
            </button>
          </div>
        </header>

        {workspaces.length === 0 ? (
          <div className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-dashed border-light-outline-variant dark:border-dark-outline-variant p-6 md:p-10 text-center flex flex-col items-center gap-4">
            <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
              You have no study workspaces yet
            </h2>
            <p className="font-body text-body-sm md:text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-md">
              Create a workspace from your own lecture notes or open a prepared course from the catalogue.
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
                <span>Create Workspace</span>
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
            {workspaces.map((ws) => {
              const currentTopic = ws.topics[ws.currentTopicIndex] || ws.topics[0];
              const isPending = ws.statusBadge === 'Check pending';
              return (
                <article
                  key={ws.id}
                  className="h-full flex flex-col justify-between gap-3.5 md:gap-5 rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 md:p-6 transition-colors duration-state-change ease-state-change hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container"
                >
                  <div className="flex flex-col gap-2.5 md:gap-3 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        role="status"
                        className={
                          isPending
                            ? 'inline-flex items-center gap-1.5 rounded-full bg-light-secondary-container text-light-on-secondary-container px-2.5 md:px-3 py-0.5 md:py-1 font-label text-label-md'
                            : 'inline-flex items-center gap-1.5 rounded-full bg-light-surface-container dark:bg-dark-surface-container-high text-light-on-surface-variant dark:text-dark-on-surface-variant px-2.5 md:px-3 py-0.5 md:py-1 font-label text-label-md'
                        }
                      >
                        {ws.statusBadge}
                      </span>
                      <div className="flex items-center gap-1.5 md:gap-2 shrink-0">
                        <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                          {ws.lastActivityLabel}
                        </span>
                        {onDeleteWorkspace && (
                          <button
                            type="button"
                            onClick={() => onDeleteWorkspace(ws.id)}
                            aria-label={`Remove ${ws.title}`}
                            className="inline-flex items-center justify-center w-10 h-10 -mr-1.5 rounded-full text-light-outline hover:text-light-error hover:bg-light-surface-container"
                          >
                            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                              delete_outline
                            </span>
                          </button>
                        )}
                      </div>
                    </div>
                    <header className="flex flex-col gap-0.5 md:gap-1 min-w-0">
                      <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                        {ws.title}
                      </h2>
                      <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                        Topic {Math.min(ws.currentTopicIndex + 1, ws.topics.length)} of {ws.topics.length}
                        {currentTopic ? ` · ${currentTopic.title}` : ''}
                      </p>
                    </header>
                    <p className="font-body text-body-sm md:text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
                      {ws.summaryPreview}
                    </p>
                  </div>
                  <div className="flex items-center justify-between pt-2.5 md:pt-3 border-t border-light-surface-container dark:border-dark-surface-container">
                    <button
                      type="button"
                      onClick={() => onOpenWorkspace(ws.id)}
                      className="w-full min-h-[44px] flex items-center justify-between font-label text-label-lg text-light-primary dark:text-dark-primary hover:underline"
                    >
                      <span>Continue Learning</span>
                      <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                        arrow_forward
                      </span>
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

  return (
    <main className="flex-1 w-full max-w-6xl mx-auto px-4 md:px-6 pt-6 pb-24 md:py-12 flex flex-col gap-7 md:gap-12">
      {/* Hero & Primary Entry Points */}
      <section className="flex flex-col md:flex-row md:items-end justify-between gap-5 md:gap-6 pb-6 md:pb-8 border-b border-light-outline-variant dark:border-dark-outline-variant">
        <div className="flex flex-col gap-1.5 md:gap-2 max-w-xl">
          <h1 className="font-display text-display-lg-mobile md:text-display-lg text-light-on-surface dark:text-dark-on-surface text-balance">
            {isFirstTime ? `Welcome to ApexStudy, ${firstName}` : `Welcome back, ${firstName}`}
          </h1>
          <p className="font-body text-body-md md:text-body-lg text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
            {isFirstTime
              ? 'Turn your lecture notes into a guided course workspace, or start right away with a 100-level university course below.'
              : 'Resume your course conversation, or turn new lecture notes and past questions into a guided workspace.'}
          </p>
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
            <span>{isFirstTime ? 'Create your first workspace' : 'Create Workspace'}</span>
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
          <div className="flex items-center justify-between gap-4">
            <h2 className="font-headline text-headline-sm md:text-headline-md text-light-on-surface dark:text-dark-on-surface">
              Your Workspaces
            </h2>
            <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              0 workspaces yet
            </span>
          </div>

          <div className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-dashed border-light-outline-variant dark:border-dark-outline-variant p-4 md:p-8 flex flex-col gap-4 md:gap-6">
            <div className="flex flex-wrap items-start justify-between gap-4 md:gap-6">
              <div className="flex flex-col gap-1 md:gap-1.5 max-w-lg">
                <h3 className="font-label text-label-lg md:font-headline md:text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                  Start your first study workspace in three steps
                </h3>
                <p className="font-body text-body-sm md:text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
                  Upload your course syllabus, lecture slides, or past questions and ApexStudy builds a structured tutor around your exact exam format.
                </p>
              </div>

              <button
                type="button"
                onClick={() => onNavigate('create-workspace')}
                className="hidden md:inline-flex items-center justify-center gap-2 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-2.5 font-label text-label-lg hover:bg-light-primary-container shrink-0"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  upload_file
                </span>
                <span>Upload course materials</span>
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
                    1. Add your materials
                  </span>
                </div>
                <div className="flex flex-col md:contents">
                  <span className="md:hidden font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                    1. Add your materials
                  </span>
                  <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
                    PDFs, Word docs, slides, or photos of handwritten notes.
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
                    2. Confirm your outline
                  </span>
                </div>
                <div className="flex flex-col md:contents">
                  <span className="md:hidden font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                    2. Confirm your outline
                  </span>
                  <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
                    Review and adjust the topic order before your first lesson.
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
                    3. Learn &amp; practice
                  </span>
                </div>
                <div className="flex flex-col md:contents">
                  <span className="md:hidden font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                    3. Learn &amp; practice
                  </span>
                  <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
                    Interactive lessons, understanding checks, and timed Practice Exams.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>
      ) : (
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
              View all<span className="hidden md:inline">&nbsp;workspaces</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 md:gap-6 items-stretch">
            {workspaces.slice(0, 3).map((ws) => {
              const currentTopic = ws.topics[ws.currentTopicIndex] || ws.topics[0];
              const isPending = ws.statusBadge === 'Check pending';
              return (
                <button
                  key={ws.id}
                  type="button"
                  onClick={() => onOpenWorkspace(ws.id)}
                  className="text-left h-full flex flex-col justify-between gap-3 md:gap-5 rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 md:p-6 transition-colors duration-state-change ease-state-change hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary"
                >
                  <div className="flex flex-col gap-2.5 md:gap-3 w-full min-w-0">
                    <div className="flex items-center justify-between gap-2 w-full">
                      <span
                        role="status"
                        className={
                          isPending
                            ? 'inline-flex items-center gap-1.5 rounded-full bg-light-secondary-container text-light-on-secondary-container px-2.5 md:px-3 py-0.5 md:py-1 font-label text-label-md'
                            : 'inline-flex items-center gap-1.5 rounded-full bg-light-surface-container dark:bg-dark-surface-container-high text-light-on-surface-variant dark:text-dark-on-surface-variant px-2.5 md:px-3 py-0.5 md:py-1 font-label text-label-md'
                        }
                      >
                        {ws.statusBadge}
                      </span>
                      <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums shrink-0">
                        {ws.lastActivityLabel}
                      </span>
                    </div>
                    <header className="flex flex-col gap-0.5 md:gap-1 min-w-0">
                      <h3 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                        {ws.title}
                      </h3>
                      <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                        Topic {Math.min(ws.currentTopicIndex + 1, ws.topics.length)} of {ws.topics.length}
                        {currentTopic ? ` · ${currentTopic.title}` : ''}
                      </p>
                    </header>
                    <p className="hidden md:block font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
                      {ws.summaryPreview}
                    </p>
                  </div>
                  <div className="w-full flex items-center justify-between pt-2.5 md:pt-3 border-t border-light-surface-container dark:border-dark-surface-container">
                    <span className="font-label text-label-lg text-light-primary dark:text-dark-primary">
                      Continue Learning
                    </span>
                    <span className="material-symbols-outlined text-[18px] text-light-primary dark:text-dark-primary" aria-hidden="true">
                      arrow_forward
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Prepared & Community Courses Preview */}
      <section className="flex flex-col gap-3 md:gap-5">
        <div className="flex items-baseline justify-between gap-2 md:gap-4">
          <div className="flex flex-col gap-0.5 min-w-0">
            <h2 className="font-headline text-headline-sm md:text-headline-md text-light-on-surface dark:text-dark-on-surface">
              100-Level Course Library
            </h2>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Pre-loaded university lecture notes, summaries, and past questions for 100-level courses.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('explore')}
            className="inline-flex items-center min-h-[44px] px-1 font-label text-label-md md:text-label-lg text-light-primary dark:text-dark-primary hover:underline shrink-0"
          >
            <span className="md:hidden">Browse all</span>
            <span className="hidden md:inline">Browse catalogue</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 md:gap-6 items-stretch">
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
                  Open workspace →
                </span>
              </div>
            </button>
          ))}
        </div>
      </section>
    </main>
  );
}
