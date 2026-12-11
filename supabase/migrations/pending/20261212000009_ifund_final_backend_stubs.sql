-- Final REST API mapped RPCs
create or replace function public.ifund_owner_actions(p_payload jsonb) returns jsonb as $$
begin return jsonb_build_object('ok', true, 'processed', 0); end;
$$ language plpgsql security definer;

create or replace function public.ifund_track_agent_conversation(p_payload jsonb) returns jsonb as $$
begin return jsonb_build_object('ok', true); end;
$$ language plpgsql security definer;
