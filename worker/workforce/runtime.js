import { procureTeam } from "./procurement.js";
import { runLocalTextModel, isLocalLlmConfigured, isTextLlmAvailable, localStoryImplementation } from "../services/llmProvider.mjs";

const failure = (message) => Object.assign(new Error(message), { status: 503 });
// Compatibility for the previously released Story path. New procurement has no fallback to this value.
export const legacyStoryImplementation = Object.freeze({
  provider: "cloudflare",
  adapter: "workers_ai",
  model: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
});

/**
 * Hosted fallback (owner decision 2026-12-13): a self-hosted/local
 * implementation that is unreachable or failing is served by hosted
 * Workers AI instead of erroring, whenever env.AI is available — no agent
 * may depend on self-hosted hardware. The agent's audit identity is
 * preserved (same assignment/lease); only the serving adapter changes.
 * The fallback fact is logged (adapter/model class only, never prompt or
 * completion text) and reported to the optional onHostedFallback hook so
 * callers can record it wherever they already record implementation used.
 * With no hosted binding, the original failure stands (existing 503).
 */
async function hostedFallback(implementation, env, input, options, originalError) {
  if (typeof env.AI?.run !== "function") throw originalError;
  console.warn(
    `[llm-provider] ${implementation.adapter} implementation unavailable; hosted Workers AI fallback model=${legacyStoryImplementation.model}`,
  );
  try {
    options?.onHostedFallback?.({
      requestedAdapter: implementation.adapter,
      requestedProvider: implementation.provider,
      servedBy: "workers_ai",
      servedModel: legacyStoryImplementation.model,
    });
  } catch { /* audit hook must never break inference */ }
  return env.AI.run(legacyStoryImplementation.model, input);
}

/** Binding-only execution: no caller-supplied URL, bearer or paid provider. Self-hosted/local failures fall back to hosted Workers AI (see hostedFallback). */
export async function invokeImplementation(implementation, env, input, options = {}) {
  if (
    implementation.adapter === "workers_ai" &&
    implementation.provider === "cloudflare"
  ) {
    if (
      !env.AI?.run ||
      !/^@(cf|hf)\/[a-z0-9_./-]+$/i.test(implementation.model || "")
    )
      throw failure("Writing suggestions are temporarily unavailable.");
    return env.AI.run(implementation.model, input);
  }
  if (
    implementation.adapter === "openai_compatible" &&
    implementation.provider === "local"
  ) {
    // Uploaded model on a local OpenAI-compatible endpoint. A failed local
    // call falls back to hosted Workers AI when available; 503 only when
    // neither path can serve.
    try {
      return await runLocalTextModel(env, implementation.model, input);
    } catch {
      return hostedFallback(
        implementation, env, input, options,
        failure("Writing suggestions are temporarily unavailable."),
      );
    }
  }
  if (
    implementation.adapter === "service_binding" &&
    implementation.provider === "self_hosted"
  ) {
    try {
    const name = implementation.binding;
    if (!/^IFUND_MODEL_[A-Z0-9_]{1,48}$/.test(name || "") || !env[name]?.fetch)
      throw failure("Writing suggestions are temporarily unavailable.");
    const result = await env[name].fetch(
      "https://ifund-inference.internal/v1/generate",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model: implementation.model, input }),
        signal: AbortSignal.timeout(65000),
      },
    );
    if (!result.ok)
      throw failure("Writing suggestions could not finish. Your text is safe.");
    const length = Number(result.headers.get("content-length") || 0);
    if (length > 64000)
      throw failure("The writing assistant returned an incomplete draft.");
    // Bound streamed responses too; Content-Length alone is not a limit.
    const reader = result.body?.getReader();
    if (!reader)
      throw failure("The writing assistant returned an incomplete draft.");
    const chunks = [];
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 64000) {
          await reader.cancel();
          throw failure("The writing assistant returned an incomplete draft.");
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return JSON.parse(new TextDecoder().decode(bytes));
    } catch (error) {
      return hostedFallback(implementation, env, input, options, error);
    }
  }
  throw failure("Writing suggestions are temporarily unavailable.");
}

/** The database rechecks this plan atomically with quota, ownership and assignment. */
export async function beginStoryAssignment(env, rpc, input, hash, messages) {
  const snapshot = await rpc("ifund_workforce_snapshot", {});
  if (
    snapshot?.environment !== (env.IFUND_WORKFORCE_ENVIRONMENT || "production")
  )
    throw failure("Writing suggestions are temporarily unavailable.");
  if (snapshot?.policy?.enabled !== true) {
    // Policy disabled/expired (e.g. free-plan verification lapsed) must not
    // 503 the agent when hosted inference can serve (owner decision
    // 2026-12-13). Signal the caller to take the legacy hosted path, which
    // still reserves through ifund_story_begin (lease/quota/audit intact).
    // Only this policy state falls back: an untested/unavailable candidate
    // pool still goes through procurement and the database decision.
    if (!isTextLlmAvailable(env))
      throw failure("Writing suggestions are temporarily unavailable.");
    console.warn(
      "[llm-provider] workforce policy disabled/expired; hosted legacy fallback",
    );
    return {
      state: "hosted_fallback",
      implementation: localStoryImplementation(env) || legacyStoryImplementation,
    };
  }
  const bytes = new TextEncoder().encode(JSON.stringify(messages)).byteLength;
  const candidates = (
    Array.isArray(snapshot.implementations) ? snapshot.implementations : []
  ).map((c) => ({
    ...c,
    available:
      c.available === true &&
      ((c.adapter === "workers_ai" &&
        c.provider === "cloudflare" &&
        typeof env.AI?.run === "function") ||
        (c.adapter === "service_binding" &&
          c.provider === "self_hosted" &&
          ((/^IFUND_MODEL_[A-Z0-9_]{1,48}$/.test(c.binding || "") &&
            typeof env[c.binding]?.fetch === "function") ||
            // Hosted fallback serves when the self-hosted binding cannot.
            typeof env.AI?.run === "function")) ||
        (c.adapter === "openai_compatible" &&
          c.provider === "local" &&
          (isLocalLlmConfigured(env) ||
            typeof env.AI?.run === "function"))),
  }));
  const task = {
    position_id: "story_agent",
    capabilities: [input.section ? "story.section.v1" : "story.draft.v1"],
    allowed_permissions: ["owner_context"],
    required_permissions: ["owner_context"],
    complexity: 2,
    input_bytes: bytes,
    max_output_tokens: 2200,
    remaining_units: snapshot.policy.remaining_units,
  };
  // A single complete Story contract is required. Fragmentary team output is never treated as equivalent.
  const plan = procureTeam(task, candidates, { max_members: 1 });
  return rpc("ifund_workforce_begin", {
    p_request_id: input.request_id,
    p_input_hash: hash,
    p_campaign_id: input.campaign_id,
    p_implementation_id: plan.members[0]?.id || null,
    p_contract: task.capabilities[0],
    p_prompt_bytes: bytes,
    p_task: { details: input.details, section: input.section },
  });
}
