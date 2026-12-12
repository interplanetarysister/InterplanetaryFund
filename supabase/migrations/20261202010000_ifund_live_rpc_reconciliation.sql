-- ===========================================================================
-- IFund live-RPC reconciliation (2026-12-02) — audit items 6, 7 and 10.
-- ===========================================================================
-- PROBLEM
--   Thirteen functions that production code depends on existed ONLY in the live
--   Supabase project ssibsfmtodgximseeqsv (or only in unapplied pending/ drafts
--   that diverge from live). The repository could not rebuild the production
--   database from its own migrations: a fresh rebuild would silently drop the
--   admin gate, funding totals, audit feed, blog reads, account-liveness check,
--   upload/geocode rate limiting, document-upload permission, the migration and
--   translation reads, and the auth-signup profile trigger function.
--
-- PROVENANCE (read-only verification, 2026-12-02)
--   Every function below was confirmed present live with its exact signature,
--   volatility, SECURITY DEFINER flag, search_path/row_security settings,
--   EXECUTE grants and comment, via pg_proc / pg_get_functiondef /
--   pg_get_function_identity_arguments / pg_description against
--   ssibsfmtodgximseeqsv. The bodies below are those live definitions verbatim
--   (pg_get_functiondef output); the grants reproduce the live ACLs exactly.
--   Live status per function:
--     live-present, no repo DDL: ifund_device_rate_limit,
--       ifund_campaign_document_upload_permitted,
--       ifund_current_user_is_verified_admin,
--       ifund_public_campaign_funding_totals, ifund_admin_workflow_registry,
--       ifund_migration_my_campaigns, ifund_public_campaign_recent_supporters,
--       ifund_campaign_translation_source, ifund_campaign_translation_list,
--       ifund_create_auth_profile
--     live-present, pending-only DDL that diverges from live:
--       ifund_current_account_is_active, ifund_public_blog_entries_read
--     live-present, pending-only DDL that matches live:
--       ifund_super_admin_audit_feed
--   The five functions the grants test expects (migration_my_campaigns,
--   public_campaign_recent_supporters, translation_source, translation_list,
--   create_auth_profile) DO exist live and are grant-checked there, so the
--   honest fix is to reconcile their DDL here — not to delete the test
--   expectations. No function in this file is invented: nothing is added that
--   does not already run in production.
--
-- APPLY STATUS — READ THIS BEFORE APPLYING
--   This migration was NOT applied to the live project: all thirteen functions
--   already exist there with identical definitions, so applying it live would
--   be a no-op CREATE OR REPLACE. It is a source-reconciliation record so the
--   repo can reproduce production. Do NOT apply it live without first
--   re-verifying the live definitions (pg_get_functiondef) still match.
--
-- FRESH-PROJECT PREREQUISITES (external dependencies, still NOT in repo DDL)
--   LANGUAGE sql functions are analysed at CREATE time, so their referenced
--   objects must exist before this migration runs in a fresh project:
--     public.ifund_profiles, public.ifund_campaigns, public.ifund_donations,
--     public.ifund_blogs, public.ifund_blog_entries,
--     public.ifund_account_deletion_requests, auth.users, and the helpers
--     public.ifund_current_user_is_verified_super_admin (defined in
--     20261103120000_ifund_studio_super_admin.sql),
--     public.ifund_member_connection_allowed (20261113080000),
--     public.ifund_current_user_has_current_terms
--     (20261110_ifund_current_legal_terms_sync.sql).
--   The following objects are referenced only at CALL time (plpgsql bodies)
--   but are likewise live-only and have no defining DDL in the repo; a fresh
--   rebuild still needs them before these functions can be CALLED:
--     ifund_stage.rate_limit_bucket, ifund_stage.campaign, ifund_stage."user",
--     ifund_transfer.owner_identity_map, ifund_transfer.campaign_snapshots,
--     ifund_control.workflow_registry, ifund_ops.workflow_execution_log,
--     public.ifund_admin_mail_audit, public.ifund_platform_incident,
--     public.ifund_campaign_translation.
--   Reconciling THOSE objects is out of scope for this migration; they remain
--   recorded as external schema dependencies (see BLOCKERS.md).
--
-- PENDING DRAFTS SUPERSEDED
--   pending/20261102_ifund_public_blog_entries_read.sql,
--   pending/20261102_ifund_member_schema_completion.sql section 2, and
--   pending/20261113_ifund_super_admin_audit_feed.sql are superseded by the
--   live-verified definitions below and should not be applied on top of this
--   migration. This file does not delete them; removal is a separate
--   housekeeping decision.
--
-- VERIFICATION
--   tests/live-rpc-reconciliation-db.test.js applies this file to PGlite with
--   minimal scaffolding for the referenced objects and asserts, for all
--   thirteen functions: existence with the live signature, the live EXECUTE
--   grants, the pinned empty search_path, and pg_get_functiondef output
--   identical to the live capture (normalised). Behaviour smoke tests cover
--   the rate limiter, funding totals, blog reads, account-liveness and the
--   document-upload permission.
-- ===========================================================================


-- ---------------------------------------------------------------------------
-- 1. public.ifund_current_account_is_active()
-- Account-liveness predicate used by RLS policies and worker gates. Callers: SponsorWithIFund, worker/agents/memberApi.js, story.js, teamQuestion.js, missions/plan.js. Defined only in pending/20261102_ifund_member_schema_completion.sql before this reconciliation; the pending draft differs from live (LANGUAGE sql SECURITY DEFINER, search_path public,pg_temp) and is superseded by the live definition below (LANGUAGE plpgsql, not SECURITY DEFINER, search_path '').
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ifund_current_account_is_active()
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
$function$;

COMMENT ON FUNCTION public.ifund_current_account_is_active() IS 'RLS predicate: public anonymous reads remain available; authenticated access requires an explicitly active, non-deletion-pending profile.';

REVOKE ALL ON FUNCTION public.ifund_current_account_is_active() FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin;
GRANT EXECUTE ON FUNCTION public.ifund_current_account_is_active() TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. public.ifund_current_user_is_verified_admin()
-- Admin gate for every admin surface (useAdminAccess.js, AgentOperationsRoom). Required as a prerequisite by 20261103090000_ifund_studio.sql. No DDL anywhere in the repo before this reconciliation. BLOCKERS.md B29 recorded it as a verified production dependency.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ifund_current_user_is_verified_admin()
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
$function$;

REVOKE ALL ON FUNCTION public.ifund_current_user_is_verified_admin() FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin;
GRANT EXECUTE ON FUNCTION public.ifund_current_user_is_verified_admin() TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. public.ifund_device_rate_limit(p_bucket_hash text, p_limit integer, p_window_seconds integer)
-- Atomic fixed-window limiter for server-side workers. Called by worker/geocodeCity.js (city geocode quota), worker/media/memberMedia.js and worker/media/privateDocuments.js (private media/document upload allowance). No DDL anywhere in the repo before this reconciliation; docs recorded it as already-existing in production (PARITY_BRANCH_COMPLETION_20261116.md).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ifund_device_rate_limit(p_bucket_hash text, p_limit integer, p_window_seconds integer)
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
$function$;

COMMENT ON FUNCTION public.ifund_device_rate_limit(p_bucket_hash text, p_limit integer, p_window_seconds integer) IS 'Atomic fixed-window limiter for server-side workers; accepts only SHA-256 bucket hashes and is executable only by service_role.';

REVOKE ALL ON FUNCTION public.ifund_device_rate_limit(p_bucket_hash text, p_limit integer, p_window_seconds integer) FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin;
GRANT EXECUTE ON FUNCTION public.ifund_device_rate_limit(p_bucket_hash text, p_limit integer, p_window_seconds integer) TO service_role;

-- ---------------------------------------------------------------------------
-- 4. public.ifund_campaign_document_upload_permitted(p_campaign_id uuid)
-- Owner + terms + deletion-review gate for private campaign-document uploads (worker/media/privateDocuments.js ownCampaign upload:true). No DDL anywhere in the repo before this reconciliation, and no document attested to its live existence; verified present live 2026-12-02.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ifund_campaign_document_upload_permitted(p_campaign_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select coalesce(public.ifund_member_connection_allowed(),false) and coalesce(public.ifund_current_user_has_current_terms(),false)
 and exists(select 1 from public.ifund_campaigns c where c.id=p_campaign_id and c.owner_id=auth.uid())
 and not exists(select 1 from public.ifund_account_deletion_requests r where r.user_id=auth.uid()
 and r.status='reviewing' and r.document_cleanup_reviewed_at is not null and r.document_cleanup_reviewed_by is not null)
$function$;

REVOKE ALL ON FUNCTION public.ifund_campaign_document_upload_permitted(p_campaign_id uuid) FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin;
GRANT EXECUTE ON FUNCTION public.ifund_campaign_document_upload_permitted(p_campaign_id uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. public.ifund_public_campaign_funding_totals(p_campaign_ids uuid[])
-- Public verified funding totals for Home/Discover/campaign lists (apps/web/src/api/publicData.js attachVerifiedFunding, which throws if this RPC errors). No DDL anywhere in the repo before this reconciliation. BLOCKERS.md recorded it as a verified production dependency.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ifund_public_campaign_funding_totals(p_campaign_ids uuid[])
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
$function$;

COMMENT ON FUNCTION public.ifund_public_campaign_funding_totals(p_campaign_ids uuid[]) IS 'Returns only aggregate campaign gift totals for active campaigns, and only when a captured PayPal capture reference and captured_at timestamp are present. Excludes optional support and processor fees.';

REVOKE ALL ON FUNCTION public.ifund_public_campaign_funding_totals(p_campaign_ids uuid[]) FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin;
GRANT EXECUTE ON FUNCTION public.ifund_public_campaign_funding_totals(p_campaign_ids uuid[]) TO anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6. public.ifund_public_campaign_recent_supporters(p_campaign_id uuid, p_limit integer)
-- Public recent-supporters read (at most ten captured USD gifts). Expected by supabase/tests/ifund_security_definer_grants_readonly_20261113.sql; no DDL anywhere in the repo before this reconciliation. Verified present live 2026-12-02, so the test expectation is kept, not removed.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ifund_public_campaign_recent_supporters(p_campaign_id uuid, p_limit integer DEFAULT 10)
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
$function$;

COMMENT ON FUNCTION public.ifund_public_campaign_recent_supporters(p_campaign_id uuid, p_limit integer) IS 'Returns at most ten recent captured USD campaign gifts. Donor display name and message are returned only after separate explicit public-display consent; no donor ID, email, PayPal reference or optional support is exposed.';

REVOKE ALL ON FUNCTION public.ifund_public_campaign_recent_supporters(p_campaign_id uuid, p_limit integer) FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin;
GRANT EXECUTE ON FUNCTION public.ifund_public_campaign_recent_supporters(p_campaign_id uuid, p_limit integer) TO anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 7. public.ifund_public_blog_entries_read(p_author_ref text, p_blog_id text, p_entry_id text, p_limit integer)
-- Public Stories read path (apps/web/src/lib/editorial.js). Defined only in pending/20261102_ifund_public_blog_entries_read.sql before this reconciliation; the pending draft differs materially from live (12 returned columns incl. updated_at, search_path public,pg_temp, author matched on entry owner columns, plus anon column grants) and is superseded by the live definition below (11 columns, search_path '', author matched on blog owner columns). Table-level grants are unchanged by this migration.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ifund_public_blog_entries_read(p_author_ref text DEFAULT NULL::text, p_blog_id text DEFAULT NULL::text, p_entry_id text DEFAULT NULL::text, p_limit integer DEFAULT 100)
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
$function$;

COMMENT ON FUNCTION public.ifund_public_blog_entries_read(p_author_ref text, p_blog_id text, p_entry_id text, p_limit integer) IS 'Read-only public editorial API. Filters by current Auth ID or original source owner ID without returning either; exposes only published entries under active blogs and non-sensitive blog metadata.';

REVOKE ALL ON FUNCTION public.ifund_public_blog_entries_read(p_author_ref text, p_blog_id text, p_entry_id text, p_limit integer) FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin;
GRANT EXECUTE ON FUNCTION public.ifund_public_blog_entries_read(p_author_ref text, p_blog_id text, p_entry_id text, p_limit integer) TO anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 8. public.ifund_super_admin_audit_feed(p_limit integer, p_before_at timestamp with time zone, p_before_id text)
-- Super-admin-only bounded audit feed (AdminAudit.jsx). Defined only in pending/20261113_ifund_super_admin_audit_feed.sql before this reconciliation; the pending body matches live, and this versioned copy is the live-verified text. supabase/tests/ifund_web_rpc_dependencies_readonly_20261115.sql listed it as 'Known missing'; that note is corrected alongside this migration.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ifund_super_admin_audit_feed(p_limit integer DEFAULT 50, p_before_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_before_id text DEFAULT NULL::text)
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
$function$;

COMMENT ON FUNCTION public.ifund_super_admin_audit_feed(p_limit integer, p_before_at timestamp with time zone, p_before_id text) IS 'Verified super-admin-only read of bounded operational audit timestamps and types; no raw mail, workflow details, incident notes, user identifiers, or payment data.';

REVOKE ALL ON FUNCTION public.ifund_super_admin_audit_feed(p_limit integer, p_before_at timestamp with time zone, p_before_id text) FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin;
GRANT EXECUTE ON FUNCTION public.ifund_super_admin_audit_feed(p_limit integer, p_before_at timestamp with time zone, p_before_id text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 9. public.ifund_admin_workflow_registry()
-- Admin read of the workflow registry (ifund_control.workflow_registry). No DDL anywhere in the repo before this reconciliation. BLOCKERS.md recorded it as a verified production dependency ('retain the verified production definition as an external schema dependency').
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ifund_admin_workflow_registry()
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
$function$;

REVOKE ALL ON FUNCTION public.ifund_admin_workflow_registry() FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin;
GRANT EXECUTE ON FUNCTION public.ifund_admin_workflow_registry() TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 10. public.ifund_migration_my_campaigns()
-- Owner-only read of non-financial staged campaign metadata from the Base44 migration staging area. Expected by supabase/tests/ifund_security_definer_grants_readonly_20261113.sql; no DDL anywhere in the repo before this reconciliation. Verified present live 2026-12-02, so the test expectation is kept, not removed.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ifund_migration_my_campaigns()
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
$function$;

COMMENT ON FUNCTION public.ifund_migration_my_campaigns() IS 'Owner-only read of non-financial staged campaign metadata. Requires a verified source-to-destination owner mapping and an active, non-deletion-pending canonical profile. Date text is validated before casting.';

REVOKE ALL ON FUNCTION public.ifund_migration_my_campaigns() FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin;
GRANT EXECUTE ON FUNCTION public.ifund_migration_my_campaigns() TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 11. public.ifund_campaign_translation_source(p_campaign_id uuid)
-- Owner/admin read of a campaign's translatable source text. Expected by supabase/tests/ifund_security_definer_grants_readonly_20261113.sql; no DDL anywhere in the repo before this reconciliation. Verified present live 2026-12-02, so the test expectation is kept, not removed.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ifund_campaign_translation_source(p_campaign_id uuid)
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
$function$;

REVOKE ALL ON FUNCTION public.ifund_campaign_translation_source(p_campaign_id uuid) FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin;
GRANT EXECUTE ON FUNCTION public.ifund_campaign_translation_source(p_campaign_id uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 12. public.ifund_campaign_translation_list(p_campaign_id uuid)
-- Published (or owner-visible) translation list for a campaign. Expected by supabase/tests/ifund_security_definer_grants_readonly_20261113.sql; no DDL anywhere in the repo before this reconciliation. Verified present live 2026-12-02, so the test expectation is kept, not removed.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ifund_campaign_translation_list(p_campaign_id uuid)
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
$function$;

REVOKE ALL ON FUNCTION public.ifund_campaign_translation_list(p_campaign_id uuid) FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin;
GRANT EXECUTE ON FUNCTION public.ifund_campaign_translation_list(p_campaign_id uuid) TO anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 13. public.ifund_create_auth_profile()
-- Trigger function creating the canonical public.ifund_profiles row on auth signup (lifecycle_provenance 'supabase_auth_signup'). Expected by supabase/tests/ifund_security_definer_grants_readonly_20261113.sql; no DDL anywhere in the repo before this reconciliation. Verified present live 2026-12-02 and wired to trigger ifund_auth_profile_created on auth.users (AFTER INSERT, enabled); the trigger is recreated by the guarded block at the end of this file only if it is missing. Verified present live 2026-12-02, so the test expectation is kept, not removed.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ifund_create_auth_profile()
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
$function$;

REVOKE ALL ON FUNCTION public.ifund_create_auth_profile() FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin;
GRANT EXECUTE ON FUNCTION public.ifund_create_auth_profile() TO supabase_auth_admin;

-- ---------------------------------------------------------------------------
-- Trigger wiring for ifund_create_auth_profile (live: AFTER INSERT on
-- auth.users, trigger ifund_auth_profile_created, enabled — verified
-- 2026-12-02). Created only when auth.users exists and the trigger is
-- missing, so re-running this migration — including against the live project,
-- where the trigger already exists — is a no-op.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'auth' AND c.relname = 'users'
  ) AND NOT EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgname = 'ifund_auth_profile_created'
  ) THEN
    CREATE TRIGGER ifund_auth_profile_created
      AFTER INSERT ON auth.users
      FOR EACH ROW EXECUTE FUNCTION public.ifund_create_auth_profile();
  END IF;
END $$;
