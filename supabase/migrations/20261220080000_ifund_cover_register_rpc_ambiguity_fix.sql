-- Cover-attach repair (2026-12-20): RETURNS TABLE(owner_id ...) makes
-- owner_id a PL/pgSQL variable, so the unqualified owner_id in the
-- ceiling count raised 42702 (ambiguous column) on every call and
-- PostgREST surfaced HTTP 400 — no cover ever registered through this
-- RPC. Qualify the ledger columns with a table alias. Ceilings, owner
-- checks and fail-closed behavior are unchanged.
-- Round 5 cover-upload repair (2026-12-18): the ifund-agent-question
-- Worker generates covers in-process but has no SUPABASE_SECRET_KEY and
-- must never receive one just to register a cover object. This RPC lets
-- the verified owner (auth.uid()) register their own public cover object
-- with the same quota ceilings the Pages upload route enforces
-- (10/owner/24h, 500/global/24h, counted on ledger rows), while the
-- table itself stays revoked from anon/authenticated. The 2 GiB reserve
-- trigger still applies on insert.
create or replace function public.ifund_register_public_cover_object(
  p_object_key text,
  p_content_type text,
  p_byte_count integer,
  p_sha256 text
) returns table(object_key text, owner_id uuid, content_type text,
                byte_count integer, object_sha256 text)
language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := auth.uid();
  v_owner_count integer;
  v_global_count integer;
begin
  if v_owner is null then
    raise exception 'Sign in before registering a cover.' using errcode = '42501';
  end if;
  if p_object_key !~ '^campaigns/public/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.jpg$'
     or p_content_type <> 'image/jpeg'
     or p_byte_count is null or p_byte_count < 1 or p_byte_count > 5242880
     or p_sha256 !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid cover object registration.' using errcode = '22023';
  end if;
  if not exists (
    select 1 from auth.users u
    join public.ifund_profiles p on p.id = u.id
    where u.id = v_owner
      and u.email_confirmed_at is not null
      and p.account_status = 'active'
      and p.account_deletion_pending = false
  ) then
    raise exception 'A confirmed, active account is required.' using errcode = '42501';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(26112028);
  select count(*) into v_owner_count
    from public.ifund_public_cover_objects o
   where o.owner_id = v_owner and o.created_at > now() - interval '24 hours';
  select count(*) into v_global_count
    from public.ifund_public_cover_objects o
   where o.created_at > now() - interval '24 hours';
  if v_owner_count >= 10 or v_global_count >= 500 then
    raise exception 'The image upload limit has been reached.' using errcode = '54000';
  end if;
  return query
    insert into public.ifund_public_cover_objects
      (object_key, owner_id, content_type, byte_count, object_sha256)
    values (p_object_key, v_owner, p_content_type, p_byte_count, p_sha256)
    returning ifund_public_cover_objects.object_key,
              ifund_public_cover_objects.owner_id,
              ifund_public_cover_objects.content_type,
              ifund_public_cover_objects.byte_count,
              ifund_public_cover_objects.object_sha256;
end $$;
revoke all on function public.ifund_register_public_cover_object(text,text,integer,text)
  from public, anon;
grant execute on function public.ifund_register_public_cover_object(text,text,integer,text)
  to authenticated;

-- Owner-scoped status lookup for ambiguous register responses: the
-- caller may only ever see its own object row.
create or replace function public.ifund_public_cover_object_status(
  p_object_key text
) returns table(object_key text, owner_id uuid, object_sha256 text,
                byte_count integer, deleted_at timestamptz)
language sql security definer set search_path = '' as $$
  select o.object_key, o.owner_id, o.object_sha256, o.byte_count, o.deleted_at
    from public.ifund_public_cover_objects o
   where o.object_key = p_object_key
     and o.owner_id = auth.uid()
   limit 1;
$$;
revoke all on function public.ifund_public_cover_object_status(text)
  from public, anon;
grant execute on function public.ifund_public_cover_object_status(text)
  to authenticated;
