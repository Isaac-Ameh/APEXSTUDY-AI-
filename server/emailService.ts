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

export async function sendWelcomeWhatsAppEmail(params: {
  toEmail: string;
  studentName?: string;
  studyReminderEnabled?: boolean;
  studyReminderTime?: string | null;
}): Promise<boolean> {
  const firstName = (params.studentName || 'Student').trim().split(/\s+/)[0] || 'Student';
  const safeFirstName = escapeEmailHtml(firstName);
  const groupUrl = getWhatsAppGroupUrl();
  const appUrl = getPublicAppUrl();
  const replyTo = getFounderReplyToEmail();
  const reminderLine =
    params.studyReminderEnabled && params.studyReminderTime
      ? `Your daily study reminder is set for <strong>${escapeEmailHtml(formatReminderTime12h(params.studyReminderTime))}</strong>—you can adjust it anytime in Settings.`
      : `Tip: You can also turn on a daily study reminder in Settings so you stay consistent all semester.`;

  const subject = `Welcome to ApexStudy AI, ${firstName} — join our student WhatsApp community`;

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; color: #09090B; background: #FFFFFF; border-radius: 14px; border: 1px solid #E4E4E7;">
      <div style="display: flex; align-items: center; gap: 10px; margin-bottom: 14px;">
        <img src="${escapeEmailHtml(appUrl)}/pwa-192x192.png" alt="ApexStudy AI" width="28" height="28" style="border-radius: 7px; display: inline-block; vertical-align: middle;" />
        <span style="font-size: 14px; font-weight: 700; color: #09090B; letter-spacing: -0.01em; vertical-align: middle;">ApexStudy AI</span>
      </div>
      <h1 style="margin: 0 0 12px 0; font-size: 22px; line-height: 1.3; color: #09090B;">Welcome in, ${safeFirstName}!</h1>
      <p style="margin: 0 0 14px 0; font-size: 15px; line-height: 1.6; color: #3F3F46;">
        You’re all set to turn your lecture notes, slides, and past questions into clear step-by-step lessons, interactive concept maps, and timed Objective + Theory practice exams.
      </p>
      <div style="background: #FAFAFA; border: 1px solid #E4E4E7; border-radius: 10px; padding: 16px; margin: 16px 0;">
        <div style="font-size: 14px; font-weight: 700; color: #09090B; margin-bottom: 6px;">Join the ApexStudy Student WhatsApp Group</div>
        <p style="margin: 0 0 14px 0; font-size: 14px; line-height: 1.55; color: #52525B;">
          If you skipped joining during setup, hop in anytime for exam prep tips, new course drops, direct support, and early feature updates.
        </p>
        <a href="${escapeEmailHtml(groupUrl)}" style="display: inline-block; background: #09090B; color: #FFFFFF; text-decoration: none; font-weight: 600; font-size: 14px; padding: 11px 20px; border-radius: 999px;">
          Join WhatsApp Community →
        </a>
      </div>
      <p style="margin: 0 0 16px 0; font-size: 14px; line-height: 1.6; color: #3F3F46;">
        ${reminderLine}
      </p>
      <p style="margin: 0 0 18px 0; font-size: 14px; line-height: 1.6; color: #3F3F46;">
        Ready to start your first course? <a href="${escapeEmailHtml(appUrl)}" style="color: #09090B; font-weight: 700;">Open ApexStudy AI</a>.
      </p>
      <hr style="border: none; border-top: 1px solid #E4E4E7; margin: 16px 0;" />
      <p style="margin: 0; font-size: 12px; color: #71717A;">
        Just hit Reply if you have a question or feedback—I read every message personally.<br />
        — ApexStudy AI Team
      </p>
    </div>
  `.trim();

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
}): Promise<boolean> {
  const firstName = (params.studentName || 'Student').trim().split(/\s+/)[0] || 'Student';
  const safeFirstName = escapeEmailHtml(firstName);
  const appUrl = getPublicAppUrl();
  const replyTo = getFounderReplyToEmail();
  const timeLabel = formatReminderTime12h(params.reminderTime);
  const courseCode = (params.activeCourseCode || '').trim();
  const safeCourse = courseCode ? escapeEmailHtml(courseCode) : '';
  const streak = typeof params.streakDays === 'number' && params.streakDays > 0 ? params.streakDays : 0;

  // Rotate warm, friendly, Duolingo-style campus nudges by day-of-year so students never get stale copy
  const daySeed = Math.floor(Date.now() / 86_400_000);
  const variants = [
    {
      subject:
        streak > 0
          ? `🔥 Don't lose your ${streak}-day streak, ${firstName}!`
          : courseCode
            ? `📚 Quick 10 mins on ${courseCode}, ${firstName}?`
            : `⏰ Your ${timeLabel} study time is here, ${firstName}!`,
      headline:
        streak > 0
          ? `🔥 Protect your ${streak}-day streak, ${safeFirstName}!`
          : `✨ Ready for a quick 10-minute study win, ${safeFirstName}?`,
      body: safeCourse
        ? `Your <strong>${safeCourse}</strong> Study Space is waiting right where you stopped. One short lesson or 5-question quiz at <strong>${escapeEmailHtml(timeLabel)}</strong> keeps you ahead of class and earns you XP for your school rankings 🏆`
        : `You picked <strong>${escapeEmailHtml(timeLabel)}</strong> as your study time. Even 10 minutes of flashcards or one quick topic recap keeps your streak glowing and moves you up your school leaderboard 🚀`,
      cta: safeCourse ? `Continue ${safeCourse} →` : 'Start 10-Min Study →',
    },
    {
      subject: courseCode
        ? `⚡ Quick ${courseCode} drill before tonight ends, ${firstName}!`
        : `🏆 Your classmates are earning XP today, ${firstName}!`,
      headline: `Small daily wins beat last-minute exam rush 💪`,
      body: safeCourse
        ? `Jump into <strong>${safeCourse}</strong> for 10 quick minutes — review one key topic or flip a few flashcards so it sticks before your next test or exam 🧠`
        : `Ten focused minutes at <strong>${escapeEmailHtml(timeLabel)}</strong> locks in your daily goal, keeps your streak alive, and brings you closer to Top 3 (3 free days of Pro every Monday!) 🏆`,
      cta: 'Lock In Today’s Goal →',
    },
    {
      subject:
        streak >= 3
          ? `🔥 ${streak} days in a row! Keep going, ${firstName}`
          : `👋 Missed you today, ${firstName} — quick study check-in?`,
      headline:
        streak >= 3
          ? `🔥 ${streak} days straight — you're on fire, ${safeFirstName}!`
          : `Your notes are ready whenever you are, ${safeFirstName} 📖`,
      body: `Studying a little every day beats reading overnight before exams. Open ApexStudy AI, finish one short topic check, and watch your XP climb!`,
      cta: 'Open ApexStudy AI →',
    },
  ];

  const chosen = variants[daySeed % variants.length];
  const streakPillHtml =
    streak > 0
      ? `<div style="display: inline-block; background: #FEF3C7; color: #B45309; font-size: 12px; font-weight: 700; padding: 4px 10px; border-radius: 999px; margin-bottom: 12px;">🔥 ${streak}-Day Study Streak Active</div>`
      : '';

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 540px; margin: 0 auto; padding: 24px; color: #09090B; background: #FFFFFF; border-radius: 16px; border: 1px solid #E4E4E7;">
      <div style="font-size: 12px; font-weight: 700; color: #09090B; letter-spacing: 0.04em; margin-bottom: 10px;">APEXSTUDY AI · DAILY STUDY CHECK-IN</div>
      ${streakPillHtml}
      <div style="background: #FAFAFA; border: 1px solid #E4E4E7; border-radius: 12px; padding: 20px;">
        <h1 style="margin: 0 0 10px 0; font-size: 20px; line-height: 1.3; color: #09090B;">${chosen.headline}</h1>
        <p style="margin: 0 0 18px 0; font-size: 14px; line-height: 1.65; color: #3F3F46;">
          ${chosen.body}
        </p>
        <a href="${escapeEmailHtml(appUrl)}" style="display: inline-block; background: #09090B; color: #FFFFFF; text-decoration: none; font-weight: 600; font-size: 14px; padding: 11px 22px; border-radius: 999px;">
          ${chosen.cta}
        </a>
      </div>
      <p style="margin: 16px 0 0 0; font-size: 12px; color: #71717A;">
        You can change your reminder time or turn off emails anytime in Settings → Study &amp; Reminders.
      </p>
    </div>
  `.trim();

  const text = [
    `Hi ${firstName}!`,
    '',
    streak > 0 ? `🔥 Your ${streak}-day study streak is active!` : `⏰ It's ${timeLabel} — time for a quick ApexStudy AI check-in!`,
    courseCode
      ? `Pick up ${courseCode} for 10 focused minutes and earn XP: ${appUrl}`
      : `Lock in 10 focused minutes, protect your streak, and climb your school leaderboard: ${appUrl}`,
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
  const firstName = (params.studentName || 'Friend').trim().split(/\s+/)[0] || 'Friend';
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

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; color: #09090B; background: #FFFFFF; border-radius: 16px; border: 1px solid #E4E4E7;">
      <div style="font-size: 12px; font-weight: 700; color: #09090B; letter-spacing: 0.04em; margin-bottom: 10px;">APEXSTUDY AI · WEEKLY CAMPUS CHAMPIONS</div>
      <div style="display: inline-block; background: #F4F4F5; color: #09090B; border: 1px solid #E4E4E7; font-size: 12px; font-weight: 700; padding: 4px 12px; border-radius: 999px; margin-bottom: 12px;">${medal} #${params.rank} at ${safeSchool} · ${params.weeklyXp.toLocaleString()} XP</div>
      <div style="background: #FAFAFA; border: 1px solid #E4E4E7; border-radius: 12px; padding: 20px;">
        <h1 style="margin: 0 0 10px 0; font-size: 22px; line-height: 1.3; color: #09090B;">You made Top 3, ${safeFirstName}! 🎉</h1>
        <p style="margin: 0 0 14px 0; font-size: 14.5px; line-height: 1.65; color: #3F3F46;">
          ${rewardParagraph}
        </p>
        <p style="margin: 0 0 18px 0; font-size: 14px; line-height: 1.6; color: #52525B;">
          This week's leaderboard just reset — jump in early and defend your spot! 💪
        </p>
        <a href="${escapeEmailHtml(appUrl)}" style="display: inline-block; background: #09090B; color: #FFFFFF; text-decoration: none; font-weight: 600; font-size: 14px; padding: 12px 24px; border-radius: 999px;">
          Enjoy Your Free Pro Access →
        </a>
      </div>
      <p style="margin: 16px 0 0 0; font-size: 12px; color: #71717A;">
        Keep crushing your semester! — ApexStudy AI Team
      </p>
    </div>
  `.trim();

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
  const firstName = (params.studentName || 'Friend').trim().split(/\s+/)[0] || 'Friend';
  const safeFirstName = escapeEmailHtml(firstName);
  const safeSchool = escapeEmailHtml(
    params.institution && params.institution !== 'University' ? params.institution : 'your school'
  );
  const appUrl = getPublicAppUrl();
  const replyTo = getFounderReplyToEmail();

  const subject = `New ApexStudy AI update is live, ${firstName} — plus we’d love your honest review`;
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; color: #09090B; background: #FFFFFF; border-radius: 16px; border: 1px solid #E4E4E7;">
      <div style="font-size: 12px; font-weight: 700; color: #09090B; letter-spacing: 0.05em; margin-bottom: 10px;">APEXSTUDY AI · PRODUCT UPDATE</div>
      <h1 style="margin: 0 0 12px 0; font-size: 22px; line-height: 1.3; color: #09090B;">Hey ${safeFirstName}, ApexStudy AI just got a major upgrade 🚀</h1>
      <p style="margin: 0 0 14px 0; font-size: 14.5px; line-height: 1.65; color: #3F3F46;">
        We listened closely to student feedback and updated ApexStudy AI to feel cleaner, faster, and more rewarding every time you study:
      </p>
      <div style="background: #FAFAFA; border: 1px solid #E4E4E7; border-radius: 12px; padding: 16px 18px; margin-bottom: 18px;">
        <ul style="margin: 0; padding-left: 18px; font-size: 14px; line-height: 1.75; color: #18181B;">
          <li><strong>🏆 Top 3 Win Free Pro Every Week:</strong> Finish in the Top 3 at <strong>${safeSchool}</strong> by Monday and get <strong>3 days of ApexStudy Pro automatically</strong>.</li>
          <li><strong>👥 Full School Rankings:</strong> Every registered student at your school now shows up on the weekly campus leaderboard.</li>
          <li><strong>🧭 Interactive App Tour:</strong> A quick walkthrough shows every feature and how XP works.</li>
          <li><strong>📚 Courses Matched to Your Level:</strong> Upload your own handouts &amp; past questions anytime, or request ready-made courses for your department.</li>
          <li><strong>🌗 Crisp Pure White &amp; Pure Black Look:</strong> Matches your device theme automatically and works smoothly on phone, tablet, and laptop.</li>
        </ul>
      </div>
      <div style="background: #09090B; color: #FFFFFF; border-radius: 12px; padding: 16px 18px; margin-bottom: 18px;">
        <div style="font-size: 14px; font-weight: 700; margin-bottom: 6px;">Quick favor — tell us what you think 💬</div>
        <p style="margin: 0; font-size: 13.5px; line-height: 1.6; color: #E4E4E7;">
          After trying the new update, could you share a quick honest review? Just <strong>hit Reply to this email</strong> (or open <strong>Settings → Give Feedback</strong> in the app) and tell us what you love, any bug you spot, or what course we should add next. I read every single reply personally.
        </p>
      </div>
      <p style="margin: 0 0 18px 0; font-size: 14px; line-height: 1.6; color: #52525B;">
        Your next visit starts on our fresh home page — simply tap <strong>Continue to Dashboard</strong> (you stay signed in automatically).
      </p>
      <a href="${escapeEmailHtml(appUrl)}" style="display: inline-block; background: #09090B; color: #FFFFFF; text-decoration: none; font-weight: 600; font-size: 14px; padding: 12px 24px; border-radius: 999px;">
        Try the New ApexStudy AI →
      </a>
      <p style="margin: 18px 0 0 0; font-size: 12px; color: #71717A;">
        Thank you for studying with us — hit Reply anytime with your review!<br/>
        — Isaac &amp; the ApexStudy AI Team
      </p>
    </div>
  `.trim();

  const text = [
    `Hey ${firstName}, ApexStudy AI just got a major upgrade! 🚀`,
    '',
    `Here's what's new:`,
    `- Top 3 Win Free Pro Every Week: Finish Top 3 at ${params.institution && params.institution !== 'University' ? params.institution : 'your school'} by Monday to unlock 3 days of ApexStudy Pro automatically.`,
    `- Full School Rankings: Every registered student at your school now appears on the leaderboard.`,
    `- Interactive App Tour: Quick walkthrough explaining every feature and how XP works.`,
    `- Courses Matched to Your Level: Upload your own handouts/past questions or request courses for your department.`,
    `- Clean Pure White & Pure Black Look across phone, tablet, and laptop.`,
    '',
    `We'd love your honest review!`,
    `After checking out the update, please hit Reply to this email (or open Settings -> Give Feedback inside the app) and let us know what you like, anything we should fix, or courses you want added next.`,
    '',
    `Try the new ApexStudy AI: ${appUrl}`,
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
  const firstName = (params.studentName || 'Student').trim().split(/\s+/)[0] || 'Student';
  const safeFirstName = escapeEmailHtml(firstName);
  const appUrl = getPublicAppUrl();
  const replyTo = getFounderReplyToEmail();
  const courseList =
    params.activeCourseCodes.length > 0
      ? params.activeCourseCodes.slice(0, 4).map(escapeEmailHtml).join(', ')
      : 'your active courses';

  const subject = `Your weekly ApexStudy recap, ${firstName} (${params.weeklyXp} XP earned)`;
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 540px; margin: 0 auto; padding: 24px; color: #09090B; background: #FFFFFF; border-radius: 14px; border: 1px solid #E4E4E7;">
      <div style="font-size: 12px; font-weight: 700; color: #09090B; letter-spacing: 0.04em; margin-bottom: 10px;">APEXSTUDY AI · WEEKLY RECAP</div>
      <div style="background: #FAFAFA; border: 1px solid #E4E4E7; border-radius: 12px; padding: 20px;">
        <h1 style="margin: 0 0 10px 0; font-size: 20px; color: #09090B;">Nice work this week, ${safeFirstName}!</h1>
        <p style="margin: 0 0 14px 0; font-size: 14px; line-height: 1.6; color: #3F3F46;">
          Here is your weekly study momentum across <strong>${courseList}</strong>:
        </p>
        <div style="display: flex; gap: 12px; margin: 0 0 18px 0;">
          <div style="flex: 1; background: #FFFFFF; border: 1px solid #E4E4E7; border-radius: 10px; padding: 12px; text-align: center;">
            <div style="font-size: 22px; font-weight: 700; color: #09090B;">${params.streakDays}d</div>
            <div style="font-size: 12px; color: #71717A;">Current Streak</div>
          </div>
          <div style="flex: 1; background: #FFFFFF; border: 1px solid #E4E4E7; border-radius: 10px; padding: 12px; text-align: center;">
            <div style="font-size: 22px; font-weight: 700; color: #09090B;">${params.weeklyXp} XP</div>
            <div style="font-size: 12px; color: #71717A;">Weekly Mastery XP</div>
          </div>
        </div>
        <a href="${escapeEmailHtml(appUrl)}" style="display: inline-block; background: #09090B; color: #FFFFFF; text-decoration: none; font-weight: 600; font-size: 14px; padding: 11px 22px; border-radius: 999px;">
          Start This Week’s First Session →
        </a>
      </div>
    </div>
  `.trim();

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
  const firstName = (params.studentName || 'Student').trim().split(/\s+/)[0] || 'Student';
  const safeFirstName = escapeEmailHtml(firstName);
  const safePlanName = escapeEmailHtml(params.planName);
  const safeExpiry = escapeEmailHtml(params.expiresOnLabel);
  const appUrl = getPublicAppUrl();
  const replyTo = getFounderReplyToEmail();
  const dayText = params.daysLeft <= 1 ? 'tomorrow' : `in ${params.daysLeft} days`;

  const subject = `Your ApexStudy ${params.planName} access ends ${dayText}`;
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 540px; margin: 0 auto; padding: 24px; color: #191C1A; background: #FAF8F2; border-radius: 14px; border: 1px solid #E1E0D6;">
      <div style="font-size: 13px; font-weight: 600; color: #1B4332; margin-bottom: 8px;">ApexStudy AI · Plan Reminder</div>
      <h1 style="margin: 0 0 10px 0; font-size: 20px; color: #191C1A;">Heads up, ${safeFirstName} — your ${safePlanName} plan ends ${escapeEmailHtml(dayText)}</h1>
      <p style="margin: 0 0 14px 0; font-size: 14px; line-height: 1.6; color: #3F4942;">
        Your current <strong>ApexStudy ${safePlanName}</strong> period ends on <strong>${safeExpiry}</strong>.
      </p>
      <p style="margin: 0 0 16px 0; font-size: 14px; line-height: 1.6; color: #3F4942;">
        We never auto-debit your card or bank without permission. If you want to keep your Pro/Plus study allowances active without interruption, you can renew in 10 seconds inside Settings using OPay, Bank Transfer, or Card.
      </p>
      <a href="${escapeEmailHtml(appUrl)}" style="display: inline-block; background: #1B4332; color: #FFFFFF; text-decoration: none; font-weight: 600; font-size: 14px; padding: 11px 20px; border-radius: 999px;">
        Renew in Settings →
      </a>
      <p style="margin: 18px 0 0 0; font-size: 12px; color: #6B726D;">
        If you choose not to renew, your Study Spaces and uploaded notes stay completely safe — your account simply returns to the Free plan.
      </p>
    </div>
  `.trim();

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

  const subject = `You're invited! Activate your ApexStudy AI ${safeRole} dashboard`;
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; color: #191C1A; background: #FAF8F2; border-radius: 14px; border: 1px solid #E1E0D6;">
      <div style="font-size: 13px; font-weight: 600; color: #1B4332; margin-bottom: 8px;">ApexStudy AI · ${safeRole} Program</div>
      <h1 style="margin: 0 0 10px 0; font-size: 21px; color: #191C1A;">Welcome aboard, ${safeName}!</h1>
      <p style="margin: 0 0 14px 0; font-size: 14px; line-height: 1.6; color: #3F4942;">
        You've been approved as an official <strong>ApexStudy AI ${safeRole}</strong>. Here is how your partnership works:
      </p>
      <ul style="margin: 0 0 16px 0; padding-left: 20px; font-size: 14px; line-height: 1.7; color: #191C1A;">
        <li><strong>Your personal code:</strong> <code style="background: #EEF4F0; padding: 2px 6px; border-radius: 4px; font-weight: 700;">${safeCode}</code></li>
        <li><strong>Student perk:</strong> Every student who signs up with your link or code gets <strong>10% off their first Pro or Plus upgrade</strong>.</li>
        <li><strong>Your reward:</strong> Earn a one-time <strong>${safeRate}% commission</strong> on each referred student's first verified paid upgrade, settled monthly via Nigerian bank transfer (₦1,000 minimum balance).</li>
      </ul>
      <div style="background: #EEF4F0; border: 1px solid #D4E3DA; border-radius: 10px; padding: 14px 16px; margin-bottom: 18px; font-size: 13.5px; line-height: 1.6; color: #191C1A;">
        <strong>How to activate your link (takes 30 seconds):</strong><br/>
        1. Sign in to ApexStudy AI using this exact email (<strong>${escapeEmailHtml(params.toEmail)}</strong>).<br/>
        2. Open <strong>Settings → Partner</strong>.<br/>
        3. Review &amp; accept the short Partner Agreement and add your payout bank account.<br/>
        4. Your shareable referral link and ready-to-paste WhatsApp promo templates unlock immediately!
      </div>
      <a href="${escapeEmailHtml(appUrl)}" style="display: inline-block; background: #1B4332; color: #FFFFFF; text-decoration: none; font-weight: 600; font-size: 14px; padding: 11px 22px; border-radius: 999px;">
        Open ApexStudy AI →
      </a>
      <p style="margin: 18px 0 0 0; font-size: 12px; color: #6B726D;">
        Questions? Simply reply to this email and it will reach the founder directly.
      </p>
    </div>
  `.trim();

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
  const replyTo = getFounderReplyToEmail();

  const subject = `Update on your ApexStudy AI ${safeRole} account`;
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 540px; margin: 0 auto; padding: 24px; color: #191C1A; background: #FAF8F2; border-radius: 14px; border: 1px solid #E1E0D6;">
      <div style="font-size: 13px; font-weight: 600; color: #1B4332; margin-bottom: 8px;">ApexStudy AI · ${safeRole} Program</div>
      <h1 style="margin: 0 0 10px 0; font-size: 20px; color: #191C1A;">Hi ${safeName},</h1>
      <p style="margin: 0 0 14px 0; font-size: 14px; line-height: 1.6; color: #3F4942;">
        This is a quick note to let you know that your <strong>ApexStudy AI ${safeRole}</strong> access and referral code (<strong>${safeCode}</strong>) have been deactivated and removed from the partner program.
      </p>
      <p style="margin: 0 0 14px 0; font-size: 14px; line-height: 1.6; color: #3F4942;">
        Your regular ApexStudy AI student account and Study Spaces remain completely unaffected. If you have any questions about this update or previously verified commissions, simply reply to this email and we'll be happy to help.
      </p>
      <p style="margin: 16px 0 0 0; font-size: 13px; color: #3F4942;">
        Thank you for supporting students on campus.<br/>
        <strong>— ApexStudy AI Team</strong>
      </p>
    </div>
  `.trim();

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
  const firstName = (params.studentName || 'Student').trim().split(/\s+/)[0] || 'Student';
  const personalizedBody = params.messageBody.replace(/\{\{\s*name\s*\}\}/gi, firstName);
  const personalizedSubject = params.subject.replace(/\{\{\s*name\s*\}\}/gi, firstName);

  const paragraphsHtml = personalizedBody
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map(
      (block) =>
        `<p style="margin: 0 0 13px 0; font-size: 14px; line-height: 1.65; color: #2F3A34;">${escapeEmailHtml(
          block
        ).replace(/\n/g, '<br/>')}</p>`
    )
    .join('');

  const whatsappUrl = getWhatsAppGroupUrl();
  const appUrl = getPublicAppUrl();
  const replyTo = getFounderReplyToEmail();

  const ctaHtml = params.includeWhatsAppButton
    ? `
      <div style="margin: 18px 0 8px 0;">
        <a href="${escapeEmailHtml(whatsappUrl)}" style="display: inline-block; background: #1B4332; color: #FFFFFF; text-decoration: none; font-weight: 600; font-size: 14px; padding: 11px 22px; border-radius: 999px;">
          Join ApexStudy AI WhatsApp Group →
        </a>
      </div>
      <p style="margin: 8px 0 0 0; font-size: 12.5px; color: #5C6B63;">
        Or update your WhatsApp number anytime inside <a href="${escapeEmailHtml(appUrl)}" style="color: #1B4332; text-decoration: underline;">ApexStudy AI → Settings → Profile</a>.
      </p>
    `
    : `
      <div style="margin: 18px 0 6px 0;">
        <a href="${escapeEmailHtml(appUrl)}" style="display: inline-block; background: #1B4332; color: #FFFFFF; text-decoration: none; font-weight: 600; font-size: 14px; padding: 11px 22px; border-radius: 999px;">
          Open ApexStudy AI →
        </a>
      </div>
    `;

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; color: #191C1A; background: #FAF8F2; border-radius: 14px; border: 1px solid #E1E0D6;">
      <div style="font-size: 13px; font-weight: 600; color: #1B4332; margin-bottom: 12px;">ApexStudy AI</div>
      ${paragraphsHtml}
      ${ctaHtml}
      <p style="margin: 18px 0 0 0; font-size: 12px; color: #6B726D;">
        Need help with your courses? Just reply directly to this email.
      </p>
    </div>
  `.trim();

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

  const subject = `Thank you for your ${params.rating}/5 review, ${firstName}!`;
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



