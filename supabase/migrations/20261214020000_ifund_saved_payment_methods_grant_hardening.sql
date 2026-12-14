-- Saved payment methods grant hardening.
-- 20261127190000 created ifund_saved_payment_methods but was never applied
-- to the live database, so every signed-in GET /api/payments/saved-methods
-- failed in the payment-ledger broker (missing relation) and the
-- subscriptions page showed "Your saved payment methods could not be
-- loaded." Applying that migration restores the feature.
-- This follow-up aligns the grants with the table's stated contract: all
-- authoritative writes go through the signed ifund-payment-ledger broker
-- with the service role. The original migration also granted authenticated
-- members direct insert/update/delete (owner-scoped by RLS), which would
-- let a member fabricate a saved-method row -- including a PayPal payment
-- token reference that was never vaulted through the verified flow --
-- bypassing the broker entirely. The member UI never queries this table
-- directly (it uses /api/payments/saved-methods), so direct member writes
-- are removed; owner-scoped select remains as defense in depth.
revoke insert,update,delete on public.ifund_saved_payment_methods from authenticated;
drop policy if exists ifund_saved_payment_methods_owner_insert
  on public.ifund_saved_payment_methods;
drop policy if exists ifund_saved_payment_methods_owner_update
  on public.ifund_saved_payment_methods;
drop policy if exists ifund_saved_payment_methods_owner_delete
  on public.ifund_saved_payment_methods;
