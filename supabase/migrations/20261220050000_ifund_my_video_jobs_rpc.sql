-- Agent chat per-user context (2026-12-20): a member reads ONLY their own
-- video jobs + concierge queue position through this RPC. The jobs table
-- stays service-role-only; the isolated agent-question Worker must not
-- gain a Supabase service secret, so owner scoping lives here:
-- auth.uid() is the only filter input, no parameter can name another user.
create or replace function public.ifund_my_video_jobs()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(job order by job.created_at desc), '[]'::jsonb)
  from (
    select
      j.request_id, j.owner_id, j.provider, j.state, j.prompt,
      j.campaign_id, j.media_id, j.attempts, j.claimed_at, j.error,
      j.created_at, j.updated_at,
      case when j.state = 'awaiting_concierge' then (
        select count(*)::int from public.ifund_video_generations q
        where q.provider = 'executive-concierge'
          and q.state = 'awaiting_concierge'
          and q.created_at <= j.created_at
      ) end as queue_position,
      (select count(*)::int from public.ifund_video_generations q
        where q.provider = 'executive-concierge'
          and q.state = 'awaiting_concierge') as queue_pending
    from public.ifund_video_generations j
    where j.owner_id = auth.uid()
    order by j.created_at desc
    limit 10
  ) job;
$$;
revoke all on function public.ifund_my_video_jobs() from public, anon;
grant execute on function public.ifund_my_video_jobs() to authenticated;
