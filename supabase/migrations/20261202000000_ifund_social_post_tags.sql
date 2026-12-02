-- #ifund tag for the IFund social feed (2026-12-01): server-derived tags on
-- public.ifund_posts, plus a tag filter on the public feed RPC.
--
-- Tags are derived from the post body by a BEFORE trigger, so the existing
-- browser insert grant (author_id, body[, media_id]) and RLS policies stay
-- untouched: clients never write tags directly, and a client that tries is
-- refused by the column grant. #ifund is open to every signed-in member
-- under the same posting gate as any other post (verified email + live
-- account); existing report/hide moderation covers abuse. No premium gate,
-- no approval queue.
--
-- Rule (shared with apps/web/src/lib/socialPosts.js extractHashtags, which
-- returns the same sorted, capped list): # followed by 1-50 [A-Za-z0-9_],
-- lowercased, deduped, capped at the alphabetically-first 10.

alter table public.ifund_posts
 add column if not exists tags text[] not null default '{}';

create index if not exists ifund_posts_tags_idx
 on public.ifund_posts using gin (tags);

create or replace function public.ifund_extract_post_tags(p_body text)
returns text[] language sql immutable set search_path = '' as $$
 select coalesce(
  (select array_agg(t order by t)
   from (select distinct lower(m[1]) as t
         from regexp_matches(coalesce(p_body, ''), '#([A-Za-z0-9_]{1,50})', 'g') as m
         order by t
         limit 10) s),
  '{}'::text[]);
$$;
-- The trigger below calls this pure function, so it must stay executable by
-- the inserting role (it reads no data). Trigger invocation itself needs no
-- execute grant, which is why the trigger function is revoked below.
revoke all on function public.ifund_extract_post_tags(text) from public;
grant execute on function public.ifund_extract_post_tags(text) to anon,authenticated;

create or replace function public.ifund_set_social_post_tags()
returns trigger language plpgsql security invoker set search_path = '' as $ifund$
begin
 new.tags := public.ifund_extract_post_tags(new.body);
 return new;
end $ifund$;
revoke all on function public.ifund_set_social_post_tags()
 from public,anon,authenticated;
drop trigger if exists ifund_social_post_tags_trigger on public.ifund_posts;
create trigger ifund_social_post_tags_trigger
 before insert or update of body on public.ifund_posts
 for each row execute function public.ifund_set_social_post_tags();

-- One-time backfill for posts written before this migration. The trigger
-- only fires on body changes, so an explicit tags assignment stands.
update public.ifund_posts
 set tags = public.ifund_extract_post_tags(body)
 where tags = '{}';

-- Replace the 3-arg feed RPC with a 4-arg version. The old signature is
-- dropped first: keeping both overloads would make zero-argument calls
-- (used by existing callers and tests) ambiguous. All four parameters
-- default, so existing named-argument and zero-argument callers keep
-- working unchanged. Tags are stored lowercased, so the filter lowercases
-- its input; archive rows carry no tags and are excluded while a tag
-- filter is active.
drop function if exists public.ifund_public_social_feed(timestamptz, text, uuid);

create or replace function public.ifund_public_social_feed(
 p_before timestamptz default null,p_before_id text default null,p_author uuid default null,
 p_tag text default null)
returns table(id text,body text,posted_at timestamptz,display_name text,
 profile_id uuid,source_platform text,external_url text,media_url text)
language sql stable security definer set search_path = '' as $$
 with feed as (
 select 'post-'||s.id::text as id,s.body,s.created_at as posted_at,
 case when p.public_profile_enabled and p.account_status='active'
 and not p.account_deletion_pending then p.display_name end as display_name,
 case when p.public_profile_enabled and p.account_status='active'
 and not p.account_deletion_pending then p.id end as profile_id,
 null::text as source_platform,null::text as external_url,
 case when m.id is not null then '/api/media/public/file/'||m.id::text||'.'||
   case m.content_type
     when 'video/mp4' then 'mp4' when 'video/webm' then 'webm'
     when 'image/png' then 'png' when 'image/jpeg' then 'jpg'
     when 'image/webp' then 'webp' when 'image/gif' then 'gif'
   end end as media_url
 from public.ifund_posts s left join public.ifund_profiles p on p.id=s.author_id
 left join public.ifund_member_media m on m.id=s.media_id
   and m.deletion_requested_at is null and m.content_kind in ('video','image')
 where not exists(select 1 from public.ifund_social_reports r
 where r.post_id=s.id and r.status in ('open','removed'))
 and (p_tag is null or lower(p_tag) = any(s.tags))
 and (p_author is null or (s.author_id=p_author and p.public_profile_enabled and p.show_posts
 and p.account_status='active' and not p.account_deletion_pending))
 union all
 select 'archive-'||s.id,s.content,coalesce(s.created_date,s.created_at),
 s.author_name,null::uuid,s.source_platform,s.external_url,s.media_url
 from public.ifund_social_post s
 where p_author is null and p_tag is null and s.source_system='base44_public_social_archive'
 and not exists(select 1 from public.ifund_social_archive_reports r
  where r.archive_id=s.id and r.status in ('open','removed'))
 )
 select f.id,f.body,f.posted_at,f.display_name,f.profile_id,
 f.source_platform,f.external_url,f.media_url from feed f
 where p_before is null or (f.posted_at,f.id)<(p_before,p_before_id)
 order by f.posted_at desc,f.id desc limit 24
$$;
revoke all on function public.ifund_public_social_feed(timestamptz,text,uuid,text)
 from public,anon,authenticated;
grant execute on function public.ifund_public_social_feed(timestamptz,text,uuid,text)
 to anon,authenticated;
