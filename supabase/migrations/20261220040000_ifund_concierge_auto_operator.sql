-- Automated concierge operator: claim lease + attempt counter for queued
-- executive-concierge video jobs. Owner direction 2026-12-20: an automated
-- trigger works the queue on a schedule so a member never waits for a
-- result that is never coming. The operator claims a job before rendering
-- (claimed_at lease, 45 minutes in the Worker), each claim increments
-- attempts, and a job that exhausts its attempts is failed honestly by the
-- Worker — the allowance is never completed for a failed generation.
--
-- Additive only. Apply BEFORE deploying Worker code that selects these
-- columns (JOB_SELECT / CONCIERGE_JOB_SELECT in worker/videoGeneration.js
-- carry claimed_at/attempts); existing rows read as unclaimed, 0 attempts.
-- RLS and grants are unchanged: the table stays service-role-only and the
-- Worker mediates every read/write, exactly as before.
-- operator_note is the operator's own last note (e.g. why a render attempt
-- was abandoned); it is never selected into member or pending views.

alter table public.ifund_video_generations
  add column if not exists claimed_at timestamptz;
alter table public.ifund_video_generations
  add column if not exists attempts integer not null default 0
  check (attempts >= 0);
alter table public.ifund_video_generations
  add column if not exists operator_note text
  check (operator_note is null or char_length(operator_note) <= 500);

-- Queue scans (pending list, oldest-pending age, claimed count) read the
-- awaiting_concierge slice oldest-first; the partial index keeps that
-- cheap and carries the lease columns the operator loop checks.
create index if not exists ifund_video_generations_concierge_claim
  on public.ifund_video_generations(created_at, claimed_at)
  where provider = 'executive-concierge' and state = 'awaiting_concierge';
