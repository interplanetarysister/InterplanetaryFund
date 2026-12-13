-- Weekly agent training: reconcile repo migrations with the live database.
-- The optimized/peer training control plane was deployed directly to production
-- on 2026-11-23 and never landed in repo migrations. This migration records the
-- live definitions verbatim (tables, constraints, SECURITY DEFINER RPCs) so a
-- fresh database can reproduce production. It is additive and idempotent:
-- create table if not exists + create or replace function. Applying it to the
-- live database is a no-op except enabling RLS on the reconciled tables
-- (no policies: anon/authenticated denied, service_role and the SECURITY
-- DEFINER RPCs unaffected), matching the rest of the ifund_training schema.
--
-- Correction 2026-12-13: as first written, this file created
-- ifund_training.optimized_team_briefings as a table and ran ALTER TABLE ...
-- ENABLE ROW LEVEL SECURITY on it. In production that object is a VIEW
-- (security_invoker = true), so the ALTER fails with 42809. The variant
-- applied live on 2026-12-13 omitted only that ALTER (ledger version
-- 20261213220000 records the applied variant); the view already existed live
-- with service_role SELECT. This file now creates the view with its exact
-- live definition so a fresh database reproduces production.

create table if not exists ifund_training.research_briefs (
  agent_id text not null,
  research_criteria text not null,
  interpretation_mandate text not null,
  shared_growth_mandate text default 'Analyze what users truly need, why they would choose iFund, which friction prevents adoption, and how to communicate real benefits through ethically persuasive, verifiable marketing. No fabricated endorsement, fake scarcity, manipulative emotional pressure, or personal vulnerability targeting.'::text not null,
  interpretation_delay interval default '24:00:00'::interval not null,
  version integer default 1 not null,
  updated_at timestamp with time zone default now() not null,
  constraint research_briefs_pkey PRIMARY KEY (agent_id),
  constraint valid_interpretation_delay CHECK (((interpretation_delay >= '01:00:00'::interval) AND (interpretation_delay <= '14 days'::interval)))
);
alter table ifund_training.research_briefs enable row level security;

create table if not exists ifund_training.optimized_cycles (
  id uuid default gen_random_uuid() not null,
  week_key date not null,
  state text default 'research'::text not null,
  source text default 'scheduled'::text not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  completed_at timestamp with time zone,
  constraint optimized_cycles_pkey PRIMARY KEY (id),
  constraint optimized_cycles_state_check CHECK ((state = ANY (ARRAY['research'::text, 'individual_review'::text, 'collective_review'::text, 'planning'::text, 'review_required'::text, 'complete'::text, 'blocked'::text]))),
  constraint optimized_cycles_week_key_key UNIQUE (week_key)
);
alter table ifund_training.optimized_cycles enable row level security;

create table if not exists ifund_training.peer_sessions (
  id uuid default gen_random_uuid() not null,
  status text default 'queued'::text not null,
  trigger_source text default 'owner_requested'::text not null,
  paid_requests_allowed boolean default false not null,
  budget_usd numeric default 0 not null,
  started_at timestamp with time zone default now() not null,
  finished_at timestamp with time zone,
  total_assignments integer default 0 not null,
  completed_assignments integer default 0 not null,
  notes text,
  constraint peer_session_status_check CHECK ((status = ANY (ARRAY['queued'::text, 'running'::text, 'awaiting_authorized_provider'::text, 'awaiting_independent_review'::text, 'complete'::text, 'failed'::text, 'superseded'::text]))),
  constraint peer_sessions_pkey PRIMARY KEY (id)
);
alter table ifund_training.peer_sessions enable row level security;

create table if not exists ifund_training.interpretations (
  candidate_id uuid not null,
  agent_id text not null,
  state text default 'reflection_period'::text not null,
  not_before timestamp with time zone not null,
  evidence_assessment jsonb default '{}'::jsonb not null,
  creator_benefit jsonb default '{}'::jsonb not null,
  platform_growth_hypothesis jsonb default '{}'::jsonb not null,
  ethical_risks jsonb default '{}'::jsonb not null,
  measurement_plan jsonb default '{}'::jsonb not null,
  independent_review_verified boolean default false not null,
  completed_at timestamp with time zone,
  updated_at timestamp with time zone default now() not null,
  constraint interpretation_state_check CHECK ((state = ANY (ARRAY['reflection_period'::text, 'ready_for_interpretation'::text, 'draft_interpretation'::text, 'awaiting_independent_review'::text, 'approved'::text, 'rejected'::text]))),
  constraint interpretations_candidate_id_fkey FOREIGN KEY (candidate_id) REFERENCES ifund_training.candidates(id) ON DELETE CASCADE,
  constraint interpretations_pkey PRIMARY KEY (candidate_id)
);
alter table ifund_training.interpretations enable row level security;

create table if not exists ifund_training.team_syntheses (
  candidate_id uuid not null,
  originating_agent text not null,
  status text default 'awaiting_peer_discussion'::text not null,
  evidence_quality jsonb default '{}'::jsonb not null,
  shared_team_lessons jsonb default '[]'::jsonb not null,
  own_role_application jsonb default '{}'::jsonb not null,
  user_experience_application jsonb default '{}'::jsonb not null,
  trustworthy_marketing_application jsonb default '{}'::jsonb not null,
  conflicting_views jsonb default '[]'::jsonb not null,
  risks jsonb default '[]'::jsonb not null,
  proposed_experiments jsonb default '[]'::jsonb not null,
  reviewed_at timestamp with time zone,
  created_at timestamp with time zone default now() not null,
  constraint team_syntheses_candidate_id_fkey FOREIGN KEY (candidate_id) REFERENCES ifund_training.candidates(id) ON DELETE CASCADE,
  constraint team_syntheses_pkey PRIMARY KEY (candidate_id),
  constraint team_syntheses_status CHECK ((status = ANY (ARRAY['awaiting_peer_discussion'::text, 'ready_for_synthesis'::text, 'draft'::text, 'independent_review_required'::text, 'approved'::text, 'rejected'::text])))
);
alter table ifund_training.team_syntheses enable row level security;

create table if not exists ifund_training.peer_discussions (
  id uuid default gen_random_uuid() not null,
  candidate_id uuid not null,
  source_agent text not null,
  reviewer_agent text not null,
  state text default 'queued'::text not null,
  research_question text not null,
  review_payload jsonb default '{}'::jsonb not null,
  reviewer_analysis jsonb,
  response_source text,
  created_at timestamp with time zone default now() not null,
  responded_at timestamp with time zone,
  attempts integer default 0 not null,
  lease_until timestamp with time zone,
  last_error text,
  constraint peer_discussion_distinct_agents CHECK ((source_agent <> reviewer_agent)),
  constraint peer_discussion_state CHECK ((state = ANY (ARRAY['queued'::text, 'completed'::text, 'blocked'::text, 'rejected'::text]))),
  constraint peer_discussions_candidate_id_fkey FOREIGN KEY (candidate_id) REFERENCES ifund_training.candidates(id) ON DELETE CASCADE,
  constraint peer_discussions_candidate_id_reviewer_agent_key UNIQUE (candidate_id, reviewer_agent),
  constraint peer_discussions_pkey PRIMARY KEY (id)
);
alter table ifund_training.peer_discussions enable row level security;

create table if not exists ifund_training.peer_briefings (
  discussion_id uuid not null,
  candidate_id uuid not null,
  reviewer_agent text not null,
  packet jsonb not null,
  status text default 'prepared'::text not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  constraint peer_briefings_candidate_id_fkey FOREIGN KEY (candidate_id) REFERENCES ifund_training.candidates(id) ON DELETE CASCADE,
  constraint peer_briefings_discussion_id_fkey FOREIGN KEY (discussion_id) REFERENCES ifund_training.peer_discussions(id) ON DELETE CASCADE,
  constraint peer_briefings_pkey PRIMARY KEY (discussion_id),
  constraint peer_briefings_status_check CHECK ((status = ANY (ARRAY['prepared'::text, 'consumed'::text, 'invalidated'::text])))
);
alter table ifund_training.peer_briefings enable row level security;

create table if not exists ifund_training.peer_session_assignments (
  session_id uuid not null,
  discussion_id uuid not null,
  constraint peer_session_assignments_discussion_id_fkey FOREIGN KEY (discussion_id) REFERENCES ifund_training.peer_discussions(id) ON DELETE CASCADE,
  constraint peer_session_assignments_pkey PRIMARY KEY (session_id, discussion_id),
  constraint peer_session_assignments_session_id_fkey FOREIGN KEY (session_id) REFERENCES ifund_training.peer_sessions(id) ON DELETE CASCADE
);
alter table ifund_training.peer_session_assignments enable row level security;

create table if not exists ifund_training.optimized_agents (
  cycle_id uuid not null,
  agent_id text not null,
  research_status text default 'queued'::text not null,
  research jsonb,
  individual_review_status text default 'queued'::text not null,
  individual_review jsonb,
  next_plan_status text default 'queued'::text not null,
  next_plan jsonb,
  attempts integer default 0 not null,
  lease_until timestamp with time zone,
  updated_at timestamp with time zone default now() not null,
  constraint optimized_agents_agent_id_fkey FOREIGN KEY (agent_id) REFERENCES ifund_training.research_briefs(agent_id),
  constraint optimized_agents_cycle_id_fkey FOREIGN KEY (cycle_id) REFERENCES ifund_training.optimized_cycles(id) ON DELETE CASCADE,
  constraint optimized_agents_individual_review_status_check CHECK ((individual_review_status = ANY (ARRAY['queued'::text, 'running'::text, 'completed'::text, 'failed'::text]))),
  constraint optimized_agents_next_plan_status_check CHECK ((next_plan_status = ANY (ARRAY['queued'::text, 'running'::text, 'completed'::text, 'failed'::text]))),
  constraint optimized_agents_pkey PRIMARY KEY (cycle_id, agent_id),
  constraint optimized_agents_research_status_check CHECK ((research_status = ANY (ARRAY['queued'::text, 'completed'::text, 'failed'::text])))
);
alter table ifund_training.optimized_agents enable row level security;

create table if not exists ifund_training.optimized_collective (
  cycle_id uuid not null,
  status text default 'queued'::text not null,
  review jsonb,
  attempts integer default 0 not null,
  lease_until timestamp with time zone,
  updated_at timestamp with time zone default now() not null,
  constraint optimized_collective_cycle_id_fkey FOREIGN KEY (cycle_id) REFERENCES ifund_training.optimized_cycles(id) ON DELETE CASCADE,
  constraint optimized_collective_pkey PRIMARY KEY (cycle_id),
  constraint optimized_collective_status_check CHECK ((status = ANY (ARRAY['queued'::text, 'running'::text, 'completed'::text, 'failed'::text])))
);
alter table ifund_training.optimized_collective enable row level security;

create table if not exists ifund_training.optimized_plan_handoffs (
  id uuid default gen_random_uuid() not null,
  cycle_id uuid not null,
  agent_id text not null,
  next_week_key date not null,
  plan jsonb not null,
  state text default 'queued'::text not null,
  attempts integer default 0 not null,
  lease_until timestamp with time zone,
  last_error text,
  created_at timestamp with time zone default now() not null,
  delivered_at timestamp with time zone,
  constraint optimized_plan_handoffs_agent_id_fkey FOREIGN KEY (agent_id) REFERENCES ifund_training.research_briefs(agent_id),
  constraint optimized_plan_handoffs_cycle_id_agent_id_key UNIQUE (cycle_id, agent_id),
  constraint optimized_plan_handoffs_cycle_id_fkey FOREIGN KEY (cycle_id) REFERENCES ifund_training.optimized_cycles(id) ON DELETE CASCADE,
  constraint optimized_plan_handoffs_pkey PRIMARY KEY (id),
  constraint optimized_plan_handoffs_state_check CHECK ((state = ANY (ARRAY['queued'::text, 'sending'::text, 'delivered'::text, 'failed'::text])))
);
alter table ifund_training.optimized_plan_handoffs enable row level security;

create table if not exists ifund_training.optimized_stage_audit (
  id bigint not null,
  cycle_id uuid,
  agent_id text,
  stage text not null,
  outcome text not null,
  details jsonb default '{}'::jsonb not null,
  created_at timestamp with time zone default now() not null,
  constraint optimized_stage_audit_cycle_id_fkey FOREIGN KEY (cycle_id) REFERENCES ifund_training.optimized_cycles(id) ON DELETE CASCADE,
  constraint optimized_stage_audit_pkey PRIMARY KEY (id)
);
alter table ifund_training.optimized_stage_audit enable row level security;

-- optimized_team_briefings is a VIEW in production (security_invoker), not a
-- table: it projects completed individual reviews from optimized_agents.
-- Definition below is the exact live pg_get_viewdef output.
create or replace view ifund_training.optimized_team_briefings
  with (security_invoker = true) as
 SELECT cycle_id,
    agent_id,
    COALESCE(individual_review -> 'own_lessons'::text, '[]'::jsonb) AS own_lessons,
    COALESCE(individual_review -> 'cross_agent_discoveries'::text, '[]'::jsonb) AS cross_agent_discoveries
   FROM ifund_training.optimized_agents a
  WHERE individual_review_status = 'completed'::text;
grant select on ifund_training.optimized_team_briefings to service_role;

CREATE OR REPLACE FUNCTION public.ifund_training_advance_interpretations()
 RETURNS integer
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select ifund_training.advance_interpretations();
$function$
;

CREATE OR REPLACE FUNCTION public.ifund_training_optimized_claim()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c record; a record; team record; stage text; info jsonb;
begin
 select * into c from ifund_training.optimized_cycles
 where state in ('individual_review','collective_review','planning') order by created_at limit 1 for update skip locked;
 if c.id is null then return null; end if;
 if c.state='individual_review' then
  update ifund_training.optimized_agents
  set individual_review_status='queued',lease_until=null
  where cycle_id=c.id and individual_review_status='running' and lease_until<now() and attempts<2;
  select * into a from ifund_training.optimized_agents where cycle_id=c.id
   and individual_review_status='queued' and attempts<2
   order by agent_id for update skip locked limit 1;
  if a.agent_id is null then
    if (select count(*) from ifund_training.optimized_agents where cycle_id=c.id and individual_review_status='completed')=9
    then update ifund_training.optimized_cycles set state='collective_review',updated_at=now() where id=c.id; end if;
    return null;
  end if;
  update ifund_training.optimized_agents set individual_review_status='running',attempts=attempts+1,lease_until=now()+interval '3 minutes'
  where cycle_id=c.id and agent_id=a.agent_id;
  select jsonb_build_object('stage','individual_review','cycle_id',c.id,'agent_id',a.agent_id,'role',b.research_criteria,
  'interpretation_mandate',b.interpretation_mandate,'shared_growth',b.shared_growth_mandate,'research',a.research)
  into info from ifund_training.research_briefs b where b.agent_id=a.agent_id;
  return info;
 elsif c.state='collective_review' then
  update ifund_training.optimized_collective set status='queued',lease_until=null
  where cycle_id=c.id and status='running' and lease_until<now() and attempts<2;
  select * into team from ifund_training.optimized_collective where cycle_id=c.id for update;
  if team.status<>'queued' or team.attempts>=2 then return null; end if;
  update ifund_training.optimized_collective set status='running',attempts=attempts+1,lease_until=now()+interval '3 minutes' where cycle_id=c.id;
  return jsonb_build_object('stage','collective_review','cycle_id',c.id,'agent_id','nexus',
  'nine_agent_reviews',(select jsonb_agg(jsonb_build_object('agent_id',agent_id,'own_lessons',coalesce(individual_review->'own_lessons','[]'::jsonb),'cross_agent_discoveries',coalesce(individual_review->'cross_agent_discoveries','[]'::jsonb)) order by agent_id) from ifund_training.optimized_agents where cycle_id=c.id));
 elsif c.state='planning' then
  update ifund_training.optimized_agents set next_plan_status='queued',lease_until=null
  where cycle_id=c.id and next_plan_status='running' and lease_until<now() and attempts<4;
  select * into a from ifund_training.optimized_agents where cycle_id=c.id
  and next_plan_status='queued' and attempts<4 order by agent_id for update skip locked limit 1;
  if a.agent_id is null then return null; end if;
  update ifund_training.optimized_agents set next_plan_status='running',attempts=attempts+1,lease_until=now()+interval '3 minutes'
  where cycle_id=c.id and agent_id=a.agent_id;
  select jsonb_build_object('stage','next_week_plan','cycle_id',c.id,'agent_id',a.agent_id,
  'role',b.research_criteria,'interpretation_mandate',b.interpretation_mandate,
  'individual_review',a.individual_review,
  'collective_review',(select review from ifund_training.optimized_collective where cycle_id=c.id))
  into info from ifund_training.research_briefs b where b.agent_id=a.agent_id;
  return info;
 end if;
 return null;
end $function$
;

CREATE OR REPLACE FUNCTION public.ifund_training_optimized_finish(p_cycle_id uuid, p_stage text, p_agent_id text, p_result jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare changed int; cnt int; valid boolean;
begin
 if jsonb_typeof(p_result)<>'object' or length(p_result::text)>18000 then raise exception 'Invalid review payload'; end if;
 if p_stage='individual_review' then
  valid := p_result ?& array['findings','evidence_caveats','role_application','user_value','growth_ideas','improvements','next_topics'];
  if not coalesce(valid,false) then raise exception 'Incomplete individual review'; end if;
  update ifund_training.optimized_agents set individual_review=p_result,individual_review_status='completed',lease_until=null,updated_at=now()
  where cycle_id=p_cycle_id and agent_id=p_agent_id and individual_review_status='running' and lease_until>now();
  get diagnostics changed=row_count;
  if changed=1 then
   select count(*) into cnt from ifund_training.optimized_agents where cycle_id=p_cycle_id and individual_review_status='completed';
   if cnt=9 then update ifund_training.optimized_cycles set state='collective_review',updated_at=now() where id=p_cycle_id and state='individual_review'; end if;
  end if;
 elsif p_stage='collective_review' then
  valid := p_result ?& array['shared_lessons','cross_agent_opportunities','conflicts','product_quality','marketing','evidence_gaps','success_metrics'];
  if not coalesce(valid,false) then raise exception 'Incomplete collective review'; end if;
  update ifund_training.optimized_collective set review=p_result,status='completed',lease_until=null,updated_at=now()
  where cycle_id=p_cycle_id and status='running' and lease_until>now();
  get diagnostics changed=row_count;
  if changed=1 then update ifund_training.optimized_cycles set state='planning',updated_at=now() where id=p_cycle_id and state='collective_review'; end if;
 elsif p_stage='next_week_plan' then
  valid := p_result ?& array['purpose','learned_lessons','new_topics','improvement_experiments','success_measures','collaboration'];
  if not coalesce(valid,false) then raise exception 'Incomplete next week plan'; end if;
  update ifund_training.optimized_agents set next_plan=p_result,next_plan_status='completed',lease_until=null,updated_at=now()
  where cycle_id=p_cycle_id and agent_id=p_agent_id and next_plan_status='running' and lease_until>now();
  get diagnostics changed=row_count;
  if changed=1 then
   select count(*) into cnt from ifund_training.optimized_agents where cycle_id=p_cycle_id and next_plan_status='completed';
   if cnt=9 then update ifund_training.optimized_cycles set state='review_required',updated_at=now(),completed_at=now() where id=p_cycle_id and state='planning'; end if;
  end if;
 else raise exception 'Unrecognized stage'; end if;
 if changed=1 then
 insert into ifund_training.optimized_stage_audit(cycle_id,agent_id,stage,outcome)
 values(p_cycle_id,p_agent_id,p_stage,'completed');
 end if;
 return jsonb_build_object('saved',changed=1,'stage',p_stage,'cycle_id',p_cycle_id);
end $function$
;

CREATE OR REPLACE FUNCTION public.ifund_training_optimized_plan_claim()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r record;
begin
 update ifund_training.optimized_plan_handoffs set state='queued',lease_until=null
 where state='sending' and lease_until<now() and attempts<5;
 update ifund_training.optimized_plan_handoffs set state='failed',lease_until=null,last_error='Delivery retries exhausted'
 where state='sending' and lease_until<now() and attempts>=5;
 select * into r from ifund_training.optimized_plan_handoffs
 where state='queued' and attempts<5 order by created_at,agent_id
 for update skip locked limit 1;
 if r.id is null then return null; end if;
 update ifund_training.optimized_plan_handoffs set state='sending',attempts=attempts+1,lease_until=now()+interval '2 minutes' where id=r.id;
 return jsonb_build_object('id',r.id,'agent_id',r.agent_id,'week_key',to_char(r.next_week_key,'YYYY-MM-DD'),'plan',r.plan);
end $function$
;

CREATE OR REPLACE FUNCTION public.ifund_training_optimized_plan_finish(p_id uuid, p_delivered boolean, p_error text DEFAULT NULL::text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare n int;
begin
 update ifund_training.optimized_plan_handoffs set
 state=case when p_delivered then 'delivered' when attempts>=5 then 'failed' else 'queued' end,
 lease_until=null,last_error=case when p_delivered then null else left(coalesce(p_error,'Delivery failed'),240) end,
 delivered_at=case when p_delivered then now() else null end
 where id=p_id and state='sending' and lease_until>now();
 get diagnostics n=row_count;
 return n=1;
end $function$
;

CREATE OR REPLACE FUNCTION public.ifund_training_optimized_release(p_cycle_id uuid, p_stage text, p_agent_id text, p_reason text DEFAULT 'model_failed'::text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare n int;
begin
 if p_stage='individual_review' then
 update ifund_training.optimized_agents set individual_review_status=case when attempts>=2 then 'failed' else 'queued' end,lease_until=null
 where cycle_id=p_cycle_id and agent_id=p_agent_id and individual_review_status='running';
 elsif p_stage='collective_review' then
 update ifund_training.optimized_collective set status=case when attempts>=2 then 'failed' else 'queued' end,lease_until=null where cycle_id=p_cycle_id and status='running';
 elsif p_stage='next_week_plan' then
 update ifund_training.optimized_agents set next_plan_status=case when attempts>=4 then 'failed' else 'queued' end,lease_until=null
 where cycle_id=p_cycle_id and agent_id=p_agent_id and next_plan_status='running';
 else return false; end if;
 get diagnostics n=row_count;
 if n>0 then insert into ifund_training.optimized_stage_audit(cycle_id,agent_id,stage,outcome,details)
 values(p_cycle_id,p_agent_id,p_stage,'deferred',jsonb_build_object('reason',left(p_reason,150))); end if;
 return n>0;
end $function$
;

CREATE OR REPLACE FUNCTION public.ifund_training_optimized_start(p_source text DEFAULT 'scheduled'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare cid uuid; wk date;
begin
 wk := (date_trunc('week',now() at time zone 'UTC')::date+6);
 insert into ifund_training.optimized_cycles(week_key,source) values(wk,left(coalesce(p_source,'scheduled'),50))
 on conflict(week_key) do update set updated_at=now()
 returning id into cid;
 insert into ifund_training.optimized_agents(cycle_id,agent_id)
 select cid,agent_id from ifund_training.research_briefs on conflict do nothing;
 insert into ifund_training.optimized_collective(cycle_id) values(cid) on conflict do nothing;
 return jsonb_build_object('cycle_id',cid,'week_key',wk,'agents',9,'model','9 research + 9 individual reviews + 1 collective review + 9 next plans');
end $function$
;

CREATE OR REPLACE FUNCTION public.ifund_training_optimized_sync()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare cid uuid; completed int; st text; wk date;
begin
 select id,week_key into cid,wk from ifund_training.optimized_cycles order by created_at desc limit 1;
 if cid is null then return jsonb_build_object('status','no_cycle'); end if;
 update ifund_training.optimized_agents a set
 research_status='completed',
 research=jsonb_build_object(
  'source',j.research->>'source','summary',coalesce(j.research->>'summary',''),
  'sources',coalesce(j.research->'sources','[]'::jsonb),
  'source_evidence',coalesce(j.research->'source_evidence','[]'::jsonb),
  'candidates',coalesce((select jsonb_agg(jsonb_build_object('title',c.title,'instruction',c.instruction,'sources',c.sources,'status',c.status) order by c.title) from ifund_training.candidates c where c.job_id=j.id),'[]'::jsonb),
  'source_job_id',j.id),
 updated_at=now()
 from ifund_training.jobs j join ifund_training.runs r on r.id=j.run_id
 where a.cycle_id=cid and a.agent_id=j.agent_id and r.week_key=wk
 and j.state='completed' and a.research_status='queued';
 select count(*) into completed from ifund_training.optimized_agents where cycle_id=cid and research_status='completed';
 update ifund_training.optimized_cycles set state=case when completed=9 then 'individual_review' else 'research' end,updated_at=now()
 where id=cid and state='research';
 return jsonb_build_object('cycle_id',cid,'research_complete',completed,'week_key',to_char(wk,'YYYY-MM-DD'));
end $function$
;

CREATE OR REPLACE FUNCTION public.ifund_training_peer_claim()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v record; v_result jsonb;
begin
 update ifund_training.peer_discussions
 set state='queued',lease_until=null
 where state='blocked' and lease_until<now() and attempts<3;
 update ifund_training.peer_discussions
 set state='rejected',last_error='Lease exhausted after three attempts',lease_until=null
 where state='blocked' and lease_until<now() and attempts>=3;
 select d.* into v from ifund_training.peer_discussions d
 join ifund_training.interpretations i on i.candidate_id=d.candidate_id
 join ifund_training.peer_briefings b on b.discussion_id=d.id and b.status='prepared'
 where d.state='queued' and i.state='reflection_period'
 order by d.created_at,d.reviewer_agent for update of d skip locked limit 1;
 if v.id is null then return null; end if;
 update ifund_training.peer_discussions
 set state='blocked', attempts=attempts+1,lease_until=now()+interval '3 minutes'
 where id=v.id;
 select jsonb_build_object(
 'discussion_id',v.id,'candidate_id',v.candidate_id,
 'source_agent',v.source_agent,'reviewer_agent',v.reviewer_agent,
 'research_question',v.research_question,'research_packet',b.packet,
 'peer_context',coalesce((
 select jsonb_agg(jsonb_build_object('agent',x.reviewer_agent,'analysis',x.reviewer_analysis) order by x.responded_at)
 from (select reviewer_agent,reviewer_analysis,responded_at from ifund_training.peer_discussions
 where candidate_id=v.candidate_id and state='completed' order by responded_at desc limit 3)x),'[]'::jsonb)
 ) into v_result from ifund_training.peer_briefings b where b.discussion_id=v.id;
 return v_result;
end $function$
;

CREATE OR REPLACE FUNCTION public.ifund_training_peer_finish(p_discussion_id uuid, p_analysis jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_ok boolean;
begin
 if jsonb_typeof(p_analysis)<>'object' or length(p_analysis::text)>12000
 or not (p_analysis ?& array['own_role_application','shared_learning','evidence_caveats',
 'user_experience','marketing_hypothesis','questions_for_team'])
 or exists(select 1 from jsonb_each(p_analysis) e where jsonb_typeof(e.value)<>'string')
 or exists(select 1 from jsonb_each(p_analysis) e where length(e.value#>>'{}')>2000)
 then raise exception 'Invalid peer analysis'; end if;
 update ifund_training.peer_discussions set state='completed',reviewer_analysis=p_analysis,
 response_source='model_generated_peer_review',responded_at=now(),lease_until=null
 where id=p_discussion_id and state='blocked' and lease_until>now() returning true into v_ok;
 if coalesce(v_ok,false) then
 update ifund_training.peer_briefings set status='consumed',updated_at=now() where discussion_id=p_discussion_id;
 end if;
 return coalesce(v_ok,false);
end $function$
;

CREATE OR REPLACE FUNCTION public.ifund_training_peer_release(p_discussion_id uuid)
 RETURNS boolean
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
 with updated as (
 update ifund_training.peer_discussions
 set state=case when attempts>=3 then 'rejected' else 'queued' end,
 lease_until=null,last_error='Peer model response or execution failed'
 where id=p_discussion_id and state='blocked' returning id
 ) select exists(select 1 from updated);
$function$
;

CREATE OR REPLACE FUNCTION public.ifund_training_peer_session_status(p_session_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
select jsonb_build_object(
 'session_id',s.id,'status',s.status,'provider_policy',jsonb_build_object('allow_paid_requests',s.paid_requests_allowed,'budget_usd',s.budget_usd),
 'total_assignments',s.total_assignments,
 'prepared_briefings',(select count(*) from ifund_training.peer_session_assignments a join ifund_training.peer_briefings b on b.discussion_id=a.discussion_id where a.session_id=s.id),
 'completed_discussions',(select count(*) from ifund_training.peer_session_assignments a join ifund_training.peer_discussions d on d.id=a.discussion_id where a.session_id=s.id and d.state='completed'),
 'rejected_discussions',(select count(*) from ifund_training.peer_session_assignments a join ifund_training.peer_discussions d on d.id=a.discussion_id where a.session_id=s.id and d.state='rejected'),
 'skills_published',(select count(*) from ifund_training.skill_versions where status='published'),
 'verified_independent_reviews',(select count(*) from ifund_training.interpretations i join ifund_training.peer_session_assignments a on a.discussion_id in (select d.id from ifund_training.peer_discussions d where d.candidate_id=i.candidate_id) where a.session_id=s.id and i.independent_review_verified=true),
 'next_action',case when s.total_assignments=0 then 'no_assignments'
 when not s.paid_requests_allowed and s.budget_usd=0 then 'complete_provisioned_free_only_provider_gate'
 else 'peer_model_reviews_then_independent_validation' end
)
from ifund_training.peer_sessions s where s.id=p_session_id
$function$
;

CREATE OR REPLACE FUNCTION public.ifund_training_prepare_peer_briefings()
 RETURNS integer
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select ifund_training.prepare_peer_briefings()
$function$
;

CREATE OR REPLACE FUNCTION public.ifund_training_refresh_peer_sessions()
 RETURNS integer
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select ifund_training.refresh_peer_sessions()
$function$
;

CREATE OR REPLACE FUNCTION public.ifund_training_research_brief(p_agent_id text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
select jsonb_build_object('agent_id',agent_id,'research_criteria',research_criteria,'interpretation_mandate',interpretation_mandate,'shared_growth_mandate',shared_growth_mandate,'reflection_hours',extract(epoch from interpretation_delay)/3600,'version',version)
from ifund_training.research_briefs where agent_id=p_agent_id
$function$
;
