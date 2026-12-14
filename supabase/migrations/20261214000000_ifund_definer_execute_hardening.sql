-- SECURITY DEFINER execute hardening (audit-repair loop, 2026-12-14).
--
-- Two gaps left by the 2026-12-13 migrations, caught by
-- tests/function-security.test.js (3 root-suite failures on main):
--
-- 1. Planets (20261213010000): the three public read RPCs
--    (ifund_planet_counts / _leaderboard / _featured_active) were granted to
--    anon + authenticated but never had the default PUBLIC execute revoked,
--    so any database role could call them. Revoke PUBLIC, keep the intended
--    anon/authenticated read access. ifund_planet_credit_purchase was revoked
--    from every client role with no service_role grant; the verified-payment
--    crediting path runs as service_role, so grant it explicitly (the same
--    pattern as ifund_store_provider_connection and the PayPal ledger RPCs).
--
-- 2. Training reconciliation (20261213220000): the live definitions were
--    recorded verbatim with no revoke/grant statements at all, so a fresh
--    database would expose every mutating training RPC to PUBLIC (anon via
--    PostgREST). The only caller is the ifund-weekly-agent-training edge
--    function, which authenticates with the service role key. Revoke
--    public/anon/authenticated and grant service_role only.
--
-- No function bodies, tables, or financial logic change. Idempotent:
-- revoke/grant statements are safe to re-run.

-- Planets: public reads stay public to the two client roles, not to PUBLIC.
revoke all on function public.ifund_planet_counts(jsonb) from public;
revoke all on function public.ifund_planet_leaderboard(text, text) from public;
revoke all on function public.ifund_planet_featured_active() from public;
grant execute on function public.ifund_planet_counts(jsonb) to anon, authenticated;
grant execute on function public.ifund_planet_leaderboard(text, text) to anon, authenticated;
grant execute on function public.ifund_planet_featured_active() to anon, authenticated;

-- Planets: verified-payment crediting is service-role only.
grant execute on function public.ifund_planet_credit_purchase(uuid, integer, text)
  to service_role;

-- Training control plane: service-role only (edge function caller).
revoke all on function public.ifund_training_advance_interpretations() from public, anon, authenticated;
revoke all on function public.ifund_training_optimized_claim() from public, anon, authenticated;
revoke all on function public.ifund_training_optimized_finish(uuid, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.ifund_training_optimized_plan_claim() from public, anon, authenticated;
revoke all on function public.ifund_training_optimized_plan_finish(uuid, boolean, text) from public, anon, authenticated;
revoke all on function public.ifund_training_optimized_release(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.ifund_training_optimized_start(text) from public, anon, authenticated;
revoke all on function public.ifund_training_optimized_sync() from public, anon, authenticated;
revoke all on function public.ifund_training_peer_claim() from public, anon, authenticated;
revoke all on function public.ifund_training_peer_finish(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.ifund_training_peer_release(uuid) from public, anon, authenticated;
revoke all on function public.ifund_training_peer_session_status(uuid) from public, anon, authenticated;
revoke all on function public.ifund_training_prepare_peer_briefings() from public, anon, authenticated;
revoke all on function public.ifund_training_refresh_peer_sessions() from public, anon, authenticated;
revoke all on function public.ifund_training_research_brief(text) from public, anon, authenticated;

grant execute on function public.ifund_training_advance_interpretations() to service_role;
grant execute on function public.ifund_training_optimized_claim() to service_role;
grant execute on function public.ifund_training_optimized_finish(uuid, text, text, jsonb) to service_role;
grant execute on function public.ifund_training_optimized_plan_claim() to service_role;
grant execute on function public.ifund_training_optimized_plan_finish(uuid, boolean, text) to service_role;
grant execute on function public.ifund_training_optimized_release(uuid, text, text, text) to service_role;
grant execute on function public.ifund_training_optimized_start(text) to service_role;
grant execute on function public.ifund_training_optimized_sync() to service_role;
grant execute on function public.ifund_training_peer_claim() to service_role;
grant execute on function public.ifund_training_peer_finish(uuid, jsonb) to service_role;
grant execute on function public.ifund_training_peer_release(uuid) to service_role;
grant execute on function public.ifund_training_peer_session_status(uuid) to service_role;
grant execute on function public.ifund_training_prepare_peer_briefings() to service_role;
grant execute on function public.ifund_training_refresh_peer_sessions() to service_role;
grant execute on function public.ifund_training_research_brief(text) to service_role;
