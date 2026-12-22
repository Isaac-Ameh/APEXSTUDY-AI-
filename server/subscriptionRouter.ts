import { Request, Response } from 'express';
import crypto from 'crypto';
import { supabaseAdmin, isSupabaseConfigured } from './supabaseClient.js';
import {
  isClerkBackendEnabled,
  isMissingTableError,
  lookupSupabaseProfileId,
  resolveVerifiedClerkEmail,
  resolveVerifiedClerkUserId,
  verifyFounderRequest,
} from './clerkAuth.js';
import {
  BillingCycle,
  PlanId,
  SUBSCRIPTION_PLANS,
  computePeriodEndDate,
  getPlanPriceNgn,
  normalizeBillingCycle,
  normalizePlanId,
} from './subscriptionEngine.js';
import {
  getUsageReportForUser,
  resolveBillingContext,
  setFallbackSubscription,
} from './usageLedger.js';
import {
  initializePaystackTransaction,
  isPaystackConfigured,
  verifyPaystackTransaction,
  verifyPaystackWebhookSignature,
} from './paystack.js';
import {
  buildFounderOutreachEmailPayload,
  isResendConfigured,
  normalizeStudyReminderTime,
  normalizeWhatsAppPhone,
  sendPlanExpiryReminderEmail,
  sendResendBatchEmails,
  sendStudyReminderEmail,
  sendWelcomeWhatsAppEmail,
} from './emailService.js';
import {
  applyReferralDiscountNgn,
  getReferralDiscountForUser,
  recordReferralCommissionForPayment,
  resolveValidReferralAttribution,
  trackMemoryReferralAttribution,
} from './referralService.js';

let loggedSchemaWarning = false;
function warnMissingSchemaOnce(detail?: string) {
  if (loggedSchemaWarning) return;
  loggedSchemaWarning = true;
  console.warn(
    `[Supabase] Tables are not created yet (${detail || 'user_profiles missing'}). Run server/db/schema.sql in your Supabase SQL Editor to enable persistent database sync.`
  );
}

// In-memory fallback stores when Supabase is not connected
const fallbackProfiles = new Map<
  string,
  { id: string; clerk_user_id: string; email: string; full_name: string; institution?: string; study_level?: string }
>();
const fallbackInvoicesByUser = new Map<
  string,
  Array<{
    id: string;
    reference: string;
    amount_ngn: number;
    currency: string;
    channel: string | null;
    status: string;
    plan_id: string;
    billing_cycle: string;
    created_at: string;
  }>
>();

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ONBOARDING_EVENT_TYPE = 'ONBOARDING_PROFILE';

interface StoredOnboardingDetails {
  completed?: boolean;
  level?: string;
  faculty?: string;
  department?: string;
  studyGoal?: string;
  learningStyle?: string;
  joinedWhatsApp?: boolean;
  whatsappPhone?: string;
  studyReminderEnabled?: boolean;
  studyReminderTime?: string;
  studyReminderTimezone?: string;
  welcomeEmailSentAt?: string;
  lastStudyReminderSentAt?: string;
  referredByCode?: string;
  referredAt?: string;
  starterCourseIds?: string[];
  completedAt?: string;
}

const fallbackOnboardingByUser = new Map<string, StoredOnboardingDetails>();

function sanitizeTimezone(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return 'Africa/Lagos';
  const candidate = raw.trim().slice(0, 64);
  if (!candidate) return 'Africa/Lagos';
  try {
    Intl.DateTimeFormat('en-US', { timeZone: candidate });
    return candidate;
  } catch {
    return 'Africa/Lagos';
  }
}

async function syncExtendedProfileColumnsBestEffort(
  userId: string,
  patch: {
    whatsapp_phone?: string | null;
    welcome_email_sent_at?: string | null;
    study_reminder_enabled?: boolean;
    study_reminder_time?: string | null;
    study_reminder_timezone?: string | null;
    last_study_reminder_sent_at?: string | null;
    referred_by_code?: string | null;
    referred_at?: string | null;
  }
): Promise<void> {
  if (!isSupabaseConfigured() || !UUID_RE.test(userId)) return;
  if (Object.keys(patch).length === 0) return;
  try {
    await supabaseAdmin
      .from('user_profiles')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('id', userId);
  } catch {
    // Non-fatal if extended columns have not been migrated in Supabase yet
  }
}

async function readExtendedProfileColumnsBestEffort(userId: string): Promise<{
  whatsappPhone?: string;
  welcomeEmailSentAt?: string;
  studyReminderEnabled?: boolean;
  studyReminderTime?: string;
  studyReminderTimezone?: string;
  lastStudyReminderSentAt?: string;
  referredByCode?: string;
} | null> {
  if (!isSupabaseConfigured() || !UUID_RE.test(userId)) return null;
  try {
    const { data, error } = await supabaseAdmin
      .from('user_profiles')
      .select(
        'whatsapp_phone, welcome_email_sent_at, study_reminder_enabled, study_reminder_time, study_reminder_timezone, last_study_reminder_sent_at, referred_by_code'
      )
      .eq('id', userId)
      .maybeSingle();
    if (error || !data) return null;
    return {
      whatsappPhone: typeof data.whatsapp_phone === 'string' && data.whatsapp_phone ? data.whatsapp_phone : undefined,
      welcomeEmailSentAt:
        typeof data.welcome_email_sent_at === 'string' && data.welcome_email_sent_at
          ? data.welcome_email_sent_at
          : undefined,
      studyReminderEnabled:
        typeof data.study_reminder_enabled === 'boolean' ? data.study_reminder_enabled : undefined,
      studyReminderTime:
        typeof data.study_reminder_time === 'string' && data.study_reminder_time
          ? data.study_reminder_time
          : undefined,
      studyReminderTimezone:
        typeof data.study_reminder_timezone === 'string' && data.study_reminder_timezone
          ? data.study_reminder_timezone
          : undefined,
      lastStudyReminderSentAt:
        typeof data.last_study_reminder_sent_at === 'string' && data.last_study_reminder_sent_at
          ? data.last_study_reminder_sent_at
          : undefined,
      referredByCode:
        typeof data.referred_by_code === 'string' && data.referred_by_code
          ? data.referred_by_code
          : undefined,
    };
  } catch {
    return null;
  }
}

async function readOnboardingFromSupabase(userId: string): Promise<StoredOnboardingDetails | null> {
  if (!isSupabaseConfigured() || !UUID_RE.test(userId)) return null;
  try {
    const { data, error } = await supabaseAdmin
      .from('subscription_history')
      .select('details')
      .eq('user_id', userId)
      .eq('event_type', ONBOARDING_EVENT_TYPE)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error || !data?.details || typeof data.details !== 'object') return null;
    return data.details as StoredOnboardingDetails;
  } catch {
    return null;
  }
}

async function saveOnboardingToSupabase(userId: string, details: StoredOnboardingDetails): Promise<boolean> {
  if (!isSupabaseConfigured() || !UUID_RE.test(userId)) return false;
  try {
    const { data: existingRows, error: fetchErr } = await supabaseAdmin
      .from('subscription_history')
      .select('id')
      .eq('user_id', userId)
      .eq('event_type', ONBOARDING_EVENT_TYPE)
      .order('created_at', { ascending: false });

    if (fetchErr) {
      console.warn('[Supabase] Onboarding profile lookup warning:', fetchErr.message);
    }

    if (existingRows && existingRows.length > 0) {
      const { error: updateErr } = await supabaseAdmin
        .from('subscription_history')
        .update({ details })
        .eq('id', existingRows[0].id);
      if (updateErr) {
        console.warn('[Supabase] Onboarding profile update warning:', updateErr.message);
        return false;
      }
      return true;
    } else {
      const { error: insertErr } = await supabaseAdmin.from('subscription_history').insert({
        user_id: userId,
        event_type: ONBOARDING_EVENT_TYPE,
        details,
      });
      if (insertErr) {
        console.warn('[Supabase] Onboarding profile insert warning:', insertErr.message);
        return false;
      }
      return true;
    }
  } catch (err) {
    console.warn('[Supabase] Non-fatal onboarding profile save warning:', err);
    return false;
  }
}

function sanitizeCallbackUrl(rawUrl: string | undefined, req: Request): string {
  const configuredOrigin = (() => {
    const rawAppUrl = (process.env.APP_URL || '').trim();
    if (!rawAppUrl || rawAppUrl.startsWith('MY_')) return null;
    try {
      return new URL(rawAppUrl).origin;
    } catch {
      return null;
    }
  })();

  const reqHost = req.get('x-forwarded-host') || req.get('host');
  const proto = (req.get('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim();
  const fallbackOrigin = reqHost ? `${proto}://${reqHost}` : configuredOrigin || '';
  if (!rawUrl || typeof rawUrl !== 'string') return fallbackOrigin;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return fallbackOrigin;
    }
    // Only permit callback redirects back to this app's own host or configured APP_URL
    const allowedHosts = new Set<string>();
    if (reqHost) allowedHosts.add(reqHost.toLowerCase());
    if (configuredOrigin) {
      allowedHosts.add(new URL(configuredOrigin).host.toLowerCase());
    }
    if (allowedHosts.size > 0 && !allowedHosts.has(parsed.host.toLowerCase())) {
      return fallbackOrigin;
    }
    return parsed.origin + parsed.pathname;
  } catch {
    return fallbackOrigin;
  }
}

async function syncPlanCatalogBestEffort() {
  if (!isSupabaseConfigured()) return;
  const rowsBase = (['free', 'pro', 'plus'] as PlanId[]).map((id) => {
    const p = SUBSCRIPTION_PLANS[id];
    return {
      id: p.id,
      name: p.name,
      monthly_price_ngn: p.monthlyPriceNgn,
      yearly_price_ngn: p.yearlyPriceNgn,
      max_workspaces: p.maxWorkspaces,
      daily_messages: p.dailyMessages,
      monthly_token_budget: p.monthlyTokenBudget,
      max_exam_frequency_weekly: p.maxExamsWeekly,
      max_upload_size_mb: p.maxUploadSizeMb,
      model_tier: p.modelTier,
    };
  });
  try {
    await supabaseAdmin.from('subscription_plans').upsert(rowsBase, { onConflict: 'id' });
  } catch {
    // Non-fatal
  }
}

async function fetchUserInvoices(userId: string) {
  if (isSupabaseConfigured() && UUID_RE.test(userId)) {
    const { data, error } = await supabaseAdmin
      .from('payment_transactions')
      .select('id, reference, amount_ngn, currency, channel, status, plan_id, billing_cycle, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(20);
    if (!error && Array.isArray(data)) {
      return data;
    }
  }
  return fallbackInvoicesByUser.get(userId) || [];
}

async function activatePaidSubscription(params: {
  userId: string;
  planId: 'pro' | 'plus';
  billingCycle: BillingCycle;
  reference: string;
  amountNgn: number;
  channel?: string | null;
  source: 'verify_endpoint' | 'paystack_webhook' | 'preview_simulation';
}) {
  const periodStart = new Date();
  const periodEnd = computePeriodEndDate(periodStart, params.billingCycle);

  if (isSupabaseConfigured() && UUID_RE.test(params.userId)) {
    await syncPlanCatalogBestEffort();

    // Idempotency check: avoid double-extending if this reference already succeeded
    const { data: existingTx } = await supabaseAdmin
      .from('payment_transactions')
      .select('id, status')
      .eq('reference', params.reference)
      .maybeSingle();

    if (existingTx?.status === 'success') {
      const { data: currentSub } = await supabaseAdmin
        .from('user_subscriptions')
        .select('plan_id, billing_cycle, renews_on, current_period_end')
        .eq('user_id', params.userId)
        .maybeSingle();
      return {
        planId: normalizePlanId(currentSub?.plan_id || params.planId),
        billingCycle: normalizeBillingCycle(currentSub?.billing_cycle || params.billingCycle),
        renewsOn: currentSub?.renews_on || currentSub?.current_period_end || periodEnd.toISOString(),
        alreadyProcessed: true,
      };
    }

    await supabaseAdmin.from('user_subscriptions').upsert(
      {
        user_id: params.userId,
        plan_id: params.planId,
        status: 'active',
        billing_cycle: params.billingCycle,
        current_period_start: periodStart.toISOString(),
        current_period_end: periodEnd.toISOString(),
        renews_on: periodEnd.toISOString(),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' }
    );

    if (existingTx?.id) {
      await supabaseAdmin
        .from('payment_transactions')
        .update({
          status: 'success',
          channel: params.channel || null,
          amount_ngn: params.amountNgn,
        })
        .eq('id', existingTx.id);
    } else {
      await supabaseAdmin.from('payment_transactions').insert({
        user_id: params.userId,
        reference: params.reference,
        amount_ngn: params.amountNgn,
        currency: 'NGN',
        channel: params.channel || (params.source === 'preview_simulation' ? 'preview' : null),
        status: 'success',
        plan_id: params.planId,
        billing_cycle: params.billingCycle,
      });
    }

    await supabaseAdmin.from('subscription_history').insert({
      user_id: params.userId,
      event_type: 'UPGRADE_SUCCESS',
      details: {
        planId: params.planId,
        billingCycle: params.billingCycle,
        reference: params.reference,
        amountNgn: params.amountNgn,
        source: params.source,
      },
    });
  } else {
    setFallbackSubscription(params.userId, {
      user_id: params.userId,
      plan_id: params.planId,
      status: 'active',
      billing_cycle: params.billingCycle,
      current_period_start: periodStart.toISOString(),
      current_period_end: periodEnd.toISOString(),
      renews_on: periodEnd.toISOString(),
    });
    const prev = fallbackInvoicesByUser.get(params.userId) || [];
    if (!prev.some((tx) => tx.reference === params.reference)) {
      prev.unshift({
        id: `tx-${Date.now()}`,
        reference: params.reference,
        amount_ngn: params.amountNgn,
        currency: 'NGN',
        channel: params.channel || 'preview',
        status: 'success',
        plan_id: params.planId,
        billing_cycle: params.billingCycle,
        created_at: new Date().toISOString(),
      });
      fallbackInvoicesByUser.set(params.userId, prev);
    }
  }

  // Record partner referral commission automatically for verified paid upgrades (idempotent by reference)
  try {
    await recordReferralCommissionForPayment({
      userId: params.userId,
      paymentReference: params.reference,
      planId: params.planId,
      billingCycle: params.billingCycle,
      amountNgn: params.amountNgn,
    });
  } catch (refErr) {
    console.warn('[Referrals] Non-fatal commission hook error:', refErr instanceof Error ? refErr.message : String(refErr));
  }

  return {
    planId: params.planId,
    billingCycle: params.billingCycle,
    renewsOn: periodEnd.toISOString(),
    alreadyProcessed: false,
  };
}

export async function handleAuthSync(req: Request, res: Response) {
  try {
    const { clerkUserId, email, fullName, institution, studyLevel, initials, referredByCode } = req.body as {
      clerkUserId: string;
      email: string;
      fullName: string;
      institution?: string;
      studyLevel?: string;
      initials?: string;
      referredByCode?: string;
    };

    const verifiedClerkUserId = await resolveVerifiedClerkUserId(req);
    if (isClerkBackendEnabled()) {
      if (!verifiedClerkUserId) {
        return res.status(401).json({ error: 'Authentication required for user sync.' });
      }
      if (clerkUserId && clerkUserId !== verifiedClerkUserId) {
        return res.status(403).json({ error: 'Authenticated Clerk user mismatch.' });
      }
    }

    const effectiveClerkUserId = verifiedClerkUserId || clerkUserId;
    const verifiedClerkEmail = verifiedClerkUserId
      ? await resolveVerifiedClerkEmail(verifiedClerkUserId)
      : null;
    const normalizedEmail = (verifiedClerkEmail || email || '').trim().toLowerCase();

    if (!effectiveClerkUserId || !normalizedEmail) {
      return res.status(400).json({ error: 'clerkUserId and email are required for sync.' });
    }

    let userId = effectiveClerkUserId;
    let savedProfile = {
      email: normalizedEmail,
      fullName: fullName || 'Student',
      institution: institution || 'University',
      studyLevel: studyLevel || 'Undergraduate',
      initials: initials || 'AS',
    };
    let syncedToSupabase = false;
    let schemaMissing = false;
    let isExistingAccount = false;

    if (isSupabaseConfigured()) {
      let { data: existingProfile, error: lookupError } = await supabaseAdmin
        .from('user_profiles')
        .select('id, email, full_name, institution, study_level, initials')
        .eq('clerk_user_id', effectiveClerkUserId)
        .maybeSingle();

      if (lookupError) {
        if (isMissingTableError(lookupError)) {
          schemaMissing = true;
          warnMissingSchemaOnce(lookupError.message);
        } else {
          console.error('[Supabase] Error looking up user profile:', lookupError.message);
          throw new Error(lookupError.message);
        }
      }

      // If no row matches this Clerk ID, securely check if an existing profile already belongs
      // to this Clerk-verified email (e.g. recreated Clerk account or test -> live migration)
      let relinkedExistingId: string | null = null;
      if (!schemaMissing && !existingProfile && verifiedClerkEmail) {
        const { data: emailMatch, error: emailLookupErr } = await supabaseAdmin
          .from('user_profiles')
          .select('id, email, full_name, institution, study_level, initials')
          .ilike('email', verifiedClerkEmail)
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (!emailLookupErr && emailMatch) {
          existingProfile = emailMatch;
          relinkedExistingId = emailMatch.id;
        }
      }

      isExistingAccount = Boolean(existingProfile);

      if (!schemaMissing) {
        const resolvedInstitution = existingProfile?.institution || institution || 'University';
        const resolvedStudyLevel = existingProfile?.study_level || studyLevel || 'Undergraduate';
        const resolvedFullName = fullName || existingProfile?.full_name || 'Student';
        const resolvedInitials = initials || existingProfile?.initials || 'AS';

        let upsertedProfile:
          | {
              id: string;
              email: string;
              full_name: string;
              institution: string | null;
              study_level: string | null;
              initials: string | null;
            }
          | null = null;
        let upsertError: { code?: string; message?: string } | null = null;

        if (relinkedExistingId) {
          const updateRes = await supabaseAdmin
            .from('user_profiles')
            .update({
              clerk_user_id: effectiveClerkUserId,
              email: normalizedEmail,
              full_name: resolvedFullName,
              institution: resolvedInstitution,
              study_level: resolvedStudyLevel,
              initials: resolvedInitials,
              updated_at: new Date().toISOString(),
            })
            .eq('id', relinkedExistingId)
            .select('id, email, full_name, institution, study_level, initials')
            .single();
          upsertedProfile = updateRes.data;
          upsertError = updateRes.error;

          if (!upsertError && upsertedProfile) {
            // Keep existing workspaces linked to the new Clerk user ID
            await supabaseAdmin
              .from('user_workspaces')
              .update({ clerk_user_id: effectiveClerkUserId })
              .eq('user_id', upsertedProfile.id);
          }
        } else {
          const upsertRes = await supabaseAdmin
            .from('user_profiles')
            .upsert(
              {
                clerk_user_id: effectiveClerkUserId,
                email: normalizedEmail,
                full_name: resolvedFullName,
                institution: resolvedInstitution,
                study_level: resolvedStudyLevel,
                initials: resolvedInitials,
                updated_at: new Date().toISOString(),
              },
              { onConflict: 'clerk_user_id' }
            )
            .select('id, email, full_name, institution, study_level, initials')
            .single();
          upsertedProfile = upsertRes.data;
          upsertError = upsertRes.error;
        }

        if (upsertError || !upsertedProfile) {
          if (isMissingTableError(upsertError)) {
            schemaMissing = true;
            warnMissingSchemaOnce(upsertError?.message);
          } else {
            console.error('[Supabase] Error upserting user profile:', upsertError?.message);
            throw new Error(upsertError?.message || 'Failed to sync user profile to Supabase.');
          }
        } else {
          userId = upsertedProfile.id;
          syncedToSupabase = true;
          savedProfile = {
            email: upsertedProfile.email,
            fullName: upsertedProfile.full_name,
            institution: upsertedProfile.institution || 'University',
            studyLevel: upsertedProfile.study_level || 'Undergraduate',
            initials: upsertedProfile.initials || 'AS',
          };
        }
      }

      if (syncedToSupabase) {
        try {
          await syncPlanCatalogBestEffort();

          const { data: existingSub } = await supabaseAdmin
            .from('user_subscriptions')
            .select('id')
            .eq('user_id', userId)
            .limit(1)
            .maybeSingle();

          const periodStart = new Date();
          const periodEnd = computePeriodEndDate(periodStart, 'monthly');

          if (!existingSub) {
            const { error: subErr } = await supabaseAdmin.from('user_subscriptions').insert({
              user_id: userId,
              plan_id: 'free',
              status: 'active',
              billing_cycle: 'monthly',
              current_period_start: periodStart.toISOString(),
              current_period_end: periodEnd.toISOString(),
              renews_on: periodEnd.toISOString(),
            });
            if (subErr) {
              console.warn('[Supabase] Non-fatal subscription init notice:', subErr.message);
            }
          }

          const { data: existingCounter } = await supabaseAdmin
            .from('user_usage_counters')
            .select('id')
            .eq('user_id', userId)
            .limit(1)
            .maybeSingle();

          if (!existingCounter) {
            const { error: cntErr } = await supabaseAdmin.from('user_usage_counters').insert({
              user_id: userId,
              billing_period_start: periodStart.toISOString(),
              billing_period_end: periodEnd.toISOString(),
              tokens_used: 0,
              messages_used: 0,
              exams_generated: 0,
            });
            if (cntErr) {
              console.warn('[Supabase] Non-fatal usage counter init notice:', cntErr.message);
            }
          }
        } catch (subInitErr: unknown) {
          const subMsg = subInitErr instanceof Error ? subInitErr.message : String(subInitErr);
          console.warn('[Supabase] Non-fatal billing initialization warning:', subMsg);
        }
      }
    }

    if (!syncedToSupabase) {
      if (fallbackProfiles.has(effectiveClerkUserId)) {
        isExistingAccount = true;
      } else {
        fallbackProfiles.set(effectiveClerkUserId, {
          id: effectiveClerkUserId,
          clerk_user_id: effectiveClerkUserId,
          email,
          full_name: savedProfile.fullName,
          institution: savedProfile.institution,
          study_level: savedProfile.studyLevel,
        });
        const periodStart = new Date();
        const periodEnd = computePeriodEndDate(periodStart, 'monthly');
        setFallbackSubscription(effectiveClerkUserId, {
          user_id: effectiveClerkUserId,
          plan_id: 'free',
          status: 'active',
          billing_cycle: 'monthly',
          current_period_start: periodStart.toISOString(),
          current_period_end: periodEnd.toISOString(),
          renews_on: periodEnd.toISOString(),
        });
      }
    }

    let onboardingDetails: StoredOnboardingDetails | null = null;
    let extendedCols: Awaited<ReturnType<typeof readExtendedProfileColumnsBestEffort>> = null;
    if (syncedToSupabase && UUID_RE.test(userId)) {
      [onboardingDetails, extendedCols] = await Promise.all([
        readOnboardingFromSupabase(userId),
        readExtendedProfileColumnsBestEffort(userId),
      ]);
    } else {
      onboardingDetails = fallbackOnboardingByUser.get(effectiveClerkUserId) || null;
    }

    // First-touch referral attribution on new accounts (validates active partner & blocks self-referral)
    let resolvedReferredByCode = onboardingDetails?.referredByCode || extendedCols?.referredByCode || undefined;
    if (!isExistingAccount && !resolvedReferredByCode && typeof referredByCode === 'string' && referredByCode.trim()) {
      const validCode = await resolveValidReferralAttribution({
        rawCode: referredByCode,
        studentEmail: normalizedEmail,
      });
      if (validCode) {
        const referredAt = new Date().toISOString();
        resolvedReferredByCode = validCode;
        const nextDetails: StoredOnboardingDetails = {
          ...(onboardingDetails || {}),
          referredByCode: validCode,
          referredAt,
        };
        onboardingDetails = nextDetails;
        if (syncedToSupabase && UUID_RE.test(userId)) {
          await saveOnboardingToSupabase(userId, nextDetails);
          await syncExtendedProfileColumnsBestEffort(userId, {
            referred_by_code: validCode,
            referred_at: referredAt,
          });
        } else {
          fallbackOnboardingByUser.set(effectiveClerkUserId, nextDetails);
          trackMemoryReferralAttribution({
            userId,
            fullName: savedProfile.fullName,
            institution: savedProfile.institution,
            referredByCode: validCode,
          });
        }
      }
    }

    // Any returning account that already existed in user_profiles should go straight to their dashboard
    const resolvedOnboardingCompleted = Boolean(onboardingDetails?.completed || isExistingAccount);
    const resolvedWhatsAppPhone =
      onboardingDetails?.whatsappPhone ?? extendedCols?.whatsappPhone ?? undefined;
    const resolvedStudyReminderEnabled =
      typeof onboardingDetails?.studyReminderEnabled === 'boolean'
        ? onboardingDetails.studyReminderEnabled
        : typeof extendedCols?.studyReminderEnabled === 'boolean'
          ? extendedCols.studyReminderEnabled
          : false;
    const resolvedStudyReminderTime =
      onboardingDetails?.studyReminderTime || extendedCols?.studyReminderTime || '20:00';
    const resolvedStudyReminderTimezone =
      onboardingDetails?.studyReminderTimezone || extendedCols?.studyReminderTimezone || 'Africa/Lagos';

    return res.json({
      ok: true,
      userId,
      isExistingAccount,
      syncedToSupabase,
      schemaMissing,
      profile: {
        ...savedProfile,
        faculty: onboardingDetails?.faculty || undefined,
        department: onboardingDetails?.department || undefined,
        studyGoal: onboardingDetails?.studyGoal || undefined,
        learningStyle: onboardingDetails?.learningStyle || undefined,
        joinedWhatsApp: Boolean(onboardingDetails?.joinedWhatsApp),
        whatsappPhone: resolvedWhatsAppPhone,
        studyReminderEnabled: resolvedStudyReminderEnabled,
        studyReminderTime: resolvedStudyReminderTime,
        studyReminderTimezone: resolvedStudyReminderTimezone,
        referredByCode: resolvedReferredByCode,
        onboardingCompleted: resolvedOnboardingCompleted,
      },
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ error: msg });
  }
}

export async function handleUpdateProfile(req: Request, res: Response) {
  try {
    const {
      clerkUserId,
      email,
      fullName,
      institution,
      studyLevel,
      initials,
      faculty,
      department,
      studyGoal,
      learningStyle,
      joinedWhatsApp,
      whatsappPhone,
      studyReminderEnabled,
      studyReminderTime,
      studyReminderTimezone,
      referredByCode,
      onboardingCompleted,
      starterCourseIds,
    } = req.body as {
      clerkUserId?: string;
      email?: string;
      fullName?: string;
      institution?: string;
      studyLevel?: string;
      initials?: string;
      faculty?: string;
      department?: string;
      studyGoal?: string;
      learningStyle?: string;
      joinedWhatsApp?: boolean;
      whatsappPhone?: string;
      studyReminderEnabled?: boolean;
      studyReminderTime?: string;
      studyReminderTimezone?: string;
      referredByCode?: string;
      onboardingCompleted?: boolean;
      starterCourseIds?: string[];
    };

    const verifiedClerkUserId = await resolveVerifiedClerkUserId(req);
    if (isClerkBackendEnabled()) {
      if (!verifiedClerkUserId) {
        return res.status(401).json({ error: 'Authentication required to update profile.' });
      }
      if (clerkUserId && clerkUserId !== verifiedClerkUserId) {
        return res.status(403).json({ error: 'Authenticated Clerk user mismatch.' });
      }
    }

    const effectiveClerkUserId = verifiedClerkUserId || clerkUserId;
    if (!effectiveClerkUserId) {
      return res.status(400).json({ error: 'clerkUserId is required.' });
    }

    const hasWhatsAppUpdate = typeof whatsappPhone === 'string';
    const normalizedWhatsApp = hasWhatsAppUpdate
      ? whatsappPhone.trim() === ''
        ? ''
        : normalizeWhatsAppPhone(whatsappPhone)
      : undefined;
    if (hasWhatsAppUpdate && whatsappPhone.trim() !== '' && !normalizedWhatsApp) {
      return res.status(400).json({
        error: 'Please enter a valid WhatsApp number (for example, 0803 123 4567 or +234 803 123 4567).',
      });
    }

    const hasReminderTimeUpdate = typeof studyReminderTime === 'string';
    const normalizedReminderTime = hasReminderTimeUpdate
      ? normalizeStudyReminderTime(studyReminderTime)
      : undefined;
    if (hasReminderTimeUpdate && studyReminderTime.trim() !== '' && !normalizedReminderTime) {
      return res.status(400).json({ error: 'Please choose a valid study reminder time.' });
    }

    const normalizedTimezone =
      typeof studyReminderTimezone === 'string' ? sanitizeTimezone(studyReminderTimezone) : undefined;

    const hasOnboardingPatch =
      typeof faculty === 'string' ||
      typeof department === 'string' ||
      typeof studyGoal === 'string' ||
      typeof learningStyle === 'string' ||
      typeof joinedWhatsApp === 'boolean' ||
      hasWhatsAppUpdate ||
      typeof studyReminderEnabled === 'boolean' ||
      hasReminderTimeUpdate ||
      typeof normalizedTimezone === 'string' ||
      typeof referredByCode === 'string' ||
      typeof onboardingCompleted === 'boolean' ||
      Array.isArray(starterCourseIds);

    if (isSupabaseConfigured()) {
      const updatePayload: Record<string, string> = {
        updated_at: new Date().toISOString(),
      };
      if (typeof email === 'string' && email.trim()) updatePayload.email = email.trim().toLowerCase();
      if (typeof fullName === 'string' && fullName.trim()) updatePayload.full_name = fullName.trim();
      if (typeof institution === 'string') updatePayload.institution = institution.trim();
      if (typeof studyLevel === 'string') updatePayload.study_level = studyLevel.trim();
      if (typeof initials === 'string' && initials.trim()) updatePayload.initials = initials.trim();

      let { data, error } = await supabaseAdmin
        .from('user_profiles')
        .update(updatePayload)
        .eq('clerk_user_id', effectiveClerkUserId)
        .select('id, email, full_name, institution, study_level, initials')
        .maybeSingle();

      // If no row matched clerk_user_id (e.g. race with initial sync), look up by Clerk-verified email
      if (!error && !data) {
        const verifiedEmail = await resolveVerifiedClerkEmail(effectiveClerkUserId);
        const fallbackEmail = (verifiedEmail || email || '').trim().toLowerCase();
        if (fallbackEmail) {
          const { data: emailRow } = await supabaseAdmin
            .from('user_profiles')
            .select('id')
            .ilike('email', fallbackEmail)
            .order('updated_at', { ascending: false })
            .limit(1)
            .maybeSingle();
          if (emailRow?.id) {
            const retryRes = await supabaseAdmin
              .from('user_profiles')
              .update({ ...updatePayload, clerk_user_id: effectiveClerkUserId })
              .eq('id', emailRow.id)
              .select('id, email, full_name, institution, study_level, initials')
              .maybeSingle();
            data = retryRes.data;
            error = retryRes.error;
          }
        }
      }

      if (error) {
        if (isMissingTableError(error)) {
          warnMissingSchemaOnce(error.message);
        } else {
          throw new Error(error.message);
        }
      } else {
        let welcomeEmailSent = false;
        if (hasOnboardingPatch && data?.id) {
          const prevOnboarding = (await readOnboardingFromSupabase(data.id)) || {};
          let newReferredCode: string | undefined;
          let newReferredAt: string | undefined;
          if (!prevOnboarding.referredByCode && typeof referredByCode === 'string' && referredByCode.trim()) {
            const validCode = await resolveValidReferralAttribution({
              rawCode: referredByCode,
              studentEmail: data.email || email,
            });
            if (validCode) {
              newReferredCode = validCode;
              newReferredAt = new Date().toISOString();
            }
          }

          const mergedOnboarding: StoredOnboardingDetails = {
            ...prevOnboarding,
            ...(typeof faculty === 'string' ? { faculty: faculty.trim() } : {}),
            ...(typeof department === 'string' ? { department: department.trim() } : {}),
            ...(typeof studyGoal === 'string' ? { studyGoal: studyGoal.trim() } : {}),
            ...(typeof learningStyle === 'string' ? { learningStyle: learningStyle.trim() } : {}),
            ...(typeof joinedWhatsApp === 'boolean' ? { joinedWhatsApp } : {}),
            ...(hasWhatsAppUpdate ? { whatsappPhone: normalizedWhatsApp || '' } : {}),
            ...(typeof studyReminderEnabled === 'boolean' ? { studyReminderEnabled } : {}),
            ...(normalizedReminderTime ? { studyReminderTime: normalizedReminderTime } : {}),
            ...(normalizedTimezone ? { studyReminderTimezone: normalizedTimezone } : {}),
            ...(newReferredCode ? { referredByCode: newReferredCode, referredAt: newReferredAt } : {}),
            ...(Array.isArray(starterCourseIds)
              ? { starterCourseIds: starterCourseIds.slice(0, 6).map(String) }
              : {}),
            ...(typeof onboardingCompleted === 'boolean'
              ? {
                  completed: onboardingCompleted,
                  completedAt: onboardingCompleted ? new Date().toISOString() : prevOnboarding.completedAt,
                }
              : {}),
          };

          // Send welcome + WhatsApp community invite email ONCE when a student finishes onboarding
          if (onboardingCompleted === true && !prevOnboarding.welcomeEmailSentAt && data.email && isResendConfigured()) {
            welcomeEmailSent = await sendWelcomeWhatsAppEmail({
              toEmail: data.email,
              studentName: data.full_name || fullName || 'Student',
              studyReminderEnabled: Boolean(mergedOnboarding.studyReminderEnabled),
              studyReminderTime: mergedOnboarding.studyReminderTime || '20:00',
            });
            if (welcomeEmailSent) {
              mergedOnboarding.welcomeEmailSentAt = new Date().toISOString();
            }
          }

          await saveOnboardingToSupabase(data.id, mergedOnboarding);

          const extendedPatch: Parameters<typeof syncExtendedProfileColumnsBestEffort>[1] = {};
          if (hasWhatsAppUpdate) extendedPatch.whatsapp_phone = normalizedWhatsApp || null;
          if (typeof studyReminderEnabled === 'boolean') {
            extendedPatch.study_reminder_enabled = studyReminderEnabled;
          }
          if (normalizedReminderTime) extendedPatch.study_reminder_time = normalizedReminderTime;
          if (normalizedTimezone) extendedPatch.study_reminder_timezone = normalizedTimezone;
          if (newReferredCode && newReferredAt) {
            extendedPatch.referred_by_code = newReferredCode;
            extendedPatch.referred_at = newReferredAt;
          }
          if (mergedOnboarding.welcomeEmailSentAt && welcomeEmailSent) {
            extendedPatch.welcome_email_sent_at = mergedOnboarding.welcomeEmailSentAt;
          }
          await syncExtendedProfileColumnsBestEffort(data.id, extendedPatch);
        }
        return res.json({
          ok: true,
          syncedToSupabase: true,
          userId: data?.id || null,
          whatsappPhone: normalizedWhatsApp,
          welcomeEmailSent,
        });
      }
    }

    const existing = fallbackProfiles.get(effectiveClerkUserId);
    if (existing) {
      fallbackProfiles.set(effectiveClerkUserId, {
        ...existing,
        email: email || existing.email,
        full_name: fullName || existing.full_name,
        institution: institution ?? existing.institution,
        study_level: studyLevel ?? existing.study_level,
      });
    }
    let welcomeEmailSent = false;
    if (hasOnboardingPatch) {
      const prevOnboarding = fallbackOnboardingByUser.get(effectiveClerkUserId) || {};
      const nextOnboarding: StoredOnboardingDetails = {
        ...prevOnboarding,
        ...(typeof faculty === 'string' ? { faculty: faculty.trim() } : {}),
        ...(typeof department === 'string' ? { department: department.trim() } : {}),
        ...(typeof studyGoal === 'string' ? { studyGoal: studyGoal.trim() } : {}),
        ...(typeof learningStyle === 'string' ? { learningStyle: learningStyle.trim() } : {}),
        ...(typeof joinedWhatsApp === 'boolean' ? { joinedWhatsApp } : {}),
        ...(hasWhatsAppUpdate ? { whatsappPhone: normalizedWhatsApp || '' } : {}),
        ...(typeof studyReminderEnabled === 'boolean' ? { studyReminderEnabled } : {}),
        ...(normalizedReminderTime ? { studyReminderTime: normalizedReminderTime } : {}),
        ...(normalizedTimezone ? { studyReminderTimezone: normalizedTimezone } : {}),
        ...(typeof onboardingCompleted === 'boolean'
          ? { completed: onboardingCompleted, completedAt: new Date().toISOString() }
          : {}),
      };
      const targetEmail = existing?.email || email || '';
      if (onboardingCompleted === true && !prevOnboarding.welcomeEmailSentAt && targetEmail && isResendConfigured()) {
        welcomeEmailSent = await sendWelcomeWhatsAppEmail({
          toEmail: targetEmail,
          studentName: existing?.full_name || fullName || 'Student',
          studyReminderEnabled: Boolean(nextOnboarding.studyReminderEnabled),
          studyReminderTime: nextOnboarding.studyReminderTime || '20:00',
        });
        if (welcomeEmailSent) {
          nextOnboarding.welcomeEmailSentAt = new Date().toISOString();
        }
      }
      fallbackOnboardingByUser.set(effectiveClerkUserId, nextOnboarding);
    }

    return res.json({
      ok: true,
      syncedToSupabase: false,
      whatsappPhone: normalizedWhatsApp,
      welcomeEmailSent,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ error: msg });
  }
}

export async function handleGetSubscriptionStatus(req: Request, res: Response) {
  try {
    const verifiedClerkUserId = await resolveVerifiedClerkUserId(req);
    if (isClerkBackendEnabled() && !verifiedClerkUserId) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    const billing = await resolveBillingContext(req);
    if (!billing) {
      return res.status(400).json({ error: 'User identifier is required.' });
    }

    const [report, invoices, referralDiscount] = await Promise.all([
      getUsageReportForUser(billing),
      fetchUserInvoices(billing.userId),
      getReferralDiscountForUser(billing.userId),
    ]);

    return res.json({
      ok: true,
      subscription: report,
      plans: SUBSCRIPTION_PLANS,
      paystackConfigured: isPaystackConfigured(),
      invoices,
      referralDiscount,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ error: msg });
  }
}

export async function handleGetInvoices(req: Request, res: Response) {
  try {
    const verifiedClerkUserId = await resolveVerifiedClerkUserId(req);
    if (isClerkBackendEnabled() && !verifiedClerkUserId) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    const billing = await resolveBillingContext(req);
    if (!billing) {
      return res.status(400).json({ error: 'User identifier is required.' });
    }

    const invoices = await fetchUserInvoices(billing.userId);
    return res.json({ ok: true, invoices });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ error: msg });
  }
}

export async function handleCheckout(req: Request, res: Response) {
  try {
    const verifiedClerkUserId = await resolveVerifiedClerkUserId(req);
    if (isClerkBackendEnabled() && !verifiedClerkUserId) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    const { userId: requestedUserId, email, planId: rawPlanId, billingCycle: rawCycle, callbackUrl } = req.body as {
      userId?: string;
      email?: string;
      planId?: string;
      billingCycle?: string;
      callbackUrl?: string;
    };

    let userId = requestedUserId || '';
    if (verifiedClerkUserId) {
      const { profileId } = await lookupSupabaseProfileId(verifiedClerkUserId);
      userId = profileId || verifiedClerkUserId;
    }

    const planId = rawPlanId === 'pro' || rawPlanId === 'plus' ? rawPlanId : null;
    const billingCycle: BillingCycle = rawCycle === 'semester' ? 'semester' : 'monthly';

    if (!userId || !email || !planId) {
      return res.status(400).json({ error: 'Missing required checkout parameters (planId must be pro or plus).' });
    }

    const baseAmountNgn = getPlanPriceNgn(planId, billingCycle);
    if (baseAmountNgn <= 0) {
      return res.status(400).json({ error: 'Invalid subscription price configuration.' });
    }

    const referralDiscount = await getReferralDiscountForUser(userId);
    const discountPercent = referralDiscount.eligible ? referralDiscount.discountPercent : 0;
    const amountNgn =
      discountPercent > 0 ? applyReferralDiscountNgn(baseAmountNgn, discountPercent) : baseAmountNgn;

    const reference = `apex_${planId}_${billingCycle}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const safeCallback = sanitizeCallbackUrl(callbackUrl, req);

    if (!isPaystackConfigured()) {
      const isProductionDeploy =
        process.env.VERCEL_ENV === 'production' || process.env.NODE_ENV === 'production';
      if (isProductionDeploy) {
        return res.status(503).json({
          error:
            'Paid plan checkout is being activated shortly. Reach out on our WhatsApp support group if you need early access.',
        });
      }
      return res.json({
        ok: true,
        simulation: true,
        reference,
        planId,
        billingCycle,
        baseAmountNgn,
        discountPercent,
        amountNgn,
        authorizationUrl: `${safeCallback}?reference=${encodeURIComponent(reference)}&simulated=true&planId=${planId}&billingCycle=${billingCycle}`,
      });
    }

    const paystackRes = await initializePaystackTransaction({
      email,
      amountNgn,
      reference,
      callbackUrl: safeCallback,
      metadata: {
        userId,
        clerkUserId: verifiedClerkUserId || undefined,
        planId,
        billingCycle,
        baseAmountNgn,
        discountPercent,
        referralPartnerCode: referralDiscount.eligible ? referralDiscount.partnerCode : undefined,
        expectedAmountNgn: amountNgn,
      },
    });

    if (!paystackRes.status || !paystackRes.data?.authorization_url) {
      return res.status(400).json({ error: paystackRes.message || 'Failed to initialize Paystack transaction.' });
    }

    if (isSupabaseConfigured() && UUID_RE.test(userId)) {
      await syncPlanCatalogBestEffort();
      await supabaseAdmin.from('payment_transactions').insert({
        user_id: userId,
        reference,
        amount_ngn: amountNgn,
        currency: 'NGN',
        status: 'pending',
        plan_id: planId,
        billing_cycle: billingCycle,
      });
    }

    return res.json({
      ok: true,
      simulation: false,
      authorizationUrl: paystackRes.data.authorization_url,
      reference,
      planId,
      billingCycle,
      baseAmountNgn,
      discountPercent,
      amountNgn,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ error: msg });
  }
}

export async function handleVerifyPayment(req: Request, res: Response) {
  try {
    const verifiedClerkUserId = await resolveVerifiedClerkUserId(req);
    if (isClerkBackendEnabled() && !verifiedClerkUserId) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    const { reference, userId: requestedUserId, planId: requestedPlanId, billingCycle: requestedCycle } = req.body as {
      reference?: string;
      userId?: string;
      planId?: string;
      billingCycle?: string;
    };

    let userId = requestedUserId || '';
    if (verifiedClerkUserId) {
      const { profileId } = await lookupSupabaseProfileId(verifiedClerkUserId);
      userId = profileId || verifiedClerkUserId;
    }

    if (!reference || !userId) {
      return res.status(400).json({ error: 'Payment reference and authenticated user are required.' });
    }

    const paystackLive = isPaystackConfigured();

    if (paystackLive) {
      // Strictly verify transaction with Paystack API; never allow client-supplied simulation bypass
      const verifyRes = await verifyPaystackTransaction(reference);
      if (!verifyRes.status || verifyRes.data?.status !== 'success') {
        return res.status(400).json({ error: 'Payment was not confirmed as successful by Paystack.' });
      }

      const meta = (verifyRes.data.metadata || {}) as Record<string, unknown>;
      const metaUserId = typeof meta.userId === 'string' ? meta.userId : '';
      const metaClerkId = typeof meta.clerkUserId === 'string' ? meta.clerkUserId : '';
      if (metaUserId && metaUserId !== userId && (!verifiedClerkUserId || metaClerkId !== verifiedClerkUserId)) {
        return res.status(403).json({ error: 'Payment reference does not belong to this account.' });
      }

      const verifiedPlanId =
        meta.planId === 'pro' || meta.planId === 'plus'
          ? meta.planId
          : requestedPlanId === 'pro' || requestedPlanId === 'plus'
            ? requestedPlanId
            : null;
      const verifiedCycle: BillingCycle =
        meta.billingCycle === 'semester' || meta.billingCycle === 'monthly'
          ? meta.billingCycle
          : requestedCycle === 'semester'
            ? 'semester'
            : 'monthly';

      if (!verifiedPlanId) {
        return res.status(400).json({ error: 'Could not determine subscription plan from Paystack transaction.' });
      }

      const baseAmountNgn = getPlanPriceNgn(verifiedPlanId, verifiedCycle);
      const referralDiscount = await getReferralDiscountForUser(userId);
      const appliedDiscount =
        referralDiscount.eligible && Number(meta.discountPercent || 0) === referralDiscount.discountPercent
          ? referralDiscount.discountPercent
          : 0;
      const expectedAmountNgn =
        appliedDiscount > 0 ? applyReferralDiscountNgn(baseAmountNgn, appliedDiscount) : baseAmountNgn;
      const paidKobo = Number(verifyRes.data.amount || 0);
      const currency = String(verifyRes.data.currency || 'NGN').toUpperCase();
      if (currency !== 'NGN' || paidKobo < expectedAmountNgn * 100) {
        return res.status(400).json({ error: 'Verified Paystack amount does not match the selected plan price.' });
      }

      const activated = await activatePaidSubscription({
        userId,
        planId: verifiedPlanId,
        billingCycle: verifiedCycle,
        reference,
        amountNgn: Math.round(paidKobo / 100),
        channel: verifyRes.data.channel || 'paystack',
        source: 'verify_endpoint',
      });

      const billing = await resolveBillingContext(req, userId);
      const usage = billing ? await getUsageReportForUser(billing) : null;
      const invoices = await fetchUserInvoices(userId);
      const nextReferralDiscount = await getReferralDiscountForUser(userId);

      return res.json({
        ok: true,
        ...activated,
        subscription: usage,
        invoices,
        referralDiscount: nextReferralDiscount,
      });
    }

    // Preview simulation mode (only allowed in non-production preview/dev when PAYSTACK_SECRET_KEY is unset)
    const isProductionDeploy =
      process.env.VERCEL_ENV === 'production' || process.env.NODE_ENV === 'production';
    if (isProductionDeploy) {
      return res.status(503).json({
        error: 'Payment verification is unavailable until Paystack billing is enabled.',
      });
    }

    const simPlanId = requestedPlanId === 'pro' || requestedPlanId === 'plus' ? requestedPlanId : null;
    const simCycle: BillingCycle = requestedCycle === 'semester' ? 'semester' : 'monthly';
    if (!simPlanId || !reference.startsWith('apex_')) {
      return res.status(400).json({ error: 'Invalid preview checkout parameters.' });
    }

    const simBaseNgn = getPlanPriceNgn(simPlanId, simCycle);
    const simDiscount = await getReferralDiscountForUser(userId);
    const expectedAmountNgn = simDiscount.eligible
      ? applyReferralDiscountNgn(simBaseNgn, simDiscount.discountPercent)
      : simBaseNgn;
    const activated = await activatePaidSubscription({
      userId,
      planId: simPlanId,
      billingCycle: simCycle,
      reference,
      amountNgn: expectedAmountNgn,
      channel: 'preview',
      source: 'preview_simulation',
    });

    const billing = await resolveBillingContext(req, userId);
    const usage = billing ? await getUsageReportForUser(billing) : null;
    const invoices = await fetchUserInvoices(userId);
    const nextReferralDiscount = await getReferralDiscountForUser(userId);

    return res.json({
      ok: true,
      simulation: true,
      ...activated,
      subscription: usage,
      invoices,
      referralDiscount: nextReferralDiscount,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ error: msg });
  }
}

export async function handlePaystackWebhook(req: Request, res: Response) {
  try {
    if (!isPaystackConfigured()) {
      return res.status(503).json({ error: 'Paystack webhook disabled (secret not configured).' });
    }

    const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;
    const signature = req.header('x-paystack-signature');
    if (!rawBody || !verifyPaystackWebhookSignature(rawBody, signature)) {
      return res.status(401).json({ error: 'Invalid Paystack webhook signature.' });
    }

    const event = req.body as {
      event?: string;
      data?: {
        status?: string;
        reference?: string;
        amount?: number;
        currency?: string;
        channel?: string;
        metadata?: Record<string, unknown>;
      };
    };

    if (event?.event === 'charge.success' && event.data?.status === 'success' && event.data.reference) {
      const meta = event.data.metadata || {};
      const userId = typeof meta.userId === 'string' ? meta.userId : '';
      const planId = meta.planId === 'pro' || meta.planId === 'plus' ? meta.planId : null;
      const billingCycle: BillingCycle = meta.billingCycle === 'semester' ? 'semester' : 'monthly';
      const paidKobo = Number(event.data.amount || 0);
      const currency = String(event.data.currency || 'NGN').toUpperCase();

      if (userId && planId) {
        const baseAmountNgn = getPlanPriceNgn(planId, billingCycle);
        const referralDiscount = await getReferralDiscountForUser(userId);
        const appliedDiscount =
          referralDiscount.eligible && Number(meta.discountPercent || 0) === referralDiscount.discountPercent
            ? referralDiscount.discountPercent
            : 0;
        const expectedAmountNgn =
          appliedDiscount > 0 ? applyReferralDiscountNgn(baseAmountNgn, appliedDiscount) : baseAmountNgn;
        if (currency === 'NGN' && paidKobo >= expectedAmountNgn * 100) {
          await activatePaidSubscription({
            userId,
            planId,
            billingCycle,
            reference: event.data.reference,
            amountNgn: Math.round(paidKobo / 100),
            channel: event.data.channel || 'paystack',
            source: 'paystack_webhook',
          });
        }
      }
    }

    return res.status(200).json({ ok: true });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[Paystack Webhook] Error:', msg);
    return res.status(500).json({ error: 'Webhook processing error.' });
  }
}

export interface FounderStudentContact {
  userId: string;
  fullName: string;
  email: string;
  whatsappPhone: string | null;
  joinedWhatsApp: boolean;
  institution: string;
  studyLevel: string;
  planId: 'free' | 'pro' | 'plus';
  studyReminderEnabled: boolean;
  studyReminderTime: string | null;
  studyReminderTimezone: string;
  welcomeEmailSentAt: string | null;
  createdAt: string;
}

export async function handleGetAdminContacts(req: Request, res: Response) {
  const founderCheck = await verifyFounderRequest(req);
  if (!founderCheck.ok) {
    return res.status(founderCheck.status).json({ error: founderCheck.error });
  }

  let source: 'supabase' | 'memory' = 'memory';
  const contacts: FounderStudentContact[] = [];

  if (isSupabaseConfigured()) {
    try {
      const [profilesRes, subsRes, onboardingRes] = await Promise.all([
        supabaseAdmin
          .from('user_profiles')
          .select('id, email, full_name, institution, study_level, created_at')
          .order('created_at', { ascending: false })
          .limit(500),
        supabaseAdmin
          .from('user_subscriptions')
          .select('user_id, plan_id, status')
          .eq('status', 'active'),
        supabaseAdmin
          .from('subscription_history')
          .select('user_id, details, created_at')
          .eq('event_type', ONBOARDING_EVENT_TYPE)
          .order('created_at', { ascending: false })
          .limit(1000),
      ]);

      // Best-effort read of extended columns in case SQL migration has been applied
      const extendedByUserId = new Map<
        string,
        {
          whatsapp_phone?: string | null;
          welcome_email_sent_at?: string | null;
          study_reminder_enabled?: boolean | null;
          study_reminder_time?: string | null;
          study_reminder_timezone?: string | null;
        }
      >();
      try {
        const extRes = await supabaseAdmin
          .from('user_profiles')
          .select(
            'id, whatsapp_phone, welcome_email_sent_at, study_reminder_enabled, study_reminder_time, study_reminder_timezone'
          )
          .limit(500);
        if (!extRes.error && Array.isArray(extRes.data)) {
          for (const row of extRes.data) {
            extendedByUserId.set(String(row.id), row);
          }
        }
      } catch {
        // Columns not yet added — onboarding history handles all fields
      }

      if (!profilesRes.error && Array.isArray(profilesRes.data)) {
        source = 'supabase';
        const planByUser = new Map<string, 'free' | 'pro' | 'plus'>();
        if (!subsRes.error && Array.isArray(subsRes.data)) {
          for (const sub of subsRes.data) {
            const p: 'free' | 'pro' | 'plus' =
              sub.plan_id === 'pro' ? 'pro' : sub.plan_id === 'plus' ? 'plus' : 'free';
            planByUser.set(String(sub.user_id), p);
          }
        }

        const onboardingByUser = new Map<string, StoredOnboardingDetails>();
        if (!onboardingRes.error && Array.isArray(onboardingRes.data)) {
          for (const row of onboardingRes.data) {
            const uid = String(row.user_id);
            if (!onboardingByUser.has(uid) && row.details && typeof row.details === 'object') {
              onboardingByUser.set(uid, row.details as StoredOnboardingDetails);
            }
          }
        }

        for (const p of profilesRes.data) {
          const uid = String(p.id);
          const ob = onboardingByUser.get(uid);
          const ext = extendedByUserId.get(uid);
          const phone =
            (typeof ob?.whatsappPhone === 'string' && ob.whatsappPhone.trim()
              ? ob.whatsappPhone.trim()
              : null) ||
            (typeof ext?.whatsapp_phone === 'string' && ext.whatsapp_phone.trim()
              ? ext.whatsapp_phone.trim()
              : null);
          const reminderEnabled =
            typeof ob?.studyReminderEnabled === 'boolean'
              ? ob.studyReminderEnabled
              : Boolean(ext?.study_reminder_enabled);
          const reminderTime =
            (typeof ob?.studyReminderTime === 'string' && ob.studyReminderTime
              ? ob.studyReminderTime
              : null) ||
            (typeof ext?.study_reminder_time === 'string' && ext.study_reminder_time
              ? ext.study_reminder_time
              : null);
          const reminderTz =
            ob?.studyReminderTimezone ||
            (typeof ext?.study_reminder_timezone === 'string' && ext.study_reminder_timezone
              ? ext.study_reminder_timezone
              : 'Africa/Lagos');
          const welcomeAt =
            ob?.welcomeEmailSentAt ||
            (typeof ext?.welcome_email_sent_at === 'string' ? ext.welcome_email_sent_at : null);

          contacts.push({
            userId: uid,
            fullName: String(p.full_name || 'Student'),
            email: String(p.email || ''),
            whatsappPhone: phone,
            joinedWhatsApp: Boolean(ob?.joinedWhatsApp),
            institution: String(p.institution || 'University'),
            studyLevel: String(p.study_level || 'Undergraduate'),
            planId: planByUser.get(uid) || 'free',
            studyReminderEnabled: reminderEnabled,
            studyReminderTime: reminderTime,
            studyReminderTimezone: reminderTz,
            welcomeEmailSentAt: welcomeAt,
            createdAt: String(p.created_at || new Date().toISOString()),
          });
        }
      }
    } catch (err) {
      console.warn('[Admin Contacts] Supabase query warning:', err instanceof Error ? err.message : String(err));
    }
  }

  if (source === 'memory') {
    for (const [clerkId, profile] of fallbackProfiles.entries()) {
      const ob = fallbackOnboardingByUser.get(clerkId);
      contacts.push({
        userId: profile.id,
        fullName: profile.full_name || 'Student',
        email: profile.email || '',
        whatsappPhone: ob?.whatsappPhone || null,
        joinedWhatsApp: Boolean(ob?.joinedWhatsApp),
        institution: profile.institution || 'University',
        studyLevel: profile.study_level || 'Undergraduate',
        planId: 'free',
        studyReminderEnabled: Boolean(ob?.studyReminderEnabled),
        studyReminderTime: ob?.studyReminderTime || null,
        studyReminderTimezone: ob?.studyReminderTimezone || 'Africa/Lagos',
        welcomeEmailSentAt: ob?.welcomeEmailSentAt || null,
        createdAt: new Date().toISOString(),
      });
    }
  }

  const withWhatsAppCount = contacts.filter((c) => Boolean(c.whatsappPhone)).length;
  const reminderOptInCount = contacts.filter((c) => c.studyReminderEnabled).length;
  const welcomeEmailsSentCount = contacts.filter((c) => Boolean(c.welcomeEmailSentAt)).length;

  return res.json({
    ok: true,
    source,
    resendConfigured: isResendConfigured(),
    summary: {
      totalUsers: contacts.length,
      withWhatsAppCount,
      reminderOptInCount,
      welcomeEmailsSentCount,
    },
    contacts,
  });
}

const OUTREACH_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_OUTREACH_BATCH_SIZE = 80;

export async function handleAdminSendContactEmails(req: Request, res: Response) {
  const founderCheck = await verifyFounderRequest(req);
  if (!founderCheck.ok) {
    return res.status(founderCheck.status).json({ error: founderCheck.error });
  }

  if (!isResendConfigured()) {
    return res.status(503).json({
      error: 'RESEND_API_KEY is not configured on this server yet.',
    });
  }

  const body = (req.body || {}) as {
    recipients?: Array<{ email?: string; fullName?: string; userId?: string }>;
    subject?: string;
    message?: string;
    includeWhatsAppButton?: boolean;
  };

  const subject = typeof body.subject === 'string' ? body.subject.trim().slice(0, 140) : '';
  const message = typeof body.message === 'string' ? body.message.trim().slice(0, 3000) : '';
  const includeWhatsAppButton = body.includeWhatsAppButton !== false;

  if (subject.length < 3) {
    return res.status(400).json({ error: 'Please enter an email subject (at least 3 characters).' });
  }
  if (message.length < 5) {
    return res.status(400).json({ error: 'Please enter a message to send.' });
  }

  const rawList = Array.isArray(body.recipients) ? body.recipients : [];
  const seenEmails = new Set<string>();
  const validRecipients: Array<{ email: string; fullName: string; userId?: string }> = [];

  for (const r of rawList) {
    const emailNorm = typeof r?.email === 'string' ? r.email.trim().toLowerCase() : '';
    if (!emailNorm || !OUTREACH_EMAIL_RE.test(emailNorm) || seenEmails.has(emailNorm)) continue;
    seenEmails.add(emailNorm);
    validRecipients.push({
      email: emailNorm,
      fullName: typeof r?.fullName === 'string' && r.fullName.trim() ? r.fullName.trim().slice(0, 100) : 'Student',
      userId: typeof r?.userId === 'string' && UUID_RE.test(r.userId) ? r.userId : undefined,
    });
    if (validRecipients.length >= MAX_OUTREACH_BATCH_SIZE) break;
  }

  if (validRecipients.length === 0) {
    return res.status(400).json({ error: 'Please select at least one student with a valid email address.' });
  }

  const batchResult = await sendResendBatchEmails(
    validRecipients.map((recipient) => ({
      emailKey: recipient.email,
      payload: buildFounderOutreachEmailPayload({
        toEmail: recipient.email,
        studentName: recipient.fullName,
        subject,
        messageBody: message,
        includeWhatsAppButton,
      }),
    }))
  );

  const sentEmails = batchResult.sentKeys;
  const sentEmailSet = new Set(sentEmails);

  if (isSupabaseConfigured() && sentEmails.length > 0) {
    const historyRows = validRecipients
      .filter((r) => sentEmailSet.has(r.email) && Boolean(r.userId))
      .map((r) => ({
        user_id: r.userId as string,
        event_type: 'FOUNDER_OUTREACH_EMAIL',
        details: { subject, includeWhatsAppButton, sentAt: new Date().toISOString() },
      }));
    if (historyRows.length > 0) {
      await supabaseAdmin
        .from('subscription_history')
        .insert(historyRows)
        .then(() => undefined, () => undefined);
    }
  }

  return res.json({
    ok: true,
    requested: validRecipients.length,
    sent: sentEmails.length,
    failed: batchResult.failedKeys.length,
    sentEmails,
    ...(batchResult.errorMessage ? { errorDetail: batchResult.errorMessage } : {}),
  });
}

function verifyCronSecret(req: Request): { ok: true } | { ok: false; status: number; error: string } {
  const expected = (process.env.CRON_SECRET || '').trim();
  if (!expected || expected.startsWith('MY_')) {
    return {
      ok: false,
      status: 503,
      error: 'CRON_SECRET is not configured on this server.',
    };
  }
  const authHeader = (req.header('authorization') || '').trim();
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : '';
  if (!bearerToken) {
    return { ok: false, status: 401, error: 'Missing Authorization Bearer token.' };
  }
  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(bearerToken, 'utf8');
  if (
    expectedBuf.length !== providedBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, providedBuf)
  ) {
    return { ok: false, status: 401, error: 'Invalid cron authorization token.' };
  }
  return { ok: true };
}

function getLocalHourForTimezone(now: Date, timezone: string): number {
  const safeTz = sanitizeTimezone(timezone);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: safeTz,
    hour: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const hourStr = parts.find((p) => p.type === 'hour')?.value || '0';
  const parsed = Number(hourStr);
  return Number.isFinite(parsed) ? parsed % 24 : 0;
}

export async function handleRunStudyRemindersCron(req: Request, res: Response) {
  const auth = verifyCronSecret(req);
  if (!auth.ok) {
    return res.status(auth.status).json({ error: auth.error });
  }

  if (!isResendConfigured()) {
    return res.status(503).json({ error: 'RESEND_API_KEY is not configured.' });
  }

  const now = new Date();
  const twentyHoursMs = 20 * 60 * 60 * 1000;
  const threeDaysMs = 72 * 60 * 60 * 1000;
  let checked = 0;
  let matched = 0;
  let sent = 0;
  let skipped = 0;
  let expiryRemindersSent = 0;

  if (isSupabaseConfigured()) {
    try {
      const [profilesRes, onboardingRes] = await Promise.all([
        supabaseAdmin.from('user_profiles').select('id, email, full_name').limit(1000),
        supabaseAdmin
          .from('subscription_history')
          .select('id, user_id, details, created_at')
          .eq('event_type', ONBOARDING_EVENT_TYPE)
          .order('created_at', { ascending: false })
          .limit(2000),
      ]);

      const profileById = new Map<string, { email: string; fullName: string }>();

      if (!profilesRes.error && Array.isArray(profilesRes.data)) {
        const latestOnboardingByUser = new Map<
          string,
          { rowId: string; details: StoredOnboardingDetails }
        >();
        if (!onboardingRes.error && Array.isArray(onboardingRes.data)) {
          for (const row of onboardingRes.data) {
            const uid = String(row.user_id);
            if (!latestOnboardingByUser.has(uid) && row.details && typeof row.details === 'object') {
              latestOnboardingByUser.set(uid, {
                rowId: String(row.id),
                details: row.details as StoredOnboardingDetails,
              });
            }
          }
        }

        for (const p of profilesRes.data) {
          const uid = String(p.id);
          const email = String(p.email || '').trim();
          const fullName = String(p.full_name || 'Student');
          if (email) profileById.set(uid, { email, fullName });

          const entry = latestOnboardingByUser.get(uid);
          if (!email || !entry?.details?.studyReminderEnabled) continue;

          checked += 1;
          const normalizedTime = normalizeStudyReminderTime(entry.details.studyReminderTime || '20:00');
          if (!normalizedTime) {
            skipped += 1;
            continue;
          }

          const targetHour = Number(normalizedTime.split(':')[0]);
          const localHour = getLocalHourForTimezone(
            now,
            entry.details.studyReminderTimezone || 'Africa/Lagos'
          );
          if (localHour !== targetHour) continue;

          if (entry.details.lastStudyReminderSentAt) {
            const lastMs = new Date(entry.details.lastStudyReminderSentAt).getTime();
            if (Number.isFinite(lastMs) && now.getTime() - lastMs < twentyHoursMs) {
              skipped += 1;
              continue;
            }
          }

          matched += 1;
          const ok = await sendStudyReminderEmail({
            toEmail: email,
            studentName: fullName,
            reminderTime: normalizedTime,
          });
          if (ok) {
            sent += 1;
            const sentAt = now.toISOString();
            const updatedDetails: StoredOnboardingDetails = {
              ...entry.details,
              lastStudyReminderSentAt: sentAt,
            };
            await supabaseAdmin
              .from('subscription_history')
              .update({ details: updatedDetails })
              .eq('id', entry.rowId);
            await syncExtendedProfileColumnsBestEffort(uid, {
              last_study_reminder_sent_at: sentAt,
            });
          } else {
            skipped += 1;
          }
        }
      }

      // Also send a friendly 3-days-before-expiry renewal email (once per billing period) for Pro & Plus users
      const [{ data: activePaidSubs }, { data: sentExpiryLogs }] = await Promise.all([
        supabaseAdmin
          .from('user_subscriptions')
          .select('user_id, plan_id, renews_on, current_period_end, status')
          .in('plan_id', ['pro', 'plus'])
          .eq('status', 'active')
          .limit(1000),
        supabaseAdmin
          .from('subscription_history')
          .select('user_id, details')
          .eq('event_type', 'EXPIRY_REMINDER_SENT')
          .order('created_at', { ascending: false })
          .limit(2000),
      ]);

      const alreadyRemindedPeriod = new Set<string>();
      if (Array.isArray(sentExpiryLogs)) {
        for (const row of sentExpiryLogs) {
          const det = (row.details || {}) as { periodEndIso?: string };
          if (det.periodEndIso) {
            alreadyRemindedPeriod.add(`${row.user_id}:${det.periodEndIso}`);
          }
        }
      }

      if (Array.isArray(activePaidSubs)) {
        for (const sub of activePaidSubs) {
          const uid = String(sub.user_id);
          const periodEndIso = String(sub.renews_on || sub.current_period_end || '');
          const endMs = Date.parse(periodEndIso);
          if (!Number.isFinite(endMs)) continue;
          const remainingMs = endMs - now.getTime();
          if (remainingMs <= 0 || remainingMs > threeDaysMs) continue;

          const dedupeKey = `${uid}:${periodEndIso}`;
          if (alreadyRemindedPeriod.has(dedupeKey)) continue;

          const profile = profileById.get(uid);
          if (!profile?.email) continue;

          const daysLeft = Math.max(1, Math.ceil(remainingMs / (24 * 60 * 60 * 1000)));
          const expiresOnLabel = new Date(endMs).toLocaleDateString('en-NG', {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          });
          const planName = sub.plan_id === 'plus' ? 'Plus' : 'Pro';

          const sentOk = await sendPlanExpiryReminderEmail({
            toEmail: profile.email,
            studentName: profile.fullName,
            planName,
            expiresOnLabel,
            daysLeft,
          });
          if (sentOk) {
            expiryRemindersSent += 1;
            alreadyRemindedPeriod.add(dedupeKey);
            await supabaseAdmin.from('subscription_history').insert({
              user_id: uid,
              event_type: 'EXPIRY_REMINDER_SENT',
              details: { periodEndIso, planId: sub.plan_id, sentAt: now.toISOString() },
            });
          }
        }
      }
    } catch (err) {
      console.error('[Study Reminders Cron] Error:', err instanceof Error ? err.message : String(err));
      return res.status(500).json({ error: 'Failed to process scheduled study reminders.' });
    }
  }

  return res.json({
    ok: true,
    ranAt: now.toISOString(),
    checked,
    matched,
    sent,
    skipped,
    expiryRemindersSent,
  });
}

