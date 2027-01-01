import { FormEvent, useState } from 'react';
import { UserAccount } from '../types';
import { submitCourseRequestApi } from '../lib/api';
import { getShortLevelLabel } from '../lib/onboarding';

interface CourseRequestCardProps {
  user: UserAccount;
  onCreateWorkspace: () => void;
  compact?: boolean;
}

export function CourseRequestCard({ user, onCreateWorkspace, compact = false }: CourseRequestCardProps) {
  const [courseCodes, setCourseCodes] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; message: string } | null>(null);

  const shortLevel = getShortLevelLabel(user.studyLevel);
  const school = user.institution && user.institution !== 'University' ? user.institution : 'your school';

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!courseCodes.trim() || submitting) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await submitCourseRequestApi({
        studentName: user.fullName,
        institution: user.institution,
        studyLevel: user.studyLevel,
        department: user.department || user.faculty || '',
        courseCodes: courseCodes.trim(),
        note: note.trim(),
      });
      setFeedback({ kind: 'success', message: res.message });
      setCourseCodes('');
      setNote('');
    } catch (err) {
      setFeedback({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Could not save your request right now.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      data-tour="courses-section"
      className={`grid grid-cols-1 ${compact ? 'lg:grid-cols-2' : 'md:grid-cols-2'} gap-4 md:gap-5`}
    >
      {/* Card 1: Build Your Own Study Space */}
      <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-black p-5 sm:p-6 flex flex-col justify-between gap-4 min-w-0">
        <div className="flex flex-col gap-2">
          <div className="w-11 h-11 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-black dark:text-white inline-flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-[24px]" aria-hidden="true">
              upload_file
            </span>
          </div>
          <h3 className="font-headline text-title-lg text-black dark:text-white">
            Study with your {shortLevel} notes or PDFs
          </h3>
          <p className="font-body text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
            Upload your lecturer&apos;s handout, slides, or past questions for clear topic explanations, flashcards, and timed practice exams.
          </p>
        </div>

        <button
          type="button"
          onClick={onCreateWorkspace}
          className="min-h-[46px] w-full sm:w-auto self-start rounded-full bg-black text-white dark:bg-white dark:text-black px-5 py-2.5 font-label text-sm font-semibold inline-flex items-center justify-center gap-2 hover:opacity-90 transition-opacity"
        >
          <span className="material-symbols-outlined text-[19px]" aria-hidden="true">
            add
          </span>
          <span>Create {shortLevel} Study Space</span>
        </button>
      </div>

      {/* Card 2: Request Ready-Made Courses for Your Level */}
      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 p-5 sm:p-6 flex flex-col justify-between gap-3.5 min-w-0"
      >
        <div className="flex flex-col gap-1.5">
          <span className="font-label text-xs text-zinc-600 dark:text-zinc-400">
            {shortLevel} Ready-Made Courses · Coming Soon
          </span>
          <h3 className="font-headline text-title-lg text-black dark:text-white">
            Request {shortLevel} courses for {school}
          </h3>
          <p className="font-body text-xs sm:text-sm text-zinc-600 dark:text-zinc-400">
            Tell us which {shortLevel} courses (like GST or departmental courses) you want added first.
          </p>
        </div>

        <div className="flex flex-col gap-2.5">
          <input
            type="text"
            value={courseCodes}
            onChange={(e) => setCourseCodes(e.target.value)}
            placeholder={`e.g. GST ${shortLevel.slice(0, 1)}12, CSC ${shortLevel.slice(0, 1)}01, MTH ${shortLevel.slice(0, 1)}01`}
            aria-label="Course codes to request"
            className="min-h-[44px] w-full rounded-xl border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-black px-3.5 py-2 font-body text-sm text-black dark:text-white placeholder:text-zinc-400 focus:border-black dark:focus:border-white focus:outline-none"
          />
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Optional note (e.g. first semester past questions)"
              aria-label="Optional note"
              className="min-h-[44px] flex-1 min-w-0 rounded-xl border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-black px-3.5 py-2 font-body text-xs sm:text-sm text-black dark:text-white placeholder:text-zinc-400 focus:border-black dark:focus:border-white focus:outline-none"
            />
            <button
              type="submit"
              disabled={submitting || courseCodes.trim().length < 2}
              className="min-h-[44px] w-full sm:w-auto px-4 rounded-xl border border-black dark:border-white text-black dark:text-white hover:bg-black hover:text-white dark:hover:bg-white dark:hover:text-black font-label text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap disabled:opacity-45"
            >
              {submitting ? 'Sending...' : 'Request Courses'}
            </button>
          </div>
          {feedback && (
            <p
              role="status"
              className={`font-body text-xs ${
                feedback.kind === 'success'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-light-error dark:text-dark-error'
              }`}
            >
              {feedback.message}
            </p>
          )}
        </div>
      </form>
    </div>
  );
}
