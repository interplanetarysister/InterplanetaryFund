-- Repair: the trusted email add-on RPCs are security-invoker and
-- service_role-only, but service_role had no usage on schema ifund_ops
-- and no privileges on the email tables, so plan registration, intent
-- binding, event staging, plan identity and reconciliation all failed
-- with 42501 before doing any work. Grant only what those RPCs touch.
-- service_role exists on hosted Supabase but not in PGlite; guard it.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant usage on schema ifund_ops to service_role';
    execute 'grant select, insert, update, delete on '
      || 'ifund_ops.campaign_email_billing_plan, '
      || 'ifund_ops.campaign_email_addon_billing, '
      || 'ifund_ops.campaign_email_checkout_intents, '
      || 'ifund_ops.campaign_email_provider_events '
      || 'to service_role';
  end if;
end
$$;
