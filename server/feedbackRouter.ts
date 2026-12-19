import { Request, Response } from 'express';
import crypto from 'crypto';
import {
  isClerkBackendEnabled,
  isMissingTableError,
  resolveVerifiedClerkEmail,
  resolveVerifiedClerkUserId,
  verifyFounderRequest,
} from './clerkAuth.js';
import { isSupabaseConfigured, supabaseAdmin } from './supabaseClient.js';
import {
  escapeEmailHtml,
  getAppFromEmail,
  getFounderReplyToEmail,
  isResendConfigured,
  normalizeWhatsAppPhone,
  sendResendEmail,
} from './emailService.js';

export type FeedbackTriggerSource =
  | 'lesson_complete'
  | 'exam_results'
  | 'ai_session'
  | 'manual_settings';

export interface FeedbackRecord {
  id: string;
  studentName: string;
  studentEmail: string;
  planId: 'free' | 'pro' | 'plus';
  rating: number;
  tags: string[];
  comment: string;
  triggerSource: FeedbackTriggerSource;
  courseTitle: string;
  workspaceId: string;
  deviceType: 'mobile' | 'desktop';
  emailSent: boolean;
  createdAt: string;
}

const ALLOWED_TAGS = new Set([
  'Clear explanations',
  'Great exam prep',
  'Loved the quiz',
  'Found a bug',
  'Too slow',
  'Feature idea',
]);

const ALLOWED_TRIGGERS = new Set<FeedbackTriggerSource>([
  'lesson_complete',
  'exam_results',
  'ai_session',
  'manual_settings',
]);

// In-memory ring buffer so founder inbox works even before user_feedback SQL migration is run
const memoryFeedbackStore: FeedbackRecord[] = [];
const MAX_MEMORY_RECORDS = 200;

// Simple sliding-window rate limiter: max 5 feedback submissions per 15 minutes per user/IP
const RATE_WINDOW_MS = 15 * 60 * 1000;
const MAX_SUBMISSIONS_PER_WINDOW = 5;
const rateBuckets = new Map<string, number[]>();

function isRateLimited(bucketKey: string): boolean {
  const now = Date.now();
  const prev = rateBuckets.get(bucketKey) || [];
  const recent = prev.filter((ts) => now - ts < RATE_WINDOW_MS);
  if (recent.length >= MAX_SUBMISSIONS_PER_WINDOW) {
    rateBuckets.set(bucketKey, recent);
    return true;
  }
  recent.push(now);
  rateBuckets.set(bucketKey, recent);
  return false;
}

export function isFeedbackEmailConfigured(): boolean {
  return isResendConfigured();
}

function formatTriggerLabel(source: FeedbackTriggerSource): string {
  switch (source) {
    case 'lesson_complete':
      return 'After lesson';
    case 'exam_results':
      return 'After practice exam';
    case 'ai_session':
      return 'After AI tutor session';
    case 'manual_settings':
      return 'Settings feedback button';
  }
}

async function sendFeedbackEmailViaResend(record: FeedbackRecord, whatsappPhone?: string | null): Promise<boolean> {
  if (!isResendConfigured()) return false;

  const toEmail = getFounderReplyToEmail();
  const fromEmail = getAppFromEmail();
  const stars = '★'.repeat(record.rating) + '☆'.repeat(5 - record.rating);
  const isBugOrLow = record.rating <= 3 || record.tags.includes('Found a bug');
  const subjectPrefix = isBugOrLow ? '[Action Needed] ' : '';
  const subject = `${subjectPrefix}ApexStudy Feedback: ${record.rating}/5 ${record.tags[0] ? `· ${record.tags[0]}` : ''}`.trim();

  const safeName = escapeEmailHtml(record.studentName || 'Student');
  const safeEmail = escapeEmailHtml(record.studentEmail || 'Not signed in');
  const safePhone = whatsappPhone ? escapeEmailHtml(whatsappPhone) : '';
  const safeCourse = escapeEmailHtml(record.courseTitle || 'General');
  const safePlan = escapeEmailHtml(record.planId.toUpperCase());
  const safeTrigger = escapeEmailHtml(formatTriggerLabel(record.triggerSource));
  const safeDevice = escapeEmailHtml(record.deviceType);
  const safeTags = record.tags.length > 0 ? escapeEmailHtml(record.tags.join(', ')) : 'None selected';
  const safeComment = record.comment
    ? escapeEmailHtml(record.comment).replace(/\n/g, '<br />')
    : '<em>No written note included.</em>';

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; padding: 20px; color: #191C1A; background: #FAF8F2; border-radius: 12px; border: 1px solid #E1E0D6;">
      <div style="font-size: 13px; color: #4A5A4E; margin-bottom: 6px;">ApexStudy AI · Student Feedback</div>
      <h2 style="margin: 0 0 12px 0; font-size: 20px; color: #1B4332;">${stars} (${record.rating}/5)</h2>
      <div style="background: #FFFFFF; border: 1px solid #E1E0D6; border-radius: 8px; padding: 14px; margin-bottom: 14px; font-size: 14px; line-height: 1.55;">
        ${safeComment}
      </div>
      <table style="width: 100%; border-collapse: collapse; font-size: 13px; color: #3F4942;">
        <tr><td style="padding: 4px 0; font-weight: 600; width: 120px;">Student</td><td style="padding: 4px 0;">${safeName} (${safeEmail})</td></tr>
        ${safePhone ? `<tr><td style="padding: 4px 0; font-weight: 600;">WhatsApp</td><td style="padding: 4px 0;">${safePhone}</td></tr>` : ''}
        <tr><td style="padding: 4px 0; font-weight: 600;">Plan</td><td style="padding: 4px 0;">${safePlan}</td></tr>
        <tr><td style="padding: 4px 0; font-weight: 600;">Tags</td><td style="padding: 4px 0;">${safeTags}</td></tr>
        <tr><td style="padding: 4px 0; font-weight: 600;">Where</td><td style="padding: 4px 0;">${safeTrigger} · ${safeCourse}</td></tr>
        <tr><td style="padding: 4px 0; font-weight: 600;">Device</td><td style="padding: 4px 0;">${safeDevice}</td></tr>
      </table>
    </div>
  `.trim();

  const text = [
    `ApexStudy AI Student Feedback (${record.rating}/5 ${stars})`,
    '',
    record.comment || '(No written note included)',
    '',
    `Student: ${record.studentName || 'Student'} (${record.studentEmail || 'Not signed in'})`,
    whatsappPhone ? `WhatsApp: ${whatsappPhone}` : '',
    `Plan: ${record.planId.toUpperCase()}`,
    `Tags: ${record.tags.length > 0 ? record.tags.join(', ') : 'None'}`,
    `Where: ${formatTriggerLabel(record.triggerSource)} · ${record.courseTitle || 'General'}`,
    `Device: ${record.deviceType}`,
  ]
    .filter(Boolean)
    .join('\n');

  return sendResendEmail({
    from: fromEmail,
    to: toEmail,
    replyTo: record.studentEmail || undefined,
    subject,
    html,
    text,
  });
}

export async function handleSubmitFeedback(req: Request, res: Response) {
  try {
    const body = (req.body || {}) as {
      rating?: unknown;
      tags?: unknown;
      comment?: unknown;
      triggerSource?: unknown;
      courseTitle?: unknown;
      workspaceId?: unknown;
      deviceType?: unknown;
      studentName?: unknown;
      whatsappPhone?: unknown;
    };

    const normalizedWhatsappPhone =
      typeof body.whatsappPhone === 'string' ? normalizeWhatsAppPhone(body.whatsappPhone) : null;

    const ratingNum = typeof body.rating === 'number' ? Math.round(body.rating) : Number(body.rating);
    if (!Number.isInteger(ratingNum) || ratingNum < 1 || ratingNum > 5) {
      return res.status(400).json({ error: 'Please select a rating from 1 to 5.' });
    }

    const rawTags = Array.isArray(body.tags) ? body.tags : [];
    const tags = Array.from(
      new Set(
        rawTags
          .map((t) => (typeof t === 'string' ? t.trim() : ''))
          .filter((t) => ALLOWED_TAGS.has(t))
      )
    ).slice(0, 5);

    const comment = typeof body.comment === 'string' ? body.comment.trim().slice(0, 1200) : '';
    const triggerSource: FeedbackTriggerSource =
      typeof body.triggerSource === 'string' &&
      ALLOWED_TRIGGERS.has(body.triggerSource as FeedbackTriggerSource)
        ? (body.triggerSource as FeedbackTriggerSource)
        : 'manual_settings';
    const courseTitle =
      typeof body.courseTitle === 'string' ? body.courseTitle.trim().slice(0, 160) : '';
    const workspaceId =
      typeof body.workspaceId === 'string' ? body.workspaceId.trim().slice(0, 120) : '';
    const deviceType: 'mobile' | 'desktop' = body.deviceType === 'mobile' ? 'mobile' : 'desktop';

    // Resolve verified user identity when Clerk is active (never trust forged client emails)
    let clerkUserId: string | null = null;
    let studentEmail = '';
    let studentName =
      typeof body.studentName === 'string' ? body.studentName.trim().slice(0, 80) : '';
    let profileId: string | null = null;
    let planId: 'free' | 'pro' | 'plus' = 'free';

    if (isClerkBackendEnabled()) {
      clerkUserId = await resolveVerifiedClerkUserId(req);
      if (clerkUserId) {
        studentEmail = (await resolveVerifiedClerkEmail(clerkUserId)) || '';
      }
    }

    const rateKey = clerkUserId || req.ip || 'anonymous';
    if (isRateLimited(rateKey)) {
      return res.status(429).json({
        error: 'You have already sent feedback recently. Thank you! Please wait a little before sending another note.',
      });
    }

    if (clerkUserId && isSupabaseConfigured()) {
      try {
        const { data: profile } = await supabaseAdmin
          .from('user_profiles')
          .select('id, full_name, email')
          .eq('clerk_user_id', clerkUserId)
          .maybeSingle();

        if (profile) {
          profileId = profile.id;
          if (profile.full_name) studentName = String(profile.full_name).slice(0, 80);
          if (!studentEmail && profile.email) studentEmail = String(profile.email).slice(0, 120);

          const { data: sub } = await supabaseAdmin
            .from('user_subscriptions')
            .select('plan_id, status')
            .eq('user_id', profile.id)
            .eq('status', 'active')
            .maybeSingle();
          if (sub?.plan_id === 'pro' || sub?.plan_id === 'plus') {
            planId = sub.plan_id;
          }
        }
      } catch (err) {
        console.warn('[Feedback] Profile lookup warning:', err instanceof Error ? err.message : String(err));
      }
    }

    const record: FeedbackRecord = {
      id: crypto.randomUUID(),
      studentName: studentName || 'ApexStudy Student',
      studentEmail,
      planId,
      rating: ratingNum,
      tags,
      comment,
      triggerSource,
      courseTitle,
      workspaceId,
      deviceType,
      emailSent: false,
      createdAt: new Date().toISOString(),
    };

    // Send email alert asynchronously-awaited so we accurately report emailSent status
    record.emailSent = await sendFeedbackEmailViaResend(record, normalizedWhatsappPhone);

    // If the student shared an optional WhatsApp number inside feedback, persist it to their profile cleanly
    if (normalizedWhatsappPhone && profileId && isSupabaseConfigured()) {
      try {
        await supabaseAdmin
          .from('user_profiles')
          .update({ whatsapp_phone: normalizedWhatsappPhone, updated_at: new Date().toISOString() })
          .eq('id', profileId);
      } catch {
        // Ignore if whatsapp_phone column hasn't been migrated yet
      }
      try {
        const { data: hist } = await supabaseAdmin
          .from('subscription_history')
          .select('id, details')
          .eq('user_id', profileId)
          .eq('event_type', 'ONBOARDING_PROFILE')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (hist?.id && hist.details && typeof hist.details === 'object') {
          await supabaseAdmin
            .from('subscription_history')
            .update({ details: { ...(hist.details as Record<string, unknown>), whatsappPhone: normalizedWhatsappPhone } })
            .eq('id', hist.id);
        } else {
          await supabaseAdmin.from('subscription_history').insert({
            user_id: profileId,
            event_type: 'ONBOARDING_PROFILE',
            details: { whatsappPhone: normalizedWhatsappPhone },
          });
        }
      } catch {
        // Non-fatal
      }
    }

    // Save to in-memory ring buffer immediately
    memoryFeedbackStore.unshift(record);
    if (memoryFeedbackStore.length > MAX_MEMORY_RECORDS) {
      memoryFeedbackStore.pop();
    }

    // Persist to Supabase user_feedback table when configured
    let storage: 'supabase' | 'memory' = 'memory';
    if (isSupabaseConfigured()) {
      try {
        const { error } = await supabaseAdmin.from('user_feedback').insert({
          id: record.id,
          user_id: profileId,
          clerk_user_id: clerkUserId,
          student_name: record.studentName,
          student_email: record.studentEmail || null,
          plan_id: record.planId,
          rating: record.rating,
          tags: record.tags,
          comment: record.comment,
          trigger_source: record.triggerSource,
          course_title: record.courseTitle || null,
          workspace_id: record.workspaceId || null,
          device_type: record.deviceType,
          email_sent: record.emailSent,
          created_at: record.createdAt,
        });
        if (!error) {
          storage = 'supabase';
        } else if (!isMissingTableError(error)) {
          console.warn('[Feedback] Supabase insert error:', error.message);
        }
      } catch (err) {
        console.warn('[Feedback] Supabase insert exception:', err instanceof Error ? err.message : String(err));
      }
    }

    return res.status(201).json({
      ok: true,
      id: record.id,
      emailSent: record.emailSent,
      storage,
    });
  } catch (err) {
    console.error('[Feedback] Submit error:', err instanceof Error ? err.message : String(err));
    return res.status(500).json({ error: 'Could not save your feedback right now. Please try again.' });
  }
}

export async function handleGetAdminFeedback(req: Request, res: Response) {
  const founderCheck = await verifyFounderRequest(req);
  if (!founderCheck.ok) {
    return res.status(founderCheck.status).json({ error: founderCheck.error });
  }

  let items: FeedbackRecord[] = [...memoryFeedbackStore];
  let source: 'supabase' | 'memory' = 'memory';

  if (isSupabaseConfigured()) {
    try {
      const { data, error } = await supabaseAdmin
        .from('user_feedback')
        .select(
          'id, student_name, student_email, plan_id, rating, tags, comment, trigger_source, course_title, workspace_id, device_type, email_sent, created_at'
        )
        .order('created_at', { ascending: false })
        .limit(50);

      if (!error && Array.isArray(data)) {
        source = 'supabase';
        items = data.map((row) => ({
          id: String(row.id),
          studentName: String(row.student_name || 'Student'),
          studentEmail: String(row.student_email || ''),
          planId:
            row.plan_id === 'pro' ? 'pro' : row.plan_id === 'plus' ? 'plus' : 'free',
          rating: Number(row.rating || 5),
          tags: Array.isArray(row.tags) ? row.tags.map(String) : [],
          comment: String(row.comment || ''),
          triggerSource: ALLOWED_TRIGGERS.has(row.trigger_source as FeedbackTriggerSource)
            ? (row.trigger_source as FeedbackTriggerSource)
            : 'manual_settings',
          courseTitle: String(row.course_title || ''),
          workspaceId: String(row.workspace_id || ''),
          deviceType: row.device_type === 'mobile' ? 'mobile' : 'desktop',
          emailSent: Boolean(row.email_sent),
          createdAt: String(row.created_at || new Date().toISOString()),
        }));
      }
    } catch (err) {
      console.warn('[Admin Feedback] Supabase query warning:', err instanceof Error ? err.message : String(err));
    }
  }

  const totalCount = items.length;
  const averageRating =
    totalCount > 0
      ? Number((items.reduce((sum, item) => sum + item.rating, 0) / totalCount).toFixed(2))
      : null;
  const issueCount = items.filter((i) => i.rating <= 3 || i.tags.includes('Found a bug')).length;

  return res.json({
    ok: true,
    source,
    resendConfigured: isFeedbackEmailConfigured(),
    feedbackToEmail: getFounderReplyToEmail(),
    summary: {
      totalCount,
      averageRating,
      issueCount,
    },
    items,
  });
}
