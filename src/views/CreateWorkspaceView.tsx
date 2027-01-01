import { ChangeEvent, DragEvent, useEffect, useRef, useState } from 'react';
import { AssessmentPreference, OutlineTopic, UploadedMaterial, Workspace } from '../types';
import { extractMaterialApi, generateOutlineApi } from '../lib/api';
import { isSupportedMaterialFile, prepareMaterialForUpload } from '../lib/documentExtractor';
import { FriendlyErrorInfo, classifyAppError } from '../lib/errorHelpers';
import { SmartErrorBanner } from '../components/SmartErrorBanner';
import { clearPendingLandingDraft, loadPendingLandingDraftWithFiles } from '../lib/pendingSpaceDraft';

type MaterialRole = UploadedMaterial['role'];

interface CreateWorkspaceViewProps {
  ownerId: string;
  planName?: string;
  maxUploadSizeMb?: number;
  onCancel: () => void;
  onOpenUpgrade?: () => void;
  onCreated: (workspace: Workspace) => void;
}

const ROLE_OPTIONS: Array<{ value: MaterialRole; label: string }> = [
  { value: 'notes', label: 'Lecture notes / textbook' },
  { value: 'outline', label: 'Official syllabus / outline' },
  { value: 'past_questions', label: 'Past exam questions' },
];

const EXAM_STYLE_OPTIONS: Array<{
  value: AssessmentPreference;
  label: string;
  hint: string;
}> = [
  {
    value: 'both',
    label: 'Objective + Theory',
    hint: 'Balanced MCQs, derivations, and short written checks',
  },
  {
    value: 'objective',
    label: 'Objective / MCQ / CBT',
    hint: 'Fast concepts, formula traps, and CBT-style multiple choice',
  },
  {
    value: 'theory',
    label: 'Written Theory & Proofs',
    hint: 'Full definitions, structured explanations, and worked proofs',
  },
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function CreateWorkspaceView({
  ownerId,
  planName = 'Free',
  maxUploadSizeMb = 35,
  onCancel,
  onOpenUpgrade,
  onCreated,
}: CreateWorkspaceViewProps) {
  const [title, setTitle] = useState('');
  const [courseCode, setCourseCode] = useState('');
  const [institutionContext, setInstitutionContext] = useState('');
  const [examStyle, setExamStyle] = useState<AssessmentPreference>('both');
  const [customInstructions, setCustomInstructions] = useState('');
  const [showAdvancedDetails, setShowAdvancedDetails] = useState(false);

  // Step 2 input mode: upload files OR paste course content / syllabus directly
  const [contentMode, setContentMode] = useState<'upload' | 'paste'>('upload');
  const [pastedCourseContent, setPastedCourseContent] = useState('');
  const [materials, setMaterials] = useState<UploadedMaterial[]>([]);
  const [allowAnonymousCourseSharing, setAllowAnonymousCourseSharing] = useState(false);
  const [uploadBannerError, setUploadBannerError] = useState<FriendlyErrorInfo | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  // Step 3 outline state
  const [topics, setTopics] = useState<OutlineTopic[]>([]);
  const [outlineOrigin, setOutlineOrigin] = useState<'provided' | 'inferred'>('inferred');
  const [isGeneratingOutline, setIsGeneratingOutline] = useState(false);
  const [outlineError, setOutlineError] = useState<FriendlyErrorInfo | null>(null);

  const [editingTopicId, setEditingTopicId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [editingSummary, setEditingSummary] = useState('');
  const [newTopicTitle, setNewTopicTitle] = useState('');
  const [showAddTopic, setShowAddTopic] = useState(false);
  const [restoredDraftInfo, setRestoredDraftInfo] = useState<{ title: string; fileCount: number } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const replacingIdRef = useRef<string | null>(null);
  const pasteTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const outlineSectionRef = useRef<HTMLElement | null>(null);
  const hasHydratedDraftRef = useRef(false);

  const maxUploadBytes = Math.max(5, maxUploadSizeMb) * 1024 * 1024;
  const anyProcessing = materials.some((m) => m.status === 'processing');
  const extractedCount = materials.filter((m) => m.status === 'extracted').length;
  const hasPastedContent = pastedCourseContent.trim().length >= 15;
  const step1Done = title.trim().length >= 2;
  const step2Done = extractedCount > 0 || hasPastedContent;
  const step3Done = topics.length > 0;

  const switchToPasteFallback = () => {
    setContentMode('paste');
    setUploadBannerError(null);
    setTimeout(() => {
      pasteTextareaRef.current?.focus();
      pasteTextareaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 60);
  };

  const processSingleFile = async (file: File, existingId?: string) => {
    setUploadBannerError(null);
    const id = existingId || `mat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const lowerName = file.name.toLowerCase();
    const inferredRole: MaterialRole =
      lowerName.includes('outline') || lowerName.includes('syllabus') || lowerName.includes('curriculum')
        ? 'outline'
        : lowerName.includes('past') || lowerName.includes('exam') || lowerName.includes('pq')
          ? 'past_questions'
          : 'notes';

    if (!isSupportedMaterialFile(file)) {
      setUploadBannerError({
        kind: 'upload_error',
        title: 'Unsupported file type',
        message: `"${file.name}" isn't supported yet. Upload PDF, DOCX, PPTX, TXT, MD, or clear photos—or paste your course topics directly below.`,
        showUpgradeCta: false,
        upgradeLabel: 'Upgrade Plan',
        canRetry: false,
      });
      return;
    }

    if (file.size > maxUploadBytes) {
      const sizeLabel = formatBytes(file.size);
      const nextTierHint =
        maxUploadSizeMb <= 35
          ? 'Upgrade to Pro (70 MB) or Plus (175 MB) for larger textbooks'
          : maxUploadSizeMb <= 70
            ? 'Upgrade to Plus (175 MB) for massive textbooks'
            : 'Split the file into smaller chapters';

      setUploadBannerError({
        kind: 'plan_limit',
        title: `File exceeds your ${planName} limit (${maxUploadSizeMb} MB)`,
        message: `"${file.name}" is ${sizeLabel}. ${nextTierHint}—or skip uploading and paste your course topics directly so ApexStudy can generate your outline.`,
        showUpgradeCta: maxUploadSizeMb < 175,
        upgradeLabel: 'Upgrade Plan',
        canRetry: false,
        code: 'upload_limit_exceeded',
      });
      return;
    }

    const pendingItem: UploadedMaterial = {
      id,
      filename: file.name,
      mimeType: file.type || 'application/octet-stream',
      sizeBytes: file.size,
      role: inferredRole,
      status: 'processing',
      label:
        file.size > 60 * 1024 * 1024
          ? 'Large file detected — extracting key sections in browser...'
          : 'Reading file in browser...',
    };

    setMaterials((prev) =>
      existingId ? prev.map((m) => (m.id === existingId ? pendingItem : m)) : [...prev, pendingItem]
    );

    const updateProgressLabel = (progressText: string) => {
      setMaterials((prev) =>
        prev.map((m) => (m.id === id && m.status === 'processing' ? { ...m, label: progressText } : m))
      );
    };

    try {
      const prepared = await prepareMaterialForUpload(file, updateProgressLabel);
      updateProgressLabel('Finalizing extracted content...');

      const result = await extractMaterialApi({
        filename: prepared.filename,
        mimeType: prepared.mimeType,
        textContent: prepared.textContent,
        base64Data: prepared.base64Data,
        fileRole: inferredRole,
        originalFileSizeBytes: prepared.originalFileSizeBytes,
        clientExtracted: prepared.clientExtracted,
        pageCount: prepared.pageCount,
        scannedSampleImages: prepared.scannedSampleImages,
      });

      setMaterials((prev) =>
        prev.map((m) =>
          m.id === id
            ? {
                ...m,
                status: result.status,
                label: result.label,
                extractedText: result.extractedText,
                errorMessage: result.errorMessage,
              }
            : m
        )
      );

      if (result.status === 'failed') {
        setUploadBannerError({
          kind: 'upload_error',
          title: `Could not read "${file.name}"`,
          message:
            result.errorMessage ||
            'No readable text was found in this file. No worries—you can paste your course topics below or generate an outline from your course title alone.',
          showUpgradeCta: false,
          upgradeLabel: 'Upgrade Plan',
          canRetry: false,
        });
      }
    } catch (err) {
      const classified = classifyAppError(err, 'Could not extract this file.');
      setUploadBannerError(classified);
      setMaterials((prev) =>
        prev.map((m) =>
          m.id === id
            ? {
                ...m,
                status: 'failed',
                label: classified.title,
                errorMessage: classified.message,
              }
            : m
        )
      );
    }
  };

  const handleFilesSelected = (files: FileList | null) => {
    if (!files) return;
    Array.from(files).forEach((file) => {
      void processSingleFile(file);
    });
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    handleFilesSelected(e.dataTransfer.files);
  };

  // Auto-hydrate saved Study Space draft started on the landing page (fields + IndexedDB files)
  useEffect(() => {
    if (hasHydratedDraftRef.current) return;
    hasHydratedDraftRef.current = true;
    let cancelled = false;

    void loadPendingLandingDraftWithFiles().then((loaded) => {
      if (cancelled || !loaded) return;
      const { draft, files } = loaded;
      if (draft.title) setTitle(draft.title);
      if (draft.courseCode) setCourseCode(draft.courseCode);
      if (draft.examStyle) setExamStyle(draft.examStyle);
      if (draft.customInstructions) setCustomInstructions(draft.customInstructions);
      if (draft.institutionContext) setInstitutionContext(draft.institutionContext);
      if (draft.customInstructions || draft.institutionContext) {
        setShowAdvancedDetails(true);
      }
      if (draft.contentMode === 'paste' && draft.pastedContent) {
        setContentMode('paste');
        setPastedCourseContent(draft.pastedContent);
      }
      setRestoredDraftInfo({ title: draft.title, fileCount: files.length });

      if (files.length > 0) {
        files.forEach((file) => {
          void processSingleFile(file);
        });
      }
    });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleReplaceFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file && replacingIdRef.current) {
      void processSingleFile(file, replacingIdRef.current);
    }
    replacingIdRef.current = null;
    e.target.value = '';
  };

  const handleRoleChange = (id: string, role: MaterialRole) => {
    setMaterials((prev) =>
      prev.map((m) => {
        if (m.id !== id) return m;
        const roleTag =
          role === 'outline'
            ? 'Official syllabus'
            : role === 'past_questions'
              ? 'Past questions'
              : 'Lecture notes';
        const base = m.label.split(' · ').slice(0, 2).join(' · ');
        return {
          ...m,
          role,
          label: m.status === 'extracted' && base ? `${base} · ${roleTag}` : m.label,
        };
      })
    );
  };

  const handleRemoveMaterial = (id: string) => {
    setMaterials((prev) => prev.filter((m) => m.id !== id));
  };

  const buildEffectiveMaterialsForAi = (): UploadedMaterial[] => {
    const extracted = materials.filter((m) => m.status === 'extracted' && m.extractedText);
    const pasted = pastedCourseContent.trim();
    if (pasted.length >= 10) {
      const nonEmptyLines = pasted.split(/\n+/).map((l) => l.trim()).filter(Boolean);
      const commaSeparatedItems = pasted.split(/[,;]+/).map((s) => s.trim()).filter((s) => s.length >= 3);
      const looksLikeStructuredSyllabus =
        nonEmptyLines.length >= 3 ||
        pasted.length >= 280 ||
        commaSeparatedItems.length >= 4;

      return [
        {
          id: 'mat-pasted-syllabus',
          filename: looksLikeStructuredSyllabus
            ? 'Pasted course outline / topics.txt'
            : 'Student course description.txt',
          mimeType: 'text/plain',
          sizeBytes: pasted.length,
          role: looksLikeStructuredSyllabus ? 'outline' : 'notes',
          status: 'extracted',
          label: looksLikeStructuredSyllabus
            ? `Pasted course outline · ${nonEmptyLines.length} lines`
            : 'Course description & study focus',
          extractedText: pasted.slice(0, 24000),
        },
        ...extracted,
      ];
    }
    return extracted;
  };

  const handleGenerateOutline = async () => {
    if (!title.trim()) {
      setOutlineError({
        kind: 'general',
        title: 'Enter a course name first',
        message: 'Add your course name in Step 1 (for example, "Introduction to Financial Accounting" or "Engineering Calculus") so ApexStudy can build your outline.',
        showUpgradeCta: false,
        upgradeLabel: 'Upgrade Plan',
        canRetry: false,
      });
      return;
    }
    if (anyProcessing) {
      setOutlineError({
        kind: 'general',
        title: 'Still reading your file',
        message: 'Wait a moment for your uploaded material to finish extracting, then generate your outline.',
        showUpgradeCta: false,
        upgradeLabel: 'Upgrade Plan',
        canRetry: false,
      });
      return;
    }

    setOutlineError(null);
    setIsGeneratingOutline(true);
    try {
      const effectiveMaterials = buildEffectiveMaterialsForAi();
      const res = await generateOutlineApi({
        workspaceName: title.trim(),
        courseCode: courseCode.trim() || undefined,
        institutionContext: institutionContext.trim() || undefined,
        materials: effectiveMaterials,
      });

      const generated: OutlineTopic[] = res.topics.map((t, idx) => ({
        id: `topic-${Date.now()}-${idx}`,
        order: idx + 1,
        title: t.title,
        summary: t.summary,
        parts: Array.isArray(t.parts) && t.parts.length > 0 ? t.parts : undefined,
        sourceRef: t.sourceRef,
        status: idx === 0 ? 'in_progress' : 'not_started',
      }));

      setTopics(generated);
      setOutlineOrigin(res.origin);
      setTimeout(() => {
        outlineSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);
    } catch (err) {
      setOutlineError(classifyAppError(err, 'Could not generate course outline. Please try again.'));
    } finally {
      setIsGeneratingOutline(false);
    }
  };

  const handleMoveTopic = (idx: number, direction: -1 | 1) => {
    const target = idx + direction;
    if (target < 0 || target >= topics.length) return;
    setTopics((prev) => {
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      return next.map((t, i) => ({ ...t, order: i + 1 }));
    });
  };

  const handleStartEditTopic = (topic: OutlineTopic) => {
    setEditingTopicId(topic.id);
    setEditingTitle(topic.title);
    setEditingSummary(topic.summary);
  };

  const handleSaveEditTopic = () => {
    if (!editingTopicId || !editingTitle.trim()) return;
    setTopics((prev) =>
      prev.map((t) =>
        t.id === editingTopicId
          ? { ...t, title: editingTitle.trim(), summary: editingSummary.trim() }
          : t
      )
    );
    setEditingTopicId(null);
  };

  const handleDeleteTopic = (id: string) => {
    setTopics((prev) => prev.filter((t) => t.id !== id).map((t, i) => ({ ...t, order: i + 1 })));
  };

  const handleAddTopic = () => {
    if (!newTopicTitle.trim()) return;
    setTopics((prev) => [
      ...prev,
      {
        id: `topic-custom-${Date.now()}`,
        order: prev.length + 1,
        title: newTopicTitle.trim(),
        summary: 'Custom topic added by student.',
        sourceRef: 'Custom topic',
        status: prev.length === 0 ? 'in_progress' : 'not_started',
      },
    ]);
    setNewTopicTitle('');
    setShowAddTopic(false);
  };

  const handleCreateWorkspace = () => {
    if (!title.trim()) {
      setOutlineError({
        kind: 'general',
        title: 'Course name required',
        message: 'Enter a course name in Step 1 before starting.',
        showUpgradeCta: false,
        upgradeLabel: 'Upgrade Plan',
        canRetry: false,
      });
      return;
    }
    if (topics.length === 0) {
      void handleGenerateOutline();
      return;
    }

    const nowIso = new Date().toISOString();
    const effectiveMaterials = buildEffectiveMaterialsForAi();
    const normalizedTopics: OutlineTopic[] = topics.map((t, idx) => ({
      ...t,
      order: idx + 1,
      status: 'not_started',
    }));

    const ws: Workspace = {
      id: `ws-${Date.now()}`,
      ownerId,
      title: title.trim(),
      courseCode: courseCode.trim() || '',
      institutionContext: institutionContext.trim() || '',
      sourceType: 'personal',
      examStyle,
      customInstructions: customInstructions.trim() || undefined,
      statusBadge: effectiveMaterials.length > 0 ? 'Personal notes' : 'Outline ready',
      lastActivityLabel: 'Just now',
      updatedAt: nowIso,
      summaryPreview: `Topic 1: ${normalizedTopics[0].title}`,
      outlineConfirmed: true,
      outlineOrigin,
      allowAnonymousCourseSharing,
      currentTopicIndex: 0,
      pendingCheckQuestions: [],
      materials: effectiveMaterials,
      topics: normalizedTopics,
      messages: [
        {
          id: `msg-welcome-${Date.now()}`,
          role: 'tutor',
          kind: 'orientation',
          timestamp: nowIso,
          text: `Welcome in! I've mapped out a starting sequence for ${courseCode.trim() || title.trim()} below. We'll work through it step by step—you can ask questions anytime, or start Topic 1 whenever you're ready.`,
        },
      ],
      examAttempts: [],
    };

    void clearPendingLandingDraft();
    onCreated(ws);
  };

  return (
    <div className="min-h-screen bg-light-surface dark:bg-dark-surface flex flex-col overflow-x-clip">
      {/* Focused Header */}
      <header className="sticky top-0 z-30 pt-[env(safe-area-inset-top)] bg-light-surface/95 dark:bg-dark-surface/95 backdrop-blur-md border-b border-light-outline-variant/60 dark:border-dark-outline-variant/60">
        <div className="h-14 sm:h-16 max-w-3xl mx-auto px-3 sm:px-4 md:px-6 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={onCancel}
              aria-label="Go back"
              className="w-9 h-9 rounded-full inline-flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container shrink-0"
            >
              <span className="material-symbols-outlined text-[20px]">arrow_back</span>
            </button>
            <div className="flex flex-col min-w-0">
              <span className="font-headline text-title-md sm:text-headline-sm text-light-on-surface dark:text-dark-on-surface truncate">
                New Study Space
              </span>
              <span className="font-body text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant truncate hidden sm:block">
                3 quick steps — works with or without uploaded files
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[36px] px-2 font-label text-label-md sm:text-label-lg text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface shrink-0"
          >
            Cancel
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-3xl mx-auto px-3 sm:px-4 md:px-6 py-4 sm:py-6 md:py-8 pb-36 sm:pb-28 flex flex-col gap-5 sm:gap-7">
        {/* Saved Landing Draft Confirmation Banner */}
        {restoredDraftInfo && (
          <div className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3.5 py-3 flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <span className="w-2 h-2 rounded-full bg-amber-400 mt-1.5 shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <p className="font-label text-xs sm:text-sm text-zinc-950 dark:text-white">
                  Loaded your saved Study Space draft for{' '}
                  <span className="font-semibold">{restoredDraftInfo.title}</span>
                </p>
                <p className="font-body text-xs text-zinc-600 dark:text-zinc-400 mt-0.5">
                  {restoredDraftInfo.fileCount > 0
                    ? `We also re-attached your ${restoredDraftInfo.fileCount} ${restoredDraftInfo.fileCount === 1 ? 'file' : 'files'}. Review your details below and generate your outline.`
                    : 'Review anything below, attach lecture notes if you like, and generate your outline.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setRestoredDraftInfo(null);
                void clearPendingLandingDraft();
              }}
              aria-label="Dismiss saved draft banner"
              className="min-h-[32px] px-2 rounded-lg text-xs font-label text-zinc-500 hover:text-zinc-950 dark:hover:text-white transition-colors shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Visual 3-Step Progress Strip */}
        <nav
          aria-label="Study Space creation steps"
          className="grid grid-cols-3 gap-1.5 sm:gap-2 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant/60 dark:border-dark-outline-variant/60 p-1.5 sm:p-2"
        >
          {[
            { num: 1, shortLabel: 'Details', label: 'Course info', done: step1Done, active: !step1Done },
            { num: 2, shortLabel: 'Material', label: 'Your material', done: step2Done, active: step1Done && !step3Done },
            { num: 3, shortLabel: 'Outline', label: 'Review outline', done: step3Done, active: step1Done && step3Done },
          ].map((step) => (
            <div
              key={step.num}
              className={`rounded-sm px-2 sm:px-2.5 py-2 flex flex-col sm:flex-row items-center justify-center sm:justify-start gap-1 sm:gap-2 text-center sm:text-left min-w-0 transition-colors ${
                step.done
                  ? 'bg-zinc-900/10 dark:bg-white/10 text-zinc-950 dark:text-white'
                  : step.active
                    ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface shadow-xs'
                    : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
              }`}
            >
              <span
                className={`w-5 h-5 rounded-full text-[11px] font-label inline-flex items-center justify-center shrink-0 ${
                  step.done
                    ? 'bg-zinc-950 dark:bg-white text-white dark:text-zinc-950'
                    : step.active
                      ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                      : 'bg-light-surface-container-high dark:bg-dark-surface-container-high'
                }`}
              >
                {step.done ? '✓' : step.num}
              </span>
              <span className="sm:hidden font-label text-[11px] leading-tight truncate max-w-full">
                {step.shortLabel}
              </span>
              <span className="hidden sm:inline font-label text-label-md truncate">
                {step.label}
              </span>
            </div>
          ))}
        </nav>

        {/* STEP 1: Course Details */}
        <section className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 md:p-5 flex flex-col gap-4">
          <div className="flex items-start gap-2.5">
            <span className="w-6 h-6 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary text-[12px] font-label inline-flex items-center justify-center shrink-0 mt-0.5">
              1
            </span>
            <div className="flex flex-col min-w-0">
              <h2 className="font-headline text-title-lg sm:text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                Course or topic details
              </h2>
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Tell ApexStudy what you're studying and how you'd like to be tested.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <label className="sm:col-span-2 flex flex-col gap-1.5 min-w-0">
              <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Course or study title <span className="text-light-error">*</span>
              </span>
              <input
                type="text"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (outlineError) setOutlineError(null);
                }}
                placeholder="e.g. Introduction to Financial Accounting"
                className="w-full min-w-0 rounded-sm border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface px-3.5 py-2.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant/60 focus:outline-none focus:ring-2 focus:ring-light-primary"
              />
            </label>

            <label className="flex flex-col gap-1.5 min-w-0">
              <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Course code <span className="text-light-on-surface-variant font-normal">(optional)</span>
              </span>
              <input
                type="text"
                value={courseCode}
                onChange={(e) => setCourseCode(e.target.value)}
                placeholder="e.g. ACC 101"
                className="w-full min-w-0 rounded-sm border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface px-3.5 py-2.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant/60 focus:outline-none focus:ring-2 focus:ring-light-primary"
              />
            </label>
          </div>

          {/* Exam Style */}
          <div className="flex flex-col gap-2">
            <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
              How will you be tested?
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {EXAM_STYLE_OPTIONS.map((opt) => {
                const selected = examStyle === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setExamStyle(opt.value)}
                    className={`rounded-sm border p-3 text-left transition-colors flex flex-col gap-0.5 min-w-0 ${
                      selected
                        ? 'border-light-primary dark:border-dark-primary bg-light-primary/8 dark:bg-dark-primary/15'
                        : 'border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface hover:bg-light-surface-container-low'
                    }`}
                  >
                    <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                      {opt.label}
                    </span>
                    <span className="font-body text-[11px] leading-snug text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      {opt.hint}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Collapsible Optional Lecturer & Grading Personalization */}
          <div className="rounded-sm border border-dashed border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low/55 dark:bg-dark-surface-container/50 p-3.5">
            <button
              type="button"
              onClick={() => setShowAdvancedDetails((v) => !v)}
              className="w-full flex items-center justify-between gap-2 text-left"
            >
              <span className="flex items-start gap-2 min-w-0">
                <span className="material-symbols-outlined text-[18px] text-light-primary dark:text-dark-primary shrink-0 mt-0.5" aria-hidden="true">
                  tune
                </span>
                <span className="min-w-0">
                  <span className="block font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                    What is your lecturer looking for in this course?{' '}
                    <span className="font-normal text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      (optional)
                    </span>
                  </span>
                  <span className="block font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
                    Share your lecturer&apos;s focus or how exams are graded so ApexStudy AI teaches you more personally.
                  </span>
                </span>
              </span>
              <span className="material-symbols-outlined text-[18px] text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0" aria-hidden="true">
                {showAdvancedDetails ? 'expand_less' : 'expand_more'}
              </span>
            </button>
            {showAdvancedDetails && (
              <div className="mt-3 grid grid-cols-1 gap-3 pt-3 border-t border-light-outline-variant/60 dark:border-dark-outline-variant/60">
                <label className="flex flex-col gap-1.5 min-w-0">
                  <span className="font-label text-xs sm:text-label-md text-light-on-surface dark:text-dark-on-surface">
                    Lecturer&apos;s focus, key topics, or grading style
                  </span>
                  <textarea
                    rows={2}
                    value={customInstructions}
                    onChange={(e) => setCustomInstructions(e.target.value)}
                    placeholder="e.g. Dr. Okafor loves step-by-step proofs, tests strict definitions from week 3–6, and awards marks for diagrams."
                    className="w-full min-w-0 resize-none rounded-sm border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface px-3 py-2 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface focus:outline-none focus:ring-2 focus:ring-light-primary dark:focus:ring-dark-primary"
                  />
                </label>
                <label className="flex flex-col gap-1.5 min-w-0">
                  <span className="font-label text-xs sm:text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Department / exam board (optional)
                  </span>
                  <input
                    type="text"
                    value={institutionContext}
                    onChange={(e) => setInstitutionContext(e.target.value)}
                    placeholder="e.g. UNIBEN 200L Computer Science, JAMB, WAEC"
                    className="w-full min-w-0 rounded-sm border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface px-3 py-2 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface focus:outline-none focus:ring-2 focus:ring-light-primary dark:focus:ring-dark-primary"
                  />
                </label>
              </div>
            )}
          </div>
        </section>

        {/* STEP 2: Upload Material OR Tell Us About Your Material (Optional) */}
        <section className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 md:p-5 flex flex-col gap-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <span className="w-6 h-6 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary text-[12px] font-label inline-flex items-center justify-center shrink-0 mt-0.5">
                2
              </span>
              <div className="flex flex-col min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-headline text-title-lg sm:text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                    Your study material
                  </h2>
                  <span className="rounded-full bg-light-surface-container dark:bg-dark-surface-container px-2.5 py-0.5 font-label text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Optional
                  </span>
                </div>
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Upload PDFs, Word docs, slides, or photos—or tell us about your material / topics directly. You can also skip straight to Step 3.
                </p>
              </div>
            </div>
          </div>

          {/* Mode Tabs: Upload Files vs Tell Us About Your Material */}
          <div className="grid grid-cols-2 gap-1.5 sm:gap-2 rounded-sm bg-light-surface-container-low dark:bg-dark-surface-container p-1">
            <button
              type="button"
              onClick={() => setContentMode('upload')}
              className={`min-h-[42px] rounded-sm px-2 sm:px-3 py-2 font-label text-xs sm:text-label-md inline-flex items-center justify-center gap-1.5 transition-colors min-w-0 ${
                contentMode === 'upload'
                  ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container-low text-light-on-surface dark:text-dark-on-surface shadow-xs'
                  : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface'
              }`}
            >
              <span className="material-symbols-outlined text-[17px] sm:text-[18px] shrink-0" aria-hidden="true">
                upload_file
              </span>
              <span className="truncate">Upload files{extractedCount > 0 ? ` (${extractedCount})` : ''}</span>
            </button>
            <button
              type="button"
              onClick={() => setContentMode('paste')}
              className={`min-h-[42px] rounded-sm px-2 sm:px-3 py-2 font-label text-xs sm:text-label-md inline-flex items-center justify-center gap-1.5 transition-colors min-w-0 ${
                contentMode === 'paste'
                  ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container-low text-light-on-surface dark:text-dark-on-surface shadow-xs'
                  : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface'
              }`}
            >
              <span className="material-symbols-outlined text-[17px] sm:text-[18px] shrink-0" aria-hidden="true">
                edit_note
              </span>
              <span className="sm:hidden truncate">Describe / paste{hasPastedContent ? ' ✓' : ''}</span>
              <span className="hidden sm:inline truncate">Tell us about your material{hasPastedContent ? ' ✓' : ''}</span>
            </button>
          </div>

          {uploadBannerError && (
            <SmartErrorBanner
              error={uploadBannerError}
              onOpenUpgrade={onOpenUpgrade}
              onDismiss={() => setUploadBannerError(null)}
              secondaryAction={
                contentMode === 'upload'
                  ? { label: 'Tell us about your material instead', onClick: switchToPasteFallback }
                  : undefined
              }
            />
          )}

          {contentMode === 'upload' ? (
            <div className="flex flex-col gap-3">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
                }}
                className={`rounded-md border border-dashed p-5 sm:p-6 md:p-7 flex flex-col items-center justify-center text-center gap-2 cursor-pointer transition-colors ${
                  isDragging
                    ? 'border-light-primary bg-light-surface-container'
                    : 'border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container'
                }`}
              >
                <span className="material-symbols-outlined text-[28px] text-light-primary dark:text-dark-primary">
                  upload_file
                </span>
                <p className="font-body text-body-md text-light-on-surface dark:text-dark-on-surface">
                  Drop your files here, or{' '}
                  <span className="text-light-primary dark:text-dark-primary font-medium underline underline-offset-2">
                    browse device
                  </span>
                </p>
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
                  PDF, DOCX, PPTX, TXT, MD, or clear photos · Up to{' '}
                  <strong className="font-medium text-light-on-surface dark:text-dark-on-surface">
                    {maxUploadSizeMb} MB
                  </strong>{' '}
                  per file on {planName}.
                </p>
                {onOpenUpgrade && maxUploadSizeMb < 175 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenUpgrade();
                    }}
                    className="mt-0.5 font-label text-[12px] text-light-primary dark:text-dark-primary hover:underline"
                  >
                    Need bigger files (70 MB – 175 MB)? Upgrade plan →
                  </button>
                )}
              </div>

              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".pdf,.docx,.pptx,.txt,.md,.csv,image/*"
                onChange={(e) => {
                  handleFilesSelected(e.target.files);
                  e.target.value = '';
                }}
                className="hidden"
              />
              <input
                ref={replaceInputRef}
                type="file"
                accept=".pdf,.docx,.pptx,.txt,.md,.csv,image/*"
                onChange={handleReplaceFile}
                className="hidden"
              />

              {/* Reassurance bar for users without files or oversized files */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-sm bg-light-surface-container-low dark:bg-dark-surface-container px-3.5 py-2.5 text-body-sm">
                <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Don't have a file, or is your material too big?
                </span>
                <button
                  type="button"
                  onClick={switchToPasteFallback}
                  className="self-start sm:self-auto font-label text-label-md text-light-primary dark:text-dark-primary hover:underline text-left shrink-0"
                >
                  Tell us about your material instead →
                </button>
              </div>

              {/* Uploaded Files List */}
              {materials.length > 0 && (
                <div className="flex flex-col gap-2">
                  {materials.map((mat) => (
                    <div
                      key={mat.id}
                      className={`rounded-sm border p-3 sm:p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 ${
                        mat.status === 'failed'
                          ? 'border-light-error/60 bg-light-error-container/30'
                          : 'border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface'
                      }`}
                    >
                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        <span
                          className={`material-symbols-outlined text-[20px] shrink-0 mt-0.5 ${
                            mat.status === 'failed'
                              ? 'text-light-error'
                              : mat.status === 'extracted'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-light-primary dark:text-dark-primary animate-pulse'
                          }`}
                        >
                          {mat.status === 'failed'
                            ? 'error'
                            : mat.status === 'extracted'
                              ? 'check_circle'
                              : 'hourglass_top'}
                        </span>
                        <div className="flex flex-col min-w-0 flex-1">
                          <div className="flex flex-wrap items-baseline gap-x-2 min-w-0">
                            <span className="font-body text-body-md font-medium text-light-on-surface dark:text-dark-on-surface break-words sm:truncate max-w-full">
                              {mat.filename}
                            </span>
                            <span className="font-normal text-[12px] text-light-on-surface-variant shrink-0">
                              ({formatBytes(mat.sizeBytes)})
                            </span>
                          </div>
                          <span
                            className={`font-body text-body-sm break-words ${
                              mat.status === 'failed'
                                ? 'text-light-error'
                                : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                            }`}
                          >
                            {mat.label}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0 w-full sm:w-auto pt-1 sm:pt-0 border-t sm:border-t-0 border-light-outline-variant/40 dark:border-dark-outline-variant/40">
                        {mat.status === 'extracted' && (
                          <select
                            aria-label="Material role"
                            value={mat.role}
                            onChange={(e) => handleRoleChange(mat.id, e.target.value as MaterialRole)}
                            className="flex-1 sm:flex-initial min-w-0 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container px-2.5 py-1.5 font-label text-label-md text-light-on-surface dark:text-dark-on-surface"
                          >
                            {ROLE_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        )}
                        {mat.status === 'failed' && (
                          <button
                            type="button"
                            onClick={() => {
                              replacingIdRef.current = mat.id;
                              replaceInputRef.current?.click();
                            }}
                            className="rounded-full border border-light-outline px-3 py-1 font-label text-label-md text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container"
                          >
                            Replace
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleRemoveMaterial(mat.id)}
                          aria-label={`Remove ${mat.filename}`}
                          className="w-8 h-8 rounded-full inline-flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container shrink-0"
                        >
                          <span className="material-symbols-outlined text-[18px]">close</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              <label className="flex flex-col gap-1.5">
                <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                  Tell us about your material, topics, or syllabus
                </span>
                <textarea
                  ref={pasteTextareaRef}
                  rows={6}
                  value={pastedCourseContent}
                  onChange={(e) => setPastedCourseContent(e.target.value)}
                  placeholder={`Describe what your material covers, or paste your topics / syllabus:\n\nExample:\nWeek 1: Introduction to Accounting & Accounting Equation\nWeek 2: Double-Entry Bookkeeping & Ledgers\nWeek 3: Trial Balance & Error Correction\nWeek 4: Income Statement & Balance Sheet\n\n(Or leave this blank — ApexStudy will generate a clear outline from your title alone!)`}
                  className="w-full rounded-sm border border-light-outline dark:border-dark-outline bg-light-surface dark:bg-dark-surface px-3.5 py-2.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant/60 focus:outline-none focus:ring-2 focus:ring-light-primary resize-y"
                />
              </label>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                <span>
                  {hasPastedContent
                    ? 'Ready! ApexStudy will build your outline directly from what you shared.'
                    : 'Tip: Describe what you are studying or paste topics from WhatsApp, your handbook, or course portal.'}
                </span>
                {pastedCourseContent.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setPastedCourseContent('')}
                    className="font-label text-light-primary dark:text-dark-primary hover:underline shrink-0"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Opt-in Anonymous Course Knowledge Sharing Consent (unchecked by default) */}
          <label className="rounded-sm border border-light-outline-variant/80 dark:border-dark-outline-variant bg-light-surface-container-low/70 dark:bg-dark-surface-container/70 px-3.5 py-3 flex items-start gap-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={allowAnonymousCourseSharing}
              onChange={(e) => setAllowAnonymousCourseSharing(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded accent-light-primary dark:accent-dark-primary shrink-0"
            />
            <span className="flex flex-col gap-0.5 min-w-0">
              <span className="font-label text-xs sm:text-label-md text-light-on-surface dark:text-dark-on-surface">
                Help classmates taking this course (optional, anonymous)
              </span>
              <span className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
                Allow ApexStudy AI to index anonymized syllabus topics &amp; past-question patterns for this course code so future campus packs stay accurate. Your name, profile, and raw PDF files are never shared.
              </span>
            </span>
          </label>
        </section>

        {/* STEP 3: Generate & Review Course Outline */}
        <section
          ref={outlineSectionRef}
          className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 md:p-5 flex flex-col gap-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <span className="w-6 h-6 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary text-[12px] font-label inline-flex items-center justify-center shrink-0 mt-0.5">
                3
              </span>
              <div className="flex flex-col min-w-0">
                <h2 className="font-headline text-title-lg sm:text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                  Review your study outline
                </h2>
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {topics.length > 0
                    ? outlineOrigin === 'provided'
                      ? 'Built from your uploaded/pasted material — edit, add, or reorder any topic.'
                      : 'Generated by ApexStudy AI — edit, add, or reorder topics before starting.'
                    : 'Generate an AI study roadmap you can review and customize before learning starts.'}
                </p>
              </div>
            </div>

            {topics.length > 0 && (
              <button
                type="button"
                disabled={isGeneratingOutline || anyProcessing}
                onClick={() => void handleGenerateOutline()}
                className="self-start sm:self-auto inline-flex items-center justify-center gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-3.5 py-2 sm:py-1.5 font-label text-label-md text-light-primary dark:text-dark-primary hover:bg-light-surface-container-low disabled:opacity-50 shrink-0"
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  refresh
                </span>
                <span>{isGeneratingOutline ? 'Regenerating...' : 'Regenerate with AI'}</span>
              </button>
            )}
          </div>

          {outlineError && (
            <SmartErrorBanner
              error={outlineError}
              onOpenUpgrade={onOpenUpgrade}
              onRetry={() => void handleGenerateOutline()}
              onDismiss={() => setOutlineError(null)}
            />
          )}

          {topics.length === 0 ? (
            <div className="rounded-md border border-light-primary/25 bg-light-primary/[0.04] dark:bg-dark-primary/[0.08] p-4 sm:p-5 md:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex flex-col gap-1 min-w-0">
                <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                  Ready to generate your topic roadmap?
                </span>
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {step2Done
                    ? 'ApexStudy will organize your material into clear, step-by-step lessons.'
                    : 'Even without uploaded files, ApexStudy will create a complete outline from your title.'}
                </p>
              </div>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0 w-full md:w-auto">
                <button
                  type="button"
                  disabled={isGeneratingOutline || anyProcessing || !title.trim()}
                  onClick={() => void handleGenerateOutline()}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-2.5 font-label text-label-md sm:text-label-lg hover:opacity-95 disabled:opacity-45 whitespace-nowrap"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    list_alt
                  </span>
                  <span>{isGeneratingOutline ? 'Generating outline...' : 'Generate outline with AI'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddTopic(true)}
                  className="w-full sm:w-auto rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-4 py-2.5 sm:py-2 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container-low whitespace-nowrap"
                >
                  + Add manually
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {topics.map((topic, idx) => (
                <div
                  key={topic.id}
                  className="rounded-sm bg-light-surface dark:bg-dark-surface border border-light-outline-variant dark:border-dark-outline-variant p-3 sm:p-3.5 flex flex-col gap-2"
                >
                  {editingTopicId === topic.id ? (
                    <div className="flex flex-col gap-2.5">
                      <input
                        type="text"
                        value={editingTitle}
                        onChange={(e) => setEditingTitle(e.target.value)}
                        className="w-full rounded-sm border border-light-outline bg-light-surface-container-lowest dark:bg-dark-surface-container px-3 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface"
                      />
                      <input
                        type="text"
                        value={editingSummary}
                        onChange={(e) => setEditingSummary(e.target.value)}
                        placeholder="Short topic summary"
                        className="w-full rounded-sm border border-light-outline bg-light-surface-container-lowest dark:bg-dark-surface-container px-3 py-2 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant"
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={handleSaveEditTopic}
                          className="rounded-full bg-light-primary text-light-on-primary px-4 py-1.5 font-label text-label-md"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingTopicId(null)}
                          className="rounded-full px-3 py-1.5 font-label text-label-md text-light-on-surface-variant"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5 sm:gap-3">
                      <div className="flex items-start gap-2.5 sm:gap-3 min-w-0 flex-1">
                        <span className="font-mono text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5 shrink-0">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <div className="flex flex-col min-w-0 flex-1">
                          <span className="font-body text-body-md font-medium text-light-on-surface dark:text-dark-on-surface break-words">
                            {topic.title}
                          </span>
                          <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant break-words">
                            {topic.summary}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center justify-end gap-1 shrink-0 pt-1.5 sm:pt-0 border-t sm:border-t-0 border-light-outline-variant/40 dark:border-dark-outline-variant/40">
                        <button
                          type="button"
                          onClick={() => handleMoveTopic(idx, -1)}
                          disabled={idx === 0}
                          aria-label="Move topic up"
                          className="w-8 h-8 sm:w-7 sm:h-7 rounded-full inline-flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container disabled:opacity-30"
                        >
                          <span className="material-symbols-outlined text-[16px]">arrow_upward</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMoveTopic(idx, 1)}
                          disabled={idx === topics.length - 1}
                          aria-label="Move topic down"
                          className="w-8 h-8 sm:w-7 sm:h-7 rounded-full inline-flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container disabled:opacity-30"
                        >
                          <span className="material-symbols-outlined text-[16px]">arrow_downward</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleStartEditTopic(topic)}
                          aria-label="Edit topic"
                          className="w-8 h-8 sm:w-7 sm:h-7 rounded-full inline-flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container"
                        >
                          <span className="material-symbols-outlined text-[16px]">edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteTopic(topic.id)}
                          aria-label="Delete topic"
                          className="w-8 h-8 sm:w-7 sm:h-7 rounded-full inline-flex items-center justify-center text-light-on-surface-variant hover:text-light-error hover:bg-light-surface-container"
                        >
                          <span className="material-symbols-outlined text-[16px]">delete</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {showAddTopic ? (
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <input
                type="text"
                value={newTopicTitle}
                onChange={(e) => setNewTopicTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleAddTopic();
                }}
                placeholder="Enter topic title..."
                className="w-full sm:flex-1 min-w-0 rounded-sm border border-light-outline bg-light-surface dark:bg-dark-surface px-3 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface"
              />
              <div className="flex items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleAddTopic}
                  className="rounded-full bg-light-primary text-light-on-primary px-4 py-2 font-label text-label-md"
                >
                  Add
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowAddTopic(false);
                    setNewTopicTitle('');
                  }}
                  className="rounded-full px-3 py-2 font-label text-label-md text-light-on-surface-variant"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : topics.length > 0 ? (
            <button
              type="button"
              onClick={() => setShowAddTopic(true)}
              className="self-start inline-flex items-center gap-1 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface"
            >
              <span className="material-symbols-outlined text-[16px]">add</span>
              <span>Add another topic</span>
            </button>
          ) : null}
        </section>
      </main>

      {/* Context-Aware Sticky Bottom Bar */}
      <footer className="fixed bottom-0 inset-x-0 z-30 bg-light-surface/95 dark:bg-dark-surface/95 backdrop-blur-md border-t border-light-outline-variant/60 dark:border-dark-outline-variant/60 pb-[env(safe-area-inset-bottom)]">
        <div className="max-w-3xl mx-auto px-3 sm:px-4 md:px-6 py-2.5 sm:py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3">
          <span className="font-body text-xs sm:text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate text-center sm:text-left">
            {anyProcessing
              ? 'Extracting uploaded material...'
              : topics.length > 0
                ? `${topics.length} topic${topics.length === 1 ? '' : 's'} ready · review or start now`
                : title.trim()
                  ? 'Next: Generate your AI outline to review'
                  : 'Enter a course or study title in Step 1'}
          </span>

          {topics.length === 0 ? (
            <button
              type="button"
              disabled={!title.trim() || anyProcessing || isGeneratingOutline}
              onClick={() => void handleGenerateOutline()}
              className="w-full sm:w-auto shrink-0 inline-flex items-center justify-center gap-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-2.5 font-label text-label-md sm:text-label-lg hover:opacity-95 disabled:opacity-45 whitespace-nowrap"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                list_alt
              </span>
              <span>{isGeneratingOutline ? 'Generating outline...' : 'Generate outline with AI'}</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={!title.trim() || anyProcessing}
              onClick={handleCreateWorkspace}
              className="w-full sm:w-auto shrink-0 inline-flex items-center justify-center gap-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 sm:px-6 py-2.5 font-label text-label-md sm:text-label-lg hover:opacity-95 disabled:opacity-45 whitespace-nowrap"
            >
              <span>Confirm outline &amp; start learning</span>
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                arrow_forward
              </span>
            </button>
          )}
        </div>
      </footer>
    </div>
  );
}
