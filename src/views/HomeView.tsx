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
  const featuredCourses = PREPARED_COURSES.slice(0, 3);

  if (mode === 'workspaces') {
    return (
      <main className="flex-1 w-full max-w-6xl mx-auto px-6 py-10 flex flex-col gap-8">
        <header className="flex flex-wrap items-end justify-between gap-6 pb-6 border-b border-light-outline-variant dark:border-dark-outline-variant">
          <div className="flex flex-col gap-1.5 max-w-xl">
            <h1 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface">
              My Workspaces
            </h1>
            <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
              All of your prepared courses and personal study workspaces, synced with your conversation and progress.
            </p>
          </div>
          <div className="flex items-center gap-3">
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
          </div>
        </header>

        {workspaces.length === 0 ? (
          <div className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-dashed border-light-outline-variant dark:border-dark-outline-variant p-10 text-center flex flex-col items-center gap-4">
            <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
              You have no study workspaces yet
            </h2>
            <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-md">
              Create a workspace from your own lecture notes or open a prepared course from the catalogue.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => onNavigate('create-workspace')}
                className="inline-flex items-center gap-2 rounded-full bg-light-primary text-light-on-primary px-5 py-2.5 font-label text-label-lg hover:bg-light-primary-container"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  add
                </span>
                <span>Create Workspace</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('explore')}
                className="inline-flex items-center gap-2 rounded-full border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface px-5 py-2.5 font-label text-label-lg hover:bg-light-surface-container-low"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  menu_book
                </span>
                <span>Explore Courses</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 items-stretch">
            {workspaces.map((ws) => {
              const currentTopic = ws.topics[ws.currentTopicIndex] || ws.topics[0];
              const isPending = ws.statusBadge === 'Check pending';
              return (
                <article
                  key={ws.id}
                  className="h-full flex flex-col justify-between gap-5 rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-6 transition-colors duration-state-change ease-state-change hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container"
                >
                  <div className="flex flex-col gap-3">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        role="status"
                        className={
                          isPending
                            ? 'inline-flex items-center gap-1.5 rounded-full bg-light-secondary-container text-light-on-secondary-container px-3 py-1 font-label text-label-md'
                            : 'inline-flex items-center gap-1.5 rounded-full bg-light-surface-container dark:bg-dark-surface-container-high text-light-on-surface-variant dark:text-dark-on-surface-variant px-3 py-1 font-label text-label-md'
                        }
                      >
                        {ws.statusBadge}
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                          {ws.lastActivityLabel}
                        </span>
                        {onDeleteWorkspace && (
                          <button
                            type="button"
                            onClick={() => onDeleteWorkspace(ws.id)}
                            aria-label={`Remove ${ws.title}`}
                            className="p-1 rounded-full text-light-outline hover:text-light-error hover:bg-light-surface-container"
                          >
                            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                              delete_outline
                            </span>
                          </button>
                        )}
                      </div>
                    </div>
                    <header className="flex flex-col gap-1">
                      <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                        {ws.title}
                      </h2>
                      <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                        Topic {Math.min(ws.currentTopicIndex + 1, ws.topics.length)} of {ws.topics.length}
                        {currentTopic ? ` · ${currentTopic.title}` : ''}
                      </p>
                    </header>
                    <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
                      {ws.summaryPreview}
                    </p>
                  </div>
                  <div className="flex items-center justify-between pt-3 border-t border-light-surface-container dark:border-dark-surface-container">
                    <button
                      type="button"
                      onClick={() => onOpenWorkspace(ws.id)}
                      className="w-full flex items-center justify-between font-label text-label-lg text-light-primary dark:text-dark-primary hover:underline"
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
    <main className="flex-1 w-full max-w-6xl mx-auto px-6 py-12 flex flex-col gap-12">
      {/* Hero & Primary Entry Points */}
      <section className="flex flex-wrap items-end justify-between gap-6 pb-8 border-b border-light-outline-variant dark:border-dark-outline-variant">
        <div className="flex flex-col gap-2 max-w-xl">
          <h1 className="font-display text-display-lg-mobile sm:text-display-lg text-light-on-surface dark:text-dark-on-surface text-balance">
            {isFirstTime ? `Welcome to ApexStudy, ${firstName}` : `Welcome back, ${firstName}`}
          </h1>
          <p className="font-body text-body-lg text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
            {isFirstTime
              ? 'Turn your lecture notes into a guided course workspace, or start learning right away with a research-backed course below.'
              : 'Resume your current course conversation, or turn new lecture notes into a guided workspace.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => onNavigate('create-workspace')}
            className="inline-flex items-center justify-center gap-2 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-6 py-2.5 font-label text-label-lg transition-colors duration-state-change ease-state-change hover:bg-light-primary-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary focus-visible:ring-offset-2 focus-visible:ring-offset-light-surface whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              add
            </span>
            <span>{isFirstTime ? 'Create your first workspace' : 'Create Workspace'}</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('explore')}
            className="inline-flex items-center justify-center gap-2 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-5 py-2.5 font-label text-label-lg transition-colors duration-state-change ease-state-change hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary whitespace-nowrap"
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
        <section className="flex flex-col gap-5">
          <div className="flex items-center justify-between gap-4">
            <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
              Your Workspaces
            </h2>
            <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              0 workspaces yet
            </span>
          </div>

          <div className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-dashed border-light-outline-variant dark:border-dark-outline-variant p-8 flex flex-col gap-6">
            <div className="flex flex-wrap items-start justify-between gap-6">
              <div className="flex flex-col gap-1.5 max-w-lg">
                <h3 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                  Start your first study workspace in three steps
                </h3>
                <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
                  Upload your course syllabus, lecture slides, or past questions and ApexStudy builds a structured tutor around your exact exam format.
                </p>
              </div>

              <button
                type="button"
                onClick={() => onNavigate('create-workspace')}
                className="inline-flex items-center justify-center gap-2 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-2.5 font-label text-label-lg hover:bg-light-primary-container shrink-0"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  upload_file
                </span>
                <span>Upload course materials</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5 pt-4 border-t border-light-surface-container dark:border-dark-surface-container">
              <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container p-4 flex flex-col gap-1.5">
                <div className="flex items-center gap-2 text-light-primary dark:text-dark-primary">
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    description
                  </span>
                  <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                    1. Add your materials
                  </span>
                </div>
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
                  PDFs, Word docs, slides, or photos of handwritten notes.
                </p>
              </div>

              <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container p-4 flex flex-col gap-1.5">
                <div className="flex items-center gap-2 text-light-primary dark:text-dark-primary">
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    list_alt
                  </span>
                  <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                    2. Confirm your outline
                  </span>
                </div>
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
                  Review and adjust the topic order before your first lesson.
                </p>
              </div>

              <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container p-4 flex flex-col gap-1.5">
                <div className="flex items-center gap-2 text-light-primary dark:text-dark-primary">
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    quiz
                  </span>
                  <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                    3. Learn &amp; practice
                  </span>
                </div>
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
                  Interactive lessons, understanding checks, and timed Practice Exams.
                </p>
              </div>
            </div>
          </div>
        </section>
      ) : (
        <section className="flex flex-col gap-5">
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
              Continue Learning
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('workspaces')}
              className="font-label text-label-lg text-light-primary dark:text-dark-primary hover:underline"
            >
              View all workspaces
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch">
            {workspaces.slice(0, 3).map((ws) => {
              const currentTopic = ws.topics[ws.currentTopicIndex] || ws.topics[0];
              const isPending = ws.statusBadge === 'Check pending';
              return (
                <button
                  key={ws.id}
                  type="button"
                  onClick={() => onOpenWorkspace(ws.id)}
                  className="text-left h-full flex flex-col justify-between gap-5 rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-6 transition-colors duration-state-change ease-state-change hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary"
                >
                  <div className="flex flex-col gap-3 w-full">
                    <div className="flex items-center justify-between gap-2 w-full">
                      <span
                        role="status"
                        className={
                          isPending
                            ? 'inline-flex items-center gap-1.5 rounded-full bg-light-secondary-container text-light-on-secondary-container px-3 py-1 font-label text-label-md'
                            : 'inline-flex items-center gap-1.5 rounded-full bg-light-surface-container dark:bg-dark-surface-container-high text-light-on-surface-variant dark:text-dark-on-surface-variant px-3 py-1 font-label text-label-md'
                        }
                      >
                        {ws.statusBadge}
                      </span>
                      <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                        {ws.lastActivityLabel}
                      </span>
                    </div>
                    <header className="flex flex-col gap-1">
                      <h3 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                        {ws.title}
                      </h3>
                      <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                        Topic {Math.min(ws.currentTopicIndex + 1, ws.topics.length)} of {ws.topics.length}
                        {currentTopic ? ` · ${currentTopic.title}` : ''}
                      </p>
                    </header>
                    <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
                      {ws.summaryPreview}
                    </p>
                  </div>
                  <div className="w-full flex items-center justify-between pt-3 border-t border-light-surface-container dark:border-dark-surface-container">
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
      <section className="flex flex-col gap-5">
        <div className="flex items-baseline justify-between gap-4">
          <div className="flex flex-col gap-0.5">
            <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
              Learn something new today
            </h2>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Simple, research-backed guides to current ideas in AI, science, law, and more.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('explore')}
            className="font-label text-label-lg text-light-primary dark:text-dark-primary hover:underline shrink-0"
          >
            Browse catalogue
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch">
          {featuredCourses.map((course) => (
            <button
              key={course.id}
              type="button"
              onClick={() => onOpenPreparedCourse(course)}
              className="text-left h-full flex flex-col justify-between rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant overflow-hidden transition-colors duration-state-change ease-state-change hover:bg-light-surface-container dark:hover:bg-dark-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary"
            >
              <div className="w-full">
                <CourseImage
                  src={course.imageUrl}
                  alt={course.imageAlt}
                  code={course.code}
                  className="w-full h-36 object-cover"
                />
                <div className="p-5 pb-3 flex flex-col gap-1.5">
                  <span className="font-mono text-mono-sm text-light-primary dark:text-dark-primary">
                    {course.code} · {course.tag}
                  </span>
                  <h3 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                    {course.title}
                  </h3>
                  <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {course.topics.length} topics · Research-backed
                  </p>
                </div>
              </div>
              <div className="px-5 pb-4 pt-2">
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
