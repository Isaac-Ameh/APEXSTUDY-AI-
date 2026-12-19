-- ApexStudy AI Supabase Schema & RLS Policies
-- Execute in Supabase SQL Editor (safe to re-run on existing databases)

-- 1. User Profiles (synced from Clerk)
create table if not exists public.user_profiles (
  id uuid primary key default gen_random_uuid(),
  clerk_user_id text unique not null,
  email text not null,
  full_name text not null,
  institution text,
  study_level text,
  initials text,
  whatsapp_phone text,
  welcome_email_sent_at timestamp with time zone,
  study_reminder_enabled boolean default false not null,
  study_reminder_time text default '20:00',
  study_reminder_timezone text default 'Africa/Lagos',
  last_study_reminder_sent_at timestamp with time zone,
  referred_by_code text,
  referred_at timestamp with time zone,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- Safe migrations for existing user_profiles tables
alter table public.user_profiles add column if not exists whatsapp_phone text;
alter table public.user_profiles add column if not exists welcome_email_sent_at timestamp with time zone;
alter table public.user_profiles add column if not exists study_reminder_enabled boolean default false not null;
alter table public.user_profiles add column if not exists study_reminder_time text default '20:00';
alter table public.user_profiles add column if not exists study_reminder_timezone text default 'Africa/Lagos';
alter table public.user_profiles add column if not exists last_study_reminder_sent_at timestamp with time zone;
alter table public.user_profiles add column if not exists referred_by_code text;
alter table public.user_profiles add column if not exists referred_at timestamp with time zone;
create index if not exists idx_user_profiles_referred_by_code on public.user_profiles (referred_by_code);

-- 2. Subscription Plans
create table if not exists public.subscription_plans (
  id text primary key, -- 'free', 'pro', 'plus'
  name text not null,
  monthly_price_ngn integer not null,
  semester_price_ngn integer default 0 not null,
  yearly_price_ngn integer not null,
  max_workspaces integer not null,
  daily_messages integer not null,
  monthly_token_budget bigint not null,
  max_exam_frequency_weekly integer not null,
  max_quizzes_weekly integer default 2 not null,
  max_media_weekly integer default 3 not null,
  max_upload_size_mb integer not null,
  fallback_budget_ngn integer default 0 not null,
  model_tier text not null -- 'gpt-oss-20b', 'hybrid-120b-20b', or 'gpt-oss-120b'
);

-- Safe migrations for existing subscription_plans tables
alter table public.subscription_plans add column if not exists semester_price_ngn integer default 0 not null;
alter table public.subscription_plans add column if not exists max_quizzes_weekly integer default 2 not null;
alter table public.subscription_plans add column if not exists max_media_weekly integer default 3 not null;
alter table public.subscription_plans add column if not exists fallback_budget_ngn integer default 0 not null;

-- Seed / Sync Plans (Pro ₦2,000/mo · ₦6,500/sem | Plus ₦4,500/mo · ₦14,500/sem)
insert into public.subscription_plans (
  id, name, monthly_price_ngn, semester_price_ngn, yearly_price_ngn,
  max_workspaces, daily_messages, monthly_token_budget,
  max_exam_frequency_weekly, max_quizzes_weekly, max_media_weekly,
  max_upload_size_mb, fallback_budget_ngn, model_tier
)
values
  ('free', 'Free', 0, 0, 0, 2, 8, 350000, 1, 2, 3, 15, 0, 'gpt-oss-20b'),
  ('pro', 'Pro', 2000, 6500, 20000, 10, 25, 2000000, 4, 10, 20, 50, 100, 'hybrid-120b-20b'),
  ('plus', 'Plus', 4500, 14500, 45000, 25, 60, 4500000, 10, 25, 60, 100, 250, 'gpt-oss-120b')
on conflict (id) do update set
  name = excluded.name,
  monthly_price_ngn = excluded.monthly_price_ngn,
  semester_price_ngn = excluded.semester_price_ngn,
  yearly_price_ngn = excluded.yearly_price_ngn,
  max_workspaces = excluded.max_workspaces,
  daily_messages = excluded.daily_messages,
  monthly_token_budget = excluded.monthly_token_budget,
  max_exam_frequency_weekly = excluded.max_exam_frequency_weekly,
  max_quizzes_weekly = excluded.max_quizzes_weekly,
  max_media_weekly = excluded.max_media_weekly,
  max_upload_size_mb = excluded.max_upload_size_mb,
  fallback_budget_ngn = excluded.fallback_budget_ngn,
  model_tier = excluded.model_tier;

-- 3. User Subscriptions
create table if not exists public.user_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references public.user_profiles(id) on delete cascade not null,
  plan_id text references public.subscription_plans(id) not null,
  status text not null default 'active', -- 'active', 'canceled', 'expired', 'trialing'
  billing_cycle text not null default 'monthly', -- 'monthly', 'semester', 'yearly'
  current_period_start timestamp with time zone default timezone('utc'::text, now()) not null,
  current_period_end timestamp with time zone not null,
  renews_on timestamp with time zone not null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- 4. Payment Transactions (Paystack)
create table if not exists public.payment_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.user_profiles(id) on delete cascade not null,
  reference text unique not null,
  amount_ngn integer not null,
  currency text default 'NGN' not null,
  channel text,
  status text not null default 'pending', -- 'success', 'pending', 'failed'
  plan_id text references public.subscription_plans(id) not null,
  billing_cycle text not null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- 5. AI Usage Records (Unit-economics & gross margin ledger)
create table if not exists public.ai_usage_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.user_profiles(id) on delete cascade not null,
  workspace_id text,
  request_id text,
  plan_id text default 'free',
  provider text not null,
  model text not null,
  endpoint_tag text not null,
  input_tokens integer default 0 not null,
  output_tokens integer default 0 not null,
  total_tokens integer default 0 not null,
  estimated_cost_usd numeric(10, 8) default 0 not null,
  estimated_cost_ngn numeric(10, 4) default 0 not null,
  duration_ms integer default 0 not null,
  status text not null,
  timestamp timestamp with time zone default timezone('utc'::text, now()) not null
);

alter table public.ai_usage_records add column if not exists plan_id text default 'free';
alter table public.ai_usage_records add column if not exists estimated_cost_ngn numeric(10, 4) default 0 not null;

create index if not exists idx_ai_usage_records_user_time on public.ai_usage_records (user_id, timestamp desc);
create index if not exists idx_ai_usage_records_plan_time on public.ai_usage_records (plan_id, timestamp desc);

-- 6. User Usage Counters (Monthly reset tracking)
create table if not exists public.user_usage_counters (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.user_profiles(id) on delete cascade not null,
  billing_period_start timestamp with time zone not null,
  billing_period_end timestamp with time zone not null,
  tokens_used bigint default 0 not null,
  messages_used integer default 0 not null,
  exams_generated integer default 0 not null,
  last_reset_at timestamp with time zone default timezone('utc'::text, now()) not null,
  constraint unique_user_period unique (user_id, billing_period_start)
);

-- 7. Subscription History Audit
create table if not exists public.subscription_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.user_profiles(id) on delete cascade not null,
  event_type text not null,
  details jsonb,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- 8. User Workspaces (persisted across sessions and devices)
create table if not exists public.user_workspaces (
  id text primary key,
  user_id uuid references public.user_profiles(id) on delete cascade not null,
  clerk_user_id text not null,
  title text not null,
  course_code text,
  data jsonb not null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create index if not exists idx_user_workspaces_user_id on public.user_workspaces (user_id);
create index if not exists idx_user_workspaces_clerk_user_id on public.user_workspaces (clerk_user_id);

-- Enable RLS on all tables
alter table public.user_profiles enable row level security;
alter table public.subscription_plans enable row level security;
alter table public.user_subscriptions enable row level security;
alter table public.payment_transactions enable row level security;
alter table public.ai_usage_records enable row level security;
alter table public.user_usage_counters enable row level security;
alter table public.subscription_history enable row level security;
alter table public.user_workspaces enable row level security;

-- RLS Policies (Users can only access their own records)
drop policy if exists "Users can view own profile" on public.user_profiles;
create policy "Users can view own profile" on public.user_profiles for select using (true);
drop policy if exists "Users can update own profile" on public.user_profiles;
create policy "Users can update own profile" on public.user_profiles for update using (auth.uid() = id);

drop policy if exists "Anyone can view subscription plans" on public.subscription_plans;
create policy "Anyone can view subscription plans" on public.subscription_plans for select using (true);

drop policy if exists "Users can view own subscription" on public.user_subscriptions;
create policy "Users can view own subscription" on public.user_subscriptions for select using (auth.uid() = user_id);
drop policy if exists "Users can view own payments" on public.payment_transactions;
create policy "Users can view own payments" on public.payment_transactions for select using (auth.uid() = user_id);
drop policy if exists "Users can view own usage records" on public.ai_usage_records;
create policy "Users can view own usage records" on public.ai_usage_records for select using (auth.uid() = user_id);
drop policy if exists "Users can view own usage counters" on public.user_usage_counters;
create policy "Users can view own usage counters" on public.user_usage_counters for select using (auth.uid() = user_id);
drop policy if exists "Users can view own subscription history" on public.subscription_history;
create policy "Users can view own subscription history" on public.subscription_history for select using (auth.uid() = user_id);

drop policy if exists "Users can view own workspaces" on public.user_workspaces;
create policy "Users can view own workspaces" on public.user_workspaces for select using (auth.uid() = user_id);
drop policy if exists "Users can insert own workspaces" on public.user_workspaces;
create policy "Users can insert own workspaces" on public.user_workspaces for insert with check (auth.uid() = user_id);
drop policy if exists "Users can update own workspaces" on public.user_workspaces;
create policy "Users can update own workspaces" on public.user_workspaces for update using (auth.uid() = user_id);
drop policy if exists "Users can delete own workspaces" on public.user_workspaces;
create policy "Users can delete own workspaces" on public.user_workspaces for delete using (auth.uid() = user_id);

-- 9. Student Feedback (Inbox for founder analytics & email alerts)
create table if not exists public.user_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.user_profiles(id) on delete set null,
  clerk_user_id text,
  student_name text,
  student_email text,
  plan_id text default 'free' not null,
  rating integer not null check (rating >= 1 and rating <= 5),
  tags text[] default '{}' not null,
  comment text default '' not null,
  trigger_source text not null default 'manual_settings',
  course_title text,
  workspace_id text,
  device_type text default 'desktop',
  email_sent boolean default false not null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create index if not exists idx_user_feedback_created_at on public.user_feedback (created_at desc);
create index if not exists idx_user_feedback_rating on public.user_feedback (rating, created_at desc);

alter table public.user_feedback enable row level security;

-- 10. Campus Ambassadors & Tutorial Partners (Founder-managed invite-only referral program)
create table if not exists public.referral_partners (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  name text not null,
  email text unique not null,
  partner_type text not null default 'ambassador' check (partner_type in ('ambassador', 'tutorial')),
  institution text default '',
  whatsapp_phone text default '',
  commission_rate integer not null default 20 check (commission_rate >= 1 and commission_rate <= 50),
  active boolean not null default true,
  notes text default '',
  terms_accepted_at timestamp with time zone,
  terms_version text,
  payout_bank_name text default '',
  payout_account_number text default '',
  payout_account_name text default '',
  invite_email_sent_at timestamp with time zone,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- Safe migrations for existing referral_partners tables
alter table public.referral_partners add column if not exists terms_accepted_at timestamp with time zone;
alter table public.referral_partners add column if not exists terms_version text;
alter table public.referral_partners add column if not exists payout_bank_name text default '';
alter table public.referral_partners add column if not exists payout_account_number text default '';
alter table public.referral_partners add column if not exists payout_account_name text default '';
alter table public.referral_partners add column if not exists invite_email_sent_at timestamp with time zone;

create index if not exists idx_referral_partners_code on public.referral_partners (code);
create index if not exists idx_referral_partners_email on public.referral_partners (lower(email));
alter table public.referral_partners enable row level security;

-- 11. Referral Commissions Ledger (Auto-recorded on verified Paystack upgrades)
create table if not exists public.referral_commissions (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid references public.referral_partners(id) on delete cascade not null,
  partner_code text not null,
  referred_user_id uuid references public.user_profiles(id) on delete set null,
  payment_reference text unique not null,
  plan_id text not null,
  billing_cycle text not null,
  payment_amount_ngn integer not null,
  commission_rate integer not null,
  commission_ngn integer not null,
  status text not null default 'pending' check (status in ('pending', 'paid')),
  paid_at timestamp with time zone,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create index if not exists idx_referral_commissions_partner on public.referral_commissions (partner_id, created_at desc);
alter table public.referral_commissions enable row level security;

-- Refresh Supabase PostgREST schema cache immediately
notify pgrst, 'reload schema';
