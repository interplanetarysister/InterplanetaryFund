-- Follow-up to already released migrations; do not rewrite migration history.
alter table public.ifund_video_generations drop constraint if exists ifund_video_generations_state_check;
alter table public.ifund_video_generations add constraint ifund_video_generations_state_check
 check (state in ('submitted','running','provider_pending','provider_completed','awaiting_concierge','awaiting_self_hosted','saving','completed','failed'));
alter table public.ifund_member_media drop constraint if exists ifund_member_media_provenance_check;
alter table public.ifund_member_media alter column provenance set default 'legacy-unknown';
alter table public.ifund_member_media add constraint ifund_member_media_provenance_check
 check (provenance in ('legacy-unknown','uploaded','ifund-image','extracted-frame','external-url','ifund-video','self-hosted-video','byok-video','concierge-video'));
-- Serialize admission for each owner. The Worker also prechecks before
-- reserving an allowance; this DB guard closes simultaneous-submit races.
create or replace function public.ifund_guard_self_hosted_active_jobs()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.provider <> 'self-hosted' or
     new.state not in ('awaiting_self_hosted','running','provider_pending','provider_completed','saving') then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if old.owner_id = new.owner_id and old.provider = 'self-hosted' and
       old.state in ('awaiting_self_hosted','running','provider_pending','provider_completed','saving') then
      return new;
    end if;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.owner_id::text, 20261220));
  if (select count(*) from public.ifund_video_generations
      where owner_id = new.owner_id and provider = 'self-hosted' and
      state in ('awaiting_self_hosted','running','provider_pending','provider_completed','saving')) >= 2 then
    raise exception 'Your server already has two active video jobs.' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.ifund_guard_self_hosted_active_jobs() from public, anon, authenticated;
drop trigger if exists ifund_guard_self_hosted_active_jobs on public.ifund_video_generations;
create trigger ifund_guard_self_hosted_active_jobs
before insert or update of owner_id, provider, state on public.ifund_video_generations
for each row execute function public.ifund_guard_self_hosted_active_jobs();
