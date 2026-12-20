-- Generated-image prompt metadata on the private library row
-- (owner direction 2026-12-20): Editor -> Turn into a video and
-- Back to Generator must know the image's own title/description/style
-- in any browser, not only where localStorage snapshot survives.
--
-- Additive only. APPLY BEFORE deploying code from this branch:
-- worker/media/memberMedia.js selects/inserts these columns, so
-- without this migration the library routes fail closed.
-- Existing rows keep null metadata: no description is fabricated
-- from a filename, and those images keep an empty motion prompt
-- with an honest placeholder until regenerated.

alter table public.ifund_member_media
  add column if not exists prompt_title text
    check (prompt_title is null or char_length(prompt_title) <= 150),
  add column if not exists prompt_description text
    check (prompt_description is null or char_length(prompt_description) <= 900),
  add column if not exists prompt_style text
    check (prompt_style is null or char_length(prompt_style) <= 40);

-- Prompt metadata is set at insert and immutable after, like the rest
-- of the media identity.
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
       new.object_verified_at,new.created_at,new.provenance,
       new.prompt_title,new.prompt_description,new.prompt_style) is distinct from
      (old.id,old.owner_id,old.content_kind,old.content_type,old.file_name,
       old.file_size,old.object_store,old.object_path,old.object_etag,old.object_sha256,
       old.object_verified_at,old.created_at,old.provenance,
       old.prompt_title,old.prompt_description,old.prompt_style) then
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
