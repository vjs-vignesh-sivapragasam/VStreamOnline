-- Supabase SQL Schema for StreamPlay (4 Tables)
-- Tables: "appConfigurationDetails", "deviceDetails", "subscriptionDetails", "promoCodeDetails"
-- Run this in your Supabase SQL Editor

create extension if not exists "pgcrypto";

-- Drop older unused tables if migrating from previous schema
drop table if exists public.subscription_promo_redemptions cascade;
drop table if exists public.subscription_promo_codes cascade;
drop table if exists public.app_subscription_config cascade;
drop table if exists public.app_devices cascade;
drop table if exists public.subscriptions cascade;

-- Auto-update updated_at trigger function
create or replace function public.set_row_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

-- 1. appConfigurationDetails (trial duration, monthly price, UPI details)
create table if not exists public."appConfigurationDetails" (
  id uuid primary key default gen_random_uuid(),
  config_key text not null unique default 'default',
  trial_duration_minutes integer not null default 43200 check (trial_duration_minutes >= 0),
  monthly_price_inr numeric(10, 2) not null default 19.00 check (monthly_price_inr >= 0),
  upi_id text not null default 'vigneshsivapragasam28-1@okaxis',
  payee_name text not null default 'S Vignesh',
  updated_at timestamptz not null default now()
);

-- Drop promo_codes column if migrating from 3-table schema
alter table public."appConfigurationDetails" drop column if exists promo_codes;

insert into public."appConfigurationDetails" (
  config_key,
  trial_duration_minutes,
  monthly_price_inr,
  upi_id,
  payee_name
)
values (
  'default',
  43200,
  19.00,
  'vigneshsivapragasam28-1@okaxis',
  'S Vignesh'
)
on conflict (config_key) do nothing;

drop trigger if exists trg_appConfigurationDetails_updated_at on public."appConfigurationDetails";
create trigger trg_appConfigurationDetails_updated_at
before update on public."appConfigurationDetails"
for each row execute function public.set_row_updated_at();

-- 2. promoCodeDetails (single-use promo codes across all devices)
create table if not exists public."promoCodeDetails" (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  promo_type text not null default 'amount' check (promo_type in ('amount', 'days')),
  promo_value numeric(10, 2) not null default 0 check (promo_value >= 0),
  discount_percent integer not null default 0 check (discount_percent >= 0 and discount_percent <= 100),
  discount_amount_inr numeric(10, 2) not null default 0 check (discount_amount_inr >= 0),
  max_uses integer not null default 1,
  used_count integer not null default 0,
  active boolean not null default true,
  redeemed_by_device_id text,
  redeemed_by_email text,
  redeemed_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public."promoCodeDetails" add column if not exists promo_type text not null default 'amount';
alter table public."promoCodeDetails" add column if not exists promo_value numeric(10, 2) not null default 0;

insert into public."promoCodeDetails" (code, promo_type, promo_value, discount_percent, discount_amount_inr, max_uses, active)
values
  ('WELCOME5', 'amount', 0, 0, 5.00, 1, true),
  ('MOVIE5', 'amount', 0, 0, 5.00, 1, true),
  ('BINGE8', 'amount', 0, 0, 8.00, 1, true),
  ('STREAM10', 'amount', 0, 0, 10.00, 1, true),
  ('LAUNCH10', 'amount', 0, 0, 10.00, 1, true),
  ('FESTIVE12', 'amount', 0, 0, 12.00, 1, true),
  ('VIP15', 'amount', 0, 0, 15.00, 1, true),
  ('CINE50', 'amount', 0, 50, 0, 1, true),
  ('GOLD50', 'amount', 0, 50, 0, 1, true),
  ('FIRST19', 'amount', 0, 100, 0, 1, true),
  ('FREE100', 'amount', 0, 100, 0, 1, true),
  ('TRYFREE', 'amount', 0, 100, 0, 1, true),
  ('USE5DAYS', 'days', 5.00, 0, 0, 1, true)
on conflict (code) do nothing;

drop trigger if exists trg_promoCodeDetails_updated_at on public."promoCodeDetails";
create trigger trg_promoCodeDetails_updated_at
before update on public."promoCodeDetails"
for each row execute function public.set_row_updated_at();

-- 3. deviceDetails (auto-registered on first launch; tracks last_opened_at on each reopen)
create table if not exists public."deviceDetails" (
  device_id text primary key,
  platform text not null default 'android',
  os_version text,
  device_model text,
  app_version text,
  trial_started_at timestamptz not null default now(),
  trial_ends_at timestamptz,
  first_opened_at timestamptz not null default now(),
  last_opened_at timestamptz not null default now(),
  open_count integer not null default 1,
  username text,
  email text,
  is_subscribed boolean not null default false,
  is_blocked boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public."deviceDetails" add column if not exists is_blocked boolean not null default false;

create index if not exists idx_deviceDetails_last_opened on public."deviceDetails" (last_opened_at desc);

drop trigger if exists trg_deviceDetails_updated_at on public."deviceDetails";
create trigger trg_deviceDetails_updated_at
before update on public."deviceDetails"
for each row execute function public.set_row_updated_at();

-- 4. subscriptionDetails (payment & subscription records)
create table if not exists public."subscriptionDetails" (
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

create index if not exists idx_subscriptionDetails_email on public."subscriptionDetails" (lower(email));
create index if not exists idx_subscriptionDetails_status on public."subscriptionDetails" (status);
create index if not exists idx_subscriptionDetails_device_id on public."subscriptionDetails" (device_id);
create index if not exists idx_subscriptionDetails_promo on public."subscriptionDetails" (upper(promo_code));

drop trigger if exists trg_subscriptionDetails_updated_at on public."subscriptionDetails";
create trigger trg_subscriptionDetails_updated_at
before update on public."subscriptionDetails"
for each row execute function public.set_row_updated_at();

-- Enable RLS
alter table public."appConfigurationDetails" enable row level security;
alter table public."promoCodeDetails" enable row level security;
alter table public."deviceDetails" enable row level security;
alter table public."subscriptionDetails" enable row level security;

-- Policies for appConfigurationDetails
drop policy if exists "Allow read appConfigurationDetails" on public."appConfigurationDetails";
create policy "Allow read appConfigurationDetails"
on public."appConfigurationDetails" for select
to anon, authenticated
using (true);

drop policy if exists "Allow update appConfigurationDetails" on public."appConfigurationDetails";
create policy "Allow update appConfigurationDetails"
on public."appConfigurationDetails" for update
to anon, authenticated
using (true)
with check (true);

-- Policies for promoCodeDetails
drop policy if exists "Allow read promoCodeDetails" on public."promoCodeDetails";
create policy "Allow read promoCodeDetails"
on public."promoCodeDetails" for select
to anon, authenticated
using (true);

drop policy if exists "Allow insert promoCodeDetails" on public."promoCodeDetails";
create policy "Allow insert promoCodeDetails"
on public."promoCodeDetails" for insert
to anon, authenticated
with check (true);

drop policy if exists "Allow update promoCodeDetails" on public."promoCodeDetails";
create policy "Allow update promoCodeDetails"
on public."promoCodeDetails" for update
to anon, authenticated
using (true)
with check (true);

drop policy if exists "Allow delete promoCodeDetails" on public."promoCodeDetails";
create policy "Allow delete promoCodeDetails"
on public."promoCodeDetails" for delete
to anon, authenticated
using (true);

-- Policies for deviceDetails
drop policy if exists "Allow select deviceDetails" on public."deviceDetails";
create policy "Allow select deviceDetails"
on public."deviceDetails" for select
to anon, authenticated
using (true);

drop policy if exists "Allow insert deviceDetails" on public."deviceDetails";
create policy "Allow insert deviceDetails"
on public."deviceDetails" for insert
to anon, authenticated
with check (true);

drop policy if exists "Allow update deviceDetails" on public."deviceDetails";
create policy "Allow update deviceDetails"
on public."deviceDetails" for update
to anon, authenticated
using (true)
with check (true);

drop policy if exists "Allow delete deviceDetails" on public."deviceDetails";
create policy "Allow delete deviceDetails"
on public."deviceDetails" for delete
to anon, authenticated
using (true);

-- Policies for subscriptionDetails
drop policy if exists "Allow select subscriptionDetails" on public."subscriptionDetails";
create policy "Allow select subscriptionDetails"
on public."subscriptionDetails" for select
to anon, authenticated
using (true);

drop policy if exists "Allow insert subscriptionDetails" on public."subscriptionDetails";
create policy "Allow insert subscriptionDetails"
on public."subscriptionDetails" for insert
to anon, authenticated
with check (true);

drop policy if exists "Allow update subscriptionDetails" on public."subscriptionDetails";
create policy "Allow update subscriptionDetails"
on public."subscriptionDetails" for update
to anon, authenticated
using (true)
with check (true);

drop policy if exists "Allow delete subscriptionDetails" on public."subscriptionDetails";
create policy "Allow delete subscriptionDetails"
on public."subscriptionDetails" for delete
to anon, authenticated
using (true);
