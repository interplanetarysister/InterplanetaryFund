-- Structured, post-scoped accessibility metadata. Video bytes stay in R2.
-- No client table access; owner writes require exact verified media hash and
-- explicit consent to publish the description and captions with the post.
create table public.ifund_post_accessibility (
 post_id uuid primary key references public.ifund_posts(id) on delete cascade,
 media_id uuid not null references public.ifund_member_media(id) on delete cascade,
 media_sha256 text not null check (media_sha256 ~ '^[a-f0-9]{64}$'),
 language text not null check (language ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3}$'),
 description text not null check (length(trim(description)) between 1 and 2000),
 captions jsonb not null check (jsonb_typeof(captions)='array' and octet_length(captions::text)<=65536),
 updated_at timestamptz not null default now()
);
alter table public.ifund_post_accessibility enable row level security;
revoke all on public.ifund_post_accessibility from public,anon,authenticated;

create function public.ifund_set_post_accessibility(p_post uuid,p_media uuid,p_sha text,p_description text,p_captions jsonb,p_language text,p_publish boolean)
returns void language plpgsql security definer set search_path='' as $$
declare cue jsonb; a integer; b integer; last_end integer:=0;
begin
 if auth.uid() is null or not coalesce(public.ifund_member_connection_allowed(),false)
   or not coalesce(public.ifund_current_user_has_current_terms(),false) or p_publish is distinct from true then
  raise exception 'Verified owner and explicit public review required' using errcode='42501';
 end if;
 -- Lock parent rows to serialize attachment/deletion with this write.
 perform 1 from public.ifund_posts s join public.ifund_member_media m on m.id=s.media_id
 where s.id=p_post and s.author_id=auth.uid() and m.id=p_media and m.owner_id=auth.uid()
   and m.object_sha256=p_sha and m.content_kind='video' and m.deletion_requested_at is null
   and public.ifund_post_visible(s.id) for update of s,m;
 if not found then raise exception 'Matching visible owned video required' using errcode='42501'; end if;
 if p_language is null or p_language !~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3}$' or p_description is null or length(trim(p_description)) not between 1 and 2000
   or p_captions is null or jsonb_typeof(p_captions) <> 'array' then
  raise exception 'Invalid accessibility metadata' using errcode='22023'; end if;
 if jsonb_array_length(p_captions) not between 1 and 120 or octet_length(p_captions::text)>65536 then
   raise exception 'Invalid caption count or size' using errcode='22023'; end if;
 for cue in select value from jsonb_array_elements(p_captions) loop
  if jsonb_typeof(cue)<>'object' then raise exception 'Invalid cue' using errcode='22023'; end if;
  if (select count(*) from jsonb_object_keys(cue))<>3
    or not (cue ?& array['start_ms','end_ms','text'])
    or jsonb_typeof(cue->'start_ms') is distinct from 'number'
    or jsonb_typeof(cue->'end_ms') is distinct from 'number'
    or jsonb_typeof(cue->'text') is distinct from 'string'
    or (cue->>'start_ms') !~ '^[0-9]{1,7}$' or (cue->>'end_ms') !~ '^[0-9]{1,7}$'
    or length(trim(cue->>'text')) not between 1 and 500 or (cue->>'text') ~ '[<>]' then
    raise exception 'Invalid cue' using errcode='22023'; end if;
  a:=(cue->>'start_ms')::integer; b:=(cue->>'end_ms')::integer;
  if a<last_end or b<=a or b>3600000 then raise exception 'Invalid cue timing' using errcode='22023'; end if;
  last_end:=b;
 end loop;
 insert into public.ifund_post_accessibility(post_id,media_id,media_sha256,language,description,captions)
 values(p_post,p_media,p_sha,p_language,trim(p_description),p_captions)
 on conflict(post_id) do update set media_id=excluded.media_id,media_sha256=excluded.media_sha256,
 language=excluded.language,description=excluded.description,captions=excluded.captions,updated_at=now();
end $$;
revoke all on function public.ifund_set_post_accessibility(uuid,uuid,text,text,jsonb,text,boolean) from public,anon,authenticated;
grant execute on function public.ifund_set_post_accessibility(uuid,uuid,text,text,jsonb,text,boolean) to authenticated;

-- Read only the exact currently attached and publicly visible post metadata.
-- Does not disclose owner, private object paths, source hash, or timestamps.
create function public.ifund_public_post_accessibility(p_post uuid,p_media uuid)
returns table(description text,captions jsonb,language text)
language sql stable security definer set search_path='' as $$
 select a.description,a.captions,a.language from public.ifund_post_accessibility a
 join public.ifund_posts s on s.id=a.post_id and s.media_id=a.media_id
 join public.ifund_member_media m on m.id=a.media_id and m.owner_id=s.author_id
 and m.object_sha256=a.media_sha256
 where s.id=p_post and m.id=p_media and m.content_kind='video' and m.deletion_requested_at is null
 and public.ifund_post_visible(s.id)
$$;
revoke all on function public.ifund_public_post_accessibility(uuid,uuid) from public,anon,authenticated;
grant execute on function public.ifund_public_post_accessibility(uuid,uuid) to anon,authenticated;

create function public.ifund_remove_post_accessibility(p_post uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'Owner required' using errcode='42501'; end if;
 delete from public.ifund_post_accessibility a using public.ifund_posts s
 where a.post_id=s.id and s.id=p_post and s.author_id=auth.uid();
end $$;
revoke all on function public.ifund_remove_post_accessibility(uuid) from public,anon,authenticated;
grant execute on function public.ifund_remove_post_accessibility(uuid) to authenticated;

-- A detached or replaced attachment cannot silently reactivate old captions.
create function public.ifund_clear_changed_post_accessibility() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if old.media_id is distinct from new.media_id or old.author_id is distinct from new.author_id then
  delete from public.ifund_post_accessibility where post_id=old.id;
 end if;
 return new;
end $$;
revoke all on function public.ifund_clear_changed_post_accessibility() from public,anon,authenticated;
create trigger ifund_clear_changed_post_accessibility_trigger
 after update of media_id,author_id on public.ifund_posts
 for each row execute function public.ifund_clear_changed_post_accessibility();
