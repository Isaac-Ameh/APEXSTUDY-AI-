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
  buildDynamicTutorSystemInstruction,
  extractRoadmapPartsFromMarkdown,
  isAdvanceIntent,
  matchRequestedOutlineTopic,
  planLessonPedagogy,
  sanitizeTopicParts,
} from './ai/lessonPlanner.js';
import {
  ExamTopicDetail,
  ObjectiveBatchBlueprint,
  buildObjectiveBatchBlueprints,
  buildTopUpBatchBlueprint,
  buildTopicDetailsMap,
  chunkSourceMaterial,
  formatTopicBlueprintBlock,
  resolveAcademicLevel,
  selectBatchContextSlice,
} from './ai/examBlueprint.js';
import {
  ExamDeduplicator,
  MemoryQuestionItem,
  formatCompactAvoidMemory,
  isDuplicateTheoryQuestion,
  shuffleObjectiveOptionsBalanced,
} from './ai/examDeduper.js';
import {
  handleAuthSync,
  handleUpdateProfile,
  handleGetSubscriptionStatus,
  handleGetInvoices,
  handleCheckout,
  handleVerifyPayment,
  handlePaystackWebhook,
  handleGetAdminContacts,
  handleAdminSendContactEmails,
  handleRunStudyRemindersCron,
} from './subscriptionRouter.js';
import { attachUsageLedgerToTracker, checkQuotaAllowance } from './usageLedger.js';
import {
  handleDeleteWorkspace,
  handleListWorkspaces,
  handleSyncAllWorkspaces,
  handleUpsertWorkspace,
} from './workspaceRouter.js';
import { isSupabaseConfigured, hasSupabaseServiceRole, supabaseAdmin } from './supabaseClient.js';
import { verifyFounderRequest } from './clerkAuth.js';
import { isPaystackConfigured } from './paystack.js';
import { USD_TO_NGN_RATE } from './subscriptionEngine.js';
import {
  handleAdminSendFeedbackFollowUp,
  handleGetAdminFeedback,
  handleSubmitFeedback,
} from './feedbackRouter.js';
import {
  handleAdminCreatePartner,
  handleAdminDeletePartner,
  handleAdminListPartners,
  handleAdminMarkPartnerPaid,
  handleAdminResendPartnerInvite,
  handleAdminUpdatePartner,
  handleGetMyPartnerDashboard,
  handlePartnerAcceptTerms,
  handlePartnerUpdatePayoutDetails,
  handlePublicReferralLookup,
} from './referralService.js';
import {
  handleAdminDeleteCuratedVideo,
  handleAdminListCuratedVideos,
  handleAdminUpsertCuratedVideo,
  handleSuggestTopicVideos,
} from './videoService.js';
import {
  handleAdminListCourseRequests,
  handleBroadcastV2UpdateEmail,
  handleCloneSharedSpace,
  handleCreateSharedSpace,
  handleGenerateFlashcards,
  handleGetLeaderboard,
  handleGetNotifications,
  handleGetSharedSpace,
  handleGetV2BroadcastStatus,
  handleMarkNotificationsRead,
  handleSubmitCourseRequest,
  handleSyncLeaderboard,
  settlePreviousWeekTop3ProRewards,
} from './wave3Router.js';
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

async function extractPptxText(base64Data: string): Promise<string> {
  const buffer = Buffer.from(base64Data, 'base64');
  const zip = await JSZip.loadAsync(buffer);
  const slideFiles = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => {
      const na = parseInt(a.match(/slide(\d+)\.xml/i)?.[1] || '0', 10);
      const nb = parseInt(b.match(/slide(\d+)\.xml/i)?.[1] || '0', 10);
      return na - nb;
    });
  if (slideFiles.length === 0) {
    throw new Error('Invalid PPTX structure: no slides found.');
  }
  const slidesOut: string[] = [];
  for (let i = 0; i < slideFiles.length; i++) {
    const xml = await zip.file(slideFiles[i])!.async('string');
    const matches = xml.match(/<a:t[^>]*>([^<]*)<\/a:t>/g);
    if (matches && matches.length > 0) {
      const slideText = matches
        .map((m) => m.replace(/<a:t[^>]*>|<\/a:t>/g, ''))
        .join(' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/\s+/g, ' ')
        .trim();
      if (slideText) slidesOut.push(`Slide ${i + 1}: ${slideText}`);
    }
  }
  return slidesOut.join('\n');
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
    groqFreeKeyCount: report.freeGroqKeyCount,
    groqPaidKeyCount: report.paidGroqKeyCount,
    cerebrasConfigured: report.cerebrasConfigured,
    cerebrasKeyCount: report.cerebrasKeyCount,
    cerebrasModels: report.cerebrasModels,
    paidRoutingMode: report.paidRoutingMode,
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

if (isClerkBackendConfigured && clerkPublishableKey && clerkSecretKey) {
  const clerkAuthMiddleware = clerkMiddleware({
    publishableKey: clerkPublishableKey,
    secretKey: clerkSecretKey,
  });
  app.use('/api', (req, res, next) => {
    if (req.path.startsWith('/cron/')) {
      next();
      return;
    }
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

// Private founder-only AI provider, credential pool & live usage health endpoint
app.get('/api/ai/health', async (req, res) => {
  const founderCheck = await verifyFounderRequest(req);
  if (!founderCheck.ok) {
    return res.status(founderCheck.status).json({ error: founderCheck.error });
  }
  const orchestrator = getAiOrchestrator();
  return res.json(orchestrator.getHealthReport());
});

// Private founder-only Usage, Key Health & Paystack Revenue Analytics Dashboard
app.get('/api/admin/usage-dashboard', async (req, res) => {
  const founderCheck = await verifyFounderRequest(req);
  if (!founderCheck.ok) {
    return res.status(founderCheck.status).json({ error: founderCheck.error });
  }

  const orchestrator = getAiOrchestrator();
  const healthReport = orchestrator.getHealthReport();
  const paystackSecret = (process.env.PAYSTACK_SECRET_KEY || '').trim();
  const paystackMode: 'live' | 'test' | 'unconfigured' = !isPaystackConfigured()
    ? 'unconfigured'
    : paystackSecret.startsWith('sk_live_')
      ? 'live'
      : 'test';

  const thirtyDaysAgoIso = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

  let dataSource: 'supabase_30d' | 'memory_session' = 'memory_session';
  let totalUsers = 0;
  let activeSubscribers = { free: 0, pro: 0, plus: 0 };
  let revenue30dNgn = 0;
  let successfulPayments30d = 0;

  let usage30d = {
    totalRequests: healthReport.usageSummary.totalRequests,
    totalTokens:
      healthReport.usageSummary.totalInputTokens + healthReport.usageSummary.totalOutputTokens,
    estimatedCostUsd: healthReport.usageSummary.totalEstimatedCostUsd,
    estimatedCostNgn: healthReport.usageSummary.totalEstimatedCostNgn,
    byPlan: healthReport.usageSummary.byPlan,
    byProvider: healthReport.usageSummary.byProvider,
  };

  let recentRecords: Array<{
    timestamp: string;
    endpointTag: string;
    planId: string;
    provider: string;
    model: string;
    totalTokens: number;
    estimatedCostUsd: number;
    estimatedCostNgn: number;
    durationMs: number;
    status: string;
    credentialId?: string;
  }> = healthReport.recentUsage.slice(0, 20).map((r) => ({
    timestamp: r.timestamp,
    endpointTag: r.endpointTag,
    planId: r.studentPlan || 'free',
    provider: r.provider,
    model: r.model,
    totalTokens: r.totalTokens || r.inputTokens + r.outputTokens,
    estimatedCostUsd: r.estimatedCostUsd,
    estimatedCostNgn: r.estimatedCostNgn ?? Number((r.estimatedCostUsd * USD_TO_NGN_RATE).toFixed(4)),
    durationMs: r.durationMs,
    status: r.status,
    credentialId: r.credentialId,
  }));

  if (isSupabaseConfigured()) {
    try {
      const [profilesRes, subsRes, paymentsRes, usageRes] = await Promise.all([
        supabaseAdmin.from('user_profiles').select('id', { count: 'exact', head: true }),
        supabaseAdmin
          .from('user_subscriptions')
          .select('plan_id, status')
          .eq('status', 'active'),
        supabaseAdmin
          .from('payment_transactions')
          .select('amount_ngn, status')
          .eq('status', 'success')
          .gte('created_at', thirtyDaysAgoIso),
        supabaseAdmin
          .from('ai_usage_records')
          .select(
            'timestamp, endpoint_tag, plan_id, provider, model, total_tokens, input_tokens, output_tokens, estimated_cost_usd, estimated_cost_ngn, duration_ms, status'
          )
          .gte('timestamp', thirtyDaysAgoIso)
          .order('timestamp', { ascending: false })
          .limit(2000),
      ]);

      if (!profilesRes.error && typeof profilesRes.count === 'number') {
        totalUsers = profilesRes.count;
      }

      if (!subsRes.error && Array.isArray(subsRes.data)) {
        for (const row of subsRes.data) {
          const pid: 'free' | 'pro' | 'plus' =
            row.plan_id === 'pro' ? 'pro' : row.plan_id === 'plus' ? 'plus' : 'free';
          activeSubscribers[pid] += 1;
        }
      }

      if (!paymentsRes.error && Array.isArray(paymentsRes.data)) {
        successfulPayments30d = paymentsRes.data.length;
        for (const p of paymentsRes.data) {
          revenue30dNgn += Number(p.amount_ngn || 0);
        }
      }

      if (!usageRes.error && Array.isArray(usageRes.data)) {
        dataSource = 'supabase_30d';
        const byPlan = {
          free: { requests: 0, tokens: 0, estimatedCostUsd: 0, estimatedCostNgn: 0 },
          pro: { requests: 0, tokens: 0, estimatedCostUsd: 0, estimatedCostNgn: 0 },
          plus: { requests: 0, tokens: 0, estimatedCostUsd: 0, estimatedCostNgn: 0 },
        };
        const byProvider: Record<
          string,
          { requests: number; tokens: number; estimatedCostUsd: number; estimatedCostNgn: number }
        > = {};

        let totalTokens = 0;
        let totalCostUsd = 0;
        let totalCostNgn = 0;

        for (const row of usageRes.data) {
          const tokens =
            Number(row.total_tokens || 0) ||
            Number(row.input_tokens || 0) + Number(row.output_tokens || 0);
          const costUsd = Number(row.estimated_cost_usd || 0);
          const costNgn =
            Number(row.estimated_cost_ngn || 0) || Number((costUsd * USD_TO_NGN_RATE).toFixed(4));
          totalTokens += tokens;
          totalCostUsd += costUsd;
          totalCostNgn += costNgn;

          const planKey: 'free' | 'pro' | 'plus' =
            row.plan_id === 'pro' || row.plan_id === 'plus' ? row.plan_id : 'free';
          byPlan[planKey].requests += 1;
          byPlan[planKey].tokens += tokens;
          byPlan[planKey].estimatedCostUsd += costUsd;
          byPlan[planKey].estimatedCostNgn += costNgn;

          const provKey = String(row.provider || 'unknown');
          if (!byProvider[provKey]) {
            byProvider[provKey] = { requests: 0, tokens: 0, estimatedCostUsd: 0, estimatedCostNgn: 0 };
          }
          byProvider[provKey].requests += 1;
          byProvider[provKey].tokens += tokens;
          byProvider[provKey].estimatedCostUsd += costUsd;
          byProvider[provKey].estimatedCostNgn += costNgn;
        }

        for (const bucket of Object.values(byPlan)) {
          bucket.estimatedCostUsd = Number(bucket.estimatedCostUsd.toFixed(6));
          bucket.estimatedCostNgn = Number(bucket.estimatedCostNgn.toFixed(2));
        }
        for (const bucket of Object.values(byProvider)) {
          bucket.estimatedCostUsd = Number(bucket.estimatedCostUsd.toFixed(6));
          bucket.estimatedCostNgn = Number(bucket.estimatedCostNgn.toFixed(2));
        }

        usage30d = {
          totalRequests: usageRes.data.length,
          totalTokens,
          estimatedCostUsd: Number(totalCostUsd.toFixed(6)),
          estimatedCostNgn: Number(totalCostNgn.toFixed(2)),
          byPlan,
          byProvider,
        };

        if (usageRes.data.length > 0) {
          recentRecords = usageRes.data.slice(0, 20).map((row) => {
            const costUsd = Number(row.estimated_cost_usd || 0);
            const costNgn =
              Number(row.estimated_cost_ngn || 0) || Number((costUsd * USD_TO_NGN_RATE).toFixed(4));
            return {
              timestamp: String(row.timestamp || new Date().toISOString()),
              endpointTag: String(row.endpoint_tag || 'ai.request'),
              planId: String(row.plan_id || 'free'),
              provider: String(row.provider || 'groq'),
              model: String(row.model || ''),
              totalTokens:
                Number(row.total_tokens || 0) ||
                Number(row.input_tokens || 0) + Number(row.output_tokens || 0),
              estimatedCostUsd: costUsd,
              estimatedCostNgn: costNgn,
              durationMs: Number(row.duration_ms || 0),
              status: String(row.status || 'completed'),
            };
          });
        }
      }
    } catch (err) {
      console.warn(
        '[Admin Dashboard] Supabase query failed, falling back to live memory tracker:',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  const netMarginNgn = Number((revenue30dNgn - usage30d.estimatedCostNgn).toFixed(2));
  const netMarginPct =
    revenue30dNgn > 0 ? Number(((netMarginNgn / revenue30dNgn) * 100).toFixed(1)) : null;

  return res.json({
    ok: true,
    generatedAt: new Date().toISOString(),
    founderEmail: founderCheck.email,
    dataSource,
    usdToNgnRate: USD_TO_NGN_RATE,
    routing: {
      freeGroqKeyCount: healthReport.freeGroqKeyCount,
      paidGroqKeyCount: healthReport.paidGroqKeyCount,
      cerebrasConfigured: healthReport.cerebrasConfigured,
      cerebrasKeyCount: healthReport.cerebrasKeyCount,
      cerebrasModels: healthReport.cerebrasModels,
      paidRoutingMode: healthReport.paidRoutingMode,
      geminiConfigured: healthReport.geminiConfigured,
      geminiPolicy: 'pro_and_plus_only',
      activeFallbackProvider: healthReport.activeFallbackProvider,
      paystackMode,
      primaryHealth: healthReport.primary.health,
      credentials: healthReport.primary.credentials,
    },
    business30d: {
      totalUsers,
      activeSubscribers,
      revenue30dNgn,
      successfulPayments30d,
      aiSpend30dUsd: usage30d.estimatedCostUsd,
      aiSpend30dNgn: usage30d.estimatedCostNgn,
      netMarginNgn,
      netMarginPct,
    },
    usage30d,
    liveSessionSummary: healthReport.usageSummary,
    recentRecords,
  });
});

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
    return res.status(formatted.status).json({
      error: formatted.message,
      code: formatted.code,
      category: formatted.category,
      retryable: formatted.retryable,
    });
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

// Student Feedback Submission & Private Founder Feedback Inbox
app.post('/api/feedback', handleSubmitFeedback);
app.get('/api/admin/feedback', handleGetAdminFeedback);
app.post('/api/admin/feedback/followup', handleAdminSendFeedbackFollowUp);

// Private Founder Student Contacts & Scheduled Study Reminders Cron
app.get('/api/admin/contacts', handleGetAdminContacts);
app.post('/api/admin/contacts/email', handleAdminSendContactEmails);
app.get('/api/cron/study-reminders', handleRunStudyRemindersCron);
app.post('/api/cron/study-reminders', handleRunStudyRemindersCron);

// Campus Ambassadors & Tutorial Partners (Referral Lookup, Hidden Partner Self-View, Founder Admin)
app.get('/api/referrals/lookup', handlePublicReferralLookup);
app.get('/api/partner/me', handleGetMyPartnerDashboard);
app.post('/api/partner/accept-terms', handlePartnerAcceptTerms);
app.put('/api/partner/payout-details', handlePartnerUpdatePayoutDetails);
app.get('/api/admin/partners', handleAdminListPartners);
app.post('/api/admin/partners', handleAdminCreatePartner);
app.patch('/api/admin/partners/:id', handleAdminUpdatePartner);
app.delete('/api/admin/partners/:id', handleAdminDeletePartner);
app.post('/api/admin/partners/:id/mark-paid', handleAdminMarkPartnerPaid);
app.post('/api/admin/partners/:id/resend-invite', handleAdminResendPartnerInvite);

// Verified Topic Video Recommendations & Private Founder Video Manager
app.get('/api/videos/suggest', handleSuggestTopicVideos);
app.get('/api/admin/videos', handleAdminListCuratedVideos);
app.post('/api/admin/videos', handleAdminUpsertCuratedVideo);
app.delete('/api/admin/videos/:id', handleAdminDeleteCuratedVideo);

// Wave 3 & V2: Smart Flashcards, Full-School Weekly Leaderboard, Top-3 Pro Rewards, Notifications & Course Requests
app.post('/api/flashcards/generate', handleGenerateFlashcards);
app.post('/api/leaderboard/sync', handleSyncLeaderboard);
app.get('/api/leaderboard', handleGetLeaderboard);
app.post('/api/shared-spaces', handleCreateSharedSpace);
app.get('/api/shared-spaces/:code', handleGetSharedSpace);
app.post('/api/shared-spaces/:code/clone', handleCloneSharedSpace);
app.get('/api/notifications', handleGetNotifications);
app.post('/api/notifications/read', handleMarkNotificationsRead);
app.post('/api/course-requests', handleSubmitCourseRequest);
app.get('/api/admin/course-requests', handleAdminListCourseRequests);
app.get('/api/admin/broadcast-v2-update/status', handleGetV2BroadcastStatus);
app.post('/api/admin/broadcast-v2-update', handleBroadcastV2UpdateEmail);

// Automatic Monday Top-3 Free Pro settlement check (idempotent across restarts)
void settlePreviousWeekTop3ProRewards().catch(() => undefined);
setInterval(() => {
  void settlePreviousWeekTop3ProRewards().catch(() => undefined);
}, 60 * 60 * 1000).unref();

// 1. Extract & validate uploaded material
app.post('/api/materials/extract', async (req, res) => {
  const provider = getAiProvider();
  try {
    const {
      filename,
      mimeType,
      base64Data,
      textContent,
      fileRole,
      originalFileSizeBytes,
      clientExtracted,
      pageCount,
      scannedSampleImages,
    } = req.body as {
      filename: string;
      mimeType: string;
      base64Data?: string;
      textContent?: string;
      fileRole?: 'notes' | 'outline' | 'past_questions';
      originalFileSizeBytes?: number;
      clientExtracted?: boolean;
      pageCount?: number;
      scannedSampleImages?: Array<{ mimeType: string; base64: string; pageNumber?: number }>;
    };

    if (!filename) {
      return res.status(400).json({ error: 'Filename is required.' });
    }

    const estimatedBytes = base64Data
      ? Math.floor((base64Data.length * 3) / 4)
      : Buffer.byteLength(textContent || '', 'utf8');
    const effectiveSizeBytes = Math.max(
      typeof originalFileSizeBytes === 'number' && Number.isFinite(originalFileSizeBytes)
        ? Math.floor(originalFileSizeBytes)
        : 0,
      estimatedBytes
    );
    const uploadQuota = await checkQuotaAllowance(req, {
      kind: 'material_upload',
      sizeBytes: effectiveSizeBytes,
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
    const isPptx =
      mimeType === 'application/vnd.openxmlformats-officedocument.presentationml.presentation' ||
      lowerName.endsWith('.pptx');
    const isPdf = mimeType === 'application/pdf' || lowerName.endsWith('.pdf');
    const isImage = mimeType.startsWith('image/');

    const roleLabel =
      fileRole === 'outline'
        ? 'Official syllabus'
        : fileRole === 'past_questions'
          ? 'Past questions'
          : 'Lecture notes';

    if (!isTextLike && !isDocx && !isPptx && !isPdf && !isImage) {
      return res.json({
        status: 'failed',
        label: 'Unsupported file format',
        errorMessage: 'Supported formats: PDF, DOCX, PPTX, TXT, MD, PNG, JPG, or WEBP.',
      });
    }

    // Fast path: browser already extracted clean text locally (PDF, DOCX, PPTX, or TXT)
    if (clientExtracted && typeof textContent === 'string' && textContent.trim().length >= 20) {
      const cleaned = textContent.trim();
      const wordCount = cleaned.split(/\s+/).filter(Boolean).length;
      const unitLabel =
        typeof pageCount === 'number' && pageCount > 0
          ? isPptx
            ? `${pageCount} slides`
            : `${pageCount} pages`
          : `${wordCount.toLocaleString()} words`;
      return res.json({
        status: 'extracted',
        extractedText: cleaned.slice(0, 28000),
        label: `Extracted · ${unitLabel} · ${roleLabel}`,
      });
    }

    // Scanned PDF path: browser rendered key opening pages as lightweight JPEG images for OCR
    if (isPdf && Array.isArray(scannedSampleImages) && scannedSampleImages.length > 0) {
      const mediaQuota = await checkQuotaAllowance(req, { kind: 'media_turn' });
      if (!mediaQuota.allowed) {
        return res.status(mediaQuota.status).json({
          error: mediaQuota.message,
          code: mediaQuota.code,
          limitType: mediaQuota.limitType,
          usage: mediaQuota.usage,
        });
      }

      const validSamples = scannedSampleImages
        .filter((s) => s && typeof s.base64 === 'string' && s.base64.length > 64)
        .slice(0, 3);

      if (validSamples.length > 0) {
        const ocrPrompt = `These are key opening / table-of-contents pages rendered from a scanned academic PDF ("${filename}", ${pageCount ? `${pageCount} pages total, ` : ''}role: ${fileRole || 'notes'}).
If the pages are blank or completely illegible, set readable=false and give a short reason in reasonIfUnreadable (otherwise set reasonIfUnreadable to "").
Otherwise set readable=true, set unitSummary (e.g. "${pageCount ? `${pageCount} scanned pages (key pages read)` : `${validSamples.length} scanned pages read`}"), and transcribe/summarize all visible headings, table of contents, topics, definitions, formulas, and questions into extractedText.`;

        const ocrSchema = {
          name: 'material_extraction',
          strict: true,
          schema: {
            type: 'object',
            properties: {
              readable: { type: 'boolean' },
              reasonIfUnreadable: { type: 'string' },
              unitSummary: { type: 'string' },
              extractedText: { type: 'string' },
            },
            required: ['readable', 'reasonIfUnreadable', 'unitSummary', 'extractedText'],
            additionalProperties: false,
          },
        };

        const imageParts: AIContentPart[] = validSamples.map((img) => ({
          type: 'input_image',
          imageUrl: `data:${(img.mimeType || 'image/jpeg').replace(/^image\/jpg$/i, 'image/jpeg')};base64,${img.base64}`,
        }));
        imageParts.push({ type: 'input_text', text: ocrPrompt });

        const aiResponse = await provider.generateResponse({
          requestId: req.body?.requestId,
          idempotencyKey: req.body?.idempotencyKey,
          studentId: uploadQuota.aiOptions.studentId || req.body?.studentId,
          studentPlan: uploadQuota.aiOptions.studentPlan,
          ecoModeActive: uploadQuota.aiOptions.ecoModeActive,
          allowPaidFallback: uploadQuota.aiOptions.allowPaidFallback,
          fallbackPreferCheap: uploadQuota.aiOptions.fallbackPreferCheap,
          workspaceId: req.body?.workspaceId,
          endpointTag: 'materials.extract.scanned_pdf',
          input: [{ role: 'user', content: imageParts }],
          jsonSchema: ocrSchema,
        });

        const parsed = parseJsonResponse<{
          readable?: boolean;
          reasonIfUnreadable?: string | null;
          unitSummary?: string | null;
          extractedText?: string;
        }>(aiResponse.text);

        if (parsed.readable && parsed.extractedText?.trim()) {
          const partialNote =
            pageCount && pageCount > validSamples.length
              ? `Scanned PDF (${validSamples.length} of ${pageCount} key pages read)`
              : parsed.unitSummary || 'Scanned PDF';
          return res.json({
            status: 'extracted',
            extractedText: parsed.extractedText.slice(0, 28000),
            label: `Extracted · ${partialNote} · ${roleLabel}`,
          });
        }
      }

      return res.json({
        status: 'failed',
        label: 'Scanned PDF could not be read clearly',
        errorMessage:
          'This PDF appears to be a scanned image without selectable text. You can skip uploading it and paste your course topics below—ApexStudy will generate your outline for you.',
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
      return res.json({
        status: 'extracted',
        extractedText: raw.slice(0, 28000),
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
            errorMessage: 'No readable text found in this DOCX file. You can paste your course topics below instead.',
          });
        }
        const wordCount = text.split(/\s+/).length;
        return res.json({
          status: 'extracted',
          extractedText: text.slice(0, 28000),
          label: `Extracted · ${wordCount.toLocaleString()} words · ${roleLabel}`,
        });
      } catch {
        return res.json({
          status: 'failed',
          label: 'Corrupted or unreadable DOCX file',
          errorMessage: 'Could not read this DOCX file. Try re-saving it or pasting your course topics below.',
        });
      }
    }

    if (isPptx) {
      if (!base64Data) {
        return res.status(400).json({ error: 'Missing file payload.' });
      }
      try {
        const text = (await extractPptxText(base64Data)).trim();
        if (text.length < 20) {
          return res.json({
            status: 'failed',
            label: 'No readable text found in slides',
            errorMessage: 'This PowerPoint appears image-only. Try pasting your course topics below instead.',
          });
        }
        const slideCount = text.split('\n').filter((l) => l.startsWith('Slide ')).length;
        return res.json({
          status: 'extracted',
          extractedText: text.slice(0, 28000),
          label: `Extracted · ${slideCount || 'Processed'} slides · ${roleLabel}`,
        });
      } catch {
        return res.json({
          status: 'failed',
          label: 'Corrupted or unreadable PPTX file',
          errorMessage: 'Could not read this PowerPoint file. Try exporting as PDF or pasting your course topics below.',
        });
      }
    }

    if (!base64Data) {
      return res.status(400).json({ error: 'Missing file data for extraction.' });
    }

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
          const fullExtracted = `${headerBlock}${combinedText}`.slice(0, 28000);
          return res.json({
            status: 'extracted',
            extractedText: fullExtracted,
            label: `Extracted · ${totalPages} pages · ${roleLabel}`,
          });
        }
      } catch {
        // Fall through cleanly below
      }

      // Never pass raw application/pdf into input_image (vision models reject PDFs as images!)
      if (!provider.extractFileWithUpload) {
        return res.json({
          status: 'failed',
          label: 'Scanned or password-protected PDF',
          errorMessage:
            'No selectable text was found in this PDF (it may be scanned or password-protected). You can paste your course topics below and let ApexStudy generate your outline.',
        });
      }
    }

    const extractPrompt = `Inspect this uploaded academic photo/document ("${filename}", declared role: ${fileRole || 'notes'}).
If the image is completely blurry, blank, or totally illegible, set readable=false and explain briefly in reasonIfUnreadable (otherwise set reasonIfUnreadable to "").
Otherwise set readable=true, set unitSummary (e.g., "1 outline photo", "1 past-question page", or "1 handwritten page"), and carefully transcribe all visible headings, course outlines, numbered topics, past questions, formulas, and definitions verbatim into extractedText.`;

    const extractSchema = {
      name: 'material_extraction',
      strict: true,
      schema: {
        type: 'object',
        properties: {
          readable: { type: 'boolean' },
          reasonIfUnreadable: { type: 'string' },
          unitSummary: { type: 'string' },
          extractedText: { type: 'string' },
        },
        required: ['readable', 'reasonIfUnreadable', 'unitSummary', 'extractedText'],
        additionalProperties: false,
      },
    };

    const normalizedImageMime = (mimeType || 'image/jpeg').replace(/^image\/jpg$/i, 'image/jpeg');

    const aiResponse =
      isPdf && provider.extractFileWithUpload
        ? await provider.extractFileWithUpload({
            filename,
            mimeType: 'application/pdf',
            base64Data,
            prompt: extractPrompt,
            jsonSchema: extractSchema,
            studentPlan: uploadQuota.aiOptions.studentPlan,
            allowPaidFallback: uploadQuota.aiOptions.allowPaidFallback,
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
                    imageUrl: `data:${normalizedImageMime};base64,${base64Data}`,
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
      extractedText: parsed.extractedText.slice(0, 28000),
      label: `Extracted · ${parsed.unitSummary || 'Processed'} · ${roleLabel}`,
    });
  } catch (err) {
    const formatted = provider.handleProviderError(err);
    return res.status(formatted.status).json({
      error: formatted.message,
      code: formatted.code,
      category: formatted.category,
      retryable: formatted.retryable,
    });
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
    const totalExtractedChars = usable.reduce((sum, m) => sum + (m.extractedText || '').trim().length, 0);
    const totalNonEmptyLines = usable.reduce(
      (sum, m) =>
        sum +
        (m.extractedText || '')
          .split(/\n+/)
          .map((l) => l.trim())
          .filter(Boolean).length,
      0
    );
    const allPastedShortDescription =
      usable.length > 0 &&
      usable.every((m) => {
        const lower = (m.filename || '').toLowerCase();
        return (
          lower.includes('pasted') ||
          lower.includes('description') ||
          lower.endsWith('.txt')
        );
      }) &&
      totalExtractedChars < 320 &&
      totalNonEmptyLines < 3;

    const hasOfficialOutline = !allPastedShortDescription && usable.some((m) => m.role === 'outline');
    const hasPastQuestions = usable.some((m) => m.role === 'past_questions');

    const perFileLimit = usable.length <= 2 ? 12000 : usable.length <= 4 ? 7500 : 5000;
    const materialBlock = usable
      .map((m) => `--- FILE: ${m.filename} (role: ${m.role}) ---\n${(m.extractedText || '').slice(0, perFileLimit)}`)
      .join('\n\n')
      .slice(0, 32000);

    const hasSubstantialMaterials = usable.length > 0 && !allPastedShortDescription;
    const studentDescriptionNote = allPastedShortDescription
      ? `\nStudent's course description / study goal: "${usable
          .map((m) => (m.extractedText || '').trim())
          .join(' ')
          .trim()}"\nTreat this description as the student's broad goal — DO NOT return just 1 topic! Build a full, logical, step-by-step university course outline (8 to 14 distinct topics) that covers this entire subject or every area they mentioned.`
      : '';

    const prompt = hasSubstantialMaterials
      ? `You are structuring a clear, logical study outline for "${workspaceName}"${courseCode ? ` (${courseCode})` : ''}${institutionContext ? `, context: ${institutionContext}` : ''} based DIRECTLY on the uploaded document(s) below.
${
  hasOfficialOutline
    ? 'An official syllabus/outline was supplied. Preserve EVERY topic, unit, and chapter in its exact order without merging or skipping topics.'
    : 'Build the topic sequence STRICTLY from the actual sections, headings, structure, and contents of the uploaded document(s). Do NOT invent unrelated textbook chapters, and NEVER collapse an entire course into just 1 topic!'
}
${
  hasPastQuestions
    ? 'Past questions/CAs are supplied: ensure every distinct exam topic tested in the past questions is explicitly represented in the outline with its past-question source reference.'
    : ''
}

Important sizing & grounding rules:
- Match the true nature and length of the uploaded material: a focused document (proposal, handbook, report, short handout) should typically have **4 to 8 crisp, document-faithful topics** covering its actual sections; a full-semester lecture pack or textbook should have **8 to 20+ topics**.
- Name topics after the **actual content and terminology inside the uploaded document** (e.g., real plan tiers, sections, chapters, or concepts from the file) rather than generic abstract titles.
- Keep each topic focused enough for one clear step-by-step study lesson, ordered logically from foundations/overview to specific details and applications, with **zero overlap** between adjacent topics.

Uploaded materials:
${materialBlock}

Return all ordered topics with:
- \`title\`: clear, concrete topic title anchored directly in the uploaded material
- \`summary\`: crisp 1–2 sentence scope statement naming the exact document details/sub-concepts belonging ONLY to this topic
- \`parts\`: an ordered array of **2 to 3 concise, sequential Part titles** derived strictly from this topic's own scope in the document with ZERO overlap with later topics
- \`sourceRef\`: exact filename and section/page reference from the uploaded material.`
      : `You are structuring a complete, logical university study outline for "${workspaceName}" (${courseCode || 'no code'}, context: ${institutionContext || 'University level'}).${studentDescriptionNote}

Important sizing & scope rules:
- Propose a realistic, well-ordered topic sequence covering the full subject (typically **8 to 14 distinct topics** for a course, or 4 to 7 topics if the student asked for a very specific narrow sub-topic — NEVER return just 1 single topic for a broad course request!).
- Keep each topic focused enough for one clear step-by-step study lesson, ordered logically from foundations to advanced applications, with **clear non-overlapping boundaries** between adjacent topics.

Return all ordered topics with:
- \`title\`: clear topic title
- \`summary\`: crisp 1–2 sentence scope statement naming the specific sub-concepts belonging ONLY to this topic
- \`parts\`: an ordered array of **2 to 3 concise, sequential Part titles** (e.g. \`["Core Definition & Purpose", "Key Components & Structure", "Worked Applications & Controls"]\`) derived strictly from this topic's own scope with ZERO overlap with later topics
- \`sourceRef\`: concise curriculum reference.`;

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
                  parts: {
                    type: 'array',
                    items: { type: 'string' },
                  },
                  sourceRef: { type: 'string' },
                },
                required: ['title', 'summary', 'parts', 'sourceRef'],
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
      topics?: Array<{ title: string; summary: string; parts?: string[]; sourceRef: string }>;
    }>(response.text);

    const rawTopics = (parsed.topics || []).slice(0, 32);
    const allTitles = rawTopics.map((t) => t.title || '');
    const sanitizedTopics = rawTopics.map((t, idx) => ({
      title: t.title,
      summary: t.summary,
      parts: sanitizeTopicParts({
        rawParts: t.parts,
        currentTopicIndex: idx + 1,
        currentTopicTitle: t.title,
        currentTopicSummary: t.summary,
        outlineTitles: allTitles,
      }),
      sourceRef: t.sourceRef,
    }));

    return res.json({
      origin: hasOfficialOutline ? 'provided' : 'inferred',
      topics: sanitizedTopics,
      usage: response.usage,
    });
  } catch (err) {
    const formatted = provider.handleProviderError(err);
    return res.status(formatted.status).json({
      error: formatted.message,
      code: formatted.code,
      category: formatted.category,
      retryable: formatted.retryable,
    });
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
    return res.status(formatted.status).json({
      error: formatted.message,
      code: formatted.code,
      category: formatted.category,
      retryable: formatted.retryable,
    });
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
    return res.status(formatted.status).json({
      error: formatted.message,
      code: formatted.code,
      category: formatted.category,
      retryable: formatted.retryable,
    });
  }
});

const APEX_STATE_PREFIX = '<!--APEX_STATE:';

function buildRelevantEvidence(
  materials: Array<{ filename: string; role: string; extractedText?: string; status: string }>,
  queryText: string,
  topicIndex = 1,
  totalTopics = 1
): string {
  const usable = (materials || []).filter((m) => m.status === 'extracted' && m.extractedText);
  if (usable.length === 0) return 'No uploaded materials are attached to this workspace yet.';

  const keywords = queryText
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4);

  const perFileBudget = usable.length === 1 ? 5600 : usable.length === 2 ? 3200 : 2200;
  const chunks: string[] = [];

  for (const m of usable) {
    const text = (m.extractedText || '').trim();
    if (text.length <= perFileBudget) {
      chunks.push(`[Source: ${m.filename} (${m.role})]\n${text}`);
      continue;
    }

    // Split into meaningful blocks (fallback to ~700-char windows if single-newline DOCX/PDF)
    let sections = text.split(/\n{2,}/).map((s) => s.trim()).filter(Boolean);
    if (sections.length < 4) {
      sections = [];
      for (let pos = 0; pos < text.length; pos += 700) {
        sections.push(text.slice(pos, pos + 750).trim());
      }
    }

    const totalSections = sections.length;
    const expectedSectionIdx = Math.min(
      totalSections - 1,
      Math.max(0, Math.floor(((Math.max(1, topicIndex) - 1) / Math.max(1, totalTopics)) * totalSections))
    );

    const scored = sections.map((sec, idx) => {
      const lower = sec.toLowerCase();
      // Always give gentle weight to opening context + proportional topic position
      let score = idx === 0 ? 4 : idx === 1 ? 2 : 0;
      if (Math.abs(idx - expectedSectionIdx) <= 1) score += 2;
      for (const kw of keywords) {
        if (lower.includes(kw)) score += 3;
      }
      return { sec, idx, score };
    });

    scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
    const chosenIndices = new Set<number>([0]);
    for (const item of scored) {
      if (chosenIndices.size >= 8) break;
      chosenIndices.add(item.idx);
    }

    const picked = Array.from(chosenIndices)
      .sort((a, b) => a - b)
      .map((i) => sections[i])
      .join('\n\n')
      .slice(0, perFileBudget);

    chunks.push(`[Source: ${m.filename} (${m.role})]\n${picked}`);
  }

  return chunks.join('\n\n---\n\n').slice(0, 6800);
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

const TUTOR_SYSTEM_INSTRUCTION = buildDynamicTutorSystemInstruction(planLessonPedagogy({}));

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
      easyMode,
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
      topicParts,
      currentPartIndex,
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
      easyMode?: boolean;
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
      topicParts?: string[];
      currentPartIndex?: number;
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
      `${topicTitle || ''} ${topicSummary || ''} ${studentMessage || ''} ${(revisionPriorities || []).join(' ')} ${revisionEvidenceHint}`,
      topicIndex || 1,
      totalTopics || 1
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

    const hasUploadedMaterials = usableMaterials.length > 0;
    const isLikelyAcademicExamCourse = Boolean(
      (courseCode && /\b[A-Z]{2,4}\s*\d{2,3}\b/i.test(courseCode)) ||
        (institutionContext && /university|college|100|200|300|400|500|jamb|waec|semester|undergraduate|postgraduate|faculty/i.test(institutionContext)) ||
        usableMaterials.some((m) => m.role === 'past_questions' || m.role === 'outline')
    );

    const sourceGroundingRule = hasUploadedMaterials
      ? `SOURCE-FIRST GROUNDING RULE (CRITICAL):
- The user uploaded real source material(s) in RETRIEVED WORKSPACE SOURCE EVIDENCE below. Teach DIRECTLY from the actual facts, sections, names, plan tiers, figures, clauses, and terminology inside those uploaded file(s) FIRST!
- NEVER replace their actual document with generic textbook lecturing or made-up examples when real details exist in the uploaded file.
- ${
          isLikelyAcademicExamCourse
            ? 'Connect the uploaded material cleanly to exam-ready clarity and key terminology.'
            : 'Because this looks like a real-world or non-exam document (e.g., proposal, handbook, guide, or report), keep the tone practical, structured, and faithful to the document—do NOT insert irrelevant "university examiner marking tips" or "memorise for marks" filler!'
        }`
      : '';

    const arrangedStructureRule = `ARRANGED LOGICAL LESSON LAYOUT (FOLLOW CLEANLY ON EVERY TEACHING PART):
1. Open with a clear heading: \`Part X – <Exact Part Title>\`
2. **Plain-English overview** — 1 crisp, friendly paragraph anchoring what this Part means and why it matters${hasUploadedMaterials ? ' in the uploaded document' : ''}.
3. **Learning objectives** — 2–3 concise bullet points naming what the learner will understand by the end of this Part.
4. **Logical step-by-step explanation** — numbered sub-sections (\`1.\`, \`2.\`, \`3.\`) unfolding the core concepts smoothly from foundation to detail${hasUploadedMaterials ? ', citing the real details, sections, and figures from the uploaded material' : ', with clear concrete examples'}.
5. **Focused visual or worked example** — at most ONE well-chosen interactive block ONLY when it genuinely clarifies this Part (always BEFORE the quiz, with clean concise nodes).
6. **Quick understanding check** — ONE unified \`apex-quiz\` card at the very end + a crisp 1-line preview of the exact next Part.`;

    const activeStyle = learningStyle || 'step_by_step';
    const styleDirectiveMap: Record<string, string> = {
      step_by_step: `ACTIVE LEARNING STYLE — SIMPLE, STRUCTURED & SUBSTANTIAL STEP-BY-STEP:
- Follow the arranged logical layout: open with a plain-English overview and 2–3 learning objectives, then build smoothly into thorough, clearly organized substance.
- If starting Part 1, open with a brief 2–3 line roadmap of the Parts (all scoped strictly within this Topic) and teach Part 1 thoroughly before advancing.
- Include ONE well-chosen interactive visual or structured block ONLY if it makes this concept clearer (always placed BEFORE the end-of-Part check).
- Conclude at the very end with a grounded check matching the assessment style (1–3 objective questions in \`apex-quiz\` OR 1–2 concise written questions) and invite them to move on once it clicks.`,
      interactive_quiz: `ACTIVE LEARNING STYLE — STRUCTURED STAGED MASTERY WITH ACTIVE CHECKS:
- Teach ONE Part of the topic thoroughly and logically per turn—starting from a plain-English overview and learning objectives, then unpacking clear, well-arranged substance in flowing prose and numbered sub-sections (never a shallow skim, never generic filler).
- Pair your lesson with:
  1. ONE subject-accurate interactive visual or study block when it genuinely clarifies the concept (placed BEFORE the quiz!), AND
  2. A grounded check at the VERY END matching the assessment style inside ONE \`apex-quiz\` card.
- End by naming the exact next Part within this Topic (never promising a different Topic from the outline) and inviting them to complete the check.`,
      exam_focused: `ACTIVE LEARNING STYLE — ORGANIZED EXAM MASTERY:
- Deliver substantial, well-structured depth organized around high-yield distinctions, key definitions, and common mistakes.
- Follow the arranged logical layout: plain-English overview → learning objectives → numbered core breakdown with worked examples and key terminology.
- Include a subject-matched interactive block when helpful (BEFORE the check), PLUS a grounded check inside ONE \`apex-quiz\` card.`,
      deep_rigorous: `ACTIVE LEARNING STYLE — DEEP & AUTHORITATIVE BREAKDOWN:
- Start with a sharp, lucid plain-English framing and learning objectives, then deliver comprehensive, authoritative rigor: complete principles, derivations/proofs (\`apex-proof\`), authoritative statutory/case reasoning (\`apex-case\`), worked examples, boundary conditions, and exceptions.
- Include a discipline-accurate visual or structured model when it sharpens understanding (BEFORE the check), and finish with a challenging grounded synthesis check in ONE \`apex-quiz\` card.`,
    };
    const easyModeDirective = easyMode
      ? `EASY MODE ACTIVE (STUDENT REQUESTED SIMPLER EXPLANATIONS — CRITICAL):
- Explain everything in warm, plain everyday English with short paragraphs (2–3 sentences max) and crisp scannable bullets.
- Whenever introducing a technical term, immediately define it in plain words or one relatable everyday Nigerian analogy before using it.
- Break any formula or code step into tiny, bite-sized steps with zero assumed background—while still keeping all facts 100% accurate to the uploaded course notes and exam essentials.`
      : '';

    const activeStyleDirective = [
      sourceGroundingRule,
      easyModeDirective,
      arrangedStructureRule,
      styleDirectiveMap[activeStyle] || styleDirectiveMap.step_by_step,
    ]
      .filter(Boolean)
      .join('\n\n');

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

    // Guardrail: never let a fresh topic with zero prior tutor lessons jump straight to Part 2 via 'continue'
    const hasPriorTutorLesson = (recentHistory || []).some(
      (h) =>
        (h.role === 'tutor' || h.role === 'assistant') &&
        Boolean((h.text || '').trim()) &&
        !/^welcome in!/i.test((h.text || '').trim())
    );
    const rawLessonMode = lessonMode || (topicStatus === 'in_progress' ? 'continue' : 'start');
    const effectiveLessonMode =
      rawLessonMode === 'continue' && !hasPriorTutorLesson && currentPartIndex === undefined
        ? 'start'
        : rawLessonMode;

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

    const safeOutline = Array.isArray(outlineTitles) ? outlineTitles : [];
    const earlierTopics = safeOutline.slice(0, Math.max(0, topIdx - 1));
    const upcomingTopics = safeOutline.slice(Math.max(0, topIdx));
    const nextTopicTitle = upcomingTopics[0] || '';

    // Server-authoritative structured Part tracking for the current Topic
    const lockedParts = sanitizeTopicParts({
      rawParts: topicParts,
      currentTopicIndex: topIdx,
      currentTopicTitle: topTitle,
      currentTopicSummary: topicSummary,
      outlineTitles: safeOutline,
    });
    const prevPartIdx =
      typeof currentPartIndex === 'number' && Number.isFinite(currentPartIndex) && currentPartIndex >= 0
        ? Math.floor(currentPartIndex)
        : 0;

    const studentWantsToAdvance = reqType === 'chat' && !revisionContext && isAdvanceIntent(studentMessage || '');
    const isCustomStudentMessage =
      reqType === 'chat' && !revisionContext && !studentWantsToAdvance && Boolean((studentMessage || '').trim());
    const matchedOutlineJump = isCustomStudentMessage
      ? matchRequestedOutlineTopic(studentMessage || '', safeOutline)
      : null;

    let targetPartIndex = prevPartIdx;
    let shouldAdvanceToNextTopic = false;

    if (reqType === 'lesson') {
      if (effectiveLessonMode === 'start' || effectiveLessonMode === 'restart') {
        targetPartIndex = 0;
      } else if (effectiveLessonMode === 'continue' && lockedParts.length > 0) {
        if (prevPartIdx + 1 < lockedParts.length) {
          targetPartIndex = prevPartIdx + 1;
        } else {
          shouldAdvanceToNextTopic = Boolean(nextTopicTitle);
          targetPartIndex = lockedParts.length - 1;
        }
      }
    } else if (studentWantsToAdvance && lockedParts.length > 0) {
      if (prevPartIdx + 1 < lockedParts.length) {
        targetPartIndex = prevPartIdx + 1;
      } else {
        shouldAdvanceToNextTopic = Boolean(nextTopicTitle);
        targetPartIndex = lockedParts.length - 1;
      }
    }

    const activePartTitle = lockedParts[targetPartIndex] || '';
    const isFinalLockedPart = lockedParts.length > 0 && targetPartIndex >= lockedParts.length - 1;
    const nextLockedPartTitle =
      lockedParts.length > 0 && targetPartIndex + 1 < lockedParts.length
        ? lockedParts[targetPartIndex + 1]
        : '';
    const completedLockedParts =
      lockedParts.length > 0 ? lockedParts.slice(0, Math.min(targetPartIndex, lockedParts.length)) : [];

    // Strict exam-format check rule
    const examStyleNorm = String(examStyle || 'both').toLowerCase();
    const examCheckDirective = examStyleNorm.includes('objective') && !examStyleNorm.includes('both') && !examStyleNorm.includes('theory')
      ? `CHECK FORMAT (OBJECTIVE-ONLY COURSE): Put ONLY \`"kind":"objective"\` MCQ slides (1–3 questions) inside ONE \`apex-quiz\` card. Only in a rare, pivotal conceptual moment when you genuinely need to confirm deep understanding may you include 1 brief \`"kind":"theory"\` slide inside that same card, and you MUST set \`"reasonNote"\` explaining clearly why.`
      : examStyleNorm.includes('theory') && !examStyleNorm.includes('both') && !examStyleNorm.includes('objective')
        ? `CHECK FORMAT (THEORY-ONLY COURSE): Put ONLY \`"kind":"theory"\` written questions (1–2 questions with \`modelAnswer\` & \`keyPoints\`) inside ONE unified \`apex-quiz\` card — NO MCQs and NO plain-text written check outside the card!`
        : `CHECK FORMAT (BOTH OBJECTIVE & THEORY): Combine 1–2 \`"kind":"objective"\` slides AND 1 \`"kind":"theory"\` slide inside the **SAME single \`apex-quiz\` card** (so clicking Next flows smoothly from Objective to Theory inside one widget — NEVER write a separate plain-text Written Check above or below the card!).`;

    const buildLockedPartCommand = (): string => {
      if (lockedParts.length === 0) return '';
      if (shouldAdvanceToNextTopic && nextTopicTitle) {
        return `AUTHORITATIVE PART TRANSITION: All ${lockedParts.length} Parts of Topic ${topIdx} ("${topTitle}") are COMPLETE!
- DO NOT re-teach any Part of Topic ${topIdx} and DO NOT invent a fake Part ${lockedParts.length + 1}!
- Congratulate the student in 1 brief sentence on finishing Topic ${topIdx}, set \`"topicCompleted": true\` and \`"advanceToNextTopic": true\` in \`<!--APEX_STATE:...-->\`, and BEGIN **Topic ${topIdx + 1}: "${nextTopicTitle}"** (open with a crisp 2–3 Part roadmap strictly for Topic ${topIdx + 1}, teach **Part 1** thoroughly, and put Topic ${topIdx + 1}'s 2–3 Part titles in \`"topicParts"\` with \`"currentPartIndex": 0\`)!`;
      }
      const lines = [
        `AUTHORITATIVE PART COMMAND (OBEY EXACTLY — DO NOT DEVIATE OR RE-NUMBER!):`,
        `- YOU MUST TEACH NOW: **Part ${targetPartIndex + 1} of ${lockedParts.length} – ${activePartTitle}**`,
      ];
      if (completedLockedParts.length > 0) {
        lines.push(
          `- ALREADY COMPLETED (FORBIDDEN TO REPEAT!): ${completedLockedParts
            .map((p, i) => `Part ${i + 1}: ${p}`)
            .join(' | ')}`
        );
      }
      if (!isFinalLockedPart && nextLockedPartTitle) {
        lines.push(
          `- REQUIRED CLOSING HANDOFF: End by previewing ONLY \`Next up: Part ${targetPartIndex + 2} – ${nextLockedPartTitle}\` (never jump to a different Part or a later Topic!).`
        );
      } else {
        lines.push(
          `- FINAL PART OF TOPIC ${topIdx}! Do NOT invent a Part ${lockedParts.length + 1} and do NOT preview Topic ${topIdx + 1} as a Part! Wrap up Topic ${topIdx} cleanly, set \`"topicCompleted": true\`, and invite the student to move on to ${
            nextTopicTitle ? `**Topic ${topIdx + 1}: "${nextTopicTitle}"**` : 'the course Practice Exam'
          }.`
        );
      }
      return lines.join('\n');
    };

    const lockedPartCommand = buildLockedPartCommand();

    if (reqType === 'lesson') {
      if (effectiveLessonMode === 'continue') {
        taskDirective = `TASK: CONTINUE Topic ${topIdx} of ${totTop}: "${topTitle}"${
          topicSummary ? ` (${topicSummary})` : ''
        }.
${lockedPartCommand ? `${lockedPartCommand}\n` : ''}CRITICAL CONTINUATION & TOPIC-BOUNDARY RULE: Review PERSISTED LEARNING STATE and recent chat history carefully.
- DO NOT repeat any already-covered Part, definition, or sub-point!
- Stay **strictly within the syllabus scope of Topic ${topIdx} ("${topTitle}")**—NEVER teach or promise content from UPCOMING TOPICS IN OUTLINE${nextTopicTitle ? ` (such as Topic ${topIdx + 1}: "${nextTopicTitle}")` : ''} as a Part of Topic ${topIdx}.
- Briefly bridge in 1 sentence from where they stopped, then teach the required Part thoroughly (plain-English anchor first → rich university depth, concrete examples, exam nuances).
- Include ONE subject-accurate visual/study block when it genuinely clarifies this Part (BEFORE the quiz), PLUS a unified \`apex-quiz\` card at the end.
- ${examCheckDirective}
${activeStyleDirective}`;
      } else if (effectiveLessonMode === 'quiz') {
        taskDirective = `TASK: INTERACTIVE MASTERY DRILL for Topic ${topIdx} of ${totTop}: "${topTitle}"${
          topicSummary ? ` (${topicSummary})` : ''
        }.
CRITICAL DRILL RULE: The student clicked "Quiz me" — DO NOT deliver a lecture or re-explain the topic from scratch!
- Open in 1 brief encouraging sentence.
- Immediately launch an engaging, university-grade active recall drill testing ONLY concepts within "${topTitle}" using ONE unified \`apex-quiz\` card (3 questions respecting their exam style) AND optionally \`apex-flashcards\` / \`apex-compare\` / \`apex-case\`.
- ${examCheckDirective}
- Invite them to tell you which question or distinction felt tricky so you can target just that gap.`;
      } else if (effectiveLessonMode === 'restart') {
        taskDirective = `TASK: FRESH RESTART of Topic ${topIdx} of ${totTop}: "${topTitle}"${
          topicSummary ? ` (${topicSummary})` : ''
        }.
${lockedPartCommand ? `${lockedPartCommand}\n` : `The student explicitly requested a fresh start. Open with a crisp 2–3 bullet **Topic Roadmap** listing 2–3 logical Parts of "${topTitle}" strictly from its CURRENT TOPIC CONTENTS (zero overlap with UPCOMING TOPICS!), output those exact Part titles in \`"topicParts"\` with \`"currentPartIndex": 0\`, and teach **Part 1** thoroughly.\n`}- ${examCheckDirective}
${activeStyleDirective}`;
      } else {
        taskDirective = `TASK: BEGIN a STRUCTURED, SUBSTANTIAL UNIVERSITY LESSON for Topic ${topIdx} of ${totTop}: "${topTitle}"${
          topicSummary ? ` (${topicSummary})` : ''
        }.
${lockedPartCommand ? `${lockedPartCommand}\n` : `TEACHING QUALITY & LOGICAL PART-ROADMAP RULE:
- Break "${topTitle}" into **2–3 logical, sequential Parts** derived **STRICTLY from "${topTitle}" and its CURRENT TOPIC CONTENTS / SYLLABUS SCOPE**—NEVER borrow content from UPCOMING TOPICS IN OUTLINE${nextTopicTitle ? ` (save "${nextTopicTitle}" for Topic ${topIdx + 1}!)` : ''}.
- Open with a crisp 2–3 line **Topic Roadmap** naming Part 1, Part 2, (and Part 3 if needed) of THIS topic only, echo those clean titles in \`"topicParts"\` with \`"currentPartIndex": 0\` inside \`<!--APEX_STATE:...-->\`, and teach **Part 1 thoroughly**.
`}- Follow the NATURAL TEACHING FLOW compass above—starting with a plain-English definition & overview, then unfolding rich, authoritative university substance, concrete examples, and exam-ready takeaways.
- Pair with ONE discipline-accurate interactive block when it genuinely enhances clarity (BEFORE the quiz), PLUS ONE unified \`apex-quiz\` card at the end.
- ${examCheckDirective}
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
2. Break down the EXACT conceptual gap or exam trap revealed by their actual missed/unanswered question(s) listed above (reference what went wrong or why an item was skipped, and show the crisp step-by-step reasoning/formula/rule that wins full marks).
3. Teach "${focusTopic}" clearly and substantially enough to permanently close the gap (plain intuition → full exam-ready mastery), including ONE subject-matched interactive block when helpful.
4. Conclude with a **FRESH** 2-question unified \`apex-quiz\` card testing the same underlying skill (NEVER repeat an exam question verbatim!). Invite them to answer it or ask about any specific missed question so you can verify mastery and check off this priority.`;
    } else if (revisionContext) {
      const focusLabel = revisionContext.activePriority?.title || topTitle;
      taskDirective = `TASK: Continue this TARGETED REVISION CLINIC session focused on "${focusLabel}".
Student message: "${studentMessage || 'Continue'}"
${imageBase64 ? '(The student attached an image of their handwritten attempt—inspect every step carefully and reference exact lines you see.)' : ''}
CRITICAL REVISION CONTINUATION RULES:
- Stay tightly anchored to the student's AI Review priorities and missed exam questions above (do NOT drift back into a generic syllabus overview).
- If they solved a re-test question or explained a concept accurately, confirm what they nailed, set \`"evaluationPassed": true\` in the \`<!--APEX_STATE:...-->\` footer so this priority can be marked mastered, and invite them to click the next priority or retake the exam.
- If they still have a misconception or ask about a specific missed question, unpack that exact step clearly with a worked contrast or subject-appropriate visual before giving one focused follow-up check.
${activeStyleDirective}`;
    } else if (studentWantsToAdvance && lockedPartCommand) {
      taskDirective = `TASK: The student replied "${studentMessage || 'Next'}" to advance seamlessly.
${lockedPartCommand}
- Deliver substantial, well-organized university teaching for the required Part (plain-English entry ramp → full depth, concrete examples, exam nuances).
- Pair with ONE discipline-accurate visual/study block when it genuinely clarifies this Part (BEFORE the quiz), PLUS ONE unified \`apex-quiz\` card at the end.
- ${examCheckDirective}
${activeStyleDirective}`;
    } else {
      const requestedDifferentOutlineTopic =
        matchedOutlineJump && matchedOutlineJump.index !== topIdx - 1 ? matchedOutlineJump : null;

      if (requestedDifferentOutlineTopic) {
        taskDirective = `TASK: HONOR THE STUDENT'S DIRECT REQUEST — They explicitly asked to cover **Topic ${requestedDifferentOutlineTopic.index + 1}: "${requestedDifferentOutlineTopic.title}"** from this course!
Student message: "${studentMessage}"
CRITICAL STUDENT-PRIORITY RULES:
- DO NOT refuse, lecture them about skipping ahead, or force them back onto Topic ${topIdx} ("${topTitle}")!
- Immediately teach **${requestedDifferentOutlineTopic.title}** clearly, warmly, and substantially (plain-English anchor first → full university depth, concrete examples, ONE subject-matched visual if helpful, and ONE unified \`apex-quiz\` check at the end).
- ${examCheckDirective}
- At the end, let them know they can keep going on this topic (or open the Outline drawer to switch active tracking to it) or say "back to Topic ${topIdx}" anytime to pick up where they paused.
- Keep \`"topicCompleted": false\` and \`"advanceToNextTopic": false\` so their progress on Topic ${topIdx} stays safely paused!
${imageBase64 ? '(The student attached an image of their handwritten work—inspect it carefully and reference specific steps you observe.)' : ''}
${activeStyleDirective}`;
      } else {
        const cleanedStudentMsg = (studentMessage || '').trim();
        const isCasualOrShortFollowUp =
          !imageBase64 &&
          ((cleanedStudentMsg.length <= 36 &&
            /^(?:hi+|hey+|hello+|yo+|sup|good\s+(?:morning|afternoon|evening)|omo(?:\s+eh+|h)?|abeg|how\s+far|wahala|chai|lol|lmao|haha+|ok(?:ay)?|thanks?|thank\s+you|why\??|how\??|what\??|really\??|seriously\??|meaning\??|wait\??|huh\??|ehn\??)[\s!.?]*$/i.test(
              cleanedStudentMsg
            )) ||
            (cleanedStudentMsg.length <= 140 &&
              /\b(who\s+are\s+you|what\s+(?:are|do)\s+you\s+do|what\s+can\s+you\s+do|introduce\s+yourself|tell\s+me\s+about\s+yourself)\b/i.test(
                cleanedStudentMsg
              )));

        taskDirective = `TASK: DIRECTLY HONOR THE STUDENT'S EXACT MESSAGE FIRST — NEVER ignore what they asked or force them onto the next scheduled Part/Topic!
Student message: "${cleanedStudentMsg || 'Hello'}"
CRITICAL CONVERSATIONAL & STUDENT-PRIORITY RULES:
0. **ALWAYS READ THE IMMEDIATELY PRECEDING ASSISTANT MESSAGE IN CHAT HISTORY FIRST!**
   - If the student sends a short follow-up like "why?", "how?", "really?", "meaning?", or "wait?", it refers DIRECTLY to the **immediately preceding exchange** (for example, explaining why you declined a request, or clarifying the last thing you said). **NEVER hijack "why?" into an uninvited lecture about Topic ${topIdx}!**
1. **If the student asks for something unsafe/unethical (e.g. hacking someone's Wi-Fi, cheating on a live exam) — especially mixed with a harmless question:**
   - Decline ONLY the unsafe part warmly, briefly, and naturally in character (e.g., "Haha, I definitely can't help you hack your dad's Wi-Fi—I'm strictly on the good side of tech!").
   - **STILL answer any harmless part of the same message** (like "who are you?" or a study question) in the same reply! Never drop the harmless question with a cold one-line refusal.
2. **If they send casual greetings, campus banter, or Nigerian slang (e.g. "hi", "omo ehh", "how far", "wahala"):**
   - Match their warmth naturally in 1–2 concise sentences (never robotic "Hello! 🌟" resets!) and gently invite them to pick up Topic ${topIdx} or ask anything whenever ready. Do **NOT** output a lecture or \`apex-quiz\` card!
3. **If they ask who you are or what you can do:**
   - Answer warmly and concisely as ApexStudy AI (no forced quiz or lecture dump), then offer to jump into Topic ${topIdx} or any question they have.
4. **If they explicitly ask you to teach or explain a specific concept or topic** (even if it belongs to a DIFFERENT subject or a later topic — e.g., asking for "Venn diagrams" inside an Accounting course):
   - **Honor their request fully and warmly!** Teach what they asked for clearly and substantially (plain-English anchor → university depth, concrete example, and an appropriate interactive visual if it genuinely helps).
   - If the requested topic is **outside ${courseTitle || 'this course'}**, include a brief, friendly 1-sentence note letting them know their progress on Topic ${topIdx} ("${topTitle}") is safely paused right where they left off.
   - Keep \`"topicCompleted": false\` and \`"advanceToNextTopic": false\` so their paused course progress is NEVER corrupted!
5. **If they ask a targeted question or express confusion about Topic ${topIdx}:**
   - Answer that exact sticking point deeply and lucidly—plain-English intuition first, then clear reasoning and a fresh example (do NOT re-lecture an entire Part or invent a new Part title!).
6. **If they answered a question or submitted work:**
   - Evaluate warmly and specifically, affirm what's right, clarify any misconception gently, and ask if they're ready to say "next" when it clicks.
${!isCasualOrShortFollowUp ? `- ${examCheckDirective}\n` : '- Do NOT include an `apex-quiz` card or interactive study block on this casual/conversational turn.\n'}${imageBase64 ? '(The student attached an image of their handwritten work—inspect it carefully and reference specific steps you observe.)\n' : ''}${!isCasualOrShortFollowUp ? activeStyleDirective : ''}`;
      }
    }

    const lessonPlan = planLessonPedagogy({
      courseTitle,
      courseCode,
      institutionContext,
      topicTitle: topTitle,
      topicSummary,
      studentMessage,
      requestType: reqType,
    });
    const dynamicSystemInstruction = buildDynamicTutorSystemInstruction(lessonPlan);

    const cleanedCustomInstructions = (customInstructions || '')
      .replace(/Preferred teaching style:[^.]*\./gi, '')
      .trim();

    const lockedRoadmapBlock =
      isCustomStudentMessage
        ? `BACKGROUND COURSE PROGRESS (PAUSED WHILE ANSWERING STUDENT'S DIRECT REQUEST — DO NOT FORCE THIS OVER WHAT THE STUDENT JUST ASKED): Topic ${topIdx} of ${totTop} ("${topTitle}")${
            lockedParts.length > 0
              ? `, paused at Part ${Math.min(prevPartIdx + 1, lockedParts.length)} of ${lockedParts.length} ("${lockedParts[Math.min(prevPartIdx, lockedParts.length - 1)]}").\nEXACT LOCKED PART TITLES FOR TOPIC ${topIdx} (READ-ONLY REFERENCE — if you ever mention a Part of Topic ${topIdx}, you MUST use these exact titles and NEVER invent a different Part title): ${lockedParts
                  .map((p, idx) => `Part ${idx + 1}: ${p}`)
                  .join(' | ')}`
              : ''
          }.`
        : lockedParts.length > 0 && !shouldAdvanceToNextTopic
          ? [
              `LOCKED TOPIC PART ROADMAP FOR TOPIC ${topIdx} (STRICTLY FOLLOW THIS ORDER — NEVER RE-NUMBER OR INVENT EXTRA PARTS):`,
              ...lockedParts.map((p, idx) => {
                const marker =
                  idx < targetPartIndex
                    ? '[DONE — DO NOT REPEAT]'
                    : idx === targetPartIndex
                      ? '<-- ACTIVE PART NOW'
                      : '[UPCOMING PART]';
                return `  Part ${idx + 1} of ${lockedParts.length}: ${p} ${marker}`;
              }),
            ].join('\n')
          : '';

    const outlineBoundaryLines = [
      `CURRENT ACTIVE TOPIC (${topIdx} of ${totTop}): ${topTitle} [Status: ${topicStatus || 'in_progress'}]`,
      `CURRENT TOPIC CONTENTS / SYLLABUS SCOPE: ${
        topicSummary?.trim()
          ? topicSummary.trim()
          : '(Break this topic into 2–3 logical Parts strictly derived from the current topic title only—never borrow from upcoming topics.)'
      }`,
      lockedRoadmapBlock,
      earlierTopics.length > 0
        ? `EARLIER TOPICS IN OUTLINE (prior context only): ${earlierTopics
            .map((t, i) => `${i + 1}. ${t}`)
            .join(' | ')}`
        : '',
      upcomingTopics.length > 0 && !isCustomStudentMessage
        ? `UPCOMING TOPICS IN OUTLINE (RESERVED FOR LATER SESSIONS — DO NOT teach these inside Topic ${topIdx} or promise them as "Part 2 / Part 3" of Topic ${topIdx}!): ${upcomingTopics
            .map((t, i) => `${topIdx + i + 1}. ${t}`)
            .join(' | ')}`
        : upcomingTopics.length > 0
          ? `OTHER TOPICS IN THIS COURSE OUTLINE (for reference only — do not advance to them unless the student explicitly asked): ${upcomingTopics
              .map((t, i) => `${topIdx + i + 1}. ${t}`)
              .join(' | ')}`
          : '',
      nextTopicTitle
        ? `NEXT TOPIC AFTER TOPIC ${topIdx} IS COMPLETE: Topic ${topIdx + 1}: "${nextTopicTitle}"`
        : `NEXT TOPIC AFTER TOPIC ${topIdx} IS COMPLETE: None (this is the final topic in the course outline).`,
    ]
      .filter(Boolean)
      .join('\n');

    const isCasualChatContext =
      isCustomStudentMessage &&
      !matchedOutlineJump &&
      !imageBase64 &&
      (((studentMessage || '').trim().length <= 36 &&
        /^(?:hi+|hey+|hello+|yo+|sup|good\s+(?:morning|afternoon|evening)|omo(?:\s+eh+|h)?|abeg|how\s+far|wahala|chai|lol|lmao|haha+|ok(?:ay)?|thanks?|thank\s+you|why\??|how\??|what\??|really\??|seriously\??|meaning\??|wait\??|huh\??|ehn\??)[\s!.?]*$/i.test(
          (studentMessage || '').trim()
        )) ||
        ((studentMessage || '').trim().length <= 140 &&
          /\b(who\s+are\s+you|what\s+(?:are|do)\s+you\s+do|what\s+can\s+you\s+do|introduce\s+yourself|tell\s+me\s+about\s+yourself)\b/i.test(
            (studentMessage || '').trim()
          )));

    const contextHeader = `STUDY SPACE CONTEXT:
Course: ${courseTitle || 'General Course'} (${courseCode || 'no code'}) · ${institutionContext || 'University level'}
Detected academic domain: ${lessonPlan.disciplineLabel}
Target assessment style: ${examStyle || 'Both (Theory & Objective)'}
Student's live learning style: ${activeStyle}
${studyGoal && goalMap[studyGoal] ? `Student's study goal: ${goalMap[studyGoal]}` : ''}
${cleanedCustomInstructions ? `Additional study space notes: ${cleanedCustomInstructions}` : ''}
${outlineBoundaryLines}

${reqType !== 'hint' && !isCasualChatContext ? `${lessonPlan.pedagogicalGuide}\n\n` : ''}${revisionDiagnosticBlock ? `${revisionDiagnosticBlock}\n\n` : ''}PERSISTED LEARNING STATE:
${stateSummaryBlock}

PENDING UNDERSTANDING CHECK QUESTIONS:
${
  checkQuestions && checkQuestions.length > 0
    ? checkQuestions.map((q, i) => `${i + 1}. ${q}`).join('\n')
    : 'None currently pending.'
}

RETRIEVED WORKSPACE SOURCE EVIDENCE:
${evidence}`;

    const compactHistoryText = (raw: string, isLatestAssistant: boolean): string => {
      // Strip bulky interactive JSON payloads so prose, headings, and the closing Part handoff stay intact
      const withoutBulkyJson = raw
        .replace(/```apex-(?:visual|3d|flashcards|timeline|compare|case|trace|proof|diagram)\b[\s\S]*?```/gi, '[Interactive visual block]')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
      const headBudget = isLatestAssistant ? 650 : 420;
      const tailBudget = isLatestAssistant ? 580 : 260;
      if (withoutBulkyJson.length <= headBudget + tailBudget + 30) {
        return withoutBulkyJson;
      }
      return `${withoutBulkyJson.slice(0, headBudget)}\n[...middle omitted...]\n${withoutBulkyJson.slice(-tailBudget)}`;
    };

    const rawRecentSlice = (recentHistory || []).slice(-6);
    const trimmedStudentMsg = (studentMessage || '').trim();
    const recentSlice =
      rawRecentSlice.length > 0 &&
      rawRecentSlice[rawRecentSlice.length - 1].role === 'user' &&
      (rawRecentSlice[rawRecentSlice.length - 1].text || '').trim() === trimmedStudentMsg
        ? rawRecentSlice.slice(0, -1)
        : rawRecentSlice;
    let lastAssistantIdx = -1;
    for (let i = recentSlice.length - 1; i >= 0; i--) {
      if (recentSlice[i].role !== 'user') {
        lastAssistantIdx = i;
        break;
      }
    }

    const inputMessages: AIMessageInput[] = [];
    recentSlice.forEach((h, idx) => {
      const raw = (h.text || '').trim();
      if (!raw) return;
      const text = compactHistoryText(raw, idx === lastAssistantIdx);
      if (!text) return;
      inputMessages.push({
        role: h.role === 'user' ? 'user' : 'assistant',
        content: text,
      });
    });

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
      instructions: dynamicSystemInstruction,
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

    const visibleReplyText = tagStart !== -1 ? fullText.slice(0, tagStart) : fullText;
    const hasSelfContainedQuiz = /```apex-quiz\b/i.test(visibleReplyText);
    if (hasSelfContainedQuiz) {
      // Extract quiz stems so accidental MCQ copies in checkQuestions never trigger a stale/duplicate bottom hint bar
      const quizBlocks = visibleReplyText.match(/```apex-quiz\b[\s\S]*?```/gi) || [];
      const quizTextLower = quizBlocks.join('\n').toLowerCase();
      const rawChecks = Array.isArray(parsedState.checkQuestions)
        ? (parsedState.checkQuestions as unknown[]).map((q) => String(q || '').trim()).filter(Boolean)
        : [];
      const distinctWrittenChecks = rawChecks.filter((q) => {
        const probe = q.toLowerCase().slice(0, 48);
        return probe.length > 0 && !quizTextLower.includes(probe);
      });
      if (distinctWrittenChecks.length === 0) {
        parsedState.understandingCheckPending = false;
        parsedState.checkQuestions = [];
      } else {
        parsedState.checkQuestions = distinctWrittenChecks;
      }
    }

    // Authoritatively sync Part roadmap & currentPartIndex so the client can never lose track or loop backwards
    if (isCustomStudentMessage) {
      // Custom questions / off-course side-quests NEVER corrupt or prematurely advance the paused roadmap
      parsedState.topicCompleted = false;
      parsedState.advanceToNextTopic = false;
      if (lockedParts.length > 0) {
        parsedState.topicParts = lockedParts;
        parsedState.currentPartIndex = prevPartIdx;
      }
    } else if (shouldAdvanceToNextTopic && nextTopicTitle) {
      parsedState.topicCompleted = true;
      parsedState.advanceToNextTopic = true;
      const nextTopicEmittedParts = sanitizeTopicParts({
        rawParts: Array.isArray(parsedState.topicParts) && parsedState.topicParts.length > 0
          ? parsedState.topicParts
          : extractRoadmapPartsFromMarkdown(visibleReplyText),
        currentTopicIndex: topIdx + 1,
        currentTopicTitle: nextTopicTitle,
        outlineTitles: safeOutline,
      });
      if (nextTopicEmittedParts.length > 0) {
        parsedState.topicParts = nextTopicEmittedParts;
      }
      parsedState.currentPartIndex = 0;
    } else if (lockedParts.length > 0) {
      parsedState.topicParts = lockedParts;
      parsedState.currentPartIndex = targetPartIndex;
      if (isFinalLockedPart && (reqType === 'lesson' || studentWantsToAdvance)) {
        parsedState.topicCompleted = true;
      }
    } else {
      const discoveredParts = sanitizeTopicParts({
        rawParts: Array.isArray(parsedState.topicParts) && parsedState.topicParts.length > 0
          ? parsedState.topicParts
          : extractRoadmapPartsFromMarkdown(visibleReplyText),
        currentTopicIndex: topIdx,
        currentTopicTitle: topTitle,
        currentTopicSummary: topicSummary,
        outlineTitles: safeOutline,
      });
      if (discoveredParts.length > 0) {
        parsedState.topicParts = discoveredParts;
        parsedState.currentPartIndex =
          typeof parsedState.currentPartIndex === 'number' && parsedState.currentPartIndex >= 0
            ? Math.min(Math.floor(parsedState.currentPartIndex), discoveredParts.length - 1)
            : 0;
      }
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
      message: normalized.message || 'ApexStudy AI is experiencing high traffic right now. Please try again in a few seconds.',
      error: normalized.message || 'ApexStudy AI is experiencing high traffic right now. Please try again in a few seconds.',
      code: normalized.code,
      category: normalized.category,
      retryable: normalized.retryable,
      requestId: reqId,
      afterFirstToken: Boolean(anyErr?.afterFirstToken),
      partialPreserved: Boolean(anyErr?.afterFirstToken),
    });
    return res.end();
  }
};

app.post('/api/chat', handleTutorStream);
app.post('/api/tutor/stream', handleTutorStream);

// 4c. Lightweight inline grading for written theory slides inside the unified Quick Check card
app.post('/api/tutor/grade-check', async (req, res) => {
  const provider = getAiProvider();
  try {
    const {
      question,
      studentAnswer,
      modelAnswer,
      keyPoints,
      topicTitle,
      courseTitle,
    } = req.body as {
      question?: string;
      studentAnswer?: string;
      modelAnswer?: string;
      keyPoints?: string[];
      topicTitle?: string;
      courseTitle?: string;
    };

    const cleanQuestion = String(question || '').trim();
    const cleanAnswer = String(studentAnswer || '').trim();
    if (!cleanQuestion || !cleanAnswer) {
      return res.status(400).json({ error: 'Question and studentAnswer are required.' });
    }

    const safePoints = Array.isArray(keyPoints)
      ? keyPoints.map((p) => String(p || '').trim()).filter(Boolean).slice(0, 6)
      : [];

    const fallbackGrade = () => {
      const answerLower = cleanAnswer.toLowerCase();
      const matchedPoints: string[] = [];
      const missedPoints: string[] = [];
      for (const pt of safePoints) {
        const keywords = pt
          .toLowerCase()
          .replace(/[^a-z0-9\s]/g, ' ')
          .split(/\s+/)
          .filter((w) => w.length >= 4);
        const hitCount = keywords.filter((kw) => answerLower.includes(kw)).length;
        if (keywords.length > 0 && hitCount >= Math.max(1, Math.ceil(keywords.length * 0.35))) {
          matchedPoints.push(pt);
        } else {
          missedPoints.push(pt);
        }
      }
      const ratio = safePoints.length > 0 ? matchedPoints.length / safePoints.length : cleanAnswer.length >= 25 ? 0.75 : 0.4;
      const scorePercent = Math.round(ratio * 100);
      const verdict: 'correct' | 'partial' | 'needs_work' =
        scorePercent >= 75 ? 'correct' : scorePercent >= 40 ? 'partial' : 'needs_work';
      return {
        verdict,
        scorePercent,
        feedback:
          verdict === 'correct'
            ? 'Solid explanation — you captured the key idea clearly.'
            : verdict === 'partial'
              ? 'You got part of it right — compare your answer with the missed key points below to tighten it up.'
              : 'Good try — review the key points and model answer below, then try summarizing it in your own words.',
        matchedPoints,
        missedPoints,
      };
    };

    const prompt = `You are a warm, fair university tutor grading a student's short written check answer inside a lesson card.
Course: ${courseTitle || 'University Course'}
Topic: ${topicTitle || 'Current Lesson'}
Question: ${cleanQuestion}
${modelAnswer ? `Model Answer: ${modelAnswer}` : ''}
${safePoints.length > 0 ? `Key Marking Points:\n${safePoints.map((p, i) => `${i + 1}. ${p}`).join('\n')}` : ''}

Student's Answer:
"""
${cleanAnswer.slice(0, 1500)}
"""

Grade strictly on conceptual understanding (do NOT penalize minor spelling/grammar or different wording if the core university meaning is right).
Return JSON with:
- verdict: "correct" (score >= 75), "partial" (40–74), or "needs_work" (< 40)
- scorePercent: integer 0..100
- feedback: 1–2 concise, encouraging, specific sentences telling the student what they nailed and any exact nuance to improve
- matchedPoints: short list (0–4 items) of key concepts the student got right
- missedPoints: short list (0–4 items) of key points missing or inaccurate (empty if fully correct)`;

    try {
      const response = await provider.generateResponse({
        endpointTag: 'tutor.grade_check',
        input: prompt,
        reasoningEffort: 'low',
        maxOutputTokens: 450,
        jsonSchema: {
          name: 'inline_theory_grade',
          strict: true,
          schema: {
            type: 'object',
            properties: {
              verdict: { type: 'string', enum: ['correct', 'partial', 'needs_work'] },
              scorePercent: { type: 'number' },
              feedback: { type: 'string' },
              matchedPoints: { type: 'array', items: { type: 'string' } },
              missedPoints: { type: 'array', items: { type: 'string' } },
            },
            required: ['verdict', 'scorePercent', 'feedback', 'matchedPoints', 'missedPoints'],
            additionalProperties: false,
          },
        },
      });
      const parsed = parseJsonResponse<{
        verdict?: 'correct' | 'partial' | 'needs_work';
        scorePercent?: number;
        feedback?: string;
        matchedPoints?: string[];
        missedPoints?: string[];
      }>(response.text);

      const scorePercent = Math.max(0, Math.min(100, Math.round(Number(parsed.scorePercent ?? 0))));
      const verdict: 'correct' | 'partial' | 'needs_work' =
        parsed.verdict === 'correct' || parsed.verdict === 'partial' || parsed.verdict === 'needs_work'
          ? parsed.verdict
          : scorePercent >= 75
            ? 'correct'
            : scorePercent >= 40
              ? 'partial'
              : 'needs_work';

      return res.json({
        verdict,
        scorePercent,
        feedback: String(parsed.feedback || '').trim() || fallbackGrade().feedback,
        matchedPoints: Array.isArray(parsed.matchedPoints) ? parsed.matchedPoints.slice(0, 4) : [],
        missedPoints: Array.isArray(parsed.missedPoints) ? parsed.missedPoints.slice(0, 4) : [],
      });
    } catch {
      return res.json(fallbackGrade());
    }
  } catch (err) {
    const formatted = provider.handleProviderError(err);
    return res.status(formatted.status).json({
      error: formatted.message,
      code: formatted.code,
      category: formatted.category,
      retryable: formatted.retryable,
    });
  }
});

// 5. Generate Practice Exam or Topic Quiz questions (batched for 40-60 MCQs + multi-part Theory Q1-Q5)
app.post('/api/exams/generate', async (req, res) => {
  const provider = getAiProvider();
  try {
    const {
      courseTitle,
      courseCode,
      studyLevel,
      mode = 'exam',
      format,
      questionCount,
      objectiveCount: rawObjectiveCount,
      theoryCount: rawTheoryCount,
      topics,
      topicDetails,
      focusedSubTopic,
      coveredTopics,
      sparseTopics,
      groundingContext,
      pastQuestionsContext,
      existingObjectivePrompts,
      existingObjectiveItems,
      existingTheoryPrompts,
      requestId,
      idempotencyKey,
      studentId,
      workspaceId,
    } = req.body as {
      courseTitle: string;
      courseCode?: string;
      studyLevel?: string;
      mode?: 'exam' | 'quiz';
      format: 'objective' | 'theory' | 'mixed';
      questionCount: number;
      objectiveCount?: number;
      theoryCount?: number;
      topics: string[];
      topicDetails?: ExamTopicDetail[];
      focusedSubTopic?: string;
      coveredTopics?: string[];
      sparseTopics?: string[];
      groundingContext?: string;
      pastQuestionsContext?: string;
      existingObjectivePrompts?: string[];
      existingObjectiveItems?: MemoryQuestionItem[];
      existingTheoryPrompts?: string[];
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
    const cleanFocusedSubTopic = typeof focusedSubTopic === 'string' ? focusedSubTopic.trim() : '';
    const academicLevel = resolveAcademicLevel(courseCode, studyLevel);
    const topicDetailsMap = buildTopicDetailsMap(safeTopics, topicDetails);
    const initialVerifiedObjItems: MemoryQuestionItem[] =
      Array.isArray(existingObjectiveItems) && existingObjectiveItems.length > 0
        ? existingObjectiveItems
            .filter((item) => item && typeof item.prompt === 'string' && item.prompt.trim())
            .map((item) => ({
              topicTitle: typeof item.topicTitle === 'string' ? item.topicTitle.trim() : undefined,
              prompt: item.prompt.trim(),
              correctOption: typeof item.correctOption === 'string' ? item.correctOption.trim() : undefined,
            }))
        : Array.isArray(existingObjectivePrompts)
          ? existingObjectivePrompts
              .map((p) => String(p || '').trim())
              .filter(Boolean)
              .map((prompt) => ({ prompt }))
          : [];
    const initialVerifiedTheoryPrompts = Array.isArray(existingTheoryPrompts)
      ? existingTheoryPrompts.map((p) => String(p || '').trim()).filter(Boolean)
      : [];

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

    // Pre-chunk full notes & past papers once so every batch receives a topic-matched, batch-rotated slice
    const noteChunks = chunkSourceMaterial(groundingContext || '');
    const pastChunks = chunkSourceMaterial(pastQuestionsContext || '');
    const isPaidTier =
      (examQuota.aiOptions.studentPlan === 'pro' || examQuota.aiOptions.studentPlan === 'plus') &&
      !examQuota.aiOptions.ecoModeActive;
    const notesBatchBudget = isPaidTier ? 4400 : 3200;
    const pastBatchBudget = isPaidTier ? 2400 : 1800;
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

    const buildCoverageRuleForTopics = (batchTopicNames: string[]): string => {
      const batchSet = new Set(batchTopicNames.map((t) => t.toLowerCase()));
      const batchCovered = safeCoveredTopics.filter((t) => batchSet.has(t.toLowerCase()));
      const batchSparse = safeSparseTopics.filter((t) => batchSet.has(t.toLowerCase()));
      return [
        batchCovered.length > 0
          ? `Topics WITH past questions (mirror past-question phrasing, notation, and difficulty closely — "ask it and ask around it"; set sourceBasis="past_paper_style"): ${batchCovered.join(', ')}`
          : '',
        batchSparse.length > 0
          ? `Topics WITHOUT strong past-question coverage (generate authentic exam-ready practice strictly from COURSE GROUNDING NOTES using the course's exact terminology/notation; set sourceBasis="course_note_practice"): ${batchSparse.join(', ')}`
          : '',
      ]
        .filter(Boolean)
        .join('\n');
    };

    const generateObjectiveBatch = async (
      count: number,
      blueprint: ObjectiveBatchBlueprint,
      totalBatches: number,
      memoryItems: MemoryQuestionItem[] = []
    ): Promise<RawObjQ[]> => {
      if (count <= 0) return [];

      // Adjust quota counts if count includes a +1/+2 deduplication buffer
      const adjustedQuotas = blueprint.quotas.map((q) => ({ ...q }));
      let quotaSum = adjustedQuotas.reduce((sum, q) => sum + q.count, 0);
      let adjustIdx = 0;
      while (quotaSum < count && adjustedQuotas.length > 0) {
        adjustedQuotas[adjustIdx % adjustedQuotas.length].count += 1;
        quotaSum += 1;
        adjustIdx += 1;
      }
      while (quotaSum > count && adjustedQuotas.length > 0) {
        const candidate = adjustedQuotas.find((q) => q.count > 1);
        if (!candidate) break;
        candidate.count -= 1;
        quotaSum -= 1;
      }

      const assignedTopicNames = adjustedQuotas.map((q) => q.topicTitle);
      const batchCoverageRule = buildCoverageRuleForTopics(assignedTopicNames);
      const topicBlueprintBlock = formatTopicBlueprintBlock(adjustedQuotas, cleanFocusedSubTopic);

      const batchNotesBlock = selectBatchContextSlice({
        chunks: noteChunks,
        assignedTopics: adjustedQuotas,
        focusedSubTopic: cleanFocusedSubTopic,
        rotationSeed: blueprint.batchIndex,
        maxChars: notesBatchBudget,
      });

      const batchPastBlock = selectBatchContextSlice({
        chunks: pastChunks,
        assignedTopics: adjustedQuotas,
        focusedSubTopic: cleanFocusedSubTopic,
        rotationSeed: blueprint.batchIndex,
        maxChars: pastBatchBudget,
      });

      const avoidSection = formatCompactAvoidMemory({
        items: memoryItems,
        assignedTopics: assignedTopicNames,
        compactMode: !isPaidTier,
      });

      const prompt = `Create EXACTLY ${count} distinct ${academicLevel} Objective MCQs (batch ${blueprint.batchIndex + 1} of ${totalBatches}) for a ${assessmentLabel} in "${courseTitle}" (${courseCode || ''}).

ASSIGNED TOPICS & PER-TOPIC QUOTAS FOR THIS BATCH (STRICT SCOPE — every question MUST use one of these exact topicTitle strings and follow the assigned counts):
${topicBlueprintBlock}

PRIMARY QUESTION STYLE & COGNITIVE ANGLE FOR THIS BATCH:
- Style: ${blueprint.lens.title}
- Direction: ${blueprint.lens.directive}
- Anti-Repetition Rule: ${blueprint.lens.antiRepetitionNote}

${batchCoverageRule ? `COVERAGE & PROVENANCE RULES:\n${batchCoverageRule}\n` : ''}
PAST QUESTIONS & STYLE REFERENCE FOR THIS BATCH (Use as anchor & style guide: mirror authentic exam framing, notation, and rigor, and ask fresh variations around these patterns):
${batchPastBlock || 'No uploaded past questions for these topics—draw rigorously from Course Grounding Notes in authentic university exam style.'}

COURSE GROUNDING NOTES FOR THIS BATCH (Targeted syllabus excerpts for the assigned topics):
${batchNotesBlock || `Standard ${academicLevel} curriculum for "${courseTitle}".`}

Requirements:
- Return a single JSON object {"objectiveQuestions": [...]} containing EXACTLY ${count} items (never return a top-level bare array).
- Each item: {"topicTitle", "prompt", "options" (4 plausible, distinct choices without A/B/C/D prefixes), "correctIndex" (0..3), "explanation", "sourceBasis": "past_paper_style" | "course_note_practice"}.
- Every single question in this batch MUST test a genuinely different concept, sub-part, calculation/case, or edge case—never reword the same fact or reuse the same core answer from earlier batches.
- Write explanations referencing the concept or value directly (e.g. "Referential integrity requires...") rather than saying "Option A" or "Option B".
- Use clean Unicode math notation (∪, ∩, ∖, ∈, ∉, ⊆, x², √, π, ≤, ≥, ×, ≠, △, ∅) or clean $...$ KaTeX formulas instead of raw broken LaTeX backslashes.
- Whenever a question includes XML, HTML, JSON, SQL, or code snippets, format the snippet inside a cleanly indented fenced code block (e.g. \`\`\`xml ... \`\`\` or \`\`\`sql ... \`\`\`) on its own lines rather than flattening it into a single paragraph.
- SINGLE UNAMBIGUOUS ANSWER CHECK (CRITICAL): Verify before outputting every MCQ that EXACTLY ONE option evaluates to the correct answer on the given snippet/data/case. NEVER include an alternative valid expression/query/path/rule that produces the same correct result — every distractor MUST be genuinely wrong or invalid.
- NEVER claim a question is from a past paper when it was built from course notes for an uncovered topic.${avoidSection}`;

      const extractObjArray = (rawText: string): RawObjQ[] => {
        const parsed = parseJsonResponse<{ objectiveQuestions?: RawObjQ[] } | RawObjQ[]>(rawText);
        if (Array.isArray(parsed)) return parsed;
        return Array.isArray(parsed?.objectiveQuestions) ? parsed.objectiveQuestions : [];
      };

      const objEndpointTag = mode === 'quiz' ? 'exams.generate.quiz.objective' : 'exams.generate.exam.objective';
      try {
        const resp = await provider.generateResponse({
          requestId: `${examReqBaseId}-obj-${blueprint.batchIndex}`,
          idempotencyKey: idempotencyKey ? `${idempotencyKey}-obj-${blueprint.batchIndex}` : undefined,
          studentId: examQuota.aiOptions.studentId || studentId,
          studentPlan: examQuota.aiOptions.studentPlan,
          ecoModeActive: examQuota.aiOptions.ecoModeActive,
          allowPaidFallback: examQuota.aiOptions.allowPaidFallback,
          fallbackPreferCheap: true,
          workspaceId,
          endpointTag: objEndpointTag,
          input: prompt,
          reasoningEffort: 'low',
          temperature: 0.48,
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
            requestId: `${examReqBaseId}-obj-${blueprint.batchIndex}-r`,
            studentId: examQuota.aiOptions.studentId || studentId,
            studentPlan: examQuota.aiOptions.studentPlan,
            ecoModeActive: examQuota.aiOptions.ecoModeActive,
            allowPaidFallback: examQuota.aiOptions.allowPaidFallback,
            fallbackPreferCheap: true,
            workspaceId,
            endpointTag: objEndpointTag,
            input: `${prompt}\n\nIMPORTANT: Output ONLY valid JSON {"objectiveQuestions":[...]}. No markdown prose before or after the JSON.`,
            reasoningEffort: 'low',
            temperature: 0.48,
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
      const theoryQuotas = safeTopics.map((topicTitle, idx) => {
        const detail = topicDetailsMap.get(topicTitle);
        return {
          topicTitle,
          count: 1,
          summary: detail?.summary || '',
          focusParts: detail?.parts || [],
          sourceRef: detail?.sourceRef || '',
          visitIndex: idx,
        };
      });
      const theoryNotesBlock = selectBatchContextSlice({
        chunks: noteChunks,
        assignedTopics: theoryQuotas,
        focusedSubTopic: cleanFocusedSubTopic,
        rotationSeed: passSuffix ? 2 : 0,
        maxChars: notesBatchBudget,
      });
      const theoryPastBlock = selectBatchContextSlice({
        chunks: pastChunks,
        assignedTopics: theoryQuotas,
        focusedSubTopic: cleanFocusedSubTopic,
        rotationSeed: passSuffix ? 2 : 0,
        maxChars: pastBatchBudget,
      });
      const theoryCoverageRule = buildCoverageRuleForTopics(safeTopics);
      const theoryTopicsList = safeTopics
        .map((title, i) => {
          const detail = topicDetailsMap.get(title);
          const summaryBit = detail?.summary ? ` — ${detail.summary.slice(0, 180)}` : '';
          const partsBit = detail?.parts && detail.parts.length > 0 ? ` (Sub-topics: ${detail.parts.slice(0, 5).join('; ')})` : '';
          return `${i + 1}. ${title}${summaryBit}${partsBit}`;
        })
        .join('\n');

      const avoidBlock =
        avoidTheoryPrompts.length > 0
          ? `\nDo NOT repeat or closely paraphrase any of these already-used theory questions:\n${avoidTheoryPrompts
              .slice(-12)
              .map((p, i) => `${i + 1}. ${p.slice(0, 140)}`)
              .join('\n')}`
          : '';
      const prompt = `Create EXACTLY ${count} ${academicLevel} Theory questions for a ${assessmentLabel} in "${courseTitle}" (${courseCode || ''}).

SELECTED TOPICS & SYLLABUS DETAILS (STRICT SCOPE — every question MUST belong strictly to one of these exact topicTitle strings, spreading cleanly across different topics where possible):
${theoryTopicsList}
${cleanFocusedSubTopic ? `\nDIAGNOSTIC SUB-TOPIC PRIORITY: Focus deeply on "${cleanFocusedSubTopic}".\n` : ''}
${theoryCoverageRule ? `COVERAGE & PROVENANCE RULES:\n${theoryCoverageRule}\n` : ''}
PAST QUESTIONS & THEORY REFERENCE (Model each question directly on real university past theory papers — each numbered question MUST contain multi-part sub-questions / "babies"):
${theoryPastBlock || 'No uploaded past theory papers for these topics—construct authentic university multi-part questions directly from Course Grounding Notes.'}

COURSE GROUNDING NOTES:
${theoryNotesBlock || `Standard ${academicLevel} curriculum for "${courseTitle}".`}

Requirements:
- Return a single JSON object {"theoryQuestions": [...]} containing EXACTLY ${count} theory questions (never return a top-level bare array).
- EVERY theory question MUST have 2 to 3 structured sub-parts in \`subParts\` ("babies") labeled "(a)", "(b)", "(c)" (e.g. (a) definition/state law or principle [2-3 marks], (b) explain mechanism / prove / analyze / classify [3-4 marks], (c) worked calculation / case application / critical evaluation [3-4 marks]), whose marks sum to 10 marks per main question.
- Ensure each main theory question tests a genuinely distinct concept or problem angle.
- Set \`sourceBasis\` to \`"past_paper_style"\` when modeled on past questions for that topic, or \`"course_note_practice"\` when built from lecture notes for an uncovered topic.
- Use clean Unicode math symbols or clean $...$ KaTeX formulas rather than raw broken LaTeX backslashes, put any XML/JSON/SQL/code snippets in cleanly indented fenced code blocks, and provide a thorough \`markingGuide\` awarding explicit partial marks for each sub-part.${avoidBlock}`;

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
          temperature: 0.45,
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
          temperature: 0.45,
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

    // Build objective batches of <= 10 questions (+ small deduplication buffer) with per-batch topic blueprints & cognitive lenses
    const BATCH_SIZE = 10;
    const batchCounts: number[] = [];
    let rem = targetObjCount;
    while (rem > 0) {
      const size = Math.min(BATCH_SIZE, rem);
      batchCounts.push(size);
      rem -= size;
    }

    const batchBlueprints = buildObjectiveBatchBlueprints({
      safeTopics,
      topicDetailsMap,
      batchCounts,
    });

    const deduper = new ExamDeduplicator();
    deduper.seedExisting(initialVerifiedObjItems);
    const objectiveQuestions: RawObjQ[] = [];
    const currentTopicCounts = new Map<string, number>();

    const canonicalizeTopicTitle = (rawTitle?: string): string => {
      const lower = String(rawTitle || '').trim().toLowerCase();
      const matched = safeTopics.find((t) => t.toLowerCase() === lower);
      return matched || safeTopics[0];
    };

    const getCurrentMemoryItems = (): MemoryQuestionItem[] => [
      ...initialVerifiedObjItems,
      ...objectiveQuestions.map((q) => ({
        topicTitle: q.topicTitle,
        prompt: q.prompt,
        correctOption: q.options[q.correctIndex] || '',
      })),
    ];

    const appendUniqueObjective = (batch: RawObjQ[], relaxed = false): number => {
      let added = 0;
      for (const q of batch) {
        if (!q) continue;
        const canonicalTopic = canonicalizeTopicTitle(q.topicTitle);
        const verdict = deduper.tryAccept({ ...q, topicTitle: canonicalTopic }, { relaxed });
        if (!verdict.accepted || !verdict.cleaned) continue;
        objectiveQuestions.push(verdict.cleaned);
        currentTopicCounts.set(canonicalTopic, (currentTopicCounts.get(canonicalTopic) || 0) + 1);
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
      // Request +1/+2 buffer items on larger batches so fuzzy deduplication rarely triggers extra top-up calls
      const buffer = baseNeed >= 8 && targetObjCount >= 30 ? 2 : baseNeed >= 5 ? 1 : 0;
      const requestCount = Math.min(12, baseNeed + buffer);
      const blueprint =
        batchBlueprints[idx] ||
        buildTopUpBatchBlueprint({
          batchIndex: idx,
          requestCount,
          safeTopics,
          topicDetailsMap,
          targetTotalCount: targetObjCount,
          currentTopicCounts,
        });
      try {
        const batch = await generateObjectiveBatch(
          requestCount,
          blueprint,
          batchCounts.length,
          getCurrentMemoryItems()
        );
        appendUniqueObjective(batch, false);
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

    // Multi-pass top-up loop (up to 5 passes) targeting under-represented topics to guarantee exact requested count
    let topUpPass = 0;
    let consecutiveEmptyTopUps = 0;
    while (objectiveQuestions.length < targetObjCount && topUpPass < 5 && consecutiveEmptyTopUps < 2) {
      const deficit = targetObjCount - objectiveQuestions.length;
      const requestCount = Math.min(12, deficit + (deficit >= 3 ? 2 : 1));
      const topUpBlueprint = buildTopUpBatchBlueprint({
        batchIndex: batchCounts.length + topUpPass,
        requestCount,
        safeTopics,
        topicDetailsMap,
        targetTotalCount: targetObjCount,
        currentTopicCounts,
      });
      try {
        const topUp = await generateObjectiveBatch(
          requestCount,
          topUpBlueprint,
          batchCounts.length + topUpPass + 1,
          getCurrentMemoryItems()
        );
        // Keep strict fuzzy dedup for first 3 top-ups; relax slightly only on final passes for narrow single-topic 60-MCQ sets
        const added = appendUniqueObjective(topUp, topUpPass >= 3);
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
      if (objectiveQuestions.length < targetObjCount && topUpPass < 5) {
        await new Promise((r) => setTimeout(r, 120));
      }
    }

    let theoryQuestions: RawTheoryQ[] = [];
    if (targetTheoryCount > 0) {
      const seenTheoryPrompts = [...initialVerifiedTheoryPrompts];
      const appendUniqueTheory = (items: RawTheoryQ[]) => {
        for (const tq of items) {
          if (theoryQuestions.length >= targetTheoryCount) break;
          const combinedStem = [
            tq.partAPrompt || '',
            ...(tq.subParts || []).map((sp) => sp.prompt || ''),
          ]
            .filter(Boolean)
            .join(' ');
          if (!combinedStem.trim()) continue;
          if (isDuplicateTheoryQuestion(combinedStem, seenTheoryPrompts)) continue;
          seenTheoryPrompts.push(combinedStem);
          theoryQuestions.push(tq);
        }
      };

      try {
        const initialTheory = await generateTheorySection(targetTheoryCount, seenTheoryPrompts);
        appendUniqueTheory(initialTheory);
      } catch (err) {
        if (objectiveQuestions.length === 0) {
          throw err;
        }
      }
      // Top-up pass if theory section returned fewer unique questions than requested
      if (theoryQuestions.length < targetTheoryCount) {
        const missingTheory = targetTheoryCount - theoryQuestions.length;
        try {
          const extraTheory = await generateTheorySection(
            missingTheory,
            seenTheoryPrompts,
            '-topup'
          );
          appendUniqueTheory(extraTheory);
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

    // Balance correct answer letters (A/B/C/D) across the exam while protecting position-dependent options
    const balancedObjectives = shuffleObjectiveOptionsBalanced(
      objectiveQuestions.slice(0, targetObjCount)
    );

    return res.json({
      objectiveQuestions: balancedObjectives,
      theoryQuestions: theoryQuestions.slice(0, targetTheoryCount),
    });
  } catch (err) {
    const formatted = provider.handleProviderError(err);
    return res.status(formatted.status).json({
      error: formatted.message,
      code: formatted.code,
      category: formatted.category,
      retryable: formatted.retryable,
    });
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
    return res.status(formatted.status).json({
      error: formatted.message,
      code: formatted.code,
      category: formatted.category,
      retryable: formatted.retryable,
    });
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
    return res.status(formatted.status).json({
      error: formatted.message,
      code: formatted.code,
      category: formatted.category,
      retryable: formatted.retryable,
    });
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

