import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { authClient } from "@/api/auth";
import CollapsibleSection from "@/components/ui/CollapsibleSection";
import { listIssues, reportIssue, issueStatusLabel } from "@/lib/issueLifecycle.mjs";
import { Wrench } from "lucide-react";

// Member issue reporting + repair status, for every signed-in member.
// The server records the report, notifies super_admins, and sends a
// repair confirmation ONLY after the repair is verified with a proof
// link -- this card never claims a fix on its own.
export default function IssueReportCard() {
  const [title, setTitle] = useState("");
  const [detail, setDetail] = useState("");
  const [issues, setIssues] = useState([]);
  const [phase, setPhase] = useState("loading");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const alive = useRef(true);
  const lock = useRef(false);

  const load = useCallback(async () => {
    try {
      const rows = await listIssues(authClient());
      if (alive.current) { setIssues(rows); setPhase("ready"); }
      return rows;
    } catch (cause) {
      if (alive.current) {
        setPhase("error");
        setError(cause?.message || "Issues could not be loaded.");
      }
      return null;
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    void load();
    return () => { alive.current = false; };
  }, [load]);

  async function submit(event) {
    event.preventDefault();
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(""); setNotice("");
    try {
      const id = await reportIssue(authClient(), { title, detail });
      const rows = await load();
      if (rows && !rows.some((row) => row.id === id))
        throw new Error("Your report was recorded but is not visible yet. Refresh to check before reporting again.");
      if (alive.current) {
        setTitle(""); setDetail("");
        setNotice("Reported — status: Found. You'll get a confirmation here only after the repair is verified with a proof link.");
      }
    } catch (cause) {
      if (alive.current) setError(cause?.message || "The issue could not be reported.");
    } finally {
      lock.current = false;
      if (alive.current) setBusy(false);
    }
  }

  return <CollapsibleSection title="Report an issue" accent="amber"
    headingId="report-issue" defaultOpen={false} storageKey="report-issue"
    description="Something broken? Report it and track the repair here.">
    <form onSubmit={submit} className="mt-4 space-y-3">
      <div>
        <label htmlFor="issue-title" className="text-sm font-semibold">What's broken?</label>
        <input id="issue-title" type="text" value={title} maxLength={200} required
          onChange={(event) => setTitle(event.target.value)}
          placeholder="Short title, e.g. Mail badge never clears"
          className="mt-1 min-h-11 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm" />
      </div>
      <div>
        <label htmlFor="issue-detail" className="text-sm font-semibold">Detail <span className="font-normal text-muted-foreground">(optional)</span></label>
        <textarea id="issue-detail" value={detail} maxLength={4000} rows={3}
          onChange={(event) => setDetail(event.target.value)}
          placeholder="What happened, and what you expected instead. Never include passwords or codes."
          className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm" />
      </div>
      <button type="submit" disabled={busy}
        className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50">
        <Wrench aria-hidden="true" className="h-4 w-4" />
        {busy ? "Reporting…" : "Report issue"}
      </button>
    </form>
    {notice && <p role="status" className="mt-3 rounded-xl border border-primary/30 bg-primary/5 p-3 text-sm">{notice}</p>}
    {error && <p role="alert" className="mt-3 rounded-lg border border-destructive/40 p-3 text-sm text-destructive">{error}</p>}
    <div className="mt-5">
      <h3 className="text-sm font-semibold">Reported issues</h3>
      {phase === "loading" && <p role="status" className="mt-2 text-sm text-muted-foreground">Loading issues…</p>}
      {phase === "error" && <button type="button" onClick={load}
        className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold underline">Retry loading issues</button>}
      {phase === "ready" && issues.length === 0 &&
        <p className="mt-2 text-sm text-muted-foreground">No issues reported yet.</p>}
      {phase === "ready" && issues.length > 0 && <ul className="mt-2 space-y-2">
        {issues.map((issue) => <li key={issue.id}
          className="rounded-xl border border-border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold">{issue.title}</span>
            <span className="rounded-full border border-border px-2 py-0.5 text-xs font-semibold">
              {issueStatusLabel(issue.status)}</span>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Reported {new Date(issue.createdAt).toLocaleString()}
            {issue.verifiedAt && <> · Verified {new Date(issue.verifiedAt).toLocaleString()}</>}
          </p>
          {issue.status === "verified" && issue.verificationNote &&
            <p className="mt-2 text-sm text-muted-foreground">{issue.verificationNote}</p>}
          {issue.proofDestination &&
            <Link to={issue.proofDestination}
              className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold underline">
              See the proof</Link>}
        </li>)}
      </ul>}
    </div>
  </CollapsibleSection>;
}
