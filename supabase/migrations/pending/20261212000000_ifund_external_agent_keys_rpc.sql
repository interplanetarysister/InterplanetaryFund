-- Migration: Create RPC for managing External Agent API Keys
-- This allows verified admins to create/revoke keys without exposing the table to authenticated users.

CREATE OR REPLACE FUNCTION public.ifund_admin_manage_agent_keys(
    p_action text,
    p_id text DEFAULT NULL,
    p_label text DEFAULT NULL,
    p_key_prefix text DEFAULT NULL,
    p_key_hash text DEFAULT NULL,
    p_scope text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_is_admin boolean;
    v_result jsonb;
BEGIN
    -- 1. Verify Admin Status
    v_is_admin := public.ifund_current_user_is_verified_admin();
    IF NOT v_is_admin THEN
        RAISE EXCEPTION 'Verified administrator access required.';
    END IF;

    -- 2. Handle 'list'
    IF p_action = 'list' THEN
        SELECT jsonb_agg(
            jsonb_build_object(
                'id', id,
                'label', label,
                'key_prefix', key_prefix,
                'scope', scope,
                'status', status,
                'created_at', created_at,
                'revoked_at', revoked_at,
                'last_used_at', last_used_at
            ) ORDER BY created_date DESC
        ) INTO v_result
        FROM public.ifund_external_agent_api_key;
        
        RETURN COALESCE(v_result, '[]'::jsonb);
    END IF;

    -- 3. Handle 'create'
    IF p_action = 'create' THEN
        IF p_label IS NULL OR p_key_prefix IS NULL OR p_key_hash IS NULL OR p_scope IS NULL THEN
            RAISE EXCEPTION 'Missing required fields for create.';
        END IF;
        
        INSERT INTO public.ifund_external_agent_api_key (
            id, label, key_prefix, key_hash, scope, status, created_date, created_by_id
        ) VALUES (
            gen_random_uuid()::text, p_label, p_key_prefix, p_key_hash, p_scope, 'active', now(), auth.uid()::text
        ) RETURNING jsonb_build_object(
            'id', id, 'label', label, 'key_prefix', key_prefix, 'scope', scope, 'status', status
        ) INTO v_result;
        
        RETURN v_result;
    END IF;

    -- 4. Handle 'revoke'
    IF p_action = 'revoke' THEN
        IF p_id IS NULL THEN
            RAISE EXCEPTION 'Missing id for revoke.';
        END IF;
        
        UPDATE public.ifund_external_agent_api_key
        SET status = 'revoked', revoked_at = now()::text, updated_date = now()
        WHERE id = p_id
        RETURNING jsonb_build_object('id', id, 'status', status) INTO v_result;
        
        IF v_result IS NULL THEN
            RAISE EXCEPTION 'Key not found.';
        END IF;
        
        RETURN v_result;
    END IF;

    RAISE EXCEPTION 'Unknown action.';
END;
$$;
