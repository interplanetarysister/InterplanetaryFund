-- Additive, private Campaign Manager persistence. No payment, publish, send,
-- provider credential, or shared/public opportunity writes.
begin;
create table public.ifund_campaign_grant_tracker (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id) on delete cascade,
 campaign_id uuid not null references public.ifund_campaigns(id) on delete cascade,
 name text not null check (char_length(btrim(name)) between 1 and 100),
 funder text not null check (char_length(btrim(funder)) between 1 and 100),
 deadline date, notes text not null default '' check (char_length(notes)<=500),
 status text not null default 'Researching' check(status in ('Researching','Preparing','Submitted','Awarded','Declined','Withdrawn')),
 provenance text not null default 'owner_reported' check(provenance='owner_reported'),
 revision bigint not null default 1 check(revision>0), updated_at timestamptz not null default now()
);
create unique index ifund_campaign_grant_tracker_unique on public.ifund_campaign_grant_tracker(owner_id,campaign_id,lower(btrim(name)),lower(btrim(funder)));
create table public.ifund_campaign_reported_funding (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id) on delete cascade,
 campaign_id uuid not null references public.ifund_campaigns(id) on delete cascade,
 amount_cents bigint not null check(amount_cents between 1 and 100000000000),
 currency text not null check(currency='USD'),
 source text not null check(char_length(btrim(source)) between 1 and 200),
 source_reference text not null check(char_length(btrim(source_reference)) between 1 and 200),
 provenance text not null default 'owner_reported' check(provenance='owner_reported'),
 recorded_at timestamptz not null default now(),
 unique(owner_id,campaign_id,source,source_reference)
);
create table public.ifund_campaign_outreach_preferences (
 owner_id uuid not null references auth.users(id) on delete cascade,
 campaign_id uuid not null references public.ifund_campaigns(id) on delete cascade,
 channel text not null check(channel in ('email','facebook','instagram','linkedin','youtube','manual')),
 enabled boolean not null default false, revision bigint not null default 1 check(revision>0),
 updated_at timestamptz not null default now(),
 primary key(owner_id,campaign_id,channel)
);
create table public.ifund_campaign_manager_receipts (
 owner_id uuid not null references auth.users(id) on delete cascade,
 request_id uuid not null,
 campaign_id uuid not null references public.ifund_campaigns(id) on delete cascade,
 operation text not null check(operation in ('campaign_create','campaign_add_grant','campaign_update_grant','campaign_record_funding','campaign_outreach_opt_in')),
 input_hash bytea not null check(octet_length(input_hash)=32),
 result jsonb not null check(jsonb_typeof(result)='object'),
 recorded_at timestamptz not null default now(),
 primary key(owner_id,request_id)
);
-- Preserve private prompt fields that should never be placed in the public
-- Atlas or lost when the regular wizard saves its own setup fields.
create table public.ifund_campaign_mcp_brief (
 campaign_id uuid primary key references public.ifund_campaigns(id) on delete cascade,
 owner_id uuid not null references auth.users(id) on delete cascade,
 description text not null check(char_length(btrim(description)) between 1 and 700),
 audience text not null check(char_length(audience)<=300),
 location text not null check(char_length(location)<=200),
 impact text not null check(char_length(impact)<=400),
 created_at timestamptz not null default now()
);
-- Defense in depth: no direct writes from authenticated, anon or PUBLIC.
do $$
declare t text;
begin
 foreach t in array array['ifund_campaign_grant_tracker','ifund_campaign_reported_funding','ifund_campaign_outreach_preferences','ifund_campaign_manager_receipts','ifund_campaign_mcp_brief'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public, anon, authenticated',t);
  execute format('grant select on public.%I to authenticated',t);
  execute format('create policy campaign_owner_read on public.%I for select to authenticated using (owner_id=(select auth.uid()) and (select public.ifund_current_account_is_active()) and exists(select 1 from public.ifund_campaigns c where c.id=campaign_id and c.owner_id=(select auth.uid())))',t);
 end loop;
end $$;
create index ifund_campaign_manager_receipts_owner_campaign on public.ifund_campaign_manager_receipts(owner_id,campaign_id,recorded_at desc);
create or replace function public.ifund_campaign_manager_write(p_campaign_id uuid,p_request_id uuid,p_operation text,p_input jsonb)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare
 v_owner uuid:=auth.uid(); v_hash bytea; v_prior public.ifund_campaign_manager_receipts;
 v_result jsonb; v_grant public.ifund_campaign_grant_tracker; v_funding public.ifund_campaign_reported_funding;
 v_pref public.ifund_campaign_outreach_preferences; v_keys text[]; v_name text; v_funder text;
begin
 if v_owner is null or not coalesce(public.ifund_current_account_is_active(),false)
 or not coalesce(public.ifund_current_user_has_current_terms(),false)
 or not coalesce(ifund_private.verified_email_creator(),false)
 then raise exception 'Active verified campaign owner required' using errcode='42501'; end if;
 if p_campaign_id is null or p_request_id is null or not exists(select 1 from public.ifund_campaigns c where c.id=p_campaign_id and c.owner_id=v_owner)
 then raise exception 'Owned campaign required' using errcode='42501'; end if;
 if p_input is null or jsonb_typeof(p_input)<>'object' or octet_length(p_input::text)>4096 then raise exception 'Invalid input' using errcode='22023'; end if;
 v_keys:=case p_operation
  when 'campaign_add_grant' then array['name','funder','deadline','notes']
  when 'campaign_update_grant' then array['grant_id','expected_revision','status','notes']
  when 'campaign_record_funding' then array['amount_cents','currency','source','source_reference']
  when 'campaign_outreach_opt_in' then array['channel','enabled','expected_revision']
  else null end;
 if v_keys is null or exists(select 1 from jsonb_object_keys(p_input) as k where not(k=any(v_keys))) then raise exception 'Unsupported action or input' using errcode='22023'; end if;
 v_hash:=sha256(convert_to(jsonb_build_array(p_campaign_id,p_operation,p_input)::text,'UTF8'));
 perform pg_advisory_xact_lock(hashtextextended(v_owner::text||':'||p_request_id::text,0));
 select * into v_prior from public.ifund_campaign_manager_receipts where owner_id=v_owner and request_id=p_request_id;
 if found then
  if v_prior.input_hash<>v_hash then raise exception 'Request ID reused for different action' using errcode='22023'; end if;
  return v_prior.result;
 end if;
 if p_operation='campaign_add_grant' then
  if jsonb_typeof(p_input->'name') is distinct from 'string' or jsonb_typeof(p_input->'funder') is distinct from 'string'
  or (p_input ? 'notes' and jsonb_typeof(p_input->'notes') is distinct from 'string')
  or (p_input ? 'deadline' and jsonb_typeof(p_input->'deadline') not in ('string','null'))
  then raise exception 'Invalid grant' using errcode='22023'; end if;
  v_name:=btrim(p_input->>'name'); v_funder:=btrim(p_input->>'funder');
  if p_input->>'deadline' is not null and p_input->>'deadline'<>'' and p_input->>'deadline' !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Invalid deadline' using errcode='22023'; end if;
  insert into public.ifund_campaign_grant_tracker(owner_id,campaign_id,name,funder,deadline,notes)
   values(v_owner,p_campaign_id,v_name,v_funder,nullif(p_input->>'deadline','')::date,coalesce(btrim(p_input->>'notes'),''))
   returning * into v_grant;
  v_result:=jsonb_build_object('grant_id',v_grant.id,'revision',v_grant.revision,'status',v_grant.status,'provenance',v_grant.provenance);
 elsif p_operation='campaign_update_grant' then
  if jsonb_typeof(p_input->'grant_id') is distinct from 'string' or jsonb_typeof(p_input->'expected_revision') is distinct from 'number'
  or p_input->>'expected_revision' !~ '^[1-9][0-9]{0,14}$' or jsonb_typeof(p_input->'status') is distinct from 'string'
  or (p_input ? 'notes' and jsonb_typeof(p_input->'notes') is distinct from 'string') then raise exception 'Invalid grant update' using errcode='22023'; end if;
  update public.ifund_campaign_grant_tracker g set status=p_input->>'status',notes=coalesce(p_input->>'notes',g.notes),revision=g.revision+1,updated_at=now()
   where g.id=(p_input->>'grant_id')::uuid and g.owner_id=v_owner and g.campaign_id=p_campaign_id and g.revision=(p_input->>'expected_revision')::bigint returning * into v_grant;
  if not found then raise exception 'Grant unavailable or changed; reload' using errcode='40001'; end if;
  v_result:=jsonb_build_object('grant_id',v_grant.id,'revision',v_grant.revision,'status',v_grant.status,'provenance',v_grant.provenance);
 elsif p_operation='campaign_record_funding' then
  if jsonb_typeof(p_input->'amount_cents') is distinct from 'number' or p_input->>'amount_cents' !~ '^[1-9][0-9]{0,11}$'
  or p_input->>'currency' is distinct from 'USD' or jsonb_typeof(p_input->'source') is distinct from 'string'
  or jsonb_typeof(p_input->'source_reference') is distinct from 'string' then raise exception 'Invalid reported funding' using errcode='22023'; end if;
  insert into public.ifund_campaign_reported_funding(owner_id,campaign_id,amount_cents,currency,source,source_reference)
   values(v_owner,p_campaign_id,(p_input->>'amount_cents')::bigint,'USD',btrim(p_input->>'source'),btrim(p_input->>'source_reference')) returning * into v_funding;
  v_result:=jsonb_build_object('funding_id',v_funding.id,'amount_cents',v_funding.amount_cents,'currency','USD','provenance','owner_reported','payment_processed',false);
 else
  if jsonb_typeof(p_input->'channel') is distinct from 'string' or jsonb_typeof(p_input->'enabled') is distinct from 'boolean'
  or jsonb_typeof(p_input->'expected_revision') is distinct from 'number' or p_input->>'expected_revision' !~ '^(0|[1-9][0-9]{0,14})$' then raise exception 'Invalid outreach preference' using errcode='22023'; end if;
  if (p_input->>'expected_revision')::bigint=0 then
   insert into public.ifund_campaign_outreach_preferences(owner_id,campaign_id,channel,enabled)
    values(v_owner,p_campaign_id,p_input->>'channel',(p_input->>'enabled')::boolean) on conflict do nothing returning * into v_pref;
  else
   update public.ifund_campaign_outreach_preferences p set enabled=(p_input->>'enabled')::boolean,revision=p.revision+1,updated_at=now()
    where p.owner_id=v_owner and p.campaign_id=p_campaign_id and p.channel=p_input->>'channel' and p.revision=(p_input->>'expected_revision')::bigint returning * into v_pref;
  end if;
  if not found then raise exception 'Preference changed; reload' using errcode='40001'; end if;
  v_result:=jsonb_build_object('channel',v_pref.channel,'enabled',v_pref.enabled,'revision',v_pref.revision,'external_action_authorized',false);
 end if;
 v_result:=v_result||jsonb_build_object('campaign_id',p_campaign_id,'request_id',p_request_id,'operation',p_operation);
 insert into public.ifund_campaign_manager_receipts(owner_id,request_id,campaign_id,operation,input_hash,result)
 values(v_owner,p_request_id,p_campaign_id,p_operation,v_hash,v_result);
 return v_result;
end $$;
revoke all on function public.ifund_campaign_manager_write(uuid,uuid,text,jsonb) from public,anon;
grant execute on function public.ifund_campaign_manager_write(uuid,uuid,text,jsonb) to authenticated;
-- Additive creation with a stable request receipt. Never replaces an
-- existing campaign, grant list, or opt-in. The source draft is private.
create or replace function public.ifund_campaign_manager_create(p_request_id uuid,p_input jsonb)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare
 v_owner uuid:=auth.uid(); v_hash bytea; v_prior public.ifund_campaign_manager_receipts;
 v_id uuid; v_result jsonb; v_name text; v_description text; v_goal bigint;
begin
 if v_owner is null or not coalesce(public.ifund_current_account_is_active(),false)
 or not coalesce(public.ifund_current_user_has_current_terms(),false)
 or not coalesce(ifund_private.verified_email_creator(),false)
 then raise exception 'Active verified campaign owner required' using errcode='42501'; end if;
 if p_request_id is null or p_input is null or jsonb_typeof(p_input)<>'object' or octet_length(p_input::text)>4096
 or exists(select 1 from jsonb_object_keys(p_input) k where k not in ('name','description','goal_cents','currency','audience','location','impact'))
 or jsonb_typeof(p_input->'name') is distinct from 'string' or jsonb_typeof(p_input->'description') is distinct from 'string'
 or jsonb_typeof(p_input->'goal_cents') is distinct from 'number' or p_input->>'goal_cents' !~ '^[1-9][0-9]{0,11}$'
 or p_input->>'currency' is distinct from 'USD'
 or exists(select 1 from jsonb_each(p_input) kv where key in ('audience','location','impact') and jsonb_typeof(value)<>'string')
 then raise exception 'Invalid campaign creation input' using errcode='22023'; end if;
 v_name:=btrim(p_input->>'name'); v_description:=btrim(p_input->>'description'); v_goal:=(p_input->>'goal_cents')::bigint;
 if char_length(v_name) not between 1 and 100 or char_length(v_description) not between 1 and 700 or v_goal>100000000000 then raise exception 'Invalid campaign details' using errcode='22023'; end if;
 v_hash:=sha256(convert_to(jsonb_build_array('campaign_create',p_input)::text,'UTF8'));
 perform pg_advisory_xact_lock(hashtextextended(v_owner::text||':'||p_request_id::text,0));
 select * into v_prior from public.ifund_campaign_manager_receipts where owner_id=v_owner and request_id=p_request_id;
 if found then
  if v_prior.input_hash<>v_hash or not exists(select 1 from public.ifund_campaigns c where c.id=v_prior.campaign_id and c.owner_id=v_owner) then raise exception 'Request ID reused or campaign unavailable' using errcode='22023'; end if;
  return v_prior.result;
 end if;
 insert into public.ifund_campaigns(owner_id,title,summary,story,category,goal_amount,status)
  values(v_owner,v_name,left(v_description,600),v_description,'other',v_goal::numeric/100,'draft') returning id into v_id;
 insert into public.ifund_campaign_mcp_brief(campaign_id,owner_id,description,audience,location,impact)
  values(v_id,v_owner,v_description,coalesce(btrim(p_input->>'audience'),''),coalesce(btrim(p_input->>'location'),''),coalesce(btrim(p_input->>'impact'),''));
 v_result:=jsonb_build_object('campaign_id',v_id,'request_id',p_request_id,'operation','campaign_create','status','draft','goal_cents',v_goal,'currency','USD');
 insert into public.ifund_campaign_manager_receipts(owner_id,request_id,campaign_id,operation,input_hash,result)
 values(v_owner,p_request_id,v_id,'campaign_create',v_hash,v_result);
 return v_result;
end $$;
revoke all on function public.ifund_campaign_manager_create(uuid,jsonb) from public,anon;
grant execute on function public.ifund_campaign_manager_create(uuid,jsonb) to authenticated;
-- Keep capability inventory distinct from authorization and execution receipts.
create table ifund_ops.agent_capability_catalog (
 role_id text not null, capability text not null, source_path text not null,
 state text not null check(state in ('source_declared','source_adapter','database_contract','planned','protected')),
 effect text not null check(effect in ('read','write','protected','unclassified')),
 requirement text not null, primary key(role_id,capability)
);
alter table ifund_ops.agent_capability_catalog enable row level security;
revoke all on ifund_ops.agent_capability_catalog from public,anon,authenticated;
insert into ifund_ops.agent_capability_catalog(role_id,capability,source_path,state,effect,requirement) values
('admin_builder_agent','managePlatformIncidents','worker/services/skills/manifest.json','source_declared','protected','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('admin_builder_agent','manageAdminBuilderWork','worker/services/skills/manifest.json','source_declared','protected','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('chief_of_staff','generateIntelligence','worker/services/skills/manifest.json','source_declared','write','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('chief_of_staff','sendCommunication','worker/services/skills/manifest.json','source_declared','protected','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('chief_of_staff','getWritingResearchBrief','worker/services/skills/manifest.json','source_declared','read','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('chief_of_staff','getAgentAccountContext','worker/services/skills/manifest.json','source_declared','read','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('chief_of_staff','manageAgentContentDraft','worker/services/skills/manifest.json','source_declared','write','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('chief_of_staff','routeAgentTask','worker/services/skills/manifest.json','source_declared','write','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('chief_of_staff','getVerifiedIFundIntegrationContext','worker/services/skills/manifest.json','source_declared','read','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('chief_of_staff','discoverConnectionMethods','worker/services/skills/manifest.json','source_declared','read','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('communications_agent','sendCommunication','worker/services/skills/manifest.json','source_declared','protected','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('communications_agent','getWritingResearchBrief','worker/services/skills/manifest.json','source_declared','read','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('communications_agent','getAgentAccountContext','worker/services/skills/manifest.json','source_declared','read','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('communications_agent','manageAgentContentDraft','worker/services/skills/manifest.json','source_declared','write','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('communications_agent','routeAgentTask','worker/services/skills/manifest.json','source_declared','write','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('connection_discovery_agent','listFundraisingProviderCapabilities','worker/services/skills/manifest.json','source_declared','read','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('connection_discovery_agent','getWritingResearchBrief','worker/services/skills/manifest.json','source_declared','read','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('connection_discovery_agent','getAgentAccountContext','worker/services/skills/manifest.json','source_declared','read','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('connection_discovery_agent','routeAgentTask','worker/services/skills/manifest.json','source_declared','write','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('finance_agent','getWritingResearchBrief','worker/services/skills/manifest.json','source_declared','read','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('finance_agent','getAgentAccountContext','worker/services/skills/manifest.json','source_declared','read','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('finance_agent','routeAgentTask','worker/services/skills/manifest.json','source_declared','write','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('growth_agent','getWritingResearchBrief','worker/services/skills/manifest.json','source_declared','read','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('growth_agent','getAgentAccountContext','worker/services/skills/manifest.json','source_declared','read','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('growth_agent','manageAgentContentDraft','worker/services/skills/manifest.json','source_declared','write','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('growth_agent','routeAgentTask','worker/services/skills/manifest.json','source_declared','write','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('managed_connection_agent','requestManagedConnectionAction','worker/services/skills/manifest.json','source_declared','protected','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('managed_connection_agent','listConnections','worker/services/skills/manifest.json','source_declared','read','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('managed_connection_agent','resolveConnectionStatus','worker/services/skills/manifest.json','source_declared','read','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('managed_connection_agent','getWritingResearchBrief','worker/services/skills/manifest.json','source_declared','read','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('managed_connection_agent','getAgentAccountContext','worker/services/skills/manifest.json','source_declared','read','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('managed_connection_agent','routeAgentTask','worker/services/skills/manifest.json','source_declared','write','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('managed_connection_agent','getVerifiedIFundIntegrationContext','worker/services/skills/manifest.json','source_declared','read','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('managed_connection_agent','discoverConnectionMethods','worker/services/skills/manifest.json','source_declared','read','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('outreach_agent','runBrowserConnection','worker/services/skills/manifest.json','source_declared','protected','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('outreach_agent','getStripeIntegrationAudit','worker/services/skills/manifest.json','source_declared','protected','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('outreach_agent','repairStripeWebhookEvents','worker/services/skills/manifest.json','source_declared','protected','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('outreach_agent','getWritingResearchBrief','worker/services/skills/manifest.json','source_declared','read','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('outreach_agent','getAgentAccountContext','worker/services/skills/manifest.json','source_declared','read','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('outreach_agent','manageAgentContentDraft','worker/services/skills/manifest.json','source_declared','write','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('outreach_agent','routeAgentTask','worker/services/skills/manifest.json','source_declared','write','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('story_agent','getWritingResearchBrief','worker/services/skills/manifest.json','source_declared','read','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('story_agent','getAgentAccountContext','worker/services/skills/manifest.json','source_declared','read','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('story_agent','manageAgentContentDraft','worker/services/skills/manifest.json','source_declared','write','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('story_agent','routeAgentTask','worker/services/skills/manifest.json','source_declared','write','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('strategy_agent','generateIntelligence','worker/services/skills/manifest.json','source_declared','write','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('strategy_agent','getWritingResearchBrief','worker/services/skills/manifest.json','source_declared','read','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('strategy_agent','getAgentAccountContext','worker/services/skills/manifest.json','source_declared','read','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('strategy_agent','manageAgentContentDraft','worker/services/skills/manifest.json','source_declared','write','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('strategy_agent','routeAgentTask','worker/services/skills/manifest.json','source_declared','write','Verify current role, owner, consent, implementation, cost and receipts; source declaration grants no access.'),
('nexus','boundary','worker/agents/agentActions.js','source_declared','protected','Use verified member API and current operation-specific authority; source presence is not a runtime receipt.'),
('nexus','create_campaign','worker/agents/agentActions.js','source_declared','write','Use verified member API and current operation-specific authority; source presence is not a runtime receipt.'),
('nexus','create_owner_task','worker/agents/agentActions.js','source_declared','write','Use verified member API and current operation-specific authority; source presence is not a runtime receipt.'),
('nexus','create_social_post','worker/agents/agentActions.js','source_declared','protected','Use verified member API and current operation-specific authority; source presence is not a runtime receipt.'),
('nexus','delete_draft_campaign','worker/agents/agentActions.js','source_declared','protected','Use verified member API and current operation-specific authority; source presence is not a runtime receipt.'),
('nexus','list_campaigns','worker/agents/agentActions.js','source_declared','read','Use verified member API and current operation-specific authority; source presence is not a runtime receipt.'),
('nexus','negated_action','worker/agents/agentActions.js','source_declared','protected','Use verified member API and current operation-specific authority; source presence is not a runtime receipt.'),
('nexus','queue_external_publish','worker/agents/agentActions.js','source_declared','protected','Use verified member API and current operation-specific authority; source presence is not a runtime receipt.'),
('nexus','save_application_draft','worker/agents/agentActions.js','source_declared','write','Use verified member API and current operation-specific authority; source presence is not a runtime receipt.'),
('nexus','save_budget_draft','worker/agents/agentActions.js','source_declared','write','Use verified member API and current operation-specific authority; source presence is not a runtime receipt.'),
('nexus','save_document_draft','worker/agents/agentActions.js','source_declared','write','Use verified member API and current operation-specific authority; source presence is not a runtime receipt.'),
('nexus','save_media_brief','worker/agents/agentActions.js','source_declared','write','Use verified member API and current operation-specific authority; source presence is not a runtime receipt.'),
('nexus','save_message_draft','worker/agents/agentActions.js','source_declared','write','Use verified member API and current operation-specific authority; source presence is not a runtime receipt.'),
('nexus','set_campaign_status','worker/agents/agentActions.js','source_declared','protected','Use verified member API and current operation-specific authority; source presence is not a runtime receipt.'),
('nexus','update_campaign','worker/agents/agentActions.js','source_declared','write','Use verified member API and current operation-specific authority; source presence is not a runtime receipt.'),
('nexus','update_profile','worker/agents/agentActions.js','source_declared','write','Use verified member API and current operation-specific authority; source presence is not a runtime receipt.'),
('nexus','write_story','worker/agents/agentActions.js','source_declared','write','Use verified member API and current operation-specific authority; source presence is not a runtime receipt.'),
('chief_of_staff','campaign_create','worker/services/campaign-manager.mjs','database_contract','write','Authenticated owner-scoped MCP host still required. Reported funding and grant status are not provider verification; preference is not authority to send.'),
('chief_of_staff','campaign_status','worker/services/campaign-manager.mjs','source_adapter','read','Authenticated owner-scoped MCP host still required. Reported funding and grant status are not provider verification; preference is not authority to send.'),
('chief_of_staff','campaign_record_funding','worker/services/campaign-manager.mjs','database_contract','write','Authenticated owner-scoped MCP host still required. Reported funding and grant status are not provider verification; preference is not authority to send.'),
('chief_of_staff','campaign_add_grant','worker/services/campaign-manager.mjs','database_contract','write','Authenticated owner-scoped MCP host still required. Reported funding and grant status are not provider verification; preference is not authority to send.'),
('chief_of_staff','campaign_update_grant','worker/services/campaign-manager.mjs','database_contract','write','Authenticated owner-scoped MCP host still required. Reported funding and grant status are not provider verification; preference is not authority to send.'),
('chief_of_staff','campaign_list_grants','worker/services/campaign-manager.mjs','database_contract','read','Authenticated owner-scoped MCP host still required. Reported funding and grant status are not provider verification; preference is not authority to send.'),
('chief_of_staff','campaign_story_draft','worker/services/campaign-manager.mjs','source_adapter','read','Authenticated owner-scoped MCP host still required. Reported funding and grant status are not provider verification; preference is not authority to send.'),
('chief_of_staff','campaign_recommendations','worker/services/campaign-manager.mjs','source_adapter','read','Authenticated owner-scoped MCP host still required. Reported funding and grant status are not provider verification; preference is not authority to send.'),
('chief_of_staff','campaign_implementation_plan','worker/services/campaign-manager.mjs','source_adapter','read','Authenticated owner-scoped MCP host still required. Reported funding and grant status are not provider verification; preference is not authority to send.'),
('chief_of_staff','campaign_funding_search_queries','worker/services/campaign-manager.mjs','source_adapter','read','Authenticated owner-scoped MCP host still required. Reported funding and grant status are not provider verification; preference is not authority to send.'),
('chief_of_staff','campaign_promo_draft','worker/services/campaign-manager.mjs','source_adapter','read','Authenticated owner-scoped MCP host still required. Reported funding and grant status are not provider verification; preference is not authority to send.'),
('chief_of_staff','campaign_outreach_opt_in','worker/services/campaign-manager.mjs','database_contract','write','Authenticated owner-scoped MCP host still required. Reported funding and grant status are not provider verification; preference is not authority to send.');
insert into ifund_ops.agent_capability_catalog(role_id,capability,source_path,state,effect,requirement) values
('strategy_agent','campaign_add_grant','worker/services/campaign-manager.mjs','database_contract','write','Current owner permission, verified adapter, eligible role and a database receipt are required. No provider effects.'),
('connection_discovery_agent','campaign_add_grant','worker/services/campaign-manager.mjs','database_contract','write','Current owner permission, verified adapter, eligible role and a database receipt are required. No provider effects.'),
('finance_agent','campaign_add_grant','worker/services/campaign-manager.mjs','database_contract','write','Current owner permission, verified adapter, eligible role and a database receipt are required. No provider effects.'),
('strategy_agent','campaign_update_grant','worker/services/campaign-manager.mjs','database_contract','write','Current owner permission, verified adapter, eligible role and a database receipt are required. No provider effects.'),
('connection_discovery_agent','campaign_update_grant','worker/services/campaign-manager.mjs','database_contract','write','Current owner permission, verified adapter, eligible role and a database receipt are required. No provider effects.'),
('finance_agent','campaign_update_grant','worker/services/campaign-manager.mjs','database_contract','write','Current owner permission, verified adapter, eligible role and a database receipt are required. No provider effects.'),
('strategy_agent','campaign_list_grants','worker/services/campaign-manager.mjs','database_contract','read','Current owner permission, verified adapter, eligible role and a database receipt are required. No provider effects.'),
('connection_discovery_agent','campaign_list_grants','worker/services/campaign-manager.mjs','database_contract','read','Current owner permission, verified adapter, eligible role and a database receipt are required. No provider effects.'),
('finance_agent','campaign_list_grants','worker/services/campaign-manager.mjs','database_contract','read','Current owner permission, verified adapter, eligible role and a database receipt are required. No provider effects.'),
('finance_agent','campaign_record_funding','worker/services/campaign-manager.mjs','database_contract','write','Current owner permission, verified adapter, eligible role and a database receipt are required. No provider effects.'),
('outreach_agent','campaign_outreach_opt_in','worker/services/campaign-manager.mjs','database_contract','write','Current owner permission, verified adapter, eligible role and a database receipt are required. No provider effects.'),
('communications_agent','campaign_outreach_opt_in','worker/services/campaign-manager.mjs','database_contract','write','Current owner permission, verified adapter, eligible role and a database receipt are required. No provider effects.'),
('executive_agent','campaign.create_draft','worker/executiveAgentActions.js','source_declared','protected','Current executive credential with matching action scope; subject account and receipt must be verified.'),
('executive_agent','campaign.update_draft','worker/executiveAgentActions.js','source_declared','protected','Current executive credential with matching action scope; subject account and receipt must be verified.'),
('executive_agent','social.draft','worker/executiveAgentActions.js','source_declared','protected','Current executive credential with matching action scope; subject account and receipt must be verified.'),
('executive_agent','social.post','worker/executiveAgentActions.js','source_declared','protected','Current executive credential with matching action scope; subject account and receipt must be verified.'),
('admin_builder_agent','code_change','worker/adminBuilder.js','source_declared','protected','Super-admin protected builder task; queue entry alone does not prove code execution or deployment.'),
('admin_builder_agent','bug_fix','worker/adminBuilder.js','source_declared','protected','Super-admin protected builder task; queue entry alone does not prove code execution or deployment.'),
('admin_builder_agent','feature','worker/adminBuilder.js','source_declared','protected','Super-admin protected builder task; queue entry alone does not prove code execution or deployment.'),
('admin_builder_agent','audit','worker/adminBuilder.js','source_declared','protected','Super-admin protected builder task; queue entry alone does not prove code execution or deployment.'),
('admin_builder_agent','deploy_request','worker/adminBuilder.js','source_declared','protected','Super-admin protected builder task; queue entry alone does not prove code execution or deployment.'),
('admin_builder_agent','content','worker/adminBuilder.js','source_declared','protected','Super-admin protected builder task; queue entry alone does not prove code execution or deployment.'),
('admin_builder_agent','other','worker/adminBuilder.js','source_declared','protected','Super-admin protected builder task; queue entry alone does not prove code execution or deployment.'),
('admin_builder_agent','claim','worker/adminBuilder.js','source_declared','protected','Super-admin protected builder task; queue entry alone does not prove code execution or deployment.'),
('admin_builder_agent','complete','worker/adminBuilder.js','source_declared','protected','Super-admin protected builder task; queue entry alone does not prove code execution or deployment.'),
('admin_builder_agent','fail','worker/adminBuilder.js','source_declared','protected','Super-admin protected builder task; queue entry alone does not prove code execution or deployment.'),
('admin_builder_agent','readPlatformIncidents','worker/adminBuilder.js','planned','read','Protected verified builder execution only; no arbitrary member code execution, secrets or deployment access.'),
('admin_builder_agent','readAdminBuilderWork','worker/adminBuilder.js','planned','read','Protected verified builder execution only; no arbitrary member code execution, secrets or deployment access.'),
('admin_builder_agent','execute_code','worker/adminBuilder.js','planned','protected','Protected verified builder execution only; no arbitrary member code execution, secrets or deployment access.'),
('admin_builder_agent','run_command','worker/adminBuilder.js','planned','protected','Protected verified builder execution only; no arbitrary member code execution, secrets or deployment access.'),
('admin_builder_agent','deploy_production','worker/adminBuilder.js','planned','protected','Protected verified builder execution only; no arbitrary member code execution, secrets or deployment access.');
commit;
