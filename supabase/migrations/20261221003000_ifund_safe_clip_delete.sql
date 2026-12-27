-- A separate clip deletion must not cascade away an existing soundtrack.
-- Retain underlying library-media deletion behavior and FKs unchanged.
-- FOR UPDATE conflicts with the referencing insert's FK KEY SHARE lock.
-- With the clip row locked, verify there are no links before deleting.
create or replace function public.ifund_delete_unattached_sound_clip(
  p_owner_id uuid, p_clip_id uuid
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  locked_id uuid;
begin
  select id into locked_id
  from public.ifund_sound_clips
  where id = p_clip_id and owner_id = p_owner_id
  for update;
  if not found then
    return pg_catalog.jsonb_build_object('status','not_found');
  end if;
  if exists (select 1 from public.ifund_video_soundtracks where clip_id = locked_id) then
    return pg_catalog.jsonb_build_object('status','attached');
  end if;
  delete from public.ifund_sound_clips
    where id = locked_id and owner_id = p_owner_id;
  if not found then
    return pg_catalog.jsonb_build_object('status','not_found');
  end if;
  return pg_catalog.jsonb_build_object('status','deleted','clip_id',locked_id,'owner_id',p_owner_id);
end;
$$;
revoke all on function public.ifund_delete_unattached_sound_clip(uuid,uuid)
  from public,anon,authenticated;
grant execute on function public.ifund_delete_unattached_sound_clip(uuid,uuid)
  to service_role;
