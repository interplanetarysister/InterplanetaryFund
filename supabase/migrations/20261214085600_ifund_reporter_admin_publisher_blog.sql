-- The Reporter owner was verified against the original Base44 admin account
-- and the unique, exact-email source identity mapping. Permit that active
-- verified administrator to publish without requiring a paid subscription.
-- Other publisher accounts retain the existing verified PayPal subscription gate.

CREATE OR REPLACE FUNCTION public.ifund_blog_author_entitled(p_owner_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT p_owner_id IS NOT NULL
    AND (
      (
        p_owner_id = auth.uid()
        AND coalesce(public.ifund_current_user_is_verified_admin(), false)
      )
      OR EXISTS (
        SELECT 1
        FROM ifund_finance.pay_pal_subscription_intent AS intent
        JOIN ifund_finance.subscription_plan_mapping AS plan
          ON plan.provider = 'paypal'
          AND plan.account_ref = 'interplanetary_business_paypal'
          AND plan.tier = intent.tier
          AND plan."interval" = intent."interval"
          AND plan.plan_id = intent.plan_id
          AND plan.currency = 'USD'
          AND plan.catalog_version = '2026-10-v1'
          AND plan.verified_at IS NOT NULL
          AND btrim(plan.verified_at) <> ''
          AND plan.amount_cents = CASE intent.tier
            WHEN 'basic' THEN CASE intent."interval" WHEN 'monthly' THEN 1200 WHEN 'annual' THEN 11500 END
            WHEN 'outreach' THEN CASE intent."interval" WHEN 'monthly' THEN 4900 WHEN 'annual' THEN 47000 END
            WHEN 'professional' THEN CASE intent."interval" WHEN 'monthly' THEN 9900 WHEN 'annual' THEN 95000 END
            WHEN 'enterprise' THEN CASE intent."interval" WHEN 'monthly' THEN 19900 WHEN 'annual' THEN 191000 END
            WHEN 'nonprofit' THEN CASE intent."interval" WHEN 'monthly' THEN 2900 WHEN 'annual' THEN 28000 END
          END
        WHERE intent.owner_auth_uid = p_owner_id
          AND intent.account_ref = 'interplanetary_business_paypal'
          AND intent.status = 'active'
          AND intent.last_verified_at IS NOT NULL
          AND intent.last_verified_at <= now()
          AND (intent.last_reversal_at IS NULL OR intent.last_reversal_at < intent.last_verified_at)
          AND intent.paypal_subscription_id ~ '^I-[A-Z0-9]{10,30}$'
          AND intent.tier IN ('basic', 'outreach', 'professional', 'enterprise', 'nonprofit')
          AND intent."interval" IN ('monthly', 'annual')
      )
    );
$function$;

GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT ON public.ifund_blogs, public.ifund_blog_entries TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.ifund_blog_entries TO authenticated;
GRANT UPDATE ON public.ifund_blogs TO authenticated;

DROP POLICY IF EXISTS ifund_blogs_verified_owner_update ON public.ifund_blogs;
CREATE POLICY ifund_blogs_verified_owner_update
ON public.ifund_blogs
FOR UPDATE
TO authenticated
USING (
  owner_auth_user_id = (SELECT auth.uid())
  AND (SELECT public.ifund_current_account_is_active())
  AND public.ifund_blog_author_entitled((SELECT auth.uid()))
)
WITH CHECK (
  owner_auth_user_id = (SELECT auth.uid())
  AND (SELECT public.ifund_current_account_is_active())
  AND public.ifund_blog_author_entitled((SELECT auth.uid()))
);

DROP POLICY IF EXISTS ifund_blog_entries_verified_owner_insert ON public.ifund_blog_entries;
CREATE POLICY ifund_blog_entries_verified_owner_insert
ON public.ifund_blog_entries
FOR INSERT
TO authenticated
WITH CHECK (
  owner_auth_user_id = (SELECT auth.uid())
  AND (SELECT public.ifund_current_account_is_active())
  AND public.ifund_blog_author_entitled((SELECT auth.uid()))
  AND EXISTS (
    SELECT 1 FROM public.ifund_blogs b
    WHERE b.id = blog_id
      AND b.owner_auth_user_id = (SELECT auth.uid())
      AND b.status = 'active'
  )
);

DROP POLICY IF EXISTS ifund_blog_entries_verified_owner_update ON public.ifund_blog_entries;
CREATE POLICY ifund_blog_entries_verified_owner_update
ON public.ifund_blog_entries
FOR UPDATE
TO authenticated
USING (
  owner_auth_user_id = (SELECT auth.uid())
  AND (SELECT public.ifund_current_account_is_active())
  AND public.ifund_blog_author_entitled((SELECT auth.uid()))
  AND EXISTS (
    SELECT 1 FROM public.ifund_blogs b
    WHERE b.id = blog_id
      AND b.owner_auth_user_id = (SELECT auth.uid())
      AND b.status = 'active'
  )
)
WITH CHECK (
  owner_auth_user_id = (SELECT auth.uid())
  AND (SELECT public.ifund_current_account_is_active())
  AND public.ifund_blog_author_entitled((SELECT auth.uid()))
  AND EXISTS (
    SELECT 1 FROM public.ifund_blogs b
    WHERE b.id = blog_id
      AND b.owner_auth_user_id = (SELECT auth.uid())
      AND b.status = 'active'
  )
);

DROP POLICY IF EXISTS ifund_blog_entries_verified_owner_delete ON public.ifund_blog_entries;
CREATE POLICY ifund_blog_entries_verified_owner_delete
ON public.ifund_blog_entries
FOR DELETE
TO authenticated
USING (
  owner_auth_user_id = (SELECT auth.uid())
  AND (SELECT public.ifund_current_account_is_active())
  AND public.ifund_blog_author_entitled((SELECT auth.uid()))
  AND EXISTS (
    SELECT 1 FROM public.ifund_blogs b
    WHERE b.id = blog_id
      AND b.owner_auth_user_id = (SELECT auth.uid())
      AND b.status = 'active'
  )
);
