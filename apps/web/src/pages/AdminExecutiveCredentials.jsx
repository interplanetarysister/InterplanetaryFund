import { useCallback, useEffect, useRef, useState } from "react";
import { authClient } from "@/api/auth";

// Super-admin executive-agent credentials (issue/list/revoke/rotate) plus
// the audited delegated campaign-update route. Tokens are shown exactly
// once, live only in this component's memory, and are never stored or
// logged. The server enforces super_admin on every call; this panel is
// UX only.
const SCOPES = [
  "campaign:draft", "campaign:create", "campaign:update", "story:generate",
  "media:generate", "social:draft", "social:post", "profile:avatar",
  "agent:chat", "agent:executor", "admin:access",
];

async function adminJson(path, options = {}) {
  const { data, error } = await authClient().auth.getSession();
  if (error || !data?.session?.access_token)
    throw new Error("Sign in again as the super administrator.");
  const result = await fetch(path, {
    ...options,
    headers: { Authorization: "Bearer " + data.session.access_token, ...(options.headers || {}) },
  });
  const payload = await result.json().catch(() => ({}));
  if (!result.ok) throw new Error(payload.error || "Request could not be completed.");
  return payload;
}

function statusOf(credential) {
  if (credential.revoked_at) return "Revoked";
  if (credential.expires_at && new Date(credential.expires_at).getTime() <= Date.now())
    return "Expired";
  return "Active";
}

export default function AdminExecutiveCredentials() {
  const [credentials, setCredentials] = useState([]);
  const [phase, setPhase] = useState("loading");
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [handle, setHandle] = useState("hera");
  const [scopes, setScopes] = useState(["campaign:update", "social:post", "media:generate"]);
  const [issuedToken, setIssuedToken] = useState("");
  const tokenRef = useRef(null);
  const [delegated, setDelegated] = useState({
    campaign_id: "", owner_id: "", reason: "", title: "", body: "", image_url: "",
  });

  const load = useCallback(async () => {
    setPhase("loading"); setError("");
    try {
      const payload = await adminJson("/api/admin/executive-credentials");
      setCredentials(Array.isArray(payload.credentials) ? payload.credentials : []);
      setPhase("ready");
    } catch (cause) {
      setPhase("error");
      setError(cause?.message || "Executive credentials unavailable.");
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  async function issue(event) {
    event.preventDefault();
    if (busy || !scopes.length) return;
    setBusy("issue"); setMessage(""); setError("");
    try {
      const payload = await adminJson("/api/admin/executive-credentials", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agent_handle: handle.trim(), scopes, rate_limit_per_hour: 120 }),
      });
      if (!payload.token) throw new Error("Issuance could not be confirmed. Reload before retrying.");
      setIssuedToken(payload.token);
      setMessage("Credential issued for " + handle.trim() + ". Copy the token now — shown once, save it in 1Password.");
      await load();
    } catch (cause) {
      setError(cause?.message || "Could not issue the credential.");
    } finally { setBusy(""); }
  }

  async function act(credential, action) {
    if (busy) return;
    setBusy(action + ":" + credential.id); setMessage(""); setError("");
    try {
      const payload = await adminJson(
        "/api/admin/executive-credentials/" + encodeURIComponent(credential.id) + "/" + action,
        { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      if (action === "rotate") {
        if (!payload.token) throw new Error("Rotation could not be confirmed.");
        setIssuedToken(payload.token);
        setMessage("Credential rotated. Copy the new token now — shown once.");
      } else {
        setMessage("Credential revoked.");
      }
      await load();
    } catch (cause) {
      setError(cause?.message || "Could not " + action + " the credential.");
    } finally { setBusy(""); }
  }

  async function publishDelegated(event) {
    event.preventDefault();
    if (busy) return;
    setBusy("delegated"); setMessage(""); setError("");
    try {
      const payload = await adminJson(
        "/api/campaigns/" + encodeURIComponent(delegated.campaign_id.trim()) + "/updates",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            delegated: true,
            owner_id: delegated.owner_id.trim(),
            reason: delegated.reason.trim(),
            request_id: crypto.randomUUID(),
            title: delegated.title.trim(),
            body: delegated.body.trim(),
            ...(delegated.image_url.trim() ? { image_url: delegated.image_url.trim() } : {}),
          }),
        });
      setMessage("Delegated update published (audit " + (payload.audit_id || "recorded") +
        "): " + (payload.update?.url || "campaign page"));
      setDelegated({ campaign_id: "", owner_id: "", reason: "", title: "", body: "", image_url: "" });
    } catch (cause) {
      setError(cause?.message || "Delegated update could not be published.");
    } finally { setBusy(""); }
  }

  const field = "min-h-12 w-full rounded-xl border border-border bg-card px-3";
  return (
    <section className="space-y-6" aria-label="Executive agent credentials">
      <header className="space-y-2">
        <h2 className="text-2xl font-semibold">Executive agent credentials</h2>
        <p className="text-sm text-muted-foreground">
          Issue scoped credentials so a disclosed executive agent (for example Hera)
          can act on its own account — including publishing campaign updates with
          the campaign:update scope. Tokens are shown once; save them in 1Password.
          No payout or financial scope exists.
        </p>
      </header>
      <div aria-live="polite">
        {message && <p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">{message}</p>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </div>

      {issuedToken && (
        <div className="space-y-3 rounded-2xl border border-amber-500/50 bg-background/70 p-4">
          <p className="font-semibold">New token — shown once</p>
          <label className="block space-y-1">
            <span className="text-sm font-semibold">Executive token (shown once)</span>
            <input ref={tokenRef} type="text" readOnly value={issuedToken}
              autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false}
              onFocus={(e) => e.target.select()}
              className="min-h-12 w-full rounded-xl border border-border bg-card px-3 font-mono text-sm" />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="min-h-12 rounded-xl bg-primary px-5 font-semibold text-primary-foreground"
              onClick={async () => {
                try { await navigator.clipboard.writeText(issuedToken); setMessage("Token copied. Save it in 1Password now."); }
                catch { tokenRef.current?.select(); setMessage("Copy did not work — token selected, copy it manually."); }
              }}>Copy token</button>
            <button type="button" className="min-h-12 rounded-xl border border-border bg-card px-5 font-semibold"
              onClick={() => setIssuedToken("")}>Done — hide token</button>
          </div>
        </div>
      )}

      <form onSubmit={issue} className="space-y-4 rounded-2xl border border-border bg-card p-5">
        <h3 className="text-lg font-semibold">Issue a credential</h3>
        <label className="block space-y-1">
          <span className="text-sm font-semibold">Agent handle</span>
          <input className={field} value={handle} onChange={(e) => setHandle(e.target.value)}
            autoComplete="off" required />
        </label>
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold">Scopes</legend>
          <div className="flex flex-wrap gap-2">
            {SCOPES.map((scope) => (
              <label key={scope} className="flex min-h-11 items-center gap-2 rounded-xl border border-border px-3 text-sm">
                <input type="checkbox" checked={scopes.includes(scope)}
                  onChange={(e) => setScopes((current) => e.target.checked
                    ? [...current, scope] : current.filter((item) => item !== scope))} />
                {scope}
              </label>
            ))}
          </div>
        </fieldset>
        <button type="submit" disabled={busy === "issue" || !scopes.length}
          className="min-h-12 rounded-xl bg-primary px-5 font-semibold text-primary-foreground disabled:opacity-50">
          Issue credential (no expiration)
        </button>
      </form>

      <div className="rounded-2xl border border-border bg-card p-5">
        <h3 className="mb-3 text-lg font-semibold">Credentials</h3>
        {phase === "loading" && <p role="status" className="text-sm">Loading credentials…</p>}
        {phase === "ready" && credentials.length === 0 &&
          <p className="text-sm text-muted-foreground">No executive credentials issued yet.</p>}
        <ul className="space-y-3">
          {credentials.map((credential) => (
            <li key={credential.id} className="space-y-2 rounded-xl border border-border p-4">
              <p className="font-semibold">
                {credential.agent_handle} · {statusOf(credential)}
                <span className="ml-2 text-xs font-normal text-muted-foreground">
                  {credential.credential_kind || "executive"} · prefix {credential.token_prefix}
                </span>
              </p>
              <p className="text-xs text-muted-foreground">
                {(credential.scopes || []).join(" · ")}
                {credential.expires_at ? " · expires " + new Date(credential.expires_at).toLocaleDateString() : " · no expiration"}
              </p>
              {statusOf(credential) === "Active" && (
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={Boolean(busy)}
                    className="min-h-11 rounded-xl border border-border px-4 font-semibold disabled:opacity-50"
                    onClick={() => act(credential, "rotate")}>Rotate</button>
                  <button type="button" disabled={Boolean(busy)}
                    className="min-h-11 rounded-xl border border-destructive/50 px-4 font-semibold disabled:opacity-50"
                    onClick={() => act(credential, "revoke")}>Revoke</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>

      <form onSubmit={publishDelegated} className="space-y-4 rounded-2xl border border-border bg-card p-5">
        <h3 className="text-lg font-semibold">Publish a delegated campaign update</h3>
        <p className="text-sm text-muted-foreground">
          Only when the campaign owner cannot publish themselves. You explicitly
          select the owner and campaign, give a reason, and the action is
          audit-logged before publishing. The update is labelled as shared by an
          administrator on behalf of the creator.
        </p>
        {[
          ["campaign_id", "Campaign ID"], ["owner_id", "Campaign owner ID"],
          ["reason", "Reason (audit-logged)"], ["title", "Update title"],
          ["image_url", "Image URL (optional, https)"],
        ].map(([key, label]) => (
          <label key={key} className="block space-y-1">
            <span className="text-sm font-semibold">{label}</span>
            <input className={field} value={delegated[key]} required={key !== "image_url"}
              onChange={(e) => setDelegated((current) => ({ ...current, [key]: e.target.value }))} />
          </label>
        ))}
        <label className="block space-y-1">
          <span className="text-sm font-semibold">Update text</span>
          <textarea className={field + " py-3"} rows={6} required value={delegated.body}
            onChange={(e) => setDelegated((current) => ({ ...current, body: e.target.value }))} />
        </label>
        <button type="submit" disabled={busy === "delegated"}
          className="min-h-12 rounded-xl bg-primary px-5 font-semibold text-primary-foreground disabled:opacity-50">
          Publish delegated update
        </button>
      </form>
    </section>
  );
}
