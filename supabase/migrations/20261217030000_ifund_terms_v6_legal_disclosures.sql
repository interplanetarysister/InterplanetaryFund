-- Terms 2026-12-15-v5 -> 2026-12-17-v6 (legal disclosures: nonprofit
-- fundraiser, crypto processor-only, agent-action liability, fee
-- completeness). Accept v5 or v6 during re-acceptance transition;
-- frontend MemberAccess gate requires v6. Deploy with Pages together.
do $$
begin
  if exists (select 1 from pg_constraint
             where conname='ifund_legal_acceptances_terms_version_check') then
    alter table public.ifund_legal_acceptances
      drop constraint ifund_legal_acceptances_terms_version_check;
  end if;
  alter table public.ifund_legal_acceptances
    add constraint ifund_legal_acceptances_terms_version_check
    check (terms_version in ('2026-10-13-v3','2026-11-10-v4','2026-12-15-v5','2026-12-17-v6'));
exception when undefined_table then null;
end $$;
create or replace function public.ifund_current_user_has_current_terms()
returns boolean language sql stable set search_path='' as $$
  select exists (
    select 1 from public.ifund_legal_acceptances as la
    where la.owner_id = (select auth.uid())
      and la.terms_version in ('2026-12-15-v5','2026-12-17-v6')
      and la.explicit_consent is true
      and la.accepted_at is not null
  );
$$;
do $$
begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
             where n.nspname='ifund_private' and p.proname='verified_email_creator') then
    execute $sql$
      create or replace function public.ifund_eligible_community_member(p_user uuid)
      returns boolean language sql stable security invoker set search_path = ''
      as $fn$
        select p_user = auth.uid()
          and ifund_private.verified_email_creator()
          and exists (select 1 from public.ifund_profiles p
                      where p.id=p_user and p.account_status='active'
                        and p.account_deletion_pending=false)
          and exists (select 1 from public.ifund_legal_acceptances l
                      where l.owner_id=p_user and l.explicit_consent=true
                        and l.terms_version in ('2026-12-15-v5','2026-12-17-v6'))
      $fn$;
      revoke all on function public.ifund_eligible_community_member(uuid) from public;
      grant execute on function public.ifund_eligible_community_member(uuid) to authenticated;
    $sql$;
  end if;
end $$;
