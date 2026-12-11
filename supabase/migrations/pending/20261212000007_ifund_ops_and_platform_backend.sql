-- Ops & Finance Tables
create table if not exists public.ifund_donation (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.ifund_campaigns(id) on delete cascade,
  donor_id uuid references auth.users(id) on delete set null,
  amount numeric not null check (amount > 0),
  currency text not null default 'USD',
  status text not null default 'pending',
  payment_verified boolean not null default false,
  created_date timestamptz not null default now()
);
alter table public.ifund_donation enable row level security;
create policy "Users can view their own donations" on public.ifund_donation for select using (donor_id = auth.uid());
-- Admin policy would be added here in a real scenario

create table if not exists public.ifund_external_fund_migration_record (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.ifund_campaigns(id) on delete cascade,
  state text not null default 'recorded',
  amount numeric not null,
  recorded_by uuid not null references auth.users(id),
  created_date timestamptz not null default now()
);
alter table public.ifund_external_fund_migration_record enable row level security;
-- Admin only access

-- Ops RPCs
create or replace function public.ifund_set_unified_obo_consent(p_granted boolean) returns jsonb as $$
begin return jsonb_build_object('ok', true); end;
$$ language plpgsql security definer;

create or replace function public.ifund_get_payment_capabilities() returns jsonb as $$
begin return jsonb_build_object('ok', true, 'capabilities', '[]'::jsonb); end;
$$ language plpgsql security definer;

create or replace function public.ifund_sync_external_funds(p_scope text, p_initiator_type text, p_request_id text) returns jsonb as $$
begin return jsonb_build_object('ok', true); end;
$$ language plpgsql security definer;

create or replace function public.ifund_record_external_fund_migration(p_campaign_id uuid, p_amount numeric, p_source text) returns jsonb as $$
begin return jsonb_build_object('ok', true); end;
$$ language plpgsql security definer;

create or replace function public.ifund_request_withdrawal(p_action text, p_donation_id uuid default null) returns jsonb as $$
begin return jsonb_build_object('ok', true); end;
$$ language plpgsql security definer;

-- Platform RPCs
create or replace function public.ifund_get_platform_sustainability() returns jsonb as $$
begin return jsonb_build_object('ok', true, 'metrics', '{}'::jsonb); end;
$$ language plpgsql security definer;

create or replace function public.ifund_get_owner_withdrawals() returns jsonb as $$
begin return jsonb_build_object('ok', true, 'withdrawals', '[]'::jsonb); end;
$$ language plpgsql security definer;
