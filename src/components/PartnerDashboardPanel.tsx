import { useState } from 'react';
import { PartnerSelfDashboardResponse } from '../lib/api';
import { buildPartnerReferralLink } from '../lib/referrals';

interface PartnerDashboardPanelProps {
  data: PartnerSelfDashboardResponse;
  onRefresh: () => void;
  refreshing?: boolean;
}

function formatNgn(amount: number): string {
  return `₦${Math.round(amount).toLocaleString('en-NG')}`;
}

function formatDateShort(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('en-NG', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return iso;
  }
}

export function PartnerDashboardPanel({
  data,
  onRefresh,
  refreshing = false,
}: PartnerDashboardPanelProps) {
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  if (!data.isPartner || !data.partner || !data.stats) return null;

  const { partner, stats } = data;
  const referralLink = buildPartnerReferralLink(partner.code);
  const whatsappShareText = `Studying for semester exams? Try ApexStudy AI — upload your lecture notes or pick your university courses and get step-by-step AI tutoring, diagrams, and timed practice exams.\n\nUse my link to get 10% off your first Pro or Plus upgrade: ${referralLink} (or enter code ${partner.code})`;
  const whatsappShareUrl = `https://wa.me/?text=${encodeURIComponent(whatsappShareText)}`;

  const handleCopy = async (text: string, which: 'link' | 'code') => {
    try {
      await navigator.clipboard.writeText(text);
      if (which === 'link') {
        setCopiedLink(true);
        window.setTimeout(() => setCopiedLink(false), 2200);
      } else {
        setCopiedCode(true);
        window.setTimeout(() => setCopiedCode(false), 2200);
      }
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <section
      id="partner-dashboard"
      role="tabpanel"
      className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 md:p-6 flex flex-col gap-5"
    >
      {/* Clean Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-light-surface-container dark:border-dark-surface-container">
        <div className="flex items-start gap-3 min-w-0">
          <span className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-light-primary/10 dark:bg-dark-primary/15 text-light-primary dark:text-dark-primary shrink-0">
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              handshake
            </span>
          </span>
          <div className="flex flex-col gap-0.5 min-w-0">
            <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface truncate">
              {partner.name}
            </h2>
            <p className="font-body text-xs md:text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {partner.partnerType === 'tutorial' ? 'Tutorial Partner' : 'Campus Ambassador'}
              {partner.institution ? ` · ${partner.institution}` : ''} · {partner.commissionRate}% one-time commission on each student&apos;s first upgrade
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          className="w-full sm:w-auto min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-4 py-1.5 font-label text-xs md:text-label-md hover:bg-light-surface-container transition-colors disabled:opacity-60 shrink-0"
        >
          <span
            className={`material-symbols-outlined text-[17px] ${refreshing ? 'animate-spin' : ''}`}
            aria-hidden="true"
          >
            refresh
          </span>
          <span>{refreshing ? 'Updating…' : 'Refresh'}</span>
        </button>
      </div>

      {/* Shareable Referral Link Card */}
      <div className="rounded-DEFAULT border border-light-primary/25 dark:border-dark-primary/30 bg-light-surface-container-low dark:bg-dark-surface-container p-4 flex flex-col gap-3">
        <div className="flex flex-col gap-0.5">
          <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
            Your referral link &amp; code
          </span>
          <span className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Share this link in your class or tutorial WhatsApp group. Students who sign up with your link or code get <strong>10% off their first Pro or Plus upgrade</strong> and are automatically attributed to you.
          </span>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <div className="flex-1 min-w-0 rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low px-3 py-2.5 font-mono text-xs text-light-on-surface dark:text-dark-on-surface truncate select-all">
            {referralLink}
          </div>
          <div className="grid grid-cols-2 sm:flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleCopy(referralLink, 'link')}
              className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-4 py-1.5 font-label text-xs hover:opacity-95 transition-opacity whitespace-nowrap"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                {copiedLink ? 'check' : 'content_copy'}
              </span>
              <span>{copiedLink ? 'Copied!' : 'Copy link'}</span>
            </button>

            <a
              href={whatsappShareUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-full border border-light-primary dark:border-dark-primary text-light-primary dark:text-dark-primary px-4 py-1.5 font-label text-xs hover:bg-light-secondary-container/40 transition-colors whitespace-nowrap"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                share
              </span>
              <span>WhatsApp</span>
            </a>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-2 border-t border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-xs">
          <span className="font-body text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Short code for boards &amp; classes:{' '}
            <strong className="font-mono text-light-on-surface dark:text-dark-on-surface">
              {partner.code}
            </strong>
          </span>
          <button
            type="button"
            onClick={() => void handleCopy(partner.code, 'code')}
            className="font-label text-light-primary dark:text-dark-primary hover:underline whitespace-nowrap"
          >
            {copiedCode ? 'Code copied' : 'Copy code'}
          </button>
        </div>
      </div>

      {/* 4 Live Stat Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-DEFAULT border border-light-outline-variant/80 dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container/60 p-3.5 flex flex-col gap-0.5">
          <span className="font-label text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Referred signups
          </span>
          <span className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface tabular-nums">
            {stats.totalSignups}
          </span>
        </div>
        <div className="rounded-DEFAULT border border-light-outline-variant/80 dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container/60 p-3.5 flex flex-col gap-0.5">
          <span className="font-label text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Paid upgrades
          </span>
          <span className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface tabular-nums">
            {stats.paidUpgrades}
          </span>
        </div>
        <div className="rounded-DEFAULT border border-light-outline-variant/80 dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container/60 p-3.5 flex flex-col gap-0.5">
          <span className="font-label text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Total earned
          </span>
          <span className="font-headline text-headline-sm text-light-primary dark:text-dark-primary tabular-nums">
            {formatNgn(stats.totalEarnedNgn)}
          </span>
        </div>
        <div className="rounded-DEFAULT border border-light-outline-variant/80 dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container/60 p-3.5 flex flex-col gap-0.5">
          <span className="font-label text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Balance owed
          </span>
          <span className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface tabular-nums">
            {formatNgn(stats.pendingPayoutNgn)}
          </span>
          {stats.paidOutNgn > 0 && (
            <span className="font-body text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {formatNgn(stats.paidOutNgn)} paid out
            </span>
          )}
        </div>
      </div>

      {/* Recent Referrals (Privacy-Safe) */}
      <div className="flex flex-col gap-2.5">
        <h3 className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
          Recent students referred
        </h3>
        {!data.recentReferrals || data.recentReferrals.length === 0 ? (
          <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container p-4 text-center font-body text-xs md:text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            No signups recorded yet. Share your link above to start tracking referrals automatically.
          </div>
        ) : (
          <div className="rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant divide-y divide-light-outline-variant/60 dark:divide-dark-outline-variant/60">
            {data.recentReferrals.map((ref, idx) => (
              <div
                key={`${ref.displayName}-${ref.joinedAt}-${idx}`}
                className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
              >
                <div className="flex flex-col min-w-0">
                  <span className="font-label text-light-on-surface dark:text-dark-on-surface truncate">
                    {ref.displayName}
                  </span>
                  <span className="font-body text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                    {ref.institution} · Joined {formatDateShort(ref.joinedAt)}
                  </span>
                </div>
                <span
                  className={`font-label uppercase text-[11px] px-2 py-0.5 rounded-sm shrink-0 ${
                    ref.planId === 'free'
                      ? 'bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant'
                      : 'bg-light-primary/15 text-light-primary dark:bg-dark-primary/20 dark:text-dark-primary'
                  }`}
                >
                  {ref.planId}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Recent Commission Ledger */}
      {data.recentCommissions && data.recentCommissions.length > 0 && (
        <div className="flex flex-col gap-2.5">
          <h3 className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
            Commission history
          </h3>
          <div className="rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant divide-y divide-light-outline-variant/60 dark:divide-dark-outline-variant/60">
            {data.recentCommissions.map((comm) => (
              <div
                key={comm.id}
                className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
              >
                <div className="flex flex-col">
                  <span className="font-label capitalize text-light-on-surface dark:text-dark-on-surface">
                    {comm.planId} ({comm.billingCycle})
                  </span>
                  <span className="font-body text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {formatDateShort(comm.createdAt)}
                  </span>
                </div>
                <div className="flex items-center gap-2.5 shrink-0">
                  <span className="font-mono font-semibold text-light-primary dark:text-dark-primary">
                    +{formatNgn(comm.commissionNgn)}
                  </span>
                  <span
                    className={`font-label text-[11px] px-2 py-0.5 rounded-sm ${
                      comm.status === 'paid'
                        ? 'bg-emerald-600/15 text-emerald-700 dark:text-emerald-300'
                        : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {comm.status === 'paid' ? 'Paid' : 'Pending'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <p className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
        You earn a one-time {partner.commissionRate}% commission on each referred student&apos;s first verified Pro or Plus upgrade (calculated on the discounted checkout amount). Payouts are settled monthly via bank transfer.
      </p>
    </section>
  );
}
