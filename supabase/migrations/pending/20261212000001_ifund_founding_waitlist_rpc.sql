-- Migration: Create RPC for managing Founding Waitlist
-- Allows verified admins to list and update waitlist status without exposing the table to authenticated users.

CREATE OR REPLACE FUNCTION public.ifund_admin_manage_founding_waitlist(
    p_action text,
    p_id text DEFAULT NULL,
    p_status text DEFAULT NULL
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
                'email', email,
                'screen_name', screen_name,
                'interest', interest,
                'status', status,
                'marketing_opt_in', marketing_opt_in,
                'joined_at', created_date,
                'created_at', created_at,
                'updated_at', updated_at
            ) ORDER BY created_date DESC
        ) INTO v_result
        FROM public.ifund_founding_waitlist;
        
        RETURN COALESCE(v_result, '[]'::jsonb);
    END IF;

    -- 3. Handle 'update'
    IF p_action = 'update' THEN
        IF p_id IS NULL OR p_status IS NULL THEN
            RAISE EXCEPTION 'Missing id or status for update.';
        END IF;
        
        UPDATE public.ifund_founding_waitlist
        SET status = p_status, updated_date = now(), updated_at = now()
        WHERE id = p_id
        RETURNING jsonb_build_object('id', id, 'status', status) INTO v_result;
        
        IF v_result IS NULL THEN
            RAISE EXCEPTION 'Waitlist entry not found.';
        END IF;
        
        RETURN v_result;
    END IF;

    RAISE EXCEPTION 'Unknown action.';
END;
$$;
