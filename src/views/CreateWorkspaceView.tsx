import { ChangeEvent, useRef, useState } from 'react';
import { AssessmentPreference, OutlineTopic, UploadedMaterial, Workspace } from '../types';
import { extractMaterialApi, generateOutlineApi } from '../lib/api';
import { prepareImageUpload } from '../lib/imageUtils';

interface CreateWorkspaceViewProps {
  ownerId: string;
  onCancel: () => void;
  onCreated: (workspace: Workspace) => void;
}

const MAX_FILE_SIZE_BYTES = 35 * 1024 * 1024; // 35 MB

const SAMPLE_PHY_MATERIALS: UploadedMaterial[] = [
  {
    id: 'mat-phy-1',
    filename: 'PHY101_Mechanics_and_Thermal_Physics.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 2420000,
    role: 'notes',
    status: 'extracted',
    label: 'Extracted · 10 chapters · Lecture notes',
    extractedText:
      'PHY 101 Mechanics, Thermal Physics & Properties of Matter: Ch.1 Units & Dimensional Analysis; Ch.2 Vectors & Relative Velocity; Ch.3 Rectilinear Kinematics (SUVAT); Ch.4 Projectile Motion; Ch.5 Newton Laws & Friction; Ch.6 Work, Energy & Power; Ch.7 Linear Momentum & Collisions; Ch.8 Circular Motion & Gravitation; Ch.9 Elasticity (Young Modulus) & Hydrostatics; Ch.10 Thermal Expansion, Heat Transfer & Carnot Thermodynamics.',
  },
  {
    id: 'mat-phy-2',
    filename: 'PHY101_Past_Questions_2021_2024.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 680000,
    role: 'past_questions',
    status: 'extracted',
    label: 'Extracted · 45 past questions',
    extractedText:
      'Past paper problems: Compute Carnot engine work output between 227 C and 127 C; calculate rate of thermal conduction through glass window; derive projectile horizontal range; compute total hydrostatic pressure at 5m ocean depth; verify dimensions of Young modulus and universal gravitational constant G.',
  },
];

const SAMPLE_PHY_TOPICS: OutlineTopic[] = [
  {
    id: 'phy-t1',
    order: 1,
    title: 'Units, Measurements & Dimensional Analysis',
    summary: 'SI base units, [M][L][T] dimensional homogeneity, and experimental error bounds.',
    sourceRef: 'PHY101_Mechanics_and_Thermal_Physics.pdf',
    status: 'not_started',
  },
  {
    id: 'phy-t2',
    order: 2,
    title: 'Scalars, Vectors & Relative Velocity',
    summary: 'Component resolution, resultant magnitude/direction, and relative motion problems.',
    sourceRef: 'PHY101_Mechanics_and_Thermal_Physics.pdf',
    status: 'not_started',
  },
  {
    id: 'phy-t3',
    order: 3,
    title: 'Rectilinear Kinematics & Motion Graphs',
    summary: 'Uniformly accelerated motion (SUVAT), velocity-time graphs, and free fall.',
    sourceRef: 'PHY101_Mechanics_and_Thermal_Physics.pdf',
    status: 'not_started',
  },
  {
    id: 'phy-t4',
    order: 4,
    title: 'Projectile Motion (Horizontal & Angled Launches)',
    summary: 'Time of flight, maximum height, horizontal range, and trajectory equations.',
    sourceRef: 'PHY101_Mechanics_and_Thermal_Physics.pdf',
    status: 'not_started',
  },
  {
    id: 'phy-t5',
    order: 5,
    title: 'Newton’s Laws, Friction & Inclined Planes',
    summary: 'Free-body diagrams, static/kinetic friction, pulleys, and connected bodies.',
    sourceRef: 'PHY101_Mechanics_and_Thermal_Physics.pdf',
    status: 'not_started',
  },
  {
    id: 'phy-t6',
    order: 6,
    title: 'Work, Energy, Power & Mechanical Conservation',
    summary: 'Work-energy theorem, conservative forces, elastic potential energy, and efficiency.',
    sourceRef: 'PHY101_Mechanics_and_Thermal_Physics.pdf',
    status: 'not_started',
  },
  {
    id: 'phy-t7',
    order: 7,
    title: 'Linear Momentum, Impulse & Collisions',
    summary: 'Conservation of linear momentum, elastic vs. inelastic collisions, and restitution.',
    sourceRef: 'PHY101_Mechanics_and_Thermal_Physics.pdf',
    status: 'not_started',
  },
  {
    id: 'phy-t8',
    order: 8,
    title: 'Circular Motion & Universal Gravitation',
    summary: 'Centripetal force, Kepler’s laws, orbital speed, and escape velocity.',
    sourceRef: 'PHY101_Mechanics_and_Thermal_Physics.pdf',
    status: 'not_started',
  },
  {
    id: 'phy-t9',
    order: 9,
    title: 'Elasticity (Young’s Modulus) & Hydrostatic Pressure',
    summary: 'Tensile stress/strain, Hooke’s law, fluid pressure P = P₀ + ρgh, and upthrust.',
    sourceRef: 'PHY101_Past_Questions_2021_2024.pdf',
    status: 'not_started',
  },
  {
    id: 'phy-t10',
    order: 10,
    title: 'Thermal Physics, Heat Transfer & Carnot Cycles',
    summary: 'Thermal conduction (kAΔT/L), radiation (εσAT⁴), first law, and Carnot efficiency.',
    sourceRef: 'PHY101_Past_Questions_2021_2024.pdf',
    status: 'not_started',
  },
];

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.readAsDataURL(file);
  });
}

function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read text file.'));
    reader.readAsText(file);
  });
}

export function CreateWorkspaceView({ ownerId, onCancel, onCreated }: CreateWorkspaceViewProps) {
  const [workspaceName, setWorkspaceName] = useState('');
  const [courseCode, setCourseCode] = useState('');
  const [institutionContext, setInstitutionContext] = useState('');
  const [customInstructions, setCustomInstructions] = useState('');
  const [examStyle, setExamStyle] = useState<AssessmentPreference>('both');

  const [materials, setMaterials] = useState<UploadedMaterial[]>([]);
  const [uploadRole, setUploadRole] = useState<'notes' | 'outline' | 'past_questions'>('notes');
  const [replaceTargetId, setReplaceTargetId] = useState<string | null>(null);

  const [topics, setTopics] = useState<OutlineTopic[]>([]);
  const [outlineOrigin, setOutlineOrigin] = useState<'provided' | 'inferred'>('inferred');
  const [editingTopicId, setEditingTopicId] = useState<string | null>(null);
  const [editingTopicTitle, setEditingTopicTitle] = useState('');
  const [newTopicTitle, setNewTopicTitle] = useState('');
  const [showAddTopic, setShowAddTopic] = useState(false);

  const isBlankForm =
    !workspaceName.trim() &&
    !courseCode.trim() &&
    !institutionContext.trim() &&
    materials.length === 0 &&
    topics.length === 0;

  const handleLoadSample = () => {
    setErrorMsg('');
    setWorkspaceName('PHY 101 — Mechanics & Thermal Physics');
    setCourseCode('PHY 101');
    setInstitutionContext('100-level Physical Sciences · First Semester');
    setCustomInstructions('');
    setMaterials(SAMPLE_PHY_MATERIALS);
    setTopics(SAMPLE_PHY_TOPICS);
    setOutlineOrigin('inferred');
  };

  const handleClearForm = () => {
    setErrorMsg('');
    setWorkspaceName('');
    setCourseCode('');
    setInstitutionContext('');
    setCustomInstructions('');
    setMaterials([]);
    setTopics([]);
    setOutlineOrigin('inferred');
  };

  const [isGeneratingOutline, setIsGeneratingOutline] = useState(false);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const processSelectedFiles = async (files: FileList | null, targetReplaceId: string | null) => {
    if (!files || files.length === 0) return;
    setErrorMsg('');

    const fileList = Array.from(files);
    for (const file of fileList) {
      const matId = targetReplaceId || `mat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      if (file.size > MAX_FILE_SIZE_BYTES) {
        const failedMat: UploadedMaterial = {
          id: matId,
          filename: file.name,
          mimeType: file.type || 'application/octet-stream',
          sizeBytes: file.size,
          role: uploadRole,
          status: 'failed',
          label: 'File exceeds 35 MB limit — upload a smaller file or remove',
          errorMessage: 'Maximum file size is 35 MB.',
        };
        setMaterials((prev) =>
          targetReplaceId ? prev.map((m) => (m.id === targetReplaceId ? failedMat : m)) : [...prev, failedMat]
        );
        continue;
      }

      const pendingMat: UploadedMaterial = {
        id: matId,
        filename: file.name,
        mimeType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
        role: uploadRole,
        status: 'processing',
        label: 'Processing and extracting concepts...',
      };

      setMaterials((prev) =>
        targetReplaceId ? prev.map((m) => (m.id === targetReplaceId ? pendingMat : m)) : [...prev, pendingMat]
      );

      try {
        const lower = file.name.toLowerCase();
        const isText =
          file.type.startsWith('text/') ||
          lower.endsWith('.txt') ||
          lower.endsWith('.md') ||
          lower.endsWith('.csv');
        const isImage =
          file.type.startsWith('image/') ||
          /\.(png|jpe?g|webp|gif|bmp|avif)$/.test(lower);

        let mimeType =
          file.type || (lower.endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream');
        let textContent: string | undefined;
        let base64Data: string | undefined;

        if (isText) {
          textContent = await readFileAsText(file);
        } else if (isImage) {
          const prepared = await prepareImageUpload(file);
          mimeType = prepared.mimeType;
          base64Data = prepared.base64;
        } else {
          base64Data = await readFileAsBase64(file);
        }

        const result = await extractMaterialApi({
          filename: file.name,
          mimeType,
          textContent,
          base64Data,
          fileRole: uploadRole,
        });

        setMaterials((prev) =>
          prev.map((m) =>
            m.id === matId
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
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Extraction failed.';
        setMaterials((prev) =>
          prev.map((m) =>
            m.id === matId
              ? {
                  ...m,
                  status: 'failed',
                  label: msg,
                  errorMessage: msg,
                }
              : m
          )
        );
      }
    }
    setReplaceTargetId(null);
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    void processSelectedFiles(e.target.files, replaceTargetId);
    e.target.value = '';
  };

  const handleRegenerateOutline = async () => {
    if (!workspaceName.trim()) {
      setErrorMsg('Enter a study space name before generating an outline.');
      return;
    }
    setErrorMsg('');
    setIsGeneratingOutline(true);
    try {
      const res = await generateOutlineApi({
        workspaceName: workspaceName.trim(),
        courseCode: courseCode.trim(),
        institutionContext: institutionContext.trim(),
        materials,
      });
      setOutlineOrigin(res.origin);
      setTopics(
        res.topics.map((t, i) => ({
          id: `topic-${Date.now()}-${i}`,
          order: i + 1,
          title: t.title,
          summary: t.summary,
          parts: Array.isArray(t.parts) && t.parts.length > 0 ? t.parts : undefined,
          sourceRef: t.sourceRef,
          status: 'not_started',
        }))
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not generate outline.');
    } finally {
      setIsGeneratingOutline(false);
    }
  };

  const moveTopic = (fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= topics.length || fromIdx === toIdx) return;
    const next = [...topics];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    setTopics(next.map((t, idx) => ({ ...t, order: idx + 1 })));
  };

  const handleConfirm = () => {
    setErrorMsg('');
    if (!workspaceName.trim()) {
      setErrorMsg('Study space name is required.');
      return;
    }
    if (topics.length === 0) {
      setErrorMsg('Generate an outline with AI or add at least one topic before starting.');
      return;
    }

    const usableCount = materials.filter((m) => m.status === 'extracted').length;
    const firstTopic = topics[0];
    const newWs: Workspace = {
      id: `ws-${Date.now()}`,
      ownerId,
      title: workspaceName.trim(),
      courseCode: courseCode.trim() || workspaceName.trim().slice(0, 8).toUpperCase(),
      institutionContext: institutionContext.trim(),
      sourceType: 'personal',
      examStyle,
      customInstructions: customInstructions.trim(),
      statusBadge: 'Outline ready',
      lastActivityLabel: 'Just now',
      updatedAt: new Date().toISOString(),
      summaryPreview: `Outline confirmed · Ready to begin Topic 1: ${firstTopic.title}`,
      outlineConfirmed: true,
      outlineOrigin,
      currentTopicIndex: 0,
      pendingCheckQuestions: [],
      learningState: {
        conceptsTaught: [],
        demonstratedUnderstanding: [],
        misconceptions: [],
        conceptsRequiringRevision: [],
        lastActiveTopicId: firstTopic.id,
        sessionCount: 1,
        lastUpdatedAt: new Date().toISOString(),
      },
      materials,
      topics: topics.map((t, i) => ({ ...t, order: i + 1 })),
      messages: [
        {
          id: `msg-init-${Date.now()}`,
          role: 'tutor',
          kind: 'orientation',
          timestamp: new Date().toISOString(),
          topicId: firstTopic.id,
          text:
            usableCount > 0
              ? `Welcome in! I've pulled together your ${courseCode.trim() || workspaceName.trim()} materials and mapped out a topic sequence below. We'll take things one concept at a time—feel free to jump in with questions anytime, or start Topic 1 whenever you're ready.`
              : `Welcome in! I've mapped out a starting sequence for ${courseCode.trim() || workspaceName.trim()} below. We'll work through it step by step—you can ask questions anytime, or start Topic 1 whenever you're ready.`,
        },
      ],
      examAttempts: [],
    };
    onCreated(newWs);
  };

  return (
    <div className="min-h-screen flex flex-col bg-light-surface dark:bg-dark-surface">
      {/* Task Flow Header */}
      <header className="sticky top-0 z-30 bg-light-surface dark:bg-dark-surface border-b border-light-outline-variant dark:border-dark-outline-variant">
        <div className="max-w-4xl mx-auto px-3 md:px-6 h-14 md:h-16 flex items-center justify-between gap-2 md:gap-4">
          <div className="flex items-center gap-1.5 md:gap-3 min-w-0">
            <button
              type="button"
              onClick={onCancel}
              aria-label="Back to Home"
              className="inline-flex items-center justify-center w-10 h-10 rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant transition-colors duration-state-change ease-state-change hover:bg-light-surface-container dark:hover:bg-dark-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary shrink-0"
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                arrow_back
              </span>
            </button>
            <h1 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface truncate">
              Create Study Space
            </h1>
          </div>
          <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0">
            {topics.length > 0
              ? `${topics.length} ${topics.length === 1 ? 'topic' : 'topics'} ready`
              : 'New Study Space'}
          </span>
        </div>
      </header>

      {/* Focused Single-Column Setup & Outline Review */}
      <main className="flex-1 w-full max-w-[780px] mx-auto px-4 md:px-6 pt-6 pb-32 md:py-10 flex flex-col gap-7 md:gap-10">
        {errorMsg && (
          <div
            role="alert"
            className="rounded-DEFAULT bg-light-error-container text-light-on-error-container px-4 py-3 font-body text-body-md flex items-center gap-2"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              error
            </span>
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Course Identity */}
        <section className="flex flex-col gap-4 md:gap-5">
          <header className="flex flex-wrap items-baseline justify-between gap-2 md:gap-3">
            <div className="flex flex-col gap-1">
              <h2 className="font-headline text-headline-sm md:text-headline-md text-light-on-surface dark:text-dark-on-surface">
                Course details
              </h2>
              <p className="font-body text-body-sm md:text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Only the study space name is required. Add institution or exam details if they apply to you.
              </p>
            </div>
            <button
              type="button"
              onClick={isBlankForm ? handleLoadSample : handleClearForm}
              className="inline-flex items-center min-h-[40px] font-label text-label-md text-light-primary dark:text-dark-primary hover:underline"
            >
              {isBlankForm ? 'Load PHY 101 sample' : 'Clear form'}
            </button>
          </header>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <label className="sm:col-span-2 flex flex-col gap-1.5">
              <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Study space name
              </span>
              <input
                type="text"
                value={workspaceName}
                onChange={(e) => setWorkspaceName(e.target.value)}
                placeholder="e.g. CHM 101 — General Chemistry I"
                className="w-full rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container px-4 py-2.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:ring-1 focus:ring-light-primary focus:outline-none"
              />
            </label>

            <label className="sm:col-span-1 flex flex-col gap-1.5">
              <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Course code (optional)
              </span>
              <input
                type="text"
                value={courseCode}
                onChange={(e) => setCourseCode(e.target.value)}
                placeholder="e.g. CHM 101"
                className="w-full rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container px-4 py-2.5 font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:ring-1 focus:ring-light-primary focus:outline-none"
              />
            </label>
          </div>

          <label className="flex flex-col gap-1.5">
            <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
              Institution or syllabus context (optional)
            </span>
            <input
              type="text"
              value={institutionContext}
              onChange={(e) => setInstitutionContext(e.target.value)}
              placeholder="e.g. 100-level Physical Sciences, Semester 1"
              className="w-full rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container px-4 py-2.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-outline focus:border-light-primary focus:ring-1 focus:ring-light-primary focus:outline-none"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
              Custom learning instructions (optional)
            </span>
            <input
              type="text"
              value={customInstructions}
              onChange={(e) => setCustomInstructions(e.target.value)}
              placeholder="e.g. Emphasize step-by-step derivations and past-question style checks"
              className="w-full rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container px-4 py-2.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-outline focus:border-light-primary focus:ring-1 focus:ring-light-primary focus:outline-none"
            />
          </label>
        </section>

        {/* Examination Format */}
        <section className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
              Assessment &amp; exam style
            </h2>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Guides your end-of-topic understanding checks. You can change this later.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5" role="radiogroup" aria-label="Examination format">
            {(
              [
                { value: 'theory', label: 'Theory' },
                { value: 'objective', label: 'Objective' },
                { value: 'both', label: 'Both (Theory & Objective)' },
                { value: 'unsure', label: 'Not sure yet' },
              ] as const
            ).map((opt) => {
              const selected = examStyle === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setExamStyle(opt.value)}
                  className={
                    selected
                      ? 'rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-4 py-2 font-label text-label-lg whitespace-nowrap'
                      : 'rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-4 py-2 font-label text-label-lg transition-colors duration-state-change ease-state-change hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high whitespace-nowrap'
                  }
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </section>

        {/* Course Materials & Extraction Status */}
        <section className="flex flex-col gap-3 md:gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3 md:gap-4">
            <div className="flex flex-col gap-0.5">
              <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                Course materials
              </h2>
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                PDF, DOCX, TXT, MD, or clear photos of handwritten notes (max 35 MB per file).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Material type for upload"
                value={uploadRole}
                onChange={(e) => setUploadRole(e.target.value as 'notes' | 'outline' | 'past_questions')}
                className="rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container px-3 md:px-3.5 py-1.5 md:py-2 font-label text-label-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:ring-light-primary"
              >
                <option value="notes">Lecture notes</option>
                <option value="outline">Official syllabus</option>
                <option value="past_questions">Past questions</option>
              </select>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".pdf,.docx,.txt,.md,.csv,.png,.jpg,.jpeg,.webp"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => {
                  setReplaceTargetId(null);
                  fileInputRef.current?.click();
                }}
                className="inline-flex items-center justify-center gap-1.5 md:gap-2 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-3.5 md:px-4 py-1.5 md:py-2 font-label text-label-md md:text-label-lg transition-colors duration-state-change ease-state-change hover:bg-light-surface-container-low whitespace-nowrap"
              >
                <span className="material-symbols-outlined text-[16px] md:text-[18px] text-light-primary dark:text-dark-primary" aria-hidden="true">
                  upload_file
                </span>
                <span>Add files</span>
              </button>
            </div>
          </div>

          {materials.length === 0 ? (
            <div className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-dashed border-light-outline-variant dark:border-dark-outline-variant p-5 md:p-6 text-center flex flex-col items-center gap-2">
              <p className="font-body text-body-sm md:text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                No files attached yet. Upload lecture notes, a syllabus, or past questions—or generate an outline directly from your course title.
              </p>
            </div>
          ) : (
            <div className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant divide-y divide-light-surface-container dark:divide-dark-surface-container overflow-hidden">
              {materials.map((mat) => {
                if (mat.status === 'failed') {
                  return (
                    <div
                      key={mat.id}
                      className="px-4 md:px-5 py-3 md:py-3.5 bg-light-error-container flex items-center justify-between gap-2.5 md:gap-4"
                    >
                      <div className="flex items-center gap-2.5 md:gap-3 min-w-0">
                        <span className="material-symbols-outlined text-[18px] md:text-[20px] text-light-on-error-container shrink-0" aria-hidden="true">
                          error
                        </span>
                        <div className="flex flex-col min-w-0">
                          <span className="font-body text-body-md text-light-on-error-container truncate">
                            {mat.filename}
                          </span>
                          <span className="font-body text-body-sm text-light-on-error-container">
                            {mat.errorMessage || mat.label}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 md:gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setReplaceTargetId(mat.id);
                            fileInputRef.current?.click();
                          }}
                          className="rounded-full bg-light-surface-container-lowest text-light-on-error-container px-2.5 md:px-3 py-1 font-label text-label-md hover:bg-light-surface-container-low"
                        >
                          Replace
                        </button>
                        <button
                          type="button"
                          aria-label={`Remove ${mat.filename}`}
                          onClick={() => setMaterials((prev) => prev.filter((m) => m.id !== mat.id))}
                          className="text-light-on-error-container p-1 rounded-full hover:bg-white/30"
                        >
                          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                            close
                          </span>
                        </button>
                      </div>
                    </div>
                  );
                }

                return (
                  <div key={mat.id} className="px-4 md:px-5 py-3 md:py-3.5 flex items-center justify-between gap-3 md:gap-4">
                    <div className="flex items-center gap-2.5 md:gap-3 min-w-0">
                      <span
                        className={`material-symbols-outlined text-[18px] md:text-[20px] shrink-0 ${
                          mat.status === 'processing'
                            ? 'text-light-secondary animate-spin'
                            : 'text-light-primary dark:text-dark-primary'
                        }`}
                        aria-hidden="true"
                      >
                        {mat.status === 'processing' ? 'progress_activity' : 'check_circle'}
                      </span>
                      <div className="flex flex-col min-w-0">
                        <span className="font-body text-body-md text-light-on-surface dark:text-dark-on-surface truncate">
                          {mat.filename}
                        </span>
                        <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                          {mat.label}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setMaterials((prev) => prev.filter((m) => m.id !== mat.id))}
                      aria-label={`Remove ${mat.filename}`}
                      className="text-light-on-surface-variant hover:text-light-on-surface p-1.5 rounded-full hover:bg-light-surface-container shrink-0"
                    >
                      <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                        close
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Proposed Outline Review */}
        <section className="flex flex-col gap-3 md:gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2 md:gap-3">
            <div className="flex flex-wrap items-center gap-2 md:gap-3">
              <h2 className="font-headline text-headline-sm md:text-headline-md text-light-on-surface dark:text-dark-on-surface">
                Course outline{topics.length > 0 ? ` (${topics.length} ${topics.length === 1 ? 'topic' : 'topics'})` : ''}
              </h2>
              {topics.length > 0 && (
                <span
                  role="status"
                  className={
                    outlineOrigin === 'provided'
                      ? 'inline-flex items-center gap-1.5 rounded-full bg-light-surface-variant text-light-on-surface px-2.5 md:px-3 py-0.5 md:py-1 font-label text-label-md'
                      : 'inline-flex items-center gap-1.5 rounded-full bg-light-secondary-container text-light-on-secondary-container px-2.5 md:px-3 py-0.5 md:py-1 font-label text-label-md'
                  }
                >
                  {outlineOrigin === 'provided' ? 'From uploaded syllabus' : 'AI extracted from materials'}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3 sm:gap-4">
              <button
                type="button"
                disabled={isGeneratingOutline}
                onClick={handleRegenerateOutline}
                className="inline-flex items-center gap-1.5 min-h-[40px] font-label text-label-md text-light-on-surface-variant hover:text-light-primary disabled:opacity-50"
              >
                <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                  auto_awesome
                </span>
                <span>
                  {isGeneratingOutline
                    ? 'Building outline...'
                    : topics.length > 0
                      ? 'Regenerate outline with AI'
                      : 'Generate outline with AI'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setShowAddTopic((prev) => !prev)}
                className="inline-flex items-center gap-1.5 min-h-[40px] font-label text-label-lg text-light-primary dark:text-dark-primary hover:underline"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  add
                </span>
                <span>Add topic</span>
              </button>
            </div>
          </div>

          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
            {outlineOrigin === 'provided'
              ? 'An official syllabus was detected and preserved across all units. Reorder, rename, or remove topics below.'
              : 'AI maps the full sequence of topics directly from your uploaded outline, lecture notes, and past questions without arbitrary caps. Reorder or customize anything before starting.'}
          </p>

          {showAddTopic && (
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container p-3 border border-light-outline-variant dark:border-dark-outline-variant">
              <input
                type="text"
                value={newTopicTitle}
                onChange={(e) => setNewTopicTitle(e.target.value)}
                placeholder="Enter new topic title..."
                className="flex-1 min-w-0 rounded-DEFAULT border border-light-outline-variant bg-light-surface-container-lowest px-3.5 py-2 font-body text-body-md text-light-on-surface focus:border-light-primary focus:ring-1 focus:ring-light-primary focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  if (!newTopicTitle.trim()) return;
                  setTopics((prev) => [
                    ...prev,
                    {
                      id: `topic-${Date.now()}`,
                      order: prev.length + 1,
                      title: newTopicTitle.trim(),
                      summary: 'Custom topic added to study outline.',
                      status: 'not_started',
                    },
                  ]);
                  setNewTopicTitle('');
                  setShowAddTopic(false);
                }}
                className="min-h-[42px] rounded-full bg-light-primary text-light-on-primary px-5 py-2 font-label text-label-md hover:bg-light-primary-container shrink-0"
              >
                Add
              </button>
            </div>
          )}

          {topics.length === 0 ? (
            <div className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-dashed border-light-outline-variant dark:border-dark-outline-variant p-6 text-center flex flex-col items-center gap-3">
              <p className="font-body text-body-sm md:text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-lg text-pretty">
                Enter your study space name above (and upload lecture notes or a syllabus if you have them), then generate a structured topic sequence with AI—or add topics manually.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  disabled={isGeneratingOutline}
                  onClick={handleRegenerateOutline}
                  className="inline-flex items-center gap-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-4 py-2 font-label text-label-md hover:bg-light-primary-container disabled:opacity-50"
                >
                  <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                    auto_awesome
                  </span>
                  <span>{isGeneratingOutline ? 'Building outline...' : 'Generate outline with AI'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddTopic(true)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-4 py-2 font-label text-label-md hover:bg-light-surface-container-low"
                >
                  <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                    add
                  </span>
                  <span>Add topic manually</span>
                </button>
              </div>
            </div>
          ) : (
            <ol className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant divide-y divide-light-surface-container dark:divide-dark-surface-container">
            {topics.map((topic, idx) => (
              <li
                key={topic.id}
                draggable
                onDragStart={() => setDragIdx(idx)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragIdx !== null) moveTopic(dragIdx, idx);
                  setDragIdx(null);
                }}
                className="px-4 md:px-5 py-3 md:py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 md:gap-4"
              >
                <div className="flex items-start sm:items-center gap-2.5 md:gap-3.5 min-w-0 flex-1">
                  <span
                    className="hidden md:inline-block material-symbols-outlined text-[18px] text-light-outline cursor-grab shrink-0"
                    aria-hidden="true"
                  >
                    drag_indicator
                  </span>
                  <span className="font-mono text-mono-sm text-light-primary dark:text-dark-primary tabular-nums shrink-0 mt-0.5 sm:mt-0">
                    {String(idx + 1).padStart(2, '0')}
                  </span>

                  {editingTopicId === topic.id ? (
                    <div className="flex items-center gap-2 flex-1 min-w-0">
                      <input
                        type="text"
                        value={editingTopicTitle}
                        onChange={(e) => setEditingTopicTitle(e.target.value)}
                        className="flex-1 min-w-0 rounded-sm border border-light-primary bg-light-surface px-2.5 py-1.5 font-body text-body-md text-light-on-surface focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (editingTopicTitle.trim()) {
                            setTopics((prev) =>
                              prev.map((t) => (t.id === topic.id ? { ...t, title: editingTopicTitle.trim() } : t))
                            );
                          }
                          setEditingTopicId(null);
                        }}
                        className="min-h-[38px] font-label text-label-md text-light-primary px-2.5 py-1 shrink-0"
                      >
                        Save
                      </button>
                    </div>
                  ) : (
                    <span className="font-body text-body-md text-light-on-surface dark:text-dark-on-surface line-clamp-2 sm:truncate">
                      {topic.title}
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-end gap-1 shrink-0 pl-7 sm:pl-0">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveTopic(idx, idx - 1)}
                    aria-label={`Move topic ${idx + 1} up`}
                    className="inline-flex items-center justify-center w-9 h-9 text-light-on-surface-variant hover:text-light-on-surface rounded-full hover:bg-light-surface-container disabled:opacity-30"
                  >
                    <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                      arrow_upward
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={idx === topics.length - 1}
                    onClick={() => moveTopic(idx, idx + 1)}
                    aria-label={`Move topic ${idx + 1} down`}
                    className="inline-flex items-center justify-center w-9 h-9 text-light-on-surface-variant hover:text-light-on-surface rounded-full hover:bg-light-surface-container disabled:opacity-30"
                  >
                    <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                      arrow_downward
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingTopicId(topic.id);
                      setEditingTopicTitle(topic.title);
                    }}
                    aria-label={`Edit topic ${idx + 1}`}
                    className="inline-flex items-center justify-center w-9 h-9 text-light-on-surface-variant hover:text-light-on-surface rounded-full hover:bg-light-surface-container"
                  >
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                      edit
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setTopics((prev) =>
                        prev.filter((t) => t.id !== topic.id).map((t, i) => ({ ...t, order: i + 1 }))
                      )
                    }
                    aria-label={`Remove topic ${idx + 1}`}
                    className="inline-flex items-center justify-center w-9 h-9 text-light-on-surface-variant hover:text-light-error rounded-full hover:bg-light-surface-container"
                  >
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                      delete_outline
                    </span>
                  </button>
                </div>
              </li>
            ))}
          </ol>
          )}
        </section>

        {/* Bottom Action Row (fixed bar on mobile, static row on md+) */}
        <div className="fixed bottom-0 inset-x-0 z-30 bg-light-surface-container-lowest dark:bg-dark-surface-container-low border-t border-light-outline-variant dark:border-dark-outline-variant px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:static md:bg-transparent md:dark:bg-transparent md:border-t-0 md:px-0 md:pt-4 md:pb-0 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={onCancel}
            className="hidden md:inline-flex rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-5 py-2.5 font-label text-label-lg hover:bg-light-surface-container-low"
          >
            Cancel
          </button>

          <button
            type="button"
            onClick={handleConfirm}
            className="w-full md:w-auto inline-flex items-center justify-center gap-2 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-6 py-3 md:py-2.5 font-label text-label-lg transition-colors duration-state-change ease-state-change hover:bg-light-primary-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary focus-visible:ring-offset-2 focus-visible:ring-offset-light-surface"
          >
            <span>Confirm outline &amp; start learning</span>
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              arrow_forward
            </span>
          </button>
        </div>
      </main>
    </div>
  );
}
