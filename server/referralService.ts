import { Request, Response } from 'express';
import crypto from 'crypto';
import { supabaseAdmin, isSupabaseConfigured } from './supabaseClient.js';
import {
  isClerkBackendEnabled,
  isMissingTableError,
  resolveVerifiedClerkEmail,
  resolveVerifiedClerkUserId,
  verifyFounderRequest,
} from './clerkAuth.js';
import {
  normalizeWhatsAppPhone,
  sendPartnerInviteEmail,
  sendPartnerRemovedEmail,
} from './emailService.js';

export type PartnerType = 'ambassador' | 'tutorial';

export interface ReferralPartnerRecord {
  id: string;
  code: string;
  name: string;
  email: string;
  partnerType: PartnerType;
  institution: string;
  whatsappPhone: string;
  commissionRate: number;
  active: boolean;
  notes: string;
  termsAcceptedAt: string | null;
  termsVersion: string | null;
  payoutBankName: string;
  payoutAccountNumber: string;
  payoutAccountName: string;
  inviteEmailSentAt: string | null;
  createdAt: string;
}

export interface ReferralCommissionRecord {
  id: string;
  partnerId: string;
  partnerCode: string;
  referredUserId: string | null;
  paymentReference: string;
  planId: string;
  billingCycle: string;
  paymentAmountNgn: number;
  commissionRate: number;
  commissionNgn: number;
  status: 'pending' | 'paid';
  paidAt: string | null;
  createdAt: string;
}

export interface FounderPartnerStats extends ReferralPartnerRecord {
  totalSignups: number;
  paidUpgrades: number;
  totalEarnedNgn: number;
  pendingPayoutNgn: number;
  paidOutNgn: number;
}

export interface PartnerSelfDashboard {
  isPartner: true;
  partner: {
    id: string;
    code: string;
    name: string;
    partnerType: PartnerType;
    institution: string;
    commissionRate: number;
    termsAcceptedAt: string | null;
    termsVersion: string | null;
    payoutBankName: string;
    payoutAccountNumber: string;
    payoutAccountName: string;
    createdAt: string;
  };
  stats: {
    totalSignups: number;
    paidUpgrades: number;
    totalEarnedNgn: number;
    pendingPayoutNgn: number;
    paidOutNgn: number;
  };
  recentReferrals: Array<{
    displayName: string;
    institution: string;
    planId: 'free' | 'pro' | 'plus';
    joinedAt: string;
  }>;
  recentCommissions: Array<{
    id: string;
    planId: string;
    billingCycle: string;
    commissionNgn: number;
    status: 'pending' | 'paid';
    createdAt: string;
    paidAt: string | null;
  }>;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const REFERRAL_CODE_RE = /^[A-Z0-9][A-Z0-9_-]{2,23}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ONBOARDING_EVENT_TYPE = 'ONBOARDING_PROFILE';
export const FIRST_UPGRADE_REFERRAL_DISCOUNT_PERCENT = 10;
export const CURRENT_PARTNER_TERMS_VERSION = '2026-v1';
export const PARTNER_MIN_PAYOUT_NGN = 1000;

export interface ReferralDiscountEligibility {
  eligible: boolean;
  discountPercent: number;
  partnerCode?: string;
  partnerName?: string;
}

export function applyReferralDiscountNgn(baseAmountNgn: number, discountPercent: number): number {
  if (!Number.isFinite(baseAmountNgn) || baseAmountNgn <= 0) return 0;
  if (!Number.isFinite(discountPercent) || discountPercent <= 0) return Math.round(baseAmountNgn);
  return Math.max(100, Math.round((baseAmountNgn * (100 - discountPercent)) / 100));
}

// In-memory fallback stores if Supabase tables have not been migrated yet
const memoryPartners = new Map<string, ReferralPartnerRecord>();
const memoryCommissions = new Map<string, ReferralCommissionRecord>();
const memoryUserAttributions = new Map<
  string,
  { userId: string; fullName: string; institution: string; planId: 'free' | 'pro' | 'plus'; referredByCode: string; joinedAt: string }
>();

export function normalizeReferralCode(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, '');
  if (!REFERRAL_CODE_RE.test(cleaned)) return null;
  return cleaned;
}

// In-memory fallback overlay if new partner columns haven't been migrated in Supabase yet
const memoryPartnerExtras = new Map<
  string,
  {
    termsAcceptedAt?: string | null;
    termsVersion?: string | null;
    payoutBankName?: string;
    payoutAccountNumber?: string;
    payoutAccountName?: string;
    inviteEmailSentAt?: string | null;
  }
>();

function isMissingColumnError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '').toLowerCase();
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    (msg.includes('column') && (msg.includes('does not exist') || msg.includes('schema cache')))
  );
}

function validateBankPayoutInput(body: {
  payoutBankName?: string;
  payoutAccountNumber?: string;
  payoutAccountName?: string;
}):
  | {
      ok: true;
      provided: boolean;
      payoutBankName: string;
      payoutAccountNumber: string;
      payoutAccountName: string;
    }
  | { ok: false; error: string } {
  const bankName = typeof body.payoutBankName === 'string' ? body.payoutBankName.trim().slice(0, 80) : '';
  const acctNumber =
    typeof body.payoutAccountNumber === 'string'
      ? body.payoutAccountNumber.replace(/\D/g, '').slice(0, 12)
      : '';
  const acctName = typeof body.payoutAccountName === 'string' ? body.payoutAccountName.trim().slice(0, 100) : '';

  const anyProvided = Boolean(bankName || acctNumber || acctName);
  if (!anyProvided) {
    return {
      ok: true,
      provided: false,
      payoutBankName: '',
      payoutAccountNumber: '',
      payoutAccountName: '',
    };
  }
  if (bankName.length < 2) {
    return { ok: false, error: 'Please select or enter your bank name (e.g. OPay, GTBank, Kuda).' };
  }
  if (!/^\d{10}$/.test(acctNumber)) {
    return { ok: false, error: 'Nigerian bank account number must be exactly 10 digits.' };
  }
  if (acctName.length < 2) {
    return { ok: false, error: 'Please enter the exact account holder name.' };
  }
  return {
    ok: true,
    provided: true,
    payoutBankName: bankName,
    payoutAccountNumber: acctNumber,
    payoutAccountName: acctName,
  };
}

function mapPartnerRow(row: Record<string, unknown>): ReferralPartnerRecord {
  const id = String(row.id);
  const extra = memoryPartnerExtras.get(id);
  return {
    id,
    code: String(row.code || '').toUpperCase(),
    name: String(row.name || 'Partner'),
    email: String(row.email || '').toLowerCase(),
    partnerType: row.partner_type === 'tutorial' ? 'tutorial' : 'ambassador',
    institution: typeof row.institution === 'string' ? row.institution : '',
    whatsappPhone: typeof row.whatsapp_phone === 'string' ? row.whatsapp_phone : '',
    commissionRate: Number(row.commission_rate || 20),
    active: Boolean(row.active),
    notes: typeof row.notes === 'string' ? row.notes : '',
    termsAcceptedAt:
      typeof row.terms_accepted_at === 'string'
        ? row.terms_accepted_at
        : extra?.termsAcceptedAt ?? null,
    termsVersion:
      typeof row.terms_version === 'string'
        ? row.terms_version
        : extra?.termsVersion ?? null,
    payoutBankName:
      typeof row.payout_bank_name === 'string' && row.payout_bank_name
        ? row.payout_bank_name
        : extra?.payoutBankName ?? '',
    payoutAccountNumber:
      typeof row.payout_account_number === 'string' && row.payout_account_number
        ? row.payout_account_number
        : extra?.payoutAccountNumber ?? '',
    payoutAccountName:
      typeof row.payout_account_name === 'string' && row.payout_account_name
        ? row.payout_account_name
        : extra?.payoutAccountName ?? '',
    inviteEmailSentAt:
      typeof row.invite_email_sent_at === 'string'
        ? row.invite_email_sent_at
        : extra?.inviteEmailSentAt ?? null,
    createdAt: String(row.created_at || new Date().toISOString()),
  };
}

function mapCommissionRow(row: Record<string, unknown>): ReferralCommissionRecord {
  return {
    id: String(row.id),
    partnerId: String(row.partner_id),
    partnerCode: String(row.partner_code || '').toUpperCase(),
    referredUserId: typeof row.referred_user_id === 'string' ? row.referred_user_id : null,
    paymentReference: String(row.payment_reference || ''),
    planId: String(row.plan_id || 'pro'),
    billingCycle: String(row.billing_cycle || 'monthly'),
    paymentAmountNgn: Number(row.payment_amount_ngn || 0),
    commissionRate: Number(row.commission_rate || 20),
    commissionNgn: Number(row.commission_ngn || 0),
    status: row.status === 'paid' ? 'paid' : 'pending',
    paidAt: typeof row.paid_at === 'string' ? row.paid_at : null,
    createdAt: String(row.created_at || new Date().toISOString()),
  };
}

function privacySafeFirstName(fullName?: string | null): string {
  const cleaned = (fullName || '').trim();
  if (!cleaned) return 'Student';
  const parts = cleaned.split(/\s+/);
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[1].charAt(0).toUpperCase()}.`;
}

export async function findActivePartnerByCode(rawCode?: string | null): Promise<ReferralPartnerRecord | null> {
  const code = normalizeReferralCode(rawCode);
  if (!code) return null;

  if (isSupabaseConfigured()) {
    const { data, error } = await supabaseAdmin
      .from('referral_partners')
      .select('*')
      .eq('code', code)
      .eq('active', true)
      .maybeSingle();

    if (!error && data) {
      return mapPartnerRow(data as Record<string, unknown>);
    }
    if (error && !isMissingTableError(error)) {
      console.warn('[Referrals] Lookup by code failed:', error.message);
    }
  }

  for (const partner of memoryPartners.values()) {
    if (partner.code === code && partner.active) return partner;
  }
  return null;
}

/**
 * Validates a student-supplied referral code against active partners and blocks self-referrals.
 * Returns the canonical uppercase partner code if valid, otherwise null.
 */
export async function resolveValidReferralAttribution(params: {
  rawCode?: string | null;
  studentEmail?: string | null;
}): Promise<string | null> {
  const partner = await findActivePartnerByCode(params.rawCode);
  if (!partner) return null;

  const studentEmailNorm = (params.studentEmail || '').trim().toLowerCase();
  if (studentEmailNorm && partner.email.toLowerCase() === studentEmailNorm) {
    // Block self-referral
    return null;
  }

  return partner.code;
}

export function trackMemoryReferralAttribution(params: {
  userId: string;
  fullName: string;
  institution: string;
  planId?: 'free' | 'pro' | 'plus';
  referredByCode: string;
}) {
  if (!memoryUserAttributions.has(params.userId)) {
    memoryUserAttributions.set(params.userId, {
      userId: params.userId,
      fullName: params.fullName,
      institution: params.institution,
      planId: params.planId || 'free',
      referredByCode: params.referredByCode,
      joinedAt: new Date().toISOString(),
    });
  }
}

/**
 * Checks whether a student is eligible for the 10% first-upgrade partner referral discount:
 * 1) Must be attributed to an active partner (and not a self-referral), AND
 * 2) Must have zero prior successful paid transactions.
 */
export async function getReferralDiscountForUser(
  userId: string
): Promise<ReferralDiscountEligibility> {
  if (!userId) return { eligible: false, discountPercent: 0 };

  let referredByCode: string | null = null;
  let studentEmail: string | null = null;
  let hasPriorPaidTx = false;

  if (isSupabaseConfigured() && UUID_RE.test(userId)) {
    // Check prior successful payments first
    try {
      const { data: priorTx, error: txErr } = await supabaseAdmin
        .from('payment_transactions')
        .select('id')
        .eq('user_id', userId)
        .eq('status', 'success')
        .limit(1)
        .maybeSingle();
      if (!txErr && priorTx?.id) {
        hasPriorPaidTx = true;
      }
    } catch {
      // Non-fatal
    }
    if (hasPriorPaidTx) {
      return { eligible: false, discountPercent: 0 };
    }

    try {
      const { data: profileRow, error } = await supabaseAdmin
        .from('user_profiles')
        .select('email, referred_by_code')
        .eq('id', userId)
        .maybeSingle();
      if (!error && profileRow) {
        studentEmail = typeof profileRow.email === 'string' ? profileRow.email : null;
        if (typeof profileRow.referred_by_code === 'string' && profileRow.referred_by_code) {
          referredByCode = normalizeReferralCode(profileRow.referred_by_code);
        }
      }
    } catch {
      // Column may not be migrated yet
    }

    if (!referredByCode) {
      try {
        const [{ data: profileEmailRow }, { data: historyRow }] = await Promise.all([
          studentEmail
            ? Promise.resolve({ data: { email: studentEmail } })
            : supabaseAdmin.from('user_profiles').select('email').eq('id', userId).maybeSingle(),
          supabaseAdmin
            .from('subscription_history')
            .select('details')
            .eq('user_id', userId)
            .eq('event_type', ONBOARDING_EVENT_TYPE)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle(),
        ]);
        if (!studentEmail && profileEmailRow && typeof profileEmailRow.email === 'string') {
          studentEmail = profileEmailRow.email;
        }
        const details = (historyRow?.details || {}) as { referredByCode?: string };
        if (typeof details.referredByCode === 'string' && details.referredByCode) {
          referredByCode = normalizeReferralCode(details.referredByCode);
        }
      } catch {
        // Non-fatal
      }
    }
  } else {
    const mem = memoryUserAttributions.get(userId);
    if (mem) {
      referredByCode = mem.referredByCode;
      for (const c of memoryCommissions.values()) {
        if (c.referredUserId === userId) {
          hasPriorPaidTx = true;
          break;
        }
      }
    }
  }

  if (hasPriorPaidTx || !referredByCode) {
    return { eligible: false, discountPercent: 0 };
  }

  const partner = await findActivePartnerByCode(referredByCode);
  if (!partner) {
    return { eligible: false, discountPercent: 0 };
  }
  if (studentEmail && partner.email.toLowerCase() === studentEmail.trim().toLowerCase()) {
    return { eligible: false, discountPercent: 0 };
  }

  return {
    eligible: true,
    discountPercent: FIRST_UPGRADE_REFERRAL_DISCOUNT_PERCENT,
    partnerCode: partner.code,
    partnerName: partner.name,
  };
}

/**
 * Automatically records a ONE-TIME partner commission when a referred student completes their
 * FIRST verified Paystack payment (calculated on the actual amount paid after any 10% discount).
 * Idempotent on paymentReference AND capped to one commission per referred student.
 */
export async function recordReferralCommissionForPayment(params: {
  userId: string;
  paymentReference: string;
  planId: 'pro' | 'plus';
  billingCycle: string;
  amountNgn: number;
}): Promise<{ recorded: boolean; commissionNgn?: number; partnerCode?: string }> {
  if (!params.paymentReference || params.amountNgn <= 0) {
    return { recorded: false };
  }

  let referredByCode: string | null = null;
  let studentEmail: string | null = null;

  if (isSupabaseConfigured() && UUID_RE.test(params.userId)) {
    // Enforce ONE-TIME commission per referred student (first paid upgrade only)
    try {
      const { data: existingUserComm, error: existErr } = await supabaseAdmin
        .from('referral_commissions')
        .select('id')
        .eq('referred_user_id', params.userId)
        .limit(1)
        .maybeSingle();
      if (!existErr && existingUserComm?.id) {
        return { recorded: false };
      }
    } catch {
      // Non-fatal if table not migrated yet
    }

    // Try dedicated column first
    try {
      const { data: profileRow, error } = await supabaseAdmin
        .from('user_profiles')
        .select('email, referred_by_code')
        .eq('id', params.userId)
        .maybeSingle();
      if (!error && profileRow) {
        studentEmail = typeof profileRow.email === 'string' ? profileRow.email : null;
        if (typeof profileRow.referred_by_code === 'string' && profileRow.referred_by_code) {
          referredByCode = normalizeReferralCode(profileRow.referred_by_code);
        }
      }
    } catch {
      // Column may not be migrated yet; fall back below
    }

    // Fallback: check subscription_history ONBOARDING_PROFILE details JSON
    if (!referredByCode) {
      try {
        const [{ data: profileEmailRow }, { data: historyRow }] = await Promise.all([
          studentEmail
            ? Promise.resolve({ data: { email: studentEmail } })
            : supabaseAdmin.from('user_profiles').select('email').eq('id', params.userId).maybeSingle(),
          supabaseAdmin
            .from('subscription_history')
            .select('details')
            .eq('user_id', params.userId)
            .eq('event_type', ONBOARDING_EVENT_TYPE)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle(),
        ]);
        if (!studentEmail && profileEmailRow && typeof profileEmailRow.email === 'string') {
          studentEmail = profileEmailRow.email;
        }
        const details = (historyRow?.details || {}) as { referredByCode?: string };
        if (typeof details.referredByCode === 'string' && details.referredByCode) {
          referredByCode = normalizeReferralCode(details.referredByCode);
        }
      } catch {
        // Non-fatal
      }
    }
  } else {
    // Enforce one-time commission in memory mode too
    for (const c of memoryCommissions.values()) {
      if (c.referredUserId === params.userId) {
        return { recorded: false };
      }
    }
    const mem = memoryUserAttributions.get(params.userId);
    if (mem) {
      referredByCode = mem.referredByCode;
      mem.planId = params.planId;
    }
  }

  if (!referredByCode) return { recorded: false };

  const partner = await findActivePartnerByCode(referredByCode);
  if (!partner) return { recorded: false };

  if (studentEmail && partner.email.toLowerCase() === studentEmail.trim().toLowerCase()) {
    return { recorded: false };
  }

  const commissionNgn = Math.round((params.amountNgn * partner.commissionRate) / 100);
  if (commissionNgn <= 0) return { recorded: false };

  if (isSupabaseConfigured() && UUID_RE.test(partner.id)) {
    try {
      const { error } = await supabaseAdmin.from('referral_commissions').upsert(
        {
          partner_id: partner.id,
          partner_code: partner.code,
          referred_user_id: UUID_RE.test(params.userId) ? params.userId : null,
          payment_reference: params.paymentReference,
          plan_id: params.planId,
          billing_cycle: params.billingCycle,
          payment_amount_ngn: Math.round(params.amountNgn),
          commission_rate: partner.commissionRate,
          commission_ngn: commissionNgn,
          status: 'pending',
        },
        { onConflict: 'payment_reference', ignoreDuplicates: true }
      );
      if (!error) {
        return { recorded: true, commissionNgn, partnerCode: partner.code };
      }
      if (!isMissingTableError(error)) {
        console.warn('[Referrals] Failed to record commission:', error.message);
      }
    } catch (err) {
      console.warn('[Referrals] Exception recording commission:', err instanceof Error ? err.message : String(err));
    }
  }

  // Fallback in-memory ledger
  if (!memoryCommissions.has(params.paymentReference)) {
    memoryCommissions.set(params.paymentReference, {
      id: `comm-${crypto.randomUUID()}`,
      partnerId: partner.id,
      partnerCode: partner.code,
      referredUserId: params.userId,
      paymentReference: params.paymentReference,
      planId: params.planId,
      billingCycle: params.billingCycle,
      paymentAmountNgn: Math.round(params.amountNgn),
      commissionRate: partner.commissionRate,
      commissionNgn,
      status: 'pending',
      paidAt: null,
      createdAt: new Date().toISOString(),
    });
  }

  return { recorded: true, commissionNgn, partnerCode: partner.code };
}

/**
 * Helper to gather referred student counts per partner code from Supabase or memory.
 */
async function collectAttributedStudents(): Promise<
  Array<{
    userId: string;
    fullName: string;
    institution: string;
    planId: 'free' | 'pro' | 'plus';
    referredByCode: string;
    joinedAt: string;
  }>
> {
  if (!isSupabaseConfigured()) {
    return Array.from(memoryUserAttributions.values());
  }

  try {
    const [profilesRes, subsRes, onboardingRes] = await Promise.all([
      supabaseAdmin
        .from('user_profiles')
        .select('id, full_name, institution, created_at')
        .order('created_at', { ascending: false })
        .limit(1000),
      supabaseAdmin.from('user_subscriptions').select('user_id, plan_id').limit(1000),
      supabaseAdmin
        .from('subscription_history')
        .select('user_id, details, created_at')
        .eq('event_type', ONBOARDING_EVENT_TYPE)
        .order('created_at', { ascending: false })
        .limit(2000),
    ]);

    const refByProfileCol = new Map<string, string>();
    try {
      const { data: extRows, error: extErr } = await supabaseAdmin
        .from('user_profiles')
        .select('id, referred_by_code')
        .not('referred_by_code', 'is', null)
        .limit(1000);
      if (!extErr && Array.isArray(extRows)) {
        for (const row of extRows) {
          const code = normalizeReferralCode(typeof row.referred_by_code === 'string' ? row.referred_by_code : null);
          if (code) refByProfileCol.set(String(row.id), code);
        }
      }
    } catch {
      // Optional column not migrated yet
    }

    const planByUser = new Map<string, 'free' | 'pro' | 'plus'>();
    if (!subsRes.error && Array.isArray(subsRes.data)) {
      for (const s of subsRes.data) {
        const pid = s.plan_id === 'pro' || s.plan_id === 'plus' ? s.plan_id : 'free';
        planByUser.set(String(s.user_id), pid);
      }
    }

    const refByHistory = new Map<string, string>();
    if (!onboardingRes.error && Array.isArray(onboardingRes.data)) {
      for (const row of onboardingRes.data) {
        const uid = String(row.user_id);
        if (refByHistory.has(uid)) continue;
        const details = (row.details || {}) as { referredByCode?: string };
        const code = normalizeReferralCode(details.referredByCode);
        if (code) refByHistory.set(uid, code);
      }
    }

    const results: Array<{
      userId: string;
      fullName: string;
      institution: string;
      planId: 'free' | 'pro' | 'plus';
      referredByCode: string;
      joinedAt: string;
    }> = [];

    if (!profilesRes.error && Array.isArray(profilesRes.data)) {
      for (const p of profilesRes.data) {
        const uid = String(p.id);
        const code = refByProfileCol.get(uid) || refByHistory.get(uid);
        if (!code) continue;
        results.push({
          userId: uid,
          fullName: String(p.full_name || 'Student'),
          institution: String(p.institution || 'University'),
          planId: planByUser.get(uid) || 'free',
          referredByCode: code,
          joinedAt: String(p.created_at || new Date().toISOString()),
        });
      }
    }
    return results;
  } catch {
    return Array.from(memoryUserAttributions.values());
  }
}

// ---------- PUBLIC ROUTE ----------

export async function handlePublicReferralLookup(req: Request, res: Response) {
  const rawCode = typeof req.query.code === 'string' ? req.query.code : '';
  const partner = await findActivePartnerByCode(rawCode);
  if (!partner) {
    return res.json({ valid: false });
  }
  return res.json({
    valid: true,
    code: partner.code,
    partnerName: partner.name,
    partnerType: partner.partnerType,
  });
}

// ---------- PARTNER SELF-SERVICE ROUTE (HIDDEN TO NON-PARTNERS) ----------

export async function handleGetMyPartnerDashboard(req: Request, res: Response) {
  const verifiedClerkUserId = await resolveVerifiedClerkUserId(req);
  if (isClerkBackendEnabled() && !verifiedClerkUserId) {
    return res.json({ isPartner: false });
  }

  const verifiedEmail = verifiedClerkUserId
    ? await resolveVerifiedClerkEmail(verifiedClerkUserId)
    : null;
  if (!verifiedEmail) {
    return res.json({ isPartner: false });
  }

  const emailLower = verifiedEmail.trim().toLowerCase();
  let partner: ReferralPartnerRecord | null = null;
  let commissions: ReferralCommissionRecord[] = [];

  if (isSupabaseConfigured()) {
    const { data, error } = await supabaseAdmin
      .from('referral_partners')
      .select('*')
      .ilike('email', emailLower)
      .eq('active', true)
      .maybeSingle();

    if (!error && data) {
      partner = mapPartnerRow(data as Record<string, unknown>);
      const { data: commRows, error: commErr } = await supabaseAdmin
        .from('referral_commissions')
        .select('*')
        .eq('partner_id', partner.id)
        .order('created_at', { ascending: false })
        .limit(50);
      if (!commErr && Array.isArray(commRows)) {
        commissions = commRows.map((r) => mapCommissionRow(r as Record<string, unknown>));
      }
    } else if (error && !isMissingTableError(error)) {
      console.warn('[Referrals] Partner lookup error:', error.message);
    }
  }

  if (!partner) {
    for (const p of memoryPartners.values()) {
      if (p.email.toLowerCase() === emailLower && p.active) {
        partner = p;
        break;
      }
    }
    if (partner) {
      commissions = Array.from(memoryCommissions.values())
        .filter((c) => c.partnerId === partner!.id)
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    }
  }

  if (!partner) {
    return res.json({ isPartner: false });
  }

  const allAttributed = await collectAttributedStudents();
  const mine = allAttributed.filter((s) => s.referredByCode === partner!.code);

  const totalEarnedNgn = commissions.reduce((sum, c) => sum + c.commissionNgn, 0);
  const pendingPayoutNgn = commissions
    .filter((c) => c.status === 'pending')
    .reduce((sum, c) => sum + c.commissionNgn, 0);
  const paidOutNgn = commissions
    .filter((c) => c.status === 'paid')
    .reduce((sum, c) => sum + c.commissionNgn, 0);

  const payload: PartnerSelfDashboard = {
    isPartner: true,
    partner: {
      id: partner.id,
      code: partner.code,
      name: partner.name,
      partnerType: partner.partnerType,
      institution: partner.institution,
      commissionRate: partner.commissionRate,
      termsAcceptedAt: partner.termsAcceptedAt,
      termsVersion: partner.termsVersion,
      payoutBankName: partner.payoutBankName,
      payoutAccountNumber: partner.payoutAccountNumber,
      payoutAccountName: partner.payoutAccountName,
      createdAt: partner.createdAt,
    },
    stats: {
      totalSignups: mine.length,
      paidUpgrades: commissions.length,
      totalEarnedNgn,
      pendingPayoutNgn,
      paidOutNgn,
    },
    recentReferrals: mine.slice(0, 20).map((s) => ({
      displayName: privacySafeFirstName(s.fullName),
      institution: s.institution,
      planId: s.planId,
      joinedAt: s.joinedAt,
    })),
    recentCommissions: commissions.slice(0, 20).map((c) => ({
      id: c.id,
      planId: c.planId,
      billingCycle: c.billingCycle,
      commissionNgn: c.commissionNgn,
      status: c.status,
      createdAt: c.createdAt,
      paidAt: c.paidAt,
    })),
  };

  return res.json(payload);
}

async function resolveAuthenticatedActivePartner(
  req: Request
): Promise<{ ok: true; partner: ReferralPartnerRecord } | { ok: false; status: number; error: string }> {
  const verifiedClerkUserId = await resolveVerifiedClerkUserId(req);
  if (isClerkBackendEnabled() && !verifiedClerkUserId) {
    return { ok: false, status: 401, error: 'Authentication required.' };
  }
  const verifiedEmail = verifiedClerkUserId
    ? await resolveVerifiedClerkEmail(verifiedClerkUserId)
    : null;
  if (!verifiedEmail) {
    return { ok: false, status: 401, error: 'Verified account email is required.' };
  }

  const emailLower = verifiedEmail.trim().toLowerCase();
  if (isSupabaseConfigured()) {
    const { data, error } = await supabaseAdmin
      .from('referral_partners')
      .select('*')
      .ilike('email', emailLower)
      .eq('active', true)
      .maybeSingle();
    if (!error && data) {
      return { ok: true, partner: mapPartnerRow(data as Record<string, unknown>) };
    }
  }

  for (const p of memoryPartners.values()) {
    if (p.email.toLowerCase() === emailLower && p.active) {
      return { ok: true, partner: p };
    }
  }
  return { ok: false, status: 403, error: 'Active partner access not found for this account.' };
}

export async function handlePartnerAcceptTerms(req: Request, res: Response) {
  const auth = await resolveAuthenticatedActivePartner(req);
  if (!auth.ok) {
    return res.status(auth.status).json({ error: auth.error });
  }

  const body = (req.body || {}) as {
    accepted?: boolean;
    payoutBankName?: string;
    payoutAccountNumber?: string;
    payoutAccountName?: string;
  };

  if (body.accepted !== true) {
    return res.status(400).json({ error: 'Please tick the box to accept the Partner Program Agreement.' });
  }

  const bankCheck = validateBankPayoutInput(body);
  if (!bankCheck.ok) {
    return res.status(400).json({ error: bankCheck.error });
  }

  const nowIso = new Date().toISOString();
  const patch: Record<string, unknown> = {
    terms_accepted_at: nowIso,
    terms_version: CURRENT_PARTNER_TERMS_VERSION,
    updated_at: nowIso,
  };
  if (bankCheck.provided) {
    patch.payout_bank_name = bankCheck.payoutBankName;
    patch.payout_account_number = bankCheck.payoutAccountNumber;
    patch.payout_account_name = bankCheck.payoutAccountName;
  }

  let persistedToSupabase = false;
  if (isSupabaseConfigured() && UUID_RE.test(auth.partner.id)) {
    const { error } = await supabaseAdmin
      .from('referral_partners')
      .update(patch)
      .eq('id', auth.partner.id);
    if (!error) {
      persistedToSupabase = true;
    } else if (!isMissingColumnError(error) && !isMissingTableError(error)) {
      return res.status(500).json({ error: error.message });
    }
  }

  // Keep memory overlay / store synchronized
  const prevExtra = memoryPartnerExtras.get(auth.partner.id) || {};
  memoryPartnerExtras.set(auth.partner.id, {
    ...prevExtra,
    termsAcceptedAt: nowIso,
    termsVersion: CURRENT_PARTNER_TERMS_VERSION,
    ...(bankCheck.provided
      ? {
          payoutBankName: bankCheck.payoutBankName,
          payoutAccountNumber: bankCheck.payoutAccountNumber,
          payoutAccountName: bankCheck.payoutAccountName,
        }
      : {}),
  });

  const memPartner = memoryPartners.get(auth.partner.id);
  if (memPartner) {
    memPartner.termsAcceptedAt = nowIso;
    memPartner.termsVersion = CURRENT_PARTNER_TERMS_VERSION;
    if (bankCheck.provided) {
      memPartner.payoutBankName = bankCheck.payoutBankName;
      memPartner.payoutAccountNumber = bankCheck.payoutAccountNumber;
      memPartner.payoutAccountName = bankCheck.payoutAccountName;
    }
  }

  return res.json({
    ok: true,
    termsAcceptedAt: nowIso,
    termsVersion: CURRENT_PARTNER_TERMS_VERSION,
    persistedToSupabase,
  });
}

export async function handlePartnerUpdatePayoutDetails(req: Request, res: Response) {
  const auth = await resolveAuthenticatedActivePartner(req);
  if (!auth.ok) {
    return res.status(auth.status).json({ error: auth.error });
  }

  const body = (req.body || {}) as {
    payoutBankName?: string;
    payoutAccountNumber?: string;
    payoutAccountName?: string;
  };

  const bankCheck = validateBankPayoutInput(body);
  if (!bankCheck.ok) {
    return res.status(400).json({ error: bankCheck.error });
  }
  if (!bankCheck.provided) {
    return res.status(400).json({ error: 'Please provide your bank name, 10-digit account number, and account name.' });
  }

  const nowIso = new Date().toISOString();
  if (isSupabaseConfigured() && UUID_RE.test(auth.partner.id)) {
    const { error } = await supabaseAdmin
      .from('referral_partners')
      .update({
        payout_bank_name: bankCheck.payoutBankName,
        payout_account_number: bankCheck.payoutAccountNumber,
        payout_account_name: bankCheck.payoutAccountName,
        updated_at: nowIso,
      })
      .eq('id', auth.partner.id);
    if (error && !isMissingColumnError(error) && !isMissingTableError(error)) {
      return res.status(500).json({ error: error.message });
    }
  }

  const prevExtra = memoryPartnerExtras.get(auth.partner.id) || {};
  memoryPartnerExtras.set(auth.partner.id, {
    ...prevExtra,
    payoutBankName: bankCheck.payoutBankName,
    payoutAccountNumber: bankCheck.payoutAccountNumber,
    payoutAccountName: bankCheck.payoutAccountName,
  });

  const memPartner = memoryPartners.get(auth.partner.id);
  if (memPartner) {
    memPartner.payoutBankName = bankCheck.payoutBankName;
    memPartner.payoutAccountNumber = bankCheck.payoutAccountNumber;
    memPartner.payoutAccountName = bankCheck.payoutAccountName;
  }

  return res.json({
    ok: true,
    payoutBankName: bankCheck.payoutBankName,
    payoutAccountNumber: bankCheck.payoutAccountNumber,
    payoutAccountName: bankCheck.payoutAccountName,
  });
}

// ---------- FOUNDER-ONLY ADMIN ROUTES ----------

export async function handleAdminListPartners(req: Request, res: Response) {
  const founderCheck = await verifyFounderRequest(req);
  if (!founderCheck.ok) {
    return res.status(founderCheck.status).json({ error: founderCheck.error });
  }

  let partners: ReferralPartnerRecord[] = [];
  let commissions: ReferralCommissionRecord[] = [];
  let source: 'supabase' | 'memory' = 'memory';
  let tablesReady = true;

  if (isSupabaseConfigured()) {
    const [pRes, cRes] = await Promise.all([
      supabaseAdmin.from('referral_partners').select('*').order('created_at', { ascending: false }).limit(200),
      supabaseAdmin.from('referral_commissions').select('*').order('created_at', { ascending: false }).limit(1000),
    ]);

    if (!pRes.error && Array.isArray(pRes.data)) {
      source = 'supabase';
      partners = pRes.data.map((r) => mapPartnerRow(r as Record<string, unknown>));
      if (!cRes.error && Array.isArray(cRes.data)) {
        commissions = cRes.data.map((r) => mapCommissionRow(r as Record<string, unknown>));
      } else if (cRes.error && isMissingTableError(cRes.error)) {
        tablesReady = false;
      }
    } else if (pRes.error && isMissingTableError(pRes.error)) {
      tablesReady = false;
      partners = Array.from(memoryPartners.values()).sort(
        (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
      );
      commissions = Array.from(memoryCommissions.values());
    } else if (pRes.error) {
      return res.status(500).json({ error: pRes.error.message });
    }
  } else {
    partners = Array.from(memoryPartners.values()).sort(
      (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
    );
    commissions = Array.from(memoryCommissions.values());
  }

  const attributed = await collectAttributedStudents();
  const signupsByCode = new Map<string, number>();
  for (const s of attributed) {
    signupsByCode.set(s.referredByCode, (signupsByCode.get(s.referredByCode) || 0) + 1);
  }

  const partnerStats: FounderPartnerStats[] = partners.map((p) => {
    const pComms = commissions.filter((c) => c.partnerId === p.id || c.partnerCode === p.code);
    const totalEarnedNgn = pComms.reduce((sum, c) => sum + c.commissionNgn, 0);
    const pendingPayoutNgn = pComms
      .filter((c) => c.status === 'pending')
      .reduce((sum, c) => sum + c.commissionNgn, 0);
    const paidOutNgn = pComms
      .filter((c) => c.status === 'paid')
      .reduce((sum, c) => sum + c.commissionNgn, 0);

    return {
      ...p,
      totalSignups: signupsByCode.get(p.code) || 0,
      paidUpgrades: pComms.length,
      totalEarnedNgn,
      pendingPayoutNgn,
      paidOutNgn,
    };
  });

  return res.json({
    ok: true,
    source,
    tablesReady,
    summary: {
      totalPartners: partnerStats.length,
      activePartners: partnerStats.filter((p) => p.active).length,
      totalReferredSignups: partnerStats.reduce((sum, p) => sum + p.totalSignups, 0),
      totalPaidUpgrades: partnerStats.reduce((sum, p) => sum + p.paidUpgrades, 0),
      totalPendingPayoutNgn: partnerStats.reduce((sum, p) => sum + p.pendingPayoutNgn, 0),
      totalPaidOutNgn: partnerStats.reduce((sum, p) => sum + p.paidOutNgn, 0),
    },
    partners: partnerStats,
  });
}

export async function handleAdminCreatePartner(req: Request, res: Response) {
  const founderCheck = await verifyFounderRequest(req);
  if (!founderCheck.ok) {
    return res.status(founderCheck.status).json({ error: founderCheck.error });
  }

  const body = (req.body || {}) as {
    name?: string;
    email?: string;
    code?: string;
    partnerType?: string;
    institution?: string;
    whatsappPhone?: string;
    commissionRate?: number;
    notes?: string;
  };

  const name = (body.name || '').trim().slice(0, 100);
  const email = (body.email || '').trim().toLowerCase();
  const code = normalizeReferralCode(body.code);
  const partnerType: PartnerType = body.partnerType === 'tutorial' ? 'tutorial' : 'ambassador';
  const institution = (body.institution || '').trim().slice(0, 120);
  const notes = (body.notes || '').trim().slice(0, 300);
  const rawPhone = (body.whatsappPhone || '').trim();
  const whatsappPhone = rawPhone ? normalizeWhatsAppPhone(rawPhone) || rawPhone.slice(0, 24) : '';
  const parsedRate = Number(body.commissionRate ?? 20);
  const commissionRate = Number.isFinite(parsedRate) ? Math.min(50, Math.max(1, Math.round(parsedRate))) : 20;

  if (!name) {
    return res.status(400).json({ error: 'Partner name is required.' });
  }
  if (!EMAIL_RE.test(email)) {
    return res.status(400).json({ error: 'A valid partner email is required.' });
  }
  if (!code) {
    return res.status(400).json({
      error: 'Referral code must be 3–24 letters/numbers (e.g. CHISOM, BIOTUTORS, UNIBEN24).',
    });
  }

  if (isSupabaseConfigured()) {
    const { data, error } = await supabaseAdmin
      .from('referral_partners')
      .insert({
        code,
        name,
        email,
        partner_type: partnerType,
        institution,
        whatsapp_phone: whatsappPhone,
        commission_rate: commissionRate,
        active: true,
        notes,
      })
      .select('*')
      .single();

    if (!error && data) {
      const createdPartner = mapPartnerRow(data as Record<string, unknown>);
      const inviteEmailSent = await sendPartnerInviteEmail({
        toEmail: createdPartner.email,
        partnerName: createdPartner.name,
        partnerType: createdPartner.partnerType,
        partnerCode: createdPartner.code,
        commissionRate: createdPartner.commissionRate,
      }).catch(() => false);

      if (inviteEmailSent) {
        const sentAt = new Date().toISOString();
        createdPartner.inviteEmailSentAt = sentAt;
        memoryPartnerExtras.set(createdPartner.id, {
          ...(memoryPartnerExtras.get(createdPartner.id) || {}),
          inviteEmailSentAt: sentAt,
        });
        await supabaseAdmin
          .from('referral_partners')
          .update({ invite_email_sent_at: sentAt })
          .eq('id', createdPartner.id)
          .then(() => undefined, () => undefined);
      }

      return res.status(201).json({
        ok: true,
        partner: createdPartner,
        inviteEmailSent,
      });
    }
    if (error && !isMissingTableError(error)) {
      if (error.code === '23505') {
        return res.status(409).json({ error: 'A partner with that referral code or email already exists.' });
      }
      return res.status(500).json({ error: error.message });
    }
  }

  for (const existing of memoryPartners.values()) {
    if (existing.code === code || existing.email === email) {
      return res.status(409).json({ error: 'A partner with that referral code or email already exists.' });
    }
  }

  const created: ReferralPartnerRecord = {
    id: crypto.randomUUID(),
    code,
    name,
    email,
    partnerType,
    institution,
    whatsappPhone,
    commissionRate,
    active: true,
    notes,
    termsAcceptedAt: null,
    termsVersion: null,
    payoutBankName: '',
    payoutAccountNumber: '',
    payoutAccountName: '',
    inviteEmailSentAt: null,
    createdAt: new Date().toISOString(),
  };
  const inviteEmailSent = await sendPartnerInviteEmail({
    toEmail: created.email,
    partnerName: created.name,
    partnerType: created.partnerType,
    partnerCode: created.code,
    commissionRate: created.commissionRate,
  }).catch(() => false);
  if (inviteEmailSent) {
    created.inviteEmailSentAt = new Date().toISOString();
  }
  memoryPartners.set(created.id, created);
  return res.status(201).json({ ok: true, partner: created, inviteEmailSent, storage: 'memory' });
}

export async function handleAdminResendPartnerInvite(req: Request, res: Response) {
  const founderCheck = await verifyFounderRequest(req);
  if (!founderCheck.ok) {
    return res.status(founderCheck.status).json({ error: founderCheck.error });
  }

  const partnerId = String(req.params.id || '').trim();
  if (!partnerId) {
    return res.status(400).json({ error: 'Partner ID is required.' });
  }

  let partner: ReferralPartnerRecord | null = null;
  if (isSupabaseConfigured() && UUID_RE.test(partnerId)) {
    const { data, error } = await supabaseAdmin
      .from('referral_partners')
      .select('*')
      .eq('id', partnerId)
      .maybeSingle();
    if (!error && data) {
      partner = mapPartnerRow(data as Record<string, unknown>);
    }
  }
  if (!partner) {
    partner = memoryPartners.get(partnerId) || null;
  }
  if (!partner) {
    return res.status(404).json({ error: 'Partner not found.' });
  }

  const sent = await sendPartnerInviteEmail({
    toEmail: partner.email,
    partnerName: partner.name,
    partnerType: partner.partnerType,
    partnerCode: partner.code,
    commissionRate: partner.commissionRate,
  }).catch(() => false);

  if (!sent) {
    return res.status(503).json({
      error: 'Could not send invite email. Confirm RESEND_API_KEY is active on your server.',
    });
  }

  const sentAt = new Date().toISOString();
  memoryPartnerExtras.set(partner.id, {
    ...(memoryPartnerExtras.get(partner.id) || {}),
    inviteEmailSentAt: sentAt,
  });
  const mem = memoryPartners.get(partner.id);
  if (mem) mem.inviteEmailSentAt = sentAt;

  if (isSupabaseConfigured() && UUID_RE.test(partner.id)) {
    await supabaseAdmin
      .from('referral_partners')
      .update({ invite_email_sent_at: sentAt })
      .eq('id', partner.id)
      .then(() => undefined, () => undefined);
  }

  return res.json({ ok: true, inviteEmailSent: true, inviteEmailSentAt: sentAt });
}

export async function handleAdminUpdatePartner(req: Request, res: Response) {
  const founderCheck = await verifyFounderRequest(req);
  if (!founderCheck.ok) {
    return res.status(founderCheck.status).json({ error: founderCheck.error });
  }

  const partnerId = String(req.params.id || '').trim();
  if (!partnerId) {
    return res.status(400).json({ error: 'Partner ID is required.' });
  }

  const body = (req.body || {}) as {
    active?: boolean;
    commissionRate?: number;
    institution?: string;
    whatsappPhone?: string;
    notes?: string;
  };

  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (typeof body.active === 'boolean') patch.active = body.active;
  if (typeof body.commissionRate === 'number' && Number.isFinite(body.commissionRate)) {
    patch.commission_rate = Math.min(50, Math.max(1, Math.round(body.commissionRate)));
  }
  if (typeof body.institution === 'string') patch.institution = body.institution.trim().slice(0, 120);
  if (typeof body.whatsappPhone === 'string') {
    const trimmed = body.whatsappPhone.trim();
    patch.whatsapp_phone = trimmed ? normalizeWhatsAppPhone(trimmed) || trimmed.slice(0, 24) : '';
  }
  if (typeof body.notes === 'string') patch.notes = body.notes.trim().slice(0, 300);

  if (isSupabaseConfigured() && UUID_RE.test(partnerId)) {
    const { data, error } = await supabaseAdmin
      .from('referral_partners')
      .update(patch)
      .eq('id', partnerId)
      .select('*')
      .maybeSingle();

    if (!error && data) {
      return res.json({ ok: true, partner: mapPartnerRow(data as Record<string, unknown>) });
    }
    if (error && !isMissingTableError(error)) {
      return res.status(500).json({ error: error.message });
    }
  }

  const existing = memoryPartners.get(partnerId);
  if (!existing) {
    return res.status(404).json({ error: 'Partner not found.' });
  }
  const updated: ReferralPartnerRecord = {
    ...existing,
    active: typeof body.active === 'boolean' ? body.active : existing.active,
    commissionRate:
      typeof patch.commission_rate === 'number' ? patch.commission_rate : existing.commissionRate,
    institution: typeof patch.institution === 'string' ? patch.institution : existing.institution,
    whatsappPhone: typeof patch.whatsapp_phone === 'string' ? patch.whatsapp_phone : existing.whatsappPhone,
    notes: typeof patch.notes === 'string' ? patch.notes : existing.notes,
  };
  memoryPartners.set(partnerId, updated);
  return res.json({ ok: true, partner: updated });
}

export async function handleAdminMarkPartnerPaid(req: Request, res: Response) {
  const founderCheck = await verifyFounderRequest(req);
  if (!founderCheck.ok) {
    return res.status(founderCheck.status).json({ error: founderCheck.error });
  }

  const partnerId = String(req.params.id || '').trim();
  if (!partnerId) {
    return res.status(400).json({ error: 'Partner ID is required.' });
  }

  const paidAt = new Date().toISOString();

  if (isSupabaseConfigured() && UUID_RE.test(partnerId)) {
    const { data, error } = await supabaseAdmin
      .from('referral_commissions')
      .update({ status: 'paid', paid_at: paidAt })
      .eq('partner_id', partnerId)
      .eq('status', 'pending')
      .select('id, commission_ngn');

    if (!error && Array.isArray(data)) {
      const totalPaidNgn = data.reduce((sum, row) => sum + Number(row.commission_ngn || 0), 0);
      return res.json({ ok: true, count: data.length, totalPaidNgn, paidAt });
    }
    if (error && !isMissingTableError(error)) {
      return res.status(500).json({ error: error.message });
    }
  }

  let count = 0;
  let totalPaidNgn = 0;
  for (const comm of memoryCommissions.values()) {
    if (comm.partnerId === partnerId && comm.status === 'pending') {
      comm.status = 'paid';
      comm.paidAt = paidAt;
      count += 1;
      totalPaidNgn += comm.commissionNgn;
    }
  }
  return res.json({ ok: true, count, totalPaidNgn, paidAt });
}

export async function handleAdminDeletePartner(req: Request, res: Response) {
  const founderCheck = await verifyFounderRequest(req);
  if (!founderCheck.ok) {
    return res.status(founderCheck.status).json({ error: founderCheck.error });
  }

  const partnerId = String(req.params.id || '').trim();
  if (!partnerId) {
    return res.status(400).json({ error: 'Partner ID is required.' });
  }

  let partner: ReferralPartnerRecord | null = null;
  let deletedFromSupabase = false;

  if (isSupabaseConfigured() && UUID_RE.test(partnerId)) {
    const { data: existingRow, error: fetchErr } = await supabaseAdmin
      .from('referral_partners')
      .select('*')
      .eq('id', partnerId)
      .maybeSingle();

    if (!fetchErr && existingRow) {
      partner = mapPartnerRow(existingRow as Record<string, unknown>);
      const { error: delErr } = await supabaseAdmin
        .from('referral_partners')
        .delete()
        .eq('id', partnerId);
      if (delErr && !isMissingTableError(delErr)) {
        return res.status(500).json({ error: delErr.message });
      }
      deletedFromSupabase = !delErr;
    } else if (fetchErr && !isMissingTableError(fetchErr)) {
      return res.status(500).json({ error: fetchErr.message });
    }
  }

  const memPartner = memoryPartners.get(partnerId);
  if (!partner && memPartner) {
    partner = memPartner;
  }
  memoryPartners.delete(partnerId);
  memoryPartnerExtras.delete(partnerId);

  if (!partner && !deletedFromSupabase) {
    return res.status(404).json({ error: 'Partner not found.' });
  }

  for (const [ref, comm] of memoryCommissions.entries()) {
    if (comm.partnerId === partnerId) {
      memoryCommissions.delete(ref);
    }
  }

  let emailSent = false;
  if (partner?.email) {
    emailSent = await sendPartnerRemovedEmail({
      toEmail: partner.email,
      partnerName: partner.name,
      partnerType: partner.partnerType,
      partnerCode: partner.code,
    }).catch(() => false);
  }

  return res.json({
    ok: true,
    deleted: true,
    emailSent,
  });
}

