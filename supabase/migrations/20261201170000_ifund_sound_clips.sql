-- Sound clips for videos + video soundtracks (Media Studio audio editor).
--
-- APPLIED LIVE 2026-12-01 to Supabase project ssibsfmtodgximseeqsv. Additive:
-- two new tables, no changes to existing tables. Clips point at audio files
-- library (ifund_member_media, R2) — no second media store. An administrator
-- shares a clip with every account holder by setting shared=true; the Worker
-- (service role) is the only reader/writer, exactly like the provider token
-- and video-job tables. A soundtrack links a video media row to a clip; the
-- video file itself is unchanged — the player plays the clip in sync.
--
-- Lifecycle: deleting the underlying media deletes its clip rows, and
-- deleting a clip deletes its soundtrack rows (cascade), so no dangling
-- references survive a member's media deletion.
create table if not exists public.ifund_sound_clips (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id) on delete cascade,
 media_id uuid not null references public.ifund_member_media(id) on delete cascade,
 title text not null check (char_length(title) between 1 and 120),
 source text not null check (source in ('upload', 'generated', 'tone')),
 layer text not null check (layer in ('voice', 'music', 'effects')),
 shared boolean not null default false,
 duration_seconds numeric check (duration_seconds is null or duration_seconds >= 0),
 created_at timestamptz not null default now(),
 constraint ifund_sound_clips_one_clip_per_media unique (media_id)
);
create index if not exists ifund_sound_clips_owner_created
 on public.ifund_sound_clips(owner_id, created_at desc, id desc);
create index if not exists ifund_sound_clips_shared_created
 on public.ifund_sound_clips(shared, created_at desc, id desc)
 where shared = true;

create table if not exists public.ifund_video_soundtracks (
 video_media_id uuid primary key references public.ifund_member_media(id) on delete cascade,
 clip_id uuid not null references public.ifund_sound_clips(id) on delete cascade,
 owner_id uuid not null references auth.users(id) on delete cascade,
 gain numeric not null default 0.8 check (gain >= 0 and gain <= 1),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists ifund_video_soundtracks_clip
 on public.ifund_video_soundtracks(clip_id);

alter table public.ifund_sound_clips enable row level security;
alter table public.ifund_video_soundtracks enable row level security;
revoke all on public.ifund_sound_clips from public, anon, authenticated;
revoke all on public.ifund_video_soundtracks from public, anon, authenticated;
