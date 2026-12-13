-- REACH as a first-class chat identity (owner directive 2026-12-12).
-- SOURCE ONLY until the coordinator applies it: the Worker currently
-- records/meter REACH conversations under a backend specialist because
-- these allowlists name only the nine backend ids. After this migration
-- is applied AND verified, the Worker recording identity can switch to
-- 'reach' itself (worker/agents/teamQuestion.js contextAgentId).
-- Widening only: no rows are changed and no other agent is affected.

alter table public.ifund_agent_question_usage
  drop constraint if exists ifund_agent_question_usage_agent_id_check;
alter table public.ifund_agent_question_usage
  add constraint ifund_agent_question_usage_agent_id_check
  check (agent_id in ('nexus','reach','story','orbit','polaris','forge','echo','pulse','link','discover'));

alter table public.ifund_agent_team_events
  drop constraint if exists ifund_agent_team_events_agent_id_check;
alter table public.ifund_agent_team_events
  add constraint ifund_agent_team_events_agent_id_check
  check (agent_id in ('nexus','reach','story','orbit','polaris','forge','echo','pulse','link','discover'));

-- The reserve/record RPCs embed the same nine-id allowlist in their
-- bodies. Rewrite each live definition in place, adding 'reach' to that
-- exact list; abort the whole migration if the expected list is absent
-- so a drifted definition is reviewed by a person instead of guessed at.
do $$
declare
  fn text;
  def text;
  needle text;
  replacement text;
  pos integer;
begin
  foreach fn in array array[
    'ifund_reserve_agent_question',
    'ifund_team_record_user',
    'ifund_team_record_agent'
  ] loop
    select pg_get_functiondef(p.oid) into def
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = fn;
    if def is null then
      raise exception 'expected RPC % not found', fn;
    end if;
    if position('''reach''' in def) > 0 then
      continue; -- already widened; idempotent re-run
    end if;
    -- The live allowlists end two ways: the reserve RPC ends
    -- ...,'link','discover') while the team-record RPCs end
    -- ...,'link','discover','story'). Match either exact ending and
    -- rewrite only its first occurrence.
    if position('''discover'',''story'')' in def) > 0 then
      needle := '''discover'',''story'')';
      replacement := '''discover'',''story'',''reach'')';
    elsif position('''discover'')' in def) > 0 then
      needle := '''discover'')';
      replacement := '''discover'',''reach'')';
    else
      raise exception 'allowlist pattern not found in %; review manually', fn;
    end if;
    pos := position(needle in def);
    execute substring(def from 1 for pos - 1)
      || replacement
      || substring(def from pos + length(needle));
  end loop;
end $$;
