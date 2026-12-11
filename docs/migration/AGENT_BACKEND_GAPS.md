# Agent Backend Migration Gaps

The frontend components (`AgentChat`, `AgentMonitor`, etc.) have been successfully migrated to use explicit API functions in `agentChatApi.js`, completely removing the `base44` namespace dependency.

However, the following backend capabilities must be implemented to achieve functional parity with Base44:

## 1. Cloudflare Pages Functions (REST Endpoints)
The following routes need to be implemented in `apps/web/functions/api/agents/`:
- `POST /api/agents/ops/owner-actions` (Handles bulk draft approvals)
- `POST /api/agents/ops/track` (Handles conversation run tracking)
- `POST /api/agents/chat/create` (Creates a new agent conversation thread)
- `POST /api/agents/chat/get` (Retrieves conversation history)
- `POST /api/agents/chat/message` (Appends a user message and triggers agent processing)

## 2. Supabase Database & Realtime
- **Table `ifund_agent_messages`**: Must be created to store conversation messages.
- **Supabase Realtime**: Must be enabled on `ifund_agent_messages` for the `postgres_changes` listener in `subscribeToConversation` to work. This replaces the old Base44 WebSocket implementation.
