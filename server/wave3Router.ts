import crypto from 'crypto';
import { Request, Response } from 'express';
import { getAiProvider } from './ai/index.js';
import {
  isClerkBackendEnabled,
  isMissingTableError,
  lookupSupabaseProfileId,
  resolveVerifiedClerkEmail,
  resolveVerifiedClerkUserId,
  verifyFounderRequest,
} from './clerkAuth.js';
import { isSupabaseConfigured, supabaseAdmin } from './supabaseClient.js';
import { checkQuotaAllowance, setFallbackSubscription } from './usageLedger.js';
import {
  buildV2UpdateAndReviewEmailPayload,
  isResendConfigured,
  sendResendBatchEmails,
  sendV2UpdateAnnouncementEmail,
  sendWeeklyTop3ProRewardEmail,
} from './emailService.js';

interface SanitizedAvatarConfig {
  eyeStyle: 'happy' | 'focused' | 'glasses' | 'wink' | 'starry';
  orbStyle: 'midnight' | 'cobalt' | 'slate' | 'emerald';
  ringColor: 'cobalt' | 'sky' | 'amber' | 'emerald';
  moodReactive: boolean;
}

interface StoredLeaderboardRecord {
  studentId: string;
  weekKey: string;
  displayName: string;
  initials: string;
  institution: string;
  department: string;
  weeklyXp: number;
  xpTotal: number;
  currentStreak: number;
  level: number;
  levelTitle: string;
  verified: boolean;
  optedIn: boolean;
  avatarConfig?: SanitizedAvatarConfig;
  updatedAt: string;
}

interface StoredSharedSpaceRecord {
  shareCode: string;
  ownerId: string;
  title: string;
  courseCode: string;
  institutionContext: string;
  examStyle: 'theory' | 'objective' | 'both' | 'unsure';
  topics: Array<{
    order: number;
    title: string;
    summary: string;
    parts?: string[];
    sourceRef?: string;
  }>;
  flashcards: Array<{
    topicTitle: string;
    front: string;
    back: string;
    hint?: string;
    tag?: string;
  }>;
  creatorName: string;
  creatorInitials: string;
  creatorInstitution: string;
  creatorVerified: boolean;
  creatorAvatarConfig?: SanitizedAvatarConfig;
  cloneCount: number;
  createdAt: string;
}

const VALID_EYE_STYLES = new Set(['happy', 'focused', 'glasses', 'wink', 'starry']);
const VALID_ORB_STYLES = new Set(['midnight', 'cobalt', 'slate', 'emerald']);
const VALID_RING_COLORS = new Set(['cobalt', 'sky', 'amber', 'emerald']);
const VALID_EXAM_STYLES = new Set(['theory', 'objective', 'both', 'unsure']);
const SHARE_CODE_REGEX = /^[A-Za-z0-9_-]{6,32}$/;

const LEADERBOARD_EVENT_TYPE = 'wave3_leaderboard_entry_v1';
const SHARED_SPACE_EVENT_TYPE = 'wave3_shared_space_v1';

// Resilient live in-memory stores (always mirrored alongside Supabase when configured)
const leaderboardMemory = new Map<string, StoredLeaderboardRecord>(); // key: `${weekKey}:${studentId}`
const sharedSpacesMemory = new Map<string, StoredSharedSpaceRecord>(); // key: shareCode

function cleanText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function cleanMultiline(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().slice(0, maxLen);
}

function clampInt(raw: unknown, min: number, max: number, fallback = 0): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function sanitizeAvatarConfig(raw: unknown): SanitizedAvatarConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const eyeStyle = typeof obj.eyeStyle === 'string' && VALID_EYE_STYLES.has(obj.eyeStyle)
    ? (obj.eyeStyle as SanitizedAvatarConfig['eyeStyle'])
    : 'happy';
  const orbStyle = typeof obj.orbStyle === 'string' && VALID_ORB_STYLES.has(obj.orbStyle)
    ? (obj.orbStyle as SanitizedAvatarConfig['orbStyle'])
    : 'cobalt';
  const ringColor = typeof obj.ringColor === 'string' && VALID_RING_COLORS.has(obj.ringColor)
    ? (obj.ringColor as SanitizedAvatarConfig['ringColor'])
    : 'cobalt';
  return {
    eyeStyle,
    orbStyle,
    ringColor,
    moodReactive: obj.moodReactive !== false,
  };
}

function computeInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'ST';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[parts.length - 1][0] || ''}`.toUpperCase();
}

function getServerMondayWeekKey(date: Date = new Date()): string {
  const utc = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 12, 0, 0));
  const day = utc.getUTCDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  utc.setUTCDate(utc.getUTCDate() + diffToMonday);
  const y = utc.getUTCFullYear();
  const m = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const d = String(utc.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getPreviousMondayWeekKey(date: Date = new Date()): string {
  const utc = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 12, 0, 0));
  const day = utc.getUTCDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  utc.setUTCDate(utc.getUTCDate() + diffToMonday - 7);
  const y = utc.getUTCFullYear();
  const m = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const d = String(utc.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const CAMPUS_ALIAS_MAP: Array<[RegExp, string]> = [
  [/\b(uniben|university of benin)\b/i, 'university of benin uniben'],
  [/\b(unilag|university of lagos)\b/i, 'university of lagos unilag'],
  [/\b(ui|university of ibadan)\b/i, 'university of ibadan ui'],
  [/\b(oau|obafemi awolowo)\b/i, 'obafemi awolowo university oau'],
  [/\b(unn|university of nigeria)\b/i, 'university of nigeria nsukka unn'],
  [/\b(abu|ahmadu bello)\b/i, 'ahmadu bello university abu'],
  [/\b(futa|federal university of technology akure)\b/i, 'federal university of technology akure futa'],
  [/\b(lasu|lagos state university)\b/i, 'lagos state university lasu'],
  [/\b(uniport|university of port harcourt)\b/i, 'university of port harcourt uniport'],
  [/\b(covenant university|cu)\b/i, 'covenant university'],
];

function normalizeCampusKey(institution: string): string {
  const raw = institution
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  if (!raw) return '';
  for (const [pattern, canonical] of CAMPUS_ALIAS_MAP) {
    if (pattern.test(raw)) return canonical;
  }
  return raw;
}

function parseJsonLoose<T>(rawText: string): T {
  const cleaned = (rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) return {} as T;
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const firstObj = cleaned.indexOf('{');
    const lastObj = cleaned.lastIndexOf('}');
    if (firstObj !== -1 && lastObj > firstObj) {
      try {
        return JSON.parse(cleaned.slice(firstObj, lastObj + 1)) as T;
      } catch {
        return {} as T;
      }
    }
    return {} as T;
  }
}

async function resolveCallerIdentity(req: Request): Promise<{
  ok: true;
  studentId: string;
  profileId: string | null;
} | {
  ok: false;
  status: 401;
  error: string;
}> {
  if (isClerkBackendEnabled()) {
    const clerkUserId = await resolveVerifiedClerkUserId(req);
    if (!clerkUserId) {
      return { ok: false, status: 401, error: 'Authentication required.' };
    }
    try {
      const { profileId } = await lookupSupabaseProfileId(clerkUserId);
      return { ok: true, studentId: clerkUserId, profileId };
    } catch {
      return { ok: true, studentId: clerkUserId, profileId: null };
    }
  }
  const previewFallback = cleanText(req.headers['x-apex-local-user'] || req.body?.localUserId, 80) || 'local-student';
  return { ok: true, studentId: previewFallback, profileId: null };
}

/* -------------------------------------------------------------------------- */
/* 1. AI Smart Flashcards Generation                                          */
/* -------------------------------------------------------------------------- */

export async function handleGenerateFlashcards(req: Request, res: Response) {
  const provider = getAiProvider();
  try {
    const auth = await resolveCallerIdentity(req);
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }

    const quota = await checkQuotaAllowance(req, { kind: 'ai_utility' });
    if (!quota.allowed) {
      return res.status(quota.status).json({
        error: quota.message,
        code: quota.code,
        limitType: quota.limitType,
        usage: quota.usage,
      });
    }

    const courseTitle = cleanText(req.body?.courseTitle, 160);
    const courseCode = cleanText(req.body?.courseCode, 40);
    const institutionContext = cleanText(req.body?.institutionContext, 120);
    const topicTitle = cleanText(req.body?.topicTitle, 200);
    const topicSummary = cleanMultiline(req.body?.topicSummary, 600);
    const groundingContext = cleanMultiline(req.body?.groundingContext, 9000);
    const count = clampInt(req.body?.count, 4, 12, 8);
    const existingFronts = Array.isArray(req.body?.existingFronts)
      ? req.body.existingFronts
          .filter((x: unknown): x is string => typeof x === 'string')
          .map((s: string) => s.trim().slice(0, 120))
          .filter(Boolean)
          .slice(0, 25)
      : [];

    if (!courseTitle && !topicTitle) {
      return res.status(400).json({ error: 'Course title or topic title is required.' });
    }

    const avoidBlock =
      existingFronts.length > 0
        ? `\nAvoid repeating these existing card prompts:\n${existingFronts.map((f: string) => `- ${f}`).join('\n')}`
        : '';

    const prompt = `Create ${count} high-yield university active-recall flashcards for "${topicTitle || courseTitle}" in "${courseTitle}"${courseCode ? ` (${courseCode})` : ''}${institutionContext ? ` — ${institutionContext}` : ''}.
${topicSummary ? `Topic scope: ${topicSummary}` : ''}
${groundingContext ? `\nCourse material excerpts:\n${groundingContext}` : ''}${avoidBlock}

Rules:
- Each card must test ONE sharp, exam-relevant concept, formula, definition, mechanism, or distinction.
- \`front\`: concise question or prompt (1-2 sentences, use standard LaTeX $...$ for math formulas where helpful).
- \`back\`: crisp, accurate answer (2-4 sentences max, directly answering the front with key formula or exam point).
- \`hint\`: short 1-line memory cue (not giving away the full answer).
- \`tag\`: short 1-2 word label (e.g. "Definition", "Formula", "Mechanism", "Exam Trap", "Law").`;

    const response = await provider.generateResponse({
      studentId: quota.aiOptions.studentId || auth.studentId,
      studentPlan: quota.aiOptions.studentPlan,
      ecoModeActive: quota.aiOptions.ecoModeActive,
      allowPaidFallback: quota.aiOptions.allowPaidFallback,
      fallbackPreferCheap: quota.aiOptions.fallbackPreferCheap,
      workspaceId: cleanText(req.body?.workspaceId, 80) || undefined,
      endpointTag: 'flashcards.generate',
      reasoningEffort: 'low',
      maxOutputTokens: 2048,
      input: prompt,
      jsonSchema: {
        name: 'spaced_flashcards_batch',
        strict: true,
        schema: {
          type: 'object',
          properties: {
            cards: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  front: { type: 'string' },
                  back: { type: 'string' },
                  hint: { type: 'string' },
                  tag: { type: 'string' },
                },
                required: ['front', 'back', 'hint', 'tag'],
                additionalProperties: false,
              },
            },
          },
          required: ['cards'],
          additionalProperties: false,
        },
      },
    });

    const parsed = parseJsonLoose<{
      cards?: Array<{ front?: string; back?: string; hint?: string; tag?: string }>;
    }>(response.text);

    const cards = (parsed.cards || [])
      .map((c) => ({
        front: cleanMultiline(c?.front, 450),
        back: cleanMultiline(c?.back, 900),
        hint: cleanText(c?.hint, 180) || undefined,
        tag: cleanText(c?.tag, 32) || undefined,
      }))
      .filter((c) => c.front.length >= 4 && c.back.length >= 2)
      .slice(0, 12);

    return res.json({
      ok: true,
      cards,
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
}

/* -------------------------------------------------------------------------- */
/* 2. Campus & All-Universities Weekly Leaderboard                            */
/* -------------------------------------------------------------------------- */

async function persistLeaderboardToSupabase(
  record: StoredLeaderboardRecord,
  profileId: string | null
): Promise<void> {
  if (!isSupabaseConfigured()) return;
  try {
    const { data: existingRows, error: findErr } = await supabaseAdmin
      .from('subscription_history')
      .select('id, metadata')
      .eq('event_type', LEADERBOARD_EVENT_TYPE)
      .order('created_at', { ascending: false })
      .limit(200);

    if (findErr) {
      if (!isMissingTableError(findErr)) {
        console.warn('[Leaderboard] Supabase lookup warning:', findErr.message);
      }
      return;
    }

    const existing = (existingRows || []).find((row) => {
      const meta = row.metadata as Record<string, unknown> | null;
      return meta?.weekKey === record.weekKey && meta?.studentId === record.studentId;
    });

    if (existing?.id) {
      await supabaseAdmin
        .from('subscription_history')
        .update({ metadata: record })
        .eq('id', existing.id);
    } else {
      await supabaseAdmin.from('subscription_history').insert({
        user_id: profileId || null,
        event_type: LEADERBOARD_EVENT_TYPE,
        to_plan: record.weekKey,
        metadata: record,
      });
    }
  } catch (err) {
    console.warn(
      '[Leaderboard] Persist fallback to memory:',
      err instanceof Error ? err.message : String(err)
    );
  }
}

async function loadWeekLeaderboardRecords(weekKey: string): Promise<StoredLeaderboardRecord[]> {
  const merged = new Map<string, StoredLeaderboardRecord>();

  if (isSupabaseConfigured()) {
    try {
      const { data, error } = await supabaseAdmin
        .from('subscription_history')
        .select('metadata, created_at')
        .eq('event_type', LEADERBOARD_EVENT_TYPE)
        .eq('to_plan', weekKey)
        .order('created_at', { ascending: false })
        .limit(300);

      if (!error && Array.isArray(data)) {
        for (const row of data) {
          const meta = row.metadata as Partial<StoredLeaderboardRecord> | null;
          if (!meta || typeof meta.studentId !== 'string' || meta.weekKey !== weekKey) continue;
          const prev = merged.get(meta.studentId);
          if (!prev || (meta.updatedAt || '') > prev.updatedAt) {
            merged.set(meta.studentId, {
              studentId: meta.studentId,
              weekKey,
              displayName: cleanText(meta.displayName, 80) || 'Student',
              initials: cleanText(meta.initials, 4) || computeInitials(String(meta.displayName || 'Student')),
              institution: cleanText(meta.institution, 120) || 'University',
              department: cleanText(meta.department, 100),
              weeklyXp: clampInt(meta.weeklyXp, 0, 50000, 0),
              xpTotal: clampInt(meta.xpTotal, 0, 500000, 0),
              currentStreak: clampInt(meta.currentStreak, 0, 1000, 0),
              level: clampInt(meta.level, 1, 6, 1),
              levelTitle: cleanText(meta.levelTitle, 40) || 'Freshman',
              verified: Boolean(meta.verified),
              optedIn: meta.optedIn !== false,
              avatarConfig: sanitizeAvatarConfig(meta.avatarConfig),
              updatedAt: typeof meta.updatedAt === 'string' ? meta.updatedAt : new Date().toISOString(),
            });
          }
        }
      }
    } catch {
      // Fall through cleanly to memory cache
    }
  }

  for (const record of leaderboardMemory.values()) {
    if (record.weekKey !== weekKey) continue;
    const prev = merged.get(record.studentId);
    if (!prev || record.updatedAt >= prev.updatedAt) {
      merged.set(record.studentId, record);
    }
  }

  return Array.from(merged.values());
}

export async function handleSyncLeaderboard(req: Request, res: Response) {
  try {
    const auth = await resolveCallerIdentity(req);
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }

    const weekKey = getServerMondayWeekKey();
    const displayName = cleanText(req.body?.displayName, 80) || 'Student';
    const institution = cleanText(req.body?.institution, 120) || 'University';
    const department = cleanText(req.body?.department, 100);
    const weeklyXp = clampInt(req.body?.weeklyXp, 0, 50000, 0);
    const xpTotal = clampInt(req.body?.xpTotal, 0, 500000, weeklyXp);
    const currentStreak = clampInt(req.body?.currentStreak, 0, 1000, 0);
    const level = clampInt(req.body?.level, 1, 6, 1);
    const levelTitle = cleanText(req.body?.levelTitle, 40) || 'Freshman';
    const verified = Boolean(req.body?.verified);
    const optedIn = req.body?.optedIn !== false;
    const avatarConfig = sanitizeAvatarConfig(req.body?.avatarConfig);

    const record: StoredLeaderboardRecord = {
      studentId: auth.studentId,
      weekKey,
      displayName,
      initials: computeInitials(displayName),
      institution,
      department,
      weeklyXp,
      xpTotal,
      currentStreak,
      level,
      levelTitle,
      verified,
      optedIn,
      avatarConfig,
      updatedAt: new Date().toISOString(),
    };

    leaderboardMemory.set(`${weekKey}:${auth.studentId}`, record);
    void persistLeaderboardToSupabase(record, auth.profileId);

    return res.json({ ok: true, weekKey, optedIn });
  } catch (err) {
    console.error('[Leaderboard] Sync error:', err instanceof Error ? err.message : String(err));
    return res.status(500).json({ error: 'Unable to sync weekly leaderboard right now.' });
  }
}

async function loadAllRegisteredStudentsAsBaseRecords(
  weekKey: string
): Promise<StoredLeaderboardRecord[]> {
  const out: StoredLeaderboardRecord[] = [];
  if (!isSupabaseConfigured()) return out;
  try {
    const { data, error } = await supabaseAdmin
      .from('user_profiles')
      .select('id, clerk_user_id, full_name, institution, study_level, created_at')
      .order('created_at', { ascending: true })
      .limit(500);

    if (error || !Array.isArray(data)) return out;

    for (const row of data) {
      const studentId = cleanText(row.clerk_user_id || row.id, 120);
      if (!studentId) continue;
      const displayName = cleanText(row.full_name, 80) || 'Student';
      const institution = cleanText(row.institution, 120) || 'University';
      const studyLevelRaw = cleanText(row.study_level, 120);
      const deptMatch = studyLevelRaw.includes('·') ? studyLevelRaw.split('·').slice(1).join('·').trim() : '';

      out.push({
        studentId,
        weekKey,
        displayName,
        initials: computeInitials(displayName),
        institution,
        department: deptMatch,
        weeklyXp: 0,
        xpTotal: 0,
        currentStreak: 0,
        level: 1,
        levelTitle: 'Freshman',
        verified: false,
        optedIn: true,
        updatedAt: typeof row.created_at === 'string' ? row.created_at : new Date(0).toISOString(),
      });
    }
  } catch {
    // Non-fatal fallback
  }
  return out;
}

async function loadMergedWeekLeaderboard(weekKey: string): Promise<StoredLeaderboardRecord[]> {
  const [activeRecords, registeredBase] = await Promise.all([
    loadWeekLeaderboardRecords(weekKey),
    loadAllRegisteredStudentsAsBaseRecords(weekKey),
  ]);

  const merged = new Map<string, StoredLeaderboardRecord>();

  // Seed with every registered student (0 XP floor) so every classmate appears on their school board
  for (const base of registeredBase) {
    merged.set(base.studentId, base);
  }

  // Overlay active weekly XP, avatar, streak, and opt-in preference
  for (const rec of activeRecords) {
    const prev = merged.get(rec.studentId);
    merged.set(rec.studentId, {
      ...prev,
      ...rec,
      institution:
        rec.institution && rec.institution !== 'University'
          ? rec.institution
          : prev?.institution || rec.institution || 'University',
      department: rec.department || prev?.department || '',
    });
  }

  return Array.from(merged.values());
}

export async function handleGetLeaderboard(req: Request, res: Response) {
  try {
    const auth = await resolveCallerIdentity(req);
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }

    // Trigger idempotent Monday Top-3 Free Pro settlement for last week (non-blocking)
    void settlePreviousWeekTop3ProRewards().catch(() => undefined);

    const weekKey = getServerMondayWeekKey();
    const rawScope = typeof req.query.scope === 'string' ? req.query.scope.toLowerCase() : 'campus';
    const scope: 'campus' | 'all' = rawScope === 'all' ? 'all' : 'campus';
    const queryInstitution = cleanText(req.query.institution, 120);

    const allRecords = await loadMergedWeekLeaderboard(weekKey);
    const callerRecord = allRecords.find((r) => r.studentId === auth.studentId) || null;
    const campusName =
      (callerRecord?.institution && callerRecord.institution !== 'University'
        ? callerRecord.institution
        : queryInstitution) || 'Your School';
    const campusKey = normalizeCampusKey(campusName);

    const visible = allRecords.filter((r) => {
      if (!r.optedIn) return false;
      if (scope === 'campus' && campusKey && campusKey !== 'university' && campusKey !== 'your school') {
        return normalizeCampusKey(r.institution) === campusKey;
      }
      return true;
    });

    visible.sort((a, b) => {
      if (b.weeklyXp !== a.weeklyXp) return b.weeklyXp - a.weeklyXp;
      if (b.currentStreak !== a.currentStreak) return b.currentStreak - a.currentStreak;
      if (b.xpTotal !== a.xpTotal) return b.xpTotal - a.xpTotal;
      return a.displayName.localeCompare(b.displayName);
    });

    const ranked = visible.map((r, idx) => ({
      rank: idx + 1,
      studentId: r.studentId === auth.studentId ? 'me' : `student-${idx + 1}`,
      displayName: r.displayName,
      initials: r.initials,
      institution: r.institution,
      department: r.department || undefined,
      weeklyXp: r.weeklyXp,
      xpTotal: r.xpTotal,
      currentStreak: r.currentStreak,
      level: r.level,
      levelTitle: r.levelTitle,
      verified: r.verified,
      avatarConfig: r.avatarConfig,
      isCurrentUser: r.studentId === auth.studentId,
    }));

    const currentUserEntry = ranked.find((e) => e.isCurrentUser) || null;
    const lastWeekReward = getStudentLastWeekReward(auth.studentId);

    return res.json({
      weekKey,
      scope,
      campusName,
      entries: ranked.slice(0, 150),
      currentUserEntry,
      totalParticipants: ranked.length,
      optedIn: callerRecord ? callerRecord.optedIn : true,
      top3RewardInfo: {
        daysGranted: 3,
        nextAwardDay: 'Monday',
        currentUserWonLastWeek: Boolean(lastWeekReward),
        lastWeekRank: lastWeekReward?.rank,
        proRewardExpiresAt: lastWeekReward?.expiresAt,
      },
    });
  } catch (err) {
    console.error('[Leaderboard] Fetch error:', err instanceof Error ? err.message : String(err));
    return res.status(500).json({ error: 'Unable to load weekly leaderboard right now.' });
  }
}

/* -------------------------------------------------------------------------- */
/* 3. Cloneable Class Study Space Share Links (WhatsApp Course Sharing)       */
/* -------------------------------------------------------------------------- */

async function persistSharedSpaceToSupabase(
  record: StoredSharedSpaceRecord,
  profileId: string | null
): Promise<void> {
  if (!isSupabaseConfigured()) return;
  try {
    const { data: existing, error: findErr } = await supabaseAdmin
      .from('subscription_history')
      .select('id')
      .eq('event_type', SHARED_SPACE_EVENT_TYPE)
      .eq('to_plan', record.shareCode)
      .maybeSingle();

    if (findErr && !isMissingTableError(findErr)) {
      console.warn('[SharedSpaces] Supabase lookup warning:', findErr.message);
      return;
    }

    if (existing?.id) {
      await supabaseAdmin
        .from('subscription_history')
        .update({ metadata: record })
        .eq('id', existing.id);
    } else {
      await supabaseAdmin.from('subscription_history').insert({
        user_id: profileId || null,
        event_type: SHARED_SPACE_EVENT_TYPE,
        to_plan: record.shareCode,
        metadata: record,
      });
    }
  } catch (err) {
    console.warn(
      '[SharedSpaces] Persist fallback to memory:',
      err instanceof Error ? err.message : String(err)
    );
  }
}

async function loadSharedSpace(shareCode: string): Promise<StoredSharedSpaceRecord | null> {
  const cached = sharedSpacesMemory.get(shareCode);
  if (cached) return cached;

  if (isSupabaseConfigured()) {
    try {
      const { data, error } = await supabaseAdmin
        .from('subscription_history')
        .select('metadata')
        .eq('event_type', SHARED_SPACE_EVENT_TYPE)
        .eq('to_plan', shareCode)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!error && data?.metadata) {
        const meta = data.metadata as StoredSharedSpaceRecord;
        if (meta && meta.shareCode === shareCode) {
          sharedSpacesMemory.set(shareCode, meta);
          return meta;
        }
      }
    } catch {
      // Ignore and return null
    }
  }

  return null;
}

function toPublicSharedSpacePreview(record: StoredSharedSpaceRecord) {
  return {
    shareCode: record.shareCode,
    title: record.title,
    courseCode: record.courseCode,
    institutionContext: record.institutionContext,
    examStyle: record.examStyle,
    topics: record.topics,
    flashcards: record.flashcards,
    creatorName: record.creatorName,
    creatorInitials: record.creatorInitials,
    creatorInstitution: record.creatorInstitution || undefined,
    creatorVerified: record.creatorVerified,
    creatorAvatarConfig: record.creatorAvatarConfig,
    cloneCount: record.cloneCount,
    createdAt: record.createdAt,
  };
}

export async function handleCreateSharedSpace(req: Request, res: Response) {
  try {
    const auth = await resolveCallerIdentity(req);
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }

    const title = cleanText(req.body?.title, 160);
    if (!title) {
      return res.status(400).json({ error: 'Study space title is required.' });
    }

    const courseCode = cleanText(req.body?.courseCode, 40) || 'COURSE';
    const institutionContext = cleanText(req.body?.institutionContext, 140) || 'University course';
    const rawExamStyle = cleanText(req.body?.examStyle, 24);
    const examStyle = VALID_EXAM_STYLES.has(rawExamStyle)
      ? (rawExamStyle as StoredSharedSpaceRecord['examStyle'])
      : 'both';

    const rawTopics = Array.isArray(req.body?.topics) ? req.body.topics : [];
    const topics = rawTopics
      .slice(0, 40)
      .map((t: Record<string, unknown>, idx: number) => ({
        order: clampInt(t?.order, 1, 99, idx + 1),
        title: cleanText(t?.title, 180),
        summary: cleanMultiline(t?.summary, 420),
        parts: Array.isArray(t?.parts)
          ? t.parts
              .filter((p): p is string => typeof p === 'string')
              .map((p) => cleanText(p, 120))
              .filter(Boolean)
              .slice(0, 6)
          : undefined,
        sourceRef: cleanText(t?.sourceRef, 120) || undefined,
      }))
      .filter((t: { title: string }) => t.title.length > 0);

    if (topics.length === 0) {
      return res.status(400).json({ error: 'Add at least one topic before sharing this Study Space.' });
    }

    const includeFlashcards = req.body?.includeFlashcards !== false;
    const rawCards = includeFlashcards && Array.isArray(req.body?.flashcards) ? req.body.flashcards : [];
    const flashcards = rawCards
      .slice(0, 60)
      .map((c: Record<string, unknown>) => ({
        topicTitle: cleanText(c?.topicTitle, 140) || topics[0].title,
        front: cleanMultiline(c?.front, 450),
        back: cleanMultiline(c?.back, 900),
        hint: cleanText(c?.hint, 180) || undefined,
        tag: cleanText(c?.tag, 32) || undefined,
      }))
      .filter((c: { front: string; back: string }) => c.front.length > 0 && c.back.length > 0);

    const creatorName = cleanText(req.body?.creatorName, 80) || 'ApexStudy Scholar';
    const creatorInstitution = cleanText(req.body?.creatorInstitution, 120);
    const creatorVerified = Boolean(req.body?.creatorVerified);
    const creatorAvatarConfig = sanitizeAvatarConfig(req.body?.creatorAvatarConfig);

    const shareCode = crypto.randomBytes(6).toString('base64url');
    const record: StoredSharedSpaceRecord = {
      shareCode,
      ownerId: auth.studentId,
      title,
      courseCode,
      institutionContext,
      examStyle,
      topics,
      flashcards,
      creatorName,
      creatorInitials: computeInitials(creatorName),
      creatorInstitution,
      creatorVerified,
      creatorAvatarConfig,
      cloneCount: 0,
      createdAt: new Date().toISOString(),
    };

    sharedSpacesMemory.set(shareCode, record);
    await persistSharedSpaceToSupabase(record, auth.profileId);

    return res.json({
      ok: true,
      shareCode,
      space: toPublicSharedSpacePreview(record),
    });
  } catch (err) {
    console.error('[SharedSpaces] Create error:', err instanceof Error ? err.message : String(err));
    return res.status(500).json({ error: 'Unable to create share link right now.' });
  }
}

export async function handleGetSharedSpace(req: Request, res: Response) {
  try {
    const shareCode = typeof req.params.code === 'string' ? req.params.code.trim() : '';
    if (!SHARE_CODE_REGEX.test(shareCode)) {
      return res.status(400).json({ error: 'Invalid course share link.' });
    }

    const record = await loadSharedSpace(shareCode);
    if (!record) {
      return res.status(404).json({ error: 'This shared Study Space link could not be found.' });
    }

    return res.json({
      ok: true,
      space: toPublicSharedSpacePreview(record),
    });
  } catch (err) {
    console.error('[SharedSpaces] Fetch error:', err instanceof Error ? err.message : String(err));
    return res.status(500).json({ error: 'Unable to load shared Study Space right now.' });
  }
}

export async function handleCloneSharedSpace(req: Request, res: Response) {
  try {
    const auth = await resolveCallerIdentity(req);
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }

    const shareCode = typeof req.params.code === 'string' ? req.params.code.trim() : '';
    if (!SHARE_CODE_REGEX.test(shareCode)) {
      return res.status(400).json({ error: 'Invalid course share link.' });
    }

    const record = await loadSharedSpace(shareCode);
    if (!record) {
      return res.status(404).json({ error: 'This shared Study Space link could not be found.' });
    }

    const updated: StoredSharedSpaceRecord = {
      ...record,
      cloneCount: record.cloneCount + 1,
    };
    sharedSpacesMemory.set(shareCode, updated);
    void persistSharedSpaceToSupabase(updated, auth.profileId);

    return res.json({
      ok: true,
      space: toPublicSharedSpacePreview(updated),
    });
  } catch (err) {
    console.error('[SharedSpaces] Clone error:', err instanceof Error ? err.message : String(err));
    return res.status(500).json({ error: 'Unable to clone shared Study Space right now.' });
  }
}

/* -------------------------------------------------------------------------- */
/* 4. Automatic Monday Top-3 Free Pro Settlement (3 Days of Pro per School)   */
/* -------------------------------------------------------------------------- */

const TOP3_SETTLEMENT_EVENT_TYPE = 'weekly_top3_settlement_v1';
const TOP3_REWARD_EVENT_TYPE = 'weekly_top3_pro_reward_v1';
const STUDENT_NOTIFICATION_EVENT_TYPE = 'student_notification_v1';
const COURSE_REQUEST_EVENT_TYPE = 'course_request_v1';
const V2_EMAIL_SENT_EVENT_TYPE = 'v2_update_email_sent_v1';

interface WeeklyTop3WinnerRecord {
  weekKey: string;
  studentId: string;
  institution: string;
  rank: number;
  weeklyXp: number;
  expiresAt: string;
  alreadyPlus: boolean;
  grantedAt: string;
}

export interface StoredStudentNotification {
  id: string;
  studentId: string;
  dedupeKey: string;
  kind: 'rank_nudge' | 'top3_pro_won' | 'streak' | 'app_update' | 'xp_tip';
  emoji: string;
  title: string;
  body: string;
  actionView?: 'home' | 'leaderboard' | 'workspaces' | 'explore' | 'create-workspace' | 'settings';
  actionLabel?: string;
  read: boolean;
  createdAt: string;
}

interface StoredCourseRequest {
  id: string;
  studentId: string;
  studentName: string;
  institution: string;
  studyLevel: string;
  department: string;
  courseCodes: string;
  note: string;
  createdAt: string;
}

const settledWeeksMemory = new Set<string>();
const weeklyRewardsByStudent = new Map<string, WeeklyTop3WinnerRecord>(); // key: `${weekKey}:${studentId}`
const notificationsByStudent = new Map<string, StoredStudentNotification[]>();
const lastObservedRankByStudent = new Map<string, number>();
const v2EmailSentMemory = new Set<string>();
const courseRequestsMemory: StoredCourseRequest[] = [];
let settlementInFlight: Promise<void> | null = null;

function getStudentLastWeekReward(studentId: string): WeeklyTop3WinnerRecord | null {
  const prevWeek = getPreviousMondayWeekKey();
  return weeklyRewardsByStudent.get(`${prevWeek}:${studentId}`) || null;
}

async function addStudentNotificationInternal(
  studentId: string,
  profileId: string | null,
  input: Omit<StoredStudentNotification, 'id' | 'studentId' | 'read' | 'createdAt'>
): Promise<StoredStudentNotification | null> {
  const list = notificationsByStudent.get(studentId) || [];
  if (list.some((n) => n.dedupeKey === input.dedupeKey)) {
    return null;
  }

  const item: StoredStudentNotification = {
    id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    studentId,
    ...input,
    read: false,
    createdAt: new Date().toISOString(),
  };

  notificationsByStudent.set(studentId, [item, ...list].slice(0, 40));

  if (isSupabaseConfigured()) {
    try {
      await supabaseAdmin.from('subscription_history').insert({
        user_id: profileId || null,
        event_type: STUDENT_NOTIFICATION_EVENT_TYPE,
        to_plan: `${studentId}:${input.dedupeKey}`.slice(0, 120),
        metadata: item,
      });
    } catch {
      // Non-fatal
    }
  }
  return item;
}

async function grantThreeDaysProToWinner(params: {
  studentId: string;
  displayName: string;
  institution: string;
  rank: number;
  weeklyXp: number;
  prevWeekKey: string;
}): Promise<WeeklyTop3WinnerRecord> {
  const now = new Date();
  const threeDaysMs = 3 * 24 * 60 * 60 * 1000;
  let expiresAt = new Date(now.getTime() + threeDaysMs);
  let alreadyPlus = false;
  let profileId: string | null = null;
  let recipientEmail: string | null = null;

  if (isSupabaseConfigured()) {
    try {
      const { data: profile } = await supabaseAdmin
        .from('user_profiles')
        .select('id, email, full_name')
        .or(`clerk_user_id.eq.${params.studentId},id.eq.${params.studentId}`)
        .maybeSingle();

      if (profile?.id) {
        profileId = profile.id;
        recipientEmail = typeof profile.email === 'string' && profile.email.includes('@') ? profile.email : null;

        const { data: sub } = await supabaseAdmin
          .from('user_subscriptions')
          .select('id, plan_id, status, current_period_end, billing_cycle')
          .eq('user_id', profile.id)
          .maybeSingle();

        const activeEnd =
          sub?.current_period_end && !isNaN(new Date(sub.current_period_end).getTime())
            ? new Date(sub.current_period_end)
            : null;
        const hasActivePaid = Boolean(sub?.status === 'active' && activeEnd && activeEnd.getTime() > now.getTime());

        if (sub?.plan_id === 'plus' && hasActivePaid) {
          alreadyPlus = true;
          expiresAt = activeEnd || expiresAt;
        } else {
          const baseDate = sub?.plan_id === 'pro' && hasActivePaid && activeEnd ? activeEnd : now;
          expiresAt = new Date(baseDate.getTime() + threeDaysMs);

          if (sub?.id) {
            await supabaseAdmin
              .from('user_subscriptions')
              .update({
                plan_id: 'pro',
                status: 'active',
                billing_cycle: sub.billing_cycle || 'monthly',
                current_period_start: now.toISOString(),
                current_period_end: expiresAt.toISOString(),
                updated_at: now.toISOString(),
              })
              .eq('id', sub.id);
          } else {
            await supabaseAdmin.from('user_subscriptions').insert({
              user_id: profile.id,
              plan_id: 'pro',
              status: 'active',
              billing_cycle: 'monthly',
              current_period_start: now.toISOString(),
              current_period_end: expiresAt.toISOString(),
            });
          }
        }
      }
    } catch (err) {
      console.warn('[Top3Pro] Supabase grant warning:', err instanceof Error ? err.message : String(err));
    }
  }

  // Also update in-memory fallback subscription so preview / non-Supabase sessions immediately get Pro
  if (!alreadyPlus) {
    setFallbackSubscription(params.studentId, {
      user_id: params.studentId,
      plan_id: 'pro',
      status: 'active',
      billing_cycle: 'monthly',
      current_period_start: now.toISOString(),
      current_period_end: expiresAt.toISOString(),
      renews_on: expiresAt.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      }),
    });
  }

  const rewardRecord: WeeklyTop3WinnerRecord = {
    weekKey: params.prevWeekKey,
    studentId: params.studentId,
    institution: params.institution,
    rank: params.rank,
    weeklyXp: params.weeklyXp,
    expiresAt: expiresAt.toISOString(),
    alreadyPlus,
    grantedAt: now.toISOString(),
  };

  weeklyRewardsByStudent.set(`${params.prevWeekKey}:${params.studentId}`, rewardRecord);

  if (isSupabaseConfigured()) {
    try {
      await supabaseAdmin.from('subscription_history').insert({
        user_id: profileId,
        event_type: TOP3_REWARD_EVENT_TYPE,
        to_plan: `${params.prevWeekKey}:${params.studentId}`.slice(0, 120),
        metadata: rewardRecord,
      });
    } catch {
      // Non-fatal
    }
  }

  const medal = params.rank === 1 ? '🥇' : params.rank === 2 ? '🥈' : '🥉';
  const expiresLabel = expiresAt.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });

  await addStudentNotificationInternal(params.studentId, profileId, {
    dedupeKey: `top3_won_${params.prevWeekKey}`,
    kind: 'top3_pro_won',
    emoji: medal,
    title: `You finished #${params.rank} at ${params.institution}! 🎉`,
    body: alreadyPlus
      ? `Campus Top 3 Champion! Your Plus plan stays active while you defend your #${params.rank} crown this week 🏆`
      : `You just unlocked 3 FREE days of ApexStudy Pro (active until ${expiresLabel})! Jump in and enjoy higher limits 🚀`,
    actionView: 'leaderboard',
    actionLabel: 'See Rankings',
  });

  if (recipientEmail && isResendConfigured()) {
    void sendWeeklyTop3ProRewardEmail({
      toEmail: recipientEmail,
      studentName: params.displayName,
      institution: params.institution,
      rank: params.rank,
      weeklyXp: params.weeklyXp,
      expiresAtLabel: expiresLabel,
      alreadyPlus,
    }).catch(() => undefined);
  }

  return rewardRecord;
}

export async function settlePreviousWeekTop3ProRewards(): Promise<void> {
  const prevWeekKey = getPreviousMondayWeekKey();
  if (settledWeeksMemory.has(prevWeekKey)) return;
  if (settlementInFlight) return settlementInFlight;

  settlementInFlight = (async () => {
    try {
      // Check Supabase settlement lock so we never double-award across restarts
      if (isSupabaseConfigured()) {
        const { data: existingLock } = await supabaseAdmin
          .from('subscription_history')
          .select('id')
          .eq('event_type', TOP3_SETTLEMENT_EVENT_TYPE)
          .eq('to_plan', prevWeekKey)
          .limit(1)
          .maybeSingle();

        if (existingLock?.id) {
          settledWeeksMemory.add(prevWeekKey);
          // Warm winner records cache for UI badge display
          const { data: winnerRows } = await supabaseAdmin
            .from('subscription_history')
            .select('metadata')
            .eq('event_type', TOP3_REWARD_EVENT_TYPE)
            .like('to_plan', `${prevWeekKey}:%`)
            .limit(300);
          for (const row of winnerRows || []) {
            const meta = row.metadata as Partial<WeeklyTop3WinnerRecord> | null;
            if (meta?.studentId && meta?.weekKey) {
              weeklyRewardsByStudent.set(`${meta.weekKey}:${meta.studentId}`, meta as WeeklyTop3WinnerRecord);
            }
          }
          return;
        }
      }

      const prevRecords = await loadWeekLeaderboardRecords(prevWeekKey);
      const eligible = prevRecords.filter((r) => r.optedIn && r.weeklyXp > 0);
      if (eligible.length === 0) {
        settledWeeksMemory.add(prevWeekKey);
        return;
      }

      // Group eligible students by normalized university
      const byCampus = new Map<string, StoredLeaderboardRecord[]>();
      for (const rec of eligible) {
        const key = normalizeCampusKey(rec.institution) || 'general';
        const bucket = byCampus.get(key) || [];
        bucket.push(rec);
        byCampus.set(key, bucket);
      }

      const awardedCountByCampus: Record<string, number> = {};
      for (const [campusKey, list] of byCampus.entries()) {
        list.sort((a, b) => {
          if (b.weeklyXp !== a.weeklyXp) return b.weeklyXp - a.weeklyXp;
          if (b.currentStreak !== a.currentStreak) return b.currentStreak - a.currentStreak;
          return b.xpTotal - a.xpTotal;
        });

        const top3 = list.slice(0, 3);
        awardedCountByCampus[campusKey] = top3.length;
        for (let idx = 0; idx < top3.length; idx++) {
          const winner = top3[idx];
          await grantThreeDaysProToWinner({
            studentId: winner.studentId,
            displayName: winner.displayName,
            institution: winner.institution,
            rank: idx + 1,
            weeklyXp: winner.weeklyXp,
            prevWeekKey,
          });
        }
      }

      settledWeeksMemory.add(prevWeekKey);
      if (isSupabaseConfigured()) {
        await supabaseAdmin
          .from('subscription_history')
          .insert({
            user_id: null,
            event_type: TOP3_SETTLEMENT_EVENT_TYPE,
            to_plan: prevWeekKey,
            metadata: {
              prevWeekKey,
              settledAt: new Date().toISOString(),
              campusesSettled: Object.keys(awardedCountByCampus).length,
              awardedCountByCampus,
            },
          })
          .then(() => undefined, () => undefined);
      }
    } finally {
      settlementInFlight = null;
    }
  })();

  return settlementInFlight;
}

/* -------------------------------------------------------------------------- */
/* 5. Friendly Duolingo-Style Notifications API                               */
/* -------------------------------------------------------------------------- */

async function loadNotificationsForStudent(studentId: string): Promise<StoredStudentNotification[]> {
  const byId = new Map<string, StoredStudentNotification>();

  if (isSupabaseConfigured()) {
    try {
      const { data, error } = await supabaseAdmin
        .from('subscription_history')
        .select('id, metadata')
        .eq('event_type', STUDENT_NOTIFICATION_EVENT_TYPE)
        .like('to_plan', `${studentId}:%`)
        .order('created_at', { ascending: false })
        .limit(40);

      if (!error && Array.isArray(data)) {
        for (const row of data) {
          const meta = row.metadata as Partial<StoredStudentNotification> | null;
          if (!meta || !meta.id || !meta.title) continue;
          byId.set(meta.id, meta as StoredStudentNotification);
        }
      }
    } catch {
      // Fall back cleanly to memory
    }
  }

  for (const item of notificationsByStudent.get(studentId) || []) {
    const existing = byId.get(item.id);
    if (!existing || (item.read && !existing.read)) {
      byId.set(item.id, item);
    }
  }

  const sorted = Array.from(byId.values()).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  notificationsByStudent.set(studentId, sorted);
  return sorted;
}

async function maybeSendOneTimeV2UpdateEmail(
  req: Request,
  studentId: string,
  profileId: string | null,
  studentName: string,
  institution: string
): Promise<void> {
  if (!isResendConfigured()) return;
  if (v2EmailSentMemory.has(studentId)) return;

  try {
    if (isSupabaseConfigured()) {
      const { data: existing } = await supabaseAdmin
        .from('subscription_history')
        .select('id')
        .eq('event_type', V2_EMAIL_SENT_EVENT_TYPE)
        .eq('to_plan', studentId)
        .limit(1)
        .maybeSingle();
      if (existing?.id) {
        v2EmailSentMemory.add(studentId);
        return;
      }
    }

    let email = await resolveVerifiedClerkEmail(studentId);
    if (!email && isSupabaseConfigured() && profileId) {
      const { data: prof } = await supabaseAdmin
        .from('user_profiles')
        .select('email')
        .eq('id', profileId)
        .maybeSingle();
      if (typeof prof?.email === 'string' && prof.email.includes('@')) {
        email = prof.email;
      }
    }

    if (!email) return;
    v2EmailSentMemory.add(studentId);

    const ok = await sendV2UpdateAnnouncementEmail({
      toEmail: email,
      studentName,
      institution,
    });

    if (ok && isSupabaseConfigured()) {
      await supabaseAdmin.from('subscription_history').insert({
        user_id: profileId || null,
        event_type: V2_EMAIL_SENT_EVENT_TYPE,
        to_plan: studentId,
        metadata: { studentId, email, sentAt: new Date().toISOString() },
      });
    }
  } catch {
    // Non-fatal
  }
}

export async function handleGetNotifications(req: Request, res: Response) {
  try {
    const auth = await resolveCallerIdentity(req);
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }

    // Settle previous week Top-3 Pro rewards if Monday rolled over
    void settlePreviousWeekTop3ProRewards().catch(() => undefined);

    const institution = cleanText(req.query.institution, 120) || 'your school';
    const studentName = cleanText(req.query.name, 80) || 'Friend';
    const rawFirstName = studentName.trim().split(/\s+/)[0] || 'Friend';
    const firstName = rawFirstName.charAt(0).toUpperCase() + rawFirstName.slice(1);
    const streakDays = clampInt(req.query.streak, 0, 1000, 0);
    const todayMinutes = clampInt(req.query.todayMinutes, 0, 1440, 0);
    const weeklyXp = clampInt(req.query.weeklyXp, 0, 50000, 0);
    const activeCourseCode = cleanText(req.query.activeCourseCode, 40);
    const activeTopicTitle = cleanText(req.query.activeTopicTitle, 90);
    const dailyGoalMinutes = clampInt(req.query.dailyGoalMinutes, 5, 180, 20);
    const clientHour = clampInt(req.query.clientHour, 0, 23, new Date().getUTCHours());
    const todayKey = new Date().toISOString().slice(0, 10);

    const timeGreeting =
      clientHour >= 5 && clientHour < 12
        ? { phrase: 'Good morning', emoji: '☀️', slot: 'am' }
        : clientHour >= 12 && clientHour < 17
          ? { phrase: 'Good afternoon', emoji: '🔥', slot: 'pm' }
          : { phrase: 'Good evening', emoji: '🌙', slot: 'eve' };

    await loadNotificationsForStudent(auth.studentId);

    // 1. One-time Happy New Year · Now Live launch notification + email
    const addedUpdateNotif = await addStudentNotificationInternal(auth.studentId, auth.profileId, {
      dedupeKey: 'new_year_launch_2027_v1',
      kind: 'app_update',
      emoji: '🎉',
      title: `Happy New Year, ${firstName}! ApexStudy AI is live 🚀`,
      body: `Study with your interactive ApexStudy AI tutor, install the app on your phone home screen, and finish Top 3 at ${institution} by Monday for 3 FREE days of Pro! 🏆`,
      actionView: 'home',
      actionLabel: 'Explore Now',
    });

    if (addedUpdateNotif) {
      void maybeSendOneTimeV2UpdateEmail(req, auth.studentId, auth.profileId, studentName, institution);
    }

    // 2. Smart Duolingo-style live rank nudge (deduplicated per day)
    const weekKey = getServerMondayWeekKey();
    const allRecords = await loadMergedWeekLeaderboard(weekKey);
    const campusKey = normalizeCampusKey(institution);
    const campusList = allRecords
      .filter((r) => r.optedIn && (!campusKey || campusKey === 'your school' || normalizeCampusKey(r.institution) === campusKey))
      .sort((a, b) => {
        if (b.weeklyXp !== a.weeklyXp) return b.weeklyXp - a.weeklyXp;
        if (b.currentStreak !== a.currentStreak) return b.currentStreak - a.currentStreak;
        return b.xpTotal - a.xpTotal;
      });

    const myIndex = campusList.findIndex((r) => r.studentId === auth.studentId);
    const myRank = myIndex >= 0 ? myIndex + 1 : null;
    const prevRank = lastObservedRankByStudent.get(auth.studentId);

    if (myRank !== null) {
      lastObservedRankByStudent.set(auth.studentId, myRank);

      if (prevRank && myRank > prevRank) {
        await addStudentNotificationInternal(auth.studentId, auth.profileId, {
          dedupeKey: `rank_drop_${todayKey}_${myRank}`,
          kind: 'rank_nudge',
          emoji: '👀',
          title: `Someone at ${institution} just passed you!`,
          body: `You slipped from #${prevRank} to #${myRank}. Do a quick 5-minute quiz or flashcard review to take your spot back 💪`,
          actionView: 'leaderboard',
          actionLabel: 'Reclaim Spot',
        });
      } else if (myRank <= 3 && weeklyXp > 0) {
        await addStudentNotificationInternal(auth.studentId, auth.profileId, {
          dedupeKey: `rank_top3_hold_${todayKey}`,
          kind: 'rank_nudge',
          emoji: '👑',
          title: `You're #${myRank} at ${institution} right now! 🔥`,
          body: `Hold your Top 3 spot until Monday and 3 FREE days of ApexStudy Pro unlocks automatically! Keep stacking XP 🏆`,
          actionView: 'leaderboard',
          actionLabel: 'View Board',
        });
      } else if (myRank > 3) {
        const thirdPlace = campusList[2];
        const xpGap = thirdPlace ? Math.max(10, thirdPlace.weeklyXp - weeklyXp + 5) : 30;
        await addStudentNotificationInternal(auth.studentId, auth.profileId, {
          dedupeKey: `rank_chase_top3_${todayKey}`,
          kind: 'rank_nudge',
          emoji: '🏆',
          title: `You're #${myRank} at ${institution} — Top 3 is close!`,
          body: `Earn about +${xpGap} XP to break into Top 3 and win 3 FREE days of Pro on Monday! One quick practice exam gives +50 XP ⚡`,
          actionView: 'leaderboard',
          actionLabel: 'See Rankings',
        });
      } else {
        await addStudentNotificationInternal(auth.studentId, auth.profileId, {
          dedupeKey: `rank_first_xp_${todayKey}`,
          kind: 'rank_nudge',
          emoji: '🚀',
          title: `Ready to climb the ${institution} rankings?`,
          body: `Finish one short lesson (+25 XP) or review flashcards (+15 XP) today to move ahead of your classmates and chase Top 3 Free Pro! 🏆`,
          actionView: 'home',
          actionLabel: 'Start Studying',
        });
      }
    }

    // 3. Short, human, time-of-day + paused-course study nudges if student hasn't hit today's goal yet
    if (todayMinutes < dailyGoalMinutes) {
      await addStudentNotificationInternal(auth.studentId, auth.profileId, {
        dedupeKey: `lockin_nudge_${todayKey}_${timeGreeting.slot}`,
        kind: 'streak',
        emoji: timeGreeting.emoji,
        title: `${timeGreeting.phrase}, ${firstName} — let’s lock in for ${dailyGoalMinutes} mins ${timeGreeting.emoji}`,
        body:
          streakDays > 0
            ? `Keep your ${streakDays}-day flame alive! Even one quick lesson or 5 flashcards today puts you ahead 💪`
            : `Small daily sessions beat overnight reading before exams. Knock out ${dailyGoalMinutes} focused minutes right now 🦉`,
        actionView: 'home',
        actionLabel: 'Lock In Now',
      });

      if (activeCourseCode) {
        const topicSuffix = activeTopicTitle ? ` (${activeTopicTitle})` : '';
        await addStudentNotificationInternal(auth.studentId, auth.profileId, {
          dedupeKey: `course_resume_${todayKey}_${activeCourseCode.toLowerCase()}`,
          kind: 'streak',
          emoji: '🥺',
          title: `I know you're busy, but pleaseeeee learn ${activeCourseCode} where you stopped 🥺📚`,
          body: `Your ApexStudy AI tutor saved your spot in ${activeCourseCode}${topicSuffix} — even 10 quick mins keeps you way ahead of class! 🦉`,
          actionView: 'home',
          actionLabel: `Resume ${activeCourseCode}`,
        });
      }
    }

    const notifications = await loadNotificationsForStudent(auth.studentId);
    const unreadCount = notifications.filter((n) => !n.read).length;

    return res.json({
      ok: true,
      notifications,
      unreadCount,
      myRank,
      totalCampusStudents: campusList.length,
    });
  } catch (err) {
    console.error('[Notifications] Fetch error:', err instanceof Error ? err.message : String(err));
    return res.status(500).json({ error: 'Unable to load notifications right now.' });
  }
}

export async function handleMarkNotificationsRead(req: Request, res: Response) {
  try {
    const auth = await resolveCallerIdentity(req);
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }

    const markAll = Boolean(req.body?.all);
    const notificationId = cleanText(req.body?.notificationId, 120);
    const list = await loadNotificationsForStudent(auth.studentId);

    const updated = list.map((n) => {
      if (markAll || (notificationId && n.id === notificationId)) {
        return { ...n, read: true };
      }
      return n;
    });
    notificationsByStudent.set(auth.studentId, updated);

    if (isSupabaseConfigured()) {
      try {
        const { data: rows } = await supabaseAdmin
          .from('subscription_history')
          .select('id, metadata')
          .eq('event_type', STUDENT_NOTIFICATION_EVENT_TYPE)
          .like('to_plan', `${auth.studentId}:%`)
          .limit(40);

        for (const row of rows || []) {
          const meta = row.metadata as Partial<StoredStudentNotification> | null;
          if (!meta || meta.read) continue;
          if (markAll || (notificationId && meta.id === notificationId)) {
            await supabaseAdmin
              .from('subscription_history')
              .update({ metadata: { ...meta, read: true } })
              .eq('id', row.id);
          }
        }
      } catch {
        // Non-fatal
      }
    }

    return res.json({
      ok: true,
      unreadCount: updated.filter((n) => !n.read).length,
    });
  } catch (err) {
    console.error('[Notifications] Mark read error:', err instanceof Error ? err.message : String(err));
    return res.status(500).json({ error: 'Unable to update notifications right now.' });
  }
}

/* -------------------------------------------------------------------------- */
/* 6. Upper-Level (200L-500L+) Course Requests API                            */
/* -------------------------------------------------------------------------- */

export async function handleSubmitCourseRequest(req: Request, res: Response) {
  try {
    const auth = await resolveCallerIdentity(req);
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }

    const courseCodes = cleanText(req.body?.courseCodes, 220);
    if (courseCodes.length < 2) {
      return res.status(400).json({ error: 'Please type at least one course code (e.g. GST 212, CSC 301).' });
    }

    const record: StoredCourseRequest = {
      id: `creq-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      studentId: auth.studentId,
      studentName: cleanText(req.body?.studentName, 80) || 'Student',
      institution: cleanText(req.body?.institution, 120) || 'University',
      studyLevel: cleanText(req.body?.studyLevel, 80) || '200 Level',
      department: cleanText(req.body?.department, 100),
      courseCodes,
      note: cleanMultiline(req.body?.note, 400),
      createdAt: new Date().toISOString(),
    };

    courseRequestsMemory.unshift(record);
    if (courseRequestsMemory.length > 200) courseRequestsMemory.length = 200;

    if (isSupabaseConfigured()) {
      try {
        await supabaseAdmin.from('subscription_history').insert({
          user_id: auth.profileId || null,
          event_type: COURSE_REQUEST_EVENT_TYPE,
          to_plan: record.studyLevel.slice(0, 60),
          metadata: record,
        });
      } catch {
        // Non-fatal
      }
    }

    return res.json({
      ok: true,
      request: record,
      message: `Got it! We've saved your request for ${courseCodes} so we can add them soon.`,
    });
  } catch (err) {
    console.error('[CourseRequests] Submit error:', err instanceof Error ? err.message : String(err));
    return res.status(500).json({ error: 'Unable to save your course request right now.' });
  }
}

export async function handleAdminListCourseRequests(req: Request, res: Response) {
  const founder = await verifyFounderRequest(req);
  if (!founder.ok) {
    return res.status(founder.status).json({ error: founder.error });
  }

  const byId = new Map<string, StoredCourseRequest>();
  for (const r of courseRequestsMemory) byId.set(r.id, r);

  if (isSupabaseConfigured()) {
    try {
      const { data } = await supabaseAdmin
        .from('subscription_history')
        .select('metadata')
        .eq('event_type', COURSE_REQUEST_EVENT_TYPE)
        .order('created_at', { ascending: false })
        .limit(150);

      for (const row of data || []) {
        const meta = row.metadata as Partial<StoredCourseRequest> | null;
        if (meta?.id && meta?.courseCodes) {
          byId.set(meta.id, meta as StoredCourseRequest);
        }
      }
    } catch {
      // Non-fatal
    }
  }

  const requests = Array.from(byId.values()).sort((a, b) =>
    (b.createdAt || '').localeCompare(a.createdAt || '')
  );
  return res.json({ ok: true, requests });
}

/* -------------------------------------------------------------------------- */
/* 7. Founder Broadcast: Update & Review Request Email to ALL Users           */
/* -------------------------------------------------------------------------- */

const BROADCAST_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface BroadcastTargetUser {
  profileId: string | null;
  studentKey: string;
  email: string;
  fullName: string;
  institution: string;
}

async function loadAllBroadcastTargets(): Promise<{
  targets: BroadcastTargetUser[];
  sentEmailSet: Set<string>;
}> {
  const byEmail = new Map<string, BroadcastTargetUser>();
  const sentEmailSet = new Set<string>();

  for (const key of v2EmailSentMemory) {
    if (key.includes('@')) sentEmailSet.add(key.toLowerCase());
  }

  if (isSupabaseConfigured()) {
    try {
      const [{ data: profiles }, { data: sentRows }] = await Promise.all([
        supabaseAdmin
          .from('user_profiles')
          .select('id, clerk_user_id, email, full_name, institution')
          .order('created_at', { ascending: false })
          .limit(2000),
        supabaseAdmin
          .from('subscription_history')
          .select('to_plan, metadata')
          .eq('event_type', V2_EMAIL_SENT_EVENT_TYPE)
          .limit(3000),
      ]);

      for (const row of sentRows || []) {
        const meta = row.metadata as { email?: string } | null;
        if (typeof meta?.email === 'string' && meta.email.includes('@')) {
          sentEmailSet.add(meta.email.trim().toLowerCase());
        }
        if (typeof row.to_plan === 'string' && row.to_plan.includes('@')) {
          sentEmailSet.add(row.to_plan.trim().toLowerCase());
        }
      }

      for (const prof of profiles || []) {
        const rawEmail = typeof prof.email === 'string' ? prof.email.trim().toLowerCase() : '';
        if (!rawEmail || !BROADCAST_EMAIL_RE.test(rawEmail)) continue;
        if (byEmail.has(rawEmail)) continue;

        const studentKey = cleanText(prof.clerk_user_id || prof.id || rawEmail, 120);
        if (v2EmailSentMemory.has(studentKey)) {
          sentEmailSet.add(rawEmail);
        }

        byEmail.set(rawEmail, {
          profileId: typeof prof.id === 'string' ? prof.id : null,
          studentKey,
          email: rawEmail,
          fullName: cleanText(prof.full_name, 80) || 'Friend',
          institution: cleanText(prof.institution, 120) || 'your school',
        });
      }
    } catch (err) {
      console.warn(
        '[V2Broadcast] Failed loading user_profiles:',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  return {
    targets: Array.from(byEmail.values()),
    sentEmailSet,
  };
}

export async function handleGetV2BroadcastStatus(req: Request, res: Response) {
  const founder = await verifyFounderRequest(req);
  if (!founder.ok) {
    return res.status(founder.status).json({ error: founder.error });
  }

  const { targets, sentEmailSet } = await loadAllBroadcastTargets();
  const alreadySentCount = targets.filter((t) => sentEmailSet.has(t.email)).length;

  return res.json({
    ok: true,
    resendConfigured: isResendConfigured(),
    totalUsersWithEmail: targets.length,
    alreadySentCount,
    remainingCount: Math.max(0, targets.length - alreadySentCount),
  });
}

export async function handleBroadcastV2UpdateEmail(req: Request, res: Response) {
  const founder = await verifyFounderRequest(req);
  if (!founder.ok) {
    return res.status(founder.status).json({ error: founder.error });
  }

  if (!isResendConfigured()) {
    return res.status(503).json({
      error: 'RESEND_API_KEY is not configured on this server yet.',
    });
  }

  const forceResend = req.body?.forceResend === true;
  const { targets, sentEmailSet } = await loadAllBroadcastTargets();

  if (targets.length === 0) {
    return res.json({
      ok: true,
      totalUsers: 0,
      sentCount: 0,
      skippedCount: 0,
      failedCount: 0,
      message: 'No registered user emails were found in user_profiles yet.',
    });
  }

  const toSend = forceResend
    ? targets
    : targets.filter((t) => !sentEmailSet.has(t.email));
  const skippedCount = targets.length - toSend.length;

  if (toSend.length === 0) {
    return res.json({
      ok: true,
      totalUsers: targets.length,
      sentCount: 0,
      skippedCount,
      failedCount: 0,
      message: 'Every registered user has already received the update & review email.',
    });
  }

  const sentEmails: string[] = [];
  const failedEmails: string[] = [];
  let lastError: string | undefined;

  const BATCH_SIZE = 80;
  for (let i = 0; i < toSend.length; i += BATCH_SIZE) {
    const chunk = toSend.slice(i, i + BATCH_SIZE);
    const result = await sendResendBatchEmails(
      chunk.map((target) => ({
        emailKey: target.email,
        payload: buildV2UpdateAndReviewEmailPayload({
          toEmail: target.email,
          studentName: target.fullName,
          institution: target.institution,
        }),
      }))
    );

    sentEmails.push(...result.sentKeys);
    failedEmails.push(...result.failedKeys);
    if (result.errorMessage) lastError = result.errorMessage;
  }

  const sentSet = new Set(sentEmails);
  const sentAt = new Date().toISOString();
  const sentTargets = toSend.filter((t) => sentSet.has(t.email));

  for (const t of sentTargets) {
    v2EmailSentMemory.add(t.email);
    v2EmailSentMemory.add(t.studentKey);
  }

  if (sentTargets.length > 0 && isSupabaseConfigured()) {
    try {
      const historyRows = sentTargets.map((t) => ({
        user_id: t.profileId,
        event_type: V2_EMAIL_SENT_EVENT_TYPE,
        to_plan: t.studentKey.slice(0, 120),
        metadata: {
          studentId: t.studentKey,
          email: t.email,
          broadcastBy: founder.email,
          sentAt,
        },
      }));
      await supabaseAdmin.from('subscription_history').insert(historyRows);
    } catch (err) {
      console.warn(
        '[V2Broadcast] Audit log insert warning:',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  return res.json({
    ok: true,
    totalUsers: targets.length,
    sentCount: sentEmails.length,
    skippedCount,
    failedCount: failedEmails.length,
    errorDetail: failedEmails.length > 0 ? lastError : undefined,
    message:
      failedEmails.length > 0
        ? `Sent to ${sentEmails.length} student${sentEmails.length === 1 ? '' : 's'} (${failedEmails.length} failed, ${skippedCount} already sent).`
        : `Sent the update & review email to ${sentEmails.length} student${sentEmails.length === 1 ? '' : 's'}${skippedCount > 0 ? ` (${skippedCount} already received it earlier)` : ''}!`,
  });
}


