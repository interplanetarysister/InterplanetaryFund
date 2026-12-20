import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { authClient } from "@/api/auth";
import {
  listIssues, transitionIssue, issueStatusLabel, validateProofLink,
  RECOMMENDED_PROOF_PATHS,
} from "@/lib/issueLifecycle.mjs";

// Super-admin issue queue (Admin audit tab; the /admin?tab=audit notice
// link lands here). Transitions are enforced server-side. Repair
// confirmations are sent by the server ONLY on the verified transition,
// which requires an allowlist-safe internal proof link and a
// verification note -- repairing/repaired send nothing.
export default function AdminIssueQueue() {
  const [issues, setIssues] = useState([]);
  const [phase, setPhase] = useState("loading");
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [proofById, setProofById] = useState({});
  const [noteById, setNoteById] = useState({});
  const alive = useRef(true);
  const lock = useRef(false);

  const load = useCallback(async () => {
    try {
      const rows = await listIssues(authClient());
      if (alive.current) {
        setIssues(rows); setPhase("ready");
        setProofById((current) => Object.fromEntries(rows.map((row) => [
          row.id, current[row.id] ?? row.proofUrl ?? "/notifications"])));
      }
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

  async function move(issue, status) {
    if (lock.current) return;
    lock.current = true; setBusy(issue.id + status); setError(""); setNotice("");
    try {
      await transitionIssue(authClient(), issue, {
        status,
        proofUrl: proofById[issue.id],
        note: noteById[issue.id],
      });
      const rows = await load();
      if (rows && !rows.some((row) => row.id === issue.id && row.status === status))
        throw new Error("The server accepted the change but the list does not show it yet. Refresh before retrying.");
      if (alive.current)
        setNotice(status === "verified"
          ? `“${issue.title}” verified. The server has sent the repair confirmation with your proof link.`
          : `“${issue.title}” is now ${issueStatusLabel(status).toLowerCase()}. No confirmation is sent until it is verified.`);
    } catch (cause) {
      if (alive.current) setError(cause?.message || "The status change failed.");
    } finally {
      lock.current = false;
      if (alive.current) setBusy("");
    }
  }

  return <section className="rounded-2xl border border-border bg-card p-5"
    aria-label="Reported issues and repair status">
    <h3 className="text-xl font-semibold">Reported issues</h3>
    <p className="mt-1 text-sm text-muted-foreground">
      Move each issue found → repairing → repaired → verified. Confirmations
      are sent by the server only when an issue is verified, with your proof
      link and verification note — earlier steps send nothing.
    </p>
    {notice && <p role="status" className="mt-3 rounded-xl border border-primary/30 bg-primary/5 p-3 text-sm">{notice}</p>}
    {error && <p role="alert" className="mt-3 rounded-lg border border-destructive/40 p-3 text-sm text-destructive">{error}</p>}
    {phase === "loading" && <p role="status" className="mt-3 text-sm">Loading issues…</p>}
    {phase === "error" && <button type="button" onClick={load}
      className="mt-3 inline-flex min-h-11 items-center text-sm font-semibold underline">Retry loading issues</button>}
    {phase === "ready" && issues.length === 0 &&
      <p className="mt-3 text-sm text-muted-foreground">No issues have been reported.</p>}
    {phase === "ready" && issues.length > 0 && <ul className="mt-4 space-y-3">
      {issues.map((issue) => {
        const proof = proofById[issue.id] ?? "";
        const proofCheck = validateProofLink(proof);
        return <li key={issue.id} className="rounded-xl border border-border p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold">{issue.title}</span>
            <span className="rounded-full border border-border px-2 py-0.5 text-xs font-semibold">
              {issueStatusLabel(issue.status)}</span>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Reported {new Date(issue.createdAt).toLocaleString()}
            {issue.verifiedAt && <> · Verified {new Date(issue.verifiedAt).toLocaleString()}</>}
          </p>
          {issue.status === "verified" ? <>
            {issue.verificationNote &&
              <p className="mt-2 text-sm text-muted-foreground">{issue.verificationNote}</p>}
            {issue.proofDestination &&
              <Link to={issue.proofDestination}
                className="mt-1 inline-flex min-h-11 items-center text-sm font-semibold underline">
                See the proof</Link>}
          </> : <>
            <div className="mt-3 flex flex-wrap gap-2">
              {["repairing", "repaired"].map((status) =>
                <button key={status} type="button"
                  disabled={Boolean(busy) || issue.status === status}
                  onClick={() => move(issue, status)}
                  className="inline-flex min-h-11 items-center rounded-xl border border-border px-4 py-2 text-sm font-semibold disabled:opacity-50">
                  {busy === issue.id + status ? "Saving…" : `Mark ${status}`}
                </button>)}
            </div>
            <details className="mt-3">
              <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-semibold underline underline-offset-4">
                Verify repair (sends the confirmation)</summary>
              <div className="mt-2 space-y-3">
                <div>
                  <label htmlFor={`issue-proof-${issue.id}`} className="text-sm font-semibold">
                    Proof link (internal page showing the fix)</label>
                  <input id={`issue-proof-${issue.id}`} type="text" value={proof}
                    list="issue-proof-paths" autoComplete="off" spellCheck={false}
                    onChange={(event) => setProofById((current) =>
                      ({ ...current, [issue.id]: event.target.value }))}
                    className="mt-1 min-h-11 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm" />
                  {!proofCheck.ok &&
                    <p role="alert" className="mt-1 text-sm text-destructive">{proofCheck.error}</p>}
                </div>
                <div>
                  <label htmlFor={`issue-note-${issue.id}`} className="text-sm font-semibold">
                    Verification note</label>
                  <textarea id={`issue-note-${issue.id}`} rows={3} maxLength={2000}
                    value={noteById[issue.id] ?? ""}
                    onChange={(event) => setNoteById((current) =>
                      ({ ...current, [issue.id]: event.target.value }))}
                    placeholder="What was repaired and how it was checked (10+ characters)."
                    className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm" />
                </div>
                <button type="button" disabled={Boolean(busy) || !proofCheck.ok}
                  onClick={() => move(issue, "verified")}
                  className="inline-flex min-h-11 items-center rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50">
                  {busy === issue.id + "verified" ? "Verifying…" : "Mark verified & send confirmation"}
                </button>
              </div>
            </details>
          </>}
        </li>;
      })}
    </ul>}
    <datalist id="issue-proof-paths">
      {RECOMMENDED_PROOF_PATHS.map((path) => <option key={path} value={path} />)}
    </datalist>
  </section>;
}
