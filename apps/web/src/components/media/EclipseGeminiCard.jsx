import { useCallback, useEffect, useState } from "react";
import { authClient } from "@/api/auth";
import {
  BYOK_STORAGE_TEXT,
  GEMINI_KEY_PAGE_LABEL,
  GEMINI_KEY_PAGE_URL,
  IMAGE_NEXT_SLICE_TEXT,
  appCheckLabel,
  connectGeminiKey,
  disconnectGeminiKey,
  fetchGeminiStatus,
  geminiErrorText,
  generateWithGemini,
  isQuotaError,
  quotaHonestyText,
  statusLabel,
  validateKeyInput,
} from "@/lib/eclipseGemini.mjs";
import { readFirebaseConfig, firebaseCreationsStatus } from "@/lib/firebaseCreations.mjs";

// Eclipse Studio — Gemini card (Connections). Prompt assist works here.
// Studio image generation runs free on Cloudflare Workers AI (FLUX);
// Gemini image models are BYOK-only (platform free-tier limit 0), so
// no platform Gemini image generation is offered. The member's key is
// sent once to the server, cleared from this form immediately, and never kept in
// browser storage — only the server's masked hint is shown back.
async function memberToken() {
  const { data, error } = await authClient().auth.getSession();
  if (error || !data?.session?.access_token)
    throw new Error("Sign in again, then return here to use Gemini.");
  return data.session.access_token;
}

export default function EclipseGeminiCard() {
  const [status, setStatus] = useState(null);
  const [phase, setPhase] = useState("loading");
  const [keyInput, setKeyInput] = useState("");
  const [prompt, setPrompt] = useState("");
  const [resultText, setResultText] = useState("");
  const [quotaNote, setQuotaNote] = useState("");
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [quotaHit, setQuotaHit] = useState(false);

  const load = useCallback(async () => {
    setPhase("loading");
    setError("");
    try {
      setStatus(await fetchGeminiStatus({ getToken: memberToken }));
      setPhase("ready");
    } catch (cause) {
      setError(geminiErrorText(cause));
      setPhase("error");
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const enabled = status?.enabled === true;
  const byokConnected = status?.byok?.connected === true;
  const canGenerate = enabled && (byokConnected || status?.platformConfigured === true);

  async function submitKey(event) {
    event.preventDefault();
    const checked = validateKeyInput(keyInput);
    // Clear the field before any network call so the key never lingers
    // in component state, whatever happens next.
    setKeyInput("");
    if (!checked.ok) { setError(checked.error); return; }
    setBusy("key");
    setError("");
    setMessage("");
    try {
      const saved = await connectGeminiKey(checked.value, { getToken: memberToken });
      setStatus((current) => ({
        ...(current || {}),
        byok: { connected: true, hint: saved.hint || "" },
      }));
      setMessage("Your Gemini key is connected. Only its masked hint is shown here.");
    } catch (cause) {
      setError(geminiErrorText(cause));
    } finally {
      setBusy("");
    }
  }

  async function disconnect() {
    setBusy("disconnect");
    setError("");
    setMessage("");
    try {
      await disconnectGeminiKey({ getToken: memberToken });
      setStatus((current) => ({ ...(current || {}), byok: { connected: false, hint: "" } }));
      setMessage("Your Gemini key was removed from IFund.");
    } catch (cause) {
      setError(geminiErrorText(cause));
    } finally {
      setBusy("");
    }
  }

  async function generate(event) {
    event.preventDefault();
    setBusy("generate");
    setError("");
    setMessage("");
    setQuotaHit(false);
    try {
      const result = await generateWithGemini(
        { kind: "text", prompt },
        { getToken: memberToken },
      );
      setResultText(result.text || "");
      setQuotaNote(result.quotaNote || "");
      if (!result.text) setError("Gemini returned no text. Try rewording your prompt.");
    } catch (cause) {
      setQuotaHit(isQuotaError(cause));
      setError(geminiErrorText(cause));
    } finally {
      setBusy("");
    }
  }

  async function copyResult() {
    try {
      await navigator.clipboard.writeText(resultText);
      setMessage("Copied. Paste it into your studio prompt.");
    } catch {
      setError("Copy was blocked by the browser. Select the text and copy it manually.");
    }
  }

  return (
    <section
      aria-labelledby="eclipse-gemini-heading"
      className="space-y-5 rounded-3xl border border-cyan-500/25 bg-card p-5 sm:p-7"
    >
      <div className="space-y-2">
        <h3 id="eclipse-gemini-heading" className="text-2xl font-semibold">
          Eclipse Studio — Gemini
        </h3>
        <p className="text-sm text-muted-foreground">
          Free Gemini help for writing stronger image and video prompts in
          Eclipse Studio. {quotaHonestyText(status)}
        </p>
        <p className="text-sm font-medium" role="status">{statusLabel(status)}</p>
        {phase === "ready" && (
          <ul className="space-y-1 text-sm text-muted-foreground">
            <li>
              Platform key: {status?.platformConfigured ? "configured" : "not configured yet"}
            </li>
            <li>
              Your key: {byokConnected
                ? `connected${status?.byok?.hint ? ` (${status.byok.hint})` : ""}`
                : "not connected"}
            </li>
            <li>
              Saved creations: {firebaseCreationsStatus(readFirebaseConfig(import.meta.env)).message}
            </li>
            <li>{appCheckLabel(status)}</li>
          </ul>
        )}
        {enabled && (
          <p className="text-sm text-muted-foreground">{IMAGE_NEXT_SLICE_TEXT}</p>
        )}
      </div>

      <div aria-live="polite">
        {message && <p role="status" className="text-sm">{message}</p>}
        {error && (
          <p role="alert" className={quotaHit
            ? "rounded-xl border border-amber-500/40 p-3 text-sm"
            : "text-sm text-destructive"}>
            {error}
          </p>
        )}
      </div>

      {phase === "loading" && (
        <p className="text-sm text-muted-foreground">Checking Gemini status…</p>
      )}
      {phase === "error" && (
        <button type="button" onClick={load}
          className="min-h-11 rounded-xl border border-border bg-card px-4 font-semibold">
          Try again
        </button>
      )}

      {phase === "ready" && (
        <details className="rounded-2xl border border-border bg-background/70 p-4" open={!byokConnected}>
          <summary className="min-h-11 cursor-pointer font-semibold">
            {byokConnected ? "Replace or remove your key" : "Connect your free key"}
          </summary>
          <div className="mt-3 space-y-3">
            <p className="text-sm text-muted-foreground">
              Get a free key from Google AI Studio:{" "}
              <a className="text-primary underline" href={GEMINI_KEY_PAGE_URL}
                target="_blank" rel="noreferrer">
                {GEMINI_KEY_PAGE_LABEL}
              </a>
              . {BYOK_STORAGE_TEXT}
            </p>
            <form onSubmit={submitKey} className="space-y-3">
              <label className="block text-sm font-medium" htmlFor="eclipse-gemini-key">
                Gemini API key
              </label>
              <input
                id="eclipse-gemini-key"
                type="password"
                autoComplete="off"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                value={keyInput}
                onChange={(event) => setKeyInput(event.target.value)}
                placeholder="Paste your key"
                className="min-h-11 w-full rounded-xl border border-border bg-card px-3 text-base"
              />
              <div className="flex flex-wrap gap-2">
                <button type="submit" disabled={busy === "key"}
                  className="min-h-11 rounded-xl bg-primary px-4 font-semibold text-primary-foreground disabled:opacity-60">
                  {busy === "key" ? "Connecting…" : byokConnected ? "Replace key" : "Connect key"}
                </button>
                {byokConnected && (
                  <button type="button" onClick={disconnect} disabled={busy === "disconnect"}
                    className="min-h-11 rounded-xl border border-border bg-card px-4 font-semibold disabled:opacity-60">
                    {busy === "disconnect" ? "Removing…" : "Disconnect"}
                  </button>
                )}
              </div>
            </form>
          </div>
        </details>
      )}

      {phase === "ready" && (
        <details className="rounded-2xl border border-border bg-background/70 p-4" open={canGenerate}>
          <summary className="min-h-11 cursor-pointer font-semibold">
            Prompt assist
          </summary>
          <div className="mt-3 space-y-3">
            {!enabled && (
              <p className="text-sm text-muted-foreground">
                Prompt assist opens when Gemini is switched on. Nothing is
                generated until then.
              </p>
            )}
            {enabled && !canGenerate && (
              <p className="text-sm text-muted-foreground">
                Connect your free key above to start. Until a key is
                configured, prompt assist cannot generate.
              </p>
            )}
            <form onSubmit={generate} className="space-y-3">
              <label className="block text-sm font-medium" htmlFor="eclipse-gemini-prompt">
                What should Gemini help you write?
              </label>
              <textarea
                id="eclipse-gemini-prompt"
                rows={4}
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                placeholder="Describe the image or video prompt you want help writing…"
                className="w-full rounded-xl border border-border bg-card px-3 py-2 text-base"
              />
              <button type="submit" disabled={!canGenerate || busy === "generate"}
                className="min-h-11 rounded-xl bg-primary px-4 font-semibold text-primary-foreground disabled:opacity-60">
                {busy === "generate" ? "Generating…" : "Generate"}
              </button>
            </form>
            {resultText && (
              <div className="space-y-2">
                <p className="whitespace-pre-wrap rounded-xl border border-border bg-card p-3 text-sm">
                  {resultText}
                </p>
                {quotaNote && (
                  <p className="text-xs text-muted-foreground">{quotaNote}</p>
                )}
                <button type="button" onClick={copyResult}
                  className="min-h-11 rounded-xl border border-border bg-card px-4 font-semibold">
                  Copy result
                </button>
              </div>
            )}
          </div>
        </details>
      )}
    </section>
  );
}
