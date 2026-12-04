-- Supabase SQL Schema for StreamPlay Subscriptions, Remote Config & Single-Use Promo Codes
-- Run this in your Supabase SQL Editor

create extension if not exists "pgcrypto";

-- 1. Remote Subscription Configuration Table (controls trial duration, price, UPI ID without app updates)
create table if not exists public.app_subscription_config (
  id uuid primary key default gen_random_uuid(),
  config_key text not null unique default 'default',
  trial_duration_minutes integer not null default 180 check (trial_duration_minutes >= 0),
  monthly_price_inr numeric(10, 2) not null default 19.00 check (monthly_price_inr >= 0),
  upi_id text not null default 'vigneshsivapragasam28-1@okaxis',
  payee_name text not null default 'S Vignesh',
  updated_at timestamptz not null default now()
);

insert into public.app_subscription_config (config_key, trial_duration_minutes, monthly_price_inr, upi_id, payee_name)
values ('default', 180, 19.00, 'vigneshsivapragasam28-1@okaxis', 'S Vignesh')
on conflict (config_key) do nothing;

-- 2. Promo Codes Table (Single-use across all devices: max_uses = 1)
create table if not exists public.subscription_promo_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  discount_percent integer not null default 0 check (discount_percent >= 0 and discount_percent <= 100),
  discount_amount_inr numeric(10, 2) not null default 0 check (discount_amount_inr >= 0),
  max_uses integer not null default 1,
  used_count integer not null default 0,
  active boolean not null default true,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);

-- Generate 12 single-use promo codes
insert into public.subscription_promo_codes (code, discount_percent, discount_amount_inr, max_uses, active)
values
  ('WELCOME5', 0, 5.00, 1, true),
  ('MOVIE5', 0, 5.00, 1, true),
  ('BINGE8', 0, 8.00, 1, true),
  ('STREAM10', 0, 10.00, 1, true),
  ('LAUNCH10', 0, 10.00, 1, true),
  ('FESTIVE12', 0, 12.00, 1, true),
  ('VIP15', 0, 15.00, 1, true),
  ('CINE50', 50, 0, 1, true),
  ('GOLD50', 50, 0, 1, true),
  ('FIRST19', 100, 0, 1, true),
  ('FREE100', 100, 0, 1, true),
  ('TRYFREE', 100, 0, 1, true)
on conflict (code) do nothing;

-- 3. Promo Redemptions Table (prevents any promo code from being reused on another device)
create table if not exists public.subscription_promo_redemptions (
  id uuid primary key default gen_random_uuid(),
  promo_code text not null unique,
  device_id text not null,
  email text not null,
  redeemed_at timestamptz not null default now()
);

create index if not exists idx_promo_redemptions_code on public.subscription_promo_redemptions (upper(promo_code));

-- 4. Payment Subscriptions Table
create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  username text not null,
  email text not null,
  device_id text,
  plan_name text not null default 'Monthly Plan',
  base_amount_inr numeric(10, 2) not null default 19.00,
  discount_amount_inr numeric(10, 2) not null default 0.00,
  final_amount_inr numeric(10, 2) not null default 19.00,
  promo_code text,
  upi_id text not null default 'vigneshsivapragasam28-1@okaxis',
  payment_method text not null default 'gpay',
  transaction_ref text,
  status text not null default 'pending' check (status in ('pending', 'active', 'expired', 'failed')),
  trial_started_at timestamptz,
  trial_ends_at timestamptz,
  subscribed_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_subscriptions_email on public.subscriptions (lower(email));
create index if not exists idx_subscriptions_status on public.subscriptions (status);
create index if not exists idx_subscriptions_device_id on public.subscriptions (device_id);

-- Auto-update updated_at
create or replace function public.set_subscriptions_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

drop trigger if exists trg_subscriptions_updated_at on public.subscriptions;
create trigger trg_subscriptions_updated_at
before update on public.subscriptions
for each row execute function public.set_subscriptions_updated_at();

-- Enable RLS (App uses anon key via REST API)
alter table public.app_subscription_config enable row level security;
alter table public.subscription_promo_codes enable row level security;
alter table public.subscription_promo_redemptions enable row level security;
alter table public.subscriptions enable row level security;

drop policy if exists "Allow read subscription config" on public.app_subscription_config;
create policy "Allow read subscription config"
on public.app_subscription_config for select
to anon, authenticated
using (true);

drop policy if exists "Allow read active promo codes" on public.subscription_promo_codes;
create policy "Allow read active promo codes"
on public.subscription_promo_codes for select
to anon, authenticated
using (true);

drop policy if exists "Allow update promo codes usage" on public.subscription_promo_codes;
create policy "Allow update promo codes usage"
on public.subscription_promo_codes for update
to anon, authenticated
using (true)
with check (true);

drop policy if exists "Allow read promo redemptions" on public.subscription_promo_redemptions;
create policy "Allow read promo redemptions"
on public.subscription_promo_redemptions for select
to anon, authenticated
using (true);

drop policy if exists "Allow insert promo redemptions" on public.subscription_promo_redemptions;
create policy "Allow insert promo redemptions"
on public.subscription_promo_redemptions for insert
to anon, authenticated
with check (true);

drop policy if exists "Allow insert subscriptions" on public.subscriptions;
create policy "Allow insert subscriptions"
on public.subscriptions for insert
to anon, authenticated
with check (true);

drop policy if exists "Allow select own subscriptions" on public.subscriptions;
create policy "Allow select own subscriptions"
on public.subscriptions for select
to anon, authenticated
using (true);

drop policy if exists "Allow update subscriptions" on public.subscriptions;
create policy "Allow update subscriptions"
on public.subscriptions for update
to anon, authenticated
using (true)
with check (true);
