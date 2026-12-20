-- Issue lifecycle follow-up (2026-12-19): structural dedupe of the
-- verified-repair confirmation + proof-link allowlist alignment.
-- Additive only; supersedes the two issue RPCs from 20261219210000
-- in place (same signatures/grants, all other behavior preserved).
--
-- Dedupe: when the reporter is also a super_admin, the verified
-- transition previously relied on the reporter row and the admin
-- fan-out row colliding on canonical_operation_id
-- ('issue-verified:<id>:<user>') to avoid two confirmations. That
-- worked only by key coincidence. The fan-out below now explicitly
-- excludes the reporter, so a reporter-admin receives exactly one
-- confirmation (the reporter copy, linking to the proof) by
-- construction, and every other super_admin still receives one.
-- Admin notice scope is unchanged: super_admin fan-out only.
--
-- Proof links: the SQL pattern alone accepted internal paths the
-- notifications UI (safeNoticeDestination allowlist) renders as
-- dead-end text. ifund_issue_proof_link_ok mirrors that allowlist
-- (lowercase, bounded query keys tab/section/item/campaign/request,
-- bounded hash) so an accepted proof link always opens somewhere.
-- The table CHECK constraint is left as-is so existing rows and
-- unrelated updates are never blocked; enforcement lives in the
-- report/transition RPCs. A stored proof link that no longer passes
-- must be replaced by the admin at verify time (the UI pre-fills and
-- flags it) -- verified still refuses without a resolvable proof.

create or replace function public.ifund_issue_proof_link_ok(p_path text)
returns boolean language sql immutable
set search_path='' as $fn$
  select p_path is not null
    and char_length(p_path) <= 256
    and p_path ~ ('^/(campaign/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}'
      || '|(community|blogs|institutions|missions)(/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})?'
      || '|admin(/(social-moderation|audit|help|ops|integrations|deletions|studio|sponsor-inquiries|sustainability))?'
      || '|following|notifications|dashboard|inbox|mail|mine|agents|support|help'
      || '|subscriptions|plans|profile|connections|permissions|messaging|finances'
      || '|campaigns|ops|social|discover)'
      || '(\?(tab|section|item|campaign|request)=[a-z0-9][a-z0-9-]{0,63}'
      || '(&(tab|section|item|campaign|request)=[a-z0-9][a-z0-9-]{0,63})*)?'
      || '(#[a-z0-9][a-z0-9-]{0,63})?$');
$fn$;
revoke all on function public.ifund_issue_proof_link_ok(text)
  from public, anon, authenticated;

create or replace function public.ifund_issue_report(
  p_title text, p_detail text default null, p_proof_url text default null)
returns uuid language plpgsql volatile security definer
set search_path='' set row_security='off' as $fn$
declare v_uid uuid := auth.uid(); v_id uuid;
begin
  if v_uid is null or not exists (
    select 1 from auth.users u where u.id = v_uid
      and u.is_anonymous is false and u.email_confirmed_at is not null)
  then raise exception 'Confirmed account required' using errcode='42501'; end if;
  if p_title is null or char_length(btrim(p_title)) not between 3 and 200
     or (p_detail is not null and char_length(p_detail) > 4000)
     or (p_proof_url is not null
         and not public.ifund_issue_proof_link_ok(p_proof_url))
  then raise exception 'Invalid issue report' using errcode='22023'; end if;
  if (select count(*) from public.ifund_issue_events e
      where e.reporter_id = v_uid and e.created_at > now() - interval '1 hour') >= 10
  then raise exception 'Too many reports; please try later' using errcode='22023'; end if;
  insert into public.ifund_issue_events(reporter_id,title,detail,proof_url)
  values (v_uid, btrim(p_title), p_detail, p_proof_url)
  returning id into v_id;
  perform public.ifund_notify_super_admins(
    'Issue reported: ' || left(btrim(p_title),120),
    'A member reported an issue. Open the admin audit tab to track its repair.',
    '/admin?tab=audit', 'issue-found:' || v_id::text);
  return v_id;
end $fn$;
revoke all on function public.ifund_issue_report(text,text,text) from public, anon;
grant execute on function public.ifund_issue_report(text,text,text) to authenticated;

create or replace function public.ifund_issue_transition(
  p_issue uuid, p_status text,
  p_proof_url text default null, p_verification_note text default null)
returns text language plpgsql volatile security definer
set search_path='' set row_security='off' as $fn$
declare v_row public.ifund_issue_events%rowtype;
begin
  if not (coalesce(auth.role(),' ') = 'service_role'
          or coalesce(public.ifund_current_user_is_verified_super_admin(),false))
  then raise exception 'Super-administrator access required' using errcode='42501'; end if;
  if p_status not in ('repairing','repaired','verified')
  then raise exception 'Invalid issue status' using errcode='22023'; end if;
  select * into v_row from public.ifund_issue_events where id = p_issue for update;
  if not found then raise exception 'Issue unavailable' using errcode='42501'; end if;
  if v_row.status = 'verified' and p_status <> 'verified'
  then raise exception 'Verified issues cannot move backwards' using errcode='22023'; end if;
  if p_status = 'verified' then
    if not public.ifund_issue_proof_link_ok(coalesce(p_proof_url, v_row.proof_url))
       or p_verification_note is null
       or char_length(btrim(p_verification_note)) not between 10 and 2000
    then raise exception 'Verified requires an internal proof link and verification note'
      using errcode='22023'; end if;
  end if;
  update public.ifund_issue_events set
    status = p_status,
    proof_url = coalesce(p_proof_url, proof_url),
    verification_note = coalesce(p_verification_note, verification_note),
    verified_at = case when p_status='verified'
                       then coalesce(verified_at, now()) else verified_at end,
    updated_at = now()
  where id = p_issue
  returning * into v_row;
  if p_status = 'verified' then
    if v_row.reporter_id is not null then
      insert into public.ifund_notifications(owner_id,title,body,type,link,canonical_operation_id)
      values (v_row.reporter_id,
              'Repair confirmed: ' || left(v_row.title,120),
              'The issue you reported has been repaired and verified: ' ||
                left(v_row.verification_note,500) ||
                ' Open the linked page to see the proof.',
              'system', v_row.proof_url,
              'issue-verified:' || v_row.id::text || ':' || v_row.reporter_id::text)
      on conflict (canonical_operation_id)
        where canonical_operation_id is not null do nothing;
    end if;
    -- Admin fan-out, explicitly excluding the reporter so a
    -- reporter who is also a super_admin gets exactly one
    -- confirmation (above), never two.
    insert into public.ifund_notifications(owner_id,title,body,type,link,canonical_operation_id)
    select u.id,
           left('Repair confirmed: ' || left(v_row.title,120),200),
           left('Verified repair: ' || left(v_row.verification_note,500),4000),
           'system', v_row.proof_url,
           'issue-verified:' || v_row.id::text || ':' || u.id::text
    from auth.users u
    where u.raw_app_meta_data->>'role' = 'super_admin'
      and u.email_confirmed_at is not null
      and u.is_anonymous is false
      and u.id is distinct from v_row.reporter_id
    on conflict (canonical_operation_id)
      where canonical_operation_id is not null do nothing;
  end if;
  return v_row.status;
end $fn$;
revoke all on function public.ifund_issue_transition(uuid,text,text,text)
  from public, anon;
grant execute on function public.ifund_issue_transition(uuid,text,text,text)
  to authenticated;
