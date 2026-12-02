-- First-run onboarding marker: set when a member finishes or skips onboarding.
-- Additive only. A member's own row is readable under the existing
-- ifund_profiles_read policy (table-wide select grant to authenticated), and
-- the column update below follows the comm_prefs precedent
-- (20261120123320_ifund_restore_owner_communication_preference_update_grant_20261120):
-- own-row update policy plus a column grant to authenticated, never to anon.
-- Source-only until deploy; the onboarding step degrades to the dashboard
-- when this column is absent.
alter table public.ifund_profiles
  add column if not exists onboarding_seen_at timestamptz;

revoke update (onboarding_seen_at) on table public.ifund_profiles from public, anon;
grant update (onboarding_seen_at) on table public.ifund_profiles to authenticated;

do $$
begin
  if not has_column_privilege('authenticated', 'public.ifund_profiles', 'onboarding_seen_at', 'UPDATE') then
    raise exception 'authenticated must hold UPDATE (onboarding_seen_at) on public.ifund_profiles';
  end if;
  if has_column_privilege('anon', 'public.ifund_profiles', 'onboarding_seen_at', 'UPDATE') then
    raise exception 'anon must not hold UPDATE (onboarding_seen_at) on public.ifund_profiles';
  end if;
end $$;
