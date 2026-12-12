// Live-RPC reconciliation regression (audit items 6, 7, 10 — 2026-12-02).
//
// Applies supabase/migrations/20261202010000_ifund_live_rpc_reconciliation.sql
// to a fresh PGlite database with minimal scaffolding for the objects the live
// functions reference, then asserts for all thirteen functions:
//   * the function exists with the exact live signature,
//   * pg_get_functiondef output matches the live capture verbatim
//     (whitespace/case normalised — the EXPECTED defs below are the live
//     pg_get_functiondef strings from ssibsfmtodgximseeqsv, 2026-12-02),
//   * EXECUTE grants reproduce the live ACL exactly,
//   * the empty search_path pin is present.
// Behaviour smoke tests cover the rate limiter, funding totals, recent
// supporters, blog reads, account liveness, the document-upload permission,
// the audit-feed/admin-registry fail-closed gates, the translation reads,
// the staged migration read, and the auth-signup profile trigger.
//
// Scaffolding notes: PGlite ships no auth schema, no pgcrypto and no Supabase
// roles, so the test creates them. extensions.digest is a deterministic stub
// (md5-based) because pgcrypto is unavailable here; the translation tests
// compute their expected source hash through the same stub, so they stay
// self-consistent. The stub helpers ifund_current_user_is_verified_super_admin,
// ifund_member_connection_allowed and ifund_current_user_has_current_terms are
// defined in earlier applied migrations in the real project; here they are
// minimal stand-ins (false / true / true) so the migration's LANGUAGE sql
// functions can be created and the gates exercised.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const migration = readFileSync(
  new URL(
    "../supabase/migrations/20261202010000_ifund_live_rpc_reconciliation.sql",
    import.meta.url,
  ),
  "utf8",
);

const EXPECTED = {
  ifund_current_account_is_active: {
    args: "",
    grants: ["anon", "authenticated"],
    def: `CREATE OR REPLACE FUNCTION public.ifund_current_account_is_active()
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE
  caller_id uuid := auth.uid();
BEGIN
  IF caller_id IS NULL THEN
    RETURN false;
  END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.ifund_profiles p
    WHERE p.id = caller_id
      AND p.account_status = 'active'
      AND p.account_deletion_pending IS FALSE
  );
END;
$function$`,
  },
  ifund_current_user_is_verified_admin: {
    args: "",
    grants: ["authenticated", "service_role"],
    def: `CREATE OR REPLACE FUNCTION public.ifund_current_user_is_verified_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT auth.uid() IS NOT NULL
    AND public.ifund_current_account_is_active()
    AND EXISTS (
      SELECT 1
      FROM auth.users AS auth_user
      JOIN public.ifund_profiles AS profile
        ON profile.id = auth_user.id
      WHERE auth_user.id = auth.uid()
        AND auth_user.email_confirmed_at IS NOT NULL
        AND auth_user.is_anonymous IS FALSE
        AND profile.account_status = 'active'
        AND profile.account_deletion_pending IS FALSE
        AND profile.lifecycle_provenance IN (
          'verified_source_owner_mapping',
          'supabase_auth_signup'
        )
    )
    AND (
      (coalesce(auth.jwt()->'app_metadata'->>'role', '') IN ('admin', 'super_admin')
       AND EXISTS (
         SELECT 1 FROM auth.users AS current_user_record
         WHERE current_user_record.id = auth.uid()
           AND coalesce(current_user_record.raw_app_meta_data->>'role', '') IN ('admin', 'super_admin')
       ))
      OR EXISTS (
        SELECT 1
        FROM ifund_transfer.owner_identity_map AS mapping
        JOIN ifund_stage."user" AS source_user
          ON source_user.id::text = mapping.source_owner_id
          OR source_user.legacy_id = mapping.source_owner_id
        JOIN public.ifund_profiles AS profile
          ON profile.id = mapping.destination_auth_uid
        JOIN auth.users AS auth_user
          ON auth_user.id = mapping.destination_auth_uid
        WHERE mapping.destination_auth_uid = auth.uid()
          AND mapping.verification_state = 'verified'
          AND mapping.source_project_ref = 'tzehxfikoslihnclhxuz'
          AND lower(btrim(mapping.source_email)) = lower(btrim(auth_user.email))
          AND source_user.role = 'admin'
          AND source_user.account_status = 'active'
          AND coalesce(source_user.account_deletion_pending, false) IS FALSE
          AND (
            source_user.owner_auth_uid IS NULL
            OR source_user.owner_auth_uid = mapping.destination_auth_uid
          )
          AND profile.account_status = 'active'
          AND profile.account_deletion_pending IS FALSE
          AND profile.lifecycle_provenance = 'verified_source_owner_mapping'
          AND auth_user.email_confirmed_at IS NOT NULL
          AND (
            SELECT count(*)
            FROM ifund_transfer.owner_identity_map AS unique_mapping
            WHERE unique_mapping.destination_auth_uid = auth.uid()
              AND unique_mapping.verification_state = 'verified'
              AND unique_mapping.source_project_ref = 'tzehxfikoslihnclhxuz'
          ) = 1
      )
    );
$function$`,
  },
  ifund_device_rate_limit: {
    args: "p_bucket_hash text, p_limit integer, p_window_seconds integer",
    grants: ["service_role"],
    def: `CREATE OR REPLACE FUNCTION public.ifund_device_rate_limit(p_bucket_hash text, p_limit integer, p_window_seconds integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  now_at timestamptz := clock_timestamp();
  window_at timestamptz;
  current_count integer;
  inserted_count integer;
BEGIN
  IF p_bucket_hash IS NULL
     OR p_bucket_hash !~ '^[0-9a-f]{64}$'
     OR p_limit IS NULL OR p_limit < 1 OR p_limit > 1000
     OR p_window_seconds IS NULL OR p_window_seconds < 1 OR p_window_seconds > 86400
  THEN
    RETURN false;
  END IF;

  INSERT INTO ifund_stage.rate_limit_bucket (key, window_start, count, description)
  VALUES (p_bucket_hash, now_at::text, 1, 'Server-side SHA-256 rate-limit bucket')
  ON CONFLICT (key) DO NOTHING;

  GET DIAGNOSTICS inserted_count = ROW_COUNT;
  IF inserted_count = 1 THEN
    RETURN true;
  END IF;

  SELECT NULLIF(window_start, '')::timestamptz, count::integer
    INTO window_at, current_count
    FROM ifund_stage.rate_limit_bucket
   WHERE key = p_bucket_hash
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF window_at IS NULL
     OR window_at + pg_catalog.make_interval(secs => p_window_seconds) <= now_at
  THEN
    UPDATE ifund_stage.rate_limit_bucket
       SET window_start = now_at::text, count = 1
     WHERE key = p_bucket_hash;
    RETURN true;
  END IF;

  IF current_count IS NULL OR current_count >= p_limit THEN
    RETURN false;
  END IF;

  UPDATE ifund_stage.rate_limit_bucket
     SET count = current_count + 1
   WHERE key = p_bucket_hash;
  RETURN true;
END;
$function$`,
  },
  ifund_campaign_document_upload_permitted: {
    args: "p_campaign_id uuid",
    grants: ["authenticated", "service_role"],
    def: `CREATE OR REPLACE FUNCTION public.ifund_campaign_document_upload_permitted(p_campaign_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select coalesce(public.ifund_member_connection_allowed(),false) and coalesce(public.ifund_current_user_has_current_terms(),false)
 and exists(select 1 from public.ifund_campaigns c where c.id=p_campaign_id and c.owner_id=auth.uid())
 and not exists(select 1 from public.ifund_account_deletion_requests r where r.user_id=auth.uid()
 and r.status='reviewing' and r.document_cleanup_reviewed_at is not null and r.document_cleanup_reviewed_by is not null)
$function$`,
  },
  ifund_public_campaign_funding_totals: {
    args: "p_campaign_ids uuid[]",
    grants: ["anon", "authenticated", "service_role"],
    def: `CREATE OR REPLACE FUNCTION public.ifund_public_campaign_funding_totals(p_campaign_ids uuid[])
 RETURNS TABLE(campaign_id uuid, raised_amount numeric, donor_count bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET row_security TO 'off'
AS $function$
  select
    c.id as campaign_id,
    coalesce(sum(d.gift_cents), 0)::numeric / 100 as raised_amount,
    count(d.id)::bigint as donor_count
  from public.ifund_campaigns c
  left join public.ifund_donations d
    on d.campaign_id = c.id
   and d.status = 'captured'
   and d.paypal_capture_id is not null
   and d.captured_at is not null
  where c.status = 'active'
    and cardinality(coalesce(p_campaign_ids, array[]::uuid[])) <= 500
    and c.id = any(coalesce(p_campaign_ids, array[]::uuid[]))
  group by c.id;
$function$`,
  },
  ifund_public_campaign_recent_supporters: {
    args: "p_campaign_id uuid, p_limit integer",
    grants: ["anon", "authenticated", "service_role"],
    def: `CREATE OR REPLACE FUNCTION public.ifund_public_campaign_recent_supporters(p_campaign_id uuid, p_limit integer DEFAULT 10)
 RETURNS TABLE(donor_name text, amount numeric, is_recurring boolean, message text, created_date timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET row_security TO 'off'
AS $function$
  select
    case
      when d.display_name_public and nullif(btrim(d.public_display_name), '') is not null
        then btrim(d.public_display_name)
      else 'Anonymous'
    end as donor_name,
    d.gift_cents::numeric / 100 as amount,
    coalesce(d.is_recurring, false) as is_recurring,
    case when d.message_public then coalesce(d.public_message, '') else '' end as message,
    d.captured_at as created_date
  from public.ifund_donations d
  join public.ifund_campaigns c on c.id = d.campaign_id
  where d.campaign_id = p_campaign_id
    and c.status = 'active'
    and d.status = 'captured'
    and d.paypal_capture_id is not null
    and d.captured_at is not null
    and d.currency = 'USD'
    and d.gift_cents > 0
  order by d.captured_at desc, d.id desc
  limit greatest(1, least(coalesce(p_limit, 10), 10));
$function$`,
  },
  ifund_public_blog_entries_read: {
    args: "p_author_ref text, p_blog_id text, p_entry_id text, p_limit integer",
    grants: ["anon", "authenticated", "service_role"],
    def: `CREATE OR REPLACE FUNCTION public.ifund_public_blog_entries_read(p_author_ref text DEFAULT NULL::text, p_blog_id text DEFAULT NULL::text, p_entry_id text DEFAULT NULL::text, p_limit integer DEFAULT 100)
 RETURNS TABLE(id text, blog_id text, type text, title text, summary text, body text, status text, featured boolean, published_at timestamp with time zone, created_at timestamp with time zone, blog jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT
    entry.id,
    entry.blog_id,
    entry.type,
    entry.title,
    entry.summary,
    entry.body,
    entry.status,
    entry.featured,
    entry.published_at,
    entry.created_at,
    jsonb_build_object(
      'id', blog.id,
      'type', blog.type,
      'title', blog.title,
      'description', blog.description,
      'cover_image_url', blog.cover_image_url,
      'status', blog.status
    ) AS blog
  FROM public.ifund_blog_entries AS entry
  JOIN public.ifund_blogs AS blog
    ON blog.id = entry.blog_id
  WHERE entry.status = 'published'
    AND blog.status = 'active'
    AND (
      p_author_ref IS NULL
      OR blog.owner_auth_user_id::text = p_author_ref
      OR blog.legacy_owner_user_id = p_author_ref
    )
    AND (p_blog_id IS NULL OR blog.id = p_blog_id)
    AND (p_entry_id IS NULL OR entry.id = p_entry_id)
  ORDER BY entry.published_at DESC NULLS LAST,
           entry.created_at DESC NULLS LAST,
           entry.id
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 100), 1), 100);
$function$`,
  },
  ifund_super_admin_audit_feed: {
    args: "p_limit integer, p_before_at timestamp with time zone, p_before_id text",
    grants: ["authenticated", "service_role"],
    def: `CREATE OR REPLACE FUNCTION public.ifund_super_admin_audit_feed(p_limit integer DEFAULT 50, p_before_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_before_id text DEFAULT NULL::text)
 RETURNS TABLE(event_id text, event_source text, event_name text, occurred_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET row_security TO 'off'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR
     NOT COALESCE(public.ifund_current_user_is_verified_super_admin(), FALSE)
  THEN
    RAISE EXCEPTION 'Verified super administrator only' USING ERRCODE = '42501';
  END IF;

  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 100
     OR ((p_before_at IS NULL) <> (p_before_id IS NULL))
     OR (p_before_id IS NOT NULL AND
         (length(p_before_id) < 1 OR length(p_before_id) > 160))
  THEN
    RAISE EXCEPTION 'Invalid audit page request' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  SELECT activity.event_id, activity.event_source,
         activity.event_name, activity.occurred_at
  FROM (
    SELECT ('workflow:' || md5(w.id::text)) AS event_id,
           'workflow'::text AS event_source,
           (CASE WHEN w.event_type IN ('queued', 'started', 'completed', 'failed', 'retry', 'skipped', 'success', 'error', 'dead_letter', 'blocked', 'delivered')
                 THEN w.event_type ELSE 'event recorded' END)::text AS event_name,
           w.event_at AS occurred_at
    FROM ifund_ops.workflow_execution_log AS w
    WHERE w.event_at IS NOT NULL

    UNION ALL

    SELECT ('mail:' || md5(m.id::text)),
           'administrative mail'::text,
           (CASE WHEN m.action IN ('read', 'unread', 'mark_read', 'mark_unread', 'received', 'sent', 'archived')
                 THEN m.action ELSE 'action recorded' END)::text,
           m.occurred_at
    FROM public.ifund_admin_mail_audit AS m
    WHERE m.occurred_at IS NOT NULL

    UNION ALL

    SELECT ('incident:' || md5(i.id::text)),
           'platform incident'::text,
           'incident updated'::text,
           i.updated_at
    FROM public.ifund_platform_incident AS i
    WHERE i.updated_at IS NOT NULL
  ) AS activity
  WHERE p_before_at IS NULL
     OR (activity.occurred_at, activity.event_id) <
        (p_before_at, p_before_id)
  ORDER BY activity.occurred_at DESC, activity.event_id DESC
  LIMIT p_limit;
END;
$function$`,
  },
  ifund_admin_workflow_registry: {
    args: "",
    grants: ["authenticated", "service_role"],
    def: `CREATE OR REPLACE FUNCTION public.ifund_admin_workflow_registry()
 RETURNS TABLE(source_id text, name text, trigger_kind text, original_cron text, source_status text, migration_status text, execution_enabled boolean, target_handler text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF auth.uid() IS NULL
     OR NOT public.ifund_current_user_is_verified_admin() THEN
    RAISE EXCEPTION 'not authorized' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    workflow.source_id,
    workflow.name,
    workflow.trigger_kind,
    workflow.original_cron,
    workflow.source_status,
    workflow.migration_status,
    workflow.execution_enabled,
    workflow.target_handler
  FROM ifund_control.workflow_registry AS workflow
  ORDER BY workflow.name;
END;
$function$`,
  },
  ifund_migration_my_campaigns: {
    args: "",
    grants: ["authenticated", "service_role"],
    def: `CREATE OR REPLACE FUNCTION public.ifund_migration_my_campaigns()
 RETURNS TABLE(owner_auth_uid uuid, source_id text, title text, summary text, story text, status text, category text, goal_amount numeric, cover_image_url text, end_date date, location text, source_updated_at text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT
    c.owner_auth_uid,
    c.legacy_id,
    c.title,
    c.summary,
    c.story,
    c.status,
    c.category,
    c.goal_amount,
    c.cover_image_url,
    CASE
      WHEN c.end_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
       AND pg_catalog.pg_input_is_valid(c.end_date, 'date')
      THEN c.end_date::date
      ELSE NULL
    END,
    c.location,
    cs.source_payload->>'source_updated_at'
  FROM ifund_stage.campaign AS c
  JOIN ifund_transfer.campaign_snapshots AS cs
    ON cs.source_id = c.legacy_id
  JOIN ifund_transfer.owner_identity_map AS m
    ON m.source_owner_id = cs.source_payload->>'source_owner_id'
  WHERE auth.uid() IS NOT NULL
    AND public.ifund_current_account_is_active() IS TRUE
    AND c.owner_auth_uid = auth.uid()
    AND m.destination_auth_uid = auth.uid()
    AND m.verification_state = 'verified'
    AND cs.financial_authoritative IS FALSE
  ORDER BY c.legacy_id
  LIMIT 50;
$function$`,
  },
  ifund_campaign_translation_source: {
    args: "p_campaign_id uuid",
    grants: ["authenticated", "service_role"],
    def: `CREATE OR REPLACE FUNCTION public.ifund_campaign_translation_source(p_campaign_id uuid)
 RETURNS TABLE(id uuid, status text, title text, summary text, story text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET row_security TO 'off'
AS $function$
declare
  v_user_id uuid := auth.uid();
  v_campaign public.ifund_campaigns%rowtype;
  v_is_admin boolean := coalesce(public.ifund_current_user_is_verified_admin(), false);
begin
  if v_user_id is null or p_campaign_id is null then return; end if;

  if not exists (
    select 1 from auth.users u
    where u.id = v_user_id and u.email_confirmed_at is not null
  ) then return; end if;

  if not coalesce(public.ifund_current_account_is_active(), false)
     or not coalesce(public.ifund_current_user_has_current_terms(), false) then
    return;
  end if;

  select * into v_campaign
  from public.ifund_campaigns c
  where c.id = p_campaign_id
    and c.status in ('draft','active')
    and (c.owner_id = v_user_id or v_is_admin);

  if not found then return; end if;

  return query select v_campaign.id, v_campaign.status, v_campaign.title, v_campaign.summary, v_campaign.story;
end;
$function$`,
  },
  ifund_campaign_translation_list: {
    args: "p_campaign_id uuid",
    grants: ["anon", "authenticated", "service_role"],
    def: `CREATE OR REPLACE FUNCTION public.ifund_campaign_translation_list(p_campaign_id uuid)
 RETURNS TABLE(id uuid, language_code text, title text, summary text, story text, status text, created_date timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET row_security TO 'off'
AS $function$
declare
  v_user_id uuid := auth.uid();
  v_is_admin boolean := coalesce(public.ifund_current_user_is_verified_admin(), false);
  v_campaign public.ifund_campaigns%rowtype;
  v_source_hash text;
  v_is_manager boolean := false;
begin
  if p_campaign_id is null then return; end if;

  select * into v_campaign
  from public.ifund_campaigns c
  where c.id = p_campaign_id;

  if not found or v_campaign.status not in ('draft','active') then return; end if;

  v_is_manager := v_user_id is not null
    and (v_campaign.owner_id = v_user_id or v_is_admin);

  if not v_is_manager and v_campaign.status <> 'active' then return; end if;

  if v_is_manager then
    if not exists (
      select 1 from auth.users u
      where u.id = v_user_id and u.email_confirmed_at is not null
    ) then return; end if;
    if not coalesce(public.ifund_current_account_is_active(), false)
       or not coalesce(public.ifund_current_user_has_current_terms(), false) then
      return;
    end if;
  end if;

  v_source_hash := encode(
    extensions.digest(
      convert_to(
        array_to_json(array[
          coalesce(v_campaign.title,''),
          coalesce(v_campaign.summary,''),
          coalesce(v_campaign.story,'')
        ])::text,
        'UTF8'
      ),
      'sha256'
    ),
    'hex'
  );

  return query
    select t.id, t.language_code, t.title, t.summary, t.story, t.status, t.created_date
    from public.ifund_campaign_translation t
    where t.campaign_id = p_campaign_id
      and t.source_hash = v_source_hash
      and (t.status = 'published' or v_is_manager)
    order by t.language_code;
end;
$function$`,
  },
  ifund_create_auth_profile: {
    args: "",
    grants: ["supabase_auth_admin"],
    def: `CREATE OR REPLACE FUNCTION public.ifund_create_auth_profile()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  INSERT INTO public.ifund_profiles
    (id, display_name, account_status, account_deletion_pending, lifecycle_provenance)
  VALUES
    (
      new.id,
      nullif(left(coalesce(new.raw_user_meta_data ->> 'display_name', ''), 120), ''),
      'active',
      false,
      'supabase_auth_signup'
    )
  ON CONFLICT (id) DO NOTHING;
  RETURN new;
END;
$function$`,
  },
};
const SCAFFOLD = `
create role anon; create role authenticated; create role service_role; create role supabase_auth_admin;
create schema auth; create schema extensions; create schema ifund_stage; create schema ifund_transfer; create schema ifund_control; create schema ifund_ops;
create function extensions.digest(data bytea, algo text) returns bytea language sql immutable as $$ select decode(md5(data::text), 'hex') $$;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as $$ select jsonb_build_object('sub', current_setting('request.jwt.claim.sub', true), 'app_metadata', jsonb_build_object('role', current_setting('request.jwt.claim.role', true)), 'is_anonymous', false) $$;
create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz, is_anonymous boolean not null default false, raw_app_meta_data jsonb not null default '{}'::jsonb, raw_user_meta_data jsonb not null default '{}'::jsonb);
create table public.ifund_profiles(id uuid primary key, display_name text, account_status text, account_deletion_pending boolean, lifecycle_provenance text);
create table public.ifund_campaigns(id uuid primary key, owner_id uuid, status text, title text, summary text, story text, category text, goal_amount numeric, cover_image_url text, end_date text, location text);
create table public.ifund_donations(id uuid primary key default gen_random_uuid(), campaign_id uuid, donor_id uuid, status text, gift_cents integer, paypal_capture_id text, captured_at timestamptz, currency text, is_recurring boolean, display_name_public boolean, public_display_name text, message_public boolean, public_message text);
create table public.ifund_blogs(id text primary key, type text, title text, description text, cover_image_url text, status text, owner_auth_user_id uuid, legacy_owner_user_id text, slug text);
create table public.ifund_blog_entries(id text primary key, blog_id text, type text, title text, summary text, body text, status text, featured boolean, published_at timestamptz, created_at timestamptz, owner_auth_user_id uuid, legacy_owner_user_id text);
create table public.ifund_account_deletion_requests(user_id uuid, status text, document_cleanup_reviewed_at timestamptz, document_cleanup_reviewed_by uuid);
create table public.ifund_campaign_translation(id uuid primary key default gen_random_uuid(), campaign_id uuid, language_code text, title text, summary text, story text, status text, created_date timestamptz, source_hash text);
create table public.ifund_admin_mail_audit(id uuid primary key default gen_random_uuid(), action text, occurred_at timestamptz);
create table public.ifund_platform_incident(id uuid primary key default gen_random_uuid(), status text, updated_at timestamptz);
create table ifund_stage.rate_limit_bucket(key text primary key, window_start text, count integer, description text);
create table ifund_stage.campaign(legacy_id text, owner_auth_uid uuid, title text, summary text, story text, status text, category text, goal_amount numeric, cover_image_url text, end_date text, location text);
create table ifund_stage."user"(id text, legacy_id text, role text, account_status text, account_deletion_pending boolean, owner_auth_uid uuid);
create table ifund_transfer.owner_identity_map(source_owner_id text, destination_auth_uid uuid, verification_state text, source_project_ref text, source_email text);
create table ifund_transfer.campaign_snapshots(source_id text, source_payload jsonb, financial_authoritative boolean);
create table ifund_control.workflow_registry(source_id text, name text, trigger_kind text, original_cron text, source_status text, migration_status text, execution_enabled boolean, target_handler text);
create table ifund_ops.workflow_execution_log(id uuid primary key default gen_random_uuid(), event_type text, event_at timestamptz);
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
grant execute on function auth.jwt() to anon, authenticated, service_role;
grant select on public.ifund_profiles to anon, authenticated;
create function public.ifund_current_user_is_verified_super_admin() returns boolean language sql stable security definer set search_path to '' as $$ select false $$;
create function public.ifund_member_connection_allowed() returns boolean language sql stable as $$ select true $$;
create function public.ifund_current_user_has_current_terms() returns boolean language sql stable as $$ select true $$;
`;

async function freshDb() {
  const db = new PGlite();
  await db.exec(SCAFFOLD);
  await db.exec(migration);
  return db;
}

async function asUser(db, uid, role = "authenticated") {
  await db.exec("reset role");
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [uid || ""]);
  await db.exec("set role " + role);
}

function norm(sql) {
  return sql.replace(/\s+/g, " ").trim().toLowerCase();
}

const OWNER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const CAMPAIGN = "33333333-3333-4333-8333-333333333333";

test("reconciliation: all thirteen functions match the live definitions, signatures, grants and search_path pin", async () => {
  const db = await freshDb();
  try {
    for (const [name, want] of Object.entries(EXPECTED)) {
      const rows = (
        await db.query(
          `select pg_get_function_identity_arguments(p.oid) as args,
                  pg_get_functiondef(p.oid) as def,
                  p.proacl::text as acl, p.proconfig as config, p.prosecdef as definer
             from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname = $1`,
          [name],
        )
      ).rows;
      assert.equal(rows.length, 1, `${name} must exist exactly once`);
      const row = rows[0];
      assert.equal(row.args, want.args, `${name} signature`);
      assert.equal(norm(row.def), norm(want.def), `${name} definition must match live`);
      assert.ok(
        (row.config || []).some((c) => c.startsWith("search_path=")),
        `${name} must pin search_path`,
      );
      const holders = (row.acl || "{}")
        .replace(/[{}]/g, "")
        .split(",")
        .filter(Boolean)
        .map((entry) => entry.split("=")[0])
        .sort();
      assert.deepEqual(
        holders,
        ["postgres", ...want.grants].sort(),
        `${name} EXECUTE grants must match live ACL`,
      );
    }
  } finally {
    await db.close();
  }
});

test("device rate limit: allows up to the limit, rejects beyond it and after bad input, resets after the window", async () => {
  const db = await freshDb();
  try {
    const hash = "a".repeat(64);
    const call = () =>
      db.query("select public.ifund_device_rate_limit($1, 2, 60) as ok", [hash]);
    assert.equal((await call()).rows[0].ok, true);
    assert.equal((await call()).rows[0].ok, true);
    assert.equal((await call()).rows[0].ok, false);
    assert.equal(
      (await db.query("select public.ifund_device_rate_limit('not-a-hash', 2, 60) as ok")).rows[0].ok,
      false,
    );
    assert.equal(
      (await db.query("select public.ifund_device_rate_limit($1, 0, 60) as ok", [hash])).rows[0].ok,
      false,
    );
    await db.query(
      "update ifund_stage.rate_limit_bucket set window_start = (now() - interval '2 hours')::text where key = $1",
      [hash],
    );
    assert.equal((await call()).rows[0].ok, true);
  } finally {
    await db.close();
  }
});

test("funding totals and recent supporters: only captured PayPal gifts on active campaigns count", async () => {
  const db = await freshDb();
  try {
    await db.query(
      "insert into public.ifund_campaigns(id, owner_id, status) values($1, $2, 'active'), ($3, $2, 'draft')",
      [CAMPAIGN, OWNER, "44444444-4444-4444-8444-444444444444"],
    );
    await db.query(
      `insert into public.ifund_donations(campaign_id, status, gift_cents, paypal_capture_id, captured_at, currency, display_name_public, public_display_name, message_public, public_message)
       values($1, 'captured', 2500, 'CAP-1', '2026-01-02 10:00:00+00', 'USD', true, 'Ada', true, 'Go!'),
             ($1, 'captured', 1000, 'CAP-2', '2026-01-01 10:00:00+00', 'USD', false, 'Hidden', false, 'secret'),
             ($1, 'pending', 9999, 'CAP-3', now(), 'USD', true, 'Pending', true, 'no'),
             ($1, 'captured', 5000, null, now(), 'USD', true, 'NoCapture', true, 'no')`,
      [CAMPAIGN],
    );
    const totals = (
      await db.query("select * from public.ifund_public_campaign_funding_totals($1::uuid[])", [[CAMPAIGN]])
    ).rows;
    assert.equal(totals.length, 1);
    assert.equal(totals[0].campaign_id, CAMPAIGN);
    assert.equal(Number(totals[0].raised_amount), 35);
    assert.equal(Number(totals[0].donor_count), 2);
    const supporters = (
      await db.query("select * from public.ifund_public_campaign_recent_supporters($1, 10)", [CAMPAIGN])
    ).rows;
    assert.equal(supporters.length, 2);
    assert.equal(supporters[0].donor_name, "Ada");
    assert.equal(supporters[0].message, "Go!");
    assert.equal(supporters[1].donor_name, "Anonymous");
    assert.equal(supporters[1].message, "");
  } finally {
    await db.close();
  }
});

test("blog reads: only published entries under active blogs, filtered by author ref", async () => {
  const db = await freshDb();
  try {
    await db.query(
      `insert into public.ifund_blogs(id, type, title, status, owner_auth_user_id, legacy_owner_user_id)
       values('blog-1', 'publication', 'One', 'active', $1, 'legacy-1'),
             ('blog-2', 'publication', 'Two', 'archived', $1, 'legacy-1')`,
      [OWNER],
    );
    await db.query(
      `insert into public.ifund_blog_entries(id, blog_id, type, title, status, published_at, created_at)
       values('e-1', 'blog-1', 'story', 'Published', 'published', now(), now()),
             ('e-2', 'blog-1', 'story', 'Draft', 'draft', now(), now()),
             ('e-3', 'blog-2', 'story', 'Archived blog', 'published', now(), now())`,
    );
    const all = (await db.query("select * from public.ifund_public_blog_entries_read(null, null, null, 100)")).rows;
    assert.deepEqual(all.map((r) => r.id), ["e-1"]);
    const byLegacy = (
      await db.query("select * from public.ifund_public_blog_entries_read('legacy-1', null, null, 100)")
    ).rows;
    assert.deepEqual(byLegacy.map((r) => r.id), ["e-1"]);
    const byOther = (
      await db.query("select * from public.ifund_public_blog_entries_read('legacy-9', null, null, 100)")
    ).rows;
    assert.deepEqual(byOther, []);
    const one = (
      await db.query("select * from public.ifund_public_blog_entries_read(null, null, 'e-1', 1)")
    ).rows;
    assert.equal(one.length, 1);
    assert.equal(one[0].blog.title, "One");
  } finally {
    await db.close();
  }
});

test("account liveness and document-upload permission: owner gates, other users and deletion review fail closed", async () => {
  const db = await freshDb();
  try {
    await db.query(
      "insert into public.ifund_profiles(id, account_status, account_deletion_pending) values($1, 'active', false), ($2, 'suspended', false)",
      [OWNER, OTHER],
    );
    await db.query("insert into auth.users(id, email, email_confirmed_at) values($1, 'o@example.test', now()), ($2, 'x@example.test', now())", [OWNER, OTHER]);
    await db.query("insert into public.ifund_campaigns(id, owner_id, status) values($1, $2, 'active')", [CAMPAIGN, OWNER]);
    await asUser(db, OWNER);
    assert.equal((await db.query("select public.ifund_current_account_is_active() as ok")).rows[0].ok, true);
    assert.equal(
      (await db.query("select public.ifund_campaign_document_upload_permitted($1) as ok", [CAMPAIGN])).rows[0].ok,
      true,
    );
    await asUser(db, OTHER);
    assert.equal((await db.query("select public.ifund_current_account_is_active() as ok")).rows[0].ok, false);
    assert.equal(
      (await db.query("select public.ifund_campaign_document_upload_permitted($1) as ok", [CAMPAIGN])).rows[0].ok,
      false,
    );
    await db.exec("reset role");
    await db.query(
      "insert into public.ifund_account_deletion_requests(user_id, status, document_cleanup_reviewed_at, document_cleanup_reviewed_by) values($1, 'reviewing', now(), $1)",
      [OWNER],
    );
    await asUser(db, OWNER);
    assert.equal(
      (await db.query("select public.ifund_campaign_document_upload_permitted($1) as ok", [CAMPAIGN])).rows[0].ok,
      false,
    );
    await asUser(db, null, "anon");
    assert.equal((await db.query("select public.ifund_current_account_is_active() as ok")).rows[0].ok, false);
    // anon has no EXECUTE on the admin gate at all (live ACL: authenticated +
    // service_role only), so the call itself is denied rather than returning false.
    await assert.rejects(
      db.query("select public.ifund_current_user_is_verified_admin() as ok"),
      (e) => e.code === "42501",
    );
  } finally {
    await db.close();
  }
});

test("admin gates fail closed for non-admins: audit feed and workflow registry raise 42501", async () => {
  const db = await freshDb();
  try {
    await db.query("insert into public.ifund_profiles(id, account_status, account_deletion_pending) values($1, 'active', false)", [OWNER]);
    await db.query("insert into auth.users(id, email, email_confirmed_at) values($1, 'o@example.test', now())", [OWNER]);
    await db.query(
      "insert into ifund_control.workflow_registry(source_id, name, trigger_kind, original_cron, source_status, migration_status, execution_enabled, target_handler) values('w-1', 'Nightly', 'cron', '0 0 * * *', 'active', 'applied', false, 'worker')",
    );
    await asUser(db, OWNER);
    const is42501 = (e) => e.code === "42501";
    await assert.rejects(db.query("select * from public.ifund_super_admin_audit_feed(10)"), is42501);
    await assert.rejects(db.query("select * from public.ifund_admin_workflow_registry()"), is42501);
  } finally {
    await db.close();
  }
});

test("translation reads: owner sees drafts, the public sees published only, source is owner/admin only", async () => {
  const db = await freshDb();
  try {
    await db.query(
      "insert into public.ifund_profiles(id, account_status, account_deletion_pending) values($1, 'active', false), ($2, 'active', false)",
      [OWNER, OTHER],
    );
    await db.query("insert into auth.users(id, email, email_confirmed_at) values($1, 'o@example.test', now()), ($2, 'x@example.test', now())", [OWNER, OTHER]);
    await db.query(
      "insert into public.ifund_campaigns(id, owner_id, status, title, summary, story) values($1, $2, 'active', 'T', 'S', 'Story')",
      [CAMPAIGN, OWNER],
    );
    const hash = (
      await db.query(
        "select encode(extensions.digest(convert_to(array_to_json(array['T','S','Story'])::text, 'UTF8'), 'sha256'), 'hex') as h",
      )
    ).rows[0].h;
    await db.query(
      `insert into public.ifund_campaign_translation(campaign_id, language_code, title, summary, story, status, created_date, source_hash)
       values($1, 'es', 'Titulo', 'Resumen', 'Historia', 'published', now(), $2),
             ($1, 'fr', 'Titre', 'Resume', 'Histoire', 'draft', now(), $2)`,
      [CAMPAIGN, hash],
    );
    await asUser(db, OWNER);
    assert.deepEqual(
      (await db.query("select language_code from public.ifund_campaign_translation_list($1)", [CAMPAIGN])).rows.map((r) => r.language_code),
      ["es", "fr"],
    );
    assert.equal(
      (await db.query("select title from public.ifund_campaign_translation_source($1)", [CAMPAIGN])).rows[0].title,
      "T",
    );
    await asUser(db, OTHER);
    assert.deepEqual(
      (await db.query("select language_code from public.ifund_campaign_translation_list($1)", [CAMPAIGN])).rows.map((r) => r.language_code),
      ["es"],
    );
    assert.deepEqual(
      (await db.query("select * from public.ifund_campaign_translation_source($1)", [CAMPAIGN])).rows,
      [],
    );
  } finally {
    await db.close();
  }
});

test("staged migration read: only the verified mapped owner sees their non-financial staged campaigns", async () => {
  const db = await freshDb();
  try {
    await db.query("insert into public.ifund_profiles(id, account_status, account_deletion_pending) values($1, 'active', false)", [OWNER]);
    await db.query("insert into auth.users(id, email, email_confirmed_at) values($1, 'o@example.test', now())", [OWNER]);
    await db.query(
      "insert into ifund_transfer.owner_identity_map(source_owner_id, destination_auth_uid, verification_state, source_project_ref, source_email) values('src-owner-1', $1, 'verified', 'tzehxfikoslihnclhxuz', 'o@example.test')",
      [OWNER],
    );
    await db.query(
      "insert into ifund_transfer.campaign_snapshots(source_id, source_payload, financial_authoritative) values('leg-1', $1::jsonb, false)",
      [JSON.stringify({ source_owner_id: "src-owner-1", source_updated_at: "2026-01-02" })],
    );
    await db.query(
      "insert into ifund_stage.campaign(legacy_id, owner_auth_uid, title, summary, story, status, category, goal_amount, cover_image_url, end_date, location) values('leg-1', $1, 'Staged', 'S', 'Story', 'active', 'cause', 100, null, '2026-12-31', 'Everett')",
      [OWNER],
    );
    await asUser(db, OWNER);
    const rows = (await db.query("select * from public.ifund_migration_my_campaigns()")).rows;
    assert.equal(rows.length, 1);
    assert.equal(rows[0].title, "Staged");
    assert.equal(rows[0].source_updated_at, "2026-01-02");
  } finally {
    await db.close();
  }
});

test("auth-signup trigger: the migration wires ifund_auth_profile_created and it creates the profile row", async () => {
  const db = await freshDb();
  try {
    const trigger = (
      await db.query(
        "select tgname from pg_trigger where tgname = 'ifund_auth_profile_created'",
      )
    ).rows;
    assert.equal(trigger.length, 1);
    await db.query(
      "insert into auth.users(id, email, email_confirmed_at, raw_user_meta_data) values($1, 'new@example.test', now(), $2::jsonb)",
      [OWNER, JSON.stringify({ display_name: "New Member" })],
    );
    const profile = (
      await db.query("select display_name, account_status, lifecycle_provenance from public.ifund_profiles where id = $1", [OWNER])
    ).rows;
    assert.equal(profile.length, 1);
    assert.equal(profile[0].display_name, "New Member");
    assert.equal(profile[0].account_status, "active");
    assert.equal(profile[0].lifecycle_provenance, "supabase_auth_signup");
    // Re-applying the migration is a no-op for the trigger (guarded creation).
    await db.exec(migration);
    assert.equal(
      (await db.query("select count(*)::int as n from pg_trigger where tgname = 'ifund_auth_profile_created'")).rows[0].n,
      1,
    );
  } finally {
    await db.close();
  }
});
