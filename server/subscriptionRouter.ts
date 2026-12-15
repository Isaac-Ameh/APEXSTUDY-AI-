import { Request, Response } from 'express';
import { getAuth } from '@clerk/express';
import { supabaseAdmin, isSupabaseConfigured } from './supabaseClient';
import { SUBSCRIPTION_PLANS, evaluateUsageStatus } from './subscriptionEngine';
import { initializePaystackTransaction, verifyPaystackTransaction, isPaystackConfigured } from './paystack';

function isClerkBackendEnabled(): boolean {
  return Boolean(process.env.CLERK_PUBLISHABLE_KEY && process.env.CLERK_SECRET_KEY);
}

function getVerifiedClerkUserId(req: Request): string | null {
  if (!isClerkBackendEnabled()) return null;
  try {
    const auth = getAuth(req);
    return auth?.userId || null;
  } catch {
    return null;
  }
}

function isMissingTableError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const msg = (error.message || '').toLowerCase();
  return (
    error.code === 'PGRST205' ||
    error.code === '42P01' ||
    msg.includes('could not find the table') ||
    msg.includes('schema cache') ||
    msg.includes('does not exist')
  );
}

let loggedSchemaWarning = false;
function warnMissingSchemaOnce(detail?: string) {
  if (loggedSchemaWarning) return;
  loggedSchemaWarning = true;
  console.warn(
    `[Supabase] Tables are not created yet (${detail || 'user_profiles missing'}). Run server/db/schema.sql in your Supabase SQL Editor to enable persistent database sync.`
  );
}

// In-memory fallback stores when Supabase is not connected
const fallbackProfiles = new Map<string, { id: string; clerk_user_id: string; email: string; full_name: string; institution?: string; study_level?: string }>();
const fallbackSubscriptions = new Map<string, { user_id: string; plan_id: string; status: string; billing_cycle: string; current_period_end: string; renews_on: string }>();
const fallbackCounters = new Map<string, { user_id: string; tokens_used: number; messages_used: number; exams_generated: number; billing_period_end: string }>();

export async function handleAuthSync(req: Request, res: Response) {
  try {
    const { clerkUserId, email, fullName, institution, studyLevel, initials } = req.body as {
      clerkUserId: string;
      email: string;
      fullName: string;
      institution?: string;
      studyLevel?: string;
      initials?: string;
    };

    const verifiedClerkUserId = getVerifiedClerkUserId(req);
    if (isClerkBackendEnabled()) {
      if (!verifiedClerkUserId) {
        return res.status(401).json({ error: 'Authentication required for user sync.' });
      }
      if (clerkUserId && clerkUserId !== verifiedClerkUserId) {
        return res.status(403).json({ error: 'Authenticated Clerk user mismatch.' });
      }
    }

    const effectiveClerkUserId = verifiedClerkUserId || clerkUserId;

    if (!effectiveClerkUserId || !email) {
      return res.status(400).json({ error: 'clerkUserId and email are required for sync.' });
    }

    let userId = effectiveClerkUserId;
    let savedProfile = {
      email,
      fullName: fullName || 'Student',
      institution: institution || 'University',
      studyLevel: studyLevel || 'Undergraduate',
      initials: initials || 'AS',
    };
    let syncedToSupabase = false;

    let schemaMissing = false;

    if (isSupabaseConfigured()) {
      const { data: existingProfile, error: lookupError } = await supabaseAdmin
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

      if (!schemaMissing) {
        const resolvedInstitution = existingProfile?.institution || institution || 'University';
        const resolvedStudyLevel = existingProfile?.study_level || studyLevel || 'Undergraduate';
        const resolvedFullName = fullName || existingProfile?.full_name || 'Student';
        const resolvedInitials = initials || existingProfile?.initials || 'AS';

        const { data: upsertedProfile, error: upsertError } = await supabaseAdmin
          .from('user_profiles')
          .upsert(
            {
              clerk_user_id: effectiveClerkUserId,
              email,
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

      // Best-effort ensure default subscription & usage counters exist when profile synced
      if (syncedToSupabase) {
        try {
          await supabaseAdmin.from('subscription_plans').upsert(
            {
              id: 'free',
              name: 'Free Tier',
              monthly_price_ngn: 0,
              yearly_price_ngn: 0,
              max_workspaces: 2,
              daily_messages: 15,
              monthly_token_budget: 2000000,
              max_exam_frequency_weekly: 2,
              max_upload_size_mb: 15,
              model_tier: 'gpt-oss-20b',
            },
            { onConflict: 'id' }
          );

          const { data: existingSub } = await supabaseAdmin
            .from('user_subscriptions')
            .select('id')
            .eq('user_id', userId)
            .limit(1)
            .maybeSingle();

          const periodStart = new Date();
          const periodEnd = new Date();
          periodEnd.setMonth(periodEnd.getMonth() + 1);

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
      // Fallback local memory sync
      if (!fallbackProfiles.has(effectiveClerkUserId)) {
        fallbackProfiles.set(effectiveClerkUserId, {
          id: effectiveClerkUserId,
          clerk_user_id: effectiveClerkUserId,
          email,
          full_name: savedProfile.fullName,
          institution: savedProfile.institution,
          study_level: savedProfile.studyLevel,
        });
        const periodEnd = new Date(Date.now() + 30 * 86400 * 1000).toISOString();
        fallbackSubscriptions.set(effectiveClerkUserId, {
          user_id: effectiveClerkUserId,
          plan_id: 'free',
          status: 'active',
          billing_cycle: 'monthly',
          current_period_end: periodEnd,
          renews_on: periodEnd,
        });
        fallbackCounters.set(effectiveClerkUserId, {
          user_id: effectiveClerkUserId,
          tokens_used: 0,
          messages_used: 0,
          exams_generated: 0,
          billing_period_end: periodEnd,
        });
      }
    }

    return res.json({
      ok: true,
      userId,
      syncedToSupabase,
      schemaMissing,
      profile: savedProfile,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ error: msg });
  }
}

export async function handleUpdateProfile(req: Request, res: Response) {
  try {
    const { clerkUserId, email, fullName, institution, studyLevel, initials } = req.body as {
      clerkUserId?: string;
      email?: string;
      fullName?: string;
      institution?: string;
      studyLevel?: string;
      initials?: string;
    };

    const verifiedClerkUserId = getVerifiedClerkUserId(req);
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

    if (isSupabaseConfigured()) {
      const updatePayload: Record<string, string> = {
        updated_at: new Date().toISOString(),
      };
      if (typeof email === 'string' && email.trim()) updatePayload.email = email.trim();
      if (typeof fullName === 'string' && fullName.trim()) updatePayload.full_name = fullName.trim();
      if (typeof institution === 'string') updatePayload.institution = institution.trim();
      if (typeof studyLevel === 'string') updatePayload.study_level = studyLevel.trim();
      if (typeof initials === 'string' && initials.trim()) updatePayload.initials = initials.trim();

      const { data, error } = await supabaseAdmin
        .from('user_profiles')
        .update(updatePayload)
        .eq('clerk_user_id', effectiveClerkUserId)
        .select('id, email, full_name, institution, study_level, initials')
        .maybeSingle();

      if (error) {
        if (isMissingTableError(error)) {
          warnMissingSchemaOnce(error.message);
        } else {
          throw new Error(error.message);
        }
      } else {
        return res.json({ ok: true, syncedToSupabase: true, userId: data?.id || null });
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

    return res.json({ ok: true, syncedToSupabase: false });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ error: msg });
  }
}

export async function handleGetSubscriptionStatus(req: Request, res: Response) {
  try {
    if (isClerkBackendEnabled() && !getVerifiedClerkUserId(req)) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    const userId = (req.query.userId || req.body.userId || 'user-adaora') as string;

    let planId = 'free';
    let billingEnd = new Date(Date.now() + 30 * 86400 * 1000).toISOString();
    let counter = { tokens_used: 0, messages_used: 0, exams_generated: 0, billing_period_end: billingEnd };

    if (isSupabaseConfigured()) {
      const { data: sub } = await supabaseAdmin
        .from('user_subscriptions')
        .select('plan_id, current_period_end')
        .eq('user_id', userId)
        .eq('status', 'active')
        .single();

      if (sub) {
        planId = sub.plan_id;
        billingEnd = sub.current_period_end;
      }

      const { data: cnt } = await supabaseAdmin
        .from('user_usage_counters')
        .select('*')
        .eq('user_id', userId)
        .order('billing_period_start', { ascending: false })
        .limit(1)
        .single();

      if (cnt) {
        counter = cnt;
      }
    } else {
      const sub = fallbackSubscriptions.get(userId);
      if (sub) {
        planId = sub.plan_id;
        billingEnd = sub.current_period_end;
      }
      const cnt = fallbackCounters.get(userId);
      if (cnt) {
        counter = cnt;
      }
    }

    const report = evaluateUsageStatus(planId, counter, billingEnd);
    return res.json({ ok: true, subscription: report, plans: SUBSCRIPTION_PLANS });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ error: msg });
  }
}

export async function handleCheckout(req: Request, res: Response) {
  try {
    if (isClerkBackendEnabled() && !getVerifiedClerkUserId(req)) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    const { userId, email, planId, billingCycle, callbackUrl } = req.body as {
      userId: string;
      email: string;
      planId: 'pro' | 'plus';
      billingCycle: 'monthly' | 'yearly';
      callbackUrl: string;
    };

    if (!userId || !email || !planId || !billingCycle) {
      return res.status(400).json({ error: 'Missing required checkout parameters.' });
    }

    const plan = SUBSCRIPTION_PLANS[planId];
    if (!plan) {
      return res.status(400).json({ error: 'Invalid subscription plan.' });
    }

    const amountNgn = billingCycle === 'yearly' ? plan.yearlyPriceNgn : plan.monthlyPriceNgn;
    const reference = `apex_${planId}_${billingCycle}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    if (!isPaystackConfigured()) {
      // Simulation mode if Paystack key not set
      return res.json({
        ok: true,
        simulation: true,
        authorizationUrl: `${callbackUrl || 'http://localhost:3000'}/settings?reference=${reference}&simulated=true&planId=${planId}&billingCycle=${billingCycle}`,
        reference,
      });
    }

    const paystackRes = await initializePaystackTransaction({
      email,
      amountNgn,
      reference,
      callbackUrl: callbackUrl || 'http://localhost:3000/settings',
      metadata: { userId, planId, billingCycle },
    });

    if (!paystackRes.status || !paystackRes.data) {
      return res.status(400).json({ error: paystackRes.message || 'Failed to initialize Paystack transaction.' });
    }

    // Record pending transaction
    if (isSupabaseConfigured()) {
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
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ error: msg });
  }
}

export async function handleVerifyPayment(req: Request, res: Response) {
  try {
    if (isClerkBackendEnabled() && !getVerifiedClerkUserId(req)) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    const { reference, userId, planId, billingCycle, simulated } = req.body as {
      reference: string;
      userId: string;
      planId: 'pro' | 'plus';
      billingCycle: 'monthly' | 'yearly';
      simulated?: boolean;
    };

    if (!reference || !userId || !planId || !billingCycle) {
      return res.status(400).json({ error: 'Missing verification parameters.' });
    }

    let verified = Boolean(simulated);
    if (!verified && isPaystackConfigured()) {
      const verifyRes = await verifyPaystackTransaction(reference);
      if (verifyRes.status && verifyRes.data?.status === 'success') {
        verified = true;
      }
    } else if (!isPaystackConfigured()) {
      verified = true; // Auto-verify in simulation mode
    }

    if (!verified) {
      return res.status(400).json({ error: 'Payment verification failed or pending.' });
    }

    const plan = SUBSCRIPTION_PLANS[planId];
    const amountNgn = billingCycle === 'yearly' ? plan.yearlyPriceNgn : plan.monthlyPriceNgn;

    const periodStart = new Date();
    const periodEnd = new Date();
    if (billingCycle === 'yearly') {
      periodEnd.setFullYear(periodEnd.getFullYear() + 1);
    } else {
      periodEnd.setMonth(periodEnd.getMonth() + 1);
    }

    if (isSupabaseConfigured()) {
      // Update or insert subscription
      await supabaseAdmin.from('user_subscriptions').upsert({
        user_id: userId,
        plan_id: planId,
        status: 'active',
        billing_cycle: billingCycle,
        current_period_start: periodStart.toISOString(),
        current_period_end: periodEnd.toISOString(),
        renews_on: periodEnd.toISOString(),
        updated_at: new Date().toISOString(),
      }, { onConflict: 'user_id' });

      // Record successful transaction
      await supabaseAdmin.from('payment_transactions').insert({
        user_id: userId,
        reference,
        amount_ngn: amountNgn,
        currency: 'NGN',
        status: 'success',
        plan_id: planId,
        billing_cycle: billingCycle,
      });

      // Log subscription history
      await supabaseAdmin.from('subscription_history').insert({
        user_id: userId,
        event_type: 'UPGRADE_SUCCESS',
        details: { planId, billingCycle, reference, amountNgn },
      });
    } else {
      fallbackSubscriptions.set(userId, {
        user_id: userId,
        plan_id: planId,
        status: 'active',
        billing_cycle: billingCycle,
        current_period_end: periodEnd.toISOString(),
        renews_on: periodEnd.toISOString(),
      });
    }

    return res.json({ ok: true, planId, billingCycle, renewsOn: periodEnd.toISOString() });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ error: msg });
  }
}
