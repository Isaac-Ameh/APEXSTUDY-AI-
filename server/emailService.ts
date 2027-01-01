const DEFAULT_FROM_EMAIL = 'ApexStudy AI <hello@apexstudyai.com.ng>';
const DEFAULT_REPLY_TO_EMAIL = 'mularn622@gmail.com';
const DEFAULT_WHATSAPP_GROUP_URL =
  'https://chat.whatsapp.com/JcT7zuDu5GMEIRAmDzANMk?s=cl&p=a&iam=2';
const DEFAULT_APP_URL = 'https://apexstudyai.com.ng';

export function escapeEmailHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function getResendApiKey(): string | null {
  const raw = (process.env.RESEND_API_KEY || '').trim();
  if (!raw || raw.startsWith('MY_')) return null;
  return raw;
}

export function isResendConfigured(): boolean {
  return Boolean(getResendApiKey());
}

export function getAppFromEmail(): string {
  const configured = (process.env.APP_FROM_EMAIL || process.env.FEEDBACK_FROM_EMAIL || '').trim();
  return configured || DEFAULT_FROM_EMAIL;
}

export function getFounderReplyToEmail(): string {
  const configured = (process.env.FEEDBACK_TO_EMAIL || '').trim();
  return configured || DEFAULT_REPLY_TO_EMAIL;
}

export function getWhatsAppGroupUrl(): string {
  const configured = (process.env.WHATSAPP_GROUP_URL || '').trim();
  return configured || DEFAULT_WHATSAPP_GROUP_URL;
}

export function getPublicAppUrl(): string {
  const raw = (process.env.APP_URL || '').trim();
  if (!raw || raw.startsWith('MY_')) return DEFAULT_APP_URL;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.origin;
    }
  } catch {
    // Fall back to default public domain
  }
  return DEFAULT_APP_URL;
}

/**
 * Normalizes Nigerian & international WhatsApp numbers to clean E.164 (+234...).
 * Returns null if blank or invalid.
 */
export function normalizeWhatsAppPhone(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const hasLeadingPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return null;

  // Nigerian local format: 080..., 081..., 090..., 091..., 070... (11 digits starting with 0)
  if (!hasLeadingPlus && digits.length === 11 && digits.startsWith('0')) {
    return `+234${digits.slice(1)}`;
  }

  // Nigerian without leading 0 or plus: 23480... (13 digits)
  if (digits.length === 13 && digits.startsWith('234')) {
    return `+${digits}`;
  }

  // General international E.164 (10 to 15 digits)
  if (digits.length >= 10 && digits.length <= 15) {
    return `+${digits}`;
  }

  return null;
}

/**
 * Validates a 24-hour HH:MM time string (e.g. "20:00", "06:30").
 */
export function normalizeStudyReminderTime(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const match = trimmed.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if (!match) return null;
  return `${match[1].padStart(2, '0')}:${match[2]}`;
}

export function formatReminderTime12h(time24: string): string {
  const match = time24.match(/^(\d{2}):(\d{2})$/);
  if (!match) return time24;
  const h = Number(match[1]);
  const m = match[2];
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m} ${suffix}`;
}

export interface ResendEmailPayload {
  to: string | string[];
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
  from?: string;
}

export interface ResendSendResult {
  ok: boolean;
  status?: number;
  error?: string;
  id?: string;
}

function buildResendWirePayload(params: ResendEmailPayload): Record<string, unknown> | null {
  const recipients = Array.isArray(params.to) ? params.to : [params.to];
  const validRecipients = recipients.map((e) => e.trim()).filter((e) => e.includes('@'));
  if (validRecipients.length === 0) return null;

  return {
    from: params.from || getAppFromEmail(),
    to: validRecipients,
    ...(params.replyTo && params.replyTo.includes('@') ? { reply_to: params.replyTo } : {}),
    subject: params.subject,
    html: params.html,
    text: params.text,
  };
}

export async function sendResendEmailDetailed(
  params: ResendEmailPayload
): Promise<ResendSendResult> {
  const apiKey = getResendApiKey();
  if (!apiKey) return { ok: false, status: 503, error: 'RESEND_API_KEY is not configured.' };

  const wirePayload = buildResendWirePayload(params);
  if (!wirePayload) return { ok: false, status: 400, error: 'No valid recipient email.' };

  const retryDelaysMs = [750, 1500];
  let lastStatus: number | undefined;
  let lastError = 'Email request failed.';

  for (let attempt = 0; attempt <= retryDelaysMs.length; attempt++) {
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(wirePayload),
      });

      lastStatus = response.status;
      if (response.ok) {
        const json = (await response.json().catch(() => ({}))) as { id?: string };
        return { ok: true, status: response.status, id: json?.id };
      }

      const errText = await response.text().catch(() => '');
      lastError = errText.slice(0, 220) || `HTTP ${response.status}`;
      console.warn(`[Email] Resend returned ${response.status}: ${lastError}`);

      const retryable = response.status === 429 || response.status >= 500;
      if (retryable && attempt < retryDelaysMs.length) {
        await new Promise((resolve) => setTimeout(resolve, retryDelaysMs[attempt]));
        continue;
      }
      return { ok: false, status: response.status, error: lastError };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      console.warn('[Email] Resend request failed:', lastError);
      if (attempt < retryDelaysMs.length) {
        await new Promise((resolve) => setTimeout(resolve, retryDelaysMs[attempt]));
        continue;
      }
      return { ok: false, status: lastStatus, error: lastError };
    }
  }

  return { ok: false, status: lastStatus, error: lastError };
}

export async function sendResendEmail(params: ResendEmailPayload): Promise<boolean> {
  const result = await sendResendEmailDetailed(params);
  return result.ok;
}

/**
 * Sends up to 100 individualized emails in a single Resend Batch API request
 * (avoids per-second rate limits and delivers multi-recipient outreach instantly).
 */
export async function sendResendBatchEmails(
  items: Array<{ emailKey: string; payload: ResendEmailPayload }>
): Promise<{
  sentKeys: string[];
  failedKeys: string[];
  errorMessage?: string;
}> {
  const apiKey = getResendApiKey();
  if (!apiKey) {
    return {
      sentKeys: [],
      failedKeys: items.map((i) => i.emailKey),
      errorMessage: 'RESEND_API_KEY is not configured.',
    };
  }
  if (items.length === 0) {
    return { sentKeys: [], failedKeys: [] };
  }

  // Single recipient: use standard endpoint with retry
  if (items.length === 1) {
    const res = await sendResendEmailDetailed(items[0].payload);
    return res.ok
      ? { sentKeys: [items[0].emailKey], failedKeys: [] }
      : { sentKeys: [], failedKeys: [items[0].emailKey], errorMessage: res.error };
  }

  const prepared: Array<{ emailKey: string; wire: Record<string, unknown>; payload: ResendEmailPayload }> = [];
  const invalidKeys: string[] = [];
  for (const item of items) {
    const wire = buildResendWirePayload(item.payload);
    if (!wire) {
      invalidKeys.push(item.emailKey);
    } else {
      prepared.push({ emailKey: item.emailKey, wire, payload: item.payload });
    }
  }

  if (prepared.length === 0) {
    return { sentKeys: [], failedKeys: invalidKeys, errorMessage: 'No valid recipients.' };
  }

  const retryDelaysMs = [800, 1600];
  let batchErr = '';

  for (let attempt = 0; attempt <= retryDelaysMs.length; attempt++) {
    try {
      const response = await fetch('https://api.resend.com/emails/batch', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(prepared.map((p) => p.wire)),
      });

      if (response.ok) {
        return {
          sentKeys: prepared.map((p) => p.emailKey),
          failedKeys: invalidKeys,
        };
      }

      const errText = await response.text().catch(() => '');
      batchErr = errText.slice(0, 240) || `HTTP ${response.status}`;
      console.warn(`[Email] Resend batch returned ${response.status}: ${batchErr}`);

      const retryable = response.status === 429 || response.status >= 500;
      if (retryable && attempt < retryDelaysMs.length) {
        await new Promise((resolve) => setTimeout(resolve, retryDelaysMs[attempt]));
        continue;
      }
      break;
    } catch (err) {
      batchErr = err instanceof Error ? err.message : String(err);
      console.warn('[Email] Resend batch request failed:', batchErr);
      if (attempt < retryDelaysMs.length) {
        await new Promise((resolve) => setTimeout(resolve, retryDelaysMs[attempt]));
        continue;
      }
    }
  }

  // Fallback: paced individual sends (600ms apart to stay strictly inside Resend's 2 req/sec limit)
  const sentKeys: string[] = [];
  const failedKeys: string[] = [...invalidKeys];
  let lastSingleErr = batchErr;

  for (let i = 0; i < prepared.length; i++) {
    const item = prepared[i];
    const singleRes = await sendResendEmailDetailed(item.payload);
    if (singleRes.ok) {
      sentKeys.push(item.emailKey);
    } else {
      failedKeys.push(item.emailKey);
      if (singleRes.error) lastSingleErr = singleRes.error;
    }
    if (i < prepared.length - 1) {
      await new Promise((resolve) => setTimeout(resolve, 600));
    }
  }

  return {
    sentKeys,
    failedKeys,
    errorMessage: failedKeys.length > 0 ? lastSingleErr : undefined,
  };
}

interface ApexEmailShellOptions {
  eyebrow: string;
  preheader?: string;
  heroBadge?: string;
  titleHtml: string;
  bodyHtml: string;
  ctaLabel?: string;
  ctaHref?: string;
  secondaryCtaLabel?: string;
  secondaryCtaHref?: string;
  footerNoteHtml?: string;
  appUrl?: string;
}

function renderApexEmailShell(opts: ApexEmailShellOptions): string {
  const appUrl = escapeEmailHtml(opts.appUrl || getPublicAppUrl());
  const safeEyebrow = escapeEmailHtml(opts.eyebrow);
  const preheaderHtml = opts.preheader
    ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;color:#F4F4F5;">${escapeEmailHtml(
        opts.preheader
      )}&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;</div>`
    : '';

  const badgeHtml = opts.heroBadge
    ? `<div style="margin: 0 0 14px 0;"><span style="display: inline-block; background: #FFFBEB; color: #92400E; border: 1px solid #FDE68A; font-size: 11.5px; font-weight: 700; padding: 5px 12px; border-radius: 999px; letter-spacing: 0.01em;">${opts.heroBadge}</span></div>`
    : '';

  const ctaHtml =
    opts.ctaLabel && opts.ctaHref
      ? `<div style="margin: 24px 0 4px 0;">
          <a href="${escapeEmailHtml(opts.ctaHref)}" style="display: inline-block; background: #09090B; color: #FFFFFF; text-decoration: none; font-weight: 700; font-size: 14px; line-height: 1; padding: 14px 26px; border-radius: 999px; letter-spacing: -0.01em;">
            ${opts.ctaLabel}
          </a>
          ${
            opts.secondaryCtaLabel && opts.secondaryCtaHref
              ? `<a href="${escapeEmailHtml(opts.secondaryCtaHref)}" style="display: inline-block; margin-left: 10px; margin-top: 8px; background: #FFFFFF; color: #09090B; border: 1px solid #D4D4D8; text-decoration: none; font-weight: 600; font-size: 13.5px; line-height: 1; padding: 13px 20px; border-radius: 999px;">
                  ${opts.secondaryCtaLabel}
                </a>`
              : ''
          }
        </div>`
      : '';

  const footerNote =
    opts.footerNoteHtml ||
    'Just hit Reply anytime if you have a question or feedback — we read every message personally.';

  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
</head>
<body style="margin: 0; padding: 0; background-color: #F4F4F5; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #09090B; -webkit-font-smoothing: antialiased;">
  ${preheaderHtml}
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: #F4F4F5; padding: 28px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width: 580px; background-color: #FFFFFF; border-radius: 20px; border: 1px solid #E4E4E7; overflow: hidden;">
          <!-- Obsidian Brand Header -->
          <tr>
            <td style="background-color: #09090B; padding: 18px 26px; border-bottom: 3px solid #F59E0B;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td valign="middle" align="left">
                    <table role="presentation" cellspacing="0" cellpadding="0" border="0">
                      <tr>
                        <td valign="middle" style="padding-right: 10px;">
                          <img src="${appUrl}/pwa-192x192.png" alt="ApexStudy AI" width="32" height="32" style="display: block; border-radius: 8px; border: 1px solid rgba(255,255,255,0.18);" />
                        </td>
                        <td valign="middle">
                          <span style="font-size: 16px; font-weight: 800; color: #FFFFFF; letter-spacing: -0.02em;">ApexStudy</span><span style="font-size: 16px; font-weight: 700; color: #FBBF24; letter-spacing: -0.02em;"> AI</span>
                        </td>
                      </tr>
                    </table>
                  </td>
                  <td valign="middle" align="right">
                    <span style="display: inline-block; font-size: 10.5px; font-weight: 700; color: #FCD34D; letter-spacing: 0.09em; text-transform: uppercase;">${safeEyebrow}</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Main Content -->
          <tr>
            <td style="padding: 28px 26px 26px 26px;">
              ${badgeHtml}
              <h1 style="margin: 0 0 14px 0; font-size: 22px; font-weight: 800; line-height: 1.28; letter-spacing: -0.02em; color: #09090B;">
                ${opts.titleHtml}
              </h1>
              ${opts.bodyHtml}
              ${ctaHtml}
            </td>
          </tr>

          <!-- Clean Footer -->
          <tr>
            <td style="background-color: #FAFAFA; border-top: 1px solid #E4E4E7; padding: 18px 26px;">
              <p style="margin: 0 0 8px 0; font-size: 12px; line-height: 1.6; color: #71717A;">
                ${footerNote}
              </p>
              <p style="margin: 0; font-size: 11.5px; color: #A1A1AA;">
                <a href="${appUrl}" style="color: #09090B; font-weight: 700; text-decoration: none;">ApexStudy AI</a>
                &nbsp;·&nbsp;
                <a href="${appUrl}" style="color: #71717A; text-decoration: none;">apexstudyai.com.ng</a>
                &nbsp;·&nbsp; Study smarter every semester 🦉
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
  `.trim();
}

function getGreetingForHour(hour: number): { greeting: string; emoji: string } {
  if (hour >= 5 && hour < 12) return { greeting: 'Good morning', emoji: '☀️' };
  if (hour >= 12 && hour < 17) return { greeting: 'Good afternoon', emoji: '🔥' };
  return { greeting: 'Good evening', emoji: '🌙' };
}

function formatFirstName(name?: string, fallback = 'Student'): string {
  const raw = (name || fallback).trim().split(/\s+/)[0] || fallback;
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

export async function sendWelcomeWhatsAppEmail(params: {
  toEmail: string;
  studentName?: string;
  studyReminderEnabled?: boolean;
  studyReminderTime?: string | null;
}): Promise<boolean> {
  const firstName = formatFirstName(params.studentName, 'Student');
  const safeFirstName = escapeEmailHtml(firstName);
  const groupUrl = getWhatsAppGroupUrl();
  const appUrl = getPublicAppUrl();
  const replyTo = getFounderReplyToEmail();
  const reminderLine =
    params.studyReminderEnabled && params.studyReminderTime
      ? `Your daily study reminder is set for <strong>${escapeEmailHtml(
          formatReminderTime12h(params.studyReminderTime)
        )}</strong> — you can adjust it anytime in Settings.`
      : `Tip: Turn on a daily study reminder in Settings so you stay consistent all semester.`;

  const subject = `Welcome to ApexStudy AI, ${firstName} 🦉 — your study space is ready`;

  const bodyHtml = `
    <p style="margin: 0 0 16px 0; font-size: 15px; line-height: 1.65; color: #3F3F46;">
      You’re all set to turn lecture notes, slides, and past questions into clear step-by-step lessons with your ApexStudy AI tutor, interactive flashcards, and timed Objective + Theory practice exams.
    </p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background: #FAFAFA; border: 1px solid #E4E4E7; border-radius: 14px; margin: 0 0 18px 0;">
      <tr>
        <td style="padding: 18px 20px;">
          <div style="font-size: 11px; font-weight: 700; color: #B45309; letter-spacing: 0.08em; text-transform: uppercase; margin-bottom: 6px;">STUDENT COMMUNITY</div>
          <div style="font-size: 15px; font-weight: 700; color: #09090B; margin-bottom: 6px;">Join the ApexStudy Student WhatsApp Group</div>
          <p style="margin: 0 0 14px 0; font-size: 13.5px; line-height: 1.6; color: #52525B;">
            Hop in anytime for exam prep tips, new department course drops, fast support, and early feature updates.
          </p>
          <a href="${escapeEmailHtml(groupUrl)}" style="display: inline-block; background: #FFFFFF; color: #09090B; border: 1px solid #09090B; text-decoration: none; font-weight: 700; font-size: 13px; padding: 9px 18px; border-radius: 999px;">
            Join WhatsApp Community →
          </a>
        </td>
      </tr>
    </table>
    <p style="margin: 0; font-size: 14px; line-height: 1.6; color: #52525B;">
      ${reminderLine}
    </p>
  `;

  const html = renderApexEmailShell({
    eyebrow: 'Welcome Aboard',
    preheader: `Your ApexStudy AI account is ready, ${firstName} — open your first Study Space today.`,
    heroBadge: '🦉 Happy New Year · Welcome to ApexStudy AI',
    titleHtml: `Welcome in, ${safeFirstName}!`,
    bodyHtml,
    ctaLabel: 'Open ApexStudy AI →',
    ctaHref: appUrl,
    footerNoteHtml:
      'Just hit Reply if you have a question or want a course added — I read every message personally. — Isaac &amp; the ApexStudy AI Team',
    appUrl,
  });

  const text = [
    `Welcome to ApexStudy AI, ${firstName}!`,
    '',
    'You are ready to turn your lecture notes, slides, and past questions into step-by-step lessons and timed Objective + Theory practice exams.',
    '',
    `Join our student WhatsApp community (for exam tips, updates & fast support): ${groupUrl}`,
    '',
    `Open ApexStudy AI: ${appUrl}`,
    '',
    'Hit Reply anytime if you have a question or feedback.',
    '— ApexStudy AI Team',
  ].join('\n');

  return sendResendEmail({
    to: params.toEmail,
    subject,
    html,
    text,
    replyTo,
  });
}

export async function sendStudyReminderEmail(params: {
  toEmail: string;
  studentName?: string;
  reminderTime: string;
  streakDays?: number;
  activeCourseCode?: string;
  activeTopicTitle?: string;
  dailyGoalMinutes?: number;
}): Promise<boolean> {
  const firstName = formatFirstName(params.studentName, 'Student');
  const safeFirstName = escapeEmailHtml(firstName);
  const appUrl = getPublicAppUrl();
  const replyTo = getFounderReplyToEmail();
  const timeLabel = formatReminderTime12h(params.reminderTime);
  const courseCode = (params.activeCourseCode || '').trim();
  const topicTitle = (params.activeTopicTitle || '').trim();
  const safeCourse = courseCode ? escapeEmailHtml(courseCode) : '';
  const safeTopic = topicTitle ? escapeEmailHtml(topicTitle) : '';
  const streak = typeof params.streakDays === 'number' && params.streakDays > 0 ? params.streakDays : 0;
  const goalMins =
    typeof params.dailyGoalMinutes === 'number' && params.dailyGoalMinutes >= 5
      ? params.dailyGoalMinutes
      : 20;

  const reminderHourMatch = params.reminderTime.match(/^(\d{2}):/);
  const reminderHour = reminderHourMatch ? Number(reminderHourMatch[1]) : 16;
  const { greeting, emoji } = getGreetingForHour(reminderHour);

  const daySeed = Math.floor(Date.now() / 86_400_000);
  const variants = [
    {
      subject: `${greeting}, ${firstName} — let’s lock in for ${goalMins} mins ${emoji}`,
      headline: `${greeting}, ${safeFirstName} — let’s lock in for ${goalMins} mins ${emoji}`,
      body: safeCourse
        ? `Your <strong>${safeCourse}</strong>${safeTopic ? ` (${safeTopic})` : ''} Study Space is waiting right where you stopped. One short session at <strong>${escapeEmailHtml(
            timeLabel
          )}</strong> keeps your momentum alive and earns XP for your school rankings 🏆`
        : `You picked <strong>${escapeEmailHtml(
            timeLabel
          )}</strong> as your study time. Even ${goalMins} focused minutes of lessons or flashcards keeps your streak glowing and moves you up your school leaderboard 🚀`,
      cta: safeCourse ? `Continue ${safeCourse} →` : `Lock In ${goalMins} Mins →`,
    },
    {
      subject: courseCode
        ? `I know you're busy, but pleaseeeee finish ${courseCode} where you stopped 🥺📚`
        : `I know you're busy, but pleaseeeee give your notes 15 mins today 🥺📚`,
      headline: safeCourse
        ? `I know you're busy, but pleaseeeee learn ${safeCourse} where you stopped 🥺📚`
        : `I know you're busy, but pleaseeeee lock in for ${goalMins} mins today 🥺📚`,
      body: safeCourse
        ? `Your ApexStudy AI tutor saved your exact spot in <strong>${safeCourse}</strong>${
            safeTopic ? ` — <em>${safeTopic}</em>` : ''
          }. Knock out one quick sub-topic or 5 flashcards now so exam week feels light 🦉✨`
        : `Small daily wins beat overnight exam rush every single time. Hop in for ${goalMins} quick minutes, grab your daily XP, and stay in the race for Top 3 (3 free days of Pro every Monday!) 🏆`,
      cta: safeCourse ? `Pick Up ${safeCourse} →` : 'Open My Study Space →',
    },
    {
      subject:
        streak >= 2
          ? `🔥 ${streak}-day streak on the line, ${firstName}! Quick ${goalMins}-min session?`
          : `🦉 Your notes miss you, ${firstName} — ${goalMins} mins and you're ahead!`,
      headline:
        streak >= 2
          ? `🔥 Protect your ${streak}-day streak, ${safeFirstName}!`
          : `${greeting}, ${safeFirstName} — quick ${goalMins}-min win? 🦉`,
      body: safeCourse
        ? `Jump back into <strong>${safeCourse}</strong>${
            safeTopic ? ` (${safeTopic})` : ''
          } for ${goalMins} focused minutes. Finish one quick check and watch your mastery XP climb! 💪`
        : `Open ApexStudy AI for a quick ${goalMins}-minute study sprint, test yourself with a few flashcards, and stay ahead of class 💪`,
      cta: safeCourse ? `Resume ${safeCourse} →` : 'Start Quick Session →',
    },
  ];

  const chosen = variants[daySeed % variants.length];
  const heroBadge =
    streak > 0
      ? `🔥 ${streak}-Day Study Streak Active · ${escapeEmailHtml(timeLabel)}`
      : `⏰ ${escapeEmailHtml(timeLabel)} Study Check-In`;

  const courseCalloutHtml = safeCourse
    ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background: #FAFAFA; border: 1px solid #E4E4E7; border-left: 4px solid #F59E0B; border-radius: 12px; margin: 0 0 18px 0;">
        <tr>
          <td style="padding: 14px 16px;">
            <div style="font-size: 11px; font-weight: 700; color: #71717A; text-transform: uppercase; letter-spacing: 0.06em; margin-bottom: 4px;">WHERE YOU STOPPED</div>
            <div style="font-size: 15px; font-weight: 700; color: #09090B;">${safeCourse}${safeTopic ? ` · ${safeTopic}` : ''}</div>
          </td>
        </tr>
      </table>`
    : '';

  const html = renderApexEmailShell({
    eyebrow: 'Daily Check-In',
    preheader: chosen.subject,
    heroBadge,
    titleHtml: chosen.headline,
    bodyHtml: `
      <p style="margin: 0 0 16px 0; font-size: 15px; line-height: 1.65; color: #3F3F46;">
        ${chosen.body}
      </p>
      ${courseCalloutHtml}
    `,
    ctaLabel: chosen.cta,
    ctaHref: appUrl,
    footerNoteHtml:
      'You can adjust your reminder time or turn off reminder emails anytime in <strong>Settings → Study &amp; Reminders</strong>.',
    appUrl,
  });

  const text = [
    chosen.subject,
    '',
    streak > 0 ? `🔥 Your ${streak}-day study streak is active!` : `⏰ It's ${timeLabel} — time for a quick ApexStudy AI session!`,
    courseCode
      ? `Pick up ${courseCode}${topicTitle ? ` (${topicTitle})` : ''} for ${goalMins} focused minutes: ${appUrl}`
      : `Lock in ${goalMins} focused minutes, protect your streak, and climb your school leaderboard: ${appUrl}`,
    '',
    'Adjust your reminder time or turn emails off anytime in Settings -> Study & Reminders.',
  ].join('\n');

  return sendResendEmail({
    to: params.toEmail,
    subject: chosen.subject,
    html,
    text,
    replyTo,
  });
}

export async function sendWeeklyTop3ProRewardEmail(params: {
  toEmail: string;
  studentName?: string;
  institution: string;
  rank: number;
  weeklyXp: number;
  expiresAtLabel: string;
  alreadyPlus?: boolean;
}): Promise<boolean> {
  const firstName = formatFirstName(params.studentName, 'Friend');
  const safeFirstName = escapeEmailHtml(firstName);
  const safeSchool = escapeEmailHtml(params.institution || 'your school');
  const safeExpiry = escapeEmailHtml(params.expiresAtLabel);
  const appUrl = getPublicAppUrl();
  const replyTo = getFounderReplyToEmail();
  const medal = params.rank === 1 ? '🥇' : params.rank === 2 ? '🥈' : '🥉';

  const subject = `${medal} Congrats ${firstName}! You finished #${params.rank} at ${params.institution} — 3 FREE days of Pro unlocked 🏆`;
  const rewardParagraph = params.alreadyPlus
    ? `Because you're already on ApexStudy Plus, your Plus plan stays untouched — and we've added a Top 3 Campus Champion celebration to your account! 🌟`
    : `As a reward for finishing in the Top 3 at <strong>${safeSchool}</strong>, we just unlocked <strong>3 FREE days of ApexStudy Pro</strong> on your account (active until <strong>${safeExpiry}</strong>) — more daily AI messages, up to 10 Study Spaces, and deeper exam practice! 🚀`;

  const bodyHtml = `
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background: #09090B; border-radius: 14px; margin: 0 0 18px 0;">
      <tr>
        <td style="padding: 18px 20px;">
          <div style="font-size: 11px; font-weight: 700; color: #FBBF24; text-transform: uppercase; letter-spacing: 0.08em; margin-bottom: 6px;">OFFICIAL CAMPUS PODIUM</div>
          <div style="font-size: 20px; font-weight: 800; color: #FFFFFF;">${medal} #${params.rank} at ${safeSchool}</div>
          <div style="font-size: 13.5px; color: #D4D4D8; margin-top: 4px;">${params.weeklyXp.toLocaleString()} Weekly Mastery XP</div>
        </td>
      </tr>
    </table>
    <p style="margin: 0 0 14px 0; font-size: 15px; line-height: 1.65; color: #3F3F46;">
      ${rewardParagraph}
    </p>
    <p style="margin: 0; font-size: 14px; line-height: 1.6; color: #52525B;">
      This week's leaderboard just reset — jump in early and defend your spot! 💪
    </p>
  `;

  const html = renderApexEmailShell({
    eyebrow: 'Campus Champions',
    preheader: `You finished #${params.rank} at ${params.institution} with ${params.weeklyXp.toLocaleString()} XP!`,
    heroBadge: `${medal} Weekly Top 3 Winner`,
    titleHtml: `You made Top 3, ${safeFirstName}! 🎉`,
    bodyHtml,
    ctaLabel: 'Enjoy Your Free Pro Access →',
    ctaHref: appUrl,
    footerNoteHtml: 'Keep crushing your semester! — ApexStudy AI Team',
    appUrl,
  });

  const text = [
    `${medal} Congrats ${firstName}!`,
    '',
    `You finished #${params.rank} at ${params.institution} last week with ${params.weeklyXp.toLocaleString()} XP!`,
    params.alreadyPlus
      ? `Your ApexStudy Plus plan stays active, and you're officially a Top 3 Campus Champion this week!`
      : `We've automatically unlocked 3 FREE days of ApexStudy Pro on your account (active until ${params.expiresAtLabel}).`,
    '',
    `Open ApexStudy AI: ${appUrl}`,
  ].join('\n');

  return sendResendEmail({
    to: params.toEmail,
    subject,
    html,
    text,
    replyTo,
  });
}

export function buildV2UpdateAndReviewEmailPayload(params: {
  toEmail: string;
  studentName?: string;
  institution?: string;
}): ResendEmailPayload {
  const firstName = formatFirstName(params.studentName, 'Friend');
  const safeFirstName = escapeEmailHtml(firstName);
  const safeSchool = escapeEmailHtml(
    params.institution && params.institution !== 'University' ? params.institution : 'your school'
  );
  const appUrl = getPublicAppUrl();
  const replyTo = getFounderReplyToEmail();

  const subject = `Happy New Year, ${firstName}! 🎉 The all-new ApexStudy AI is now live`;

  const bodyHtml = `
    <p style="margin: 0 0 16px 0; font-size: 15px; line-height: 1.65; color: #3F3F46;">
      Wishing you a brilliant, high-CGPA New Year ahead! ✨ We spent the break polishing every corner of ApexStudy AI so studying this semester feels faster, calmer, and genuinely fun — and it's officially <strong>live today</strong>:
    </p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background: #FAFAFA; border: 1px solid #E4E4E7; border-radius: 14px; margin: 0 0 18px 0;">
      <tr>
        <td style="padding: 18px 20px;">
          <div style="font-size: 11px; font-weight: 700; color: #B45309; letter-spacing: 0.08em; text-transform: uppercase; margin-bottom: 10px;">WHAT'S NOW LIVE</div>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="font-size: 14px; line-height: 1.6; color: #18181B;">
            <tr><td style="padding: 0 0 10px 0;">🦉 <strong>Your Interactive AI Tutor:</strong> Reacts live as you study, teaches step by step, and stays grounded in your exact course notes.</td></tr>
            <tr><td style="padding: 0 0 10px 0;">⚡ <strong>Start Straight From the Home Page:</strong> Type any course or drop your PDF/slides on our new landing page to jump right into a guided tour &amp; Study Space.</td></tr>
            <tr><td style="padding: 0 0 10px 0;">🏆 <strong>Top 3 Win Free Pro Every Week:</strong> Finish Top 3 at <strong>${safeSchool}</strong> by Monday and unlock <strong>3 days of ApexStudy Pro automatically</strong>.</td></tr>
            <tr><td style="padding: 0 0 10px 0;">📱 <strong>Install on Your Phone Home Screen:</strong> Use ApexStudy like a native app with smart study reminders that pick up right where you stopped.</td></tr>
            <tr><td style="padding: 0;">📝 <strong>Smarter Outlines, Flashcards &amp; Practice Exams:</strong> Master Objective + Theory questions with instant marking and examiner-grade feedback.</td></tr>
          </table>
        </td>
      </tr>
    </table>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background: #09090B; border-radius: 14px; margin: 0 0 18px 0;">
      <tr>
        <td style="padding: 18px 20px;">
          <div style="font-size: 13.5px; font-weight: 700; color: #FBBF24; margin-bottom: 6px;">Quick favor — tell us what you think 💬</div>
          <p style="margin: 0; font-size: 13.5px; line-height: 1.6; color: #E4E4E7;">
            After taking the quick tour, hit <strong>Reply to this email</strong> (or tap <strong>Settings → Give Feedback</strong>) and share what you love, any bug you spot, or what course we should add next. I read every single reply personally.
          </p>
        </td>
      </tr>
    </table>
    <p style="margin: 0; font-size: 14px; line-height: 1.6; color: #52525B;">
      Your next visit starts on our fresh New Year launch page — simply tap <strong>Continue to Dashboard</strong> (you stay signed in automatically) and take the 30-second tour.
    </p>
  `;

  const html = renderApexEmailShell({
    eyebrow: 'Happy New Year · Live',
    preheader: `Happy New Year, ${firstName}! Explore everything now live on ApexStudy AI.`,
    heroBadge: '🎉 Happy New Year · Now Live',
    titleHtml: `Happy New Year, ${safeFirstName}! ApexStudy AI is officially live 🚀`,
    bodyHtml,
    ctaLabel: 'Explore the New ApexStudy AI →',
    ctaHref: appUrl,
    footerNoteHtml:
      'Wishing you an A-filled year ahead — hit Reply anytime with your review! — Isaac &amp; the ApexStudy AI Team',
    appUrl,
  });

  const text = [
    `Happy New Year, ${firstName}! 🎉 The all-new ApexStudy AI is now live!`,
    '',
    `Here's what's new for this semester:`,
    `- Interactive ApexStudy AI Tutor: Reacts live as you study and teaches step by step from your course notes.`,
    `- Start Straight From the Home Page: Type a course or upload notes right on the landing page, then take our quick guided tour.`,
    `- Top 3 Win Free Pro Every Week: Finish Top 3 at ${params.institution && params.institution !== 'University' ? params.institution : 'your school'} by Monday to unlock 3 days of ApexStudy Pro automatically.`,
    `- Install on Your Phone Home Screen: One-tap phone install guide + smart course reminders that pick up where you stopped.`,
    `- Smarter Outlines, Flashcards & Timed Objective + Theory Practice Exams.`,
    '',
    `We'd love your honest review! Hit Reply to this email (or open Settings -> Give Feedback) and let us know what you think.`,
    '',
    `Explore ApexStudy AI now: ${appUrl}`,
    '',
    `— Isaac & the ApexStudy AI Team`,
  ].join('\n');

  return {
    to: params.toEmail,
    subject,
    html,
    text,
    replyTo,
  };
}

export async function sendV2UpdateAnnouncementEmail(params: {
  toEmail: string;
  studentName?: string;
  institution?: string;
}): Promise<boolean> {
  return sendResendEmail(buildV2UpdateAndReviewEmailPayload(params));
}

export function buildWeeklyDigestEmailPayload(params: {
  toEmail: string;
  studentName?: string;
  streakDays: number;
  weeklyXp: number;
  activeCourseCodes: string[];
}): ResendEmailPayload {
  const firstName = formatFirstName(params.studentName, 'Student');
  const safeFirstName = escapeEmailHtml(firstName);
  const appUrl = getPublicAppUrl();
  const replyTo = getFounderReplyToEmail();
  const courseList =
    params.activeCourseCodes.length > 0
      ? params.activeCourseCodes.slice(0, 4).map(escapeEmailHtml).join(', ')
      : 'your active courses';

  const subject = `Your weekly ApexStudy recap, ${firstName} (${params.weeklyXp} XP earned) 📊`;

  const bodyHtml = `
    <p style="margin: 0 0 18px 0; font-size: 15px; line-height: 1.65; color: #3F3F46;">
      Here is your study momentum across <strong>${courseList}</strong> this past week:
    </p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin: 0 0 18px 0;">
      <tr>
        <td width="48%" style="background: #FAFAFA; border: 1px solid #E4E4E7; border-radius: 14px; padding: 16px; text-align: center;">
          <div style="font-size: 26px; font-weight: 800; color: #09090B; line-height: 1.1;">🔥 ${params.streakDays}d</div>
          <div style="font-size: 12px; font-weight: 600; color: #71717A; margin-top: 6px;">Current Streak</div>
        </td>
        <td width="4%">&nbsp;</td>
        <td width="48%" style="background: #09090B; border: 1px solid #09090B; border-radius: 14px; padding: 16px; text-align: center;">
          <div style="font-size: 26px; font-weight: 800; color: #FBBF24; line-height: 1.1;">${params.weeklyXp.toLocaleString()}</div>
          <div style="font-size: 12px; font-weight: 600; color: #D4D4D8; margin-top: 6px;">Weekly Mastery XP</div>
        </td>
      </tr>
    </table>
    <p style="margin: 0; font-size: 14px; line-height: 1.6; color: #52525B;">
      A fresh week just started — lock in one quick 15-minute session today to get an early lead on your campus leaderboard! 🦉
    </p>
  `;

  const html = renderApexEmailShell({
    eyebrow: 'Weekly Recap',
    preheader: `${params.weeklyXp} XP earned and a ${params.streakDays}-day streak on ApexStudy AI!`,
    heroBadge: '📊 Weekly Momentum Summary',
    titleHtml: `Nice work this week, ${safeFirstName}!`,
    bodyHtml,
    ctaLabel: 'Start This Week’s First Session →',
    ctaHref: appUrl,
    appUrl,
  });

  const text = [
    `Nice work this week, ${firstName}!`,
    `Current Streak: ${params.streakDays} days`,
    `Weekly Mastery XP: ${params.weeklyXp} XP`,
    '',
    `Open ApexStudy AI to start this week strong: ${appUrl}`,
  ].join('\n');

  return {
    to: params.toEmail,
    subject,
    html,
    text,
    replyTo,
  };
}

export async function sendPlanExpiryReminderEmail(params: {
  toEmail: string;
  studentName?: string;
  planName: string;
  expiresOnLabel: string;
  daysLeft: number;
}): Promise<boolean> {
  const firstName = formatFirstName(params.studentName, 'Student');
  const safeFirstName = escapeEmailHtml(firstName);
  const safePlanName = escapeEmailHtml(params.planName);
  const safeExpiry = escapeEmailHtml(params.expiresOnLabel);
  const appUrl = getPublicAppUrl();
  const replyTo = getFounderReplyToEmail();
  const dayText = params.daysLeft <= 1 ? 'tomorrow' : `in ${params.daysLeft} days`;

  const subject = `Heads up, ${firstName} — your ApexStudy ${params.planName} access ends ${dayText}`;

  const bodyHtml = `
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background: #FFFBEB; border: 1px solid #FDE68A; border-radius: 14px; margin: 0 0 18px 0;">
      <tr>
        <td style="padding: 14px 18px;">
          <div style="font-size: 11px; font-weight: 700; color: #92400E; text-transform: uppercase; letter-spacing: 0.06em; margin-bottom: 4px;">CURRENT PLAN PERIOD</div>
          <div style="font-size: 15px; font-weight: 700; color: #09090B;">ApexStudy ${safePlanName} · Ends ${safeExpiry} (${escapeEmailHtml(dayText)})</div>
        </td>
      </tr>
    </table>
    <p style="margin: 0 0 14px 0; font-size: 15px; line-height: 1.65; color: #3F3F46;">
      We never auto-debit your card or bank without permission. If you want to keep your Pro/Plus study allowances active without interruption, you can renew in 10 seconds inside Settings using OPay, Bank Transfer, or Card.
    </p>
    <p style="margin: 0; font-size: 13.5px; line-height: 1.6; color: #71717A;">
      If you choose not to renew, all your Study Spaces and uploaded notes stay completely safe — your account simply returns to the Free plan.
    </p>
  `;

  const html = renderApexEmailShell({
    eyebrow: 'Plan Reminder',
    preheader: `Your ApexStudy ${params.planName} period ends ${dayText} (${params.expiresOnLabel}).`,
    heroBadge: '⏳ No Auto-Debit Guarantee',
    titleHtml: `Your ${safePlanName} plan ends ${escapeEmailHtml(dayText)}, ${safeFirstName}`,
    bodyHtml,
    ctaLabel: 'Renew in Settings →',
    ctaHref: appUrl,
    appUrl,
  });

  const text = [
    `Hi ${firstName},`,
    '',
    `Heads up — your ApexStudy ${params.planName} plan ends on ${params.expiresOnLabel} (${dayText}).`,
    '',
    'We never auto-debit your account. To keep your allowances active, open ApexStudy AI -> Settings -> Plan & Billing to renew with OPay, Bank Transfer, or Card:',
    appUrl,
    '',
    'If you choose not to renew, all your Study Spaces and notes stay safe on the Free plan.',
    '— ApexStudy AI Team',
  ].join('\n');

  return sendResendEmail({
    to: params.toEmail,
    subject,
    html,
    text,
    replyTo,
  });
}

export async function sendPartnerInviteEmail(params: {
  toEmail: string;
  partnerName: string;
  partnerType: 'ambassador' | 'tutorial';
  partnerCode: string;
  commissionRate: number;
}): Promise<boolean> {
  const safeName = escapeEmailHtml(params.partnerName || 'Partner');
  const safeCode = escapeEmailHtml(params.partnerCode);
  const safeRole = params.partnerType === 'tutorial' ? 'Tutorial Partner' : 'Campus Ambassador';
  const safeRate = escapeEmailHtml(String(params.commissionRate));
  const appUrl = getPublicAppUrl();
  const replyTo = getFounderReplyToEmail();

  const subject = `You're invited! Activate your ApexStudy AI ${safeRole} dashboard 🎉`;

  const bodyHtml = `
    <p style="margin: 0 0 16px 0; font-size: 15px; line-height: 1.65; color: #3F3F46;">
      You've been approved as an official <strong>ApexStudy AI ${safeRole}</strong>. Here is everything unlocked on your account:
    </p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background: #09090B; border-radius: 14px; margin: 0 0 18px 0;">
      <tr>
        <td style="padding: 18px 20px;">
          <div style="font-size: 11px; font-weight: 700; color: #FBBF24; text-transform: uppercase; letter-spacing: 0.08em; margin-bottom: 6px;">YOUR PARTNER CODE</div>
          <div style="font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 22px; font-weight: 800; color: #FFFFFF; letter-spacing: 0.06em;">${safeCode}</div>
          <div style="font-size: 13px; color: #D4D4D8; margin-top: 8px;">10% student discount · <strong>${safeRate}% commission</strong> per verified first upgrade</div>
        </td>
      </tr>
    </table>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background: #FAFAFA; border: 1px solid #E4E4E7; border-radius: 14px; margin: 0 0 4px 0;">
      <tr>
        <td style="padding: 16px 18px; font-size: 13.5px; line-height: 1.7; color: #18181B;">
          <div style="font-weight: 700; margin-bottom: 6px;">How to activate your link (30 seconds):</div>
          1. Sign in to ApexStudy AI with this exact email (<strong>${escapeEmailHtml(params.toEmail)}</strong>).<br/>
          2. Open <strong>Settings → Partner</strong>.<br/>
          3. Accept the short Partner Agreement &amp; add your Nigerian payout bank account.<br/>
          4. Your shareable referral link &amp; WhatsApp promo templates unlock immediately!
        </td>
      </tr>
    </table>
  `;

  const html = renderApexEmailShell({
    eyebrow: safeRole,
    preheader: `You've been approved as an official ApexStudy AI ${safeRole} — your code is ${params.partnerCode}.`,
    heroBadge: `🤝 Official ${safeRole} Invite`,
    titleHtml: `Welcome aboard, ${safeName}!`,
    bodyHtml,
    ctaLabel: 'Activate Partner Dashboard →',
    ctaHref: appUrl,
    footerNoteHtml: 'Questions? Reply directly to this email and it reaches the founder immediately.',
    appUrl,
  });

  const text = [
    `Welcome aboard, ${params.partnerName}!`,
    '',
    `You've been approved as an official ApexStudy AI ${safeRole}.`,
    '',
    `- Your referral code: ${params.partnerCode}`,
    '- Student perk: 10% off their first Pro or Plus upgrade',
    `- Your reward: One-time ${params.commissionRate}% commission on each referred student's first verified paid upgrade (paid monthly via bank transfer, NGN 1,000 minimum balance)`,
    '',
    'How to activate your Partner Dashboard:',
    `1. Sign in to ApexStudy AI (${appUrl}) using this exact email: ${params.toEmail}`,
    '2. Go to Settings -> Partner',
    '3. Accept the Partner Agreement & add your payout bank details',
    '4. Your referral link & WhatsApp promo messages unlock immediately!',
    '',
    'Questions? Just reply to this email.',
    '— ApexStudy AI Team',
  ].join('\n');

  return sendResendEmail({
    to: params.toEmail,
    subject,
    html,
    text,
    replyTo,
  });
}

export async function sendPartnerRemovedEmail(params: {
  toEmail: string;
  partnerName: string;
  partnerType: 'ambassador' | 'tutorial';
  partnerCode: string;
}): Promise<boolean> {
  const safeName = escapeEmailHtml(params.partnerName || 'Partner');
  const safeCode = escapeEmailHtml(params.partnerCode);
  const safeRole = params.partnerType === 'tutorial' ? 'Tutorial Partner' : 'Campus Ambassador';
  const appUrl = getPublicAppUrl();
  const replyTo = getFounderReplyToEmail();

  const subject = `Update on your ApexStudy AI ${safeRole} account`;
  const bodyHtml = `
    <p style="margin: 0 0 14px 0; font-size: 15px; line-height: 1.65; color: #3F3F46;">
      This is a quick note to let you know that your <strong>ApexStudy AI ${safeRole}</strong> access and referral code (<strong>${safeCode}</strong>) have been deactivated and removed from the partner program.
    </p>
    <p style="margin: 0 0 14px 0; font-size: 15px; line-height: 1.65; color: #3F3F46;">
      Your regular ApexStudy AI student account and Study Spaces remain completely unaffected. If you have any questions about this update or previously verified commissions, simply reply to this email and we'll be happy to help.
    </p>
    <p style="margin: 0; font-size: 14px; color: #52525B;">
      Thank you for supporting students on campus.<br/>
      <strong style="color: #09090B;">— ApexStudy AI Team</strong>
    </p>
  `;

  const html = renderApexEmailShell({
    eyebrow: 'Partner Update',
    preheader: `Your ApexStudy AI ${safeRole} access has been updated.`,
    titleHtml: `Hi ${safeName},`,
    bodyHtml,
    appUrl,
  });

  const text = [
    `Hi ${params.partnerName},`,
    '',
    `This is a quick note to let you know that your ApexStudy AI ${safeRole} access and referral code (${params.partnerCode}) have been deactivated and removed from the partner program.`,
    '',
    'Your regular ApexStudy AI student account and Study Spaces remain completely unaffected. If you have any questions about this update or previously verified commissions, simply reply to this email.',
    '',
    'Thank you for supporting students on campus.',
    '— ApexStudy AI Team',
  ].join('\n');

  return sendResendEmail({
    to: params.toEmail,
    subject,
    html,
    text,
    replyTo,
  });
}

export function buildFounderOutreachEmailPayload(params: {
  toEmail: string;
  studentName?: string;
  subject: string;
  messageBody: string;
  includeWhatsAppButton?: boolean;
}): ResendEmailPayload {
  const firstName = formatFirstName(params.studentName, 'Student');
  const personalizedBody = params.messageBody.replace(/\{\{\s*name\s*\}\}/gi, firstName);
  const personalizedSubject = params.subject.replace(/\{\{\s*name\s*\}\}/gi, firstName);

  const paragraphsHtml = personalizedBody
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map(
      (block) =>
        `<p style="margin: 0 0 14px 0; font-size: 15px; line-height: 1.65; color: #3F3F46;">${escapeEmailHtml(
          block
        ).replace(/\n/g, '<br/>')}</p>`
    )
    .join('');

  const whatsappUrl = getWhatsAppGroupUrl();
  const appUrl = getPublicAppUrl();
  const replyTo = getFounderReplyToEmail();

  const html = renderApexEmailShell({
    eyebrow: 'Personal Note',
    preheader: personalizedBody.slice(0, 110),
    titleHtml: escapeEmailHtml(personalizedSubject),
    bodyHtml: paragraphsHtml,
    ctaLabel: params.includeWhatsAppButton ? 'Join ApexStudy WhatsApp Group →' : 'Open ApexStudy AI →',
    ctaHref: params.includeWhatsAppButton ? whatsappUrl : appUrl,
    secondaryCtaLabel: params.includeWhatsAppButton ? 'Open ApexStudy AI' : undefined,
    secondaryCtaHref: params.includeWhatsAppButton ? appUrl : undefined,
    footerNoteHtml: 'Need help with your courses? Just reply directly to this email — I read every message.',
    appUrl,
  });

  const textParts = [personalizedBody, ''];
  if (params.includeWhatsAppButton) {
    textParts.push(`Join the ApexStudy AI WhatsApp Group: ${whatsappUrl}`);
    textParts.push(`Or update your WhatsApp number in Settings -> Profile: ${appUrl}`);
  } else {
    textParts.push(`Open ApexStudy AI: ${appUrl}`);
  }
  textParts.push('', 'Just reply directly to this email if you need anything.');

  return {
    to: params.toEmail,
    subject: personalizedSubject,
    html,
    text: textParts.join('\n'),
    replyTo,
  };
}

export async function sendFounderOutreachEmail(params: {
  toEmail: string;
  studentName?: string;
  subject: string;
  messageBody: string;
  includeWhatsAppButton?: boolean;
}): Promise<boolean> {
  return sendResendEmail(buildFounderOutreachEmailPayload(params));
}

export async function sendFeedbackAutoFollowUpEmail(params: {
  toEmail: string;
  studentName?: string;
  rating: number;
  tags: string[];
  courseTitle?: string;
}): Promise<boolean> {
  const firstName = (params.studentName || 'Student').trim().split(/\s+/)[0] || 'Student';
  const isIssueGroup = params.rating <= 3 || params.tags.includes('Found a bug');
  const tagNote =
    params.tags.length > 0 ? ` (${params.tags.slice(0, 2).join(', ')})` : '';
  const courseNote = params.courseTitle?.trim()
    ? ` while studying ${params.courseTitle.trim()}`
    : '';

  if (isIssueGroup) {
    const subject = `Thanks for your honest feedback, ${firstName} — how can we make ApexStudy AI better?`;
    const body = [
      `Hi ${firstName},`,
      '',
      `Thank you for taking a moment to rate ApexStudy AI (${params.rating}/5${tagNote})${courseNote}. I'm really sorry the experience wasn't as smooth as it should be yet.`,
      '',
      `Could you hit Reply and share a quick note on what frustrated you or the #1 thing you think we should fix or change first? Even one sentence helps a lot—I read every reply personally and will prioritize fixing it for you.`,
      '',
      'Thank you for helping us build a better study tool,',
      '— Isaac, Founder of ApexStudy AI',
    ].join('\n');

    return sendResendEmail(
      buildFounderOutreachEmailPayload({
        toEmail: params.toEmail,
        studentName: params.studentName,
        subject,
        messageBody: body,
        includeWhatsAppButton: false,
      })
    );
  }

  const subject = `Thank you for your ${params.rating}/5 review, ${firstName}! 🦉`;
  const body = [
    `Hi ${firstName},`,
    '',
    `Thank you so much for your ${params.rating}/5 review on ApexStudy AI${courseNote}! Hearing that it's helping you prepare for exams genuinely makes our day.`,
    '',
    `Is there any course, past-question pack, or feature you'd love us to add next? Just hit Reply anytime—and if a coursemate is prepping for tests, feel free to share apexstudyai.com.ng with them.`,
    '',
    'Wishing you A’s this semester,',
    '— Isaac, Founder of ApexStudy AI',
  ].join('\n');

  return sendResendEmail(
    buildFounderOutreachEmailPayload({
      toEmail: params.toEmail,
      studentName: params.studentName,
      subject,
      messageBody: body,
      includeWhatsAppButton: false,
    })
  );
}




