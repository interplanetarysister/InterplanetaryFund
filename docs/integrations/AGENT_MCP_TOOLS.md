# Agent MCP Tools

Owner go-ahead 2026-12-18: audit the MCP servers connected in Mikki's Macaly
workspace and implement the suitable tools for IFund agents, updating
Supabase, Cloudflare, and GitHub accordingly.

## What was audited

7 connected Macaly MCP servers, **339 tools** (169 read-only, 93 write,
77 destructive), all Streamable HTTP + OAuth, every tool switch on in Macaly.
Complete catalog tables are below; the code source of truth is
`worker/tools/mcpCatalog.js` (generated from the audit, completeness-tested).

| Server | Endpoint | Tools | Read | Write | Destructive | IFund verdict |
|---|---|---|---|---|---|---|
| Supabase | https://mcp.supabase.com/mcp | 37 | 21 | 6 | 10 | ADMIN — ops only, never member agents |
| Cloudflare | https://mcp.cloudflare.com/mcp | 8 | 4 | 3 | 1 | ADMIN, except `docs`/`search` ADOPT |
| PostHog | https://mcp.posthog.com/mcp | 1 | 0 | 1 | 0 | LATER — account + $0 decision first |
| Manufact | https://mcp.manufact.com/mcp | 77 | 36 | 15 | 26 | LATER — only if IFund publishes MCP servers there |
| Sentry | https://mcp.sentry.dev/mcp | 86 | 55 | 16 | 15 | LATER — free-tier Sentry project first |
| Notion | https://mcp.notion.com/mcp | 75 | 29 | 33 | 13 | ADOPT for member agents (74; feedback skipped) |
| Todoist | https://ai.todoist.net/mcp | 55 | 24 | 19 | 12 | ADOPT for member agents (54; feedback skipped) |

Verdict counts across all 339 tools: **ADOPT 130, ADMIN 41, LATER 162,
SKIP 6** (vendor feedback tools). None of the 339 move money; money/payout
tools remain PROHIBITED in `worker/agents/agentActionPolicy.mjs` and
`IFUND_PAYOUT_EXECUTION_ENABLED` is untouched.

## How it works on IFund

- **Catalog:** `worker/tools/mcpCatalog.js` — every tool with provider,
  effect (read/write/destructive), verdict, approval mode, agents.
- **Registry:** `worker/services/tool-registry.js` gained a gated
  `destructive` effect: never read-allowlisted, registration rejected
  without an approval path (`queue`/`exact`, no standing mode), never
  model-offered, exact-input approval + receipt verification at invoke.
- **Routes** (`worker/tools/mcpRoute.js`, member JWT only; credential
  tokens are unmapped in the executive scope guard and 403):
  - `POST /api/agents/tools/invoke` — flag-gated by
    `IFUND_MCP_TOOLS_ENABLED === "enabled"` (else honest 503).
  - `GET /api/agents/tools/catalog`, `GET|POST /api/agents/tools/permissions`,
    `GET /api/agents/tools/audit`.
- **Authorization:** catalog verdict is the allowlist (ADOPT only for
  members); the member's per-tool toggle is checked in SQL by
  `ifund_agent_tool_authorize` (service-role only, audit row on every
  attempt, input hash only — never raw input or tokens).
- **Execution v1:** enabled **read** tools run through the provider's
  remote MCP server (Streamable HTTP JSON-RPC `initialize` →
  `notifications/initialized` → `tools/call`) with the member's
  AES-256-GCM vault token. **Write/destructive** tools queue as
  `awaiting_authorization` with the exact input hash — never silently
  executed. Cloudflare `docs`/`search` are catalogued ADOPT but return an
  honest `not_configured` until a free docs-search route is wired.
- **UI:** Settings → AI Assistance → Agent tools
  (`AgentToolPermissions.jsx`): per-provider Read/Write/Delete-or-change
  switch groups, every tool off by default, destructive confirm naming
  the exact tool.
- **Supabase:** migrations
  `20261218201000_ifund_agent_tool_permissions.sql`
  (`ifund_agent_tool_permissions`, `ifund_agent_tool_audit`, RPCs
  `ifund_my_tool_permissions`, `ifund_set_tool_permission`,
  `ifund_agent_tool_authorize`, `ifund_agent_tool_complete`,
  `ifund_my_tool_audit`) and
  `20261218201100_ifund_notion_todoist_oauth_providers.sql` (provider
  allowlists 15 → 17). No money tables touched.
- **Cloudflare:** Pages prod env flag `IFUND_MCP_TOOLS_ENABLED` only.
  No DNS, no new Pages Function (Functions delegate `/api/*` to
  `worker/index.js`), secrets never PATCHed back as `secret_text`.

## OAuth providers (fail-closed until Mikki binds credentials)

Both providers are in `worker/oauth.js` and stay honest-503 until their
client credentials + enable flags are bound in Cloudflare Pages prod env.
Secret **names** only — values are pasted by Mikki via secure route /
her Cloudflare phone browser, never in chat, never committed.

### Notion (MCP OAuth — not the Developer-portal integration)

Verified against developers.notion.com/guides/mcp (2026-12-18): Notion MCP
has a separate issuer; a portal REST token will not work at
`https://mcp.notion.com/mcp` and vice versa. Flow: authorize
`https://mcp.notion.com/authorize`, token `https://mcp.notion.com/token`,
PKCE S256 mandatory, scope `default` (no read-only scope exists — IFund's
per-tool switches are the limit), RFC 8707 `resource=https://mcp.notion.com/mcp`
at authorize and token exchange. Identity (`user_id`/`workspace_id`) comes
from the code-exchange token response.

To activate: register a confidential client via dynamic client
registration at `https://mcp.notion.com/register` (or publish a Client ID
Metadata Document), with redirect URIs
`https://interplanetaryfund.com/oauth/callback/notion` and
`https://www.interplanetaryfund.com/oauth/callback/notion`, then bind
`NOTION_OAUTH_CLIENT_ID`, `NOTION_OAUTH_CLIENT_SECRET`, and
`NOTION_OAUTH_ENABLED=true` in Pages prod env.

### Todoist

Verified against developer.todoist.com and the MCP protected-resource
metadata (2026-12-18): authorize `https://todoist.com/oauth/authorize`,
token `https://todoist.com/oauth/access_token`, scope `data:read_write`
(the only scope the MCP resource advertises; delete scopes deliberately
not requested), PKCE S256, `resource=https://ai.todoist.net/mcp` binding.
Identity via `GET https://api.todoist.com/api/v1/user` (its `token` field
is never stored or logged).

To activate: create an app in Todoist's App Management Console with the
redirect URIs `https://interplanetaryfund.com/oauth/callback/todoist` and
`https://www.interplanetaryfund.com/oauth/callback/todoist`, then bind
`TODOIST_OAUTH_CLIENT_ID`, `TODOIST_OAUTH_CLIENT_SECRET`, and
`TODOIST_OAUTH_ENABLED=true` in Pages prod env.

Live-test still owed after credentials are bound: Todoist resource-bound
App Console token acceptance at the MCP endpoint, and exact MCP wire tool
names vs catalog names (provider errors surface honestly until then).

## Complete tool tables


### Supabase (37 tools)

| Tool | Group | Verdict | Agent(s) | Approval |
|---|---|---|---|---|
| `search_docs` | read | ADMIN | nexus/forge (admin) | none, audited |
| `list_organizations` | read | ADMIN | nexus/forge (admin) | none, audited |
| `get_organization` | read | ADMIN | nexus/forge (admin) | none, audited |
| `list_projects` | read | ADMIN | nexus/forge (admin) | none, audited |
| `get_project` | read | ADMIN | nexus/forge (admin) | none, audited |
| `get_cost` | read | ADMIN | nexus (admin) | exact |
| `confirm_cost` | read | ADMIN | nexus (admin) | exact |
| `list_tables` | read | ADMIN | nexus/forge (admin) | none, audited |
| `list_extensions` | read | ADMIN | nexus/forge (admin) | none, audited |
| `list_migrations` | read | ADMIN | nexus/forge (admin) | none, audited |
| `query_logs` | read | ADMIN | nexus/forge (admin) | none, audited |
| `get_issues` | read | ADMIN | nexus/forge (admin) | none, audited |
| `get_advisors` | read | ADMIN | nexus/forge (admin) | none, audited |
| `get_project_url` | read | ADMIN | nexus/forge (admin) | none, audited |
| `get_publishable_keys` | read | ADMIN | nexus (admin) | exact |
| `generate_typescript_types` | read | ADMIN | nexus/forge (admin) | none, audited |
| `list_edge_functions` | read | ADMIN | nexus/forge (admin) | none, audited |
| `get_edge_function` | read | ADMIN | nexus/forge (admin) | none, audited |
| `list_branches` | read | ADMIN | nexus/forge (admin) | none, audited |
| `list_notebooks` | read | ADMIN | nexus/forge (admin) | none, audited |
| `get_notebook` | read | ADMIN | nexus/forge (admin) | none, audited |
| `create_project` | write | ADMIN | nexus (admin) | exact, every time |
| `pause_project` | write | ADMIN | nexus (admin) | exact, every time |
| `restore_project` | write | ADMIN | nexus (admin) | exact, every time |
| `create_branch` | write | ADMIN | nexus (admin) | exact, every time |
| `create_notebook` | write | ADMIN | nexus (admin) | exact, every time |
| `submit_feedback` | write | SKIP | - | - |
| `apply_migration` | destructive | ADMIN | nexus (admin) | exact, every time |
| `execute_sql` | destructive | ADMIN | nexus (admin) | exact, every time |
| `deploy_edge_function` | destructive | ADMIN | nexus (admin) | exact, every time |
| `delete_branch` | destructive | ADMIN | nexus (admin) | exact, every time |
| `merge_branch` | destructive | ADMIN | nexus (admin) | exact, every time |
| `reset_branch` | destructive | ADMIN | nexus (admin) | exact, every time |
| `rebase_branch` | destructive | ADMIN | nexus (admin) | exact, every time |
| `run_notebook` | destructive | ADMIN | nexus (admin) | exact, every time |
| `delete_notebook` | destructive | ADMIN | nexus (admin) | exact, every time |
| `delete_feedback` | destructive | ADMIN | nexus (admin) | exact, every time |

### Cloudflare (8 tools)

| Tool | Group | Verdict | Agent(s) | Approval |
|---|---|---|---|---|
| `whoami` | read | ADMIN | nexus/link (admin) | none, audited |
| `workers_diagram` | read | ADMIN | nexus/link (admin) | none, audited |
| `d1_studio` | read | ADMIN | nexus/link (admin) | none, audited |
| `dns_records` | read | ADMIN | nexus/link (admin) | none, audited |
| `docs` | write | ADOPT | discover/link | none, audited |
| `search` | write | ADOPT | discover/link | none, audited |
| `submit_feedback` | write | SKIP | - | - |
| `execute` | destructive | ADMIN | nexus (admin) | exact, every time |

### PostHog (1 tools)

| Tool | Group | Verdict | Agent(s) | Approval |
|---|---|---|---|---|
| `exec` | write | LATER | forge/polaris | queue |

### Manufact (77 tools)

| Tool | Group | Verdict | Agent(s) | Approval |
|---|---|---|---|---|
| `list_organizations` | read | LATER | forge/link (admin) | none, audited |
| `list_team_invites` | read | LATER | forge/link (admin) | none, audited |
| `list_team_members` | read | LATER | forge/link (admin) | none, audited |
| `list_servers` | read | LATER | forge/link (admin) | none, audited |
| `get_server` | read | LATER | forge/link (admin) | none, audited |
| `get_server_domains` | read | LATER | forge/link (admin) | none, audited |
| `get_server_analytics_summary` | read | LATER | forge/link (admin) | none, audited |
| `get_server_analytics_error_runtime_logs` | read | LATER | forge/link (admin) | none, audited |
| `get_server_analytics_catalog` | read | LATER | forge/link (admin) | none, audited |
| `query_server_analytics_metrics` | read | LATER | forge/link (admin) | none, audited |
| `query_server_analytics_sql` | read | LATER | forge/link (admin) | none, audited |
| `list_server_analytics_sessions` | read | LATER | forge/link (admin) | none, audited |
| `get_server_analytics_session` | read | LATER | forge/link (admin) | none, audited |
| `list_server_issues` | read | LATER | forge/link (admin) | none, audited |
| `get_server_issue` | read | LATER | forge/link (admin) | none, audited |
| `get_server_issues_trend` | read | LATER | forge/link (admin) | none, audited |
| `list_server_feedback` | read | LATER | forge/link (admin) | none, audited |
| `list_github_installations` | read | LATER | forge/link (admin) | none, audited |
| `list_github_repositories` | read | LATER | forge/link (admin) | none, audited |
| `get_deployment` | read | LATER | forge/link (admin) | none, audited |
| `list_deployments` | read | LATER | forge/link (admin) | none, audited |
| `get_deployment_build_logs` | read | LATER | forge/link (admin) | none, audited |
| `get_deployment_runtime_logs` | read | LATER | forge/link (admin) | none, audited |
| `list_checklist_runs` | read | LATER | forge/link (admin) | none, audited |
| `get_checklist_run` | read | LATER | forge/link (admin) | none, audited |
| `get_server_configuration` | read | LATER | forge/link (admin) | none, audited |
| `get_public_chat_configuration` | read | LATER | forge/link (admin) | none, audited |
| `get_server_environment_variables` | read | LATER | forge/link (admin) | none, audited |
| `get_eval_options` | read | LATER | forge/link (admin) | none, audited |
| `list_eval_models` | read | LATER | forge/link (admin) | none, audited |
| `list_eval_suites` | read | LATER | forge/link (admin) | none, audited |
| `get_eval_suite` | read | LATER | forge/link (admin) | none, audited |
| `list_eval_runs` | read | LATER | forge/link (admin) | none, audited |
| `get_eval_report` | read | LATER | forge/link (admin) | none, audited |
| `list_alerts` | read | LATER | forge/link (admin) | none, audited |
| `get_alert` | read | LATER | forge/link (admin) | none, audited |
| `create_organization` | write | LATER | nexus (admin) | exact, every time |
| `add_server_custom_domain` | write | LATER | nexus (admin) | exact, every time |
| `verify_server_custom_domain` | write | LATER | nexus (admin) | exact, every time |
| `archive_server_feedback` | write | LATER | nexus (admin) | exact, every time |
| `connect_github` | write | LATER | nexus (admin) | exact, every time |
| `create_server` | write | LATER | nexus (admin) | exact, every time |
| `create_external_server` | write | LATER | nexus (admin) | exact, every time |
| `create_server_from_template` | write | LATER | nexus (admin) | exact, every time |
| `authenticate_deployment` | write | LATER | nexus (admin) | exact, every time |
| `run_publishing_checklist` | write | LATER | nexus (admin) | exact, every time |
| `create_environment_variable` | write | LATER | nexus (admin) | exact, every time |
| `create_eval_suite` | write | LATER | nexus (admin) | exact, every time |
| `run_eval_suites` | write | LATER | nexus (admin) | exact, every time |
| `create_alert` | write | LATER | nexus (admin) | exact, every time |
| `send_feedback` | write | SKIP | - | - |
| `update_organization` | destructive | LATER | nexus (admin) | exact, every time |
| `send_team_invite` | destructive | LATER | nexus (admin) | exact, every time |
| `remove_team_invite` | destructive | LATER | nexus (admin) | exact, every time |
| `update_server_subdomain` | destructive | LATER | nexus (admin) | exact, every time |
| `delete_server_custom_domain` | destructive | LATER | nexus (admin) | exact, every time |
| `delete_server` | destructive | LATER | nexus (admin) | exact, every time |
| `deploy` | destructive | LATER | nexus (admin) | exact, every time |
| `promote_deployment` | destructive | LATER | nexus (admin) | exact, every time |
| `connect_github_repo_to_server` | destructive | LATER | nexus (admin) | exact, every time |
| `disconnect_server_repository` | destructive | LATER | nexus (admin) | exact, every time |
| `update_server_metadata` | destructive | LATER | nexus (admin) | exact, every time |
| `update_server_deployment_settings` | destructive | LATER | nexus (admin) | exact, every time |
| `update_server_deployment_triggers` | destructive | LATER | nexus (admin) | exact, every time |
| `update_server_analytics_settings` | destructive | LATER | nexus (admin) | exact, every time |
| `update_server_checklist_settings` | destructive | LATER | nexus (admin) | exact, every time |
| `update_openai_submission_token` | destructive | LATER | nexus (admin) | exact, every time |
| `update_server_access_controls` | destructive | LATER | nexus (admin) | exact, every time |
| `configure_public_chat` | destructive | LATER | nexus (admin) | exact, every time |
| `update_environment_variable` | destructive | LATER | nexus (admin) | exact, every time |
| `delete_environment_variable` | destructive | LATER | nexus (admin) | exact, every time |
| `update_eval_suite` | destructive | LATER | nexus (admin) | exact, every time |
| `migrate_eval_suite` | destructive | LATER | nexus (admin) | exact, every time |
| `delete_eval_suite` | destructive | LATER | nexus (admin) | exact, every time |
| `cancel_eval_run` | destructive | LATER | nexus (admin) | exact, every time |
| `update_alert` | destructive | LATER | nexus (admin) | exact, every time |
| `delete_alert` | destructive | LATER | nexus (admin) | exact, every time |

### Sentry (86 tools)

| Tool | Group | Verdict | Agent(s) | Approval |
|---|---|---|---|---|
| `whoami` | read | LATER | forge/nexus (admin) | none, audited |
| `find_organizations` | read | LATER | forge/nexus (admin) | none, audited |
| `find_teams` | read | LATER | forge/nexus (admin) | none, audited |
| `find_projects` | read | LATER | forge/nexus (admin) | none, audited |
| `find_dsns` | read | LATER | forge/nexus (admin) | none, audited |
| `find_releases` | read | LATER | forge/nexus (admin) | none, audited |
| `search_issues` | read | LATER | forge/nexus (admin) | none, audited |
| `search_events` | read | LATER | forge/nexus (admin) | none, audited |
| `search_issue_events` | read | LATER | forge/nexus (admin) | none, audited |
| `get_issue_details` | read | LATER | forge/nexus (admin) | none, audited |
| `get_event_details` | read | LATER | forge/nexus (admin) | none, audited |
| `get_trace_details` | read | LATER | forge/nexus (admin) | none, audited |
| `get_profile_details` | read | LATER | forge/nexus (admin) | none, audited |
| `get_replay_details` | read | LATER | forge/nexus (admin) | none, audited |
| `get_sentry_resource` | read | LATER | forge/nexus (admin) | none, audited |
| `search_docs` | read | LATER | forge/nexus (admin) | none, audited |
| `get_doc` | read | LATER | forge/nexus (admin) | none, audited |
| `find_alert_rules` | read | LATER | forge/nexus (admin) | none, audited |
| `get_alert_rule` | read | LATER | forge/nexus (admin) | none, audited |
| `get_uptime_alert` | read | LATER | forge/nexus (admin) | none, audited |
| `get_uptime_details` | read | LATER | forge/nexus (admin) | none, audited |
| `get_organization_stats` | read | LATER | forge/nexus (admin) | none, audited |
| `get_project_stats` | read | LATER | forge/nexus (admin) | none, audited |
| `get_team_stats` | read | LATER | forge/nexus (admin) | none, audited |
| `get_user_stats` | read | LATER | forge/nexus (admin) | none, audited |
| `get_release_stats` | read | LATER | forge/nexus (admin) | none, audited |
| `get_issue_stats` | read | LATER | forge/nexus (admin) | none, audited |
| `get_event_stats` | read | LATER | forge/nexus (admin) | none, audited |
| `get_trace_stats` | read | LATER | forge/nexus (admin) | none, audited |
| `get_profile_stats` | read | LATER | forge/nexus (admin) | none, audited |
| `get_replay_stats` | read | LATER | forge/nexus (admin) | none, audited |
| `find_errors` | read | LATER | forge/nexus (admin) | none, audited |
| `find_transactions` | read | LATER | forge/nexus (admin) | none, audited |
| `find_spans` | read | LATER | forge/nexus (admin) | none, audited |
| `find_profiles` | read | LATER | forge/nexus (admin) | none, audited |
| `find_replays` | read | LATER | forge/nexus (admin) | none, audited |
| `find_monitors` | read | LATER | forge/nexus (admin) | none, audited |
| `get_monitor_details` | read | LATER | forge/nexus (admin) | none, audited |
| `find_checkins` | read | LATER | forge/nexus (admin) | none, audited |
| `get_checkin_details` | read | LATER | forge/nexus (admin) | none, audited |
| `find_crons` | read | LATER | forge/nexus (admin) | none, audited |
| `get_cron_details` | read | LATER | forge/nexus (admin) | none, audited |
| `get_issue_tag_values` | read | LATER | forge/nexus (admin) | none, audited |
| `get_issue_activity` | read | LATER | forge/nexus (admin) | none, audited |
| `get_issue_comments` | read | LATER | forge/nexus (admin) | none, audited |
| `get_issue_attachments` | read | LATER | forge/nexus (admin) | none, audited |
| `get_project_details` | read | LATER | forge/nexus (admin) | none, audited |
| `get_team_details` | read | LATER | forge/nexus (admin) | none, audited |
| `get_organization_details` | read | LATER | forge/nexus (admin) | none, audited |
| `get_user_details` | read | LATER | forge/nexus (admin) | none, audited |
| `get_release_details` | read | LATER | forge/nexus (admin) | none, audited |
| `get_dsn_details` | read | LATER | forge/nexus (admin) | none, audited |
| `list_issue_types` | read | LATER | forge/nexus (admin) | none, audited |
| `analyze_issue_with_seer` | read | LATER | forge/nexus (admin) | none, audited |
| `get_seer_fix_status` | read | LATER | forge/nexus (admin) | none, audited |
| `create_project` | write | LATER | nexus (admin) | exact, every time |
| `create_team` | write | LATER | nexus (admin) | exact, every time |
| `create_dsn` | write | LATER | nexus (admin) | exact, every time |
| `create_alert_rule` | write | LATER | nexus (admin) | exact, every time |
| `create_uptime_alert` | write | LATER | nexus (admin) | exact, every time |
| `create_monitor` | write | LATER | nexus (admin) | exact, every time |
| `create_cron` | write | LATER | nexus (admin) | exact, every time |
| `add_issue_comment` | write | LATER | forge (admin) | queue |
| `assign_issue` | write | LATER | forge (admin) | queue |
| `resolve_issue` | write | LATER | forge (admin) | queue |
| `ignore_issue` | write | LATER | forge (admin) | queue |
| `unresolve_issue` | write | LATER | forge (admin) | queue |
| `create_release` | write | LATER | nexus (admin) | exact, every time |
| `deploy_release` | write | LATER | nexus (admin) | exact, every time |
| `submit_feedback` | write | SKIP | - | - |
| `create_issue` | write | LATER | forge (admin) | queue |
| `update_project` | destructive | LATER | nexus (admin) | exact, every time |
| `update_team` | destructive | LATER | nexus (admin) | exact, every time |
| `update_alert_rule` | destructive | LATER | nexus (admin) | exact, every time |
| `update_uptime_alert` | destructive | LATER | nexus (admin) | exact, every time |
| `update_monitor` | destructive | LATER | nexus (admin) | exact, every time |
| `update_cron` | destructive | LATER | nexus (admin) | exact, every time |
| `delete_alert_rule` | destructive | LATER | nexus (admin) | exact, every time |
| `delete_uptime_alert` | destructive | LATER | nexus (admin) | exact, every time |
| `delete_monitor` | destructive | LATER | nexus (admin) | exact, every time |
| `delete_cron` | destructive | LATER | nexus (admin) | exact, every time |
| `delete_dsn` | destructive | LATER | nexus (admin) | exact, every time |
| `update_issue` | destructive | LATER | nexus (admin) | exact, every time |
| `delete_issue_comment` | destructive | LATER | nexus (admin) | exact, every time |
| `update_release` | destructive | LATER | nexus (admin) | exact, every time |
| `delete_release` | destructive | LATER | nexus (admin) | exact, every time |

### Notion (75 tools)

| Tool | Group | Verdict | Agent(s) | Approval |
|---|---|---|---|---|
| `search` | read | ADOPT | link/discover/story | none, audited |
| `fetch` | read | ADOPT | link/discover/story | none, audited |
| `get_self` | read | ADOPT | link/discover/story | none, audited |
| `get_user` | read | ADOPT | link/discover/story | none, audited |
| `list_users` | read | ADOPT | link/discover/story | none, audited |
| `get_page` | read | ADOPT | link/discover/story | none, audited |
| `get_block_children` | read | ADOPT | link/discover/story | none, audited |
| `get_database` | read | ADOPT | link/discover/story | none, audited |
| `query_database` | read | ADOPT | link/discover/story | none, audited |
| `get_data_source` | read | ADOPT | link/discover/story | none, audited |
| `query_data_source` | read | ADOPT | link/discover/story | none, audited |
| `list_data_source_templates` | read | ADOPT | link/discover/story | none, audited |
| `get_comment` | read | ADOPT | link/discover/story | none, audited |
| `list_comments` | read | ADOPT | link/discover/story | none, audited |
| `get_file_upload` | read | ADOPT | link/discover/story | none, audited |
| `search_pages` | read | ADOPT | link/discover/story | none, audited |
| `search_databases` | read | ADOPT | link/discover/story | none, audited |
| `get_page_property` | read | ADOPT | link/discover/story | none, audited |
| `get_block` | read | ADOPT | link/discover/story | none, audited |
| `list_block_children` | read | ADOPT | link/discover/story | none, audited |
| `retrieve_database` | read | ADOPT | link/discover/story | none, audited |
| `retrieve_data_source` | read | ADOPT | link/discover/story | none, audited |
| `get_view` | read | ADOPT | link/discover/story | none, audited |
| `list_views` | read | ADOPT | link/discover/story | none, audited |
| `query_view` | read | ADOPT | link/discover/story | none, audited |
| `get_teamspace` | read | ADOPT | link/discover/story | none, audited |
| `list_teamspaces` | read | ADOPT | link/discover/story | none, audited |
| `get_meeting_notes` | read | ADOPT | link/discover/story | none, audited |
| `list_meeting_notes` | read | ADOPT | link/discover/story | none, audited |
| `create_page` | write | ADOPT | story/link/echo | queue |
| `create_database` | write | ADOPT | story/link/echo | queue |
| `create_data_source` | write | ADOPT | story/link/echo | queue |
| `create_comment` | write | ADOPT | story/link/echo | queue |
| `create_file_upload` | write | ADOPT | story/link/echo | queue |
| `send_file_upload` | write | ADOPT | story/link/echo | queue |
| `complete_file_upload` | write | ADOPT | story/link/echo | queue |
| `append_block_children` | write | ADOPT | story/link/echo | queue |
| `create_block` | write | ADOPT | story/link/echo | queue |
| `duplicate_page` | write | ADOPT | story/link/echo | queue |
| `move_page` | write | ADOPT | story/link/echo | queue |
| `copy_page` | write | ADOPT | story/link/echo | queue |
| `create_view` | write | ADOPT | story/link/echo | queue |
| `duplicate_view` | write | ADOPT | story/link/echo | queue |
| `create_teamspace` | write | ADOPT | story/link/echo | queue |
| `add_teamspace_member` | write | ADOPT | story/link/echo | queue |
| `create_meeting_notes` | write | ADOPT | story/link/echo | queue |
| `add_page_to_database` | write | ADOPT | story/link/echo | queue |
| `add_row` | write | ADOPT | story/link/echo | queue |
| `create_template` | write | ADOPT | story/link/echo | queue |
| `instantiate_template` | write | ADOPT | story/link/echo | queue |
| `submit_feedback` | write | SKIP | - | - |
| `create_pages` | write | ADOPT | story/link/echo | queue |
| `add_comment` | write | ADOPT | story/link/echo | queue |
| `upload_file` | write | ADOPT | story/link/echo | queue |
| `create_data_source_item` | write | ADOPT | story/link/echo | queue |
| `add_data_source_row` | write | ADOPT | story/link/echo | queue |
| `create_database_row` | write | ADOPT | story/link/echo | queue |
| `import_page` | write | ADOPT | story/link/echo | queue |
| `export_page` | write | ADOPT | story/link/echo | queue |
| `share_page` | write | ADOPT | link | exact, every time |
| `invite_user` | write | ADOPT | link | exact, every time |
| `request_access` | write | ADOPT | link | exact, every time |
| `update_page` | destructive | ADOPT | story/link | exact, every time |
| `update_database` | destructive | ADOPT | story/link | exact, every time |
| `update_data_source` | destructive | ADOPT | story/link | exact, every time |
| `update_block` | destructive | ADOPT | story/link | exact, every time |
| `delete_block` | destructive | ADOPT | story/link | exact, every time |
| `trash_page` | destructive | ADOPT | story/link | exact, every time |
| `restore_page` | destructive | ADOPT | story/link | exact, every time |
| `update_view` | destructive | ADOPT | story/link | exact, every time |
| `delete_view` | destructive | ADOPT | story/link | exact, every time |
| `update_teamspace` | destructive | ADOPT | story/link | exact, every time |
| `remove_teamspace_member` | destructive | ADOPT | story/link | exact, every time |
| `update_meeting_notes` | destructive | ADOPT | story/link | exact, every time |
| `delete_meeting_notes` | destructive | ADOPT | story/link | exact, every time |

### Todoist (55 tools)

| Tool | Group | Verdict | Agent(s) | Approval |
|---|---|---|---|---|
| `find_tasks` | read | ADOPT | link/pulse/orbit | none, audited |
| `find_tasks_by_date` | read | ADOPT | link/pulse/orbit | none, audited |
| `find_completed_tasks` | read | ADOPT | link/pulse/orbit | none, audited |
| `get_task` | read | ADOPT | link/pulse/orbit | none, audited |
| `find_projects` | read | ADOPT | link/pulse/orbit | none, audited |
| `get_project` | read | ADOPT | link/pulse/orbit | none, audited |
| `find_sections` | read | ADOPT | link/pulse/orbit | none, audited |
| `get_section` | read | ADOPT | link/pulse/orbit | none, audited |
| `find_labels` | read | ADOPT | link/pulse/orbit | none, audited |
| `get_label` | read | ADOPT | link/pulse/orbit | none, audited |
| `find_comments` | read | ADOPT | link/pulse/orbit | none, audited |
| `get_comment` | read | ADOPT | link/pulse/orbit | none, audited |
| `find_reminders` | read | ADOPT | link/pulse/orbit | none, audited |
| `get_reminder` | read | ADOPT | link/pulse/orbit | none, audited |
| `find_filters` | read | ADOPT | link/pulse/orbit | none, audited |
| `get_filter` | read | ADOPT | link/pulse/orbit | none, audited |
| `get_productivity_stats` | read | ADOPT | link/pulse/orbit | none, audited |
| `get_completed_stats` | read | ADOPT | link/pulse/orbit | none, audited |
| `find_activity` | read | ADOPT | link/pulse/orbit | none, audited |
| `search_tasks` | read | ADOPT | link/pulse/orbit | none, audited |
| `list_projects` | read | ADOPT | link/pulse/orbit | none, audited |
| `list_sections` | read | ADOPT | link/pulse/orbit | none, audited |
| `list_labels` | read | ADOPT | link/pulse/orbit | none, audited |
| `get_user` | read | ADOPT | link/pulse/orbit | none, audited |
| `add_task` | write | ADOPT | link/pulse | queue |
| `add_tasks` | write | ADOPT | link/pulse | queue |
| `add_project` | write | ADOPT | link/pulse | queue |
| `add_section` | write | ADOPT | link/pulse | queue |
| `add_label` | write | ADOPT | link/pulse | queue |
| `add_comment` | write | ADOPT | link/pulse | queue |
| `add_reminder` | write | ADOPT | link/pulse | queue |
| `add_filter` | write | ADOPT | link/pulse | queue |
| `complete_task` | write | ADOPT | link/pulse | queue |
| `uncomplete_task` | write | ADOPT | link/pulse | queue |
| `move_task` | write | ADOPT | link/pulse | queue |
| `duplicate_task` | write | ADOPT | link/pulse | queue |
| `add_subtask` | write | ADOPT | link/pulse | queue |
| `submit_feedback` | write | SKIP | - | - |
| `create_task` | write | ADOPT | link/pulse | queue |
| `create_project` | write | ADOPT | link/pulse | queue |
| `create_section` | write | ADOPT | link/pulse | queue |
| `create_label` | write | ADOPT | link/pulse | queue |
| `create_comment` | write | ADOPT | link/pulse | queue |
| `update_task` | destructive | ADOPT | link | exact, every time |
| `delete_task` | destructive | ADOPT | link | exact, every time |
| `update_project` | destructive | ADOPT | link | exact, every time |
| `delete_project` | destructive | ADOPT | link | exact, every time |
| `update_section` | destructive | ADOPT | link | exact, every time |
| `delete_section` | destructive | ADOPT | link | exact, every time |
| `update_label` | destructive | ADOPT | link | exact, every time |
| `delete_label` | destructive | ADOPT | link | exact, every time |
| `update_comment` | destructive | ADOPT | link | exact, every time |
| `delete_comment` | destructive | ADOPT | link | exact, every time |
| `update_reminder` | destructive | ADOPT | link | exact, every time |
| `delete_reminder` | destructive | ADOPT | link | exact, every time |
