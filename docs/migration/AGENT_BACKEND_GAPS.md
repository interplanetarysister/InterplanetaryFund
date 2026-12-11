# Agent Backend Migration Gaps

The frontend components (`AgentChat`, `AgentMonitor`, etc.) have been successfully migrated to use `agentClient.js`, which wraps Supabase and Cloudflare Workers fetch calls. 

However, the following backend capabilities must be implemented to achieve functional parity with Base44:

## 1. Cloudflare Pages Functions (REST Endpoints)
The following routes need to be implemented in `apps/web/functions/api/agents/`:
- `POST /api/agents/ops/owner-actions` (Replaces `ownerAgentChatActions`)
- `POST /api/agents/ops/track` (Replaces `trackAgentConversation`)
- `POST /api/agents/ops/manage-work` (Replaces `manageAgentWork`)
- `POST /api/agents/ops/manage-drafts` (Replaces `manageAgentContentDraft`)
- `POST /api/agents/ops/route-task` (Replaces `routeAgentTask`)
- `POST /api/agents/chat/create` (Replaces `base44.agents.createConversation`)
- `POST /api/agents/chat/get` (Replaces `base44.agents.getConversation`)
- `POST /api/agents/chat/message` (Replaces `base44.agents.addMessage`)

## 2. Supabase Database & Realtime
- **Table `ifund_agent_messages`**: Must be created and have **Supabase Realtime publication enabled** for the `subscribeToConversation` Postgres changes listener to work.
- **Table `ifund_agent_activity`**: Must be created with appropriate RLS policies for `AgentMonitor` filtering.

## 3. Analytics Backend Gaps
- **RPC `ifund_get_campaign_donations`**: Needs to be implemented to replace `base44.functions.invoke("getCampaignDonations")`.
- **Tables**: `ifund_campaign`, `ifund_community`, `ifund_institution`, `ifund_volunteer_opportunity`, `ifund_grant_application`, `ifund_institution_opportunity`, `ifund_volunteer_signup` must be created with appropriate RLS policies for owner-scoped and public reads.
