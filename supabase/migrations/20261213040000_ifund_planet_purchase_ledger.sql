-- Planet purchases: $1.00 per planet, packs of 5/10/25/50, PayPal live only.
-- Clones the Premium one-time purchase shape (20261123000000..07) and the
-- donor-fee columns (20261213030000), adapted: repeat purchases are allowed
-- (no entitlement fences, only a 24h pending fence), there is NO donor fee
-- cover (processing_fee_cents is pinned to 0 and IFund absorbs the whole
-- provider fee into absorbed_fee_cents), and finalize credits the planet
-- wallet atomically via ifund_planet_credit_purchase. Refund/reversal claw
-- back min(balance, planets); any already-spent remainder is recorded as
-- clawback_shortfall and lifetime counters never move.
--
-- Edge contract (all RPCs are security invoker, service_role only, jsonb
-- returns mirroring Premium):
--   ifund_planet_purchase_begin(p_member_id uuid, p_request_key text,
--     p_checkout_token_hash text, p_payment_channel text, p_planets integer,
--     p_computed_fee_cents bigint)
--     -> {ok, purchase_id, custom_id, status, order_id, planets,
--         amount_cents, processing_fee_cents:0, computed_fee_cents}
--     Charge total is amount_cents exactly; computed_fee_cents is the
--     schedule estimate only and is never added to the charge. After
--     creating the PayPal order the broker must persist paypal_order_id and
--     status='created' on the row (Premium broker pattern) before finalize.
--   ifund_planet_purchase_finalize(p_purchase_id uuid, p_order_id text,
--     p_capture_id text, p_merchant_id text, p_captured_at timestamptz,
--     p_custom_id text, p_provider_fee_cents bigint)
--     -> {ok, purchase_id, status:'captured', planets, amount_cents,
--         balance, duplicate}
--   ifund_planet_purchase_refund(p_capture_id text, p_refund_id text,
--     p_merchant_id text)
--   ifund_planet_purchase_reverse(p_capture_id text,
--     p_reversal_event_id text, p_merchant_id text)
--     -> {ok, purchase_id, status:'refunded'|'reversed', duplicate,
--         clawback_planets, clawback_shortfall, balance}
--     Full-amount refund/reversal only; the caller verifies the amount
--     against amount_cents upstream before calling.
--   ifund_planet_purchase_readiness() -> {enabled, version:1}
--   ifund_planet_purchase_test_eligible(p_member_id uuid) -> boolean
--     (reuses ifund_subscription_runtime.premium_checkout_trial_members)
create table if not exists public.ifund_planet_purchases (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references auth.users(id) on delete cascade,
  request_key text not null unique,
  checkout_token_hash text not null check (checkout_token_hash ~ '^[0-9a-f]{64}$'),
  custom_id text not null unique
    check (custom_id ~ '^IFUND-PLANETS-[0-9a-f-]{36}$'),
  payment_channel text not null check (payment_channel in ('paypal','card','googlepay')),
  planets integer not null check (planets in (5,10,25,50)),
  amount_cents bigint not null check (amount_cents = planets * 100),
  currency text not null default 'USD' check (currency='USD'),
  environment text not null default 'live' check (environment='live'),
  paypal_order_id text unique,
  paypal_capture_id text unique,
  provider_merchant_id text,
  status text not null default 'initiated'
    check (status in ('initiated','created','captured','refunded','reversed')),
  captured_at timestamptz,
  refunded_at timestamptz,
  provider_refund_id text unique,
  provider_reversal_event_id text unique,
  processing_fee_cents bigint not null default 0 check (processing_fee_cents=0),
  computed_fee_cents bigint check (computed_fee_cents is null or computed_fee_cents>=0),
  provider_fee_cents bigint check (provider_fee_cents is null or provider_fee_cents>=0),
  absorbed_fee_cents bigint check (absorbed_fee_cents is null or absorbed_fee_cents>=0),
  clawback_planets integer not null default 0 check (clawback_planets>=0),
  clawback_shortfall integer not null default 0 check (clawback_shortfall>=0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ifund_planet_purchase_receipt_complete check (
    status not in ('captured','refunded','reversed') or
    (paypal_order_id is not null and paypal_capture_id is not null
      and captured_at is not null)
  ),
  constraint ifund_planet_purchase_clawback_bounded check (
    clawback_planets + clawback_shortfall <= planets
  )
);
create index if not exists ifund_planet_purchases_owner_idx
  on public.ifund_planet_purchases(member_id,created_at desc);
alter table public.ifund_planet_purchases enable row level security;
revoke all on public.ifund_planet_purchases from public,anon,authenticated;
grant all on public.ifund_planet_purchases to service_role;
grant select on public.ifund_planet_purchases to authenticated;
drop policy if exists ifund_planet_purchases_owner_read on public.ifund_planet_purchases;
create policy ifund_planet_purchases_owner_read
 on public.ifund_planet_purchases for select to authenticated
 using ((select auth.uid())=member_id);

-- Clawback ledger kinds. Lifetime counters are untouched by clawback; only
-- the spendable balance is debited, clamped at zero.
alter table public.ifund_planet_ledger
  drop constraint if exists ifund_planet_ledger_kind_check;
alter table public.ifund_planet_ledger
  add constraint ifund_planet_ledger_kind_check
  check (kind in ('purchase','upvote_spend','upvote_received','featured_spend',
                  'purchase_refund','purchase_reversal'));

-- Finalize (invoker) credits through the definer credit RPC; refund/reverse
-- (invoker) debit the wallet and append the clawback ledger row directly.
grant execute on function public.ifund_planet_credit_purchase(uuid, integer, text)
  to service_role;
grant select,insert,update on public.ifund_planet_wallets to service_role;
grant select,insert on public.ifund_planet_ledger to service_role;

-- Trial cohort: reuse the Premium private allowlist when it exists.
create or replace function public.ifund_planet_purchase_test_eligible(p_member_id uuid)
returns boolean language plpgsql stable security invoker set search_path=''
as $$
declare v_eligible boolean;
begin
 if current_user<>'service_role' then
   raise exception 'service role required' using errcode='42501';
 end if;
 if to_regclass('ifund_subscription_runtime.premium_checkout_trial_members') is null then
   return false;
 end if;
 execute 'select exists(select 1 from ifund_subscription_runtime.premium_checkout_trial_members t where t.member_id=$1)'
   into v_eligible using p_member_id;
 return coalesce(v_eligible,false);
end $$;
revoke all on function public.ifund_planet_purchase_test_eligible(uuid)
 from public,anon,authenticated;
grant execute on function public.ifund_planet_purchase_test_eligible(uuid)
 to service_role;

-- Create a member's planet purchase atomically; serialized by owner.
-- Repeat purchases are allowed: the only fence is another purchase still
-- pending (initiated/created) inside 24 hours.
create or replace function public.ifund_planet_purchase_begin(
  p_member_id uuid,p_request_key text,p_checkout_token_hash text,
  p_payment_channel text,p_planets integer,p_computed_fee_cents bigint
) returns jsonb language plpgsql security invoker set search_path=''
as $$
declare
 v public.ifund_planet_purchases%rowtype;
 v_now timestamptz:=statement_timestamp();
begin
 if current_user<>'service_role' then
   raise exception 'service role required' using errcode='42501';
 end if;
 if p_member_id is null or p_request_key !~ '^[A-Za-z0-9_-]{16,100}$'
   or p_checkout_token_hash !~ '^[0-9a-f]{64}$'
   or p_payment_channel not in ('paypal','card','googlepay')
   or p_planets is null or p_planets not in (5,10,25,50)
   or p_computed_fee_cents is null or p_computed_fee_cents<0
 then raise exception 'invalid checkout request' using errcode='22023'; end if;
 if not exists (
   select 1 from auth.users u
   join public.ifund_profiles p on p.id=u.id
   where u.id=p_member_id and u.email_confirmed_at is not null
     and coalesce(u.is_anonymous,false)=false
     and p.account_status='active' and p.account_deletion_pending is false
 ) then raise exception 'verified active member required' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_member_id::text,73215));
 select * into v from public.ifund_planet_purchases
   where request_key=p_request_key for update;
 if found then
   if v.member_id<>p_member_id or v.checkout_token_hash<>p_checkout_token_hash
     or v.payment_channel<>p_payment_channel or v.planets<>p_planets
     or v.computed_fee_cents is distinct from p_computed_fee_cents
     or v.status in ('refunded','reversed')
   then raise exception 'purchase request identity conflict' using errcode='23505'; end if;
   return jsonb_build_object('ok',true,'purchase_id',v.id,
      'custom_id',v.custom_id,'status',v.status,'order_id',v.paypal_order_id,
      'planets',v.planets,'amount_cents',v.amount_cents,
      'processing_fee_cents',v.processing_fee_cents,
      'computed_fee_cents',v.computed_fee_cents);
 end if;
 if exists(select 1 from public.ifund_planet_purchases
    where member_id=p_member_id
      and status in ('initiated','created')
      and updated_at>v_now-interval '24 hours')
 then raise exception 'an existing planet purchase must be completed or reconciled first'
   using errcode='23505'; end if;
 insert into public.ifund_planet_purchases
  (member_id,request_key,checkout_token_hash,custom_id,payment_channel,
   planets,amount_cents,currency,environment,status,
   processing_fee_cents,computed_fee_cents)
 values(p_member_id,p_request_key,p_checkout_token_hash,
   'IFUND-PLANETS-'||gen_random_uuid()::text,p_payment_channel,
   p_planets,p_planets*100,'USD','live','initiated',0,p_computed_fee_cents)
 returning * into v;
 return jsonb_build_object('ok',true,'purchase_id',v.id,
   'custom_id',v.custom_id,'status',v.status,'order_id',null,
   'planets',v.planets,'amount_cents',v.amount_cents,
   'processing_fee_cents',v.processing_fee_cents,
   'computed_fee_cents',v.computed_fee_cents);
end $$;
revoke all on function public.ifund_planet_purchase_begin(uuid,text,text,text,integer,bigint)
 from public,anon,authenticated;
grant execute on function public.ifund_planet_purchase_begin(uuid,text,text,text,integer,bigint)
 to service_role;

-- Credit exactly once per capture. The wallet credit and the purchase row
-- update commit or roll back together; a replayed finalize returns the
-- current balance without re-crediting (a late provider fee may patch the
-- fee columns only, mirroring Premium).
create or replace function public.ifund_planet_purchase_finalize(
  p_purchase_id uuid,p_order_id text,p_capture_id text,
  p_merchant_id text,p_captured_at timestamptz,p_custom_id text,
  p_provider_fee_cents bigint
) returns jsonb
language plpgsql security invoker
set search_path='' set "TimeZone"='UTC'
as $$
declare
 v public.ifund_planet_purchases%rowtype;
 v_balance integer;
begin
 if current_user <> 'service_role' then
   raise exception 'service role required' using errcode='42501';
 end if;
 if p_order_id !~ '^[A-Za-z0-9_-]{8,100}$'
   or p_capture_id !~ '^[A-Za-z0-9_-]{8,100}$'
   or p_custom_id !~ '^IFUND-PLANETS-[0-9a-f-]{36}$'
   or nullif(p_merchant_id,'') is null
   or p_captured_at is null
   or p_captured_at > now()+interval '5 minutes'
   or p_captured_at < now()-interval '7 days'
   or (p_provider_fee_cents is not null and p_provider_fee_cents<0)
 then raise exception 'invalid immutable provider receipt' using errcode='22023'; end if;
 select * into v from public.ifund_planet_purchases
 where id=p_purchase_id for update;
 if not found or v.custom_id<>p_custom_id
   or v.paypal_order_id is distinct from p_order_id
   or v.amount_cents<>v.planets*100 or v.currency<>'USD' or v.environment<>'live'
 then raise exception 'purchase identity conflict' using errcode='22023'; end if;
 if v.status='captured' then
   if v.paypal_capture_id is distinct from p_capture_id
      or v.provider_merchant_id is distinct from p_merchant_id
      or v.captured_at is distinct from p_captured_at
   then raise exception 'replayed capture conflicts' using errcode='23505'; end if;
   if v.provider_fee_cents is null and p_provider_fee_cents is not null then
     update public.ifund_planet_purchases set provider_fee_cents=p_provider_fee_cents,
       absorbed_fee_cents=p_provider_fee_cents,updated_at=now() where id=v.id;
   elsif v.provider_fee_cents is not null and p_provider_fee_cents is not null
     and v.provider_fee_cents<>p_provider_fee_cents then
     raise exception 'purchase provider fee conflict' using errcode='23505';
   end if;
   select w.balance into v_balance from public.ifund_planet_wallets w
     where w.user_id=v.member_id;
   return jsonb_build_object('ok',true,'purchase_id',v.id,'status','captured',
      'planets',v.planets,'amount_cents',v.amount_cents,
      'balance',coalesce(v_balance,0),'duplicate',true);
 end if;
 if v.status<>'created' then raise exception 'purchase not capturable' using errcode='22023'; end if;
 if exists(select 1 from public.ifund_planet_purchases
   where paypal_capture_id=p_capture_id and id<>p_purchase_id)
 then raise exception 'capture already allocated' using errcode='23505'; end if;
 perform pg_advisory_xact_lock(hashtextextended(v.member_id::text,73215));
 v_balance:=public.ifund_planet_credit_purchase(v.member_id,v.planets,p_capture_id);
 update public.ifund_planet_purchases set
   paypal_capture_id=p_capture_id,provider_merchant_id=p_merchant_id,
   provider_fee_cents=p_provider_fee_cents,
   absorbed_fee_cents=p_provider_fee_cents,
   status='captured',captured_at=p_captured_at,updated_at=now()
   where id=v.id;
 return jsonb_build_object('ok',true,'purchase_id',v.id,'status','captured',
   'planets',v.planets,'amount_cents',v.amount_cents,
   'balance',v_balance,'duplicate',false);
end $$;
revoke all on function public.ifund_planet_purchase_finalize(uuid,text,text,text,timestamptz,text,bigint)
  from public,anon,authenticated;
grant execute on function public.ifund_planet_purchase_finalize(uuid,text,text,text,timestamptz,text,bigint)
 to service_role;

-- Full refund only (amount verified upstream). Clawback clamps to the
-- spendable balance; the already-spent remainder is recorded as shortfall.
-- A zero clawback writes no ledger row (planets<>0) but still records it.
create or replace function public.ifund_planet_purchase_refund(
 p_capture_id text,p_refund_id text,p_merchant_id text
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 v public.ifund_planet_purchases%rowtype;
 v_balance integer;
 v_clawback integer;
begin
 if current_user<>'service_role' then raise exception 'service role required' using errcode='42501'; end if;
 if p_capture_id !~ '^[A-Za-z0-9_-]{8,100}$'
    or p_refund_id !~ '^[A-Za-z0-9_-]{8,100}$'
    or nullif(p_merchant_id,'') is null then
   raise exception 'invalid refund proof' using errcode='22023'; end if;
 select * into v from public.ifund_planet_purchases
  where paypal_capture_id=p_capture_id for update;
 if not found or v.provider_merchant_id is distinct from p_merchant_id
   or v.status not in ('captured','refunded') then
   raise exception 'refund purchase identity invalid' using errcode='22023'; end if;
 if v.status='refunded' then
   if v.provider_refund_id is distinct from p_refund_id then
      raise exception 'refund replay conflicts' using errcode='23505'; end if;
   select w.balance into v_balance from public.ifund_planet_wallets w
     where w.user_id=v.member_id;
   return jsonb_build_object('ok',true,'purchase_id',v.id,'status','refunded',
     'duplicate',true,'clawback_planets',v.clawback_planets,
     'clawback_shortfall',v.clawback_shortfall,
     'balance',coalesce(v_balance,0));
 end if;
 perform pg_advisory_xact_lock(hashtextextended(v.member_id::text,73215));
 insert into public.ifund_planet_wallets(user_id) values (v.member_id)
   on conflict (user_id) do nothing;
 select w.balance into v_balance from public.ifund_planet_wallets w
   where w.user_id=v.member_id for update;
 v_clawback:=least(v_balance,v.planets);
 if v_clawback>0 then
   update public.ifund_planet_wallets
     set balance=balance-v_clawback,updated_at=now() where user_id=v.member_id;
   insert into public.ifund_planet_ledger(user_id,kind,planets,provider_ref)
     values (v.member_id,'purchase_refund',-v_clawback,p_refund_id);
 end if;
 update public.ifund_planet_purchases set status='refunded',
  provider_refund_id=p_refund_id,refunded_at=now(),updated_at=now(),
  clawback_planets=v_clawback,clawback_shortfall=v.planets-v_clawback
  where id=v.id;
 return jsonb_build_object('ok',true,'purchase_id',v.id,'status','refunded',
   'duplicate',false,'clawback_planets',v_clawback,
   'clawback_shortfall',v.planets-v_clawback,
   'balance',v_balance-v_clawback);
end $$;
revoke all on function public.ifund_planet_purchase_refund(text,text,text)
 from public,anon,authenticated;
grant execute on function public.ifund_planet_purchase_refund(text,text,text)
 to service_role;

-- Capture reversals can occur without a refund resource ID. Track their
-- immutable signed PayPal event IDs separately from ordinary refunds.
create or replace function public.ifund_planet_purchase_reverse(
 p_capture_id text,p_reversal_event_id text,p_merchant_id text
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 v public.ifund_planet_purchases%rowtype;
 v_balance integer;
 v_clawback integer;
begin
 if current_user<>'service_role' then
   raise exception 'service role required' using errcode='42501'; end if;
 if p_capture_id !~ '^[A-Za-z0-9_-]{8,100}$'
   or p_reversal_event_id !~ '^WH-[A-Z0-9-]{8,90}$'
   or nullif(p_merchant_id,'') is null then
     raise exception 'invalid reversal identity' using errcode='22023'; end if;
 select * into v from public.ifund_planet_purchases
  where paypal_capture_id=p_capture_id for update;
 if not found or v.provider_merchant_id is distinct from p_merchant_id
   or v.status not in ('captured','reversed') then
   raise exception 'purchase reversal identity mismatch' using errcode='22023'; end if;
 if v.status='reversed' then
   if v.provider_reversal_event_id is distinct from p_reversal_event_id then
     raise exception 'reversal replay conflict' using errcode='23505'; end if;
   select w.balance into v_balance from public.ifund_planet_wallets w
     where w.user_id=v.member_id;
   return jsonb_build_object('ok',true,'purchase_id',v.id,'status','reversed',
     'duplicate',true,'clawback_planets',v.clawback_planets,
     'clawback_shortfall',v.clawback_shortfall,
     'balance',coalesce(v_balance,0));
 end if;
 perform pg_advisory_xact_lock(hashtextextended(v.member_id::text,73215));
 insert into public.ifund_planet_wallets(user_id) values (v.member_id)
   on conflict (user_id) do nothing;
 select w.balance into v_balance from public.ifund_planet_wallets w
   where w.user_id=v.member_id for update;
 v_clawback:=least(v_balance,v.planets);
 if v_clawback>0 then
   update public.ifund_planet_wallets
     set balance=balance-v_clawback,updated_at=now() where user_id=v.member_id;
   insert into public.ifund_planet_ledger(user_id,kind,planets,provider_ref)
     values (v.member_id,'purchase_reversal',-v_clawback,p_reversal_event_id);
 end if;
 update public.ifund_planet_purchases
   set status='reversed',provider_reversal_event_id=p_reversal_event_id,
     refunded_at=now(),updated_at=now(),
     clawback_planets=v_clawback,clawback_shortfall=v.planets-v_clawback
   where id=v.id;
 return jsonb_build_object('ok',true,'purchase_id',v.id,'status','reversed',
   'duplicate',false,'clawback_planets',v_clawback,
   'clawback_shortfall',v.planets-v_clawback,
   'balance',v_balance-v_clawback);
end $$;
revoke all on function public.ifund_planet_purchase_reverse(text,text,text)
 from public,anon,authenticated;
grant execute on function public.ifund_planet_purchase_reverse(text,text,text)
 to service_role;

-- The signing broker must verify the entire planet receipt contract exists
-- before allowing the payment Worker to begin collecting real-money orders.
create or replace function public.ifund_planet_purchase_readiness()
returns jsonb language plpgsql stable security invoker
set search_path='' as $$
begin
 if current_user<>'service_role' then
   raise exception 'service role required' using errcode='42501'; end if;
 return jsonb_build_object('enabled',
   to_regclass('public.ifund_planet_purchases') is not null and
   to_regprocedure('public.ifund_planet_purchase_begin(uuid,text,text,text,integer,bigint)') is not null and
   to_regprocedure('public.ifund_planet_purchase_finalize(uuid,text,text,text,timestamp with time zone,text,bigint)') is not null and
   to_regprocedure('public.ifund_planet_purchase_refund(text,text,text)') is not null and
   to_regprocedure('public.ifund_planet_purchase_reverse(text,text,text)') is not null and
   to_regprocedure('public.ifund_planet_purchase_test_eligible(uuid)') is not null and
   to_regprocedure('public.ifund_planet_credit_purchase(uuid,integer,text)') is not null,
   'version',1);
end $$;
revoke all on function public.ifund_planet_purchase_readiness()
 from public,anon,authenticated;
grant execute on function public.ifund_planet_purchase_readiness() to service_role;
