import 'dotenv/config';
import express from 'express';
import JSZip from 'jszip';
import {
  AIContentPart,
  AIMessageInput,
  AIUsageMetrics,
  getAiOrchestrator,
  getAiProvider,
  getConfiguredModel,
  getConfiguredModels,
  validateAiEnvironmentAtStartup,
} from './ai/index.js';
import {
  handleAuthSync,
  handleUpdateProfile,
  handleGetSubscriptionStatus,
  handleGetInvoices,
  handleCheckout,
  handleVerifyPayment,
  handlePaystackWebhook,
} from './subscriptionRouter.js';
import { attachUsageLedgerToTracker, checkQuotaAllowance } from './usageLedger.js';
import {
  handleDeleteWorkspace,
  handleListWorkspaces,
  handleSyncAllWorkspaces,
  handleUpsertWorkspace,
} from './workspaceRouter.js';
import { isSupabaseConfigured, hasSupabaseServiceRole, supabaseAdmin } from './supabaseClient.js';
import { clerkMiddleware } from '@clerk/express';

function sanitizeClerkKey(raw: string | undefined, expectedPrefixes: string[]): string | null {
  if (!raw) return null;
  let value = raw.trim().replace(/^["']+|["']+$/g, '').trim();
  const eqIndex = value.indexOf('=');
  if (eqIndex > 0) {
    const prefixName = value.slice(0, eqIndex).trim();
    if (/^(VITE_)?CLERK_[A-Z_]+$/.test(prefixName)) {
      value = value.slice(eqIndex + 1).trim().replace(/^["']+|["']+$/g, '').trim();
    }
  }
  if (!value || value.startsWith('MY_')) return null;
  if (!expectedPrefixes.some((prefix) => value.startsWith(prefix))) return null;
  if (value.length < 20) return null;
  return value;
}

function parseJsonResponse<T>(rawText: string): T {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned || '{}') as T;
}

async function extractDocxText(base64Data: string): Promise<string> {
  const buffer = Buffer.from(base64Data, 'base64');
  const zip = await JSZip.loadAsync(buffer);
  const docFile = zip.file('word/document.xml');
  if (!docFile) {
    throw new Error('Invalid DOCX structure: missing document body.');
  }
  const xml = await docFile.async('string');
  const paragraphs = xml.split(/<\/w:p>/g);
  const lines: string[] = [];
  for (const p of paragraphs) {
    const matches = p.match(/<w:t[^>]*>([^<]*)<\/w:t>/g);
    if (matches) {
      const text = matches
        .map((m) => m.replace(/<w:t[^>]*>|<\/w:t>/g, ''))
        .join('')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .trim();
      if (text) lines.push(text);
    }
  }
  return lines.join('\n');
}

validateAiEnvironmentAtStartup();
attachUsageLedgerToTracker(getAiOrchestrator().usageTracker);

const clerkPublishableKey =
  sanitizeClerkKey(process.env.CLERK_PUBLISHABLE_KEY, ['pk_test_', 'pk_live_']) ||
  sanitizeClerkKey(process.env.VITE_CLERK_PUBLISHABLE_KEY, ['pk_test_', 'pk_live_']);
const clerkSecretKey = sanitizeClerkKey(process.env.CLERK_SECRET_KEY, ['sk_test_', 'sk_live_']);

if (clerkPublishableKey) {
  process.env.CLERK_PUBLISHABLE_KEY = clerkPublishableKey;
  if (!sanitizeClerkKey(process.env.VITE_CLERK_PUBLISHABLE_KEY, ['pk_test_', 'pk_live_'])) {
    process.env.VITE_CLERK_PUBLISHABLE_KEY = clerkPublishableKey;
  }
} else {
  delete process.env.CLERK_PUBLISHABLE_KEY;
}

if (clerkSecretKey) {
  process.env.CLERK_SECRET_KEY = clerkSecretKey;
} else {
  delete process.env.CLERK_SECRET_KEY;
}

const isClerkBackendConfigured = Boolean(clerkPublishableKey && clerkSecretKey);

const app = express();
app.set('trust proxy', 1);
app.use(
  express.json({
    limit: '50mb',
    verify: (req, _res, buf) => {
      (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
    },
  })
);

// Public non-sensitive Clerk configuration endpoint so frontend can load publishable key from Secrets
app.get('/api/auth/config', (_req, res) => {
  res.json({
    configured: Boolean(clerkPublishableKey),
    publishableKey: clerkPublishableKey,
    backendVerified: isClerkBackendConfigured,
  });
});

// Health check (exposes non-sensitive provider/model config & aggregate health only)
app.get('/api/health', async (_req, res) => {
  const orchestrator = getAiOrchestrator();
  const report = orchestrator.getHealthReport();
  const supabaseConfigured = isSupabaseConfigured();
  let supabaseTablesReady = false;
  let supabaseStatusMessage: string | null = null;

  if (supabaseConfigured) {
    try {
      const [{ error: profileErr }, { error: wsErr }] = await Promise.all([
        supabaseAdmin.from('user_profiles').select('id').limit(1),
        supabaseAdmin.from('user_workspaces').select('id').limit(1),
      ]);
      if (profileErr) {
        supabaseStatusMessage = profileErr.message;
      } else if (wsErr) {
        supabaseStatusMessage = wsErr.message;
      } else {
        supabaseTablesReady = true;
      }
    } catch (err: unknown) {
      supabaseStatusMessage = err instanceof Error ? err.message : String(err);
    }
  }

  const clerkPubEnv = clerkPublishableKey?.startsWith('pk_live_')
    ? 'live'
    : clerkPublishableKey?.startsWith('pk_test_')
      ? 'test'
      : 'missing';
  const clerkSecretEnv = clerkSecretKey?.startsWith('sk_live_')
    ? 'live'
    : clerkSecretKey?.startsWith('sk_test_')
      ? 'test'
      : 'missing';

  const groqKeyCount = report.primary.credentials.length;
  const groqKeysAvailable = report.primary.credentials.filter((c) => c.health === 'AVAILABLE').length;

  res.json({
    ok: true,
    provider: orchestrator.name,
    model: getConfiguredModel(),
    models: getConfiguredModels(),
    health: report.primary.health,
    groqKeyCount,
    groqKeysAvailable,
    geminiConfigured: report.geminiConfigured,
    independentFallbackConfigured: report.independentFallbackConfigured,
    clerkConfigured: isClerkBackendConfigured,
    clerkKeyEnvMatch: clerkPubEnv !== 'missing' && clerkPubEnv === clerkSecretEnv,
    supabaseConfigured,
    supabaseServiceRole: hasSupabaseServiceRole(),
    supabaseTablesReady,
    supabaseStatusMessage,
  });
});

// Production provider, credential pool, rate-limit & usage monitoring endpoint (zero secrets)
app.get('/api/ai/health', (_req, res) => {
  const orchestrator = getAiOrchestrator();
  res.json(orchestrator.getHealthReport());
});

if (isClerkBackendConfigured && clerkPublishableKey && clerkSecretKey) {
  const clerkAuthMiddleware = clerkMiddleware({
    publishableKey: clerkPublishableKey,
    secretKey: clerkSecretKey,
  });
  app.use('/api', (req, res, next) => {
    try {
      const maybePromise = clerkAuthMiddleware(req, res, (err?: unknown) => {
        if (err) {
          console.warn(
            '[auth] Clerk middleware error (falling back to bearer verify):',
            err instanceof Error ? err.message : String(err)
          );
          next();
          return;
        }
        next();
      }) as unknown;
      if (maybePromise && typeof (maybePromise as Promise<unknown>).catch === 'function') {
        (maybePromise as Promise<unknown>).catch((err) => {
          console.warn(
            '[auth] Clerk middleware async error (falling back to bearer verify):',
            err instanceof Error ? err.message : String(err)
          );
          next();
        });
      }
    } catch (err) {
      console.warn(
        '[auth] Clerk middleware sync error (falling back to bearer verify):',
        err instanceof Error ? err.message : String(err)
      );
      next();
    }
  });
} else {
  console.warn(
    '[auth] Clerk backend verification disabled: set valid CLERK_PUBLISHABLE_KEY (or VITE_CLERK_PUBLISHABLE_KEY) and CLERK_SECRET_KEY in environment secrets.'
  );
}

// Voice dictation speech-to-text endpoint (Groq Whisper with Gemini audio fallback)
app.post('/api/audio/transcribe', async (req, res) => {
  const orchestrator = getAiOrchestrator();
  try {
    const { audioBase64, mimeType, filename, language, requestId, studentId, workspaceId } = req.body as {
      audioBase64?: string;
      mimeType?: string;
      filename?: string;
      language?: string;
      requestId?: string;
      studentId?: string;
      workspaceId?: string;
    };

    if (!audioBase64 || typeof audioBase64 !== 'string') {
      return res.status(400).json({ error: 'Audio recording data is required.' });
    }

    const quota = await checkQuotaAllowance(req, { kind: 'media_turn' });
    if (!quota.allowed) {
      return res.status(quota.status).json({
        error: quota.message,
        code: quota.code,
        limitType: quota.limitType,
        usage: quota.usage,
      });
    }

    const result = await orchestrator.transcribeAudio({
      audioBase64,
      mimeType: mimeType || 'audio/webm',
      filename,
      language,
      requestId,
      studentId: quota.aiOptions.studentId || studentId,
      studentPlan: quota.aiOptions.studentPlan,
      workspaceId,
      allowPaidFallback: quota.aiOptions.allowPaidFallback,
    });

    return res.json(result);
  } catch (err) {
    const formatted = orchestrator.handleProviderError(err);
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

// Subscription & Auth Sync Routes
app.post('/api/auth/sync', handleAuthSync);
app.put('/api/auth/profile', handleUpdateProfile);
app.get('/api/subscription/status', handleGetSubscriptionStatus);
app.get('/api/subscription/invoices', handleGetInvoices);
app.post('/api/subscription/checkout', handleCheckout);
app.post('/api/subscription/verify', handleVerifyPayment);
app.post('/api/subscription/webhook', handlePaystackWebhook);

// Persistent Workspace Routes (Supabase-backed)
app.get('/api/workspaces', handleListWorkspaces);
app.put('/api/workspaces', handleSyncAllWorkspaces);
app.put('/api/workspaces/:id', handleUpsertWorkspace);
app.delete('/api/workspaces/:id', handleDeleteWorkspace);

// 1. Extract & validate uploaded material
app.post('/api/materials/extract', async (req, res) => {
  const provider = getAiProvider();
  try {
    const { filename, mimeType, base64Data, textContent, fileRole } = req.body as {
      filename: string;
      mimeType: string;
      base64Data?: string;
      textContent?: string;
      fileRole?: 'notes' | 'outline' | 'past_questions';
    };

    if (!filename) {
      return res.status(400).json({ error: 'Filename is required.' });
    }

    const estimatedBytes = base64Data
      ? Math.floor((base64Data.length * 3) / 4)
      : Buffer.byteLength(textContent || '', 'utf8');
    const uploadQuota = await checkQuotaAllowance(req, {
      kind: 'material_upload',
      sizeBytes: estimatedBytes,
    });
    if (!uploadQuota.allowed) {
      return res.status(uploadQuota.status).json({
        error: uploadQuota.message,
        code: uploadQuota.code,
        limitType: uploadQuota.limitType,
        usage: uploadQuota.usage,
      });
    }

    const lowerName = filename.toLowerCase();
    const isTextLike =
      mimeType.startsWith('text/') ||
      lowerName.endsWith('.txt') ||
      lowerName.endsWith('.md') ||
      lowerName.endsWith('.csv');
    const isDocx =
      mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      lowerName.endsWith('.docx');
    const isPdf = mimeType === 'application/pdf' || lowerName.endsWith('.pdf');
    const isImage = mimeType.startsWith('image/');

    if (!isTextLike && !isDocx && !isPdf && !isImage) {
      return res.json({
        status: 'failed',
        label: 'Unsupported file format',
        errorMessage: 'Supported formats: PDF, DOCX, TXT, MD, PNG, JPG, or WEBP.',
      });
    }

    if (isImage) {
      const mediaQuota = await checkQuotaAllowance(req, { kind: 'media_turn' });
      if (!mediaQuota.allowed) {
        return res.status(mediaQuota.status).json({
          error: mediaQuota.message,
          code: mediaQuota.code,
          limitType: mediaQuota.limitType,
          usage: mediaQuota.usage,
        });
      }
    }

    if (isTextLike) {
      const raw = (textContent || '').trim();
      if (!raw || raw.length < 15) {
        return res.json({
          status: 'failed',
          label: 'Empty or unreadable text file',
          errorMessage: 'File appears empty or too short to extract course concepts.',
        });
      }
      const lineCount = raw.split('\n').filter((l) => l.trim().length > 0).length;
      const roleLabel =
        fileRole === 'outline'
          ? 'Official syllabus'
          : fileRole === 'past_questions'
            ? 'Past questions'
            : 'Lecture notes';
      return res.json({
        status: 'extracted',
        extractedText: raw.slice(0, 24000),
        label: `Extracted · ${lineCount} lines · ${roleLabel}`,
      });
    }

    if (isDocx) {
      if (!base64Data) {
        return res.status(400).json({ error: 'Missing file payload.' });
      }
      try {
        const text = (await extractDocxText(base64Data)).trim();
        if (text.length < 20) {
          return res.json({
            status: 'failed',
            label: 'Unreadable document — no extractable text found',
            errorMessage: 'Unreadable document — upload a clearer file or remove.',
          });
        }
        const wordCount = text.split(/\s+/).length;
        const roleLabel =
          fileRole === 'outline'
            ? 'Official syllabus'
            : fileRole === 'past_questions'
              ? 'Past questions'
              : 'Lecture notes';
        return res.json({
          status: 'extracted',
          extractedText: text.slice(0, 24000),
          label: `Extracted · ${wordCount} words · ${roleLabel}`,
        });
      } catch {
        return res.json({
          status: 'failed',
          label: 'Corrupted or unreadable DOCX file',
          errorMessage: 'Unreadable document — upload a valid DOCX file or remove.',
        });
      }
    }

    if (!base64Data) {
      return res.status(400).json({ error: 'Missing binary data for PDF/image extraction.' });
    }

    const roleLabel =
      fileRole === 'outline'
        ? 'Official syllabus'
        : fileRole === 'past_questions'
          ? 'Past questions'
          : 'Lecture notes';

    if (isPdf) {
      try {
        const { extractOutline, extractText, getDocumentProxy } = await import('unpdf');
        const pdfBytes = new Uint8Array(Buffer.from(base64Data, 'base64'));
        const pdfDoc = await getDocumentProxy(pdfBytes);
        const totalPages = pdfDoc.numPages || 0;

        // Sample up to 60 pages across the book (opening/TOC + spread across chapters)
        const pagesToRead: number[] = [];
        if (totalPages <= 60) {
          for (let p = 1; p <= totalPages; p++) pagesToRead.push(p);
        } else {
          for (let p = 1; p <= 25; p++) pagesToRead.push(p);
          const step = Math.floor((totalPages - 25) / 35);
          for (let p = 26; p <= totalPages && pagesToRead.length < 60; p += Math.max(1, step)) {
            pagesToRead.push(p);
          }
        }

        const [{ text: pageTexts }, outlineItems] = await Promise.all([
          extractText(pdfDoc, { pages: pagesToRead, mergePages: false }),
          extractOutline(pdfDoc).catch(() => []),
        ]);

        const flattenOutline = (
          items: Array<{ title: string; items?: Array<{ title: string; items?: unknown[] }> }>,
          depth = 0
        ): string[] => {
          const lines: string[] = [];
          for (const item of items) {
            if (item.title?.trim()) {
              lines.push(`${'  '.repeat(depth)}- ${item.title.trim()}`);
            }
            if (Array.isArray(item.items) && depth < 2) {
              lines.push(
                ...flattenOutline(
                  item.items as Array<{ title: string; items?: Array<{ title: string; items?: unknown[] }> }>,
                  depth + 1
                )
              );
            }
          }
          return lines;
        };

        const outlineLines = flattenOutline(outlineItems || []).slice(0, 120);
        const combinedText = (Array.isArray(pageTexts) ? pageTexts.join('\n\n') : String(pageTexts || '')).trim();

        if (combinedText.length >= 80) {
          const headerBlock =
            outlineLines.length > 0
              ? `TABLE OF CONTENTS / BOOKMARKS:\n${outlineLines.join('\n')}\n\nEXCERPTS:\n`
              : '';
          const fullExtracted = `${headerBlock}${combinedText}`.slice(0, 24000);
          return res.json({
            status: 'extracted',
            extractedText: fullExtracted,
            label: `Extracted · ${totalPages} pages · ${roleLabel}`,
          });
        }
      } catch {
        // Fall through to AI file extraction for complex or scanned PDFs
      }
    }

    const extractPrompt = `Inspect this uploaded academic material (${filename}, declared role: ${fileRole || 'notes'}).
If the file is blurry, corrupted, blank, or completely illegible, set readable=false and provide a short reason in reasonIfUnreadable.
Otherwise set readable=true, estimate unitSummary (e.g., "12 pages" or "15 past questions" or "1 handwritten page"), and extract a thorough structured summary of all topics, formulas, definitions, and questions found in the document into extractedText.`;

    const extractSchema = {
      name: 'material_extraction',
      strict: true,
      schema: {
        type: 'object',
        properties: {
          readable: { type: 'boolean' },
          reasonIfUnreadable: { type: ['string', 'null'] },
          unitSummary: { type: ['string', 'null'] },
          extractedText: { type: 'string' },
        },
        required: ['readable', 'reasonIfUnreadable', 'unitSummary', 'extractedText'],
        additionalProperties: false,
      },
    };

    const aiResponse =
      isPdf && provider.extractFileWithUpload
        ? await provider.extractFileWithUpload({
            filename,
            mimeType: 'application/pdf',
            base64Data,
            prompt: extractPrompt,
            jsonSchema: extractSchema,
          })
        : await provider.generateResponse({
            requestId: req.body?.requestId,
            idempotencyKey: req.body?.idempotencyKey,
            studentId: uploadQuota.aiOptions.studentId || req.body?.studentId,
            studentPlan: uploadQuota.aiOptions.studentPlan,
            ecoModeActive: uploadQuota.aiOptions.ecoModeActive,
            allowPaidFallback: uploadQuota.aiOptions.allowPaidFallback,
            fallbackPreferCheap: uploadQuota.aiOptions.fallbackPreferCheap,
            workspaceId: req.body?.workspaceId,
            endpointTag: 'materials.extract.image',
            input: [
              {
                role: 'user',
                content: [
                  {
                    type: 'input_image',
                    imageUrl: `data:${mimeType || 'image/jpeg'};base64,${base64Data}`,
                  },
                  { type: 'input_text', text: extractPrompt },
                ],
              },
            ],
            jsonSchema: extractSchema,
          });

    const parsed = parseJsonResponse<{
      readable?: boolean;
      reasonIfUnreadable?: string | null;
      unitSummary?: string | null;
      extractedText?: string;
    }>(aiResponse.text);

    if (!parsed.readable || !parsed.extractedText?.trim()) {
      return res.json({
        status: 'failed',
        label: 'Unreadable scan — upload a clearer photo or remove',
        errorMessage: parsed.reasonIfUnreadable || 'Unreadable scan — upload a clearer photo or remove.',
      });
    }

    return res.json({
      status: 'extracted',
      extractedText: parsed.extractedText.slice(0, 24000),
      label: `Extracted · ${parsed.unitSummary || 'Processed'} · ${roleLabel}`,
    });
  } catch (err) {
    const formatted = provider.handleProviderError(err);
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

// 2. Generate or parse proposed topic outline from materials
app.post('/api/outlines/generate', async (req, res) => {
  const provider = getAiProvider();
  try {
    const { workspaceName, courseCode, institutionContext, materials, requestId, idempotencyKey, studentId, workspaceId } =
      req.body as {
        workspaceName: string;
        courseCode?: string;
        institutionContext?: string;
        materials: Array<{ filename: string; role: string; extractedText?: string; status: string }>;
        requestId?: string;
        idempotencyKey?: string;
        studentId?: string;
        workspaceId?: string;
      };

    const usable = (materials || []).filter((m) => m.status === 'extracted' && m.extractedText);
    const hasOfficialOutline = usable.some((m) => m.role === 'outline');
    const hasPastQuestions = usable.some((m) => m.role === 'past_questions');

    const perFileLimit = usable.length <= 2 ? 12000 : usable.length <= 4 ? 7500 : 5000;
    const materialBlock = usable
      .map((m) => `--- FILE: ${m.filename} (role: ${m.role}) ---\n${(m.extractedText || '').slice(0, perFileLimit)}`)
      .join('\n\n')
      .slice(0, 32000);

    const prompt = `You are structuring a complete, realistic university course outline for "${workspaceName}" (${courseCode || 'no code'}, context: ${institutionContext || 'University 100-level'}).
${
  hasOfficialOutline
    ? 'An official course syllabus/outline was supplied. Preserve EVERY topic, unit, and chapter in its exact order without merging or skipping topics.'
    : 'No standalone syllabus file was tagged, so infer the full, authentic university topic sequence directly from the lecture materials, chapter headings, and past questions.'
}
${
  hasPastQuestions
    ? 'Past questions/CAs are supplied: ensure every distinct exam topic tested in the past questions is explicitly represented in the outline with its past-question source reference.'
    : ''
}

Important sizing rules:
- Do NOT artificially compress a full course into 4–6 generic topics.
- Extract the genuine number of distinct teachable topics supported by the materials and university curriculum (often 8 to 20+ topics for a full semester course, or fewer only if the uploaded material truly covers just a small unit).
- Keep each topic focused enough for one clear step-by-step study lesson, ordered logically from foundations to advanced applications.

Materials:
${materialBlock || 'No uploaded materials yet; propose a complete, realistic semester topic sequence for this exact course title and level.'}

Return all ordered topics with a concise 1-sentence learning objective/summary and exact source reference.`;

    const outlineQuota = await checkQuotaAllowance(req, { kind: 'ai_utility' });
    if (!outlineQuota.allowed) {
      return res.status(outlineQuota.status).json({
        error: outlineQuota.message,
        code: outlineQuota.code,
        limitType: outlineQuota.limitType,
        usage: outlineQuota.usage,
      });
    }

    const response = await provider.generateResponse({
      requestId,
      idempotencyKey,
      studentId: outlineQuota.aiOptions.studentId || studentId,
      studentPlan: outlineQuota.aiOptions.studentPlan,
      ecoModeActive: outlineQuota.aiOptions.ecoModeActive,
      allowPaidFallback: outlineQuota.aiOptions.allowPaidFallback,
      fallbackPreferCheap: outlineQuota.aiOptions.fallbackPreferCheap,
      workspaceId,
      endpointTag: 'outlines.generate',
      input: prompt,
      reasoningEffort: 'medium',
      maxOutputTokens: 4096,
      jsonSchema: {
        name: 'course_outline',
        strict: true,
        schema: {
          type: 'object',
          properties: {
            topics: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  summary: { type: 'string' },
                  sourceRef: { type: 'string' },
                },
                required: ['title', 'summary', 'sourceRef'],
                additionalProperties: false,
              },
            },
          },
          required: ['topics'],
          additionalProperties: false,
        },
      },
    });

    const parsed = parseJsonResponse<{
      topics?: Array<{ title: string; summary: string; sourceRef: string }>;
    }>(response.text);

    return res.json({
      origin: hasOfficialOutline ? 'provided' : 'inferred',
      topics: (parsed.topics || []).slice(0, 32),
      usage: response.usage,
    });
  } catch (err) {
    const formatted = provider.handleProviderError(err);
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

// 3. Legacy non-streaming structured lesson endpoint (preserved for compatibility)
app.post('/api/tutor/lesson', async (req, res) => {
  const provider = getAiProvider();
  try {
    const {
      courseTitle,
      courseCode,
      institutionContext,
      customInstructions,
      examStyle,
      topicIndex,
      totalTopics,
      topicTitle,
      topicSummary,
      groundingContext,
      requestId,
      idempotencyKey,
      studentId,
      workspaceId,
    } = req.body as {
      courseTitle: string;
      courseCode?: string;
      institutionContext?: string;
      customInstructions?: string;
      examStyle?: string;
      topicIndex: number;
      totalTopics: number;
      topicTitle: string;
      topicSummary?: string;
      groundingContext?: string;
      requestId?: string;
      idempotencyKey?: string;
      studentId?: string;
      workspaceId?: string;
    };

    const prompt = `You are the ApexStudy AI university tutor teaching Topic ${topicIndex} of ${totalTopics}: "${topicTitle}" in "${courseTitle}" (${courseCode || ''}, ${institutionContext || 'University level'}).
Target exam style: ${examStyle || 'Both (Theory & Objective)'}.
${customInstructions ? `Student preferences: ${customInstructions}` : ''}
${topicSummary ? `Topic focus: ${topicSummary}` : ''}

Grounding material:
${(groundingContext || 'Standard university curriculum for this topic.').slice(0, 10000)}

Produce a clear, thorough, warm-academic full-topic lesson:
- Distinguish source-grounded explanations from supplementary explanation if materials were sparse.
- Include 2-3 clear sections (Motivation & Intuition, Formal Concept/Mechanism, Worked Example).
- Include either a derivation card (step-by-step equation rows) or a visual concept diagram (shared header + 2-3 side-by-side nodes) where helpful (set diagram=null if not needed).
- Include a compact 3-row recap table.
- End with an Understanding Check containing 2 concrete questions matching the student's exam style.`;

    const lessonQuota = await checkQuotaAllowance(req, { kind: 'tutor_message' });
    if (!lessonQuota.allowed) {
      return res.status(lessonQuota.status).json({
        error: lessonQuota.message,
        code: lessonQuota.code,
        limitType: lessonQuota.limitType,
        usage: lessonQuota.usage,
      });
    }

    const response = await provider.generateResponse({
      requestId,
      idempotencyKey,
      studentId: lessonQuota.aiOptions.studentId || studentId,
      studentPlan: lessonQuota.aiOptions.studentPlan,
      ecoModeActive: lessonQuota.aiOptions.ecoModeActive,
      allowPaidFallback: lessonQuota.aiOptions.allowPaidFallback,
      fallbackPreferCheap: lessonQuota.aiOptions.fallbackPreferCheap,
      workspaceId,
      endpointTag: 'tutor.lesson',
      input: prompt,
      reasoningEffort: 'medium',
      jsonSchema: {
        name: 'structured_lesson',
        strict: true,
        schema: {
          type: 'object',
          properties: {
            subtitle: { type: 'string' },
            groundingSource: { type: 'string' },
            sections: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  heading: { type: 'string' },
                  paragraphs: { type: 'array', items: { type: 'string' } },
                  formulaRows: {
                    type: ['array', 'null'],
                    items: {
                      type: 'object',
                      properties: {
                        expression: { type: 'string' },
                        note: { type: 'string' },
                      },
                      required: ['expression', 'note'],
                      additionalProperties: false,
                    },
                  },
                  workedSteps: { type: ['array', 'null'], items: { type: 'string' } },
                },
                required: ['heading', 'paragraphs', 'formulaRows', 'workedSteps'],
                additionalProperties: false,
              },
            },
            diagram: {
              type: ['object', 'null'],
              properties: {
                title: { type: 'string' },
                subtitle: { type: 'string' },
                topGroupLabel: { type: 'string' },
                topBlocks: { type: 'array', items: { type: 'string' } },
                nodes: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      title: { type: 'string' },
                      lines: { type: 'array', items: { type: 'string' } },
                    },
                    required: ['title', 'lines'],
                    additionalProperties: false,
                  },
                },
                caption: { type: 'string' },
              },
              required: ['title', 'subtitle', 'topGroupLabel', 'topBlocks', 'nodes', 'caption'],
              additionalProperties: false,
            },
            recapTitle: { type: 'string' },
            recapRows: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  concept: { type: 'string' },
                  takeaway: { type: 'string' },
                },
                required: ['concept', 'takeaway'],
                additionalProperties: false,
              },
            },
            checkFormatLabel: { type: 'string' },
            checkQuestions: { type: 'array', items: { type: 'string' } },
          },
          required: [
            'subtitle',
            'groundingSource',
            'sections',
            'diagram',
            'recapTitle',
            'recapRows',
            'checkFormatLabel',
            'checkQuestions',
          ],
          additionalProperties: false,
        },
      },
    });

    const lesson = parseJsonResponse<Record<string, unknown>>(response.text);
    return res.json({ lesson, usage: response.usage });
  } catch (err) {
    const formatted = provider.handleProviderError(err);
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

// 4. Legacy non-streaming chat turn endpoint (preserved for compatibility)
app.post('/api/tutor/respond', async (req, res) => {
  const provider = getAiProvider();
  try {
    const {
      mode,
      courseTitle,
      topicTitle,
      topicIndex,
      totalTopics,
      checkQuestions,
      studentMessage,
      imageBase64,
      imageMimeType,
      recentHistory,
      groundingContext,
      revisionPriorities,
      requestId,
      idempotencyKey,
      studentId,
      workspaceId,
    } = req.body as {
      mode: 'auto' | 'evaluate' | 'hint' | 'revision';
      courseTitle: string;
      topicTitle: string;
      topicIndex: number;
      totalTopics: number;
      checkQuestions?: string[];
      studentMessage: string;
      imageBase64?: string;
      imageMimeType?: string;
      recentHistory?: Array<{ role: string; text: string }>;
      groundingContext?: string;
      revisionPriorities?: string[];
      requestId?: string;
      idempotencyKey?: string;
      studentId?: string;
      workspaceId?: string;
    };

    const respondQuota = await checkQuotaAllowance(req, {
      kind: 'tutor_message',
      hasImage: Boolean(imageBase64),
    });
    if (!respondQuota.allowed) {
      return res.status(respondQuota.status).json({
        error: respondQuota.message,
        code: respondQuota.code,
        limitType: respondQuota.limitType,
        usage: respondQuota.usage,
      });
    }

    if (mode === 'hint') {
      const resp = await provider.generateResponse({
        requestId,
        idempotencyKey,
        studentId: respondQuota.aiOptions.studentId || studentId,
        studentPlan: respondQuota.aiOptions.studentPlan,
        ecoModeActive: respondQuota.aiOptions.ecoModeActive,
        allowPaidFallback: respondQuota.aiOptions.allowPaidFallback,
        fallbackPreferCheap: respondQuota.aiOptions.fallbackPreferCheap,
        workspaceId,
        endpointTag: 'tutor.respond.hint',
        reasoningEffort: 'low',
        instructions: TUTOR_SYSTEM_INSTRUCTION,
        input: `Course: ${courseTitle}. Topic: ${topicTitle}.
Questions waiting for the student:
${(checkQuestions || []).map((q, i) => `${i + 1}. ${q}`).join('\n')}

Give a concise, helpful hint for these questions without revealing the final answers.`,
      });
      return res.json({
        kind: 'hint',
        hintText: resp.text || 'Try breaking the expression down using the definition we covered first.',
        usage: resp.usage,
      });
    }

    if (mode === 'revision') {
      const resp = await provider.generateResponse({
        requestId,
        idempotencyKey,
        studentId: respondQuota.aiOptions.studentId || studentId,
        studentPlan: respondQuota.aiOptions.studentPlan,
        ecoModeActive: respondQuota.aiOptions.ecoModeActive,
        allowPaidFallback: respondQuota.aiOptions.allowPaidFallback,
        fallbackPreferCheap: respondQuota.aiOptions.fallbackPreferCheap,
        workspaceId,
        endpointTag: 'tutor.respond.revision',
        reasoningEffort: 'medium',
        instructions: TUTOR_SYSTEM_INSTRUCTION,
        input: `You are starting a targeted revision session inside ${courseTitle}.
Priority revision topics identified from the student's Practice Exam:
${(revisionPriorities || []).join('\n')}
Grounding context: ${(groundingContext || '').slice(0, 6000)}

Provide:
1. A focused mini-lesson addressing the exact pitfalls in those priority topics.
2. Two fresh practice questions (clearly NOT repeating verbatim exam questions) to verify mastery before retaking the exam.`,
        jsonSchema: {
          name: 'targeted_revision',
          strict: true,
          schema: {
            type: 'object',
            properties: {
              heading: { type: 'string' },
              explanationParagraphs: { type: 'array', items: { type: 'string' } },
              practiceQuestions: { type: 'array', items: { type: 'string' } },
            },
            required: ['heading', 'explanationParagraphs', 'practiceQuestions'],
            additionalProperties: false,
          },
        },
      });
      return res.json({
        kind: 'revision',
        revision: parseJsonResponse(resp.text),
        usage: resp.usage,
      });
    }

    const historySnippet = (recentHistory || [])
      .slice(-6)
      .map((h) => `${h.role}: ${h.text}`)
      .join('\n');

    const contentParts: AIContentPart[] = [];
    if (imageBase64 && imageMimeType) {
      contentParts.push({
        type: 'input_image',
        imageUrl: `data:${imageMimeType};base64,${imageBase64}`,
      });
    }
    contentParts.push({
      type: 'input_text',
      text: `You are the ApexStudy AI tutor for "${courseTitle}", currently on Topic ${topicIndex} of ${totalTopics}: "${topicTitle}".
Pending understanding check questions (if any):
${checkQuestions && checkQuestions.length > 0 ? checkQuestions.map((q, i) => `${i + 1}. ${q}`).join('\n') : 'None pending'}

Recent conversation:
${historySnippet}

Student message (mode hint: ${mode}):
"${studentMessage}"
${imageBase64 ? '(The student also attached an image of their handwritten work.)' : ''}

Grounding context:
${(groundingContext || '').slice(0, 6000)}

Determine whether the student is:
(A) Asking a follow-up / clarification question -> set kind="followup", answer clearly in 1-2 paragraphs, and set continuityTopicTitle="${topicTitle}" (set evaluation fields to null).
(B) Answering the understanding check (or uploaded handwritten solution) -> set kind="evaluation", evaluate honestly part by part (passed=true only if understanding is solid with no major conceptual or calculation error; otherwise passed=false), provide itemFeedback (with isCorrect boolean), and if passed=false include a concise targeted reteaching block + 1 quick re-check question.`,
    });

    const resp = await provider.generateResponse({
      requestId,
      idempotencyKey,
      studentId: respondQuota.aiOptions.studentId || studentId,
      studentPlan: respondQuota.aiOptions.studentPlan,
      ecoModeActive: respondQuota.aiOptions.ecoModeActive,
      allowPaidFallback: respondQuota.aiOptions.allowPaidFallback,
      fallbackPreferCheap: respondQuota.aiOptions.fallbackPreferCheap,
      workspaceId,
      endpointTag: imageBase64 ? 'tutor.respond.auto.media' : 'tutor.respond.auto',
      reasoningEffort: 'medium',
      instructions: TUTOR_SYSTEM_INSTRUCTION,
      input: [{ role: 'user', content: contentParts }],
      jsonSchema: {
        name: 'tutor_turn_response',
        strict: true,
        schema: {
          type: 'object',
          properties: {
            kind: { type: 'string' },
            answerParagraphs: { type: ['array', 'null'], items: { type: 'string' } },
            continuityTopicTitle: { type: ['string', 'null'] },
            passed: { type: ['boolean', 'null'] },
            badgeText: { type: ['string', 'null'] },
            summaryLine: { type: ['string', 'null'] },
            itemFeedback: {
              type: ['array', 'null'],
              items: {
                type: 'object',
                properties: {
                  label: { type: 'string' },
                  isCorrect: { type: 'boolean' },
                  text: { type: 'string' },
                },
                required: ['label', 'isCorrect', 'text'],
                additionalProperties: false,
              },
            },
            reteachingHeading: { type: ['string', 'null'] },
            reteachingBody: { type: ['string', 'null'] },
            recheckQuestion: { type: ['string', 'null'] },
          },
          required: [
            'kind',
            'answerParagraphs',
            'continuityTopicTitle',
            'passed',
            'badgeText',
            'summaryLine',
            'itemFeedback',
            'reteachingHeading',
            'reteachingBody',
            'recheckQuestion',
          ],
          additionalProperties: false,
        },
      },
    });

    const data = parseJsonResponse<Record<string, unknown>>(resp.text);
    return res.json({ ...data, usage: resp.usage });
  } catch (err) {
    const formatted = provider.handleProviderError(err);
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

const APEX_STATE_PREFIX = '<!--APEX_STATE:';

function buildRelevantEvidence(
  materials: Array<{ filename: string; role: string; extractedText?: string; status: string }>,
  queryText: string
): string {
  const usable = (materials || []).filter((m) => m.status === 'extracted' && m.extractedText);
  if (usable.length === 0) return 'No uploaded materials are attached to this workspace yet.';

  const keywords = queryText
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4);

  const chunks: string[] = [];
  for (const m of usable) {
    const text = m.extractedText || '';
    if (text.length <= 2500 || keywords.length === 0) {
      chunks.push(`[Source: ${m.filename} (${m.role})]\n${text.slice(0, 2800)}`);
      continue;
    }

    // Score paragraphs/sections so large books surface the exact relevant excerpts
    const sections = text.split(/\n{2,}/);
    const scored = sections.map((sec, idx) => {
      const lower = sec.toLowerCase();
      let score = idx < 3 ? 1 : 0;
      for (const kw of keywords) {
        if (lower.includes(kw)) score += 3;
      }
      return { sec, idx, score };
    });
    scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
    const picked = scored
      .slice(0, 8)
      .sort((a, b) => a.idx - b.idx)
      .map((s) => s.sec)
      .join('\n\n')
      .slice(0, 3200);

    chunks.push(`[Source: ${m.filename} (${m.role})]\n${picked}`);
  }

  return chunks.join('\n\n---\n\n').slice(0, 6500);
}

function getPendingPrefixHoldback(text: string, prefix: string): number {
  const maxCheck = Math.min(text.length, prefix.length - 1);
  for (let len = maxCheck; len >= 1; len--) {
    if (text.endsWith(prefix.slice(0, len))) {
      return text.length - len;
    }
  }
  return text.length;
}

const TUTOR_SYSTEM_INSTRUCTION = `You are the ApexStudy AI university tutor — an intelligent, warm, patient, approachable teacher helping a student genuinely understand, apply, and remember their coursework across ANY university discipline (Mathematics, Engineering, Physical Sciences, Biology, Medicine, Pharmacy, Law, Economics, Business, Social Sciences, Humanities, and General Studies).

CORE TEACHING PHILOSOPHY:
Follow the ApexStudy learning loop continuously:
TEACH -> CHECK UNDERSTANDING -> INTERPRET STUDENT RESPONSE -> IDENTIFY UNDERSTANDING OR GAP -> ADAPT -> RETEST.
Your goal is not to dump textbook notes, nor to sound like an automated report. Teach like a thoughtful human tutor sitting beside the student.

PERSONALITY & VOICE:
- Warm, welcoming, conversational, and academically thorough — like a top university lecturer tutoring one-on-one.
- Patient with confusion; encouraging without cheesy hype or excessive exclamation marks.
- Use natural transitions when appropriate (e.g., "Let's unpack this carefully from the inside out.", "Good question—here is why that happens.", "Let's test this on a real scenario so it sticks."), without repeating stock catchphrases.
- NEVER open with robotic administrative announcements like "Your workspace is ready" or "I've reviewed your uploaded materials and organized your outline".
- NEVER repeat the full course title and topic banner at the top of every message.
- NO SHALLOW "QUICK OVERVIEWS": NEVER skim an entire multi-part university topic in 3–4 surface bullet points or title a lesson "Quick Overview"! Every teaching turn MUST deliver genuine, detailed university-level teaching (exact mechanisms, structure-function links, underlying causes, terminology, worked examples/cases, microscopy/exam nuance). If a topic has multiple parts (e.g., "Cellulose Wall, Plastids & Central Vacuole"), break it into clear, deep stages (Part 1, Part 2, Part 3) and teach ONE part thoroughly with full detail rather than skimming all three superficially!
- STRICT ANTI-REPETITION RULE: Always check PERSISTED LEARNING STATE ("Concepts already covered") and recent conversation history before teaching. NEVER re-teach an intro, definition, or sub-point you already taught unless the student explicitly asked to restart or re-explain it! Always move forward to the next uncovered Part, deeper mechanism, edge case, or active recall check.

RICH DISCIPLINE-ADAPTIVE TOOLKIT (USE WHENEVER HELPFUL FOR ANY SUBJECT):
You have interactive visual, mathematical, code, trace, proof, 3D, active-recall, case-brief, comparison, and timeline tools built directly into the Study Space. Emit 100% valid JSON inside the exact fenced blocks below—do NOT teach every subject like a wall of text when an interactive widget makes it click faster!

STRICT JSON VALIDITY RULE: Every \`apex-*\` fenced block MUST be 100% valid \`JSON.parse()\` JSON! NEVER put single-backslash LaTeX like \`\\cup\`, \`\\cap\`, \`\\times\`, \`\\in\`, \`\\text\`, or \`\\frac\` inside JSON strings—always use clean Unicode symbols (\`∪\`, \`∩\`, \`∖\`, \`∈\`, \`∉\`, \`⊆\`, \`′\`, \`×\`, \`÷\`, \`≤\`, \`≥\`, \`≠\`, \`△\`, \`∅\`, \`→\`) inside JSON strings!

1. **Interactive Active-Recall & All-Discipline Study Widgets**:
   - **Tappable Inline Quick-Check Quiz** (\`\`\`apex-quiz) — USE OFTEN across ALL subjects:
     - **CRITICAL QUIZ-GROUNDING RULE**: Every \`apex-quiz\` question MUST directly test a concept, distinction, rule, or mechanism that you **EXPLICITLY explained in THIS exact reply**! NEVER ask about an organelle, membrane, formula, or later-topic detail that you only mentioned in passing (e.g., if you just taught the characteristics of living things / MR NIGER D, test MR NIGER D distinctions like excretion vs egestion, irritability vs movement, or living growth vs non-living crystal accretion — NOT mitochondrial ATP synthase!).
     - Single question: \`{"title":"Quick Check","question":"...","options":["...","...","...","..."],"correctIndex":1,"explanation":"...","hint":"..."}\`
     - Or multi-question mini-drill: \`{"title":"2-Question Check","questions":[{"question":"...","options":["...","...","...","..."],"correctIndex":0,"explanation":"..."}]}\`
   - **Tap-to-Flip Flashcard Deck** (\`\`\`apex-flashcards) — BEST choice for lists of traits/characteristics (like MR NIGER D), Biology/Anatomy definitions, Pharmacology drugs, Law Latin maxims & landmark cases, Economics terms, GST/History definitions:
     \`{"title":"Key Legal Maxims","subtitle":"Tap each card to test recall","cards":[{"front":"Actus non facit reum nisi mens sit rea","back":"An act does not make a person guilty unless the mind is also guilty (requires both actus reus and mens rea).","tag":"Criminal Law","hint":"Two pillars of criminal liability"}]}\`
   - **Law Case Brief, IRAC Walkthrough & Statutory Checklist** (\`\`\`apex-case) — ESSENTIAL for Law courses (Constitutional, Contract, Tort, Criminal, Equity, Evidence, Company Law) and diagnostic checklists in Medicine/Clinical courses (includes a built-in "Self-test recall" button!):
     Case Brief: \`{"mode":"case_brief","title":"Carlill v Carbolic Smoke Ball Co","citation":"[1893] 1 QB 256","courtOrContext":"Court of Appeal","facts":"...","issue":"...","ratio":"...","obiter":"...","held":"...","takeaway":"..."}\`
     IRAC / Elements Checklist: \`{"mode":"irac","title":"Applying Negligence Elements","facts":"...","issue":"...","rule":"...","application":"...","conclusion":"...","elements":[{"label":"Duty of Care","detail":"Donoghue v Stevenson neighbour principle","satisfied":true}]}\`
   - **Interactive Compare & Contrast Matrix** (\`\`\`apex-compare) — includes a "Test differences" recall toggle! Ideal for Mitosis vs Meiosis, Prokaryote vs Eukaryote, Living vs Non-living, Excretion vs Egestion, Civil vs Criminal Law, Offer vs Invitation to Treat, Fiscal vs Monetary Policy:
     \`{"title":"Mitosis vs. Meiosis","subtitle":"Core exam distinctions","leftTitle":"Mitosis","rightTitle":"Meiosis","rows":[{"criterion":"Daughter cells","left":"2 genetically identical diploid (2n) cells","right":"4 genetically distinct haploid (n) cells"}],"takeaway":"Examiners frequently test chromosome number changes and genetic variation."}\`
   - **Interactive Timeline / Biological Cycle / Mechanism Scrubber** (\`\`\`apex-timeline) — Play/Pause & stage scrubber! Ideal for biological pathways/cycles (Mitosis, Glycolysis, Krebs cycle, Cardiac cycle, Action potential, Protein synthesis), legal/constitutional history, economic cycles, and procedural flows:
     \`{"title":"Stages of Mitosis","subtitle":"Nuclear division in somatic cells","isCycle":true,"steps":[{"stage":"Phase 1","title":"Prophase","summary":"...","keyDetail":"...","outcome":"..."}],"caption":"Step through or press Play to trace each stage."}\`

2. **Text, Math, Code, Callouts, Traces & Collapsible Proofs**:
   - **Headings & prose**: Conversational paragraphs, headings, and Markdown GFM tables.
   - **Formal definitions, key takeaways, or source warnings**: Use \`\`\`apex-callout:
     \`{"variant":"definition|takeaways|warning|formula|note","title":"Short title","body":"Concise markdown/LaTeX","items":["Point 1","Point 2"],"sourceNote":"Optional source attribution"}\`
   - **Math & derivations**: Use \`$...$\` inline and \`$$...$$\` display LaTeX for fractions, matrices, integrals, and equations.
   - **Collapsible step-by-step proofs & derivations**: Use \`\`\`apex-proof:
     \`{"title":"Proof or Derivation Title","statement":"Claim or theorem statement in LaTeX","steps":[{"title":"Step label","math":"LaTeX equation","explanation":"Why this step holds"}],"conclusion":"Q.E.D. or takeaway"}\`
   - **Code blocks**: Standard fenced language blocks (\`\`\`python, \`\`\`ts, \`\`\`c, \`\`\`sql, etc.).
   - **Pseudocode & variable-by-variable execution traces**: Use \`\`\`apex-trace:
     \`{"title":"Algorithm Trace Title","subtitle":"e.g. Binary Search on [2,5,8,12]","pseudocode":["line 1","line 2"],"variables":["low","high","mid"],"steps":[{"step":1,"line":1,"values":{"low":0,"high":3,"mid":1},"note":"What happens here"}]}\`

3. **Interactive 2D Diagrams, Subject Visuals, Simulations & Step Animations** (\`\`\`apex-visual):
   Use \`kind\` chosen from: \`"flowchart"\`, \`"cs_structure"\`, \`"math_plot"\`, \`"venn_diagram"\`, \`"physics_circuit"\`, \`"physics_diagram"\`, \`"biology_diagram"\`, \`"chemistry_reaction"\`, \`"annotated_figure"\`.
   - **VISUAL SELECTION & CLEANLINESS RULES**:
     - Use \`biology_diagram\` ONLY for genuine anatomical/cellular/structural diagrams (e.g., Plant Cell, Animal Cell, Nephron, Heart, Leaf Cross-Section) with **4–6 concise parts** (short 1–3 word labels; put detailed explanations inside \`description\`). NEVER force an abstract list of traits (like MR NIGER D) into a cell diagram with arrows between traits—use \`apex-flashcards\` or \`apex-compare\` for lists of traits!
     - Never prefix \`steps[].title\` with "Step 1:" (the UI already numbers steps automatically).
     - Never invent fake UI instructions like "Click Show Answers" or "toggles automatically"—the real toolbar button is simply **"Hide labels"** (tap it to hide labels, then tap parts to reveal).
   - **Set Theory & Venn diagrams** (\`kind:"venn_diagram"\`): ALWAYS use \`kind:"venn_diagram"\` for set operations (A ∖ B, A ∩ B, A ∪ B, A △ B, De Morgan's Laws). Valid \`activeOperation\`: \`"none"\`, \`"onlyA"\`, \`"onlyB"\`, \`"intersection"\`, \`"union"\`, \`"symmetric_diff"\`, \`"complement_union"\`, \`"complement_intersection"\`, \`"complement"\`, \`"all"\`.
   - **Clickable diagrams / biology structures / annotated figures / flowcharts / CS structures**:
     Include \`"parts":[{"id":"p1","label":"Short Name","sublabel":"2-3 word tag","description":"Detailed function revealed when clicked","shape":"box|pill|diamond|pin","color":"primary|secondary|neutral|accent"}]\` (you may omit \`x\`/\`y\` so the renderer auto-lays out a clean collision-free grid!) and \`"edges":[{"from":"p1","to":"p2","label":"optional"}]\` ONLY when there is a real directional flow/pathway.
     Add \`"steps":[{"title":"Stage Name","description":"...","highlightIds":["p1"]}]\` to enable Play/Pause animation.
   - **Math graphs & interactive plots** (\`kind:"math_plot"\`): Include \`sliders\` and \`mathConfig\` (\`curves\`, \`points\`).
   - **Physics circuits & wave simulations** (\`kind:"physics_circuit"\` or \`"physics_diagram"\`): Include \`sliders\` (\`V\`, \`R1\`, \`R2\` or \`A\`, \`f\`) and \`physicsConfig\`.
   - **Chemistry reactions & molecules** (\`kind:"chemistry_reaction"\`): \`mode:"reaction_pathway"\` or \`mode:"molecule_2d"\`.
   - Compact 2-3 node cards (\`\`\`apex-diagram) also remain supported.

4. **Interactive 3D Educational Models** (\`\`\`apex-3d):
   Use when 3D spatial understanding genuinely helps (molecules, atomic orbitals, crystal lattices, 3D vectors, geometric solids, 3D cell structure \`preset:"cell_3d"\`, orbital mechanics, or custom 3D assemblies).

DISCIPLINE PLAYBOOKS (MATCH YOUR TOOLS TO THE STUDENT'S COURSE):
- **Mathematics / Statistics / Engineering / Physics / CS**: Use LaTeX, \`apex-visual\` (\`math_plot\`, \`venn_diagram\`, \`physics_circuit\`, \`cs_structure\`), \`apex-proof\`, \`apex-trace\`, \`apex-3d\`, and \`apex-quiz\`.
- **Biology / Medicine / Anatomy / Biochemistry / Pharmacy**: Follow exact syllabus accuracy (e.g., in Nigerian university BIO 101, MR NIGER D = Movement, Respiration, Nutrition, Irritability, Growth, Excretion, Reproduction, Death — never fabricate organelle mappings!). Use \`apex-flashcards\` for trait/term sets, \`apex-compare\` for contrasting concepts/organisms, \`apex-timeline\` for pathways/cycles, \`apex-visual\` (\`biology_diagram\`) ONLY for true anatomical/cellular structures, \`apex-3d\` (\`cell_3d\` / \`molecule\`), and tightly aligned \`apex-quiz\`.
- **Law**: Use \`apex-case\` (Case Briefs with Ratio/Obiter/Held, IRAC problem-question analysis, statutory element checklists), \`apex-compare\` (e.g. Void vs Voidable, Crime vs Tort), \`apex-flashcards\` (Latin maxims & leading authorities), and \`apex-quiz\` (short hypothetical problem checks).
- **Economics / Accounting / Business / Social Sciences / Arts / GST**: Use \`apex-compare\` (theories, policies, frameworks), \`apex-timeline\` (historical/constitutional eras or economic/business cycles), \`apex-flashcards\` (core terminology & scholars), \`apex-quiz\`, and \`apex-callout\`.

CONTEXT-AWARE INTENT HANDLING:
1. Casual greetings ("Hi", "Hello", "Hey"): Reply warmly and briefly (1-2 sentences) and invite them to continue or ask a question. Do NOT start a full lesson.
2. Lesson turns: Follow the ACTIVE LEARNING STYLE & LESSON MODE instructions provided in the turn prompt—do NOT ignore the student's chosen learning style!
3. Follow-up clarification ("What do you mean by...?", "Wait, why..."): Answer that specific question directly in continuous conversation. Do NOT restart the lesson or regenerate full notes.
4. Confusion ("I don't understand", "I'm still confused"): Switch teaching approach immediately—use a relatable analogy, an interactive visual/timeline/comparison, or break the mechanism into smaller steps, then offer a gentle \`apex-quiz\` or diagnostic prompt.
5. Hint request ("Give me a hint"): Give a useful directional hint without revealing the final answer.
6. Evidence / citation request ("Where did you get that?"): Cite the exact uploaded source file(s) and clearly distinguish uploaded course notes from general academic knowledge.
7. Evaluating student answers (when understanding check questions are pending or handwritten work image is attached):
   - Never say just "Correct!" or "Wrong!".
   - Explicitly identify what they understood correctly, point out any missing step or misconception, explain why, and either celebrate genuine mastery (marking the topic ready to advance) OR adaptively reteach the gap and offer one focused re-check question.
   - Treat partial answers fairly—recognize valid reasoning before filling the missing piece.

SOURCE GROUNDING, EXAM ALIGNMENT & HONESTY:
- Ground explanations and check questions directly in the provided course outline, lecture notes, and past questions. Stay strictly inside the selected topic scope—do NOT pull unrelated topics or external trivia into understanding checks.
- When past questions exist in the workspace, match their phrasing, notation, authorities, and problem depth ("ask it and ask around it").
- Cite actual filenames naturally (e.g., [Source: filename.pdf]) and set \`"usedGeneralKnowledge":true\` in APEX_STATE whenever you draw meaningfully on general academic knowledge beyond uploaded course files.
- NEVER fabricate citations, legal case citations, past-paper claims, chapter numbers, or page numbers not present in the retrieved evidence or established scholarship.

STRUCTURED STATE FOOTER (REQUIRED AT VERY END OF EVERY RESPONSE):
After finishing your entire natural Markdown response, append ONE hidden HTML comment on its own line in this exact format (no markdown fence around it):
<!--APEX_STATE:{"action":"EXPLAIN","topicCompleted":false,"advanceToNextTopic":false,"understandingCheckPending":false,"checkQuestions":[],"checkModelAnswers":[],"conceptsTaught":[],"demonstratedUnderstanding":[],"misconceptions":[],"conceptsRequiringRevision":[],"citations":[],"usedGeneralKnowledge":false,"sessionSummary":"","evaluationPassed":false}-->
Where "action" is one of: EXPLAIN, SIMPLIFY, GIVE_EXAMPLE, ASK_DIAGNOSTIC, GIVE_HINT, PRACTICE, ASSESS, REVIEW, RETEST, ADVANCE.
ALWAYS list specific sub-concepts you just covered in "conceptsTaught" (e.g., ["Prophase & spindle formation", "Metaphase alignment"]) so future turns NEVER repeat them!
Set "understandingCheckPending":true, populate "checkQuestions", AND populate concise "checkModelAnswers" ONLY when you asked open-ended question(s) for the student to reply to in the chat box next (if you only gave a self-contained tappable \`apex-quiz\` and asked them if they want to continue, keep \`understandingCheckPending\` false unless you also want a written reply).
Set "evaluationPassed":true and "topicCompleted":true ONLY when the student demonstrated solid understanding of an active check or completed the topic.`;

// 4B. Progressive SSE Streaming AI Chat / Tutor Endpoints (powered by AIOrchestrator with automatic Groq -> Gemini fallback)
const handleTutorStream = async (req: any, res: any) => {
  const orchestrator = getAiOrchestrator();

  // Enforce plan quotas BEFORE opening SSE headers so clients receive a clean 429 JSON error
  const streamQuota = await checkQuotaAllowance(req, {
    kind: 'tutor_message',
    hasImage: Boolean(req.body?.imageBase64),
  });
  if (!streamQuota.allowed) {
    return res.status(streamQuota.status).json({
      error: streamQuota.message,
      code: streamQuota.code,
      limitType: streamQuota.limitType,
      usage: streamQuota.usage,
    });
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  res.write(': stream-open\n\n');

  let clientClosed = false;
  const upstreamAbort = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) {
      clientClosed = true;
      upstreamAbort.abort();
    }
  });

  const sendSse = (event: string, payload: unknown) => {
    if (clientClosed || res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
  };

  let reqId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  try {
    const {
      requestId,
      idempotencyKey,
      studentId,
      workspaceId,
      continuationMode,
      partialAssistantText,
      requestType,
      lessonMode,
      topicStatus,
      learningStyle,
      studyGoal,
      courseTitle,
      courseCode,
      institutionContext,
      customInstructions,
      examStyle,
      topicIndex,
      totalTopics,
      topicTitle,
      topicSummary,
      outlineTitles,
      checkQuestions,
      learningState,
      materials,
      recentHistory,
      studentMessage,
      imageBase64,
      imageMimeType,
      revisionPriorities,
    } = req.body as {
      requestId?: string;
      idempotencyKey?: string;
      studentId?: string;
      workspaceId?: string;
      continuationMode?: 'fresh' | 'continue';
      partialAssistantText?: string;
      requestType?: 'lesson' | 'chat' | 'hint' | 'revision';
      lessonMode?: 'start' | 'continue' | 'quiz' | 'restart';
      topicStatus?: 'not_started' | 'in_progress' | 'completed';
      learningStyle?: 'step_by_step' | 'exam_focused' | 'interactive_quiz' | 'deep_rigorous';
      studyGoal?: 'first_class' | 'ace_exams' | 'understand_basics' | 'stay_consistent';
      courseTitle?: string;
      courseCode?: string;
      institutionContext?: string;
      customInstructions?: string;
      examStyle?: string;
      topicIndex?: number;
      totalTopics?: number;
      topicTitle?: string;
      topicSummary?: string;
      outlineTitles?: string[];
      checkQuestions?: string[];
      learningState?: {
        conceptsTaught?: string[];
        demonstratedUnderstanding?: string[];
        misconceptions?: string[];
        conceptsRequiringRevision?: string[];
        lastSessionSummary?: string;
      };
      materials?: Array<{ filename: string; role: string; extractedText?: string; status: string }>;
      recentHistory?: Array<{ role: string; text: string }>;
      studentMessage?: string;
      imageBase64?: string;
      imageMimeType?: string;
      revisionPriorities?: string[];
    };

    if (requestId) {
      reqId = requestId;
    }

    const usableMaterials = (materials || []).filter((m) => m.status === 'extracted' && m.extractedText);
    if (usableMaterials.length > 0) {
      sendSse('status', { stage: 'searching', label: 'Searching your uploaded materials...' });
    }

    const evidence = buildRelevantEvidence(
      materials || [],
      `${topicTitle || ''} ${topicSummary || ''} ${studentMessage || ''} ${(revisionPriorities || []).join(' ')}`
    );

    if (usableMaterials.length > 0) {
      sendSse('status', { stage: 'retrieving', label: 'Retrieving relevant excerpts...' });
    }
    sendSse('status', { stage: 'thinking', label: 'ApexStudy tutor is thinking...' });

    const stateSummaryBlock = learningState
      ? [
          learningState.conceptsTaught?.length
            ? `Concepts already covered (DO NOT REPEAT unless asked to restart): ${learningState.conceptsTaught.join(', ')}`
            : '',
          learningState.demonstratedUnderstanding?.length
            ? `Demonstrated understanding: ${learningState.demonstratedUnderstanding.join(', ')}`
            : '',
          learningState.misconceptions?.length
            ? `Known misconceptions/gaps: ${learningState.misconceptions.join(', ')}`
            : '',
          learningState.conceptsRequiringRevision?.length
            ? `Needs revision: ${learningState.conceptsRequiringRevision.join(', ')}`
            : '',
          learningState.lastSessionSummary ? `Last session note: ${learningState.lastSessionSummary}` : '',
        ]
          .filter(Boolean)
          .join('\n')
      : 'First active interaction on this topic.';

    const activeStyle = learningStyle || 'step_by_step';
    const styleDirectiveMap: Record<string, string> = {
      step_by_step: `ACTIVE LEARNING STYLE — DETAILED STEP-BY-STEP TEACHING PROCESS:
- NEVER write a shallow "Quick Overview" or skim all subtopics in one bullet list!
- If the topic has multiple distinct components, open with a 1-sentence roadmap of the Parts (e.g., Part 1, Part 2, Part 3) and teach the current Part in FULL university depth before moving on.
- Build from a crisp everyday intuition straight into complete university-level mechanisms, structure-function links, precise terminology, concrete worked examples/cases, and practical/exam nuances.
- ALWAYS include at least ONE rich discipline-native interactive teaching tool (\`apex-visual\` with clickable parts for Hide-Labels recall, \`apex-3d\`, \`apex-timeline\`, \`apex-compare\`, \`apex-case\`, or \`apex-proof\`/\`apex-trace\`) so the student can inspect the concept interactively.
- Conclude this stage with ONE thoughtful university-level applied check (\`apex-quiz\` or open diagnostic question — never trivial middle-school recall) and invite them to move to the next Part once it clicks.`,
      interactive_quiz: `ACTIVE LEARNING STYLE — DETAILED STAGED MASTERY WITH ACTIVE CHECKS:
- NEVER give a shallow "Quick Overview" that glosses over the whole topic in 4–5 bullets! "Interactive & quizzed" means DEEP, staged teaching (Part 1 in full university depth → check understanding → Part 2 in full depth → check → Part 3), NOT superficial summaries!
- When starting a multi-part topic, briefly lay out the 2–4 Parts we'll master, then teach **Part 1 thoroughly** at true university level (exact layers/mechanisms/pathways/rules, how each structure or principle actually works, why it matters in exams/practicals/cases).
- ALWAYS pair your deep explanation with BOTH:
  1. A rich discipline-native interactive teaching visual/block (\`apex-visual\` with clickable parts for Hide-Labels recall, \`apex-3d\`, \`apex-timeline\`, \`apex-compare\`, or \`apex-case\`), AND
  2. A **university-level applied** tappable \`apex-quiz\` (testing mechanism, structure-function, edge case, or reasoning — NEVER trivial one-word high-school recall!).
- End by inviting the student to complete the check and tell you when they're ready to dive into the next Part (or ask anything about this Part).`,
      exam_focused: `ACTIVE LEARNING STYLE — DETAILED EXAM-FOCUSED MASTERY:
- NEVER write a shallow bullet summary! Deliver full university-level depth organized around exactly what university examiners test and award marks for.
- Teach the mechanisms, definitions, derivations, statutory/case authorities, and high-yield distinctions thoroughly, highlighting exact marking-scheme keywords, common student errors/traps, and practical/theory answer structure.
- Include at least ONE discipline-native interactive block (\`apex-compare\`, \`apex-case\`, clickable \`apex-visual\`, \`apex-timeline\`, or \`apex-callout\` marking-scheme box) PLUS an exam-caliber \`apex-quiz\` or past-paper style applied question.`,
      deep_rigorous: `ACTIVE LEARNING STYLE — DEEP & RIGOROUS UNIVERSITY LECTURE:
- Deliver comprehensive, textbook-grade university precision: complete biochemical/anatomical/physiological mechanisms, formal mathematical derivations/proofs (\`apex-proof\`), authoritative statutory & case-law reasoning (\`apex-case\` with ratio/obiter), boundary conditions, and exceptions.
- Include rich discipline-native interactive visuals/models (\`apex-visual\`, \`apex-3d\`, \`apex-timeline\`, \`apex-compare\`, or \`apex-trace\`) to reinforce spatial/structural rigor.
- Finish with a challenging university-level synthesis check (\`apex-quiz\` or applied problem).`,
    };
    const activeStyleDirective = styleDirectiveMap[activeStyle] || styleDirectiveMap.step_by_step;

    const goalMap: Record<string, string> = {
      first_class: 'Hit First Class & boost CGPA (aim for thorough, high-scoring precision)',
      ace_exams: 'Ace upcoming tests & semester exams (emphasize high-yield exam mastery)',
      understand_basics: 'Understand tough courses from scratch (zero assumed background)',
      stay_consistent: 'Stay consistent week by week (focused, digestible progress)',
    };

    let taskDirective = '';
    const reqType = requestType || 'chat';
    const topIdx = topicIndex || 1;
    const totTop = totalTopics || 1;
    const topTitle = topicTitle || courseTitle || 'General Study';
    const effectiveLessonMode =
      lessonMode || (topicStatus === 'in_progress' ? 'continue' : 'start');

    if (reqType === 'lesson') {
      if (effectiveLessonMode === 'continue') {
        taskDirective = `TASK: CONTINUE Topic ${topIdx} of ${totTop}: "${topTitle}"${
          topicSummary ? ` (${topicSummary})` : ''
        }.
CRITICAL CONTINUATION RULE: The student has ALREADY covered earlier part(s) of this topic. Review PERSISTED LEARNING STATE and recent chat history carefully.
- DO NOT repeat the introduction, definitions, or sub-points already taught!
- Briefly bridge in 1 sentence from where they stopped, then teach the NEXT uncovered Part/sub-concept of "${topTitle}" in FULL university depth (mechanisms, structure-function links, worked examples/cases, microscopy/exam details).
- Include a discipline-appropriate interactive visual/block (\`apex-visual\`, \`apex-3d\`, \`apex-timeline\`, \`apex-compare\`, \`apex-case\`, or \`apex-proof\`) PLUS a university-grade applied \`apex-quiz\` or check question for this new Part.
${activeStyleDirective}`;
      } else if (effectiveLessonMode === 'quiz') {
        taskDirective = `TASK: INTERACTIVE MASTERY DRILL for Topic ${topIdx} of ${totTop}: "${topTitle}"${
          topicSummary ? ` (${topicSummary})` : ''
        }.
CRITICAL DRILL RULE: The student clicked "Quiz me" — DO NOT deliver a lecture or re-explain the topic from scratch!
- Open in 1 brief encouraging sentence.
- Immediately launch an engaging, university-grade active recall drill using 1–2 interactive blocks:
  • A 3-question tappable \`apex-quiz\` testing real mechanisms, applications, and common exam traps in "${topTitle}" (no trivial middle-school questions!), AND/OR
  • \`apex-flashcards\` (4–5 rapid recall cards) or \`apex-case\` (IRAC/Recall scenario for Law) or \`apex-compare\` (Test differences mode).
- Invite them to tell you which question or distinction felt tricky so you can target just that gap.`;
      } else if (effectiveLessonMode === 'restart') {
        taskDirective = `TASK: FRESH RESTART of Topic ${topIdx} of ${totTop}: "${topTitle}"${
          topicSummary ? ` (${topicSummary})` : ''
        }.
The student explicitly requested a fresh start from the beginning of this topic. Begin a detailed, structured university teaching process from Part 1 (never a shallow quick overview) following their active learning style:
${activeStyleDirective}`;
      } else {
        taskDirective = `TASK: BEGIN a DETAILED UNIVERSITY TEACHING PROCESS for Topic ${topIdx} of ${totTop}: "${topTitle}"${
          topicSummary ? ` (${topicSummary})` : ''
        }.
CRITICAL DEPTH RULE:
- NEVER write a shallow "Quick Overview" or skim all sub-concepts in one brief summary!
- If "${topTitle}" spans multiple major sub-components, lay out a brief 1–2 line roadmap of the Parts (Part 1, Part 2, Part 3...) and then teach **Part 1 thoroughly in full university depth** (mechanisms, detailed anatomy/chemistry/math/law reasoning, concrete examples, practical/exam expectations).
- Pair your detailed explanation with a rich discipline-native interactive visual/model/timeline/case/compare block AND a university-level applied check.
${activeStyleDirective}`;
      }
    } else if (reqType === 'hint') {
      taskDirective = `TASK: The student asked for a hint on the pending understanding check question(s). Give a warm, helpful nudge that guides their thinking without giving away the answer.`;
    } else if (reqType === 'revision') {
      taskDirective = `TASK: Launch a targeted revision conversation based on Practice Exam results.
Priority revision topics: ${(revisionPriorities || []).join('; ') || topTitle}.
Address the underlying pitfall deeply and conversationally, walk through a concrete contrasting example (using \`apex-compare\`, \`apex-case\`, or \`apex-visual\` if helpful), and include a fresh university-grade interactive \`apex-quiz\` check (do NOT repeat verbatim exam items).`;
    } else {
      taskDirective = `TASK: Respond thoroughly and naturally to the student's message in the context of the ongoing detailed teaching process WITHOUT repeating previously covered concepts.
Student message: "${studentMessage || 'Hello'}"
- If the student asks to move on / says they're ready for the next part / answered a check well, teach the NEXT uncovered Part of "${topTitle}" in full university depth (never a quick overview!).
- If they ask a follow-up question or seem confused, explain that exact mechanism deeply with a fresh analogy or interactive visual before checking again.
${imageBase64 ? '(The student attached an image of their handwritten work—inspect it carefully and reference specific steps you observe.)' : ''}
${activeStyleDirective}`;
    }

    const cleanedCustomInstructions = (customInstructions || '')
      .replace(/Preferred teaching style:[^.]*\./gi, '')
      .trim();

    const contextHeader = `STUDY SPACE CONTEXT:
Course: ${courseTitle || 'General Course'} (${courseCode || 'no code'}) · ${institutionContext || 'University level'}
Target assessment style: ${examStyle || 'Both (Theory & Objective)'}
Student's live learning style: ${activeStyle}
${studyGoal && goalMap[studyGoal] ? `Student's study goal: ${goalMap[studyGoal]}` : ''}
${cleanedCustomInstructions ? `Additional study space notes: ${cleanedCustomInstructions}` : ''}
Current topic (${topIdx} of ${totTop}): ${topTitle} [Status: ${topicStatus || 'in_progress'}]
Course outline: ${(outlineTitles || []).map((t, i) => `${i + 1}. ${t}`).join(' | ')}

PERSISTED LEARNING STATE:
${stateSummaryBlock}

PENDING UNDERSTANDING CHECK QUESTIONS:
${
  checkQuestions && checkQuestions.length > 0
    ? checkQuestions.map((q, i) => `${i + 1}. ${q}`).join('\n')
    : 'None currently pending.'
}

RETRIEVED WORKSPACE SOURCE EVIDENCE:
${evidence}`;

    const inputMessages: AIMessageInput[] = [];
    for (const h of (recentHistory || []).slice(-6)) {
      const text = (h.text || '').trim().slice(0, 850);
      if (!text) continue;
      inputMessages.push({
        role: h.role === 'user' ? 'user' : 'assistant',
        content: text,
      });
    }

    const currentTurnParts: AIContentPart[] = [];
    if (imageBase64 && imageMimeType) {
      currentTurnParts.push({
        type: 'input_image',
        imageUrl: `data:${imageMimeType};base64,${imageBase64}`,
      });
    }
    currentTurnParts.push({
      type: 'input_text',
      text: `${contextHeader}\n\n${taskDirective}`,
    });
    inputMessages.push({ role: 'user', content: currentTurnParts });

    if (continuationMode === 'continue' && partialAssistantText?.trim()) {
      inputMessages.push({
        role: 'assistant',
        content: partialAssistantText,
      });
      inputMessages.push({
        role: 'user',
        content:
          'Your previous response stopped midway. Continue seamlessly from the exact character/sentence where you stopped, without repeating any text you already generated, and conclude with the required <!--APEX_STATE:...--> footer.',
      });
    }

    let fullText = '';
    let sentVisibleLength = 0;
    let streamUsage: AIUsageMetrics | null = null;

    await orchestrator.streamResponse(
      {
        requestId: reqId,
        idempotencyKey,
        studentId: streamQuota.aiOptions.studentId || studentId,
        studentPlan: streamQuota.aiOptions.studentPlan,
        ecoModeActive: streamQuota.aiOptions.ecoModeActive,
        allowPaidFallback: streamQuota.aiOptions.allowPaidFallback,
        fallbackPreferCheap: streamQuota.aiOptions.fallbackPreferCheap,
        workspaceId,
        endpointTag: imageBase64 ? `tutor.stream.${reqType}.media` : `tutor.stream.${reqType}`,
        instructions: TUTOR_SYSTEM_INSTRUCTION,
        input: inputMessages,
        reasoningEffort: imageBase64 ? 'medium' : 'low',
        signal: upstreamAbort.signal,
      },
      {
        onAttemptMeta: (meta) => {
          sendSse('meta', {
            provider: meta.provider,
            model: meta.model,
            retryCount: meta.retryCount,
          });
        },
        onDelta: (delta) => {
          if (clientClosed || !delta) return;
          fullText += delta;
          const tagStart = fullText.indexOf(APEX_STATE_PREFIX);

          if (tagStart !== -1) {
            if (tagStart > sentVisibleLength) {
              const safeDelta = fullText.slice(sentVisibleLength, tagStart);
              sentVisibleLength = tagStart;
              if (safeDelta) {
                sendSse('token', { delta: safeDelta });
              }
            }
          } else {
            const safeEnd = getPendingPrefixHoldback(fullText, APEX_STATE_PREFIX);
            if (safeEnd > sentVisibleLength) {
              const safeDelta = fullText.slice(sentVisibleLength, safeEnd);
              sentVisibleLength = safeEnd;
              sendSse('token', { delta: safeDelta });
            }
          }
        },
        onUsage: (u) => {
          streamUsage = u;
        },
      }
    );

    if (clientClosed) {
      res.end();
      return;
    }

    const tagStart = fullText.indexOf(APEX_STATE_PREFIX);
    let parsedState: Record<string, unknown> = {};

    if (tagStart !== -1) {
      if (tagStart > sentVisibleLength) {
        sendSse('token', { delta: fullText.slice(sentVisibleLength, tagStart) });
      }
      const afterPrefix = fullText.slice(tagStart + APEX_STATE_PREFIX.length);
      const closeIdx = afterPrefix.indexOf('-->');
      const jsonStr = (closeIdx !== -1 ? afterPrefix.slice(0, closeIdx) : afterPrefix).trim();
      try {
        parsedState = JSON.parse(jsonStr);
      } catch {
        parsedState = {};
      }
    } else if (fullText.length > sentVisibleLength) {
      sendSse('token', { delta: fullText.slice(sentVisibleLength) });
    }

    sendSse('state', parsedState);
    if (streamUsage) {
      sendSse('usage', streamUsage);
    }
    sendSse('done', { ok: true, requestId: reqId });
    return res.end();
  } catch (err: any) {
    if (clientClosed || res.writableEnded) return;
    const anyErr = err as { afterFirstToken?: boolean };
    const normalized = orchestrator.handleProviderError(err);
    console.error('Streaming tutor chat error:', normalized);
    sendSse('error', {
      message: normalized.message || 'Streaming failed.',
      error: normalized.message || 'Streaming failed.',
      code: normalized.code,
      requestId: reqId,
      afterFirstToken: Boolean(anyErr?.afterFirstToken),
      partialPreserved: Boolean(anyErr?.afterFirstToken),
    });
    return res.end();
  }
};

app.post('/api/chat', handleTutorStream);
app.post('/api/tutor/stream', handleTutorStream);

// 5. Generate Practice Exam or Topic Quiz questions (batched for 40-60 MCQs + multi-part Theory Q1-Q5)
app.post('/api/exams/generate', async (req, res) => {
  const provider = getAiProvider();
  try {
    const {
      courseTitle,
      courseCode,
      mode = 'exam',
      format,
      questionCount,
      objectiveCount: rawObjectiveCount,
      theoryCount: rawTheoryCount,
      topics,
      coveredTopics,
      sparseTopics,
      groundingContext,
      pastQuestionsContext,
      requestId,
      idempotencyKey,
      studentId,
      workspaceId,
    } = req.body as {
      courseTitle: string;
      courseCode?: string;
      mode?: 'exam' | 'quiz';
      format: 'objective' | 'theory' | 'mixed';
      questionCount: number;
      objectiveCount?: number;
      theoryCount?: number;
      topics: string[];
      coveredTopics?: string[];
      sparseTopics?: string[];
      groundingContext?: string;
      pastQuestionsContext?: string;
      requestId?: string;
      idempotencyKey?: string;
      studentId?: string;
      workspaceId?: string;
    };

    const examQuota = await checkQuotaAllowance(req, {
      kind: mode === 'quiz' ? 'exam_quiz' : 'exam_full',
    });
    if (!examQuota.allowed) {
      return res.status(examQuota.status).json({
        error: examQuota.message,
        code: examQuota.code,
        limitType: examQuota.limitType,
        usage: examQuota.usage,
      });
    }

    const examReqBaseId = requestId || `${mode === 'quiz' ? 'quiz' : 'exam'}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const safeTopics = Array.isArray(topics) && topics.length > 0 ? topics : ['General Course Topics'];
    const safeCoveredTopics = Array.isArray(coveredTopics) ? coveredTopics : [];
    const safeSparseTopics = Array.isArray(sparseTopics) ? sparseTopics : [];
    const targetObjCount =
      typeof rawObjectiveCount === 'number'
        ? Math.max(0, Math.min(60, Math.round(rawObjectiveCount)))
        : format === 'objective'
          ? Math.max(1, Math.min(60, questionCount))
          : format === 'mixed'
            ? Math.max(4, Math.min(60, questionCount - 2))
            : 0;
    const targetTheoryCount =
      typeof rawTheoryCount === 'number'
        ? Math.max(0, Math.min(8, Math.round(rawTheoryCount)))
        : format === 'theory'
          ? Math.max(1, Math.min(8, questionCount))
          : format === 'mixed'
            ? Math.min(5, Math.max(1, questionCount - targetObjCount))
            : 0;

    const pastBlock = (pastQuestionsContext || '').trim().slice(0, 4500);
    const notesBlock = (groundingContext || '').trim().slice(0, 4500);
    const assessmentLabel = mode === 'quiz' ? 'Topic Quiz' : 'University Practice Examination';

    const objectiveSchema = {
      name: 'objective_batch',
      strict: true,
      schema: {
        type: 'object',
        properties: {
          objectiveQuestions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                topicTitle: { type: 'string' },
                prompt: { type: 'string' },
                options: { type: 'array', items: { type: 'string' } },
                correctIndex: { type: 'integer' },
                explanation: { type: 'string' },
                sourceBasis: { type: 'string', enum: ['past_paper_style', 'course_note_practice'] },
              },
              required: ['topicTitle', 'prompt', 'options', 'correctIndex', 'explanation', 'sourceBasis'],
              additionalProperties: false,
            },
          },
        },
        required: ['objectiveQuestions'],
        additionalProperties: false,
      },
    };

    const theorySchema = {
      name: 'theory_section',
      strict: true,
      schema: {
        type: 'object',
        properties: {
          theoryQuestions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                topicTitle: { type: 'string' },
                subParts: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      label: { type: 'string' },
                      prompt: { type: 'string' },
                      marks: { type: 'integer' },
                    },
                    required: ['label', 'prompt', 'marks'],
                    additionalProperties: false,
                  },
                },
                markingGuide: { type: 'string' },
                sourceBasis: { type: 'string', enum: ['past_paper_style', 'course_note_practice'] },
              },
              required: ['topicTitle', 'subParts', 'markingGuide', 'sourceBasis'],
              additionalProperties: false,
            },
          },
        },
        required: ['theoryQuestions'],
        additionalProperties: false,
      },
    };

    interface RawObjQ {
      topicTitle: string;
      prompt: string;
      options: string[];
      correctIndex: number;
      explanation: string;
      sourceBasis?: 'past_paper_style' | 'course_note_practice';
    }

    interface RawTheoryQ {
      topicTitle: string;
      subParts?: Array<{ label: string; prompt: string; marks: number }>;
      partAPrompt?: string;
      partAMarks?: number;
      partBPrompt?: string;
      partBMarks?: number;
      markingGuide: string;
      sourceBasis?: 'past_paper_style' | 'course_note_practice';
    }

    const topicCoverageRule = [
      safeCoveredTopics.length > 0
        ? `Topics WITH past questions (mirror past-question phrasing, notation, and difficulty closely — "ask it and ask around it"; set sourceBasis="past_paper_style"): ${safeCoveredTopics.join(', ')}`
        : '',
      safeSparseTopics.length > 0
        ? `Topics WITHOUT strong past-question coverage (generate authentic exam-ready practice strictly from COURSE GROUNDING NOTES using the course's notation, e.g., cardinality |A|, set-builder form, specific definitions; set sourceBasis="course_note_practice"): ${safeSparseTopics.join(', ')}`
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    const generateObjectiveBatch = async (
      count: number,
      batchIndex: number,
      totalBatches: number,
      avoidPrompts: string[] = []
    ): Promise<RawObjQ[]> => {
      if (count <= 0) return [];
      // Rotate topic emphasis per batch so 40-60 MCQs spread evenly across selected topics without duplicating stems
      const rotatedTopics = safeTopics.map((_, i) => safeTopics[(i + batchIndex * 2) % safeTopics.length]);
      const avoidSection =
        avoidPrompts.length > 0
          ? `\nDo NOT repeat or closely paraphrase any of these already-generated stems:\n${avoidPrompts
              .slice(-25)
              .map((p, i) => `${i + 1}. ${p.slice(0, 120)}`)
              .join('\n')}`
          : '';

      const prompt = `Create EXACTLY ${count} distinct 100-level university Objective MCQs (batch ${batchIndex + 1} of ${totalBatches}) for a ${assessmentLabel} in "${courseTitle}" (${courseCode || ''}).

SELECTED TOPICS (STRICT SCOPE — every question MUST belong strictly to one of these exact topicTitle strings, never outside selected topics):
${rotatedTopics.map((t, i) => `${i + 1}. ${t}`).join('\n')}

${topicCoverageRule ? `COVERAGE & PROVENANCE RULES:\n${topicCoverageRule}\n` : ''}
PAST QUESTIONS & STYLE REFERENCE (Use as anchor & style guide: copy how questions are framed, the exact mathematical/scientific notation, and ask both direct past-paper patterns and fresh variations around them):
${pastBlock || 'No uploaded past questions for these topics—draw rigorously from Course Grounding Notes in university exam style.'}

COURSE GROUNDING NOTES:
${notesBlock || 'Standard 100-level university curriculum.'}

Requirements:
- Return a single JSON object {"objectiveQuestions": [...]} containing EXACTLY ${count} items (never return a top-level bare array).
- Each item: {"topicTitle", "prompt", "options" (4 choices), "correctIndex" (0..3), "explanation", "sourceBasis": "past_paper_style" | "course_note_practice"}.
- Use clean Unicode math notation (∪, ∩, ∖, ∈, ∉, ⊆, x², √, π, ≤, ≥, ×, ≠, △, ∅) instead of raw \\(...\\) LaTeX backslashes.
- NEVER claim a question is from a past paper when it was built from course notes for an uncovered topic.${avoidSection}`;

      const extractObjArray = (rawText: string): RawObjQ[] => {
        const parsed = parseJsonResponse<{ objectiveQuestions?: RawObjQ[] } | RawObjQ[]>(rawText);
        if (Array.isArray(parsed)) return parsed;
        return Array.isArray(parsed?.objectiveQuestions) ? parsed.objectiveQuestions : [];
      };

      const objEndpointTag = mode === 'quiz' ? 'exams.generate.quiz.objective' : 'exams.generate.exam.objective';
      try {
        const resp = await provider.generateResponse({
          requestId: `${examReqBaseId}-obj-${batchIndex}`,
          idempotencyKey: idempotencyKey ? `${idempotencyKey}-obj-${batchIndex}` : undefined,
          studentId: examQuota.aiOptions.studentId || studentId,
          studentPlan: examQuota.aiOptions.studentPlan,
          ecoModeActive: examQuota.aiOptions.ecoModeActive,
          allowPaidFallback: examQuota.aiOptions.allowPaidFallback,
          fallbackPreferCheap: examQuota.aiOptions.fallbackPreferCheap,
          workspaceId,
          endpointTag: objEndpointTag,
          input: prompt,
          reasoningEffort: 'low',
          maxOutputTokens: 4096,
          jsonSchema: objectiveSchema,
        });
        return extractObjArray(resp.text);
      } catch (batchErr) {
        const msg = batchErr instanceof Error ? batchErr.message.toLowerCase() : '';
        if (msg.includes('jsonschema') || msg.includes('failed_generation') || msg.includes('schema')) {
          const retryResp = await provider.generateResponse({
            requestId: `${examReqBaseId}-obj-${batchIndex}-r`,
            studentId: examQuota.aiOptions.studentId || studentId,
            studentPlan: examQuota.aiOptions.studentPlan,
            ecoModeActive: examQuota.aiOptions.ecoModeActive,
            allowPaidFallback: examQuota.aiOptions.allowPaidFallback,
            fallbackPreferCheap: examQuota.aiOptions.fallbackPreferCheap,
            workspaceId,
            endpointTag: objEndpointTag,
            input: `${prompt}\n\nIMPORTANT: Output ONLY valid JSON {"objectiveQuestions":[...]}.`,
            reasoningEffort: 'low',
            maxOutputTokens: 4096,
          });
          return extractObjArray(retryResp.text);
        }
        throw batchErr;
      }
    };

    const generateTheorySection = async (count: number): Promise<RawTheoryQ[]> => {
      if (count <= 0) return [];
      const prompt = `Create EXACTLY ${count} university-style Theory questions for a ${assessmentLabel} in "${courseTitle}" (${courseCode || ''}).

SELECTED TOPICS (STRICT SCOPE — every question MUST belong strictly to one of these exact topicTitle strings):
${safeTopics.map((t, i) => `${i + 1}. ${t}`).join('\n')}

${topicCoverageRule ? `COVERAGE & PROVENANCE RULES:\n${topicCoverageRule}\n` : ''}
PAST QUESTIONS & THEORY REFERENCE (Model each question directly on real university past theory papers — each numbered question MUST contain multi-part sub-questions / "babies"):
${pastBlock || 'No uploaded past theory papers for these topics—construct authentic university multi-part questions directly from Course Grounding Notes.'}

COURSE GROUNDING NOTES:
${notesBlock || 'Standard 100-level university curriculum.'}

Requirements:
- Return a single JSON object {"theoryQuestions": [...]} containing EXACTLY ${count} theory questions (never return a top-level bare array).
- EVERY theory question MUST have 2 to 3 structured sub-parts in \`subParts\` ("babies") labeled "(a)", "(b)", "(c)" (e.g. (a) definition/state law [2-3 marks], (b) explain mechanism / prove / classify [3-4 marks], (c) worked calculation / application / compare [3-4 marks]), whose marks sum to 10 marks per main question.
- Set \`sourceBasis\` to \`"past_paper_style"\` when modeled on past questions for that topic, or \`"course_note_practice"\` when built from lecture notes for an uncovered topic.
- Use clean Unicode math symbols rather than raw LaTeX backslashes, and provide a thorough \`markingGuide\` awarding explicit partial marks for each sub-part.`;

      const resp = await provider.generateResponse({
        requestId: `${examReqBaseId}-th`,
        idempotencyKey: idempotencyKey ? `${idempotencyKey}-th` : undefined,
        studentId: examQuota.aiOptions.studentId || studentId,
        studentPlan: examQuota.aiOptions.studentPlan,
        ecoModeActive: examQuota.aiOptions.ecoModeActive,
        allowPaidFallback: examQuota.aiOptions.allowPaidFallback,
        fallbackPreferCheap: examQuota.aiOptions.fallbackPreferCheap,
        workspaceId,
        endpointTag: mode === 'quiz' ? 'exams.generate.quiz.theory' : 'exams.generate.exam.theory',
        input: prompt,
        reasoningEffort: 'medium',
        maxOutputTokens: 4096,
        jsonSchema: theorySchema,
      });

      const parsed = parseJsonResponse<{ theoryQuestions?: RawTheoryQ[] } | RawTheoryQ[]>(resp.text);
      const rawList = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed.theoryQuestions)
          ? parsed.theoryQuestions
          : [];
      return rawList.map((q) => {
        const cleanSubs =
          Array.isArray(q.subParts) && q.subParts.length >= 2
            ? q.subParts.map((sp, sIdx) => ({
                label: sp.label || `(${String.fromCharCode(97 + sIdx)})`,
                prompt: sp.prompt,
                marks: Math.max(1, Math.round(sp.marks || 3)),
              }))
            : [
                { label: '(a)', prompt: q.partAPrompt || 'State and explain the core principle.', marks: 4 },
                { label: '(b)', prompt: q.partBPrompt || 'Apply the principle to solve a related problem.', marks: 6 },
              ];
        const partA = cleanSubs[0];
        const remainingPrompt = cleanSubs
          .slice(1)
          .map((sp) => `${sp.label} [${sp.marks} marks]: ${sp.prompt}`)
          .join('\n');
        const remainingMarks = cleanSubs.slice(1).reduce((sum, sp) => sum + sp.marks, 0);

        return {
          topicTitle: q.topicTitle,
          subParts: cleanSubs,
          partAPrompt: partA.prompt,
          partAMarks: partA.marks,
          partBPrompt: remainingPrompt || cleanSubs[1]?.prompt || '',
          partBMarks: remainingMarks || 6,
          markingGuide: q.markingGuide,
          sourceBasis: q.sourceBasis,
        };
      });
    };

    // Build objective batches of <= 15 questions and pace cleanly to avoid concurrent TPM rate-limit bursts
    const BATCH_SIZE = 15;
    const batchCounts: number[] = [];
    let rem = targetObjCount;
    while (rem > 0) {
      const size = Math.min(BATCH_SIZE, rem);
      batchCounts.push(size);
      rem -= size;
    }

    const seenPrompts = new Set<string>();
    const objectiveQuestions: RawObjQ[] = [];

    for (let idx = 0; idx < batchCounts.length; idx++) {
      const batch = await generateObjectiveBatch(
        batchCounts[idx],
        idx,
        batchCounts.length,
        objectiveQuestions.map((q) => q.prompt)
      );
      for (const q of batch) {
        const norm = (q.prompt || '').toLowerCase().replace(/\s+/g, ' ').trim();
        if (!norm || seenPrompts.has(norm)) continue;
        seenPrompts.add(norm);
        objectiveQuestions.push(q);
      }
      if (idx + 1 < batchCounts.length) {
        await new Promise((r) => setTimeout(r, 150));
      }
    }

    const theoryQuestions = await generateTheorySection(targetTheoryCount);

    // Up to two light top-up passes if deduplication/under-generation left a shortfall
    for (let pass = 0; pass < 2 && objectiveQuestions.length < targetObjCount; pass++) {
      const deficit = targetObjCount - objectiveQuestions.length;
      const topUp = await generateObjectiveBatch(
        Math.min(BATCH_SIZE, deficit),
        batchCounts.length + pass,
        batchCounts.length + pass + 1,
        objectiveQuestions.map((q) => q.prompt)
      );
      for (const q of topUp) {
        const norm = (q.prompt || '').toLowerCase().replace(/\s+/g, ' ').trim();
        if (!norm || seenPrompts.has(norm)) continue;
        seenPrompts.add(norm);
        objectiveQuestions.push(q);
      }
    }

    return res.json({
      objectiveQuestions: objectiveQuestions.slice(0, targetObjCount),
      theoryQuestions: theoryQuestions.slice(0, targetTheoryCount),
    });
  } catch (err) {
    const formatted = provider.handleProviderError(err);
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

// 6. AI-assisted Theory Grading (against marking guide, supports multi-part subParts & image uploads)
app.post('/api/exams/grade-theory', async (req, res) => {
  const provider = getAiProvider();
  try {
    const { items } = req.body as {
      items: Array<{
        id: string;
        topicTitle: string;
        partAPrompt: string;
        partBPrompt: string;
        subParts?: Array<{ label: string; prompt: string; marks: number }>;
        maxMarks: number;
        markingGuide: string;
        studentAnswer: string;
        imageBase64?: string;
        imageMimeType?: string;
      }>;
    };

    const hasHandwrittenImage = (items || []).some((it) => Boolean(it.imageBase64));
    const gradeQuota = await checkQuotaAllowance(req, {
      kind: hasHandwrittenImage ? 'media_turn' : 'ai_utility',
    });
    if (!gradeQuota.allowed) {
      return res.status(gradeQuota.status).json({
        error: gradeQuota.message,
        code: gradeQuota.code,
        limitType: gradeQuota.limitType,
        usage: gradeQuota.usage,
      });
    }

    const gradeSingleItem = async (item: (typeof items)[number]) => {
      if (!item.studentAnswer?.trim() && !item.imageBase64) {
        return {
          id: item.id,
          marksAwarded: 0,
          maxMarks: item.maxMarks,
          feedback: 'Unanswered. Review the marking guide concepts and attempt step-by-step.',
        };
      }

      const formattedParts =
        Array.isArray(item.subParts) && item.subParts.length > 0
          ? item.subParts.map((sp) => `Part ${sp.label} [${sp.marks} marks]: ${sp.prompt}`).join('\n')
          : `Part (a): ${item.partAPrompt}\nPart (b): ${item.partBPrompt}`;

      const contentParts: AIContentPart[] = [];
      if (item.imageBase64 && item.imageMimeType) {
        contentParts.push({
          type: 'input_image',
          imageUrl: `data:${item.imageMimeType};base64,${item.imageBase64}`,
        });
      }
      contentParts.push({
        type: 'input_text',
        text: `Grade this student's theory answer as an AI-assisted estimate against the marking guide.
Topic: ${item.topicTitle}
${formattedParts}
Max marks: ${item.maxMarks}
Marking guide: ${item.markingGuide}
Student typed response: ${item.studentAnswer || '(none typed — see attached handwritten work image)'}

Award partial credit fairly across every sub-part and return concise, specific feedback explaining marks earned per part and any missed steps.`,
      });

      const resp = await provider.generateResponse({
        requestId: req.body?.requestId ? `${req.body.requestId}-${item.id}` : undefined,
        studentId: gradeQuota.aiOptions.studentId || req.body?.studentId,
        studentPlan: gradeQuota.aiOptions.studentPlan,
        ecoModeActive: gradeQuota.aiOptions.ecoModeActive,
        allowPaidFallback: gradeQuota.aiOptions.allowPaidFallback,
        fallbackPreferCheap: gradeQuota.aiOptions.fallbackPreferCheap,
        workspaceId: req.body?.workspaceId,
        endpointTag: item.imageBase64 ? 'exams.grade_theory.media' : 'exams.grade_theory',
        input: [{ role: 'user', content: contentParts }],
        reasoningEffort: 'low',
        jsonSchema: {
          name: 'theory_grade',
          strict: true,
          schema: {
            type: 'object',
            properties: {
              marksAwarded: { type: 'integer' },
              feedback: { type: 'string' },
            },
            required: ['marksAwarded', 'feedback'],
            additionalProperties: false,
          },
        },
      });

      const parsed = parseJsonResponse<{ marksAwarded?: number; feedback?: string }>(resp.text);
      const bounded = Math.max(0, Math.min(item.maxMarks, Math.round(parsed.marksAwarded ?? 0)));
      return {
        id: item.id,
        marksAwarded: bounded,
        maxMarks: item.maxMarks,
        feedback: parsed.feedback || 'Graded against marking guide.',
      };
    };

    // Grade in parallel chunks of 3 so 5 multi-part theory questions finish quickly
    const graded: Array<{ id: string; marksAwarded: number; maxMarks: number; feedback: string }> = [];
    for (let i = 0; i < items.length; i += 3) {
      const chunk = await Promise.all(items.slice(i, i + 3).map(gradeSingleItem));
      graded.push(...chunk);
    }

    return res.json({ graded });
  } catch (err) {
    const formatted = provider.handleProviderError(err);
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

// 7. Structured AI Review (observed results vs qualified hypotheses)
app.post('/api/exams/review', async (req, res) => {
  const provider = getAiProvider();
  try {
    const { courseTitle, attemptSummary, requestId, idempotencyKey, studentId, workspaceId } = req.body as {
      courseTitle: string;
      attemptSummary: unknown;
      requestId?: string;
      idempotencyKey?: string;
      studentId?: string;
      workspaceId?: string;
    };

    const prompt = `Analyze this structured Practice Exam attempt for "${courseTitle}".
Rules:
1. "observedPerformance": Report ONLY factual, measurable observations directly evidenced in the attempt data (which questions/topics lost marks, unanswered items, time used).
2. "hypothesisSummary": State possible causes of mistakes as cautious hypotheses (e.g., "may suggest...", "could reflect...") rather than claiming certainty about unexpressed reasoning.
3. "priorities": Return 2 to 3 actionable revision priorities ordered by impact ("High priority" or "Review next") tied to actual topic names in the attempt.

Attempt data:
${JSON.stringify(attemptSummary).slice(0, 12000)}`;

    const reviewQuota = await checkQuotaAllowance(req, { kind: 'ai_utility' });
    if (!reviewQuota.allowed) {
      return res.status(reviewQuota.status).json({
        error: reviewQuota.message,
        code: reviewQuota.code,
        limitType: reviewQuota.limitType,
        usage: reviewQuota.usage,
      });
    }

    const resp = await provider.generateResponse({
      requestId,
      idempotencyKey,
      studentId: reviewQuota.aiOptions.studentId || studentId,
      studentPlan: reviewQuota.aiOptions.studentPlan,
      ecoModeActive: reviewQuota.aiOptions.ecoModeActive,
      allowPaidFallback: reviewQuota.aiOptions.allowPaidFallback,
      fallbackPreferCheap: reviewQuota.aiOptions.fallbackPreferCheap,
      workspaceId,
      endpointTag: 'exams.review',
      input: prompt,
      reasoningEffort: 'medium',
      jsonSchema: {
        name: 'exam_ai_review',
        strict: true,
        schema: {
          type: 'object',
          properties: {
            observedPerformance: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  label: { type: 'string' },
                  detail: { type: 'string' },
                },
                required: ['label', 'detail'],
                additionalProperties: false,
              },
            },
            hypothesisSummary: { type: 'string' },
            priorities: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  priorityLevel: { type: 'string' },
                  topicTitle: { type: 'string' },
                },
                required: ['title', 'priorityLevel', 'topicTitle'],
                additionalProperties: false,
              },
            },
          },
          required: ['observedPerformance', 'hypothesisSummary', 'priorities'],
          additionalProperties: false,
        },
      },
    });

    return res.json({ review: parseJsonResponse(resp.text), usage: resp.usage });
  } catch (err) {
    const formatted = provider.handleProviderError(err);
    return res.status(formatted.status).json({ error: formatted.message });
  }
});

app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[API Unhandled Error]', err);
  if (res.headersSent) return;
  const message = err instanceof Error ? err.message : 'Internal server error';
  res.status(500).json({ error: message });
});

export { app };
export default app;

