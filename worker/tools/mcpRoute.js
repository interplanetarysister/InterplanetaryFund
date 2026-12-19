// Agent MCP tool routes (owner go-ahead 2026-12-18).
//
// POST /api/agents/tools/invoke       invoke one member-enabled ADOPT tool
// GET  /api/agents/tools/catalog      ADOPT catalog grouped by provider
// GET  /api/agents/tools/permissions  member toggles + catalog + readiness
// POST /api/agents/tools/permissions  set one toggle (catalog-validated)
// GET  /api/agents/tools/audit        member tool audit trail
//
// Safety model: catalog verdict is the allowlist (ADOPT only for members;
// ADMIN/LATER/SKIP are rejected here even if a toggle row exists), the
// member's per-tool toggle is checked in SQL by ifund_agent_tool_authorize
// (audit row on every attempt, input hash only), read tools execute through
// the provider's remote MCP server with the member's vault token, and
// write/destructive tools are queued as awaiting_authorization with the
// exact input hash in v1 — never silently executed. Money/payout tools are
// not in the catalog and remain PROHIBITED in agentActionPolicy.
import { memberApi, reply, fail } from "../agents/memberApi.js";
import { readJsonBody, BodyError } from "../bodyLimit.js";
import { checkBurstLimit } from "../coordination.js";
import { assessAgentAction } from "../agents/agentActionPolicy.mjs";
import { toolInputHash } from "../services/tool-registry.js";
import { providerConfig, loadUsableProviderToken, supabaseRequest } from "../oauth.js";
import { MCP_SERVERS, adoptTools, catalogCounts, findMcpTool } from "./mcpCatalog.js";

const AGENT_HANDLES = new Set([
  "nexus", "reach", "story", "polaris", "orbit",
  "echo", "pulse", "forge", "link", "discover",
]);
const RESERVED_INPUT_KEYS = new Set([
  "owner_id", "user_id", "actor_id", "authorization", "api_key",
  "access_token", "refresh_token", "admin", "owner_approval_verified",
  "__proto__", "constructor", "prototype",
]);
// Cloudflare docs/search are read-only research tools despite Macaly's
// write grouping; they have no member OAuth connection in v1.
const PUBLIC_READ_TOOLS = new Set(["cloudflare:docs", "cloudflare:search"]);

export function mcpToolsEnabled(env) {
  return env?.IFUND_MCP_TOOLS_ENABLED === "enabled";
}

function adoptCatalogPayload(env) {
  const providers = MCP_SERVERS
    .filter((s) => adoptTools(s.id).length > 0)
    .map((s) => ({
      id: s.id,
      name: s.name,
      endpoint: s.endpoint,
      // Cloudflare docs/search need no member connection; Notion/Todoist
      // are honest false until Mikki binds OAuth client secrets + flags.
      configured: s.id === "cloudflare" ? true : !!providerConfig(s.id, env),
      tools: adoptTools(s.id).map((t) => ({
        tool: t.tool, effect: t.effect, approvalMode: t.approvalMode, agents: t.agents,
      })),
    }));
  return { enabled: mcpToolsEnabled(env), counts: catalogCounts(), providers };
}

async function serviceRpc(env, name, body, fetcher) {
  const res = await supabaseRequest(env, "rpc/" + name, {
    method: "POST", body: JSON.stringify(body),
  }, fetcher);
  return res.json();
}

async function completeAudit(env, fetcher, auditId, status, receiptRef = null) {
  if (!auditId) return;
  try {
    await serviceRpc(env, "ifund_agent_tool_complete", {
      p_audit_id: auditId, p_status: status, p_receipt_ref: receiptRef,
    }, fetcher);
  } catch { /* audit completion must not mask the tool outcome */ }
}

// Minimal Streamable HTTP MCP client: initialize -> initialized -> tools/call.
// Session id header is echoed when the server issues one. Responses may be
// JSON or SSE (data: lines); both are parsed, size-bounded by the caller.
async function mcpToolsCall(endpoint, accessToken, tool, input, fetcher) {
  const headers = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    authorization: "Bearer " + accessToken,
  };
  let sessionId = null;
  let nextId = 1;
  async function rpc(method, params, isNotification = false) {
    const body = { jsonrpc: "2.0", method, params };
    if (!isNotification) body.id = nextId++;
    const res = await fetcher(endpoint, {
      method: "POST",
      headers: { ...headers, ...(sessionId ? { "mcp-session-id": sessionId } : {}) },
      body: JSON.stringify(body),
      redirect: "manual",
      signal: AbortSignal.timeout(20000),
    });
    sessionId = res.headers.get("mcp-session-id") || sessionId;
    if (isNotification) return null;
    const text = await res.text();
    if (text.length > 262144) throw new Error("Provider tool response was too large.");
    let payload = null;
    try { payload = JSON.parse(text); } catch {
      for (const line of text.split(/\r?\n/)) {
        if (line.startsWith("data:")) {
          try { payload = JSON.parse(line.slice(5).trim()); } catch { /* keep scanning */ }
        }
      }
    }
    if (!res.ok || !payload || payload.error) {
      throw Object.assign(
        new Error(payload?.error?.message || "Provider tool call failed."),
        { code: "provider_error", status: res.status });
    }
    return payload.result;
  }
  await rpc("initialize", {
    protocolVersion: "2025-03-26",
    capabilities: {},
    clientInfo: { name: "interplanetary-fund", version: "1.0" },
  });
  await rpc("notifications/initialized", {}, true);
  return rpc("tools/call", { name: tool, arguments: input });
}

export async function routeAgentTools(request, env = {}, fetcher = fetch, principal = null) {
  const pathname = new URL(request.url).pathname;
  try {
    // Credential tokens never reach tool routes (unmapped in the executive
    // scope guard); this is defence in depth if that map ever changes.
    if (principal) return reply(403, { error: "Agent credentials cannot use tool routes yet." });

    if (pathname === "/api/agents/tools/catalog") {
      if (request.method !== "GET") return reply(405, { error: "Method not allowed." });
      await memberApi(request, env, fetcher);
      return reply(200, adoptCatalogPayload(env));
    }

    if (pathname === "/api/agents/tools/permissions" && request.method === "GET") {
      const api = await memberApi(request, env, fetcher);
      const permissions = await api.rpc("ifund_my_tool_permissions", {});
      return reply(200, { ...adoptCatalogPayload(env), permissions });
    }

    if (pathname === "/api/agents/tools/permissions" && request.method === "POST") {
      const api = await memberApi(request, env, fetcher);
      const body = await readJsonBody(request, 8192);
      const entry = findMcpTool(String(body?.provider || ""), String(body?.tool || ""));
      if (!entry || entry.verdict !== "ADOPT")
        fail(403, "That tool is not available to member agents.");
      if (typeof body.enabled !== "boolean") fail(400, "enabled must be true or false.");
      const approvalMode = entry.effect === "destructive"
        ? "exact"
        : ["queue", "exact"].includes(body.approval_mode) ? body.approval_mode : entry.approvalMode;
      await api.rpc("ifund_set_tool_permission", {
        p_provider: entry.provider,
        p_tool_name: entry.tool,
        p_effect: entry.effect,
        p_enabled: body.enabled,
        p_approval_mode: approvalMode === "none" ? "queue" : approvalMode,
      });
      return reply(200, {
        provider: entry.provider, tool: entry.tool, effect: entry.effect,
        enabled: body.enabled, approval_mode: approvalMode,
      });
    }

    if (pathname === "/api/agents/tools/audit") {
      if (request.method !== "GET") return reply(405, { error: "Method not allowed." });
      const api = await memberApi(request, env, fetcher);
      const audit = await api.rpc("ifund_my_tool_audit", { p_limit: 100 });
      return reply(200, { audit });
    }

    if (pathname !== "/api/agents/tools/invoke")
      return reply(404, { error: "Not found." });
    if (request.method !== "POST") return reply(405, { error: "Method not allowed." });
    if (!mcpToolsEnabled(env))
      return reply(503, { error: "Agent tools are not enabled yet.", code: "mcp_tools_disabled" });

    const api = await memberApi(request, env, fetcher);
    const burst = await checkBurstLimit(env, "agent-tools:" + api.user.id, { limit: 60, windowMs: 60000 });
    if (!burst.allowed)
      return reply(429, { error: "Too many tool calls. Wait a moment and try again.", resetAt: burst.resetAt ?? null });

    const body = await readJsonBody(request, 65536);
    const entry = findMcpTool(String(body?.provider || ""), String(body?.tool || ""));
    if (!entry) fail(404, "Unknown tool.");
    if (entry.verdict !== "ADOPT")
      fail(403, "That tool is not available to member agents.");
    const input = body.input ?? {};
    if (!input || typeof input !== "object" || Array.isArray(input) ||
        Object.keys(input).some((k) => RESERVED_INPUT_KEYS.has(k)) ||
        new TextEncoder().encode(JSON.stringify(input)).byteLength > 32000)
      fail(400, "Unsupported tool input.");
    const agentHandle = AGENT_HANDLES.has(body.agent_handle) ? body.agent_handle : "nexus";
    const executionEffect = PUBLIC_READ_TOOLS.has(`${entry.provider}:${entry.tool}`)
      ? "read" : entry.effect;

    // Policy tier by effect: reads are SAFE analysis; write/destructive
    // queue for human approval in v1 (never standing execution).
    const policy = executionEffect === "read"
      ? assessAgentAction("analyze", { identityVerified: true, ownerScoped: true })
      : assessAgentAction("queue_external_publish_review", {
          identityVerified: true, ownerScoped: true, serverAuthorized: true,
          auditReady: true, idempotent: true,
        });
    if (!policy.allowed) fail(403, "That tool action is not permitted.");

    const inputHash = await toolInputHash({ provider: entry.provider, tool: entry.tool, input });
    const requestId = crypto.randomUUID();
    let verdict;
    try {
      verdict = await serviceRpc(env, "ifund_agent_tool_authorize", {
        p_owner_id: api.user.id,
        p_provider: entry.provider,
        p_tool_name: entry.tool,
        p_effect: entry.effect,
        p_agent_handle: agentHandle,
        p_input_hash: inputHash,
        p_request_id: requestId,
      }, fetcher);
    } catch {
      return reply(503, { error: "Agent tools are temporarily unavailable." });
    }
    if (!verdict?.allowed) {
      return reply(403, {
        error: "Enable this tool in Settings → AI Assistance before your agents can use it.",
        code: "tool_not_enabled", audit_id: verdict?.audit_id ?? null,
      });
    }
    const auditId = verdict.audit_id;

    if (executionEffect !== "read") {
      await completeAudit(env, fetcher, auditId, "awaiting_authorization", inputHash);
      return reply(202, {
        status: "awaiting_authorization",
        provider: entry.provider, tool: entry.tool, effect: entry.effect,
        approval_mode: entry.approvalMode, input_hash: inputHash, audit_id: auditId,
        message: "Queued for your approval. Nothing was sent or changed yet.",
      });
    }

    if (PUBLIC_READ_TOOLS.has(`${entry.provider}:${entry.tool}`)) {
      await completeAudit(env, fetcher, auditId, "failed", "public_docs_search_not_configured");
      return reply(501, {
        error: "Cloudflare docs search is catalogued but not wired yet.",
        code: "not_configured", audit_id: auditId,
      });
    }

    const config = providerConfig(entry.provider, env);
    if (!config) {
      await completeAudit(env, fetcher, auditId, "failed", "provider_not_configured");
      return reply(503, {
        error: "This provider is not configured yet.",
        code: "provider_not_configured", audit_id: auditId,
      });
    }
    let token;
    try {
      token = await loadUsableProviderToken(
        entry.provider, { uid: api.user.id }, config, env, fetcher);
    } catch (e) {
      await completeAudit(env, fetcher, auditId, "failed", e?.code || "token_load_failed");
      if (e?.code === "not_found")
        return reply(409, { error: "Connect this provider first.", code: "not_connected", audit_id: auditId });
      if (e?.code === "reconnect")
        return reply(409, { error: "Reconnect this provider to continue.", code: "reconnect", audit_id: auditId });
      return reply(503, { error: "Provider connection is temporarily unavailable.", audit_id: auditId });
    }

    try {
      const result = await mcpToolsCall(entry.endpoint, token.accessToken, entry.tool, input, fetcher);
      const serialized = JSON.stringify(result ?? null);
      await completeAudit(env, fetcher, auditId,
        result?.isError ? "failed" : "completed", requestId);
      return reply(result?.isError ? 502 : 200, {
        status: result?.isError ? "provider_error" : "completed",
        provider: entry.provider, tool: entry.tool, effect: entry.effect,
        audit_id: auditId,
        result: serialized.length > 32768
          ? { truncated: true, preview: serialized.slice(0, 32768) }
          : result,
      });
    } catch (e) {
      await completeAudit(env, fetcher, auditId, "failed", e?.code || "provider_error");
      return reply(502, {
        error: "The provider tool call failed.",
        code: e?.code || "provider_error", audit_id: auditId,
      });
    }
  } catch (e) {
    if (e instanceof BodyError) return reply(e.status, { error: e.message });
    if (Number.isInteger(e?.status)) return reply(e.status, { error: e.message, code: e.code ?? undefined });
    return reply(503, { error: "Agent tools are temporarily unavailable." });
  }
}
