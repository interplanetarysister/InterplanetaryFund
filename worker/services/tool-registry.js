import { serviceSkill } from "./skills/index.js";
import { campaignManagerReadTools } from "./campaign-manager.mjs";
import { CONNECTION_POLICY_VERSION } from "../connections/catalog.js";
const ownerOnly = new Set([
  "applyAgentContentDraft",
  "ownerAgentChatActions",
  "approve_all",
  "send_owner_approval",
  "executeIntegrationChange",
]);
const readTools = new Set([
  ...campaignManagerReadTools,
  "campaign_list_grants",
  "discoverConnectionMethods",
  "getAgentAccountContext",
  "getStripeIntegrationAudit",
  "getVerifiedIFundIntegrationContext",
  "getWritingResearchBrief",
  "listConnections",
  "listFundraisingProviderCapabilities",
  "resolveConnectionStatus",
]);
const adminTools = new Set([
  "getStripeIntegrationAudit",
  "repairStripeWebhookEvents",
  "manageAdminBuilderWork",
  "managePlatformIncidents",
]);
const oboTools = new Set([
  "requestManagedConnectionAction",
  "runBrowserConnection",
]);
const exactApprovalTools = new Set([
  "campaign_outreach_opt_in",
  "sendCommunication",
  "repairStripeWebhookEvents",
]);
const reserved = new Set([
  "owner_id",
  "user_id",
  "actor_id",
  "authorization",
  "api_key",
  "access_token",
  "refresh_token",
  "executor_key",
  "environment",
  "admin",
  "verified_admin",
  "owner_approval_verified",
  "receipt_verified",
  "__proto__",
  "constructor",
  "prototype",
]);
function canonical(value) {
  if (value === null || typeof value === "string" || typeof value === "boolean")
    return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (Array.isArray(value)) return value.map(canonical);
  if (
    value &&
    typeof value === "object" &&
    [Object.prototype, null].includes(Object.getPrototypeOf(value))
  )
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .filter((k) => value[k] !== undefined)
        .map((k) => [k, canonical(value[k])]),
    );
  throw Error("Unsupported tool options.");
}
// Owner review stores this digest with the same encoding. A model can reference
// an approval, but cannot create the protected approval record.
export async function toolInputHash(input) {
  const review = { ...input };
  delete review.approval_ref;
  return Array.from(
    new Uint8Array(
      await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(JSON.stringify(canonical(review))),
      ),
    ),
  )
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("");
}
function eligibleScope(role, scope) {
  const policy = serviceSkill(role);
  return (
    scope?.allowed === true &&
    scope.role === role &&
    typeof scope.owner_id === "string" &&
    scope.owner_id.length > 0 &&
    (policy.min_plan_level == null
      ? scope.verified_admin === true
      : Number.isInteger(scope.plan_level) &&
        scope.plan_level >= policy.min_plan_level)
  );
}
// Bindings are trusted code/configuration. Every invocation still requires a
// fresh backend owner, consent, capability and provider authorization check.
export function createToolRegistry({
  bindings,
  authorize,
  clock = () => Date.now(),
  audit,
}) {
  if (typeof authorize !== "function")
    throw Error("A current backend authorization check is required.");
  const registered = new Map();
  for (const b of bindings || []) {
    if (
      !b ||
      typeof b.name !== "string" ||
      ownerOnly.has(b.name) ||
      typeof b.invoke !== "function" ||
      typeof b.redact !== "function" ||
      typeof b.validateInput !== "function" ||
      !b.input_schema ||
      !Array.isArray(b.roles) ||
      !b.roles.length ||
      !["read", "write"].includes(b.effect) ||
      "consequential" in b ||
      (!readTools.has(b.name) && b.effect !== "write") ||
      (b.effect === "write" && typeof b.verifyReceipt !== "function") ||
      registered.has(b.name)
    )
      throw Error("Invalid agent tool registration.");
    if (
      b.roles.some(
        (role) => !serviceSkill(role).declared_functions.includes(b.name),
      )
    )
      throw Error("The source service does not declare this tool.");
    registered.set(b.name, {
      ...b,
      roles: Object.freeze([...b.roles]),
      input_schema: structuredClone(b.input_schema),
    });
  }
  const available = (b) =>
    b?.available === true &&
    b.tested_revision === b.implementation_revision &&
    typeof b.implementation_revision === "string" &&
    b.implementation_revision.length > 0 &&
    b.cost_status === "verified_free" &&
    Date.parse(b.valid_until) > clock();
  function binding(role, name) {
    const p = serviceSkill(role),
      b = registered.get(name);
    if (
      !p.declared_functions.includes(name) ||
      !b ||
      !available(b) ||
      !b.roles.includes(role)
    )
      throw Error("This tool is not currently available to this service.");
    return b;
  }
  const registry = {
    definitions(role, scope) {
      if (!eligibleScope(role, scope)) return [];
      return serviceSkill(role)
        .declared_functions.filter((name) => {
          const b = registered.get(name);
          return (
            available(b) &&
            b.roles.includes(role) &&
            (!adminTools.has(name) || scope.verified_admin === true)
          );
        })
        .map((name) => {
          const b = registered.get(name);
          return {
            type: "function",
            function: {
              name,
              description:
                b.description || "Perform an authorized IFund operation.",
              parameters: structuredClone(b.input_schema),
            },
          };
        });
    },
    async invoke(role, name, input, requestContext, expectedOwner) {
      const b = binding(role, name);
      if (
        !input ||
        typeof input !== "object" ||
        Array.isArray(input) ||
        Object.keys(input).some((k) => reserved.has(k)) ||
        ("source_agent" in input && input.source_agent !== role) ||
        new TextEncoder().encode(JSON.stringify(input)).byteLength > 32000
      )
        throw Error("Unsupported tool options.");
      const normalized = b.validateInput(structuredClone(input), { role });
      if (
        !normalized ||
        typeof normalized !== "object" ||
        Array.isArray(normalized)
      )
        throw Error("Unsupported tool options.");
      if (
        ["managePlatformIncidents", "manageAdminBuilderWork"].includes(name) &&
        ["approve", "release", "deploy", "apply", "execute"].includes(
          normalized.mode || normalized.action,
        )
      )
        throw Error(
          "Approve and release changes in the protected owner review.",
        );
      const scope = await authorize({
        role,
        tool: name,
        input: structuredClone(normalized),
        requestContext,
      });
      if (!eligibleScope(role, scope) ||
          (expectedOwner !== undefined && scope.owner_id !== expectedOwner))
        throw Error(
          "Current owner authorization and service eligibility are required.",
        );
      if (
        (adminTools.has(name) ||
          normalized.subject === "platform_owner" ||
          normalized.subject_kind === "platform_owner") &&
        scope.verified_admin !== true
      )
        throw Error("Verified administrator access is required.");
      if (
        oboTools.has(name) &&
        (scope.obo_grant_verified !== true ||
          scope.obo_permission_version !== CONNECTION_POLICY_VERSION)
      )
        throw Error("Current IFund help permission is required.");
      if (
        exactApprovalTools.has(name) &&
        (scope.owner_approval_verified !== true ||
          scope.approval_tool !== name ||
          scope.approved_input_hash !== (await toolInputHash(normalized)))
      )
        throw Error("Current exact owner approval is required.");
      if (
        name === "repairStripeWebhookEvents" &&
        scope.financial_reconciliation_authorized !== true
      )
        throw Error("An authorized financial review is required.");
      if (
        name === "routeAgentTask" &&
        (normalized.target_agent === "admin_builder_agent" ||
          normalized.target_agent === role)
      )
        throw Error("Choose an allowed specialist.");
      if (!available(b)) throw Error("This tool needs fresh verification.");
      // No payload, user identifiers or credentials leave the authorized
      // request context. If enabled, fail before execution when no audit start
      // can be persisted. Completion failure must not cause an action retry.
      const auditId = audit ? await audit.start({role,name,effect:b.effect,revision:b.implementation_revision}) : null;
      let status = "not_confirmed";
      try {
        const result = await b.invoke({ input: normalized, scope });
        if (b.effect === "write" && (await b.verifyReceipt(result, scope, normalized)) !== true)
          throw Error("This action has not been confirmed.");
        // Record a verified write even when rendering the safe response fails:
        // the receipt describes the effect, not whether the client saw it.
        if (b.effect === "write") status = "write_verified";
        const redacted = b.redact(result, scope);
        if (b.effect === "read") status = "read_verified";
        return redacted;
      } finally {
        if (auditId) {
          try { await audit.finish(auditId,status); }
          catch { /* A started record is unresolved, never evidence to retry. */ }
        }
      }
    },
  };

  // Transport-neutral MCP handlers. Only a trusted, authenticated host may
  // open this member session; no role/owner/context comes from MCP arguments.
  // Administrative tools require a separate endpoint and are never exposed here.
  registry.createMemberMcpSession = ({ role, requestContext, discoverScope }) => {
    if (role === "admin_builder_agent" || typeof discoverScope !== "function")
      throw Error("A member MCP session is required.");
    let owner;
    async function discover() {
      const scope = await discoverScope({ role, requestContext });
      if (!eligibleScope(role, scope) || (owner !== undefined && owner !== scope.owner_id))
        throw Error("Current member authorization is required.");
      owner = scope.owner_id;
      return registry.definitions(role, scope)
        .filter(({ function: f }) => !adminTools.has(f.name))
        .map(({ function: f }) => ({ name: f.name, description: f.description, inputSchema: f.parameters }));
    }
    return Object.freeze({
      async listTools() { return { tools: await discover() }; },
      async callTool(params) {
        try {
          const tools = await discover();
          if (!params || typeof params.name !== "string" || !tools.some(t => t.name === params.name))
            throw Error("Tool unavailable.");
          const result = await registry.invoke(role, params.name, params.arguments ?? {}, requestContext, owner);
          return { content: [{ type: "text", text: JSON.stringify(result) ?? "null" }] };
        } catch {
          // Do not disclose provider/security details or imply a write did not occur.
          // A host must reconcile receipts before retrying an ambiguous outcome.
          return { isError: true, content: [{ type: "text", text: "Operation not confirmed; check authorization and execution receipts before retrying." }] };
        }
      },
    });
  };
  return registry;
}
