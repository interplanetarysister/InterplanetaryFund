import { useCallback, useEffect, useState } from "react";
import { authClient } from "@/api/auth";
import {
  EFFECT_NOTES,
  EFFECT_WORDS,
  enabledCount,
  groupToolsByEffect,
  permissionKey,
  permissionMap,
  toolLabel,
} from "@/lib/agentToolPermissions.mjs";

// Macaly-style per-tool switches for member agent MCP tools (Notion,
// Todoist, Cloudflare docs). Every tool starts off. Read tools run when
// enabled and connected; write tools queue for approval; destructive
// tools need exact approval every time. The server catalog is the
// allowlist — admin/ops tools (Supabase, Cloudflare execute, Sentry,
// Manufact) never appear here.
async function toolsJson(path, options = {}) {
  const { data, error } = await authClient().auth.getSession();
  if (error || !data?.session?.access_token)
    throw new Error("Sign in again, then return here to manage agent tools.");
  const result = await fetch(path, {
    ...options,
    headers: {
      Authorization: "Bearer " + data.session.access_token,
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  const payload = await result.json().catch(() => ({}));
  if (!result.ok) throw new Error(payload.error || "Agent tools could not be reached. Try again.");
  return payload;
}

export default function AgentToolPermissions() {
  const [providers, setProviders] = useState([]);
  const [permissions, setPermissions] = useState([]);
  const [enabled, setEnabled] = useState(false);
  const [phase, setPhase] = useState("loading");
  const [busy, setBusy] = useState("");
  const [confirmKey, setConfirmKey] = useState(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setPhase("loading");
    setError("");
    try {
      const payload = await toolsJson("/api/agents/tools/permissions");
      setProviders(Array.isArray(payload.providers) ? payload.providers : []);
      setPermissions(Array.isArray(payload.permissions) ? payload.permissions : []);
      setEnabled(payload.enabled === true);
      setPhase("ready");
    } catch (cause) {
      setError(cause?.message || "Unable to load agent tool permissions.");
      setPhase("error");
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  async function setTool(provider, tool, nextEnabled) {
    const key = permissionKey(provider.id, tool.tool);
    if (busy) return;
    // Destructive tools: explicit confirm naming the exact tool first.
    if (nextEnabled && tool.effect === "destructive" && confirmKey !== key) {
      setConfirmKey(key);
      setMessage(
        `Turn on “${toolLabel(tool.tool)}” (${provider.name})? It can delete or change your ${provider.name} content. Every use still needs your exact approval. Tap the switch again to confirm.`,
      );
      return;
    }
    setConfirmKey(null);
    setBusy(key);
    setError("");
    try {
      await toolsJson("/api/agents/tools/permissions", {
        method: "POST",
        body: JSON.stringify({
          provider: provider.id,
          tool: tool.tool,
          enabled: nextEnabled,
          approval_mode: tool.effect === "destructive" ? "exact" : tool.approvalMode,
        }),
      });
      setPermissions((rows) => {
        const rest = rows.filter(
          (row) => permissionKey(row.provider, row.tool_name) !== key,
        );
        return [...rest, {
          provider: provider.id, tool_name: tool.tool, effect: tool.effect,
          enabled: nextEnabled,
          approval_mode: tool.effect === "destructive" ? "exact" : tool.approvalMode,
        }];
      });
      setMessage(`${provider.name} “${toolLabel(tool.tool)}” is now ${nextEnabled ? "on" : "off"}.`);
    } catch (cause) {
      setError(cause?.message || "That switch could not be saved. Try again.");
    } finally {
      setBusy("");
    }
  }

  const map = permissionMap(permissions);

  return (
    <section
      aria-labelledby="agent-tool-permissions-heading"
      className="space-y-5 rounded-3xl border border-cyan-500/25 bg-card p-5 sm:p-7"
    >
      <div className="space-y-2">
        <h2 id="agent-tool-permissions-heading" className="text-2xl font-semibold">
          Agent tools
        </h2>
        <p className="text-sm text-muted-foreground">
          Choose exactly what your agents may do in Notion and Todoist.
          Every tool starts off. Writes wait for your approval; deletes and
          changes need your exact approval every time.
        </p>
        {!enabled && phase === "ready" && (
          <p className="text-sm text-muted-foreground" role="status">
            Agent tools are not switched on for the platform yet. You can set
            your switches now; they take effect when the feature opens.
          </p>
        )}
      </div>

      <div aria-live="polite">
        {message && <p role="status" className="text-sm">{message}</p>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </div>

      {phase === "loading" && <p className="text-sm text-muted-foreground">Loading your agent tools…</p>}
      {phase === "error" && (
        <button type="button" onClick={load}
          className="min-h-11 rounded-xl border border-border bg-card px-4 font-semibold">
          Try again
        </button>
      )}

      {phase === "ready" && providers.map((provider) => {
        const groups = groupToolsByEffect(provider.tools);
        return (
          <div key={provider.id} className="space-y-3 rounded-2xl border border-border bg-background/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-lg font-semibold">{provider.name}</h3>
              <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground">
                {enabledCount(provider, permissions)} of {provider.tools.length} on
              </span>
            </div>
            {!provider.configured && (
              <p className="text-sm text-muted-foreground">
                {provider.name} connection is not set up on IFund yet. Your
                switches are saved and will apply once it opens.
              </p>
            )}
            {["read", "write", "destructive"].map((effect) => (
              groups[effect].length > 0 && (
                <details key={effect} className="rounded-xl border border-border p-3">
                  <summary className="min-h-11 cursor-pointer font-semibold">
                    {EFFECT_WORDS[effect]} tools ({groups[effect].length})
                  </summary>
                  <p className="mt-1 text-sm text-muted-foreground">{EFFECT_NOTES[effect]}</p>
                  <ul className="mt-3 space-y-2">
                    {groups[effect].map((tool) => {
                      const key = permissionKey(provider.id, tool.tool);
                      const on = map.get(key)?.enabled === true;
                      return (
                        <li key={key}>
                          <label className="flex min-h-11 cursor-pointer items-center justify-between gap-4 rounded-xl border border-border px-3 py-2">
                            <span className="text-sm">
                              <span className="font-medium">{toolLabel(tool.tool)}</span>
                              <span className="block text-xs text-muted-foreground">
                                {tool.tool} · agents: {tool.agents}
                                {effect !== "read" ? ` · approval: ${tool.approvalMode}` : ""}
                              </span>
                            </span>
                            <input
                              type="checkbox"
                              role="switch"
                              aria-label={`${provider.name} ${toolLabel(tool.tool)}`}
                              checked={on}
                              disabled={busy === key}
                              onChange={(event) => setTool(provider, tool, event.target.checked)}
                              className="h-6 w-6 shrink-0 accent-cyan-500"
                            />
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                </details>
              )
            ))}
          </div>
        );
      })}
    </section>
  );
}
