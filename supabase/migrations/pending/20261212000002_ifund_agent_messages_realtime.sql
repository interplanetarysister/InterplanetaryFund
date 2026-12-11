-- Create ifund_agent_messages table for AgentChat.jsx
create table if not exists public.ifund_agent_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id text not null references public.ifund_agent_conversation_run(id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'system')),
  content text not null,
  tool_calls jsonb,
  created_at timestamptz not null default now()
);

-- Enable RLS
alter table public.ifund_agent_messages enable row level security;

-- Policies: Only the owner of the conversation can view its messages
create policy "Users can view their own conversation messages"
  on public.ifund_agent_messages for select
  using (
    exists (
      select 1 from public.ifund_agent_conversation_run
      where id = ifund_agent_messages.conversation_id
      and owner_user_id = auth.uid()::text
    )
  );

-- Enable Realtime for this table so subscribeToConversation works
begin;
  -- Supabase manages the `supabase_realtime` publication.
  -- We add our table to it to enable postgres_changes events.
  alter publication supabase_realtime add table public.ifund_agent_messages;
commit;
