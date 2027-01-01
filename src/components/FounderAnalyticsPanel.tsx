import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  broadcastV2UpdateEmailApi,
  fetchFounderContactsApi,
  fetchFounderFeedbackApi,
  fetchFounderUsageDashboardApi,
  fetchV2BroadcastStatusApi,
  FounderContactsResponse,
  FounderFeedbackInbox,
  FounderFeedbackItem,
  FounderStudentContact,
  FounderUsageDashboard,
  sendFounderContactEmailsApi,
  sendFounderFeedbackFollowUpApi,
  V2BroadcastStatusResponse,
} from '../lib/api';
import { FounderPartnersManager } from './FounderPartnersManager';
import { FounderVideosManager } from './FounderVideosManager';

function escapeCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

function buildWaMeUrl(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return `https://wa.me/${digits}`;
}

interface FounderAnalyticsPanelProps {
  founderEmail: string;
}

function formatNgn(amount: number): string {
  return `₦${Math.round(amount).toLocaleString('en-NG')}`;
}

function formatUsd(amount: number): string {
  if (amount === 0) return '$0.00';
  if (amount < 0.01) return `$${amount.toFixed(4)}`;
  return `$${amount.toFixed(2)}`;
}

function formatTokens(count: number): string {
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(2)}M`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(1)}k`;
  return String(count);
}

function formatTimeShort(iso: string): string {
  try {
    return new Date(iso).toLocaleString('en-NG', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function FounderAnalyticsPanel({ founderEmail }: FounderAnalyticsPanelProps) {
  const [data, setData] = useState<FounderUsageDashboard | null>(null);
  const [feedbackInbox, setFeedbackInbox] = useState<FounderFeedbackInbox | null>(null);
  const [contactsData, setContactsData] = useState<FounderContactsResponse | null>(null);
  const [feedbackFilter, setFeedbackFilter] = useState<'all' | 'issues' | 'positive'>('all');
  const [contactsFilter, setContactsFilter] = useState<'missing_whatsapp' | 'whatsapp' | 'all'>('missing_whatsapp');
  const [contactsSearch, setContactsSearch] = useState('');
  const [selectedContactIds, setSelectedContactIds] = useState<Set<string>>(new Set());
  const [copiedNumbers, setCopiedNumbers] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Founder direct email outreach composer state
  const [emailComposerOpen, setEmailComposerOpen] = useState(false);
  const [emailRecipients, setEmailRecipients] = useState<
    Array<{ email: string; fullName: string; userId: string }>
  >([]);
  const [emailSubject, setEmailSubject] = useState('');
  const [emailMessage, setEmailMessage] = useState('');
  const [emailIncludeWhatsAppBtn, setEmailIncludeWhatsAppBtn] = useState(true);
  const [confirmingBatchSend, setConfirmingBatchSend] = useState(false);
  const [sendingOutreach, setSendingOutreach] = useState(false);
  const [outreachNotice, setOutreachNotice] = useState<string | null>(null);
  const [outreachError, setOutreachError] = useState<string | null>(null);
  const [emailedThisSession, setEmailedThisSession] = useState<Set<string>>(new Set());

  // Founder feedback follow-up composer state
  const [selectedFeedbackIds, setSelectedFeedbackIds] = useState<Set<string>>(new Set());
  const [fbComposerOpen, setFbComposerOpen] = useState(false);
  const [fbRecipients, setFbRecipients] = useState<
    Array<{ feedbackId: string; email: string; studentName: string; rating: number; isIssue: boolean }>
  >([]);
  const [fbSubject, setFbSubject] = useState('');
  const [fbMessage, setFbMessage] = useState('');
  const [fbIncludeWhatsAppBtn, setFbIncludeWhatsAppBtn] = useState(false);
  const [fbConfirmingBatch, setFbConfirmingBatch] = useState(false);
  const [fbSending, setFbSending] = useState(false);
  const [fbNotice, setFbNotice] = useState<string | null>(null);
  const [fbError, setFbError] = useState<string | null>(null);

  // All-users V2 Update & Review email broadcast state
  const [v2BroadcastStatus, setV2BroadcastStatus] = useState<V2BroadcastStatusResponse | null>(null);
  const [v2BroadcastConfirm, setV2BroadcastConfirm] = useState(false);
  const [v2BroadcastSending, setV2BroadcastSending] = useState(false);
  const [v2BroadcastNotice, setV2BroadcastNotice] = useState<string | null>(null);
  const [v2BroadcastError, setV2BroadcastError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [usageResult, feedbackResult, contactsResult, broadcastStatusResult] = await Promise.all([
        fetchFounderUsageDashboardApi(),
        fetchFounderFeedbackApi().catch(() => null),
        fetchFounderContactsApi().catch(() => null),
        fetchV2BroadcastStatusApi().catch(() => null),
      ]);
      setData(usageResult);
      if (feedbackResult) {
        setFeedbackInbox(feedbackResult);
      }
      if (contactsResult) {
        setContactsData(contactsResult);
      }
      if (broadcastStatusResult) {
        setV2BroadcastStatus(broadcastStatusResult);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load founder analytics.');
    } finally {
      setLoading(false);
    }
  }, []);

  const handleTriggerV2Broadcast = async (forceResend = false) => {
    if (!v2BroadcastConfirm) {
      setV2BroadcastConfirm(true);
      setV2BroadcastError(null);
      setV2BroadcastNotice(null);
      return;
    }
    setV2BroadcastSending(true);
    setV2BroadcastError(null);
    setV2BroadcastNotice(null);
    try {
      const res = await broadcastV2UpdateEmailApi({ forceResend });
      setV2BroadcastConfirm(false);
      setV2BroadcastNotice(res.message);
      const refreshed = await fetchV2BroadcastStatusApi().catch(() => null);
      if (refreshed) setV2BroadcastStatus(refreshed);
    } catch (err) {
      setV2BroadcastError(err instanceof Error ? err.message : 'Unable to send broadcast emails right now.');
    } finally {
      setV2BroadcastSending(false);
    }
  };

  const handleCopyWhatsAppNumbers = async () => {
    if (!contactsData) return;
    const numbers = contactsData.contacts
      .map((c) => c.whatsappPhone)
      .filter((p): p is string => Boolean(p));
    if (numbers.length === 0) return;
    try {
      await navigator.clipboard.writeText(numbers.join('\n'));
      setCopiedNumbers(true);
      window.setTimeout(() => setCopiedNumbers(false), 2200);
    } catch {
      // Clipboard blocked in current context
    }
  };

  const toggleContactSelection = (userId: string) => {
    setSelectedContactIds((prev) => {
      const next = new Set(prev);
      if (next.has(userId)) {
        next.delete(userId);
      } else if (next.size < 80) {
        next.add(userId);
      }
      return next;
    });
  };

  const toggleSelectAllVisible = (visible: FounderStudentContact[]) => {
    const selectable = visible.filter((c) => Boolean(c.email && c.email.includes('@')));
    const allVisibleSelected =
      selectable.length > 0 && selectable.every((c) => selectedContactIds.has(c.userId));

    setSelectedContactIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const c of selectable) next.delete(c.userId);
      } else {
        for (const c of selectable) {
          if (next.size >= 80) break;
          next.add(c.userId);
        }
      }
      return next;
    });
  };

  const clearSelectedContacts = () => {
    setSelectedContactIds(new Set());
  };

  const removeRecipientFromComposer = (userId: string) => {
    setEmailRecipients((prev) => prev.filter((r) => r.userId !== userId));
    setConfirmingBatchSend(false);
  };

  const openEmailComposerForContacts = (
    targets: FounderStudentContact[],
    mode: 'whatsapp_nudge' | 'single'
  ) => {
    const valid = targets
      .filter((c) => Boolean(c.email && c.email.includes('@')))
      .slice(0, 80)
      .map((c) => ({ email: c.email, fullName: c.fullName, userId: c.userId }));
    if (valid.length === 0) return;

    setEmailRecipients(valid);
    setOutreachNotice(null);
    setOutreachError(null);
    setConfirmingBatchSend(false);
    setEmailIncludeWhatsAppBtn(true);

    if (mode === 'whatsapp_nudge') {
      setEmailSubject('Quick invite: Join the ApexStudy AI WhatsApp study group');
      setEmailMessage(
        `Hi {{name}},\n\nThanks for joining ApexStudy AI! We noticed you haven't added your WhatsApp number or joined our student WhatsApp community yet.\n\nWe drop new university courses, past-question updates, exam prep tips, and quick support inside the group. Tap the button below to join in one tap—or add your WhatsApp number anytime under Settings → Profile so we can add you directly.\n\nHappy studying!\n— ApexStudy AI Team`
      );
    } else {
      setEmailSubject('Quick check-in from ApexStudy AI');
      setEmailMessage(
        `Hi {{name}},\n\nHope your semester studies are going smoothly! We noticed you haven't joined our ApexStudy AI WhatsApp study group yet—tap the button below to hop in for course drops, exam tips, and fast support.\n\nReply to this email anytime if you need help with a course.\n— ApexStudy AI Team`
      );
    }
    setEmailComposerOpen(true);
  };

  const handleSendOutreachEmail = async (e: FormEvent) => {
    e.preventDefault();
    setOutreachError(null);
    setOutreachNotice(null);
    if (emailRecipients.length === 0) {
      setOutreachError('No students with valid email addresses selected.');
      return;
    }
    if (emailRecipients.length > 1 && !confirmingBatchSend) {
      setConfirmingBatchSend(true);
      return;
    }

    setSendingOutreach(true);
    try {
      const res = await sendFounderContactEmailsApi({
        recipients: emailRecipients,
        subject: emailSubject.trim(),
        message: emailMessage.trim(),
        includeWhatsAppButton: emailIncludeWhatsAppBtn,
      });
      setConfirmingBatchSend(false);
      const sentEmailSet = new Set(res.sentEmails.map((em) => em.toLowerCase()));
      setEmailedThisSession((prev) => {
        const next = new Set(prev);
        for (const em of sentEmailSet) next.add(em);
        return next;
      });
      if (sentEmailSet.size > 0) {
        const sentUserIds = new Set(
          emailRecipients
            .filter((r) => sentEmailSet.has(r.email.toLowerCase()))
            .map((r) => r.userId)
        );
        setSelectedContactIds((prev) => {
          const next = new Set(prev);
          for (const id of sentUserIds) next.delete(id);
          return next;
        });
      }
      setOutreachNotice(
        res.failed > 0
          ? `Sent ${res.sent} of ${res.requested} emails (${res.failed} failed${
              res.errorDetail ? `: ${res.errorDetail}` : ''
            }).`
          : `Sent ${res.sent} email${res.sent === 1 ? '' : 's'} successfully from hello@apexstudyai.com.ng.`
      );
      if (res.sent > 0 && res.failed === 0) {
        setEmailComposerOpen(false);
      }
    } catch (err) {
      setOutreachError(err instanceof Error ? err.message : 'Unable to send email right now.');
    } finally {
      setSendingOutreach(false);
    }
  };

  const toggleFeedbackSelection = (feedbackId: string) => {
    setSelectedFeedbackIds((prev) => {
      const next = new Set(prev);
      if (next.has(feedbackId)) {
        next.delete(feedbackId);
      } else if (next.size < 80) {
        next.add(feedbackId);
      }
      return next;
    });
  };

  const toggleSelectAllVisibleFeedback = (visible: FounderFeedbackItem[]) => {
    const selectable = visible.filter((item) => Boolean(item.studentEmail && item.studentEmail.includes('@')));
    const allSelected =
      selectable.length > 0 && selectable.every((item) => selectedFeedbackIds.has(item.id));
    setSelectedFeedbackIds((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        for (const item of selectable) next.delete(item.id);
      } else {
        for (const item of selectable) {
          if (next.size >= 80) break;
          next.add(item.id);
        }
      }
      return next;
    });
  };

  const openFeedbackFollowUpComposer = (items: FounderFeedbackItem[]) => {
    const valid = items
      .filter((item) => Boolean(item.studentEmail && item.studentEmail.includes('@')))
      .slice(0, 80)
      .map((item) => ({
        feedbackId: item.id,
        email: item.studentEmail,
        studentName: item.studentName,
        rating: item.rating,
        isIssue: item.rating <= 3 || item.tags.includes('Found a bug'),
      }));

    if (valid.length === 0) return;

    const issueCount = valid.filter((r) => r.isIssue).length;
    const isIssueFocused = issueCount > 0;

    if (valid.length === 1) {
      const single = items.find((i) => i.id === valid[0].feedbackId);
      const tagSummary =
        single && single.tags.length > 0 ? ` (${single.tags.slice(0, 2).join(', ')})` : '';
      const courseSummary = single?.courseTitle ? ` while studying ${single.courseTitle}` : '';
      if (valid[0].isIssue) {
        setFbSubject('Thanks for your honest review — what should we fix first?');
        setFbMessage(
          `Hi {{name}},\n\nThank you for sharing your honest review (${valid[0].rating}/5${tagSummary}) on ApexStudy AI${courseSummary}. I saw your feedback and I'm really sorry it wasn't a smooth experience yet.\n\nCould you reply and tell me what didn't work well for you, or the #1 thing you think we should change or fix first? I read every reply personally and want to make this genuinely helpful for your exams.\n\n— Isaac, Founder of ApexStudy AI`
        );
      } else {
        setFbSubject('Thank you for your review of ApexStudy AI!');
        setFbMessage(
          `Hi {{name}},\n\nThank you so much for your ${valid[0].rating}/5 review on ApexStudy AI${courseSummary}! Hearing how it's helping your studies makes our day.\n\nIs there any course, past-question pack, or feature you'd love us to add next? Hit Reply anytime—and if a coursemate is prepping for exams, feel free to share apexstudyai.com.ng with them.\n\n— Isaac, Founder of ApexStudy AI`
        );
      }
    } else if (isIssueFocused) {
      setFbSubject('Quick follow-up on your ApexStudy AI review — how can we improve?');
      setFbMessage(
        `Hi {{name}},\n\nThank you for taking a moment to review ApexStudy AI recently. We noticed you gave us a lower rating or flagged an issue, and we genuinely want to fix what got in your way.\n\nCould you reply with one quick sentence on what frustrated you most or what you think we should change first? Every single reply goes straight to me and shapes our next update.\n\n— Isaac, Founder of ApexStudy AI`
      );
    } else {
      setFbSubject('Thank you for loving ApexStudy AI — what should we build next?');
      setFbMessage(
        `Hi {{name}},\n\nThank you so much for your kind review on ApexStudy AI! We're really glad it's helping you prepare for your university courses and exams.\n\nHit Reply anytime if there's a course or study feature you'd love us to add next—and feel free to share apexstudyai.com.ng with a coursemate!\n\n— Isaac, Founder of ApexStudy AI`
      );
    }

    setFbRecipients(valid);
    setFbIncludeWhatsAppBtn(false);
    setFbConfirmingBatch(false);
    setFbNotice(null);
    setFbError(null);
    setFbComposerOpen(true);
  };

  const handleSendFeedbackFollowUp = async (e: FormEvent) => {
    e.preventDefault();
    setFbError(null);
    setFbNotice(null);
    if (fbRecipients.length === 0) {
      setFbError('No reviewers with valid email addresses selected.');
      return;
    }
    if (fbRecipients.length > 1 && !fbConfirmingBatch) {
      setFbConfirmingBatch(true);
      return;
    }

    setFbSending(true);
    try {
      const res = await sendFounderFeedbackFollowUpApi({
        recipients: fbRecipients.map((r) => ({
          feedbackId: r.feedbackId,
          email: r.email,
          studentName: r.studentName,
        })),
        subject: fbSubject.trim(),
        message: fbMessage.trim(),
        includeWhatsAppButton: fbIncludeWhatsAppBtn,
      });
      setFbConfirmingBatch(false);
      const sentFbIdSet = new Set(res.sentFeedbackIds);
      if (sentFbIdSet.size > 0) {
        setFeedbackInbox((prev) =>
          prev
            ? {
                ...prev,
                items: prev.items.map((item) =>
                  sentFbIdSet.has(item.id)
                    ? { ...item, founderFollowUpSentAt: res.sentAt }
                    : item
                ),
              }
            : prev
        );
        setSelectedFeedbackIds((prev) => {
          const next = new Set(prev);
          for (const id of sentFbIdSet) next.delete(id);
          return next;
        });
      }
      setFbNotice(
        res.failed > 0
          ? `Sent ${res.sent} of ${res.requested} follow-up emails (${res.failed} failed${
              res.errorDetail ? `: ${res.errorDetail}` : ''
            }).`
          : `Sent ${res.sent} follow-up email${res.sent === 1 ? '' : 's'} from hello@apexstudyai.com.ng.`
      );
      if (res.sent > 0 && res.failed === 0) {
        setFbComposerOpen(false);
      }
    } catch (err) {
      setFbError(err instanceof Error ? err.message : 'Unable to send follow-up email right now.');
    } finally {
      setFbSending(false);
    }
  };

  const handleExportContactsCsv = () => {
    if (!contactsData) return;
    const rows =
      contactsFilter === 'whatsapp'
        ? contactsData.contacts.filter((c) => Boolean(c.whatsappPhone))
        : contactsFilter === 'missing_whatsapp'
          ? contactsData.contacts.filter((c) => !c.whatsappPhone)
          : contactsData.contacts;
    const header = [
      'Full Name',
      'Email',
      'WhatsApp Phone',
      'Joined Group Link',
      'Institution',
      'Level',
      'Plan',
      'Daily Reminder',
      'Reminder Time',
      'Welcome Email Sent',
      'Signed Up',
    ];
    const lines = [
      header.map(escapeCsvCell).join(','),
      ...rows.map((c) =>
        [
          c.fullName,
          c.email,
          c.whatsappPhone || '',
          c.joinedWhatsApp ? 'Yes' : 'No',
          c.institution,
          c.studyLevel,
          c.planId.toUpperCase(),
          c.studyReminderEnabled ? 'On' : 'Off',
          c.studyReminderEnabled && c.studyReminderTime ? c.studyReminderTime : '',
          c.welcomeEmailSentAt ? 'Yes' : 'No',
          c.createdAt,
        ]
          .map((v) => escapeCsvCell(String(v)))
          .join(',')
      ),
    ];
    const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `apexstudy-student-contacts-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const freeCreds = data?.routing.credentials.filter((c) => c.pool === 'free') || [];
  const paidCreds = data?.routing.credentials.filter((c) => c.pool === 'paid') || [];
  const freeReady = freeCreds.filter((c) => c.health === 'AVAILABLE').length;
  const paidReady = paidCreds.filter((c) => c.health === 'AVAILABLE').length;

  return (
    <section
      id="founder-analytics"
      className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-primary/30 dark:border-dark-primary/30 p-4 md:p-6 flex flex-col gap-5"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <span className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-light-primary/10 dark:bg-dark-primary/15 text-light-primary dark:text-dark-primary shrink-0">
            <span className="material-symbols-outlined text-[21px]" aria-hidden="true">
              monitoring
            </span>
          </span>
          <div className="flex flex-col gap-0.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                Founder Analytics &amp; Key Health
              </h2>
              <span className="inline-flex items-center rounded-sm bg-light-primary/10 dark:bg-dark-primary/15 text-light-primary dark:text-dark-primary px-2 py-0.5 font-label text-label-sm">
                Private · Founder only
              </span>
            </div>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
              Verified for {founderEmail}
              {data ? ` · ${data.dataSource === 'supabase_30d' ? '30-day database ledger' : 'Live server session'}` : ''}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void loadDashboard()}
          disabled={loading}
          className="w-full sm:w-auto min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-4 py-1.5 font-label text-label-md hover:bg-light-surface-container transition-colors disabled:opacity-60 shrink-0"
        >
          <span
            className={`material-symbols-outlined text-[18px] ${loading ? 'animate-spin' : ''}`}
            aria-hidden="true"
          >
            refresh
          </span>
          <span>{loading ? 'Refreshing…' : 'Refresh'}</span>
        </button>
      </div>

      {error && (
        <div className="rounded-DEFAULT bg-light-error-container/70 text-light-on-error-container px-4 py-3 font-body text-body-sm flex items-start gap-2.5">
          <span className="material-symbols-outlined text-[18px] mt-0.5 shrink-0" aria-hidden="true">
            error
          </span>
          <span>{error}</span>
        </div>
      )}

      {loading && !data && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-24 rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container animate-pulse"
            />
          ))}
        </div>
      )}

      {data && (
        <>
          {/* Setup reminder if GROQ_PAID_API_KEY isn't added yet */}
          {data.routing.paidRoutingMode !== 'isolated_paid_pool' && (
            <div className="rounded-DEFAULT border border-amber-500/40 bg-amber-50/80 dark:bg-amber-950/30 px-4 py-3 flex items-start gap-2.5">
              <span
                className="material-symbols-outlined text-[19px] text-amber-700 dark:text-amber-300 mt-0.5 shrink-0"
                aria-hidden="true"
              >
                info
              </span>
              <div className="flex flex-col gap-0.5 font-body text-body-sm text-amber-950 dark:text-amber-100">
                <strong className="font-label text-label-md">
                  Dedicated Paid Groq Key not added yet
                </strong>
                <span>
                  Add <code className="font-mono text-xs px-1 py-0.5 rounded bg-black/5 dark:bg-white/10">GROQ_PAID_API_KEY</code> in Secrets so Pro &amp; Plus users automatically move to your isolated Developer-tier Groq pool. Free users remain locked out of paid keys and Gemini credits.
                </span>
              </div>
            </div>
          )}

          {/* 4 KPI Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container p-3.5 flex flex-col gap-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  30d Paystack Revenue
                </span>
                <span
                  className={`font-label text-[11px] px-1.5 py-0.5 rounded-sm ${
                    data.routing.paystackMode === 'live'
                      ? 'bg-emerald-600/15 text-emerald-700 dark:text-emerald-300'
                      : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                  }`}
                >
                  {data.routing.paystackMode === 'live'
                    ? 'Live'
                    : data.routing.paystackMode === 'test'
                      ? 'Test'
                      : 'Off'}
                </span>
              </div>
              <span className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                {formatNgn(data.business30d.revenue30dNgn)}
              </span>
              <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {data.business30d.successfulPayments30d} paid checkout
                {data.business30d.successfulPayments30d === 1 ? '' : 's'}
              </span>
            </div>

            <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container p-3.5 flex flex-col gap-1">
              <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                30d Est. AI Spend
              </span>
              <span className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                {formatNgn(data.business30d.aiSpend30dNgn)}
              </span>
              <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {formatUsd(data.business30d.aiSpend30dUsd)} · {data.usage30d.totalRequests} reqs ·{' '}
                {formatTokens(data.usage30d.totalTokens)} tok
              </span>
            </div>

            <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container p-3.5 flex flex-col gap-1">
              <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Est. 30d Net Margin
              </span>
              <span
                className={`font-headline text-headline-sm ${
                  data.business30d.netMarginNgn >= 0
                    ? 'text-light-primary dark:text-dark-primary'
                    : 'text-light-error dark:text-dark-error'
                }`}
              >
                {formatNgn(data.business30d.netMarginNgn)}
              </span>
              <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {data.business30d.netMarginPct !== null
                  ? `${data.business30d.netMarginPct}% gross margin`
                  : 'Revenue minus AI API cost'}
              </span>
            </div>

            <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container p-3.5 flex flex-col gap-1">
              <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Active Accounts
              </span>
              <span className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                {data.business30d.totalUsers.toLocaleString('en-NG')}
              </span>
              <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Pro: {data.business30d.activeSubscribers.pro} · Plus:{' '}
                {data.business30d.activeSubscribers.plus}
              </span>
            </div>
          </div>

          {/* Isolated Key Pool & Fallback Routing Status */}
          <div className="flex flex-col gap-3">
            <h3 className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
              Key Pool Isolation &amp; Safety Net
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant p-3.5 flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                    Free Groq Pool
                  </span>
                  <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {freeReady}/{data.routing.freeGroqKeyCount} ready
                  </span>
                </div>
                <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Free students + Whisper mic · Never touches Paid Cerebras or Gemini
                </span>
              </div>

              <div className="rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant p-3.5 flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                    {data.routing.cerebrasConfigured ? 'Paid Cerebras Engine' : 'Paid Engine (Cerebras / Groq)'}
                  </span>
                  <span
                    className={`font-label text-label-sm ${
                      data.routing.cerebrasConfigured || data.routing.paidGroqKeyCount > 0
                        ? 'text-emerald-700 dark:text-emerald-300'
                        : 'text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {data.routing.cerebrasConfigured
                      ? `${data.routing.cerebrasKeyCount || 1} key active`
                      : data.routing.paidGroqKeyCount > 0
                        ? `${paidReady}/${data.routing.paidGroqKeyCount} ready`
                        : 'Not configured'}
                  </span>
                </div>
                <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {data.routing.cerebrasConfigured
                    ? `Pro & Plus: ${data.routing.cerebrasModels?.primary || 'gpt-oss-120b'} → auto-overflow ${data.routing.cerebrasModels?.overflow || 'qwen-3.8-27b'}`
                    : data.routing.paidRoutingMode === 'isolated_paid_pool'
                      ? 'Pro & Plus route straight to Paid Groq (isolated)'
                      : 'Add CEREBRAS_API_KEY in Vercel / Secrets to activate'}
                </span>
              </div>

              <div className="rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant p-3.5 flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                    Gemini Safety Net
                  </span>
                  <span
                    className={`font-label text-label-sm ${
                      data.routing.geminiConfigured
                        ? 'text-emerald-700 dark:text-emerald-300'
                        : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                    }`}
                  >
                    {data.routing.geminiConfigured ? 'Armed' : 'Not set'}
                  </span>
                </div>
                <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Locked strictly to Pro &amp; Plus fallback only
                </span>
              </div>
            </div>

            {/* Individual Credential Statuses (zero secrets, IDs only) */}
            {data.routing.credentials.length > 0 && (
              <div className="rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant divide-y divide-light-outline-variant/60 dark:divide-dark-outline-variant/60 overflow-hidden">
                {data.routing.credentials.map((cred) => (
                  <div
                    key={cred.id}
                    className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-body-sm"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`font-label text-[11px] uppercase px-1.5 py-0.5 rounded-sm ${
                          cred.pool === 'paid'
                            ? 'bg-light-primary/15 text-light-primary dark:bg-dark-primary/20 dark:text-dark-primary'
                            : 'bg-light-surface-container-high dark:bg-dark-surface-container-high text-light-on-surface-variant dark:text-dark-on-surface-variant'
                        }`}
                      >
                        {cred.pool}
                      </span>
                      <span className="font-mono text-xs text-light-on-surface dark:text-dark-on-surface truncate">
                        {cred.id}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {cred.lastErrorCode && cred.health !== 'AVAILABLE' && (
                        <span className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          {cred.lastErrorCode}
                        </span>
                      )}
                      <span
                        className={`font-label text-[11px] px-2 py-0.5 rounded-sm ${
                          cred.health === 'AVAILABLE'
                            ? 'bg-emerald-600/15 text-emerald-700 dark:text-emerald-300'
                            : cred.health === 'COOLDOWN'
                              ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                              : 'bg-light-error-container text-light-on-error-container'
                        }`}
                      >
                        {cred.health}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Usage Breakdown: By Plan & By Provider */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant p-3.5 flex flex-col gap-2.5">
              <h3 className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Spend by Plan (30d)
              </h3>
              <div className="flex flex-col divide-y divide-light-outline-variant/60 dark:divide-dark-outline-variant/60">
                {(['free', 'pro', 'plus'] as const).map((planKey) => {
                  const bucket = data.usage30d.byPlan[planKey];
                  return (
                    <div
                      key={planKey}
                      className="py-2 flex items-center justify-between gap-2 font-body text-body-sm"
                    >
                      <div className="flex flex-col">
                        <span className="font-label text-label-md capitalize text-light-on-surface dark:text-dark-on-surface">
                          {planKey}
                        </span>
                        <span className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          {bucket.requests} reqs · {formatTokens(bucket.tokens)} tokens
                        </span>
                      </div>
                      <div className="text-right">
                        <div className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                          {formatNgn(bucket.estimatedCostNgn)}
                        </div>
                        <div className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          {formatUsd(bucket.estimatedCostUsd)}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant p-3.5 flex flex-col gap-2.5">
              <h3 className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Spend by Provider (30d)
              </h3>
              {Object.keys(data.usage30d.byProvider).length === 0 ? (
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant py-2">
                  No AI requests recorded yet in this window.
                </p>
              ) : (
                <div className="flex flex-col divide-y divide-light-outline-variant/60 dark:divide-dark-outline-variant/60">
                  {Object.entries(data.usage30d.byProvider).map(([providerName, bucket]) => (
                    <div
                      key={providerName}
                      className="py-2 flex items-center justify-between gap-2 font-body text-body-sm"
                    >
                      <div className="flex flex-col">
                        <span className="font-label text-label-md uppercase text-light-on-surface dark:text-dark-on-surface">
                          {providerName}
                        </span>
                        <span className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          {bucket.requests} reqs · {formatTokens(bucket.tokens)} tokens
                        </span>
                      </div>
                      <div className="text-right">
                        <div className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                          {formatNgn(bucket.estimatedCostNgn)}
                        </div>
                        <div className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          {formatUsd(bucket.estimatedCostUsd)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Recent AI Calls */}
          <div className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                Recent AI Calls
              </h3>
              <span className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Latest {Math.min(15, data.recentRecords.length)}
              </span>
            </div>

            {data.recentRecords.length === 0 ? (
              <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container p-4 text-center font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                No recent AI requests logged yet. Send a tutor message or generate a quiz to see live token and cost telemetry here.
              </div>
            ) : (
              <div className="rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[560px]">
                  <thead>
                    <tr className="border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container font-label text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      <th className="py-2 px-3 font-medium">Time</th>
                      <th className="py-2 px-3 font-medium">Plan</th>
                      <th className="py-2 px-3 font-medium">Action</th>
                      <th className="py-2 px-3 font-medium">Engine</th>
                      <th className="py-2 px-3 font-medium text-right">Tokens</th>
                      <th className="py-2 px-3 font-medium text-right">Est. Cost</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-light-outline-variant/60 dark:divide-dark-outline-variant/60 font-body text-xs">
                    {data.recentRecords.slice(0, 15).map((rec, idx) => (
                      <tr
                        key={`${rec.timestamp}-${idx}`}
                        className="text-light-on-surface dark:text-dark-on-surface"
                      >
                        <td className="py-2 px-3 whitespace-nowrap text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          {formatTimeShort(rec.timestamp)}
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          <span className="font-label uppercase text-[11px] px-1.5 py-0.5 rounded-sm bg-light-surface-container dark:bg-dark-surface-container">
                            {rec.planId}
                          </span>
                        </td>
                        <td className="py-2 px-3 font-mono text-[11px] max-w-[160px] truncate">
                          {rec.endpointTag}
                        </td>
                        <td className="py-2 px-3 max-w-[180px] truncate">
                          <span className="uppercase font-label text-[11px] mr-1">
                            {rec.provider}
                          </span>
                          <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                            {rec.model.split('/').pop() || rec.model}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-right whitespace-nowrap tabular-nums">
                          {formatTokens(rec.totalTokens)}
                        </td>
                        <td className="py-2 px-3 text-right whitespace-nowrap tabular-nums">
                          {formatUsd(rec.estimatedCostUsd)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Student Feedback Inbox */}
          {feedbackInbox && (() => {
            const filtered = feedbackInbox.items.filter((item) => {
              if (feedbackFilter === 'issues') {
                return item.rating <= 3 || item.tags.includes('Found a bug');
              }
              if (feedbackFilter === 'positive') {
                return item.rating >= 4 && !item.tags.includes('Found a bug');
              }
              return true;
            });
            const displayedReviews = filtered.slice(0, 30);
            const selectableReviews = displayedReviews.filter((item) =>
              Boolean(item.studentEmail && item.studentEmail.includes('@'))
            );
            const allReviewsSelected =
              selectableReviews.length > 0 &&
              selectableReviews.every((item) => selectedFeedbackIds.has(item.id));
            const selectedReviews = feedbackInbox.items.filter(
              (item) =>
                selectedFeedbackIds.has(item.id) &&
                Boolean(item.studentEmail && item.studentEmail.includes('@'))
            );

            return (
            <div className="flex flex-col gap-3 pt-2 border-t border-light-outline-variant/70 dark:border-dark-outline-variant/70">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
                <div className="flex flex-col gap-0.5 min-w-0">
                  <h3 className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                    Student Feedback Inbox
                  </h3>
                  <p className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {feedbackInbox.summary.totalCount} response
                    {feedbackInbox.summary.totalCount === 1 ? '' : 's'}
                    {feedbackInbox.summary.averageRating !== null
                      ? ` · Avg ${feedbackInbox.summary.averageRating}/5`
                      : ''}
                    {` · ${feedbackInbox.summary.issueCount} bug / low-rating`}
                    {' · '}
                    {feedbackInbox.resendConfigured
                      ? `Auto-follow-up & alerts active (${feedbackInbox.feedbackToEmail})`
                      : 'Add RESEND_API_KEY in Secrets to email alerts'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="w-full sm:w-auto overflow-x-auto pb-0.5">
                    <div className="inline-flex items-center gap-1 p-1 rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container min-w-max">
                      {(
                        [
                          { id: 'all', label: `All (${feedbackInbox.items.length})` },
                          { id: 'issues', label: `Bugs & 1–3★ (${feedbackInbox.summary.issueCount})` },
                          {
                            id: 'positive',
                            label: `4–5★ (${Math.max(0, feedbackInbox.items.length - feedbackInbox.summary.issueCount)})`,
                          },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setFeedbackFilter(tab.id)}
                          className={`px-2.5 py-1.5 rounded-sm font-label text-xs transition-colors whitespace-nowrap ${
                            feedbackFilter === tab.id
                              ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container-low text-light-on-surface dark:text-dark-on-surface shadow-xs'
                              : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={selectedReviews.length === 0}
                    onClick={() => openFeedbackFollowUpComposer(selectedReviews)}
                    className="w-full sm:w-auto min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-4 py-1.5 font-label text-xs hover:opacity-95 transition-opacity disabled:opacity-45 whitespace-nowrap"
                  >
                    <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                      reply
                    </span>
                    <span>
                      {selectedReviews.length > 0
                        ? `Follow up selected (${selectedReviews.length})`
                        : 'Select reviews to follow up'}
                    </span>
                  </button>
                </div>
              </div>

              {selectableReviews.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-DEFAULT bg-light-surface-container-low/80 dark:bg-dark-surface-container/80 px-3 py-2 text-xs">
                  <label className="inline-flex items-center gap-2.5 cursor-pointer select-none font-label text-light-on-surface dark:text-dark-on-surface">
                    <input
                      type="checkbox"
                      checked={allReviewsSelected}
                      onChange={() => toggleSelectAllVisibleFeedback(selectableReviews)}
                      className="h-4 w-4 rounded accent-[#2E5C45] cursor-pointer"
                    />
                    <span>
                      {allReviewsSelected
                        ? `Unselect visible (${selectableReviews.length})`
                        : `Select all visible (${selectableReviews.length})`}
                    </span>
                  </label>
                  <div className="flex items-center gap-3 text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    <span>
                      {selectedReviews.length > 0
                        ? `${selectedReviews.length} selected`
                        : 'Auto follow-up sends on submission · Tick reviews for a personal follow-up'}
                    </span>
                    {selectedReviews.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedFeedbackIds(new Set())}
                        className="font-label text-light-primary dark:text-dark-primary hover:underline"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
              )}

              {fbNotice && (
                <p role="status" className="font-body text-xs text-light-primary dark:text-dark-primary">
                  {fbNotice}
                </p>
              )}
              {fbError && (
                <p role="alert" className="font-body text-xs text-light-error dark:text-dark-error">
                  {fbError}
                </p>
              )}

              {/* Inline Responsive Feedback Follow-Up Composer */}
              {fbComposerOpen && (
                <form
                  onSubmit={(e) => void handleSendFeedbackFollowUp(e)}
                  className="rounded-DEFAULT border border-light-primary/35 dark:border-dark-primary/40 bg-light-surface-container-low dark:bg-dark-surface-container p-3.5 sm:p-4 flex flex-col gap-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                        Follow up with{' '}
                        {fbRecipients.length === 1
                          ? fbRecipients[0].studentName
                          : `${fbRecipients.length} selected reviewer${fbRecipients.length === 1 ? '' : 's'}`}
                      </span>
                      <span className="font-body text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        Sent individually from hello@apexstudyai.com.ng (replies go to {founderEmail}). Use{' '}
                        <code className="font-mono">{'{{name}}'}</code> for each student&apos;s first name.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setFbComposerOpen(false);
                        setFbConfirmingBatch(false);
                      }}
                      className="text-light-on-surface-variant hover:text-light-on-surface p-1.5 rounded-full shrink-0"
                      aria-label="Close feedback follow-up composer"
                    >
                      <span className="material-symbols-outlined text-[18px]">close</span>
                    </button>
                  </div>

                  {/* Removable Reviewer Chips */}
                  <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto rounded-DEFAULT border border-light-outline-variant/70 dark:border-dark-outline-variant/70 bg-light-surface dark:bg-dark-surface-container-low p-2">
                    {fbRecipients.length === 0 ? (
                      <span className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant px-1">
                        No reviewers left — tick reviews below to add them.
                      </span>
                    ) : (
                      fbRecipients.map((r) => (
                        <span
                          key={r.feedbackId}
                          className="inline-flex items-center gap-1 max-w-full rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high px-2.5 py-1 text-[11px] font-body text-light-on-surface dark:text-dark-on-surface"
                        >
                          <span className="truncate max-w-[190px] sm:max-w-[240px]">
                            {r.rating}★ · {r.studentName} ({r.email})
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setFbRecipients((prev) =>
                                prev.filter((item) => item.feedbackId !== r.feedbackId)
                              );
                              setFbConfirmingBatch(false);
                            }}
                            aria-label={`Remove ${r.studentName}`}
                            className="inline-flex items-center justify-center rounded-full hover:bg-black/10 dark:hover:bg-white/10 p-0.5 shrink-0"
                          >
                            <span className="material-symbols-outlined text-[13px]">close</span>
                          </button>
                        </span>
                      ))
                    )}
                  </div>

                  <label className="flex flex-col gap-1">
                    <span className="font-label text-xs text-light-on-surface dark:text-dark-on-surface">
                      Subject
                    </span>
                    <input
                      type="text"
                      required
                      maxLength={140}
                      value={fbSubject}
                      onChange={(e) => {
                        setFbSubject(e.target.value);
                        setFbConfirmingBatch(false);
                      }}
                      className="min-h-[42px] rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-3 py-1.5 font-body text-sm sm:text-xs text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:outline-none"
                    />
                  </label>

                  <label className="flex flex-col gap-1">
                    <span className="font-label text-xs text-light-on-surface dark:text-dark-on-surface">
                      Follow-up message
                    </span>
                    <textarea
                      required
                      rows={5}
                      maxLength={3000}
                      value={fbMessage}
                      onChange={(e) => {
                        setFbMessage(e.target.value);
                        setFbConfirmingBatch(false);
                      }}
                      className="rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-3 py-2 font-body text-sm sm:text-xs leading-relaxed text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:outline-none"
                    />
                  </label>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                    <label className="flex items-start sm:items-center gap-2 cursor-pointer select-none font-body text-xs text-light-on-surface dark:text-dark-on-surface">
                      <input
                        type="checkbox"
                        checked={fbIncludeWhatsAppBtn}
                        onChange={(e) => setFbIncludeWhatsAppBtn(e.target.checked)}
                        className="h-4 w-4 mt-0.5 sm:mt-0 rounded accent-[#2E5C45] shrink-0"
                      />
                      <span>Include &ldquo;Join ApexStudy AI WhatsApp Group&rdquo; button</span>
                    </label>

                    <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2 sm:justify-end">
                      {fbConfirmingBatch && (
                        <button
                          type="button"
                          disabled={fbSending}
                          onClick={() => setFbConfirmingBatch(false)}
                          className="min-h-[40px] rounded-full border border-light-outline-variant px-4 py-1.5 font-label text-xs text-light-on-surface dark:text-dark-on-surface"
                        >
                          Back
                        </button>
                      )}
                      <button
                        type="submit"
                        disabled={fbSending || fbRecipients.length === 0}
                        className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-1.5 font-label text-xs hover:opacity-95 disabled:opacity-50 whitespace-nowrap"
                      >
                        <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                          send
                        </span>
                        <span>
                          {fbSending
                            ? `Sending (${fbRecipients.length})…`
                            : fbConfirmingBatch
                              ? `Confirm send to ${fbRecipients.length} reviewers`
                              : fbRecipients.length > 1
                                ? `Review & send (${fbRecipients.length})`
                                : 'Send follow-up'}
                        </span>
                      </button>
                    </div>
                  </div>
                </form>
              )}

              {displayedReviews.length === 0 ? (
                <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container p-4 text-center font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  No student feedback matches this filter yet.
                </div>
              ) : (
                <div className="rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant divide-y divide-light-outline-variant/60 dark:divide-dark-outline-variant/60 overflow-hidden">
                  {displayedReviews.map((item) => {
                    const hasEmail = Boolean(item.studentEmail && item.studentEmail.includes('@'));
                    const isSelected = selectedFeedbackIds.has(item.id);
                    const isIssue = item.rating <= 3 || item.tags.includes('Found a bug');
                    return (
                      <article
                        key={item.id}
                        className={`p-3.5 flex items-start gap-3 transition-colors ${
                          isSelected ? 'bg-light-primary/8 dark:bg-dark-primary/12' : ''
                        }`}
                      >
                        <input
                          type="checkbox"
                          disabled={!hasEmail}
                          checked={isSelected}
                          onChange={() => toggleFeedbackSelection(item.id)}
                          aria-label={`Select review by ${item.studentName}`}
                          className="mt-1 h-4 w-4 sm:h-4 sm:w-4 rounded accent-[#2E5C45] shrink-0 cursor-pointer disabled:opacity-35"
                        />

                        <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                            <div className="flex flex-wrap items-center gap-1.5 text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                              <span
                                className={`font-label text-label-md tabular-nums ${
                                  isIssue
                                    ? 'text-light-error dark:text-dark-error'
                                    : 'text-[#C87D32] dark:text-[#E59B4C]'
                                }`}
                              >
                                {'★'.repeat(item.rating)}
                                {'☆'.repeat(Math.max(0, 5 - item.rating))} {item.rating}/5
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="font-label text-light-on-surface dark:text-dark-on-surface">
                                {item.studentName}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="uppercase">{item.planId}</span>
                              {item.courseTitle && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="truncate max-w-[180px]">{item.courseTitle}</span>
                                </>
                              )}
                            </div>
                            <span className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap">
                              {formatTimeShort(item.createdAt)} · {item.deviceType}
                            </span>
                          </div>

                          {item.tags.length > 0 && (
                            <p className="font-label text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                              {item.tags.join(' · ')}
                            </p>
                          )}

                          {item.comment && (
                            <p className="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface text-pretty">
                              {item.comment}
                            </p>
                          )}

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                            <div className="flex flex-wrap items-center gap-2 min-w-0">
                              {hasEmail && (
                                <span className="font-body text-light-on-surface-variant dark:text-dark-on-surface-variant truncate max-w-[220px]">
                                  {item.studentEmail}
                                </span>
                              )}
                              {item.founderFollowUpSentAt && (
                                <span className="inline-flex items-center gap-1 rounded-sm bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 px-2 py-0.5 font-label text-[11px]">
                                  Followed up
                                </span>
                              )}
                              {item.autoFollowUpSentAt && (
                                <span className="inline-flex items-center gap-1 rounded-sm bg-light-surface-container-high dark:bg-dark-surface-container-high text-light-on-surface-variant dark:text-dark-on-surface-variant px-2 py-0.5 font-label text-[11px]">
                                  Auto-replied
                                </span>
                              )}
                            </div>

                            {hasEmail && (
                              <button
                                type="button"
                                onClick={() => openFeedbackFollowUpComposer([item])}
                                className="min-h-[32px] inline-flex items-center gap-1 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container px-3 py-1 font-label text-xs text-light-primary dark:text-dark-primary hover:bg-light-surface-container transition-colors whitespace-nowrap shrink-0"
                              >
                                <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                                  reply
                                </span>
                                <span>{item.founderFollowUpSentAt ? 'Follow up again' : 'Follow up'}</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
            );
          })()}

          {/* One-Click Update & Review Request Email Broadcast to ALL Registered Users */}
          <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-black p-4 sm:p-5 flex flex-col gap-3">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="flex flex-col gap-1 min-w-0">
                <span className="font-mono text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                  All-User Announcement &amp; Review Ask
                </span>
                <h3 className="font-headline text-base font-bold text-black dark:text-white">
                  Email all users about the new update &amp; ask for their review
                </h3>
                <p className="font-body text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed max-w-2xl">
                  Sends an individualized pure white &amp; black email from{' '}
                  <span className="font-mono">hello@apexstudyai.com.ng</span> announcing the new update (Top 3 Free Pro, full school rankings, guided tour, level-matched courses) and inviting each student to reply or leave a review in Settings. Replies go straight to{' '}
                  <span className="font-mono">{founderEmail}</span>.
                </p>
                {v2BroadcastStatus && (
                  <p className="font-mono text-xs text-zinc-700 dark:text-zinc-300 pt-1 tabular-nums">
                    {v2BroadcastStatus.totalUsersWithEmail} registered emails · {v2BroadcastStatus.alreadySentCount} already emailed ·{' '}
                    <strong>{v2BroadcastStatus.remainingCount} remaining</strong>
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {v2BroadcastConfirm ? (
                  <>
                    <button
                      type="button"
                      disabled={v2BroadcastSending}
                      onClick={() => void handleTriggerV2Broadcast(false)}
                      className="min-h-[42px] px-4 py-2 rounded-full bg-black text-white dark:bg-white dark:text-black font-label text-xs font-semibold hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
                    >
                      {v2BroadcastSending
                        ? 'Sending...'
                        : `Confirm Send (${v2BroadcastStatus?.remainingCount ?? 'All'})`}
                    </button>
                    <button
                      type="button"
                      disabled={v2BroadcastSending}
                      onClick={() => setV2BroadcastConfirm(false)}
                      className="min-h-[42px] px-3.5 py-2 rounded-full border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 font-label text-xs hover:bg-zinc-100 dark:hover:bg-zinc-900"
                    >
                      Cancel
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={
                      v2BroadcastSending ||
                      (v2BroadcastStatus !== null && !v2BroadcastStatus.resendConfigured)
                    }
                    onClick={() => void handleTriggerV2Broadcast(false)}
                    className="min-h-[42px] px-4 py-2 rounded-full bg-black text-white dark:bg-white dark:text-black font-label text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 disabled:opacity-45 whitespace-nowrap"
                  >
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                      send
                    </span>
                    <span>
                      {v2BroadcastStatus && v2BroadcastStatus.remainingCount === 0
                        ? 'All Users Already Emailed'
                        : 'Send Update & Review Email'}
                    </span>
                  </button>
                )}
              </div>
            </div>

            {v2BroadcastStatus && !v2BroadcastStatus.resendConfigured && (
              <p className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/70 px-3 py-2 font-body text-xs text-zinc-600 dark:text-zinc-400">
                Email sending is paused in preview because <code className="font-mono text-[11px]">RESEND_API_KEY</code> is not set here. Once deployed on Vercel with your Resend key, this button activates automatically and emails every student who has not received the update yet.
              </p>
            )}

            {v2BroadcastNotice && (
              <p role="status" className="font-body text-xs text-emerald-700 dark:text-emerald-400">
                {v2BroadcastNotice}
              </p>
            )}
            {v2BroadcastError && (
              <p role="alert" className="font-body text-xs text-light-error dark:text-dark-error">
                {v2BroadcastError}
              </p>
            )}
          </div>

          {/* Student Contacts & WhatsApp Opt-ins */}
          {contactsData && (() => {
            const missingWhatsAppContacts = contactsData.contacts.filter((c) => !c.whatsappPhone);
            const withWhatsAppContacts = contactsData.contacts.filter((c) => Boolean(c.whatsappPhone));
            const filteredByTab =
              contactsFilter === 'missing_whatsapp'
                ? missingWhatsAppContacts
                : contactsFilter === 'whatsapp'
                  ? withWhatsAppContacts
                  : contactsData.contacts;

            const searchNeedle = contactsSearch.trim().toLowerCase();
            const visibleContacts = searchNeedle
              ? filteredByTab.filter(
                  (c) =>
                    c.fullName.toLowerCase().includes(searchNeedle) ||
                    c.email.toLowerCase().includes(searchNeedle) ||
                    c.institution.toLowerCase().includes(searchNeedle) ||
                    (c.whatsappPhone || '').toLowerCase().includes(searchNeedle)
                )
              : filteredByTab;

            const displayedContacts = visibleContacts.slice(0, 80);
            const selectableDisplayed = displayedContacts.filter((c) =>
              Boolean(c.email && c.email.includes('@'))
            );
            const allDisplayedSelected =
              selectableDisplayed.length > 0 &&
              selectableDisplayed.every((c) => selectedContactIds.has(c.userId));

            const selectedContacts = contactsData.contacts.filter(
              (c) => selectedContactIds.has(c.userId) && Boolean(c.email && c.email.includes('@'))
            );

            return (
            <div className="flex flex-col gap-3 pt-2 border-t border-light-outline-variant/70 dark:border-dark-outline-variant/70">
              {/* Header + Filter Tabs */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
                <div className="flex flex-col gap-0.5 min-w-0">
                  <h3 className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                    Student Contacts &amp; WhatsApp Opt-ins
                  </h3>
                  <p className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {contactsData.summary.totalUsers} students · {contactsData.summary.withWhatsAppCount} WhatsApp ·{' '}
                    {missingWhatsAppContacts.length} no number ·{' '}
                    {contactsData.summary.reminderOptInCount} reminders
                  </p>
                </div>

                <div className="w-full lg:w-auto overflow-x-auto pb-0.5">
                  <div className="inline-flex items-center gap-1 p-1 rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container min-w-max">
                    {(
                      [
                        { id: 'missing_whatsapp', label: `No number (${missingWhatsAppContacts.length})` },
                        { id: 'whatsapp', label: `Has WhatsApp (${withWhatsAppContacts.length})` },
                        { id: 'all', label: `All (${contactsData.summary.totalUsers})` },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setContactsFilter(tab.id)}
                        className={`px-2.5 py-1.5 rounded-sm font-label text-xs transition-colors whitespace-nowrap ${
                          contactsFilter === tab.id
                            ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container-low text-light-on-surface dark:text-dark-on-surface shadow-xs'
                            : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Search + Action Bar (Responsive: stacks cleanly on mobile) */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="relative flex-1 min-w-0">
                  <span
                    className="material-symbols-outlined text-[17px] text-light-on-surface-variant dark:text-dark-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  >
                    search
                  </span>
                  <input
                    type="search"
                    value={contactsSearch}
                    onChange={(e) => setContactsSearch(e.target.value)}
                    placeholder="Search student by name, email, or school…"
                    aria-label="Search student contacts"
                    className="w-full min-h-[40px] rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container pl-9 pr-3.5 py-1.5 font-body text-sm sm:text-xs text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant/70 focus:border-light-primary focus:outline-none"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={selectedContacts.length === 0}
                    onClick={() =>
                      openEmailComposerForContacts(
                        selectedContacts,
                        selectedContacts.length === 1 ? 'single' : 'whatsapp_nudge'
                      )
                    }
                    className="flex-1 sm:flex-initial min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-4 py-1.5 font-label text-xs hover:opacity-95 transition-opacity disabled:opacity-45 whitespace-nowrap"
                  >
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                      mail
                    </span>
                    <span>
                      {selectedContacts.length > 0
                        ? `Email selected (${selectedContacts.length})`
                        : 'Select students to email'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={contactsData.summary.withWhatsAppCount === 0}
                    onClick={() => void handleCopyWhatsAppNumbers()}
                    className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container px-3 py-1.5 font-label text-xs text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container transition-colors disabled:opacity-50 whitespace-nowrap"
                  >
                    <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                      {copiedNumbers ? 'check' : 'content_copy'}
                    </span>
                    <span>{copiedNumbers ? 'Copied!' : 'Copy numbers'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={contactsData.contacts.length === 0}
                    onClick={handleExportContactsCsv}
                    className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container px-3 py-1.5 font-label text-xs text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container transition-colors disabled:opacity-50 whitespace-nowrap"
                  >
                    <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                      download
                    </span>
                    <span>CSV</span>
                  </button>
                </div>
              </div>

              {/* Selection Bar */}
              {selectableDisplayed.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-DEFAULT bg-light-surface-container-low/80 dark:bg-dark-surface-container/80 px-3 py-2 text-xs">
                  <label className="inline-flex items-center gap-2.5 cursor-pointer select-none font-label text-light-on-surface dark:text-dark-on-surface">
                    <input
                      type="checkbox"
                      checked={allDisplayedSelected}
                      onChange={() => toggleSelectAllVisible(selectableDisplayed)}
                      className="h-4 w-4 rounded accent-[#2E5C45] cursor-pointer"
                    />
                    <span>
                      {allDisplayedSelected
                        ? `Unselect visible (${selectableDisplayed.length})`
                        : `Select all visible (${selectableDisplayed.length})`}
                    </span>
                  </label>

                  <div className="flex items-center gap-3 text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    <span>
                      {selectedContacts.length > 0
                        ? `${selectedContacts.length} selected${selectedContacts.length >= 80 ? ' (max 80)' : ''}`
                        : 'Tick the students you want to email'}
                    </span>
                    {selectedContacts.length > 0 && (
                      <button
                        type="button"
                        onClick={clearSelectedContacts}
                        className="font-label text-light-primary dark:text-dark-primary hover:underline"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
              )}

              {outreachNotice && (
                <p role="status" className="font-body text-xs text-light-primary dark:text-dark-primary">
                  {outreachNotice}
                </p>
              )}
              {outreachError && (
                <p role="alert" className="font-body text-xs text-light-error dark:text-dark-error">
                  {outreachError}
                </p>
              )}

              {/* Direct Founder Email Composer */}
              {emailComposerOpen && (
                <form
                  onSubmit={(e) => void handleSendOutreachEmail(e)}
                  className="rounded-DEFAULT border border-light-primary/35 dark:border-dark-primary/40 bg-light-surface-container-low dark:bg-dark-surface-container p-3.5 sm:p-4 flex flex-col gap-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                        Send email to{' '}
                        {emailRecipients.length === 1
                          ? `${emailRecipients[0].fullName}`
                          : `${emailRecipients.length} selected student${emailRecipients.length === 1 ? '' : 's'}`}
                      </span>
                      <span className="font-body text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        Sent individually from hello@apexstudyai.com.ng (replies go to {founderEmail}). Use{' '}
                        <code className="font-mono">{'{{name}}'}</code> for each student&apos;s first name.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEmailComposerOpen(false);
                        setConfirmingBatchSend(false);
                      }}
                      className="text-light-on-surface-variant hover:text-light-on-surface p-1.5 rounded-full shrink-0"
                      aria-label="Close email composer"
                    >
                      <span className="material-symbols-outlined text-[18px]">close</span>
                    </button>
                  </div>

                  {/* Removable Recipient Chips */}
                  <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto rounded-DEFAULT border border-light-outline-variant/70 dark:border-dark-outline-variant/70 bg-light-surface dark:bg-dark-surface-container-low p-2">
                    {emailRecipients.length === 0 ? (
                      <span className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant px-1">
                        No recipients left — tick students below to add them.
                      </span>
                    ) : (
                      emailRecipients.map((r) => (
                        <span
                          key={r.userId}
                          className="inline-flex items-center gap-1 max-w-full rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high px-2.5 py-1 text-[11px] font-body text-light-on-surface dark:text-dark-on-surface"
                        >
                          <span className="truncate max-w-[180px] sm:max-w-[220px]">
                            {r.fullName} ({r.email})
                          </span>
                          <button
                            type="button"
                            onClick={() => removeRecipientFromComposer(r.userId)}
                            aria-label={`Remove ${r.fullName}`}
                            className="inline-flex items-center justify-center rounded-full hover:bg-black/10 dark:hover:bg-white/10 p-0.5 shrink-0"
                          >
                            <span className="material-symbols-outlined text-[13px]">close</span>
                          </button>
                        </span>
                      ))
                    )}
                  </div>

                  <label className="flex flex-col gap-1">
                    <span className="font-label text-xs text-light-on-surface dark:text-dark-on-surface">
                      Subject
                    </span>
                    <input
                      type="text"
                      required
                      maxLength={140}
                      value={emailSubject}
                      onChange={(e) => {
                        setEmailSubject(e.target.value);
                        setConfirmingBatchSend(false);
                      }}
                      className="min-h-[42px] rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-3 py-1.5 font-body text-sm sm:text-xs text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:outline-none"
                    />
                  </label>

                  <label className="flex flex-col gap-1">
                    <span className="font-label text-xs text-light-on-surface dark:text-dark-on-surface">
                      Message
                    </span>
                    <textarea
                      required
                      rows={5}
                      maxLength={3000}
                      value={emailMessage}
                      onChange={(e) => {
                        setEmailMessage(e.target.value);
                        setConfirmingBatchSend(false);
                      }}
                      className="rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-3 py-2 font-body text-sm sm:text-xs leading-relaxed text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:outline-none"
                    />
                  </label>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                    <label className="flex items-start sm:items-center gap-2 cursor-pointer select-none font-body text-xs text-light-on-surface dark:text-dark-on-surface">
                      <input
                        type="checkbox"
                        checked={emailIncludeWhatsAppBtn}
                        onChange={(e) => setEmailIncludeWhatsAppBtn(e.target.checked)}
                        className="h-4 w-4 mt-0.5 sm:mt-0 rounded accent-[#2E5C45] shrink-0"
                      />
                      <span>Include &ldquo;Join ApexStudy AI WhatsApp Group&rdquo; button</span>
                    </label>

                    <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2 sm:justify-end">
                      {confirmingBatchSend && (
                        <button
                          type="button"
                          disabled={sendingOutreach}
                          onClick={() => setConfirmingBatchSend(false)}
                          className="min-h-[40px] rounded-full border border-light-outline-variant px-4 py-1.5 font-label text-xs text-light-on-surface dark:text-dark-on-surface"
                        >
                          Back
                        </button>
                      )}
                      <button
                        type="submit"
                        disabled={sendingOutreach || emailRecipients.length === 0}
                        className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-1.5 font-label text-xs hover:opacity-95 disabled:opacity-50 whitespace-nowrap"
                      >
                        <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                          send
                        </span>
                        <span>
                          {sendingOutreach
                            ? `Sending (${emailRecipients.length})…`
                            : confirmingBatchSend
                              ? `Confirm send to ${emailRecipients.length} students`
                              : emailRecipients.length > 1
                                ? `Review & send (${emailRecipients.length})`
                                : 'Send email'}
                        </span>
                      </button>
                    </div>
                  </div>
                </form>
              )}

              {displayedContacts.length === 0 ? (
                <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container p-4 text-center font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {searchNeedle
                    ? `No students match "${contactsSearch.trim()}".`
                    : contactsFilter === 'missing_whatsapp'
                      ? 'Awesome — every registered student has added a WhatsApp number!'
                      : contactsFilter === 'whatsapp'
                        ? 'No students have added a WhatsApp number yet.'
                        : 'No registered students found yet.'}
                </div>
              ) : (
                <>
                  {/* Mobile Responsive Card List (< md) */}
                  <div className="md:hidden rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant divide-y divide-light-outline-variant/60 dark:divide-dark-outline-variant/60 overflow-hidden">
                    {displayedContacts.map((c) => {
                      const emailedNow = emailedThisSession.has(c.email.toLowerCase());
                      const isSelected = selectedContactIds.has(c.userId);
                      const hasValidEmail = Boolean(c.email && c.email.includes('@'));
                      return (
                        <div
                          key={c.userId}
                          className={`p-3 flex flex-col gap-2 transition-colors ${
                            isSelected
                              ? 'bg-light-primary/8 dark:bg-dark-primary/12'
                              : 'bg-transparent'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2.5">
                            <label className="flex items-start gap-2.5 min-w-0 flex-1 cursor-pointer">
                              <input
                                type="checkbox"
                                disabled={!hasValidEmail}
                                checked={isSelected}
                                onChange={() => toggleContactSelection(c.userId)}
                                aria-label={`Select ${c.fullName}`}
                                className="mt-0.5 h-5 w-5 rounded accent-[#2E5C45] shrink-0 cursor-pointer disabled:opacity-40"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="font-label text-sm text-light-on-surface dark:text-dark-on-surface truncate">
                                  {c.fullName}
                                </div>
                                <div className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant break-all">
                                  {c.email}
                                </div>
                              </div>
                            </label>

                            <button
                              type="button"
                              disabled={!hasValidEmail}
                              onClick={() => openEmailComposerForContacts([c], 'single')}
                              className="min-h-[34px] px-3 py-1 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container font-label text-xs text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container disabled:opacity-40 shrink-0"
                            >
                              Email
                            </button>
                          </div>

                          <div className="pl-7 flex flex-wrap items-center gap-x-3 gap-y-1 font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                            {c.whatsappPhone ? (
                              <a
                                href={buildWaMeUrl(c.whatsappPhone)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-mono text-xs text-light-primary dark:text-dark-primary hover:underline"
                              >
                                <span>{c.whatsappPhone}</span>
                                <span className="material-symbols-outlined text-[13px]" aria-hidden="true">
                                  open_in_new
                                </span>
                              </a>
                            ) : (
                              <span>{c.joinedWhatsApp ? 'Clicked group link' : 'No WhatsApp'}</span>
                            )}
                            <span aria-hidden="true">·</span>
                            <span className="uppercase">
                              {c.planId} · {c.studyLevel}
                            </span>
                            {c.institution && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="truncate max-w-[200px]">{c.institution}</span>
                              </>
                            )}
                            {emailedNow ? (
                              <span className="font-label text-[11px] text-emerald-700 dark:text-emerald-300">
                                · Emailed
                              </span>
                            ) : c.welcomeEmailSentAt ? (
                              <span className="text-[11px]">· Welcome sent</span>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop & Tablet Table (>= md) */}
                  <div className="hidden md:block rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant overflow-x-auto">
                    <table className="w-full text-left border-collapse min-w-[660px]">
                      <thead>
                        <tr className="border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container font-label text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          <th className="py-2 px-3 w-10">
                            <input
                              type="checkbox"
                              checked={allDisplayedSelected}
                              onChange={() => toggleSelectAllVisible(selectableDisplayed)}
                              aria-label="Select all visible students"
                              className="h-4 w-4 rounded accent-[#2E5C45] cursor-pointer align-middle"
                            />
                          </th>
                          <th className="py-2 px-3 font-medium">Student</th>
                          <th className="py-2 px-3 font-medium">WhatsApp</th>
                          <th className="py-2 px-3 font-medium">School &amp; Plan</th>
                          <th className="py-2 px-3 font-medium">Reminder</th>
                          <th className="py-2 px-3 font-medium text-right">Outreach</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-light-outline-variant/60 dark:divide-dark-outline-variant/60 font-body text-xs">
                        {displayedContacts.map((c) => {
                          const emailedNow = emailedThisSession.has(c.email.toLowerCase());
                          const isSelected = selectedContactIds.has(c.userId);
                          const hasValidEmail = Boolean(c.email && c.email.includes('@'));
                          return (
                            <tr
                              key={c.userId}
                              className={`text-light-on-surface dark:text-dark-on-surface transition-colors ${
                                isSelected ? 'bg-light-primary/8 dark:bg-dark-primary/12' : ''
                              }`}
                            >
                              <td className="py-2.5 px-3">
                                <input
                                  type="checkbox"
                                  disabled={!hasValidEmail}
                                  checked={isSelected}
                                  onChange={() => toggleContactSelection(c.userId)}
                                  aria-label={`Select ${c.fullName}`}
                                  className="h-4 w-4 rounded accent-[#2E5C45] cursor-pointer align-middle disabled:opacity-40"
                                />
                              </td>
                              <td className="py-2.5 px-3">
                                <div className="font-label text-light-on-surface dark:text-dark-on-surface">
                                  {c.fullName}
                                </div>
                                <div className="text-light-on-surface-variant dark:text-dark-on-surface-variant truncate max-w-[200px]">
                                  {c.email}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                {c.whatsappPhone ? (
                                  <a
                                    href={buildWaMeUrl(c.whatsappPhone)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 font-mono text-xs text-light-primary dark:text-dark-primary hover:underline"
                                  >
                                    <span>{c.whatsappPhone}</span>
                                    <span className="material-symbols-outlined text-[13px]" aria-hidden="true">
                                      open_in_new
                                    </span>
                                  </a>
                                ) : (
                                  <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                                    {c.joinedWhatsApp ? 'Clicked group link' : 'Missing'}
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-3">
                                <span className="truncate block max-w-[180px]">{c.institution}</span>
                                <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant uppercase">
                                  {c.planId} · {c.studyLevel}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                {c.studyReminderEnabled && c.studyReminderTime
                                  ? `On · ${c.studyReminderTime}`
                                  : 'Off'}
                              </td>
                              <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-2">
                                  {emailedNow ? (
                                    <span className="font-label text-[11px] text-emerald-700 dark:text-emerald-300">
                                      Emailed
                                    </span>
                                  ) : c.welcomeEmailSentAt ? (
                                    <span className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                                      Welcome sent
                                    </span>
                                  ) : null}
                                  <button
                                    type="button"
                                    disabled={!hasValidEmail}
                                    onClick={() => openEmailComposerForContacts([c], 'single')}
                                    className="px-2.5 py-1 rounded-full border border-light-outline-variant dark:border-dark-outline-variant font-label text-[11px] text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container disabled:opacity-40"
                                  >
                                    Email
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
            );
          })()}

          {/* Campus Ambassadors & Tutorial Partners Manager */}
          <FounderPartnersManager />

          {/* Curated Topic Videos Manager (Verified YouTube Embeds) */}
          <FounderVideosManager />
        </>
      )}
    </section>
  );
}
