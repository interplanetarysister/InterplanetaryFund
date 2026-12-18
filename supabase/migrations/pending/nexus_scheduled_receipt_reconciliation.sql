-- Follow-up to 20261217121000_ifund_scheduled_receipt_boundary.sql.
-- Reviewed, coordinated release only; no data mutation during installation.
-- Preserve the current RPC signature so existing clients continue to work.
create or replace function public.ifund_complete_scheduled_post(
 p_id uuid,p_status text,p_provider_post_id text default null,
 p_post_url text default null,p_error text default null)
returns boolean language plpgsql volatile security definer
set search_path='' set row_security='off' as $fn$
declare
 v_owner uuid := auth.uid();
 v_schedule public.ifund_scheduled_posts%rowtype;
 v_receipt public.ifund_publish_receipts%rowtype;
begin
 if v_owner is null or not coalesce(public.ifund_current_account_is_active(),false) then
   raise exception 'Active account required' using errcode='42501';
 end if;
 if p_status is null or p_status not in ('posted','failed','queued') then
   raise exception 'Invalid status' using errcode='22023';
 end if;
 select * into v_schedule from public.ifund_scheduled_posts s
 where s.id=p_id and s.owner_id=v_owner and s.status='posting' for update;
 if not found then return false; end if;

 select * into v_receipt from public.ifund_publish_receipts r
 where r.owner_id=v_owner and r.operation_id::text=v_schedule.operation_id;
 if found then
   if v_receipt.provider is distinct from v_schedule.provider
      or v_receipt.campaign_id is distinct from v_schedule.campaign_id
      or v_receipt.post_text is distinct from v_schedule.text
      or v_receipt.post_link is distinct from v_schedule.link
      or (v_schedule.target_id is not null and v_schedule.target_id is distinct from v_receipt.target_id)
      or v_receipt.draft_id is not null then return false; end if;
   -- Pending is uncertain. Neither the member nor an automatic dispatch
   -- may resolve it as failed or queued; only the provider receipt can.
   if v_receipt.status='pending' then return false; end if;
   if v_receipt.status='posted' then
     if p_status<>'posted' or v_receipt.provider<>'facebook_pages'
        or v_receipt.provider_post_id is null
        or v_receipt.provider_post_id !~ '^[0-9]+_[0-9]+$'
        or split_part(v_receipt.provider_post_id,'_',1) is distinct from v_receipt.target_id
        then return false; end if;
   elsif v_receipt.status='failed' then
     -- The operation ID is terminal; a new member-authorized operation is
     -- necessary for a retry, not an automatic requeue of this one.
     if p_status<>'failed' then return false; end if;
   else return false; end if;
 elsif p_status='posted' then return false;
 end if;

 update public.ifund_scheduled_posts set status=p_status,
   provider_post_id=case when p_status='posted' then v_receipt.provider_post_id else null end,
   post_url=case when p_status='posted' then 'https://www.facebook.com/' ||
      split_part(v_receipt.provider_post_id,'_',1) || '/posts/' ||
      split_part(v_receipt.provider_post_id,'_',2) else null end,
   last_error=case when p_status='posted' then null
     when v_receipt.status='failed' then 'The provider refused the post.'
     else 'No verified provider result was recorded.' end,
   updated_at=now()
 where id=p_id and owner_id=v_owner and status='posting';
 return found;
end $fn$;
revoke all on function public.ifund_complete_scheduled_post(uuid,text,text,text,text) from public,anon,authenticated;
grant execute on function public.ifund_complete_scheduled_post(uuid,text,text,text,text) to authenticated;
