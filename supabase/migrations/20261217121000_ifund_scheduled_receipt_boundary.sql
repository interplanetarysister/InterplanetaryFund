-- Additive repair: only canonical service-written receipts establish publication.
BEGIN;
create or replace function public.ifund_complete_scheduled_post(p_id uuid,p_status text,p_provider_post_id text default null,p_post_url text default null,p_error text default null)
returns boolean language plpgsql volatile security definer set search_path='' set row_security='off' as $fn$
declare v_count integer; v_receipt public.ifund_publish_receipts%rowtype;
begin
 if auth.uid() is null or not coalesce(public.ifund_current_account_is_active(),false) then
   raise exception 'Active account required' using errcode='42501';
 end if;
 if p_status is null or p_status not in ('posted','failed','queued') then
   raise exception 'Invalid status' using errcode='22023';
 end if;
 if p_status='posted' then
   select r.* into v_receipt from public.ifund_publish_receipts r
   join public.ifund_scheduled_posts s on s.owner_id=r.owner_id
     and s.operation_id=r.operation_id::text and s.provider=r.provider
     and s.campaign_id is not distinct from r.campaign_id
     and s.text=r.post_text and s.link is not distinct from r.post_link
     and (s.target_id is null or s.target_id=r.target_id)
   where s.id=p_id and s.owner_id=auth.uid() and s.status='posting'
     and r.status='posted' and r.provider_post_id ~ '^[0-9]+_[0-9]+$';
   if not found then return false; end if;
 end if;
 update public.ifund_scheduled_posts set status=p_status,
   provider_post_id=case when p_status='posted' then v_receipt.provider_post_id else null end,
   post_url=case when p_status='posted' then 'https://www.facebook.com/' || split_part(v_receipt.provider_post_id,'_',1) || '/posts/' || split_part(v_receipt.provider_post_id,'_',2) else null end,
   last_error=case when p_status='posted' then null else left(p_error,500) end,updated_at=now()
 where id=p_id and owner_id=auth.uid() and status='posting';
 get diagnostics v_count=row_count; return v_count=1;
end $fn$;
revoke all on function public.ifund_complete_scheduled_post(uuid,text,text,text,text) from public,anon,authenticated;
grant execute on function public.ifund_complete_scheduled_post(uuid,text,text,text,text) to authenticated;
COMMIT;
