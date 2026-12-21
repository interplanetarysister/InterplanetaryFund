import { useState } from "react";
import { authClient } from "@/api/auth";
import { loadOwnerCampaign } from "@/api/ownerCampaigns";
import { requestFieldAdjust } from "@/api/campaignDraft";

// Owner campaign-update (transmission) composer. Publishes through
// POST /api/campaigns/:id/updates as the signed-in owner; the server
// verifies ownership. The update then renders on the public campaign
// page under Transmissions.
//
// "Draft with AI" reuses the existing campaign-preview writing gateway
// (requestFieldAdjust, the same authed route as the creator's field AI) —
// no agent action runs and nothing publishes: the result only fills the
// update text for the owner to edit, and publishing stays the explicit
// Publish update click below. The draft works from the owner's own notes
// about what changed, so it never invents progress; when the account gets
// the free outline instead of a model, the label says so.
export default function CampaignUpdateComposer({ campaignId }) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const [draftNote, setDraftNote] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function draftWithAi() {
    if (busy || drafting) return;
    const seed = notes.trim() || body.trim();
    if (!seed) {
      setError("Add a few notes about what changed first — the draft works from your own words and never invents progress.");
      return;
    }
    setDrafting(true); setMessage(""); setError(""); setDraftNote("");
    try {
      // Owner-checked campaign context for the draft; a campaign this
      // account does not own fails here before any generation runs.
      const campaign = await loadOwnerCampaign(authClient(), campaignId);
      const head = ("Write a short campaign update (transmission) for supporters"
        + (campaign.title ? ` of "${campaign.title}"` : "")
        + ". Organizer notes about what changed: " + seed).slice(0, 1100);
      const context = campaign.summary ? `\nCampaign summary: ${campaign.summary}` : "";
      const result = await requestFieldAdjust(authClient(), {
        details: (head + context).slice(0, 1500),
        beneficiary: "",
        need: "",
        cause: campaign.category || "",
        goal: campaign.goal_amount,
        field: "story",
        adjust: "regenerate",
        currentText: "",
        campaign_id: campaignId,
      });
      const text = typeof result?.text === "string" ? result.text.trim() : "";
      if (!text) throw new Error("The writing assistant returned an empty draft. Your text is unchanged.");
      setBody(text.slice(0, 5000));
      if (result?.ai_inference === true) window.dispatchEvent(new Event("ifund-ai-creation-completed"));
      setDraftNote(result?.assistance === "outline" || result?.ai_inference !== true
        ? "Free outline draft filled in — no AI model wrote this. Edit it, then choose Publish update when it is ready. Nothing is published yet."
        : "AI draft filled in from your notes. Edit it, then choose Publish update when it is ready. Nothing is published yet.");
    } catch (cause) {
      setError(cause?.message || "Could not draft your update. Your text is unchanged.");
    } finally { setDrafting(false); }
  }

  async function publish(event) {
    event.preventDefault();
    // This composer renders inside the workspace form; publishing a
    // transmission must never also trigger the workspace save.
    event.stopPropagation();
    if (busy || drafting) return;
    setBusy(true); setMessage(""); setError("");
    try {
      const { data, error: sessionError } = await authClient().auth.getSession();
      if (sessionError || !data?.session?.access_token)
        throw new Error("Sign in again, then publish your update.");
      const result = await fetch("/api/campaigns/" + encodeURIComponent(campaignId) + "/updates", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + data.session.access_token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: title.trim(),
          body: body.trim(),
          client_request_id: crypto.randomUUID(),
          ...(imageUrl.trim() ? { image_url: imageUrl.trim() } : {}),
        }),
      });
      const payload = await result.json().catch(() => ({}));
      if (!result.ok) throw new Error(payload.error || "Your update could not be published.");
      setTitle(""); setBody(""); setImageUrl(""); setNotes(""); setDraftNote("");
      setMessage("Update published — it now appears under Transmissions on your campaign page.");
    } catch (cause) {
      setError(cause?.message || "Your update could not be published.");
    } finally { setBusy(false); }
  }

  const field = "min-h-12 w-full rounded-xl border border-border bg-card px-3";
  return (
    <form onSubmit={publish} className="space-y-4 rounded-2xl border border-border bg-card p-5"
      aria-label="Publish a campaign update">
      <h3 className="text-lg font-semibold">Publish an update (transmission)</h3>
      <p className="text-sm text-muted-foreground">
        Supporters see this on your campaign page under Transmissions.
      </p>
      <div aria-live="polite">
        {message && <p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">{message}</p>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </div>
      <label className="block space-y-1">
        <span className="text-sm font-semibold">Update title</span>
        <input className={field} value={title} maxLength={160} required
          onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label className="block space-y-1">
        <span className="text-sm font-semibold">What changed? (notes for your draft — not published)</span>
        <textarea className={field + " py-3"} rows={3} maxLength={1000}
          value={notes} onChange={(e) => setNotes(e.target.value)} />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={draftWithAi} disabled={busy || drafting}
          className="min-h-12 rounded-xl border border-border px-5 font-semibold disabled:opacity-50">
          {drafting ? "Drafting…" : "Draft with AI"}
        </button>
        <span className="text-sm text-muted-foreground">
          Fills the update text from your notes for you to edit. It never publishes on its own.
        </span>
      </div>
      {draftNote && <p role="status" className="text-sm text-muted-foreground">{draftNote}</p>}
      <label className="block space-y-1">
        <span className="text-sm font-semibold">Update text</span>
        <textarea className={field + " py-3"} rows={6} maxLength={5000} required
          value={body} onChange={(e) => setBody(e.target.value)} />
      </label>
      <label className="block space-y-1">
        <span className="text-sm font-semibold">Image URL (optional, https)</span>
        <input className={field} value={imageUrl} inputMode="url"
          onChange={(e) => setImageUrl(e.target.value)} />
      </label>
      <button type="submit" disabled={busy || drafting}
        className="min-h-12 rounded-xl bg-primary px-5 font-semibold text-primary-foreground disabled:opacity-50">
        Publish update
      </button>
    </form>
  );
}
