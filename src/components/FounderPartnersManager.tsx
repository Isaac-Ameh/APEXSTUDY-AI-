import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  createFounderPartnerApi,
  deleteFounderPartnerApi,
  fetchFounderPartnersApi,
  FounderPartnersResponse,
  FounderPartnerStats,
  markFounderPartnerPaidApi,
  PartnerType,
  resendFounderPartnerInviteApi,
  updateFounderPartnerApi,
} from '../lib/api';
import { buildPartnerReferralLink } from '../lib/referrals';

function formatNgn(amount: number): string {
  return `₦${Math.round(amount).toLocaleString('en-NG')}`;
}

export function FounderPartnersManager() {
  const [data, setData] = useState<FounderPartnersResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [showAddForm, setShowAddForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [busyPartnerId, setBusyPartnerId] = useState<string | null>(null);
  const [confirmDeletePartner, setConfirmDeletePartner] = useState<FounderPartnerStats | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [partnerType, setPartnerType] = useState<PartnerType>('ambassador');
  const [institution, setInstitution] = useState('');
  const [whatsappPhone, setWhatsappPhone] = useState('');
  const [commissionRate, setCommissionRate] = useState('20');

  const loadPartners = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchFounderPartnersApi();
      setData(res);
    } catch {
      // Non-fatal in founder panel
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPartners();
  }, [loadPartners]);

  const handleAddPartner = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setNotice(null);
    const cleanedCode = code.trim().toUpperCase().replace(/\s+/g, '');
    if (!name.trim() || !email.trim() || !cleanedCode) {
      setFormError('Name, email, and referral code are required.');
      return;
    }
    setSubmitting(true);
    try {
      const created = await createFounderPartnerApi({
        name: name.trim(),
        email: email.trim().toLowerCase(),
        code: cleanedCode,
        partnerType,
        institution: institution.trim(),
        whatsappPhone: whatsappPhone.trim(),
        commissionRate: Number(commissionRate) || 20,
      });
      const addedName = name.trim();
      setName('');
      setEmail('');
      setCode('');
      setInstitution('');
      setWhatsappPhone('');
      setCommissionRate('20');
      setShowAddForm(false);
      setNotice(
        created.inviteEmailSent
          ? `Added ${addedName} (${cleanedCode}) and emailed their activation invite from hello@apexstudyai.com.ng.`
          : `Added ${addedName} (${cleanedCode}). When they sign in with their email, their private Partner tab unlocks to accept the Partner Agreement.`
      );
      await loadPartners();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to add partner.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (partner: FounderPartnerStats) => {
    setBusyPartnerId(partner.id);
    setNotice(null);
    try {
      await updateFounderPartnerApi(partner.id, { active: !partner.active });
      await loadPartners();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to update partner status.');
    } finally {
      setBusyPartnerId(null);
    }
  };

  const handleMarkPaid = async (partner: FounderPartnerStats) => {
    setBusyPartnerId(partner.id);
    setNotice(null);
    setFormError(null);
    try {
      const res = await markFounderPartnerPaidApi(partner.id);
      setNotice(`Marked ${formatNgn(res.totalPaidNgn)} as paid for ${partner.name}.`);
      await loadPartners();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to mark commissions paid.');
    } finally {
      setBusyPartnerId(null);
    }
  };

  const handleResendInvite = async (partner: FounderPartnerStats) => {
    setBusyPartnerId(partner.id);
    setNotice(null);
    setFormError(null);
    try {
      await resendFounderPartnerInviteApi(partner.id);
      setNotice(`Sent Partner activation invite email to ${partner.email}.`);
      await loadPartners();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to send invite email right now.');
    } finally {
      setBusyPartnerId(null);
    }
  };

  const handleDeletePartner = async (partner: FounderPartnerStats) => {
    setBusyPartnerId(partner.id);
    setNotice(null);
    setFormError(null);
    try {
      const res = await deleteFounderPartnerApi(partner.id);
      setConfirmDeletePartner(null);
      setNotice(
        res.emailSent
          ? `Removed ${partner.name} (${partner.code}) and emailed a courtesy notice to ${partner.email}.`
          : `Removed ${partner.name} (${partner.code}) from the partner program.`
      );
      await loadPartners();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to delete partner.');
    } finally {
      setBusyPartnerId(null);
    }
  };

  const handleCopyPartnerLink = async (partner: FounderPartnerStats) => {
    try {
      await navigator.clipboard.writeText(buildPartnerReferralLink(partner.code));
      setCopiedId(partner.id);
      window.setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // Clipboard blocked
    }
  };

  return (
    <div className="flex flex-col gap-3 pt-3 border-t border-light-outline-variant/70 dark:border-dark-outline-variant/70">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex flex-col gap-0.5">
          <h3 className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
            Campus Ambassadors &amp; Tutorial Partners
          </h3>
          <p className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {data
              ? `${data.summary.activePartners} active · ${data.summary.totalReferredSignups} referred signups · ${data.summary.totalPaidUpgrades} first upgrades · ${formatNgn(data.summary.totalPendingPayoutNgn)} owed`
              : 'Students get 10% off 1st upgrade · Partners earn a one-time commission on that first payment'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setShowAddForm((v) => !v);
            setFormError(null);
          }}
          className="w-full sm:w-auto min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-4 py-1.5 font-label text-xs hover:opacity-95 transition-opacity whitespace-nowrap shrink-0"
        >
          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
            {showAddForm ? 'close' : 'person_add'}
          </span>
          <span>{showAddForm ? 'Cancel' : 'Add partner'}</span>
        </button>
      </div>

      {data && !data.tablesReady && (
        <div className="rounded-DEFAULT border border-amber-500/40 bg-amber-50/80 dark:bg-amber-950/30 px-3.5 py-2.5 font-body text-xs text-amber-950 dark:text-amber-100">
          Run the latest <code className="font-mono">server/db/schema.sql</code> in Supabase SQL Editor to create the <code className="font-mono">referral_partners</code> and <code className="font-mono">referral_commissions</code> tables for permanent cloud storage.
        </div>
      )}

      {notice && (
        <p role="status" className="font-body text-xs text-light-primary dark:text-dark-primary">
          {notice}
        </p>
      )}
      {formError && (
        <p role="alert" className="font-body text-xs text-light-error dark:text-dark-error">
          {formError}
        </p>
      )}

      {confirmDeletePartner && (
        <div
          role="alertdialog"
          aria-label="Confirm partner removal"
          className="rounded-DEFAULT border border-light-error/40 bg-light-error-container/50 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex flex-col gap-0.5 text-xs text-light-on-error-container">
            <span className="font-label">
              Remove {confirmDeletePartner.name} ({confirmDeletePartner.code})?
            </span>
            <span className="font-body">
              This permanently removes their Partner tab access and referral code, and sends a polite closure email to {confirmDeletePartner.email}.
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={busyPartnerId === confirmDeletePartner.id}
              onClick={() => setConfirmDeletePartner(null)}
              className="min-h-[34px] rounded-full border border-light-outline-variant bg-light-surface px-3.5 py-1 font-label text-xs text-light-on-surface"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busyPartnerId === confirmDeletePartner.id}
              onClick={() => void handleDeletePartner(confirmDeletePartner)}
              className="min-h-[34px] rounded-full bg-light-error text-light-on-error px-3.5 py-1 font-label text-xs disabled:opacity-60"
            >
              {busyPartnerId === confirmDeletePartner.id ? 'Removing…' : 'Remove & email'}
            </button>
          </div>
        </div>
      )}

      {showAddForm && (
        <form
          onSubmit={(e) => void handleAddPartner(e)}
          className="rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container p-4 flex flex-col gap-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <label className="flex flex-col gap-1">
              <span className="font-label text-xs text-light-on-surface dark:text-dark-on-surface">
                Partner or tutorial name *
              </span>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Chisom Okafor or BioTutors"
                className="min-h-[40px] rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-3 py-1.5 font-body text-xs text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:outline-none"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-label text-xs text-light-on-surface dark:text-dark-on-surface">
                Partner login email *
              </span>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="email@gmail.com"
                className="min-h-[40px] rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-3 py-1.5 font-body text-xs text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:outline-none"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-label text-xs text-light-on-surface dark:text-dark-on-surface">
                Unique referral code *
              </span>
              <input
                type="text"
                required
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''))}
                placeholder="e.g. CHISOM or BIOTUTORS"
                className="min-h-[40px] rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-3 py-1.5 font-mono text-xs uppercase text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:outline-none"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-label text-xs text-light-on-surface dark:text-dark-on-surface">
                Partner type
              </span>
              <select
                value={partnerType}
                onChange={(e) => setPartnerType(e.target.value as PartnerType)}
                className="min-h-[40px] rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-3 py-1.5 font-body text-xs text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:outline-none"
              >
                <option value="ambassador">Campus Ambassador</option>
                <option value="tutorial">Tutorial Centre / Tutor</option>
              </select>
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-label text-xs text-light-on-surface dark:text-dark-on-surface">
                University / Campus
              </span>
              <input
                type="text"
                value={institution}
                onChange={(e) => setInstitution(e.target.value)}
                placeholder="e.g. UNIBEN, UNILAG"
                className="min-h-[40px] rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-3 py-1.5 font-body text-xs text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:outline-none"
              />
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1">
                <span className="font-label text-xs text-light-on-surface dark:text-dark-on-surface">
                  WhatsApp
                </span>
                <input
                  type="tel"
                  value={whatsappPhone}
                  onChange={(e) => setWhatsappPhone(e.target.value)}
                  placeholder="0803..."
                  className="min-h-[40px] rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-2.5 py-1.5 font-body text-xs text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:outline-none"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-label text-xs text-light-on-surface dark:text-dark-on-surface">
                  1st-upgrade %
                </span>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={commissionRate}
                  onChange={(e) => setCommissionRate(e.target.value)}
                  className="min-h-[40px] rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container-low px-2.5 py-1.5 font-mono text-xs text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:outline-none"
                />
              </label>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 pt-1">
            <span className="font-body text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Only emails you add here will see the private Partner tab when logged in.
            </span>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[38px] rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-1.5 font-label text-xs hover:opacity-95 disabled:opacity-50 whitespace-nowrap"
            >
              {submitting ? 'Adding…' : 'Create partner'}
            </button>
          </div>
        </form>
      )}

      {loading && !data ? (
        <div className="h-20 rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container animate-pulse" />
      ) : !data || data.partners.length === 0 ? (
        <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container p-4 text-center font-body text-xs md:text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
          No ambassadors or tutorial partners added yet. Click <strong>Add partner</strong> to create a unique referral link and unlock their private Partner tab.
        </div>
      ) : (
        <div className="rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[660px]">
            <thead>
              <tr className="border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container font-label text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                <th className="py-2 px-3 font-medium">Partner</th>
                <th className="py-2 px-3 font-medium">Code &amp; Link</th>
                <th className="py-2 px-3 font-medium text-right">Signups</th>
                <th className="py-2 px-3 font-medium text-right">Paid</th>
                <th className="py-2 px-3 font-medium text-right">Owed / Earned</th>
                <th className="py-2 px-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant/60 dark:divide-dark-outline-variant/60 font-body text-xs">
              {data.partners.map((p) => {
                const isBusy = busyPartnerId === p.id;
                return (
                  <tr
                    key={p.id}
                    className={`text-light-on-surface dark:text-dark-on-surface ${
                      !p.active ? 'opacity-60' : ''
                    }`}
                  >
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-label">{p.name}</span>
                        <span className="font-label text-[10px] uppercase px-1.5 py-0.5 rounded-sm bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          {p.partnerType === 'tutorial' ? 'Tutorial' : 'Amb.'}
                        </span>
                        {p.termsAcceptedAt ? (
                          <span className="font-label text-[10px] px-1.5 py-0.5 rounded-sm bg-emerald-600/15 text-emerald-700 dark:text-emerald-300">
                            Terms signed
                          </span>
                        ) : (
                          <span className="font-label text-[10px] px-1.5 py-0.5 rounded-sm bg-amber-500/15 text-amber-700 dark:text-amber-300">
                            Pending terms
                          </span>
                        )}
                        {!p.active && (
                          <span className="font-label text-[10px] px-1.5 py-0.5 rounded-sm bg-light-error-container text-light-on-error-container">
                            Paused
                          </span>
                        )}
                      </div>
                      <div className="text-light-on-surface-variant dark:text-dark-on-surface-variant truncate max-w-[230px]">
                        {p.email}
                        {p.institution ? ` · ${p.institution}` : ''}
                      </div>
                      {p.payoutBankName && p.payoutAccountNumber ? (
                        <div className="mt-0.5 text-[11px] text-light-primary dark:text-dark-primary truncate max-w-[260px]">
                          {p.payoutBankName} · <span className="font-mono">{p.payoutAccountNumber}</span> ({p.payoutAccountName})
                        </div>
                      ) : (
                        <div className="mt-0.5 text-[11px] text-light-on-surface-variant/75 dark:text-dark-on-surface-variant/75">
                          No payout bank saved yet
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-semibold text-light-primary dark:text-dark-primary">
                          {p.code}
                        </span>
                        <span className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          ({p.commissionRate}%)
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleCopyPartnerLink(p)}
                        className="mt-0.5 font-label text-[11px] text-light-primary dark:text-dark-primary hover:underline"
                      >
                        {copiedId === p.id ? 'Link copied!' : 'Copy referral link'}
                      </button>
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">
                      {p.totalSignups}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">
                      {p.paidUpgrades}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">
                      <div className="font-label text-light-on-surface dark:text-dark-on-surface">
                        {formatNgn(p.pendingPayoutNgn)} owed
                      </div>
                      <div className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        {formatNgn(p.totalEarnedNgn)} total
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {p.pendingPayoutNgn > 0 && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleMarkPaid(p)}
                            className="px-2.5 py-1 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-[11px] hover:opacity-95 disabled:opacity-50"
                          >
                            Mark paid
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleResendInvite(p)}
                          title="Send activation invite email"
                          className="px-2.5 py-1 rounded-full border border-light-outline-variant dark:border-dark-outline-variant font-label text-[11px] text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container disabled:opacity-50"
                        >
                          {p.inviteEmailSentAt ? 'Resend invite' : 'Send invite'}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleToggleActive(p)}
                          className="px-2.5 py-1 rounded-full border border-light-outline-variant dark:border-dark-outline-variant font-label text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container disabled:opacity-50"
                        >
                          {p.active ? 'Pause' : 'Resume'}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmDeletePartner(p)}
                          title="Remove partner and send notice email"
                          className="px-2.5 py-1 rounded-full border border-light-error/35 text-light-error dark:text-dark-error font-label text-[11px] hover:bg-light-error-container/50 disabled:opacity-50"
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
