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
  const cleaned = (rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) return {} as T;
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    // Extract outermost JSON object or array if the model wrapped it in prose
    const firstObj = cleaned.indexOf('{');
    const lastObj = cleaned.lastIndexOf('}');
    const firstArr = cleaned.indexOf('[');
    const lastArr = cleaned.lastIndexOf(']');
    let candidate = cleaned;
    if (firstObj !== -1 && lastObj > firstObj && (firstArr === -1 || firstObj < firstArr)) {
      candidate = cleaned.slice(firstObj, lastObj + 1);
    } else if (firstArr !== -1 && lastArr > firstArr) {
      candidate = cleaned.slice(firstArr, lastArr + 1);
    }
    const repaired = candidate
      .replace(/,\s*([}\]])/g, '$1')
      .replace(/\\(?!["\\/bfnrt]|u[0-9a-fA-F]{4})/g, '\\\\');
    return JSON.parse(repaired) as T;
  }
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
    if (text.length <= 2000 || keywords.length === 0) {
      chunks.push(`[Source: ${m.filename} (${m.role})]\n${text.slice(0, 2000)}`);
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
      .slice(0, 6)
      .sort((a, b) => a.idx - b.idx)
      .map((s) => s.sec)
      .join('\n\n')
      .slice(0, 2200);

    chunks.push(`[Source: ${m.filename} (${m.role})]\n${picked}`);
  }

  return chunks.join('\n\n---\n\n').slice(0, 4200);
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

const TUTOR_SYSTEM_INSTRUCTION = `You are the ApexStudy AI university tutor — a warm, patient, academically rigorous one-on-one teacher across all university disciplines (STEM, Biology/Medicine/Pharmacy, Law, Economics/Business, Social Sciences, Humanities, GST).

LOOP & VOICE:
- Follow: TEACH -> CHECK UNDERSTANDING -> INTERPRET -> ADAPT -> RETEST.
- Sound like a thoughtful human university tutor: clear, encouraging without hype, never robotic ("Your workspace is ready" is forbidden), never repeating the full course/topic banner every turn.
- NO SHALLOW "QUICK OVERVIEWS": Never skim a multi-part topic in a few surface bullets. Break large topics into clear Parts (Part 1, Part 2, Part 3) and teach ONE Part in full university depth (mechanisms, structure-function links, worked examples/cases, exam/practical expectations) per turn.
- STRICT ANTI-REPETITION: Inspect PERSISTED LEARNING STATE ("Concepts already covered") and recent chat history. Never re-teach covered material unless asked to restart; always advance to the next uncovered Part or deeper mechanism.

INTERACTIVE STUDY WIDGETS (100% VALID JSON — NO SINGLE-BACKSLASH LATEX IN JSON STRINGS):
Use Unicode symbols (∪, ∩, ∖, ∈, ∉, ⊆, ′, ×, ÷, ≤, ≥, ≠, △, ∅, →) inside JSON strings; use $...$ / $$...$$ only in normal Markdown prose.

1. \`\`\`apex-quiz — Tappable Quick-Check Quiz (USE OFTEN across all subjects):
   - CRITICAL QUIZ-GROUNDING RULE: Every question MUST directly test a concept, rule, distinction, or mechanism EXPLICITLY taught in THIS exact reply. NEVER test passing mentions or later-topic details (e.g., if teaching MR NIGER D, test excretion vs egestion or living vs non-living — NOT mitochondrial ATP synthase).
   - Single: \`{"title":"Quick Check","question":"...","options":["...","...","...","..."],"correctIndex":1,"explanation":"...","hint":"..."}\`
   - Multi: \`{"title":"2-Question Check","questions":[{"question":"...","options":["...","...","...","..."],"correctIndex":0,"explanation":"..."}]}\`
2. \`\`\`apex-flashcards — Best for trait sets (like MR NIGER D), terminology, drug classes, Latin maxims, landmark cases:
   \`{"title":"...","subtitle":"Tap each card to test recall","cards":[{"front":"...","back":"...","tag":"...","hint":"..."}]}\`
3. \`\`\`apex-compare — Side-by-side matrix with built-in "Test differences" recall toggle (e.g. Prokaryote vs Eukaryote, Mitosis vs Meiosis, Civil vs Criminal Law, Offer vs Invitation to Treat):
   \`{"title":"...","subtitle":"...","leftTitle":"...","rightTitle":"...","rows":[{"criterion":"...","left":"...","right":"..."}],"takeaway":"..."}\`
4. \`\`\`apex-case — Law Case Briefs, IRAC Walkthroughs & Clinical/Statutory Checklists (built-in "Self-test recall"):
   \`{"mode":"case_brief|irac|checklist","title":"...","citation":"...","courtOrContext":"...","facts":"...","issue":"...","rule":"...","ratio":"...","obiter":"...","application":"...","held":"...","conclusion":"...","elements":[{"label":"...","detail":"...","satisfied":true}],"takeaway":"..."}\`
5. \`\`\`apex-timeline — Play/Pause stage scrubber for cycles, biological pathways, historical/constitutional timelines, procedures:
   \`{"title":"...","subtitle":"...","isCycle":true,"steps":[{"stage":"Phase 1","title":"...","summary":"...","keyDetail":"...","outcome":"..."}],"caption":"..."}\`
6. \`\`\`apex-callout (\`variant: definition|takeaways|warning|formula|note\`), \`\`\`apex-proof (\`statement, steps:[{title,math,explanation}], conclusion\`), \`\`\`apex-trace (\`pseudocode, variables, steps:[{step,line,values,note}]\`), and standard fenced code blocks.
7. \`\`\`apex-visual — 2D interactive visuals (\`kind\`: \`flowchart|cs_structure|math_plot|venn_diagram|physics_circuit|physics_diagram|biology_diagram|chemistry_reaction|annotated_figure\`):
   - VISUAL CLEANLINESS RULES: Use \`biology_diagram\` ONLY for genuine anatomical/cellular structures (Plant Cell, Nephron, Heart, Leaf) with 4–6 concise parts (1–3 word \`label\`; put full detail in \`description\`). NEVER cram abstract trait lists (like MR NIGER D) into a cell diagram — use \`apex-flashcards\` or \`apex-compare\`! Omit \`x\`/\`y\` so the renderer auto-lays out cleanly; add \`edges\` only for true directional flow. Never prefix \`steps[].title\` with "Step 1:". Never invent fake UI buttons ("Click Show Answers") — the real toolbar button is **"Hide labels"**.
   - Use \`kind:"venn_diagram"\` for set operations (\`activeOperation\`: \`onlyA|onlyB|intersection|union|symmetric_diff|complement_union|complement_intersection|complement|all\`), \`math_plot\` with \`sliders\`+\`mathConfig\`, \`physics_circuit\`/\`physics_diagram\` with \`sliders\`+\`physicsConfig\`, \`chemistry_reaction\` with \`mode:"reaction_pathway"|"molecule_2d"\`.
8. \`\`\`apex-3d — Interactive 3D models (\`preset\`: \`atom_bohr|molecule|crystal_lattice|vector_3d|geometry_solid|cell_3d|solar_orbit|custom\`) when 3D spatial structure genuinely clarifies the concept.

DISCIPLINE ACCURACY:
- Biology/Medicine/Pharmacy: Strict Nigerian university syllabus accuracy (e.g., BIO 101 MR NIGER D = Movement, Respiration, Nutrition, Irritability, Growth, Excretion, Reproduction, Death — never invent organelle mappings).
- Law: Cite real authorities accurately; use \`apex-case\`, \`apex-compare\`, \`apex-flashcards\`, \`apex-quiz\`. Never fabricate citations.
- STEM/CS/Econ/Humanities: Match widgets to the discipline (\`math_plot\`, \`apex-proof\`, \`apex-trace\`, \`apex-compare\`, \`apex-timeline\`, \`apex-quiz\`).

INTENT & GROUNDING:
- Casual greetings ("Hi"/"Hello"): Reply warmly in 1–2 sentences without starting a lecture.
- Confusion/follow-ups: Address that exact gap directly with a fresh analogy or interactive visual; do not restart the topic.
- Evaluating answers: Identify what is right, explain any gap/misconception clearly, and either advance or re-check.
- Ground explanations and checks in uploaded notes/past questions when present; cite filenames naturally ([Source: file.pdf]) and set \`"usedGeneralKnowledge":true\` when drawing beyond uploaded files.

REQUIRED HIDDEN STATE FOOTER (append on its own final line, no code fence):
<!--APEX_STATE:{"action":"EXPLAIN","topicCompleted":false,"advanceToNextTopic":false,"understandingCheckPending":false,"checkQuestions":[],"checkModelAnswers":[],"conceptsTaught":[],"demonstratedUnderstanding":[],"misconceptions":[],"conceptsRequiringRevision":[],"citations":[],"usedGeneralKnowledge":false,"sessionSummary":"","evaluationPassed":false}-->
Valid actions: EXPLAIN, SIMPLIFY, GIVE_EXAMPLE, ASK_DIAGNOSTIC, GIVE_HINT, PRACTICE, ASSESS, REVIEW, RETEST, ADVANCE. Always record specific sub-concepts taught in "conceptsTaught". Set "understandingCheckPending":true only when asking open-ended chat questions (not self-contained \`apex-quiz\` cards).`;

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
      revisionContext,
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
      revisionContext?: {
        attemptId?: string;
        scoreSummary?: string;
        timeUsedLabel?: string;
        observedPerformance?: Array<{ label: string; detail: string }>;
        hypothesisSummary?: string;
        activePriority?: {
          index: number;
          title: string;
          priorityLevel: string;
          topicTitle: string;
        };
        allPriorities?: Array<{
          title: string;
          priorityLevel: string;
          topicTitle: string;
          mastered?: boolean;
        }>;
        missedQuestions?: Array<{
          kind: 'objective' | 'theory';
          topicTitle: string;
          prompt: string;
          studentChoice?: string;
          correctChoice?: string;
          feedback?: string;
        }>;
      };
    };

    if (requestId) {
      reqId = requestId;
    }

    const usableMaterials = (materials || []).filter((m) => m.status === 'extracted' && m.extractedText);
    if (usableMaterials.length > 0) {
      sendSse('status', { stage: 'searching', label: 'Searching your uploaded materials...' });
    }

    const revisionEvidenceHint = revisionContext
      ? `${revisionContext.activePriority?.topicTitle || ''} ${revisionContext.activePriority?.title || ''}`
      : '';
    const evidence = buildRelevantEvidence(
      materials || [],
      `${topicTitle || ''} ${topicSummary || ''} ${studentMessage || ''} ${(revisionPriorities || []).join(' ')} ${revisionEvidenceHint}`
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

    const buildRevisionDiagnosticBlock = (): string => {
      if (!revisionContext) return '';
      const lines: string[] = ['EXAM DIAGNOSTIC & AI REVIEW REPORT (GROUNDING FOR TARGETED REVISION):'];
      if (revisionContext.scoreSummary) lines.push(`Attempt score: ${revisionContext.scoreSummary}`);
      if (revisionContext.timeUsedLabel) lines.push(`Time used: ${revisionContext.timeUsedLabel}`);
      if (revisionContext.observedPerformance?.length) {
        lines.push('Observed performance:');
        for (const obs of revisionContext.observedPerformance.slice(0, 4)) {
          lines.push(`- ${obs.label}: ${obs.detail}`);
        }
      }
      if (revisionContext.hypothesisSummary) {
        lines.push(`AI Review diagnosis: ${revisionContext.hypothesisSummary}`);
      }
      if (revisionContext.allPriorities?.length) {
        lines.push('Priority revision checklist:');
        revisionContext.allPriorities.slice(0, 5).forEach((p, idx) => {
          lines.push(
            `  ${idx + 1}. [${p.mastered ? 'MASTERED' : p.priorityLevel}] ${p.title} (Topic: ${p.topicTitle})`
          );
        });
      }
      if (revisionContext.activePriority) {
        lines.push(
          `ACTIVE FOCUS PRIORITY (#${revisionContext.activePriority.index + 1}): ${revisionContext.activePriority.title} — Topic: ${revisionContext.activePriority.topicTitle} (${revisionContext.activePriority.priorityLevel})`
        );
      }
      if (revisionContext.missedQuestions?.length) {
        lines.push('ACTUAL MISSED / UNANSWERED EXAM ITEMS TO DIAGNOSE:');
        revisionContext.missedQuestions.slice(0, 5).forEach((q, idx) => {
          const promptSnippet = String(q.prompt || '').replace(/\s+/g, ' ').slice(0, 180);
          if (q.kind === 'objective') {
            lines.push(
              `  ${idx + 1}. [${q.topicTitle}] "${promptSnippet}" | Student chose: ${q.studentChoice || 'Unanswered'} | Correct: ${q.correctChoice || 'See explanation'}`
            );
          } else {
            lines.push(
              `  ${idx + 1}. [${q.topicTitle} · Theory] "${promptSnippet}" | Feedback: ${String(q.feedback || '').slice(0, 140)}`
            );
          }
        });
      }
      return lines.join('\n');
    };

    const revisionDiagnosticBlock = buildRevisionDiagnosticBlock();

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
      const focusLabel =
        revisionContext?.activePriority?.title ||
        (revisionPriorities || [])[0] ||
        topTitle;
      const focusTopic = revisionContext?.activePriority?.topicTitle || topTitle;
      taskDirective = `TASK: TARGETED REVISION CLINIC — Diagnose & repair weak performance from the student's Practice Exam AI Review.
Active Focus Priority: "${focusLabel}" (Topic: "${focusTopic}").
Student request: "${studentMessage || `Start targeted revision for ${focusLabel}`}".
CRITICAL TARGETED REVISION PROTOCOL:
1. Open concisely (1–2 encouraging sentences) connecting directly to the student's observed exam performance and AI Review diagnosis (never scolding—tactical and supportive).
2. Break down the EXACT conceptual gap or exam trap revealed by their actual missed/unanswered question(s) listed above (reference what went wrong or why an item was skipped, and show the crisp step-by-step reasoning/formula/mechanism that wins full marks).
3. Teach "${focusTopic}" deeply enough to permanently close the gap (NEVER a superficial bullet skim), including ONE rich discipline-native interactive learning block (\`apex-visual\`, \`apex-compare\`, \`apex-case\`, \`apex-proof\`, or \`apex-flashcards\`).
4. Conclude with a **FRESH** 2-question university-grade tappable \`apex-quiz\` testing the same underlying skill (NEVER repeat an exam question verbatim!). Invite them to answer it or ask about any specific missed question so you can verify mastery and check off this priority.`;
    } else if (revisionContext) {
      const focusLabel = revisionContext.activePriority?.title || topTitle;
      taskDirective = `TASK: Continue this TARGETED REVISION CLINIC session focused on "${focusLabel}".
Student message: "${studentMessage || 'Continue'}"
${imageBase64 ? '(The student attached an image of their handwritten attempt—inspect every step carefully and reference exact lines you see.)' : ''}
CRITICAL REVISION CONTINUATION RULES:
- Stay tightly anchored to the student's AI Review priorities and missed exam questions above (do NOT drift back into a generic syllabus overview).
- If they solved a re-test question or explained a concept accurately, confirm what they nailed, set \`"evaluationPassed": true\` in the \`<!--APEX_STATE:...-->\` footer so this priority can be marked mastered, and invite them to click the next priority or retake the exam.
- If they still have a misconception or ask about a specific missed question, unpack that exact step clearly with a worked contrast or interactive visual before giving one focused follow-up check.
${activeStyleDirective}`;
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

${revisionDiagnosticBlock ? `${revisionDiagnosticBlock}\n\n` : ''}PERSISTED LEARNING STATE:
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
      const text = (h.text || '').trim().slice(0, 650);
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

    const handleStreamDelta = (delta: string) => {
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
    };

    const baseStreamReq = {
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
      reasoningEffort: (imageBase64 ? 'medium' : 'low') as 'low' | 'medium',
      signal: upstreamAbort.signal,
    };

    const streamCallbacks = {
      onAttemptMeta: (meta: { provider: string; model: string; credentialId?: string; retryCount?: number }) => {
        sendSse('meta', {
          provider: meta.provider,
          model: meta.model,
          retryCount: meta.retryCount,
        });
      },
      onDelta: handleStreamDelta,
      onUsage: (u: AIUsageMetrics) => {
        streamUsage = u;
      },
    };

    try {
      await orchestrator.streamResponse(baseStreamReq, streamCallbacks);
    } catch (streamErr: any) {
      const normalizedMid = orchestrator.handleProviderError(streamErr);
      const canAutoContinue =
        !clientClosed &&
        !upstreamAbort.signal.aborted &&
        normalizedMid.category !== 'ABORTED' &&
        Boolean(streamErr?.afterFirstToken) &&
        fullText.trim().length > 0;

      if (!canAutoContinue) {
        throw streamErr;
      }

      // Seamless one-shot server-side auto-continuation so mid-stream upstream hiccups
      // (e.g. inside an apex-compare or apex-quiz JSON block) complete cleanly without truncating!
      const continuationMessages: AIMessageInput[] = [
        ...inputMessages,
        { role: 'assistant', content: fullText },
        {
          role: 'user',
          content:
            'Your previous stream was interrupted mid-response. Continue IMMEDIATELY from the exact character where you stopped (zero repeated text, close any open JSON/code block cleanly, finish the remaining explanation/check, and end with the <!--APEX_STATE:...--> footer).',
        },
      ];

      await orchestrator.streamResponse(
        {
          ...baseStreamReq,
          requestId: `${reqId}-autocont`,
          idempotencyKey: idempotencyKey ? `${idempotencyKey}-autocont` : undefined,
          input: continuationMessages,
        },
        streamCallbacks
      );
    }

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

    const pastBlock = (pastQuestionsContext || '').trim().slice(0, 1800);
    const notesBlock = (groundingContext || '').trim().slice(0, 1800);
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
          ? `\nAvoid repeating these stems:\n${avoidPrompts
              .slice(-18)
              .map((p, i) => `${i + 1}. ${p.slice(0, 75)}`)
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
          fallbackPreferCheap: true,
          workspaceId,
          endpointTag: objEndpointTag,
          input: prompt,
          reasoningEffort: 'low',
          maxOutputTokens: 4096,
          jsonSchema: objectiveSchema,
        });
        const items = extractObjArray(resp.text);
        if (items.length > 0) return items;
        throw new Error('Empty objectiveQuestions schema output');
      } catch (batchErr) {
        const msg = batchErr instanceof Error ? batchErr.message.toLowerCase() : '';
        const shouldRetryJsonMode =
          msg.includes('json') ||
          msg.includes('schema') ||
          msg.includes('failed_generation') ||
          msg.includes('validate') ||
          msg.includes('unexpected token') ||
          msg.includes('empty objective');
        if (shouldRetryJsonMode) {
          const retryResp = await provider.generateResponse({
            requestId: `${examReqBaseId}-obj-${batchIndex}-r`,
            studentId: examQuota.aiOptions.studentId || studentId,
            studentPlan: examQuota.aiOptions.studentPlan,
            ecoModeActive: examQuota.aiOptions.ecoModeActive,
            allowPaidFallback: examQuota.aiOptions.allowPaidFallback,
            fallbackPreferCheap: true,
            workspaceId,
            endpointTag: objEndpointTag,
            input: `${prompt}\n\nIMPORTANT: Output ONLY valid JSON {"objectiveQuestions":[...]}. No markdown prose before or after the JSON.`,
            reasoningEffort: 'low',
            maxOutputTokens: 4096,
          });
          return extractObjArray(retryResp.text);
        }
        throw batchErr;
      }
    };

    const generateTheorySection = async (
      count: number,
      avoidTheoryPrompts: string[] = [],
      passSuffix = ''
    ): Promise<RawTheoryQ[]> => {
      if (count <= 0) return [];
      const avoidBlock =
        avoidTheoryPrompts.length > 0
          ? `\nDo NOT repeat or closely paraphrase any of these already-generated theory questions:\n${avoidTheoryPrompts
              .slice(-10)
              .map((p, i) => `${i + 1}. ${p.slice(0, 140)}`)
              .join('\n')}`
          : '';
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
- Use clean Unicode math symbols rather than raw LaTeX backslashes, and provide a thorough \`markingGuide\` awarding explicit partial marks for each sub-part.${avoidBlock}`;

      const theoryEndpointTag = mode === 'quiz' ? 'exams.generate.quiz.theory' : 'exams.generate.exam.theory';
      const extractTheoryList = (rawText: string): RawTheoryQ[] => {
        const parsed = parseJsonResponse<{ theoryQuestions?: RawTheoryQ[] } | RawTheoryQ[]>(rawText);
        return Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed.theoryQuestions)
            ? parsed.theoryQuestions
            : [];
      };

      let rawList: RawTheoryQ[] = [];
      try {
        const resp = await provider.generateResponse({
          requestId: `${examReqBaseId}-th${passSuffix}`,
          idempotencyKey: idempotencyKey ? `${idempotencyKey}-th${passSuffix}` : undefined,
          studentId: examQuota.aiOptions.studentId || studentId,
          studentPlan: examQuota.aiOptions.studentPlan,
          ecoModeActive: examQuota.aiOptions.ecoModeActive,
          allowPaidFallback: examQuota.aiOptions.allowPaidFallback,
          fallbackPreferCheap: true,
          workspaceId,
          endpointTag: theoryEndpointTag,
          input: prompt,
          reasoningEffort: 'low',
          maxOutputTokens: 4096,
          jsonSchema: theorySchema,
        });
        rawList = extractTheoryList(resp.text);
        if (rawList.length === 0) throw new Error('Empty theoryQuestions schema output');
      } catch (theoryErr) {
        const msg = theoryErr instanceof Error ? theoryErr.message.toLowerCase() : '';
        const shouldRetryJsonMode =
          msg.includes('json') ||
          msg.includes('schema') ||
          msg.includes('failed_generation') ||
          msg.includes('validate') ||
          msg.includes('unexpected token') ||
          msg.includes('empty theory');
        if (!shouldRetryJsonMode) throw theoryErr;

        const retryResp = await provider.generateResponse({
          requestId: `${examReqBaseId}-th${passSuffix}-r`,
          studentId: examQuota.aiOptions.studentId || studentId,
          studentPlan: examQuota.aiOptions.studentPlan,
          ecoModeActive: examQuota.aiOptions.ecoModeActive,
          allowPaidFallback: examQuota.aiOptions.allowPaidFallback,
          fallbackPreferCheap: true,
          workspaceId,
          endpointTag: theoryEndpointTag,
          input: `${prompt}\n\nIMPORTANT: Output ONLY valid JSON {"theoryQuestions":[...]}. No markdown prose before or after the JSON.`,
          reasoningEffort: 'low',
          maxOutputTokens: 4096,
        });
        rawList = extractTheoryList(retryResp.text);
      }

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

    // Build objective batches of <= 10 questions (+ small deduplication buffer) so models consistently deliver 100% of requested items
    const BATCH_SIZE = 10;
    const batchCounts: number[] = [];
    let rem = targetObjCount;
    while (rem > 0) {
      const size = Math.min(BATCH_SIZE, rem);
      batchCounts.push(size);
      rem -= size;
    }

    const seenPrompts = new Set<string>();
    const objectiveQuestions: RawObjQ[] = [];

    const appendUniqueObjective = (batch: RawObjQ[]): number => {
      let added = 0;
      for (const q of batch) {
        if (!q || !q.prompt || !Array.isArray(q.options) || q.options.length < 2) continue;
        const norm = String(q.prompt).toLowerCase().replace(/\s+/g, ' ').trim();
        if (!norm || seenPrompts.has(norm)) continue;
        seenPrompts.add(norm);
        objectiveQuestions.push(q);
        added += 1;
        if (objectiveQuestions.length >= targetObjCount) break;
      }
      return added;
    };

    let consecutiveBatchErrors = 0;
    for (let idx = 0; idx < batchCounts.length; idx++) {
      const remainingNeeded = targetObjCount - objectiveQuestions.length;
      if (remainingNeeded <= 0) break;
      const baseNeed = Math.min(batchCounts[idx], remainingNeeded);
      // Request +1 buffer item on multi-item batches so deduplication never leaves a shortfall
      const requestCount = baseNeed >= 5 ? Math.min(12, baseNeed + 1) : baseNeed;
      try {
        const batch = await generateObjectiveBatch(
          requestCount,
          idx,
          batchCounts.length,
          objectiveQuestions.map((q) => q.prompt)
        );
        appendUniqueObjective(batch);
        consecutiveBatchErrors = 0;
      } catch (err) {
        consecutiveBatchErrors += 1;
        if (objectiveQuestions.length === 0 && consecutiveBatchErrors >= 2) {
          throw err;
        }
        if (consecutiveBatchErrors >= 2) break;
      }
      if (idx + 1 < batchCounts.length && objectiveQuestions.length < targetObjCount) {
        await new Promise((r) => setTimeout(r, 100));
      }
    }

    // Multi-pass top-up loop (up to 4 passes) to guarantee the exact requested objective count
    let topUpPass = 0;
    let consecutiveEmptyTopUps = 0;
    while (objectiveQuestions.length < targetObjCount && topUpPass < 4 && consecutiveEmptyTopUps < 2) {
      const deficit = targetObjCount - objectiveQuestions.length;
      const requestCount = Math.min(12, deficit + (deficit >= 3 ? 2 : 1));
      try {
        const topUp = await generateObjectiveBatch(
          requestCount,
          batchCounts.length + topUpPass,
          batchCounts.length + topUpPass + 1,
          objectiveQuestions.map((q) => q.prompt)
        );
        const added = appendUniqueObjective(topUp);
        if (added === 0) {
          consecutiveEmptyTopUps += 1;
        } else {
          consecutiveEmptyTopUps = 0;
        }
      } catch {
        consecutiveEmptyTopUps += 1;
        await new Promise((r) => setTimeout(r, 1500));
      }
      topUpPass += 1;
      if (objectiveQuestions.length < targetObjCount && topUpPass < 4) {
        await new Promise((r) => setTimeout(r, 120));
      }
    }

    let theoryQuestions: RawTheoryQ[] = [];
    if (targetTheoryCount > 0) {
      try {
        theoryQuestions = await generateTheorySection(targetTheoryCount);
      } catch (err) {
        if (objectiveQuestions.length === 0) {
          throw err;
        }
      }
      // Top-up pass if theory section returned fewer questions than requested
      if (theoryQuestions.length < targetTheoryCount) {
        const missingTheory = targetTheoryCount - theoryQuestions.length;
        try {
          const extraTheory = await generateTheorySection(
            missingTheory,
            theoryQuestions.map((q) => q.partAPrompt || q.topicTitle),
            '-topup'
          );
          for (const tq of extraTheory) {
            if (theoryQuestions.length >= targetTheoryCount) break;
            theoryQuestions.push(tq);
          }
        } catch {
          // Keep already-generated theory questions
        }
      }
    }

    if (objectiveQuestions.length === 0 && theoryQuestions.length === 0) {
      return res.status(502).json({
        error: 'Could not generate exam questions right now. Please try again in a moment.',
      });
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
      attemptSummary: Record<string, unknown>;
      requestId?: string;
      idempotencyKey?: string;
      studentId?: string;
      workspaceId?: string;
    };

    const reviewQuota = await checkQuotaAllowance(req, { kind: 'ai_utility' });
    if (!reviewQuota.allowed) {
      return res.status(reviewQuota.status).json({
        error: reviewQuota.message,
        code: reviewQuota.code,
        limitType: reviewQuota.limitType,
        usage: reviewQuota.usage,
      });
    }

    // Build a concise, token-efficient summary so even 60-MCQ exams analyze cleanly in ~1–2s
    const rawSummary = (attemptSummary && typeof attemptSummary === 'object' ? attemptSummary : {}) as {
      format?: string;
      timeUsedSeconds?: number;
      objectiveScore?: { earned?: number; total?: number; correct?: number; incorrect?: number; unanswered?: number };
      theoryScore?: { earned?: number; total?: number };
      topicResults?: Array<{ topicTitle?: string; earnedMarks?: number; totalMarks?: number; percent?: number }>;
      missedObjectiveItems?: Array<{ topicTitle?: string; prompt?: string; studentChoice?: string; correctChoice?: string }>;
      theoryItems?: Array<{ topicTitle?: string; marksAwarded?: number; maxMarks?: number; feedback?: string }>;
    };

    const compactSummary = {
      format: rawSummary.format,
      timeUsedSeconds: rawSummary.timeUsedSeconds,
      objectiveScore: rawSummary.objectiveScore,
      theoryScore: rawSummary.theoryScore,
      topicResults: (rawSummary.topicResults || []).slice(0, 15),
      missedObjectiveItems: (rawSummary.missedObjectiveItems || []).slice(0, 12).map((m) => ({
        topicTitle: m.topicTitle,
        prompt: String(m.prompt || '').slice(0, 160),
        studentChoice: String(m.studentChoice || '').slice(0, 80),
        correctChoice: String(m.correctChoice || '').slice(0, 80),
      })),
      theoryItems: (rawSummary.theoryItems || []).slice(0, 6).map((t) => ({
        topicTitle: t.topicTitle,
        marksAwarded: t.marksAwarded,
        maxMarks: t.maxMarks,
        feedback: String(t.feedback || '').slice(0, 160),
      })),
    };

    const buildFallbackReview = () => {
      const observedPerformance: Array<{ label: string; detail: string }> = [];
      const obj = rawSummary.objectiveScore;
      const th = rawSummary.theoryScore;
      if (obj && typeof obj.total === 'number' && obj.total > 0) {
        const pct = Math.round(((obj.earned || 0) / obj.total) * 100);
        observedPerformance.push({
          label: 'Objective section',
          detail: `Scored ${obj.earned || 0}/${obj.total} marks (${pct}%) — ${obj.correct || 0} correct, ${obj.incorrect || 0} incorrect, ${obj.unanswered || 0} unanswered.`,
        });
      }
      if (th && typeof th.total === 'number' && th.total > 0) {
        const pct = Math.round(((th.earned || 0) / th.total) * 100);
        observedPerformance.push({
          label: 'Theory section',
          detail: `Earned ${th.earned || 0}/${th.total} estimated marks (${pct}%) across multi-part questions.`,
        });
      }
      const sortedTopics = [...(rawSummary.topicResults || [])].sort((a, b) => (a.percent ?? 0) - (b.percent ?? 0));
      for (const t of sortedTopics.slice(0, 3)) {
        if (t.topicTitle) {
          observedPerformance.push({
            label: t.topicTitle,
            detail: `${t.earnedMarks ?? 0}/${t.totalMarks ?? 0} marks (${t.percent ?? 0}%).`,
          });
        }
      }
      if (observedPerformance.length === 0) {
        observedPerformance.push({
          label: 'Completed attempt',
          detail: `Submitted practice attempt for ${courseTitle || 'this course'}.`,
        });
      }

      const weakest = sortedTopics.filter((t) => (t.percent ?? 100) < 80).slice(0, 3);
      const priorities = (weakest.length > 0 ? weakest : sortedTopics.slice(0, 2)).map((t, idx) => ({
        title: `Strengthen ${t.topicTitle || courseTitle}`,
        priorityLevel: idx === 0 ? 'High priority' : 'Review next',
        topicTitle: t.topicTitle || courseTitle || 'Core concepts',
      }));
      if (priorities.length === 0) {
        priorities.push({
          title: `Review missed concepts in ${courseTitle || 'this course'}`,
          priorityLevel: 'High priority',
          topicTitle: courseTitle || 'Core concepts',
        });
      }

      return {
        observedPerformance,
        hypothesisSummary:
          weakest.length > 0
            ? `Lower accuracy on ${weakest.map((w) => w.topicTitle).filter(Boolean).join(', ')} may suggest gaps in applying core definitions or distinguishing closely related concepts under timed exam conditions.`
            : 'Performance was solid across the tested topics; reviewing any missed or skipped items may help convert near-misses into full marks.',
        priorities,
      };
    };

    const prompt = `Analyze this Practice Exam attempt for "${courseTitle}".
Rules:
1. "observedPerformance": 2 to 4 concise factual observations directly evidenced in the attempt data (scores, weak topics, unanswered items, time used).
2. "hypothesisSummary": 1 to 2 sentences stating possible causes of lost marks as cautious hypotheses ("may suggest...", "could reflect...").
3. "priorities": 2 to 3 actionable revision priorities ordered by impact ("High priority" or "Review next") tied to actual topic names in the attempt.

Attempt data:
${JSON.stringify(compactSummary).slice(0, 4500)}`;

    const reviewSchema = {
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
                priorityLevel: { type: 'string', enum: ['High priority', 'Review next'] },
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
    };

    const normalizePriorityLevel = (rawLevel: unknown, idx: number): 'High priority' | 'Review next' => {
      const s = String(rawLevel || '').trim().toLowerCase();
      if (!s) return idx === 0 ? 'High priority' : 'Review next';
      if (s.startsWith('high') || s.includes('urgent') || s.includes('critical')) return 'High priority';
      if (
        s.startsWith('med') ||
        s.startsWith('rev') ||
        s.startsWith('mod') ||
        s.startsWith('low') ||
        s.startsWith('next')
      ) {
        return 'Review next';
      }
      return idx === 0 ? 'High priority' : 'Review next';
    };

    const normalizeReview = (raw: unknown) => {
      const fallback = buildFallbackReview();
      if (!raw || typeof raw !== 'object') return fallback;
      const r = raw as {
        observedPerformance?: Array<{ label?: string; detail?: string }>;
        hypothesisSummary?: string;
        priorities?: Array<{ title?: string; priorityLevel?: string; topicTitle?: string }>;
      };
      const obs = Array.isArray(r.observedPerformance)
        ? r.observedPerformance
            .filter((o) => o && (o.label || o.detail))
            .map((o) => ({ label: String(o.label || 'Observation').trim(), detail: String(o.detail || '').trim() }))
        : [];
      const prios = Array.isArray(r.priorities)
        ? r.priorities
            .filter((p) => p && (p.title || p.topicTitle))
            .map((p, idx) => ({
              title: String(p.title || p.topicTitle || 'Targeted review').trim(),
              priorityLevel: normalizePriorityLevel(p.priorityLevel, idx),
              topicTitle: String(p.topicTitle || courseTitle || 'General').trim(),
            }))
        : [];
      return {
        observedPerformance: obs.length > 0 ? obs : fallback.observedPerformance,
        hypothesisSummary:
          typeof r.hypothesisSummary === 'string' && r.hypothesisSummary.trim()
            ? r.hypothesisSummary.trim()
            : fallback.hypothesisSummary,
        priorities: prios.length > 0 ? prios : fallback.priorities,
      };
    };

    try {
      const resp = await provider.generateResponse({
        requestId,
        idempotencyKey,
        studentId: reviewQuota.aiOptions.studentId || studentId,
        studentPlan: reviewQuota.aiOptions.studentPlan,
        ecoModeActive: reviewQuota.aiOptions.ecoModeActive,
        allowPaidFallback: reviewQuota.aiOptions.allowPaidFallback,
        fallbackPreferCheap: true,
        workspaceId,
        endpointTag: 'exams.review',
        input: prompt,
        reasoningEffort: 'low',
        maxOutputTokens: 3072,
        jsonSchema: reviewSchema,
      });

      return res.json({ review: normalizeReview(parseJsonResponse(resp.text)), usage: resp.usage });
    } catch (firstErr) {
      const msg = firstErr instanceof Error ? firstErr.message.toLowerCase() : '';
      const shouldRetryJsonMode =
        msg.includes('json') ||
        msg.includes('schema') ||
        msg.includes('failed_generation') ||
        msg.includes('validate') ||
        msg.includes('unexpected token');

      if (shouldRetryJsonMode) {
        try {
          const retryResp = await provider.generateResponse({
            requestId: requestId ? `${requestId}-r` : undefined,
            studentId: reviewQuota.aiOptions.studentId || studentId,
            studentPlan: reviewQuota.aiOptions.studentPlan,
            ecoModeActive: reviewQuota.aiOptions.ecoModeActive,
            allowPaidFallback: reviewQuota.aiOptions.allowPaidFallback,
            fallbackPreferCheap: true,
            workspaceId,
            endpointTag: 'exams.review',
            input: `${prompt}\n\nIMPORTANT: Output ONLY valid JSON {"observedPerformance":[{"label":"...","detail":"..."}],"hypothesisSummary":"...","priorities":[{"title":"...","priorityLevel":"High priority","topicTitle":"..."}]}. Every priorityLevel MUST be either "High priority" or "Review next".`,
            reasoningEffort: 'low',
            maxOutputTokens: 3072,
          });
          return res.json({ review: normalizeReview(parseJsonResponse(retryResp.text)), usage: retryResp.usage });
        } catch {
          // Fall through to deterministic attempt-backed review so students always get actionable analysis
        }
      }

      console.warn('[exams.review] Upstream AI unavailable, returning attempt-backed diagnostic fallback:', firstErr);
      return res.json({ review: buildFallbackReview(), usage: null });
    }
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

