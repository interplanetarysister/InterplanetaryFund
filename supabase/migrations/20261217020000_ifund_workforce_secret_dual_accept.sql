-- Dual-accept window for production workforce executor secret rotation
-- (owner approved 2026-12-17). Additive and idempotent: adds a nullable
-- next-digest column and teaches channel() to accept it as production
-- alongside the current digest, so the Worker secret can be rotated with
-- zero rejection window. The digest VALUE is set out-of-band during
-- rotation, never committed. Promotion after verification is one atomic
-- update: worker_secret_sha256 = next_worker_secret_sha256,
-- next_worker_secret_sha256 = null. Rollback during the window: set
-- next_worker_secret_sha256 = null (current key accepted throughout).
begin;
alter table ifund_ops.workforce_control
  add column if not exists next_worker_secret_sha256 text
  check (next_worker_secret_sha256 is null or (
    next_worker_secret_sha256 ~ '^[a-f0-9]{64}$'
    and next_worker_secret_sha256 is distinct from worker_secret_sha256
    and next_worker_secret_sha256 is distinct from preview_worker_secret_sha256));

create or replace function ifund_workforce_runtime.channel() returns text
language plpgsql stable security definer set search_path='' as $$
declare supplied text:=nullif(current_setting('request.headers',true),'')::jsonb->>'x-ifund-workforce-key'; fingerprint text; result text;
begin
  if supplied is null or length(supplied)<>64 then return null; end if;
  fingerprint:=encode(sha256(convert_to(supplied,'UTF8')),'hex');
  select case
    when fingerprint=c.worker_secret_sha256 then 'production'
    when fingerprint=c.next_worker_secret_sha256
      and c.next_worker_secret_sha256 is distinct from c.worker_secret_sha256
      and c.next_worker_secret_sha256 is distinct from c.preview_worker_secret_sha256
      then 'production'
    when fingerprint=c.preview_worker_secret_sha256 and c.preview_worker_secret_sha256 is distinct from c.worker_secret_sha256 then 'preview'
    else null end into result from ifund_ops.workforce_control c where c.singleton;
  return result;
end $$;
revoke all on function ifund_workforce_runtime.channel() from public,anon,authenticated;
commit;
