-- Unified image + video workflow (owner direction 2026-12-20): video
-- jobs carry exact start/end frame stills and a storyboard of scenes;
-- library media records honest provenance per asset.
--
-- Additive only. APPLY BEFORE deploying Worker code from this branch:
-- worker/videoGeneration.js selects start_frame/end_frame/scenes and
-- worker/media/memberMedia.js selects/inserts provenance, so without
-- this migration those routes fail closed.
--
-- Frame shape (jsonb, resolved server-side at submit; library frames are
-- owner-verified, provenance read from the media record, never the
-- client):
--   {source:'library', media_id, file_name, provenance:'ifund-image'|'uploaded'}
--   {source:'url', url, provenance:'external-url'}
-- Scenes: [{frame:<frame|null>, prompt, duration_seconds}] in order.

alter table public.ifund_member_media
  add column if not exists provenance text not null default 'uploaded'
  check (provenance in ('uploaded','ifund-image','extracted-frame',
    'ifund-video','self-hosted-video','concierge-video'));

alter table public.ifund_video_generations
  add column if not exists start_frame jsonb,
  add column if not exists end_frame jsonb,
  add column if not exists scenes jsonb not null default '[]'::jsonb;

alter table public.ifund_video_generations
  drop constraint if exists ifund_video_generations_frames_check;
alter table public.ifund_video_generations
  add constraint ifund_video_generations_frames_check check (
    (start_frame is null or jsonb_typeof(start_frame) = 'object')
    and (end_frame is null or jsonb_typeof(end_frame) = 'object')
    and jsonb_typeof(scenes) = 'array'
    and jsonb_array_length(scenes) <= 8
  );

-- Provenance is set at insert and immutable after, like the rest of the
-- media identity: an uploaded still can never be relabelled IFund-made.
create or replace function public.ifund_member_media_guard()
returns trigger language plpgsql set search_path='' as $$
begin
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('member-media:'||new.owner_id::text,0));
 if tg_op='INSERT' then
   if not exists (select 1 from public.ifund_profiles p
      where p.id=new.owner_id and p.account_status='active'
        and p.account_deletion_pending=false) then
      raise exception 'Active media owner required' using errcode='42501';
   end if;
   if (select count(*) from public.ifund_member_media where owner_id=new.owner_id)>=50
     or (select coalesce(sum(file_size),0) from public.ifund_member_media
          where owner_id=new.owner_id)+new.file_size>268435456 then
      raise exception 'Member media storage quota exceeded' using errcode='54000';
   end if;
 else
   if (new.id,new.owner_id,new.content_kind,new.content_type,new.file_name,
       new.file_size,new.object_store,new.object_path,new.object_etag,new.object_sha256,
       new.object_verified_at,new.created_at,new.provenance) is distinct from
      (old.id,old.owner_id,old.content_kind,old.content_type,old.file_name,
       old.file_size,old.object_store,old.object_path,old.object_etag,old.object_sha256,
       old.object_verified_at,old.created_at,old.provenance) then
       raise exception 'Member media identity is immutable' using errcode='42501';
   end if;
   if old.deletion_requested_at is not null
      and new.deletion_requested_at is distinct from old.deletion_requested_at then
       raise exception 'Pending media deletion cannot be undone' using errcode='42501';
   end if;
 end if;
 if new.object_verified_at>clock_timestamp() then
    raise exception 'R2 receipt cannot be future dated' using errcode='22023';
 end if;
 return new;
end $$;
revoke all on function public.ifund_member_media_guard() from public,anon,authenticated;
