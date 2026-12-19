import { FormEvent, useEffect, useState } from 'react';
import {
  acceptPartnerTermsApi,
  PartnerSelfDashboardResponse,
  updatePartnerPayoutDetailsApi,
} from '../lib/api';
import { buildPartnerReferralLink } from '../lib/referrals';

interface PartnerDashboardPanelProps {
  data: PartnerSelfDashboardResponse;
  onRefresh: () => void;
  refreshing?: boolean;
}

const NIGERIAN_BANKS = [
  'OPay',
  'PalmPay',
  'Moniepoint MFB',
  'Kuda Bank',
  'GTBank',
  'Access Bank',
  'UBA',
  'Zenith Bank',
  'First Bank',
  'Fidelity Bank',
  'FCMB',
  'Wema Bank / ALAT',
  'Sterling Bank',
  'Stanbic IBTC',
  'Union Bank',
  'Polaris Bank',
  'Ecobank',
  'Providus Bank',
];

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
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [activePromoTab, setActivePromoTab] = useState<'class_group' | 'exam_week' | 'status'>('class_group');

  // Agreement gate state
  const [agreedTerms, setAgreedTerms] = useState(false);
  const [bankName, setBankName] = useState(data.partner?.payoutBankName || '');
  const [accountNumber, setAccountNumber] = useState(data.partner?.payoutAccountNumber || '');
  const [accountName, setAccountName] = useState(data.partner?.payoutAccountName || '');
  const [submittingTerms, setSubmittingTerms] = useState(false);
  const [termsError, setTermsError] = useState<string | null>(null);

  // Payout editing state (after unlocked)
  const [editingBank, setEditingBank] = useState(false);
  const [savingBank, setSavingBank] = useState(false);
  const [bankNotice, setBankNotice] = useState<string | null>(null);
  const [bankError, setBankError] = useState<string | null>(null);

  useEffect(() => {
    if (data.partner) {
      setBankName(data.partner.payoutBankName || '');
      setAccountNumber(data.partner.payoutAccountNumber || '');
      setAccountName(data.partner.payoutAccountName || '');
    }
  }, [
    data.partner?.payoutBankName,
    data.partner?.payoutAccountNumber,
    data.partner?.payoutAccountName,
  ]);

  if (!data.isPartner || !data.partner || !data.stats) return null;

  const { partner, stats } = data;
  const isActivated = Boolean(partner.termsAcceptedAt);
  const hasBankDetails = Boolean(
    partner.payoutBankName && partner.payoutAccountNumber && partner.payoutAccountName
  );
  const referralLink = buildPartnerReferralLink(partner.code);
  const roleLabel = partner.partnerType === 'tutorial' ? 'Tutorial Partner' : 'Campus Ambassador';

  const promoTemplates: Record<
    'class_group' | 'exam_week' | 'status',
    { label: string; badge: string; message: string }
  > = {
    class_group: {
      label: 'Class group',
      badge: 'Best for 100L–400L WhatsApp groups',
      message: `Guys, if you're reading for tests or semester exams, try ApexStudy AI — you upload your lecturer's PDF/handouts (or pick a ready-made course) and it teaches you step-by-step with diagrams, theory marking, and timed CBT practice.\n\nIt's free to start, and if you ever upgrade to Pro/Plus, my link gives you 10% off your first upgrade:\n${referralLink}\n(Or enter code: ${partner.code})`,
    },
    exam_week: {
      label: 'Exam week',
      badge: 'High conversion before CA & exams',
      message: `Exam prep cheat code (legal one 😂): upload your past questions + course notes to ApexStudy AI and let it drill you topic-by-topic with timed practice exams and instant weak-spot revision.\n\nUse my link to start free + unlock 10% off your first Pro/Plus upgrade:\n${referralLink}\nCode: ${partner.code}`,
    },
    status: {
      label: 'WhatsApp status',
      badge: 'Short & punchy for Status / DM',
      message: `Stop cramming thick PDF handouts the night before exams 📚✨\nApexStudy AI breaks down your lecture notes step-by-step and sets timed practice questions for Nigerian uni courses.\n\nStart free + get 10% off your first upgrade here 👉 ${referralLink} (Code: ${partner.code})`,
    },
  };

  const activeTemplate = promoTemplates[activePromoTab];
  const activeWhatsappShareUrl = `https://wa.me/?text=${encodeURIComponent(activeTemplate.message)}`;

  const handleCopy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 2200);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleAcceptTerms = async (e: FormEvent) => {
    e.preventDefault();
    setTermsError(null);
    if (!agreedTerms) {
      setTermsError('Please tick the agreement checkbox to activate your Partner Dashboard.');
      return;
    }
    setSubmittingTerms(true);
    try {
      await acceptPartnerTermsApi({
        accepted: true,
        payoutBankName: bankName.trim() || undefined,
        payoutAccountNumber: accountNumber.trim() || undefined,
        payoutAccountName: accountName.trim() || undefined,
      });
      onRefresh();
    } catch (err) {
      setTermsError(err instanceof Error ? err.message : 'Unable to save agreement right now.');
    } finally {
      setSubmittingTerms(false);
    }
  };

  const handleSaveBankDetails = async (e: FormEvent) => {
    e.preventDefault();
    setBankError(null);
    setBankNotice(null);
    setSavingBank(true);
    try {
      await updatePartnerPayoutDetailsApi({
        payoutBankName: bankName.trim(),
        payoutAccountNumber: accountNumber.trim(),
        payoutAccountName: accountName.trim(),
      });
      setEditingBank(false);
      setBankNotice('Bank payout details saved.');
      onRefresh();
    } catch (err) {
      setBankError(err instanceof Error ? err.message : 'Unable to save bank details.');
    } finally {
      setSavingBank(false);
    }
  };

  // ---------- GATE: IN-APP PARTNER AGREEMENT (BEFORE LINK UNLOCKS) ----------
  if (!isActivated) {
    return (
      <section
        id="partner-dashboard"
        role="tabpanel"
        className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 md:p-6 flex flex-col gap-5"
      >
        <div className="flex items-start gap-3 pb-3 border-b border-light-surface-container dark:border-dark-surface-container">
          <span className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-light-primary/10 dark:bg-dark-primary/15 text-light-primary dark:text-dark-primary shrink-0">
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              verified_user
            </span>
          </span>
          <div className="flex flex-col gap-0.5 min-w-0">
            <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
              Welcome, {partner.name} — Activate Your Partner Account
            </h2>
            <p className="font-body text-xs md:text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {roleLabel}
              {partner.institution ? ` · ${partner.institution}` : ''} · Review and accept the short Partner Program Agreement below to unlock your referral link and WhatsApp promo kit.
            </p>
          </div>
        </div>

        {/* Partner Program Rules */}
        <div className="rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low/70 dark:bg-dark-surface-container p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
              ApexStudy AI Partner Program Agreement
            </h3>
            <span className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Code: {partner.code}
            </span>
          </div>

          <ol className="list-decimal pl-5 space-y-2 font-body text-xs md:text-body-sm text-light-on-surface dark:text-dark-on-surface leading-relaxed">
            <li>
              <strong>10% student discount &amp; one-time commission:</strong> Every new student who joins with your link or code receives <strong>10% off their first Pro or Plus upgrade</strong>. You earn a one-time <strong>{partner.commissionRate}% commission</strong> on that student&apos;s first verified paid upgrade (calculated on the actual discounted checkout amount). Subsequent renewals in Month 2+ are not commissioned.
            </li>
            <li>
              <strong>Monthly bank payouts (₦1,000 minimum):</strong> Verified commissions are settled monthly (between the 1st and 5th) via Nigerian bank transfer once your pending balance reaches <strong>₦1,000</strong>. Balances under ₦1,000 automatically roll over to the next month.
            </li>
            <li>
              <strong>Fair play &amp; anti-abuse:</strong> Self-referrals, dummy/duplicate accounts, or encouraging payment disputes/chargebacks will void affected commissions and may pause your partner code.
            </li>
            <li>
              <strong>Honest, independent promotion:</strong> You promote ApexStudy AI as an independent {roleLabel} (not an employee). Never promise fake discounts, guaranteed exam leaks, or misleading claims.
            </li>
            <li>
              <strong>Program updates:</strong> ApexStudy AI may pause abusive or inactive partner codes or update future commission terms with notice; valid commissions already earned are always honored.
            </li>
          </ol>
        </div>

        {/* Optional Payout Bank Form + Agreement Checkbox */}
        <form onSubmit={(e) => void handleAcceptTerms(e)} className="flex flex-col gap-4">
          <div className="rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container/60 p-4 flex flex-col gap-3">
            <div className="flex flex-col gap-0.5">
              <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Payout bank details{' '}
                <span className="font-body text-xs font-normal text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  (optional now — can be added or edited anytime)
                </span>
              </span>
              <span className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Add your Nigerian bank or fintech account (OPay, PalmPay, Kuda, GTBank, etc.) so your monthly commission transfers go smoothly.
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-label text-xs text-light-on-surface dark:text-dark-on-surface">
                  Bank name
                </span>
                <input
                  type="text"
                  list="ng-partner-banks"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  placeholder="e.g. OPay, GTBank, Kuda"
                  className="min-h-[40px] rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low px-3 py-1.5 font-body text-xs text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:outline-none"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-label text-xs text-light-on-surface dark:text-dark-on-surface">
                  Account number (10 digits)
                </span>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={10}
                  value={accountNumber}
                  onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, '').slice(0, 10))}
                  placeholder="0123456789"
                  className="min-h-[40px] rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low px-3 py-1.5 font-mono text-xs text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:outline-none"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-label text-xs text-light-on-surface dark:text-dark-on-surface">
                  Account holder name
                </span>
                <input
                  type="text"
                  value={accountName}
                  onChange={(e) => setAccountName(e.target.value)}
                  placeholder="Full name on account"
                  className="min-h-[40px] rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low px-3 py-1.5 font-body text-xs text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:outline-none"
                />
              </label>
            </div>
          </div>

          <datalist id="ng-partner-banks">
            {NIGERIAN_BANKS.map((bank) => (
              <option key={bank} value={bank} />
            ))}
          </datalist>

          <label className="flex items-start gap-3 rounded-DEFAULT border border-light-primary/30 dark:border-dark-primary/35 bg-light-secondary-container/35 dark:bg-dark-primary-container/30 p-3.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={agreedTerms}
              onChange={(e) => {
                setAgreedTerms(e.target.checked);
                if (termsError) setTermsError(null);
              }}
              className="mt-0.5 h-4 w-4 rounded border-light-outline shrink-0 accent-[#2E5C45]"
            />
            <span className="font-body text-xs sm:text-body-sm text-light-on-surface dark:text-dark-on-surface leading-relaxed">
              I have read and agree to the <strong>ApexStudy AI Partner Program Agreement</strong> above ({partner.commissionRate}% one-time first-upgrade commission, ₦1,000 minimum monthly payout, and honest independent promotion).
            </span>
          </label>

          {termsError && (
            <p role="alert" className="font-body text-xs text-light-error dark:text-dark-error">
              {termsError}
            </p>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submittingTerms}
              className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-6 py-2.5 font-label text-label-md hover:opacity-95 transition-opacity disabled:opacity-60"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                lock_open
              </span>
              <span>
                {submittingTerms ? 'Activating dashboard…' : 'Agree & Unlock Partner Dashboard'}
              </span>
            </button>
          </div>
        </form>
      </section>
    );
  }

  // ---------- UNLOCKED PARTNER DASHBOARD ----------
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
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface truncate">
                {partner.name}
              </h2>
              <span className="inline-flex items-center gap-1 rounded-sm bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 px-2 py-0.5 font-label text-[11px]">
                <span className="material-symbols-outlined text-[13px]" aria-hidden="true">
                  verified
                </span>
                Active partner
              </span>
            </div>
            <p className="font-body text-xs md:text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {roleLabel}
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
            Students who sign up with your link or code get <strong>10% off their first Pro or Plus upgrade</strong> and are automatically attributed to you.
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
                {copiedKey === 'link' ? 'check' : 'content_copy'}
              </span>
              <span>{copiedKey === 'link' ? 'Copied!' : 'Copy link'}</span>
            </button>

            <a
              href={activeWhatsappShareUrl}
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
            {copiedKey === 'code' ? 'Code copied' : 'Copy code'}
          </button>
        </div>
      </div>

      {/* Ready-to-Paste WhatsApp Promo Kit */}
      <div className="rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container/60 p-4 flex flex-col gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex flex-col gap-0.5">
            <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
              Ready-to-paste WhatsApp promo kit
            </span>
            <span className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {activeTemplate.badge} — your referral link and 10% discount are already filled in.
            </span>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {(['class_group', 'exam_week', 'status'] as const).map((key) => {
              const active = activePromoTab === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActivePromoTab(key)}
                  className={`min-h-[34px] px-3 py-1 rounded-full font-label text-xs transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                      : 'border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container'
                  }`}
                >
                  {promoTemplates[key].label}
                </button>
              );
            })}
          </div>
        </div>

        <pre className="whitespace-pre-wrap font-body text-xs leading-relaxed rounded-DEFAULT border border-light-outline-variant/70 dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-3 text-light-on-surface dark:text-dark-on-surface select-all">
          {activeTemplate.message}
        </pre>

        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => void handleCopy(activeTemplate.message, `promo-${activePromoTab}`)}
            className="min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low px-4 py-1.5 font-label text-xs text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container transition-colors"
          >
            <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
              {copiedKey === `promo-${activePromoTab}` ? 'check' : 'content_copy'}
            </span>
            <span>{copiedKey === `promo-${activePromoTab}` ? 'Message copied!' : 'Copy message'}</span>
          </button>

          <a
            href={activeWhatsappShareUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-4 py-1.5 font-label text-xs hover:opacity-95 transition-opacity"
          >
            <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
              send
            </span>
            <span>Post to WhatsApp</span>
          </a>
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
            First paid upgrades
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
          <span className="font-body text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {stats.paidOutNgn > 0 ? `${formatNgn(stats.paidOutNgn)} paid out` : '₦1,000 min. monthly payout'}
          </span>
        </div>
      </div>

      {/* Bank Payout Details Card */}
      <div className="rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container/60 p-4 flex flex-col gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex flex-col gap-0.5">
            <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
              Payout bank account
            </span>
            {hasBankDetails && !editingBank ? (
              <span className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                <strong className="text-light-on-surface dark:text-dark-on-surface">
                  {partner.payoutBankName}
                </strong>{' '}
                · <span className="font-mono">{partner.payoutAccountNumber}</span> · {partner.payoutAccountName}
              </span>
            ) : !editingBank ? (
              <span className="font-body text-xs text-amber-800 dark:text-amber-200">
                No bank account saved yet. Add your Nigerian bank details (OPay, PalmPay, Kuda, GTBank, etc.) for monthly payouts.
              </span>
            ) : null}
          </div>

          <button
            type="button"
            onClick={() => {
              setEditingBank((v) => !v);
              setBankError(null);
              setBankNotice(null);
            }}
            className="self-start sm:self-auto min-h-[36px] rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-3.5 py-1 font-label text-xs text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container transition-colors whitespace-nowrap"
          >
            {editingBank ? 'Cancel' : hasBankDetails ? 'Edit bank details' : 'Add bank details'}
          </button>
        </div>

        {bankNotice && (
          <p role="status" className="font-body text-xs text-light-primary dark:text-dark-primary">
            {bankNotice}
          </p>
        )}
        {bankError && (
          <p role="alert" className="font-body text-xs text-light-error dark:text-dark-error">
            {bankError}
          </p>
        )}

        {editingBank && (
          <form onSubmit={(e) => void handleSaveBankDetails(e)} className="flex flex-col gap-3 pt-1">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-label text-xs text-light-on-surface dark:text-dark-on-surface">
                  Bank name *
                </span>
                <input
                  type="text"
                  required
                  list="ng-partner-banks-edit"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  placeholder="e.g. OPay, GTBank, Kuda"
                  className="min-h-[40px] rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low px-3 py-1.5 font-body text-xs text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:outline-none"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-label text-xs text-light-on-surface dark:text-dark-on-surface">
                  Account number (10 digits) *
                </span>
                <input
                  type="text"
                  required
                  inputMode="numeric"
                  maxLength={10}
                  value={accountNumber}
                  onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, '').slice(0, 10))}
                  placeholder="0123456789"
                  className="min-h-[40px] rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low px-3 py-1.5 font-mono text-xs text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:outline-none"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-label text-xs text-light-on-surface dark:text-dark-on-surface">
                  Account holder name *
                </span>
                <input
                  type="text"
                  required
                  value={accountName}
                  onChange={(e) => setAccountName(e.target.value)}
                  placeholder="Full name on account"
                  className="min-h-[40px] rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low px-3 py-1.5 font-body text-xs text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:outline-none"
                />
              </label>
            </div>

            <datalist id="ng-partner-banks-edit">
              {NIGERIAN_BANKS.map((bank) => (
                <option key={bank} value={bank} />
              ))}
            </datalist>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingBank}
                className="min-h-[38px] rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-1.5 font-label text-xs hover:opacity-95 disabled:opacity-60"
              >
                {savingBank ? 'Saving…' : 'Save payout details'}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Recent Referrals (Privacy-Safe) */}
      <div className="flex flex-col gap-2.5">
        <h3 className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
          Recent students referred
        </h3>
        {!data.recentReferrals || data.recentReferrals.length === 0 ? (
          <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container p-4 text-center font-body text-xs md:text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            No signups recorded yet. Share your link or one of the WhatsApp messages above to start tracking referrals automatically.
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
        Partner Agreement accepted{partner.termsAcceptedAt ? ` on ${formatDateShort(partner.termsAcceptedAt)}` : ''}. You earn a one-time {partner.commissionRate}% commission on each referred student&apos;s first verified Pro or Plus upgrade. Payouts are settled monthly via bank transfer once your pending balance reaches ₦1,000.
      </p>
    </section>
  );
}
