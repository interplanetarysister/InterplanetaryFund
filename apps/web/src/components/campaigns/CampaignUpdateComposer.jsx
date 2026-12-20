import { useState } from "react";
import { authClient } from "@/api/auth";

// Owner campaign-update (transmission) composer. Publishes through
// POST /api/campaigns/:id/updates as the signed-in owner; the server
// verifies ownership. The update then renders on the public campaign
// page under Transmissions.
export default function CampaignUpdateComposer({ campaignId }) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function publish(event) {
    event.preventDefault();
    if (busy) return;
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
      setTitle(""); setBody(""); setImageUrl("");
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
        <span className="text-sm font-semibold">Update text</span>
        <textarea className={field + " py-3"} rows={6} maxLength={5000} required
          value={body} onChange={(e) => setBody(e.target.value)} />
      </label>
      <label className="block space-y-1">
        <span className="text-sm font-semibold">Image URL (optional, https)</span>
        <input className={field} value={imageUrl} inputMode="url"
          onChange={(e) => setImageUrl(e.target.value)} />
      </label>
      <button type="submit" disabled={busy}
        className="min-h-12 rounded-xl bg-primary px-5 font-semibold text-primary-foreground disabled:opacity-50">
        Publish update
      </button>
    </form>
  );
}
