-- The SECURITY DEFINER entitlement helper is used by authenticated RLS policies.
-- Grant execution only to authenticated clients; anonymous readers cannot manage entries.
GRANT EXECUTE ON FUNCTION public.ifund_blog_author_entitled(uuid) TO authenticated;
