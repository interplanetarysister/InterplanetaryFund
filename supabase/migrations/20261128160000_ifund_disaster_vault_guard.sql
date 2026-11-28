-- Disaster-watch vault guard correction (follow-up to 20261126190000).
--
-- The original migration guarded vault-dependent work on
-- `pg_extension.extname = 'vault'`. On hosted Supabase the vault extension
-- is registered as `supabase_vault` (schema `vault`), so the guard was
-- false there: the `ifund_disaster_cron_token` was never created and
-- `ifund_disaster_authorize` failed closed on every call, which would have
-- left the watch unable to authenticate its own cron. The training
-- authorize function has no such guard — it queries
-- vault.decrypted_secrets directly — and works. This migration accepts both
-- extension names, so it applies on hosted Supabase and stays a no-op in
-- PGlite (no vault extension at all). Idempotent: the token is created
-- only if absent; the authorize function is replaced with the corrected
-- guard and the same grants as the original.

-- Cron token secret, created only where a vault extension exists.
do $$
begin
  if exists(select 1 from pg_extension where extname in ('vault', 'supabase_vault')) then
    if not exists(select 1 from vault.secrets where name = 'ifund_disaster_cron_token') then
      perform vault.create_secret(encode(gen_random_bytes(32), 'hex'), 'ifund_disaster_cron_token', 'Internal authenticated iFund disaster-watch cron');
    end if;
  end if;
end $$;

-- Same body as 20261126190000's ifund_disaster_authorize, with the guard
-- corrected to accept both vault extension names. The dynamic vault lookup
-- is kept so the function can still be created where vault is absent
-- (PGlite), where it fails closed (false).
create or replace function public.ifund_disaster_authorize(p_token text)
returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_ok boolean := false;
begin
  if p_token is null or length(p_token) <> 64 then
    return false;
  end if;
  if not exists(select 1 from pg_extension where extname in ('vault', 'supabase_vault')) then
    return false;
  end if;
  execute $vault$
    select exists(
      select 1 from vault.decrypted_secrets
      where name = 'ifund_disaster_cron_token'
        and encode(extensions.digest(convert_to($1, 'UTF8'), 'sha256'), 'hex') =
            encode(extensions.digest(convert_to(decrypted_secret, 'UTF8'), 'sha256'), 'hex')
    )
  $vault$ into v_ok using p_token;
  return coalesce(v_ok, false);
end
$$;
revoke all on function public.ifund_disaster_authorize(text) from public, anon, authenticated;
-- service_role exists on hosted Supabase but not in PGlite; grant only
-- where the role exists so this migration applies in both.
do $$
begin
  if exists(select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.ifund_disaster_authorize(text) to service_role;
  end if;
end $$;
