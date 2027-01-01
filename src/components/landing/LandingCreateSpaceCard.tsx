import { ChangeEvent, DragEvent, FormEvent, useRef, useState } from 'react';
import { AssessmentPreference } from '../../types';
import {
  PendingLandingSpaceDraft,
  savePendingLandingDraft,
} from '../../lib/pendingSpaceDraft';

interface LandingCreateSpaceCardProps {
  isReturningUser?: boolean;
  onDraftSubmitted: (draft: PendingLandingSpaceDraft) => void;
}

const EXAM_STYLE_OPTIONS: Array<{
  value: AssessmentPreference;
  label: string;
  hint: string;
}> = [
  {
    value: 'both',
    label: 'Objective + Theory',
    hint: 'MCQs plus written essay & problem grading',
  },
  {
    value: 'objective',
    label: 'CBT MCQs Only',
    hint: 'Fast timed multiple-choice exam drills',
  },
  {
    value: 'theory',
    label: 'Theory / Essay',
    hint: 'Step-by-step proofs, cases & model answers',
  },
];

const QUICK_EXAMPLES = [
  { title: 'Database Management Systems', code: 'CSC 304' },
  { title: 'Introduction to Financial Accounting', code: 'ACC 101' },
  { title: 'General Biology I', code: 'BIO 101' },
];

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function LandingCreateSpaceCard({
  isReturningUser = false,
  onDraftSubmitted,
}: LandingCreateSpaceCardProps) {
  const [title, setTitle] = useState('');
  const [courseCode, setCourseCode] = useState('');
  const [examStyle, setExamStyle] = useState<AssessmentPreference>('both');
  const [showLecturerDetails, setShowLecturerDetails] = useState(false);
  const [customInstructions, setCustomInstructions] = useState('');
  const [institutionContext, setInstitutionContext] = useState('');
  const [contentMode, setContentMode] = useState<'upload' | 'paste'>('upload');
  const [pastedContent, setPastedContent] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const appendFiles = (incoming: FileList | File[]) => {
    const list = Array.from(incoming);
    if (list.length === 0) return;
    setFiles((prev) => {
      const merged = [...prev];
      for (const file of list) {
        if (merged.length >= 6) break;
        const alreadyExists = merged.some(
          (f) => f.name === file.name && f.size === file.size
        );
        if (!alreadyExists) merged.push(file);
      }
      return merged;
    });
    setError(null);
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      appendFiles(e.target.files);
      e.target.value = '';
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files) {
      appendFiles(e.dataTransfer.files);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Enter a course or topic title first so we can prepare your Study Space.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const saved = await savePendingLandingDraft(
        {
          title,
          courseCode,
          examStyle,
          customInstructions,
          institutionContext,
          contentMode,
          pastedContent,
        },
        files
      );
      onDraftSubmitted(saved);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="w-full rounded-[24px] overflow-hidden border border-[#E4E4E7] dark:border-[#242428] bg-white dark:bg-[#0B0B0D] text-left shadow-[0_26px_70px_-28px_rgba(9,9,11,0.18)] dark:shadow-[0_32px_80px_-24px_rgba(0,0,0,0.95)]">
      {/* Monochrome Studio Top Bar */}
      <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3 border-b border-[#E4E4E7] dark:border-[#1F1F23] bg-[#FAFAFA] dark:bg-[#0E0E10]">
        <div className="flex items-center gap-1.5" aria-hidden="true">
          <span className="w-2.5 h-2.5 rounded-full bg-[#D4D4D8] dark:bg-[#27272A]" />
          <span className="w-2.5 h-2.5 rounded-full bg-[#D4D4D8] dark:bg-[#27272A]" />
          <span className="w-2.5 h-2.5 rounded-full bg-[#D4D4D8] dark:bg-[#27272A]" />
        </div>
        <span className="font-mono text-[11px] text-[#71717A] dark:text-[#A1A1AA] truncate">
          apexstudyai.com.ng / create-study-space
        </span>
        <span className="hidden sm:inline font-mono text-[11px] font-semibold text-[#D97706] dark:text-[#FBBF24] shrink-0">
          Start free
        </span>
      </div>

      {/* Explanatory Intro + Real Study Space Creation Form */}
      <form onSubmit={handleSubmit} className="p-4 sm:p-6 md:p-7 flex flex-col gap-5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-4 border-b border-[#E4E4E7] dark:border-[#1F1F23]">
          <div className="flex flex-col gap-1.5 max-w-2xl">
            <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-[#D97706] dark:text-[#FBBF24]">
              Build your first Study Space right now
            </p>
            <h2 className="font-landing-display text-lg sm:text-xl md:text-2xl font-extrabold tracking-tight text-[#09090B] dark:text-white">
              Create a dedicated space to learn and master any course
            </h2>
            <p className="font-body text-xs sm:text-sm leading-relaxed text-[#52525B] dark:text-[#A1A1AA]">
              A Study Space turns your lecture handouts, past questions, or course title into a step-by-step syllabus, personalized AI lessons, and realistic exam practice. Start filling yours below—we&apos;ll save everything through sign-up so you can pick up right where you left off.
            </p>
          </div>

          {/* Quick one-tap course examples */}
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <span className="font-mono text-[10px] uppercase tracking-wider text-[#71717A] mr-0.5">
              Try:
            </span>
            {QUICK_EXAMPLES.map((ex) => (
              <button
                key={ex.code}
                type="button"
                onClick={() => {
                  setTitle(ex.title);
                  setCourseCode(ex.code);
                  setError(null);
                }}
                className="min-h-[30px] px-2.5 rounded-full border border-[#E4E4E7] dark:border-[#27272A] bg-[#FAFAFA] dark:bg-[#141416] text-[11px] font-mono text-[#09090B] dark:text-[#E4E4E7] hover:border-[#09090B] dark:hover:border-white transition-colors"
              >
                {ex.code}
              </button>
            ))}
          </div>
        </div>

        {/* Row 1: Course Title + Course Code */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <label className="sm:col-span-2 flex flex-col gap-1.5 min-w-0">
            <span className="font-label text-xs sm:text-[13px] font-semibold text-[#09090B] dark:text-white">
              Course or study title <span className="text-[#E11D48]">*</span>
            </span>
            <input
              type="text"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (error) setError(null);
              }}
              placeholder="e.g. Introduction to Financial Accounting"
              className="w-full min-h-[44px] rounded-xl border border-[#D4D4D8] dark:border-[#2E2E32] bg-white dark:bg-[#09090B] px-3.5 py-2.5 font-body text-sm text-[#09090B] dark:text-white placeholder:text-[#71717A] focus:outline-none focus:ring-2 focus:ring-[#09090B] dark:focus:ring-white"
            />
          </label>

          <label className="flex flex-col gap-1.5 min-w-0">
            <span className="font-label text-xs sm:text-[13px] font-semibold text-[#09090B] dark:text-white">
              Course code <span className="font-normal text-[#71717A]">(optional)</span>
            </span>
            <input
              type="text"
              value={courseCode}
              onChange={(e) => setCourseCode(e.target.value)}
              placeholder="e.g. ACC 101"
              className="w-full min-h-[44px] rounded-xl border border-[#D4D4D8] dark:border-[#2E2E32] bg-white dark:bg-[#09090B] px-3.5 py-2.5 font-body text-sm text-[#09090B] dark:text-white placeholder:text-[#71717A] focus:outline-none focus:ring-2 focus:ring-[#09090B] dark:focus:ring-white"
            />
          </label>
        </div>

        {/* Row 2: How Will You Be Tested? */}
        <div className="flex flex-col gap-2">
          <span className="font-label text-xs sm:text-[13px] font-semibold text-[#09090B] dark:text-white">
            How will you be tested?
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {EXAM_STYLE_OPTIONS.map((opt) => {
              const selected = examStyle === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setExamStyle(opt.value)}
                  className={`min-h-[58px] rounded-xl border p-3 text-left transition-all flex flex-col justify-center gap-0.5 ${
                    selected
                      ? 'border-[#09090B] dark:border-white bg-[#09090B] dark:bg-white text-white dark:text-[#09090B]'
                      : 'border-[#E4E4E7] dark:border-[#27272A] bg-[#FAFAFA] dark:bg-[#111114] text-[#09090B] dark:text-white hover:border-[#A1A1AA] dark:hover:border-[#52525B]'
                  }`}
                >
                  <span className="font-label text-xs sm:text-[13px] font-semibold">
                    {opt.label}
                  </span>
                  <span
                    className={`font-body text-[11px] leading-snug ${
                      selected
                        ? 'text-zinc-300 dark:text-zinc-700'
                        : 'text-[#71717A] dark:text-[#A1A1AA]'
                    }`}
                  >
                    {opt.hint}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Row 3: Collapsible Optional Lecturer Focus & Grading Style */}
        <div className="rounded-xl border border-dashed border-[#D4D4D8] dark:border-[#2E2E32] bg-[#FAFAFA] dark:bg-[#111114]/80 p-3.5">
          <button
            type="button"
            onClick={() => setShowLecturerDetails((v) => !v)}
            className="w-full flex items-center justify-between gap-2 text-left min-h-[36px]"
          >
            <span className="flex items-start gap-2.5 min-w-0">
              <span
                className="material-symbols-outlined text-[18px] text-[#09090B] dark:text-white shrink-0 mt-0.5"
                aria-hidden="true"
              >
                tune
              </span>
              <span className="min-w-0">
                <span className="block font-label text-xs sm:text-[13px] font-semibold text-[#09090B] dark:text-white">
                  What is your lecturer looking for in this course?{' '}
                  <span className="font-normal text-[#71717A]">(optional)</span>
                </span>
                <span className="block font-body text-[11.5px] text-[#52525B] dark:text-[#A1A1AA] mt-0.5">
                  Share your lecturer&apos;s focus or how exams are graded so ApexStudy AI teaches you more personally.
                </span>
              </span>
            </span>
            <span
              className="material-symbols-outlined text-[20px] text-[#71717A] shrink-0"
              aria-hidden="true"
            >
              {showLecturerDetails ? 'expand_less' : 'expand_more'}
            </span>
          </button>

          {showLecturerDetails && (
            <div className="mt-3 pt-3 border-t border-[#E4E4E7] dark:border-[#27272A] grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex flex-col gap-1.5 min-w-0">
                <span className="font-label text-xs font-medium text-[#09090B] dark:text-white">
                  Lecturer&apos;s focus, key topics, or grading style
                </span>
                <textarea
                  rows={2}
                  value={customInstructions}
                  onChange={(e) => setCustomInstructions(e.target.value)}
                  placeholder="e.g. Dr. Okafor loves step-by-step proofs, strict definitions from weeks 3–6, and awards marks for diagrams."
                  className="w-full resize-none rounded-lg border border-[#D4D4D8] dark:border-[#2E2E32] bg-white dark:bg-[#09090B] px-3 py-2 font-body text-xs sm:text-sm text-[#09090B] dark:text-white placeholder:text-[#71717A] focus:outline-none focus:ring-2 focus:ring-[#09090B] dark:focus:ring-white"
                />
              </label>
              <label className="flex flex-col gap-1.5 min-w-0">
                <span className="font-label text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                  School / department (optional)
                </span>
                <input
                  type="text"
                  value={institutionContext}
                  onChange={(e) => setInstitutionContext(e.target.value)}
                  placeholder="e.g. UNIBEN 200L Computer Science, UNILAG, OAU"
                  className="w-full min-h-[42px] rounded-lg border border-[#D4D4D8] dark:border-[#2E2E32] bg-white dark:bg-[#09090B] px-3 py-2 font-body text-xs sm:text-sm text-[#09090B] dark:text-white placeholder:text-[#71717A] focus:outline-none focus:ring-2 focus:ring-[#09090B] dark:focus:ring-white"
                />
              </label>
            </div>
          )}
        </div>

        {/* Row 4: Study Material (Upload Files OR Describe / Paste Topics) */}
        <div className="flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-label text-xs sm:text-[13px] font-semibold text-[#09090B] dark:text-white">
              Your lecture notes or past questions{' '}
              <span className="font-normal text-[#71717A]">(optional)</span>
            </span>

            <div className="inline-flex rounded-lg bg-[#F4F4F5] dark:bg-[#161618] p-0.5 border border-[#E4E4E7] dark:border-[#27272A]">
              <button
                type="button"
                onClick={() => setContentMode('upload')}
                className={`min-h-[34px] px-3 rounded-md font-label text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                  contentMode === 'upload'
                    ? 'bg-white dark:bg-[#09090B] text-[#09090B] dark:text-white shadow-xs'
                    : 'text-[#52525B] dark:text-[#A1A1AA]'
                }`}
              >
                <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                  upload_file
                </span>
                <span>Upload files{files.length > 0 ? ` (${files.length})` : ''}</span>
              </button>
              <button
                type="button"
                onClick={() => setContentMode('paste')}
                className={`min-h-[34px] px-3 rounded-md font-label text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                  contentMode === 'paste'
                    ? 'bg-white dark:bg-[#09090B] text-[#09090B] dark:text-white shadow-xs'
                    : 'text-[#52525B] dark:text-[#A1A1AA]'
                }`}
              >
                <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                  edit_note
                </span>
                <span>Paste topics</span>
              </button>
            </div>
          </div>

          {contentMode === 'upload' ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              className={`rounded-xl border border-dashed p-4 transition-colors ${
                isDragging
                  ? 'border-[#09090B] dark:border-white bg-[#F4F4F5] dark:bg-[#18181B]'
                  : 'border-[#D4D4D8] dark:border-[#2E2E32] bg-[#FAFAFA] dark:bg-[#111114]/70'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".pdf,.docx,.pptx,.txt,.md,image/png,image/jpeg,image/webp"
                onChange={handleFileChange}
                className="hidden"
              />
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-10 h-10 rounded-lg bg-white dark:bg-[#18181B] border border-[#E4E4E7] dark:border-[#27272A] inline-flex items-center justify-center shrink-0">
                    <span
                      className="material-symbols-outlined text-[20px] text-[#09090B] dark:text-white"
                      aria-hidden="true"
                    >
                      cloud_upload
                    </span>
                  </span>
                  <div className="min-w-0">
                    <p className="font-label text-xs sm:text-[13px] font-semibold text-[#09090B] dark:text-white">
                      Drop PDFs, slides, DOCX, or past question photos
                    </p>
                    <p className="font-body text-[11.5px] text-[#71717A] dark:text-[#A1A1AA]">
                      Up to 6 files · We&apos;ll carry them straight into your workspace after sign-up
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[40px] px-4 rounded-full border border-[#09090B] dark:border-white text-[#09090B] dark:text-white font-label text-xs font-semibold hover:bg-[#09090B] hover:text-white dark:hover:bg-white dark:hover:text-[#09090B] transition-colors whitespace-nowrap shrink-0"
                >
                  Choose files
                </button>
              </div>

              {files.length > 0 && (
                <div className="mt-3 pt-3 border-t border-[#E4E4E7] dark:border-[#27272A] flex flex-wrap gap-2">
                  {files.map((file, idx) => (
                    <span
                      key={`${file.name}-${idx}`}
                      className="inline-flex items-center gap-1.5 rounded-full bg-white dark:bg-[#18181B] border border-[#E4E4E7] dark:border-[#2E2E32] pl-3 pr-1.5 py-1 text-xs text-[#09090B] dark:text-white max-w-full"
                    >
                      <span className="truncate max-w-[180px] font-medium">{file.name}</span>
                      <span className="font-mono text-[10px] text-[#71717A] shrink-0">
                        {formatFileSize(file.size)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setFiles((prev) => prev.filter((_, i) => i !== idx))}
                        aria-label={`Remove ${file.name}`}
                        className="w-5 h-5 rounded-full inline-flex items-center justify-center hover:bg-zinc-200 dark:hover:bg-zinc-700"
                      >
                        <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                          close
                        </span>
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <textarea
              rows={3}
              value={pastedContent}
              onChange={(e) => setPastedContent(e.target.value)}
              placeholder="Paste your course outline, weekly topics, or sample past questions here..."
              className="w-full resize-none rounded-xl border border-[#D4D4D8] dark:border-[#2E2E32] bg-white dark:bg-[#09090B] px-3.5 py-2.5 font-body text-sm text-[#09090B] dark:text-white placeholder:text-[#71717A] focus:outline-none focus:ring-2 focus:ring-[#09090B] dark:focus:ring-white"
            />
          )}
        </div>

        {error && (
          <p
            role="alert"
            className="rounded-xl border border-[#E11D48]/30 bg-[#FFF1F2] dark:bg-[#4C0519]/40 px-3.5 py-2.5 font-body text-xs sm:text-sm text-[#9F1239] dark:text-[#FFE4E6]"
          >
            {error}
          </p>
        )}

        {/* Submit Row */}
        <div className="pt-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="font-body text-xs text-[#71717A] dark:text-[#A1A1AA]">
            {isReturningUser
              ? 'Signed in — opens pre-filled inside Create Study Space right away.'
              : 'Free to start · Next step: quick account setup & 1-minute tour, then your space opens pre-filled.'}
          </p>
          <button
            type="submit"
            disabled={saving}
            className="min-h-[48px] px-6 rounded-full bg-[#09090B] dark:bg-white text-white dark:text-[#09090B] font-label text-sm font-semibold inline-flex items-center justify-center gap-2 hover:opacity-90 transition-opacity disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <span>{saving ? 'Saving your space…' : 'Create my Study Space'}</span>
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              arrow_forward
            </span>
          </button>
        </div>
      </form>
    </div>
  );
}
