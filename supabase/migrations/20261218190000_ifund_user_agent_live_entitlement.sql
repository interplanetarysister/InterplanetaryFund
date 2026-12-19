-- Recheck member status and current auto-post entitlement on every credential use.
-- Existing executive roles and credential rows remain unchanged.
create or replace function public.ifund_exec_credential_authorize(
  p_prefix text, p_token_hash text, p_scope text, p_route text, p_method text
)
returns jsonb
language plpgsql volatile security definer set search_path = '' set row_security = 'off'
as $$
#variable_conflict use_column
declare
  v_cred public.ifund_executive_credentials;
  v_status integer;
  v_recent integer;
  v_effective_scopes text[];
  v_auto_post boolean := false;
  v_claims text;
  v_sub text;
  v_legacy_claim text;
  v_subject_role text;
begin
  if p_prefix is null or p_prefix !~ '^[A-Za-z0-9]{12}$'
     or p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$'
     or p_scope is null or p_scope not in (
       'campaign:draft', 'campaign:create', 'story:generate',
       'media:generate', 'social:draft', 'social:post',
       'profile:avatar', 'agent:chat', 'agent:executor', 'admin:access')
     or p_route is null or char_length(p_route) not between 1 and 200
     or p_method is null or p_method not in ('GET', 'POST', 'PATCH', 'PUT', 'DELETE') then
    return jsonb_build_object('allowed', false, 'status', 401);
  end if;

  select * into v_cred
    from public.ifund_executive_credentials
   where token_prefix = p_prefix
   for update;

  if v_cred.id is null or v_cred.token_hash <> p_token_hash
     or v_cred.revoked_at is not null
     or (v_cred.expires_at is not null and v_cred.expires_at <= now()) then
    v_status := 401;
  elsif not (p_scope = any (v_cred.scopes)) then
    v_status := 403;
  else
    v_effective_scopes := v_cred.scopes;
    if v_cred.credential_kind = 'user_agent' then
      -- Service-role transport must not bypass suspended/deleted/anonymous
      -- account checks. Reuse the authoritative tier resolver under only
      -- the validated credential subject; never trust caller-supplied claims.
      if not exists (
        select 1 from public.ifund_profiles p
        join auth.users u on u.id = p.id
        where p.id = v_cred.subject_user_id
          and p.account_status = 'active'
          and p.account_deletion_pending is false
          and not coalesce(u.is_anonymous, false)
          and (u.banned_until is null or u.banned_until <= now())
      ) then
        v_status := 403;
      elsif 'social:post' = any(v_effective_scopes) then
        select u.raw_app_meta_data->>'role' into v_subject_role
          from auth.users u where u.id = v_cred.subject_user_id;
        v_claims := current_setting('request.jwt.claims', true);
        v_sub := current_setting('request.jwt.claim.sub', true);
        v_legacy_claim := current_setting('request.jwt.claim', true);
        begin
          perform set_config('request.jwt.claims', jsonb_build_object(
            'sub', v_cred.subject_user_id, 'role', 'authenticated',
            'is_anonymous', false, 'app_metadata',
            jsonb_build_object('role', v_subject_role))::text, true);
          perform set_config('request.jwt.claim.sub', v_cred.subject_user_id::text, true);
          perform set_config('request.jwt.claim', current_setting('request.jwt.claims'), true);
          v_auto_post := coalesce((public.ifund_resolve_access()->'features'->>'auto_post')::boolean, false);
        exception when others then
          v_auto_post := false;
        end;
        perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
        perform set_config('request.jwt.claim.sub', coalesce(v_sub, ''), true);
        perform set_config('request.jwt.claim', coalesce(v_legacy_claim, ''), true);
        if not v_auto_post then
          v_effective_scopes := array_remove(v_effective_scopes, 'social:post');
        end if;
      end if;
      -- Applies to the direct endpoint and strips the executor's sub-action
      -- permission after downgrade, while leaving allowed drafts available.
      if not (p_scope = any(v_effective_scopes)) then
        v_status := 403;
      end if;
    end if;
    if v_status is null then
      select count(*) into v_recent
        from public.ifund_executive_credential_audit
       where credential_id = v_cred.id
         and allowed
         and created_at > now() - interval '1 hour';
      if v_recent >= v_cred.rate_limit_per_hour then
        v_status := 429;
      else
        v_status := 200;
      end if;
    end if;
  end if;

  insert into public.ifund_executive_credential_audit
    (credential_id, token_prefix, scope, route, method, allowed, status)
  values
    (v_cred.id, p_prefix, p_scope, left(p_route, 200), p_method,
     v_status = 200, v_status);

  if v_status <> 200 then
    return jsonb_build_object('allowed', false, 'status', v_status);
  end if;

  update public.ifund_executive_credentials
     set last_used_at = now()
   where id = v_cred.id;

  return jsonb_build_object(
    'allowed', true,
    'status', 200,
    'credential_id', v_cred.id,
    'subject_user_id', v_cred.subject_user_id,
    'agent_handle', v_cred.agent_handle,
    'credential_kind', v_cred.credential_kind,
    'role', v_cred.role,
    'scopes', to_jsonb(v_effective_scopes)
  );
end $$;
revoke all on function public.ifund_exec_credential_authorize(text, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.ifund_exec_credential_authorize(text, text, text, text, text)
  to service_role;
