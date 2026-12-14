-- Close the source-replay gap left by the Reporter owner publishing change.
--
-- The foundation migrations created permissive owner-only write policies
-- (ifund_blog_entries_owner_insert/update/delete and
-- ifund_blogs_owner_update/delete) whose checks never verified blog
-- ownership, account activity, or publisher entitlement. Production already
-- dropped them out of band (verified 2026-12-14: only the
-- ifund_blog*_verified_owner_* policies exist, and no entry is filed under a
-- blog owned by someone else), but replaying the committed migrations in
-- order would recreate them alongside the verified-owner policies, and
-- permissive policies combine with OR -- so the entitlement and blog-owner
-- checks could be bypassed by any authenticated account.
--
-- Dropping them here makes the committed migration sequence match
-- production. Idempotent: a no-op where they are already gone. The
-- verified-owner policies from
-- 20261214085600_ifund_reporter_admin_publisher_blog.sql remain the only
-- direct-write path; the SECURITY DEFINER RPCs are unaffected.

DROP POLICY IF EXISTS ifund_blog_entries_owner_insert ON public.ifund_blog_entries;
DROP POLICY IF EXISTS ifund_blog_entries_owner_update ON public.ifund_blog_entries;
DROP POLICY IF EXISTS ifund_blog_entries_owner_delete ON public.ifund_blog_entries;
DROP POLICY IF EXISTS ifund_blogs_owner_manage ON public.ifund_blogs;
DROP POLICY IF EXISTS ifund_blogs_owner_update ON public.ifund_blogs;
DROP POLICY IF EXISTS ifund_blogs_owner_delete ON public.ifund_blogs;

-- Same replay-parity point for the entitlement helper: production execute is
-- limited to authenticated (plus owner/service_role), but a fresh
-- CREATE FUNCTION would default to PUBLIC execute, letting anonymous callers
-- probe whether an arbitrary account holds a paid subscription.
REVOKE ALL ON FUNCTION public.ifund_blog_author_entitled(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ifund_blog_author_entitled(uuid) TO authenticated;
