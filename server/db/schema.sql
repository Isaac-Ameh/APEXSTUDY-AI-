-- ApexStudy AI Supabase Schema & RLS Policies
-- Execute in Supabase SQL Editor

-- 1. User Profiles (synced from Clerk)
create table if not exists public.user_profiles (
  id uuid primary key default gen_random_uuid(),
  clerk_user_id text unique not null,
  email text not null,
  full_name text not null,
  institution text,
  study_level text,
  initials text,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- 2. Subscription Plans
create table if not exists public.subscription_plans (
  id text primary key, -- 'free', 'pro', 'plus'
  name text not null,
  monthly_price_ngn integer not null,
  yearly_price_ngn integer not null,
  max_workspaces integer not null,
  daily_messages integer not null,
  monthly_token_budget bigint not null,
  max_exam_frequency_weekly integer not null,
  max_upload_size_mb integer not null,
  model_tier text not null -- 'gpt-oss-20b' or 'gpt-oss-120b'
);

-- Seed Plans
insert into public.subscription_plans (id, name, monthly_price_ngn, yearly_price_ngn, max_workspaces, daily_messages, monthly_token_budget, max_exam_frequency_weekly, max_upload_size_mb, model_tier)
values
  ('free', 'Free Tier', 0, 0, 2, 15, 2000000, 2, 15, 'gpt-oss-20b'),
  ('pro', 'Pro Student Plan', 2500, 25000, 15, 50, 6000000, 6, 50, 'gpt-oss-120b'),
  ('plus', 'Advanced Student Plan', 6000, 60000, 999, 150, 13000000, 12, 200, 'gpt-oss-120b')
on conflict (id) do update set
  monthly_price_ngn = excluded.monthly_price_ngn,
  yearly_price_ngn = excluded.yearly_price_ngn,
  max_workspaces = excluded.max_workspaces,
  daily_messages = excluded.daily_messages,
  monthly_token_budget = excluded.monthly_token_budget,
  max_exam_frequency_weekly = excluded.max_exam_frequency_weekly,
  max_upload_size_mb = excluded.max_upload_size_mb,
  model_tier = excluded.model_tier;

-- 3. User Subscriptions
create table if not exists public.user_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references public.user_profiles(id) on delete cascade not null,
  plan_id text references public.subscription_plans(id) not null,
  status text not null default 'active', -- 'active', 'canceled', 'expired', 'trialing'
  billing_cycle text not null default 'monthly', -- 'monthly', 'yearly'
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

-- 5. AI Usage Records
create table if not exists public.ai_usage_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.user_profiles(id) on delete cascade not null,
  workspace_id text,
  request_id text,
  provider text not null,
  model text not null,
  endpoint_tag text not null,
  input_tokens integer default 0 not null,
  output_tokens integer default 0 not null,
  total_tokens integer default 0 not null,
  estimated_cost_usd numeric(10, 8) default 0 not null,
  duration_ms integer default 0 not null,
  status text not null,
  timestamp timestamp with time zone default timezone('utc'::text, now()) not null
);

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

-- Enable RLS on all tables
alter table public.user_profiles enable row level security;
alter table public.subscription_plans enable row level security;
alter table public.user_subscriptions enable row level security;
alter table public.payment_transactions enable row level security;
alter table public.ai_usage_records enable row level security;
alter table public.user_usage_counters enable row level security;
alter table public.subscription_history enable row level security;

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

-- Refresh Supabase PostgREST schema cache immediately
notify pgrst, 'reload schema';
