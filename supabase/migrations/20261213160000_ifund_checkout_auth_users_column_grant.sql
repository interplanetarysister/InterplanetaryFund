-- Repair planet (and Premium one-time) checkout order creation.
--
-- Root cause (verified live 2026-12-13): ifund_planet_purchase_begin and
-- ifund_premium_one_time_begin are SECURITY INVOKER and verify the buyer with
--   select 1 from auth.users u join public.ifund_profiles p ...
-- but service_role has no SELECT privilege on auth.users in production, so
-- every begin raised 42501 "permission denied for table users" before any
-- purchase row was written. The PayPal popup closed with a generic checkout
-- error and no payment was taken; both purchase tables stayed empty.
--
-- Fix with the narrowest grant that satisfies the verification query:
-- column-level SELECT on exactly the three columns both begin RPCs read.
-- This is NOT broad SELECT on auth.users (no email, no credentials, no
-- metadata): service_role still cannot read any other auth.users column.
-- The Edge broker already resolves the member from the verified session
-- token; this grant only lets the invoker RPC re-check confirmation state.
grant select (id, email_confirmed_at, is_anonymous)
  on auth.users to service_role;
