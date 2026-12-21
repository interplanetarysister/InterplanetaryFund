import { useCallback, useEffect, useRef, useState } from "react";
import { authClient } from "@/api/auth";

// User-issued credentials that let the member's own agent (ZENITH) post to
// the IFund feed as the member. The token is returned by the server exactly
// once, at issue time: it lives only in this component's memory until the
// member presses Done, is never stored, and is never logged.
const SCOPE_WORDS = {
  "feed:post": "Post to your IFund feed",
  "social:post": "Post to your IFund feed",
  "post:create": "Create feed posts",
  "feed:draft": "Save feed drafts for your review",
  "social:draft": "Save feed drafts for your review",
  "draft:create": "Save drafts for your review",
};

function scopeWords(scopes) {
  const list = Array.isArray(scopes)
    ? scopes
    : typeof scopes === "string"
      ? scopes.split(/[\s,]+/).filter(Boolean)
      : scopes && typeof scopes === "object"
        ? Object.keys(scopes).filter(key => scopes[key])
        : [];
  if (!list.length) return "Feed posting";
  return list
    .map(scope => SCOPE_WORDS[scope] || String(scope).replace(/[_:-]+/g, " "))
    .join(" · ");
}

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date);
}

function credentialStatus(credential) {
  if (credential.revoked_at) return "Revoked";
  if (credential.expires_at && new Date(credential.expires_at).getTime() <= Date.now())
    return "Expired";
  return "Active";
}

async function credentialsJson(path, options = {}) {
  const { data, error } = await authClient().auth.getSession();
  if (error || !data?.session?.access_token)
    throw new Error("Sign in again, then return here to manage agent access.");
  const result = await fetch(path, {
    ...options,
    headers: { Authorization: "Bearer " + data.session.access_token, ...(options.headers || {}) },
  });
  const payload = await result.json().catch(() => ({}));
  if (!result.ok) throw new Error(payload.error || "Agent access could not be reached. Try again.");
  return payload;
}

export default function AgentSocialCredentials() {
  const [credentials, setCredentials] = useState([]);
  const [autoPostEligible, setAutoPostEligible] = useState(false);
  const [phase, setPhase] = useState("loading");
  const [busy, setBusy] = useState("");
  const [expiresInDays, setExpiresInDays] = useState(30);
  const [issuedToken, setIssuedToken] = useState("");
  const [tokenNotice, setTokenNotice] = useState("");
  const [confirmRevokeId, setConfirmRevokeId] = useState(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const tokenRef = useRef(null);

  const load = useCallback(async () => {
    setPhase("loading");
    setError("");
    try {
      const payload = await credentialsJson("/api/agent-credentials");
      setCredentials(Array.isArray(payload.credentials) ? payload.credentials : []);
      setAutoPostEligible(payload.auto_post_eligible === true);
      setPhase("ready");
    } catch (cause) {
      setError(cause?.message || "Unable to load your agent credentials.");
      setPhase("error");
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  async function issue(event) {
    event.preventDefault();
    if (busy) return;
    setBusy("issue");
    setMessage("");
    setError("");
    try {
      const payload = await credentialsJson("/api/agent-credentials", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          agent_handle: "nexus",
          expires_in_days: expiresInDays,
          rate_limit_per_hour: 60,
        }),
      });
      if (!payload.token) throw new Error("The new credential could not be confirmed. Reload before trying again.");
      const credential = payload.credential && typeof payload.credential === "object"
        ? payload.credential
        : payload;
      setCredentials(current => [
        credential,
        ...current.filter(item => item.id !== credential.id),
      ]);
      if (typeof payload.auto_post_eligible === "boolean")
        setAutoPostEligible(payload.auto_post_eligible);
      setTokenNotice(typeof payload.token_notice === "string" ? payload.token_notice : "");
      setIssuedToken(payload.token);
      setMessage("New agent credential created. Copy the token now — it is shown once.");
    } catch (cause) {
      setError(cause?.message || "Could not create a credential.");
    } finally {
      setBusy("");
    }
  }

  async function copyToken() {
    try {
      await navigator.clipboard.writeText(issuedToken);
      setMessage("Token copied. Save it in your password manager.");
    } catch {
      tokenRef.current?.select();
      setMessage("Copy did not work here — the token is selected; copy it manually.");
    }
  }

  function hideToken() {
    setIssuedToken("");
    setTokenNotice("");
    setMessage("Token hidden. It cannot be shown again — issue a new credential if you lose it.");
  }

  async function revoke(credential) {
    if (busy) return;
    setBusy("revoke:" + credential.id);
    setMessage("");
    setError("");
    try {
      const payload = await credentialsJson(
        "/api/agent-credentials/" + encodeURIComponent(credential.id) + "/revoke",
        { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" },
      );
      const updated = payload.credential && typeof payload.credential === "object"
        ? payload.credential
        : { ...credential, revoked_at: new Date().toISOString() };
      setCredentials(current => current.map(item => item.id === credential.id ? updated : item));
      setConfirmRevokeId(null);
      setMessage("Credential revoked. That agent can no longer post as you.");
    } catch (cause) {
      setError(cause?.message || "Could not revoke that credential.");
    } finally {
      setBusy("");
    }
  }

  return <section className="space-y-5 rounded-3xl border border-cyan-500/25 bg-card p-5 sm:p-7" aria-labelledby="agent-credentials-heading">
    <header className="space-y-2">
      <h2 id="agent-credentials-heading" className="text-2xl font-semibold">Agent posting access</h2>
      <p className="text-sm text-muted-foreground">
        Give ZENITH a key to post on the IFund feed as you. Revoke it anytime.
      </p>
      <p className="text-sm text-muted-foreground">
        Automated posting is a Premium feature.{" "}
        {autoPostEligible
          ? "Your plan includes it, so an active credential can post for you."
          : "On your current plan a credential is draft-only: your agent can prepare posts, and you review and publish each one yourself."}
      </p>
    </header>

    <div aria-live="polite">
      {message && <p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">{message}</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>

    {issuedToken && <div className="space-y-3 rounded-2xl border border-amber-500/50 bg-background/70 p-4">
      <p className="font-semibold">Your new token — shown once</p>
      <p className="text-sm text-muted-foreground">
        Copy it now and save it in your password manager. It will not be shown again.
        {tokenNotice ? " " + tokenNotice : ""}
      </p>
      <label className="block space-y-1">
        <span className="text-sm font-semibold">Agent token (shown once)</span>
        <input ref={tokenRef} type="text" readOnly value={issuedToken}
          autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false}
          onFocus={event => event.target.select()}
          className="min-h-12 w-full rounded-xl border border-border bg-card px-3 font-mono text-sm"/>
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={copyToken}
          className="min-h-12 rounded-xl bg-primary px-5 py-3 font-semibold text-primary-foreground">
          Copy token
        </button>
        <button type="button" onClick={hideToken}
          className="min-h-12 rounded-xl border border-border bg-card px-5 py-3 font-semibold">
          Done — hide token
        </button>
      </div>
    </div>}

    {phase === "loading" && <p role="status">Loading your agent credentials…</p>}
    {phase === "error" && <button type="button" onClick={load}
      className="min-h-12 rounded-xl border border-border bg-card px-5 py-3 font-semibold">
      Try again
    </button>}

    {phase === "ready" && <>
      {credentials.length === 0
        ? <p className="text-sm text-muted-foreground">No agent credentials yet.</p>
        : <ul className="space-y-3">
            {credentials.map(credential => {
              const status = credentialStatus(credential);
              const confirming = confirmRevokeId === credential.id;
              return <li key={credential.id}
                className="space-y-2 rounded-2xl border border-border bg-background/70 p-4">
                <p className="flex flex-wrap items-center gap-2">
                  <strong className="capitalize">{credential.agent_handle || "nexus"}</strong>
                  <span className={"rounded-full px-2 py-0.5 text-xs font-semibold " + (status === "Active"
                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                    : "bg-muted text-muted-foreground")}>{status}</span>
                </p>
                <p className="text-sm text-muted-foreground">{scopeWords(credential.scopes)}</p>
                <p className="text-sm text-muted-foreground">
                  Expires {formatDate(credential.expires_at)} · Last used{" "}
                  {credential.last_used_at ? formatDate(credential.last_used_at) : "never"}
                  {credential.rate_limit_per_hour
                    ? " · Up to " + credential.rate_limit_per_hour + " posts/hour"
                    : ""}
                </p>
                {status === "Active" && !confirming && <button type="button"
                  onClick={() => setConfirmRevokeId(credential.id)}
                  aria-label={"Revoke " + (credential.agent_handle || "nexus") + " credential expiring " + formatDate(credential.expires_at)}
                  className="min-h-11 rounded-xl border border-border bg-card px-4 py-2 font-semibold">
                  Revoke
                </button>}
                {status === "Active" && confirming && <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold">Revoke this credential?</span>
                  <button type="button" disabled={busy === "revoke:" + credential.id}
                    onClick={() => revoke(credential)}
                    className="min-h-11 rounded-xl bg-destructive px-4 py-2 font-semibold text-destructive-foreground disabled:opacity-60">
                    {busy === "revoke:" + credential.id ? "Revoking…" : "Yes, revoke"}
                  </button>
                  <button type="button" disabled={busy === "revoke:" + credential.id}
                    onClick={() => setConfirmRevokeId(null)}
                    className="min-h-11 rounded-xl border border-border bg-card px-4 py-2 font-semibold">
                    Cancel
                  </button>
                </div>}
              </li>;
            })}
          </ul>}

      <form onSubmit={issue} className="flex flex-wrap items-end gap-3">
        <label className="space-y-1">
          <span className="block text-sm font-semibold">Expires in</span>
          <select value={expiresInDays} onChange={event => setExpiresInDays(Number(event.target.value))}
            aria-label="Credential expiry"
            className="min-h-12 rounded-xl border border-border bg-card px-3 font-semibold">
            <option value={30}>30 days</option>
            <option value={90}>90 days</option>
          </select>
        </label>
        <button type="submit" disabled={busy === "issue" || Boolean(issuedToken)}
          className="min-h-12 rounded-xl bg-primary px-6 py-3 font-semibold text-primary-foreground disabled:opacity-60">
          {busy === "issue" ? "Creating…" : "Issue credential"}
        </button>
      </form>
      {issuedToken && <p className="text-sm text-muted-foreground">Save the token above, then press Done before issuing another.</p>}
    </>}
  </section>;
}
