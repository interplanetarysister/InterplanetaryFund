-- Renumbered 2026-12-13 from 20261130000000 (PR #426) so it applies after
-- the December migrations; no function it replaces was redefined later.
-- The donor-facing itemization label is exactly "PayPal fees & handling"
-- (owner decision 2026-12-13); the optional IFund support donation remains
-- a separate line.
-- Donor-covers-PayPal-fee, OPTIONAL shape (owner decision 2026-11-30,
-- revising the 2026-11-28 mandatory decision): covering the PayPal
-- processing fee is donor-chosen, never imposed. The dialogs offer a
-- pre-selected "Cover the processing fee" option at the computed fee; the
-- donor may lower it to $0 or any amount up to the computed fee.
-- processing_fee_cents is the donor-chosen COVER, stored on every
-- intent/purchase row. computed_fee_cents is the fee the schedule computes
-- for the amount (the suggestion and the cap); finalize reads it to split
-- the actual fee PayPal took (provider_fee_cents) into the part the donor
-- covered and the part that came out of the gift. Uncovered-fee policy
-- (owner default): when the donor covers less than the actual fee, the
-- shortfall comes OUT OF THE GIFT — the campaign ledger credit is
-- gift - max(0, min(actual, computed) - cover). IFund absorbs only the
-- estimate-vs-actual excess (actual above the computed fee), recorded as
-- absorbed_fee_cents. The optional shape resolves the PayPal anti-surcharge
-- conflict: an optional, donor-chosen tip is not a surcharge. If the
-- provider fee is missing from the capture (PayPal may omit the
-- breakdown), the credit is the full gift and absorbed_fee_cents is null,
-- as before.
-- SOURCE ONLY: apply to Supabase and deploy the matching Edge Function and
-- Worker before enabling; until then the new fields are unused and the old
-- fee-free totals keep working. Apply order: this migration, then the Edge
-- Function, then the Worker.
-- Rate basis: PayPal published U.S. standard commercial rate 2.99% + $0.49,
-- configured via IFUND_PAYPAL_FEE_PCT / IFUND_PAYPAL_FEE_FIXED_CENTS; the
-- PayPal dashboard confirmation is still outstanding.

alter table public.ifund_payment_intents
  add column if not exists processing_fee_cents bigint,
  add column if not exists computed_fee_cents bigint;
alter table public.ifund_donations
  add column if not exists provider_fee_cents bigint,
  add column if not exists absorbed_fee_cents bigint;
alter table public.ifund_platform_support_donations
  add column if not exists processing_fee_cents bigint,
  add column if not exists computed_fee_cents bigint,
  add column if not exists provider_fee_cents bigint,
  add column if not exists absorbed_fee_cents bigint;
alter table public.ifund_premium_one_time_purchases
  add column if not exists processing_fee_cents bigint,
  add column if not exists computed_fee_cents bigint,
  add column if not exists provider_fee_cents bigint,
  add column if not exists absorbed_fee_cents bigint;

alter table public.ifund_payment_intents
  add constraint ifund_payment_intents_processing_fee_nonnegative
  check (processing_fee_cents is null or processing_fee_cents>=0),
  add constraint ifund_payment_intents_computed_fee_nonnegative
  check (computed_fee_cents is null or computed_fee_cents>=0),
  add constraint ifund_payment_intents_computed_fee_covers_cover
  check (computed_fee_cents is null or processing_fee_cents is null
    or computed_fee_cents>=processing_fee_cents);
alter table public.ifund_donations
  add constraint ifund_donations_provider_fee_nonnegative
  check (provider_fee_cents is null or provider_fee_cents>=0),
  add constraint ifund_donations_absorbed_fee_nonnegative
  check (absorbed_fee_cents is null or absorbed_fee_cents>=0);
alter table public.ifund_platform_support_donations
  add constraint ifund_platform_support_processing_fee_nonnegative
  check (processing_fee_cents is null or processing_fee_cents>=0),
  add constraint ifund_platform_support_computed_fee_nonnegative
  check (computed_fee_cents is null or computed_fee_cents>=0),
  add constraint ifund_platform_support_computed_fee_covers_cover
  check (computed_fee_cents is null or processing_fee_cents is null
    or computed_fee_cents>=processing_fee_cents),
  add constraint ifund_platform_support_provider_fee_nonnegative
  check (provider_fee_cents is null or provider_fee_cents>=0),
  add constraint ifund_platform_support_absorbed_fee_nonnegative
  check (absorbed_fee_cents is null or absorbed_fee_cents>=0);
alter table public.ifund_premium_one_time_purchases
  add constraint ifund_premium_processing_fee_nonnegative
  check (processing_fee_cents is null or processing_fee_cents>=0),
  add constraint ifund_premium_computed_fee_nonnegative
  check (computed_fee_cents is null or computed_fee_cents>=0),
  add constraint ifund_premium_computed_fee_covers_cover
  check (computed_fee_cents is null or processing_fee_cents is null
    or computed_fee_cents>=processing_fee_cents),
  add constraint ifund_premium_provider_fee_nonnegative
  check (provider_fee_cents is null or provider_fee_cents>=0),
  add constraint ifund_premium_absorbed_fee_nonnegative
  check (absorbed_fee_cents is null or absorbed_fee_cents>=0);

-- Campaign finalize: records the donor-chosen cover (processor_fee_cents
-- = total - gift - optional support), the computed fee the schedule
-- produced (computed_fee_cents, the suggestion and the cap), the actual fee
-- PayPal took (provider_fee_cents), and the amount IFund absorbs when the
-- actual fee exceeds the computed fee (absorbed_fee_cents). The campaign
-- ledger credit is the gift minus the uncovered part of the estimated fee:
-- gift - max(0, min(actual, computed) - cover). A re-finalize (webhook
-- after the capture call) may carry the actual fee when the first finalize
-- did not; a different actual fee for the same capture is a conflict. The
-- ledger entry is immutable: when it already exists, the check compares
-- against the credit in effect when it was written (from the provider fee
-- known then, or the full gift if none was known yet), not the newly
-- computed credit — a fee arriving late patches the donation row only.
drop function if exists public.ifund_finalize_verified_live_paypal_capture(text,text,bigint,text,text);
CREATE OR REPLACE FUNCTION public.ifund_finalize_verified_live_paypal_capture(p_order_id text, p_capture_id text, p_captured_cents bigint, p_capture_status text, p_currency text, p_provider_fee_cents bigint default null)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_intent public.ifund_payment_intents%rowtype;
  v_donation public.ifund_donations%rowtype;
  v_ledger public.ifund_ledger_entries%rowtype;
  v_displayed_fee bigint;
  v_computed_fee bigint;
  v_absorbed_fee bigint;
  v_campaign_credit bigint;
  v_ledger_expected bigint;
begin
  if p_capture_status is distinct from 'COMPLETED'
     or p_currency is distinct from 'USD'
     or p_order_id is null or length(p_order_id) < 8
     or p_capture_id is null or length(p_capture_id) < 8
     or (p_provider_fee_cents is not null and p_provider_fee_cents < 0) then
    raise exception 'Unverified or malformed PayPal capture';
  end if;
  select * into v_intent
  from public.ifund_payment_intents
  where paypal_order_id = p_order_id and environment = 'live'
  for update;
  if not found then raise exception 'No matching live PayPal intent'; end if;
  if v_intent.status not in ('created','approved','captured') then
    raise exception 'PayPal intent not eligible for capture';
  end if;
  if p_captured_cents <> v_intent.total_cents
      or (v_intent.paypal_capture_id is not null and v_intent.paypal_capture_id <> p_capture_id) then
    raise exception 'Captured amount or identity differs from stored intent';
  end if;
  v_displayed_fee := v_intent.total_cents - v_intent.gift_cents - v_intent.optional_support_cents;
  -- The computed fee is the suggestion the donor was shown (and the cap on
  -- the cover). Rows written before it was stored fall back to the cover,
  -- which reproduces the pre-rework behavior.
  v_computed_fee := coalesce(v_intent.computed_fee_cents, v_intent.processing_fee_cents);
  v_absorbed_fee := case when p_provider_fee_cents is null then null
    else greatest(0, p_provider_fee_cents - v_computed_fee) end;
  -- The uncovered part of the estimated fee comes out of the gift; only
  -- the excess over the computed fee is IFund's to absorb. With no provider
  -- fee on the capture (PayPal omitted the breakdown), the credit is the
  -- full gift and the absorbed amount is null, as before.
  v_campaign_credit := case when p_provider_fee_cents is null then v_intent.gift_cents
    else v_intent.gift_cents - greatest(0, least(p_provider_fee_cents, v_computed_fee) - v_intent.processing_fee_cents) end;

  insert into public.ifund_donations (
     campaign_id, donor_id, paypal_order_id, paypal_capture_id,
     gift_cents, optional_support_cents, currency, status, captured_at, payment_channel,
     charged_cents, processor_fee_cents, provider_fee_cents, absorbed_fee_cents,
     paypal_capture_verified_at
  ) values (
     v_intent.campaign_id, v_intent.donor_id, p_order_id, p_capture_id,
     v_intent.gift_cents, v_intent.optional_support_cents, 'USD', 'captured', now(), v_intent.payment_channel,
     v_intent.total_cents, v_displayed_fee, p_provider_fee_cents, v_absorbed_fee, now()
  ) on conflict (paypal_order_id) do nothing;

  select * into v_donation from public.ifund_donations where paypal_order_id = p_order_id;
  if not found or v_donation.status <> 'captured'
    or v_donation.paypal_capture_id is distinct from p_capture_id
    or v_donation.campaign_id <> v_intent.campaign_id
    or v_donation.donor_id is distinct from v_intent.donor_id
    or v_donation.gift_cents <> v_intent.gift_cents
    or v_donation.optional_support_cents <> v_intent.optional_support_cents
    or v_donation.charged_cents is distinct from v_intent.total_cents
    or v_donation.processor_fee_cents is distinct from v_displayed_fee
    or v_donation.paypal_capture_verified_at is null then
    raise exception 'Donation identity conflict: manual reconciliation required';
  end if;
  if v_donation.provider_fee_cents is null and p_provider_fee_cents is not null then
    update public.ifund_donations set provider_fee_cents=p_provider_fee_cents,
      absorbed_fee_cents=v_absorbed_fee where id=v_donation.id;
  elsif v_donation.provider_fee_cents is not null and p_provider_fee_cents is not null
    and v_donation.provider_fee_cents <> p_provider_fee_cents then
    raise exception 'Donation provider fee conflict: manual reconciliation required';
  end if;

  -- The ledger entry carries the campaign credit. If it already exists it
  -- was written by an earlier finalize with the credit from the provider
  -- fee known then (the stored provider fee, or the full gift if none was
  -- known yet); a fee arriving later does not rewrite it.
  v_ledger_expected := v_campaign_credit;
  select * into v_ledger from public.ifund_ledger_entries
    where operation_key = 'paypal:live:capture:' || p_capture_id;
  if found then
    v_ledger_expected := case when v_donation.provider_fee_cents is null then v_intent.gift_cents
      else v_intent.gift_cents - greatest(0, least(v_donation.provider_fee_cents, v_computed_fee) - v_intent.processing_fee_cents) end;
  end if;

  insert into public.ifund_ledger_entries (
    operation_key, donation_id, campaign_id, paypal_capture_id,
    entry_type, amount_cents, currency, environment
  ) values (
    'paypal:live:capture:' || p_capture_id,
    v_donation.id, v_intent.campaign_id, p_capture_id,
    'capture', v_campaign_credit, 'USD','live'
  ) on conflict (operation_key) do nothing;

  select * into v_ledger from public.ifund_ledger_entries
    where operation_key = 'paypal:live:capture:' || p_capture_id;
  if not found or v_ledger.donation_id <> v_donation.id
     or v_ledger.campaign_id <> v_intent.campaign_id
     or v_ledger.amount_cents <> v_ledger_expected
     or v_ledger.entry_type <> 'capture' or v_ledger.environment <> 'live' then
    raise exception 'Ledger conflict: manual reconciliation required';
  end if;

  update public.ifund_payment_intents
    set status='captured', paypal_capture_id=p_capture_id,
        captured_at=coalesce(captured_at,now()), updated_at=now()
    where id=v_intent.id;
  return v_donation.id;
end;
$function$
;

revoke all on function public.ifund_finalize_verified_live_paypal_capture(text,text,bigint,text,text,bigint) from public,anon,authenticated;
grant execute on function public.ifund_finalize_verified_live_paypal_capture(text,text,bigint,text,text,bigint) to service_role;

-- Platform-support begin: the donor-chosen cover (processing_fee_cents)
-- is stored alongside the support amount, with the computed fee
-- (computed_fee_cents, the suggestion and the cap) so finalize can split
-- the actual fee; the total charged is amount + cover.
drop function if exists public.ifund_platform_support_begin(text,bigint,text,text,uuid);
drop function if exists public.ifund_platform_support_begin(text,bigint,bigint,text,text,uuid);
create or replace function public.ifund_platform_support_begin(
  p_request_key text,p_amount_cents bigint,p_processing_fee_cents bigint,p_checkout_token_hash text,
  p_payment_channel text,p_donor_id uuid,p_computed_fee_cents bigint default null
) returns jsonb language plpgsql security invoker set search_path=''
as $$
declare
 v public.ifund_platform_support_donations%rowtype;
 v_computed_fee bigint;
begin
 if current_user<>'service_role' then
   raise exception 'service role required' using errcode='42501';
 end if;
 v_computed_fee := coalesce(p_computed_fee_cents, p_processing_fee_cents);
 if p_request_key !~ '^[A-Za-z0-9_-]{16,100}$'
   or p_amount_cents is null or p_amount_cents<100 or p_amount_cents>100000000
   or p_processing_fee_cents is null or p_processing_fee_cents<0
   or v_computed_fee is null or v_computed_fee<0 or v_computed_fee<p_processing_fee_cents
   or p_checkout_token_hash !~ '^[0-9a-f]{64}$'
   or p_payment_channel not in ('paypal','card','googlepay','applepay','venmo')
 then raise exception 'invalid platform support request' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_request_key,91827));
 select * into v from public.ifund_platform_support_donations
   where request_key=p_request_key for update;
 if found then
   if v.amount_cents<>p_amount_cents or v.processing_fee_cents is distinct from p_processing_fee_cents
     or (v.computed_fee_cents is not null and v.computed_fee_cents<>v_computed_fee)
     or v.checkout_token_hash<>p_checkout_token_hash
     or v.payment_channel<>p_payment_channel or v.donor_id is distinct from p_donor_id
   then raise exception 'platform support request identity conflict' using errcode='23505'; end if;
   return jsonb_build_object('ok',true,'support_id',v.id,
      'order_id',v.paypal_order_id,'status',v.status,'custom_id',v.custom_id,
      'processing_fee_cents',v.processing_fee_cents,
      'computed_fee_cents',v.computed_fee_cents);
 end if;
 insert into public.ifund_platform_support_donations
  (request_key,donor_id,custom_id,payment_channel,amount_cents,processing_fee_cents,computed_fee_cents,currency,environment,
   checkout_token_hash,status)
 values(p_request_key,p_donor_id,'IFUND-PLATFORM-'||gen_random_uuid()::text,
   p_payment_channel,p_amount_cents,p_processing_fee_cents,v_computed_fee,'USD','live',p_checkout_token_hash,'initiated')
 returning * into v;
 return jsonb_build_object('ok',true,'support_id',v.id,
   'order_id',null,'status',v.status,'custom_id',v.custom_id,
   'processing_fee_cents',v.processing_fee_cents,
   'computed_fee_cents',v.computed_fee_cents);
end $$;
revoke all on function public.ifund_platform_support_begin(text,bigint,bigint,text,text,uuid,bigint)
  from public,anon,authenticated;
grant execute on function public.ifund_platform_support_begin(text,bigint,bigint,text,text,uuid,bigint)
  to service_role;

-- Platform-support finalize: records the actual fee PayPal took and the
-- amount IFund absorbs when it exceeds the computed fee. The uncovered part
-- of the estimated fee comes out of the support itself (IFund is the
-- recipient here, so there is no separate campaign credit to reduce).
drop function if exists public.ifund_platform_support_finalize(uuid,text,text,text,timestamptz,text);
create or replace function public.ifund_platform_support_finalize(
  p_support_id uuid,p_order_id text,p_capture_id text,
  p_merchant_id text,p_captured_at timestamptz,p_custom_id text,
  p_provider_fee_cents bigint default null
) returns jsonb
language plpgsql security invoker
set search_path='' set "TimeZone"='UTC'
as $$
declare
 v public.ifund_platform_support_donations%rowtype;
 v_at timestamptz;
 v_computed_fee bigint;
 v_absorbed_fee bigint;
begin
 if current_user<>'service_role' then
   raise exception 'service role required' using errcode='42501';
 end if;
 if p_order_id !~ '^[A-Za-z0-9_-]{8,100}$'
   or p_capture_id !~ '^[A-Za-z0-9_-]{8,100}$'
   or p_custom_id !~ '^IFUND-PLATFORM-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
   or (p_merchant_id is not null and nullif(p_merchant_id,'') is null)
   or (p_captured_at is not null
     and (p_captured_at > now()+interval '5 minutes'
       or p_captured_at < now()-interval '7 days'))
   or (p_provider_fee_cents is not null and p_provider_fee_cents<0)
 then raise exception 'invalid immutable provider receipt' using errcode='22023'; end if;
 select * into v from public.ifund_platform_support_donations
 where id=p_support_id for update;
 if not found or v.custom_id<>p_custom_id
   or v.paypal_order_id is distinct from p_order_id
   or v.amount_cents<100 or v.currency<>'USD' or v.environment<>'live'
 then raise exception 'platform support identity conflict' using errcode='22023'; end if;
 v_computed_fee := coalesce(v.computed_fee_cents, v.processing_fee_cents);
 v_absorbed_fee := case when p_provider_fee_cents is null or v.processing_fee_cents is null then null
   else greatest(0, p_provider_fee_cents - v_computed_fee) end;
 if v.status='captured' then
   if v.paypal_capture_id is distinct from p_capture_id
   then raise exception 'replayed capture conflicts' using errcode='23505'; end if;
   if v.provider_fee_cents is null and p_provider_fee_cents is not null then
     update public.ifund_platform_support_donations set provider_fee_cents=p_provider_fee_cents,
       absorbed_fee_cents=v_absorbed_fee,updated_at=now() where id=v.id;
   elsif v.provider_fee_cents is not null and p_provider_fee_cents is not null
     and v.provider_fee_cents<>p_provider_fee_cents then
     raise exception 'platform support provider fee conflict' using errcode='23505';
   end if;
   return jsonb_build_object('ok',true,'support_id',v.id,'status','captured',
      'duplicate',true);
 end if;
 if v.status not in ('created','approved') then raise exception 'platform support not capturable' using errcode='22023'; end if;
 if exists(select 1 from public.ifund_platform_support_donations
   where paypal_capture_id=p_capture_id and id<>p_support_id)
 then raise exception 'capture already allocated' using errcode='23505'; end if;
 v_at=coalesce(p_captured_at,now());
 update public.ifund_platform_support_donations set
   paypal_capture_id=p_capture_id,provider_merchant_id=p_merchant_id,
   provider_fee_cents=p_provider_fee_cents,absorbed_fee_cents=v_absorbed_fee,
   status='captured',captured_at=v_at,updated_at=now() where id=v.id;
 return jsonb_build_object('ok',true,'support_id',v.id,'status','captured',
   'duplicate',false);
end $$;
revoke all on function public.ifund_platform_support_finalize(uuid,text,text,text,timestamptz,text,bigint)
  from public,anon,authenticated;
grant execute on function public.ifund_platform_support_finalize(uuid,text,text,text,timestamptz,text,bigint)
 to service_role;

-- Premium begin: the donor-chosen cover (processing_fee_cents) is stored
-- alongside the $4.99 price, with the computed fee (computed_fee_cents,
-- the suggestion and the cap) so finalize can split the actual fee; the
-- total charged is 499 + cover. Based on the verified-member version
-- (20261123000007), unchanged apart from the fee.
drop function if exists public.ifund_premium_one_time_begin(uuid,text,text,text);
drop function if exists public.ifund_premium_one_time_begin(uuid,text,text,text,bigint);
create or replace function public.ifund_premium_one_time_begin(
  p_member_id uuid,p_request_key text,p_checkout_token_hash text,p_payment_channel text,
  p_processing_fee_cents bigint,p_computed_fee_cents bigint default null
) returns jsonb language plpgsql security invoker set search_path=''
as $$
declare
 v public.ifund_premium_one_time_purchases%rowtype;
 v_now timestamptz:=statement_timestamp();
 v_computed_fee bigint;
begin
 if current_user<>'service_role' then
   raise exception 'service role required' using errcode='42501';
 end if;
 v_computed_fee := coalesce(p_computed_fee_cents, p_processing_fee_cents);
 if p_member_id is null or p_request_key !~ '^[A-Za-z0-9_-]{16,100}$'
   or p_checkout_token_hash !~ '^[0-9a-f]{64}$'
   or p_payment_channel not in ('paypal','card','googlepay')
   or p_processing_fee_cents is null or p_processing_fee_cents<0
   or v_computed_fee is null or v_computed_fee<0 or v_computed_fee<p_processing_fee_cents
 then raise exception 'invalid checkout request' using errcode='22023'; end if;
 if not exists (
   select 1 from auth.users u
   join public.ifund_profiles p on p.id=u.id
   where u.id=p_member_id and u.email_confirmed_at is not null
     and coalesce(u.is_anonymous,false)=false
     and p.account_status='active' and p.account_deletion_pending is false
 ) then raise exception 'verified active member required' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_member_id::text,73214));
 select * into v from public.ifund_premium_one_time_purchases
   where request_key=p_request_key for update;
 if found then
   if v.member_id<>p_member_id or v.checkout_token_hash<>p_checkout_token_hash
     or v.payment_channel<>p_payment_channel or v.status='refunded'
     or v.processing_fee_cents is distinct from p_processing_fee_cents
     or (v.computed_fee_cents is not null and v.computed_fee_cents<>v_computed_fee)
   then raise exception 'purchase request identity conflict' using errcode='23505'; end if;
   return jsonb_build_object('ok',true,'purchase_id',v.id,
      'order_id',v.paypal_order_id,'status',v.status,'custom_id',v.custom_id,
      'processing_fee_cents',v.processing_fee_cents,
      'computed_fee_cents',v.computed_fee_cents);
 end if;
 if exists(select 1 from public.ifund_subscription_intents
    where member_id=p_member_id and status in ('initiated','approval_pending','pending','active','past_due'))
 then raise exception 'existing recurring plan requires management' using errcode='23505'; end if;
 if exists(select 1 from ifund_access.member_entitlements
    where owner_id=p_member_id and status='active' and valid_until>v_now)
 then raise exception 'active Premium entitlement already exists' using errcode='23505'; end if;
 if exists(select 1 from public.ifund_premium_one_time_purchases
    where member_id=p_member_id
      and ((status in ('initiated','created') and updated_at>v_now-interval '24 hours')
        or(status='captured' and valid_until>v_now)))
 then raise exception 'an existing Premium purchase must be completed or reconciled first' using errcode='23505'; end if;
 insert into public.ifund_premium_one_time_purchases
  (member_id,request_key,checkout_token_hash,custom_id,payment_channel,
   amount_cents,processing_fee_cents,computed_fee_cents,currency,environment,status)
 values(p_member_id,p_request_key,p_checkout_token_hash,'IFUND-PREMIUM-'||gen_random_uuid()::text,
   p_payment_channel,499,p_processing_fee_cents,v_computed_fee,'USD','live','initiated') returning * into v;
 return jsonb_build_object('ok',true,'purchase_id',v.id,
   'order_id',null,'status',v.status,'custom_id',v.custom_id,
   'processing_fee_cents',v.processing_fee_cents,
   'computed_fee_cents',v.computed_fee_cents);
end $$;
revoke all on function public.ifund_premium_one_time_begin(uuid,text,text,text,bigint,bigint)
 from public,anon,authenticated;
grant execute on function public.ifund_premium_one_time_begin(uuid,text,text,text,bigint,bigint) to service_role;

-- Premium finalize: records the actual fee PayPal took and the amount IFund
-- absorbs when it exceeds the computed fee.
drop function if exists public.ifund_premium_one_time_finalize(uuid,text,text,text,timestamptz,text);
create or replace function public.ifund_premium_one_time_finalize(
  p_purchase_id uuid,p_order_id text,p_capture_id text,
  p_merchant_id text,p_captured_at timestamptz,p_custom_id text,
  p_provider_fee_cents bigint default null
) returns jsonb
language plpgsql security invoker
set search_path='' set "TimeZone"='UTC'
as $$
declare
 v public.ifund_premium_one_time_purchases%rowtype;
 v_ent ifund_access.member_entitlements%rowtype;
 v_expiry timestamptz;
 v_computed_fee bigint;
 v_absorbed_fee bigint;
begin
 if current_user <> 'service_role' then
   raise exception 'service role required' using errcode='42501';
 end if;
 if p_order_id !~ '^[A-Za-z0-9_-]{8,100}$'
   or p_capture_id !~ '^[A-Za-z0-9_-]{8,100}$'
   or p_custom_id !~ '^IFUND-PREMIUM-[0-9a-f-]{36}$'
   or nullif(p_merchant_id,'') is null
   or p_captured_at is null
   or p_captured_at > now()+interval '5 minutes'
   or p_captured_at < now()-interval '7 days'
   or (p_provider_fee_cents is not null and p_provider_fee_cents<0)
 then raise exception 'invalid immutable provider receipt' using errcode='22023'; end if;
 select * into v from public.ifund_premium_one_time_purchases
 where id=p_purchase_id for update;
 if not found or v.custom_id<>p_custom_id
   or v.paypal_order_id is distinct from p_order_id
   or v.amount_cents<>499 or v.currency<>'USD' or v.environment<>'live'
 then raise exception 'purchase identity conflict' using errcode='22023'; end if;
 v_computed_fee := coalesce(v.computed_fee_cents, v.processing_fee_cents);
 v_absorbed_fee := case when p_provider_fee_cents is null or v.processing_fee_cents is null then null
   else greatest(0, p_provider_fee_cents - v_computed_fee) end;
 if v.status='captured' then
   if v.paypal_capture_id is distinct from p_capture_id
      or v.provider_merchant_id is distinct from p_merchant_id
      or v.captured_at is distinct from p_captured_at
   then raise exception 'replayed capture conflicts' using errcode='23505'; end if;
   if v.provider_fee_cents is null and p_provider_fee_cents is not null then
     update public.ifund_premium_one_time_purchases set provider_fee_cents=p_provider_fee_cents,
       absorbed_fee_cents=v_absorbed_fee,updated_at=now() where id=v.id;
   elsif v.provider_fee_cents is not null and p_provider_fee_cents is not null
     and v.provider_fee_cents<>p_provider_fee_cents then
     raise exception 'purchase provider fee conflict' using errcode='23505';
   end if;
   return jsonb_build_object('ok',true,'purchase_id',v.id,'status','captured',
      'valid_until',v.valid_until,'duplicate',true);
 end if;
 if v.status<>'created' then raise exception 'purchase not capturable' using errcode='22023'; end if;
 if exists(select 1 from public.ifund_premium_one_time_purchases
   where paypal_capture_id=p_capture_id and id<>p_purchase_id)
 then raise exception 'capture already allocated' using errcode='23505'; end if;
 perform pg_advisory_xact_lock(hashtextextended(v.member_id::text, 73214));
 select * into v_ent from ifund_access.member_entitlements
   where owner_id=v.member_id for update;
 if found and v_ent.status='active' and v_ent.valid_until>now()
    and (v_ent.provider is distinct from 'paypal'
      or v_ent.receipt_id is distinct from p_capture_id)
 then raise exception 'another active Premium purchase requires manual reconciliation' using errcode='55000'; end if;
 v_expiry=p_captured_at+interval '1 month';
 update public.ifund_premium_one_time_purchases set
   paypal_capture_id=p_capture_id,provider_merchant_id=p_merchant_id,
   provider_fee_cents=p_provider_fee_cents,absorbed_fee_cents=v_absorbed_fee,
   status='captured',captured_at=p_captured_at,valid_until=v_expiry,
   updated_at=now() where id=v.id;
 insert into ifund_access.member_entitlements
   (owner_id,tier,status,verified_at,valid_until,provider,receipt_id)
 values (v.member_id,'basic','active',p_captured_at,v_expiry,'paypal',p_capture_id)
 on conflict(owner_id) do update set
   tier='basic',status='active',verified_at=excluded.verified_at,
   valid_until=excluded.valid_until,provider='paypal',receipt_id=excluded.receipt_id,
   trial_started_at=null,trial_end=null;
 return jsonb_build_object('ok',true,'purchase_id',v.id,
   'status','captured','valid_until',v_expiry,'duplicate',false);
end $$;
revoke all on function public.ifund_premium_one_time_finalize(uuid,text,text,text,timestamptz,text,bigint)
  from public,anon,authenticated;
grant execute on function public.ifund_premium_one_time_finalize(uuid,text,text,text,timestamptz,text,bigint)
 to service_role;

-- The readiness check pins the begin/finalize signatures; update it for the
-- new fee parameters or premium readiness would report false.
create or replace function public.ifund_premium_one_time_readiness()
returns jsonb language plpgsql stable security invoker
set search_path='' as $$
begin
 if current_user<>'service_role' then
   raise exception 'service role required' using errcode='42501'; end if;
 return jsonb_build_object('enabled',
   to_regclass('public.ifund_premium_one_time_purchases') is not null and
   to_regprocedure('public.ifund_premium_one_time_begin(uuid,text,text,text,bigint,bigint)') is not null and
   to_regprocedure('public.ifund_premium_one_time_finalize(uuid,text,text,text,timestamp with time zone,text,bigint)') is not null and
   to_regprocedure('public.ifund_premium_one_time_refund(text,text,text)') is not null and
   to_regprocedure('public.ifund_premium_one_time_reverse(text,text,text)') is not null,
   'version',1);
end $$;
revoke all on function public.ifund_premium_one_time_readiness()
 from public,anon,authenticated;
grant execute on function public.ifund_premium_one_time_readiness() to service_role;
