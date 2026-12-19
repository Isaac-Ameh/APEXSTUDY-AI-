import { useCallback, useEffect, useState } from 'react';
import {
  fetchFounderContactsApi,
  fetchFounderFeedbackApi,
  fetchFounderUsageDashboardApi,
  FounderContactsResponse,
  FounderFeedbackInbox,
  FounderUsageDashboard,
} from '../lib/api';
import { FounderPartnersManager } from './FounderPartnersManager';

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
  const [contactsFilter, setContactsFilter] = useState<'whatsapp' | 'all'>('whatsapp');
  const [copiedNumbers, setCopiedNumbers] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [usageResult, feedbackResult, contactsResult] = await Promise.all([
        fetchFounderUsageDashboardApi(),
        fetchFounderFeedbackApi().catch(() => null),
        fetchFounderContactsApi().catch(() => null),
      ]);
      setData(usageResult);
      if (feedbackResult) {
        setFeedbackInbox(feedbackResult);
      }
      if (contactsResult) {
        setContactsData(contactsResult);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load founder analytics.');
    } finally {
      setLoading(false);
    }
  }, []);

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

  const handleExportContactsCsv = () => {
    if (!contactsData) return;
    const rows =
      contactsFilter === 'whatsapp'
        ? contactsData.contacts.filter((c) => Boolean(c.whatsappPhone))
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
                  Free students only · Never touches Paid Groq or Gemini
                </span>
              </div>

              <div className="rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant p-3.5 flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                    Paid Groq Pool
                  </span>
                  <span
                    className={`font-label text-label-sm ${
                      data.routing.paidGroqKeyCount > 0
                        ? 'text-emerald-700 dark:text-emerald-300'
                        : 'text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {data.routing.paidGroqKeyCount > 0
                      ? `${paidReady}/${data.routing.paidGroqKeyCount} ready`
                      : 'Not configured'}
                  </span>
                </div>
                <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {data.routing.paidRoutingMode === 'isolated_paid_pool'
                    ? 'Pro & Plus route straight here (isolated)'
                    : 'Waiting for GROQ_PAID_API_KEY secret'}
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
          {feedbackInbox && (
            <div className="flex flex-col gap-3 pt-2 border-t border-light-outline-variant/70 dark:border-dark-outline-variant/70">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex flex-col gap-0.5">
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
                      ? `Email alerts active (${feedbackInbox.feedbackToEmail})`
                      : 'Add RESEND_API_KEY in Secrets to email alerts'}
                  </p>
                </div>

                <div className="flex items-center gap-1 p-1 rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container self-start sm:self-auto">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'issues', label: 'Bugs & 1–3★' },
                      { id: 'positive', label: '4–5★' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setFeedbackFilter(tab.id)}
                      className={`px-3 py-1.5 rounded-sm font-label text-xs transition-colors whitespace-nowrap ${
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

              {(() => {
                const filtered = feedbackInbox.items.filter((item) => {
                  if (feedbackFilter === 'issues') {
                    return item.rating <= 3 || item.tags.includes('Found a bug');
                  }
                  if (feedbackFilter === 'positive') {
                    return item.rating >= 4 && !item.tags.includes('Found a bug');
                  }
                  return true;
                });

                if (filtered.length === 0) {
                  return (
                    <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container p-4 text-center font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      No student feedback matches this filter yet.
                    </div>
                  );
                }

                return (
                  <div className="rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant divide-y divide-light-outline-variant/60 dark:divide-dark-outline-variant/60">
                    {filtered.slice(0, 20).map((item) => (
                      <article key={item.id} className="p-3.5 flex flex-col gap-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5 text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                            <span className="font-label text-label-md text-[#C87D32] dark:text-[#E59B4C] tabular-nums">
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

                        {item.studentEmail && (
                          <div className="flex items-center gap-3 pt-0.5 text-xs">
                            <a
                              href={`mailto:${encodeURIComponent(item.studentEmail)}?subject=${encodeURIComponent(
                                'Thanks for your ApexStudy AI feedback'
                              )}`}
                              className="font-label text-light-primary dark:text-dark-primary hover:underline"
                            >
                              Reply to {item.studentEmail}
                            </a>
                          </div>
                        )}
                      </article>
                    ))}
                  </div>
                );
              })()}
            </div>
          )}

          {/* Student Contacts & WhatsApp Opt-ins */}
          {contactsData && (
            <div className="flex flex-col gap-3 pt-2 border-t border-light-outline-variant/70 dark:border-dark-outline-variant/70">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
                <div className="flex flex-col gap-0.5">
                  <h3 className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                    Student Contacts &amp; WhatsApp Opt-ins
                  </h3>
                  <p className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {contactsData.summary.totalUsers} students · {contactsData.summary.withWhatsAppCount} WhatsApp numbers ·{' '}
                    {contactsData.summary.reminderOptInCount} study reminders ·{' '}
                    {contactsData.summary.welcomeEmailsSentCount} welcome emails sent
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1 p-1 rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container">
                    {(
                      [
                        { id: 'whatsapp', label: `With WhatsApp (${contactsData.summary.withWhatsAppCount})` },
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

                  <button
                    type="button"
                    disabled={contactsData.summary.withWhatsAppCount === 0}
                    onClick={() => void handleCopyWhatsAppNumbers()}
                    className="min-h-[36px] inline-flex items-center gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container px-3 py-1 font-label text-xs text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container transition-colors disabled:opacity-50 whitespace-nowrap"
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
                    className="min-h-[36px] inline-flex items-center gap-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-3.5 py-1 font-label text-xs hover:opacity-95 transition-opacity disabled:opacity-50 whitespace-nowrap"
                  >
                    <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                      download
                    </span>
                    <span>Export CSV</span>
                  </button>
                </div>
              </div>

              {(() => {
                const visibleContacts =
                  contactsFilter === 'whatsapp'
                    ? contactsData.contacts.filter((c) => Boolean(c.whatsappPhone))
                    : contactsData.contacts;

                if (visibleContacts.length === 0) {
                  return (
                    <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container p-4 text-center font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      {contactsFilter === 'whatsapp'
                        ? 'No students have added a WhatsApp number yet. New opt-ins from onboarding, Settings, or feedback will appear here.'
                        : 'No registered students found yet.'}
                    </div>
                  );
                }

                return (
                  <div className="rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant overflow-x-auto">
                    <table className="w-full text-left border-collapse min-w-[600px]">
                      <thead>
                        <tr className="border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container font-label text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          <th className="py-2 px-3 font-medium">Student</th>
                          <th className="py-2 px-3 font-medium">WhatsApp</th>
                          <th className="py-2 px-3 font-medium">School &amp; Plan</th>
                          <th className="py-2 px-3 font-medium">Reminder</th>
                          <th className="py-2 px-3 font-medium text-right">Welcome email</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-light-outline-variant/60 dark:divide-dark-outline-variant/60 font-body text-xs">
                        {visibleContacts.slice(0, 50).map((c) => (
                          <tr key={c.userId} className="text-light-on-surface dark:text-dark-on-surface">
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
                                  {c.joinedWhatsApp ? 'Clicked group link' : '—'}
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
                            <td className="py-2.5 px-3 text-right whitespace-nowrap text-light-on-surface-variant dark:text-dark-on-surface-variant">
                              {c.welcomeEmailSentAt ? 'Sent' : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                );
              })()}
            </div>
          )}

          {/* Campus Ambassadors & Tutorial Partners Manager */}
          <FounderPartnersManager />
        </>
      )}
    </section>
  );
}
