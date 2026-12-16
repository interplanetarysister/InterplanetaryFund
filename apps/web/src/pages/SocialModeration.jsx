import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { moderationQueue, moderatePost } from "@/lib/socialCommunity";

export default function SocialModeration() {
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notes, setNotes] = useState({});
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try { setReports(await moderationQueue()); }
    catch (cause) { setError(cause.message || "Review queue unavailable."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  async function decide(report, action) {
    setBusy(report.id); setError("");
    try {
      await moderatePost(report.id, action, report.archive, notes[report.id] || "");
      await load();
    } catch (cause) { setError(cause.message); }
    finally { setBusy(""); }
  }
  return <section className="mx-auto max-w-4xl space-y-6 px-4 py-8">
    <header className="space-y-2"><h2 className="font-display text-3xl font-bold">Community moderation</h2>
      <p className="text-muted-foreground">Post reports from members. Open reports temporarily hide the original post until an administrator reviews it.</p>
      <Link className="inline-flex min-h-11 items-center text-primary underline" to="/inbox">Back to inbox</Link></header>
    <button type="button" onClick={load} className="min-h-11 rounded-xl border px-4 py-2" disabled={loading}>Refresh reports</button>
    {loading && <p role="status">Loading moderation queue…</p>}
    {error && <p role="alert" className="text-destructive">{error}</p>}
    {!loading && !reports.length && <p>No reports available.</p>}
    <div className="space-y-4">{reports.map(item => <article className="space-y-3 rounded-2xl border border-border bg-card p-5" key={item.id}>
      <p className="text-xs text-muted-foreground">{item.created_at && new Date(item.created_at).toLocaleString()} · {item.status}</p>
      <h3 className="font-semibold">Reported post</h3><p className="whitespace-pre-wrap break-words">{item.body}</p>
      <h4 className="font-semibold">Report explanation</h4><p className="whitespace-pre-wrap break-words">{item.reason}</p>
      {item.status === "open" && <div className="space-y-3">
        <label className="block text-sm font-medium">Moderation note (required for removal)
          <textarea rows={2} maxLength={500} value={notes[item.id] || ""}
            onChange={event => setNotes(current => ({...current,[item.id]:event.target.value}))}
            className="mt-2 w-full rounded-lg border border-input bg-background p-3"
            placeholder="Explain the decision for the moderation audit…" />
        </label>
        <div className="flex flex-wrap gap-3">
        <button disabled={!!busy} onClick={() => decide(item,"restore")} className="min-h-11 rounded-xl border border-border px-4">Restore post</button>
        <button disabled={!!busy || (notes[item.id] || "").trim().length < 10} onClick={() => decide(item,"remove")} className="min-h-11 rounded-xl bg-destructive px-4 text-destructive-foreground">Remove post</button>
      </div></div>}
    </article>)}</div>
  </section>;
}
