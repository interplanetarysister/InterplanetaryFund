import { useEffect, useState } from "react";
import { authClient } from "@/api/auth";
import { AI_CONSENT_FIELDS, hasUnifiedAIConsent, hasMixedLegacyAIConsent } from "@/lib/unifiedAIConsent.mjs";

// One permission for the whole team (owner directive 2026-12-15): a grant
// for ZENITH is a grant for every IFund specialist behind ZENITH, and vice
// versa. The existing backend columns remain for compatibility and are
// always saved together as that single choice; internal least-privilege
// tool limits and money/publish checkpoints still apply per specialist.
const AI_FIELDS = AI_CONSENT_FIELDS;
const COLUMNS = ["owner_id", "default_action", ...AI_FIELDS].join(",");

export default function AIPermissionPreferences() {
  const [enabled, setEnabled] = useState(false);
  const [saved, setSaved] = useState(false);
  const [phase, setPhase] = useState("loading");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    setPhase("loading");
    setError("");
    setMessage("");
    (async () => {
      const client = authClient();
      const { data: identity, error: identityError } = await client.auth.getUser();
      const user = identity?.user;
      if (identityError || !user?.id || user.is_anonymous)
        throw Error("Sign in to manage AI.");
      const { data, error: readError } = await client.from("ifund_ai_permission_preferences")
        .select(COLUMNS).eq("owner_id", user.id).maybeSingle();
      if (readError || (data && data.owner_id !== user.id)) throw Error("Unable to load your saved AI setting.");
      if (!active) return;
      // No record: AI Assistance is ON by default for every account
      // (owner directive 2026-11-26). The switch shows that real state;
      // saving is only needed to record an explicit choice, such as
      // opting out.
      let next = hasUnifiedAIConsent(data, user.id);
      if (hasMixedLegacyAIConsent(data, user.id)) setMessage("Your earlier AI choices were different. AI stays off until you choose On and save.");
      if (!data) {
        next = true;
        setMessage("AI Assistance is on by default for every account. You only need to save if you want to turn it off.");
      }
      setSaved(!data ? true : hasUnifiedAIConsent(data, user.id));
      setEnabled(next);
      setPhase("ready");
    })().catch(cause => {
      if (active) { setError(cause?.message || "Unable to load your AI setting."); setPhase("error"); }
    });
    return () => { active = false; };
  }, [retry]);

  async function save(event) {
    event.preventDefault();
    if (phase !== "ready") return;
    setPhase("saving");
    setMessage("");
    setError("");
    try {
      const client = authClient();
      const {data: identity, error: identityError} = await client.auth.getUser();
      const user = identity?.user;
      if (identityError || !user?.id || user.is_anonymous)
        throw Error("Sign in to save this setting.");
      const payload = {
        owner_id: user.id,
        // Save ALL legacy authorization flags as a single setting. A disabled AI
        // switch must not leave an older narrower AI consent enabled behind it.
        ...Object.fromEntries(AI_FIELDS.map(field => [field, enabled])),
        default_action: enabled ? "ask" : "manual",
        updated_at: new Date().toISOString(),
      };
      const result = await client.from("ifund_ai_permission_preferences")
        .upsert(payload, {onConflict: "owner_id"}).select(COLUMNS).single();
      if (result.error || result.data?.owner_id !== user.id ||
          AI_FIELDS.some(field => result.data[field] !== enabled))
        throw Error("Your AI setting could not be confirmed.");
      const check = await client.from("ifund_ai_permission_preferences")
        .select(COLUMNS).eq("owner_id", user.id).maybeSingle();
      const currentUser = await client.auth.getUser();
      if (check.error || check.data?.owner_id !== user.id ||
          currentUser.error || currentUser.data?.user?.id !== user.id ||
          AI_FIELDS.some(field => check.data[field] !== enabled))
        throw Error("Unable to verify the saved setting. Reload before trying again.");
      setSaved(enabled);
      // Refresh any open agent workspace only after the account setting is verified.
      window.dispatchEvent(new CustomEvent("ifund-ai-consent-changed", {detail:{ownerId:user.id,enabled}}));
      try { sessionStorage.removeItem("ifund-signup-ai-interest-v1"); } catch { /* Optional */ }
      setMessage(enabled ? "AI assistance is on for ZENITH and your whole specialist team." : "AI assistance is off for ZENITH and your whole specialist team.");
    } catch (cause) {
      setError(cause?.message || "Could not save your setting.");
    } finally {
      setPhase("ready");
    }
  }

  const dirty = phase === "ready" && enabled !== saved;
  return <section className="space-y-5 rounded-3xl border border-cyan-500/25 bg-card p-5 sm:p-7" aria-labelledby="ai-permission-heading">
    <header className="space-y-2">
      <h2 id="ai-permission-heading" className="text-2xl font-semibold">AI Assistance</h2>
      <p className="text-sm text-muted-foreground">One choice covers ZENITH and your whole IFund specialist team. You chat with ZENITH; specialists do the work behind it.</p>
    </header>
    {phase === "loading" && <p role="status">Loading your AI setting…</p>}
    {phase === "error" && <p role="alert" className="text-sm text-destructive">{error} <button type="button" className="inline-flex min-h-11 items-center underline" onClick={() => setRetry(value => value + 1)}>Try again</button></p>}
    {(phase === "ready" || phase === "saving") && <form onSubmit={save} className="space-y-5">
      <label className="flex min-h-28 cursor-pointer items-center justify-between gap-4 rounded-2xl border border-border bg-background/70 p-4 transition hover:border-cyan-400/60 sm:p-5">
        <span className="space-y-1">
          <strong className="block text-lg">Let IFund AI help me</strong>
          <span className="block text-sm text-muted-foreground">{enabled ? "AI help is on" : "AI help is off"}</span>
        </span>
        <span className="relative flex shrink-0 items-center">
          <input type="checkbox" role="switch" aria-label="AI Assistance" disabled={phase === "saving"}
            checked={enabled} onChange={event => {setEnabled(event.target.checked); setMessage("");setError("");}}
            className="peer sr-only"/>
          <span aria-hidden="true" className="relative h-9 w-16 rounded-full border-2 border-border bg-muted transition-colors peer-checked:border-cyan-500 peer-checked:bg-cyan-500 peer-focus-visible:outline peer-focus-visible:outline-4 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-cyan-700 dark:peer-focus-visible:outline-cyan-300 peer-disabled:opacity-50">
            <span className={"absolute left-1 top-1 h-6 w-6 rounded-full bg-white shadow transition-transform " + (enabled ? "translate-x-7" : "")}/>
          </span>
        </span>
      </label>
      <details className="ifund-stage-card rounded-xl border border-border p-4 text-sm">
        <summary className="font-semibold">What does this include?</summary>
        <p className="mt-3 text-muted-foreground">When on, ZENITH and every specialist on your team (writing, strategy, finance checks, outreach, growth, connections) can help under this single permission — you never grant access agent by agent. Some tools may need a qualifying plan.</p>
        <p className="mt-2 text-muted-foreground">Inside the team each specialist only gets the tools its job needs. This permission does not automatically post to other websites, send messages, access connected accounts, spend money, or withdraw funds — those always stop for your go-ahead.</p>
        <p className="mt-2 text-muted-foreground">Turn it off whenever you choose. This does not remove content you already saved or disconnect outside accounts.</p>
      </details>
      {dirty && <p className="text-sm text-amber-700 dark:text-amber-300">Change not saved yet.</p>}
      <button type="submit" disabled={phase === "saving"} className="min-h-12 rounded-xl bg-primary px-6 py-3 font-semibold text-primary-foreground disabled:opacity-60">{phase === "saving" ? "Saving…" : "Save AI setting"}</button>
      {message && <p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">{message}</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </form>}
  </section>;
}
