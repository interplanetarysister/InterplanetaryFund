-- Align direct scheduling RPC with canonical paid entitlement and owned campaign.
BEGIN;
create or replace function public.ifund_schedule_post(p_campaign_id uuid,p_provider text,p_target_id text,p_text text,p_link text,p_scheduled_at timestamptz,p_operation_id text)
returns jsonb language plpgsql volatile security definer set search_path='' set row_security='off' as $fn$
declare v_uid uuid:=auth.uid(); v_sub jsonb; v_row public.ifund_scheduled_posts%rowtype;
begin
 if v_uid is null or not coalesce(public.ifund_current_account_is_active(),false) then raise exception 'Active account required' using errcode='42501'; end if;
 begin v_sub:=public.ifund_resolve_access(); exception when others then v_sub:=null; end;
 if not coalesce((v_sub->'features'->>'auto_post')::boolean,false) then
  raise exception 'Scheduling is a Premium feature for paid subscribers.' using errcode='42501'; end if;
 if p_provider is distinct from 'facebook_pages' or p_scheduled_at is null or p_scheduled_at<now()+interval '1 minute' or p_scheduled_at>now()+interval '366 days'
  or char_length(btrim(coalesce(p_text,'')))<1 or char_length(p_text)>2000
  or (p_link is not null and p_link !~ '^https://') or coalesce(p_operation_id,'') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
  raise exception 'Check the post, provider, and scheduled time' using errcode='22023'; end if;
 if p_campaign_id is null or not exists(select 1 from public.ifund_campaigns c where c.id=p_campaign_id and c.owner_id=v_uid) then
  raise exception 'Choose an owned campaign' using errcode='22023'; end if;
 insert into public.ifund_scheduled_posts(owner_id,campaign_id,provider,target_id,text,link,scheduled_at,operation_id)
 values(v_uid,p_campaign_id,p_provider,nullif(btrim(coalesce(p_target_id,'')),''),btrim(p_text),p_link,p_scheduled_at,p_operation_id)
 on conflict(operation_id) do nothing returning * into v_row;
 if v_row.id is null then select * into v_row from public.ifund_scheduled_posts where operation_id=p_operation_id and owner_id=v_uid; end if;
 if v_row.id is null then raise exception 'Scheduling conflict' using errcode='23505'; end if;
 return jsonb_build_object('ok',true,'id',v_row.id,'status',v_row.status,'scheduled_at',v_row.scheduled_at,'provider',v_row.provider);
end $fn$;
revoke all on function public.ifund_schedule_post(uuid,text,text,text,text,timestamptz,text) from public,anon,authenticated;
grant execute on function public.ifund_schedule_post(uuid,text,text,text,text,timestamptz,text) to authenticated;


COMMIT;
