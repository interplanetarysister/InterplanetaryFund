import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCcw, FileText } from "lucide-react";
import { authClient } from "@/api/auth";
import { CONTENT_STATUSES, validatedContentItems } from "@/lib/agentContent.mjs";

const FILTERS = ["all", ...CONTENT_STATUSES];
const STATUS_LABELS = {
  draft: "Draft", approved: "Approved", scheduled: "Scheduled",
  posted: "Posted", failed: "Failed", archived: "Archived",
};
const dateLabel = value => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
};

export default function AdminAgentContent({ ownerId }) {
  const [status, setStatus] = useState("all");
  const [snapshot, setSnapshot] = useState(null);
  const activeRequest = useRef(null);
  const current = snapshot?.ownerId === ownerId && snapshot?.status === status ? snapshot : null;
  const phase = current?.phase || "loading";
  const items = current?.items || [];
  const error = current?.error;
  const refreshedAt = current?.refreshedAt;

  const load = useCallback(async () => {
    activeRequest.current?.abort();
    const controller = new AbortController();
    activeRequest.current = controller;
    const update = values => {
      if (!controller.signal.aborted && activeRequest.current === controller)
        setSnapshot({ ownerId, status, ...values });
    };
    update({ phase: "loading" });
    try {
      const client = authClient();
      const { data, error: sessionError } = await client.auth.getSession();
      const token = data?.session?.access_token;
      if (sessionError || !token || !ownerId || data.session.user?.id !== ownerId)
        throw new Error("Sign in again to view your saved content.");
      const query = new URLSearchParams({ limit: "100" });
      if (status !== "all") query.set("status", status);
      const response = await fetch("/api/agent/content?" + query.toString(), {
        method: "GET", cache: "no-store", signal: controller.signal,
        headers: { Authorization: "Bearer " + token, Accept: "application/json" },
      });
      const body = await response.json().catch(() => null);
      const verifiedItems = validatedContentItems(body?.items);
      if (!response.ok || !verifiedItems)
        throw new Error(response.status === 401 || response.status === 403
          ? "Your account could not access saved content. Sign in again."
          : "Saved content could not be verified. Please try again.");
      const { data: latest, error: latestError } = await client.auth.getSession();
      if (latestError || latest?.session?.user?.id !== ownerId)
        throw new Error("Your session changed. Sign in again to view your saved content.");
      update({ phase: "ready", items: verifiedItems, refreshedAt: new Date() });
    } catch (cause) {
      update({ phase: "error", error: cause?.message || "Saved content is unavailable." });
    }
  }, [ownerId, status]);

  useEffect(() => {
    load();
    return () => activeRequest.current?.abort();
  }, [load]);

  return <section className="space-y-5" aria-label="Saved agent content">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 className="text-2xl font-semibold">Saved agent content</h2>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          Up to 100 matching items saved to your own account. This page does not approve, schedule, publish, or send anything.
        </p>
      </div>
      <button type="button" onClick={load} disabled={phase === "loading"}
        className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border px-4 py-2 text-sm font-semibold disabled:opacity-50">
        <RefreshCcw size={16} aria-hidden="true"/> Refresh
      </button>
    </header>
    <div className="flex flex-wrap gap-2" aria-label="Filter saved content">
      {FILTERS.map(value => <button key={value} type="button" aria-pressed={status === value}
        onClick={() => setStatus(value)}
        className={`min-h-11 rounded-full border px-3 text-sm font-medium ${status === value ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card"}`}>
        {value === "all" ? "All" : STATUS_LABELS[value]}
      </button>)}
    </div>
    {phase === "loading" && <p role="status" className="text-sm text-muted-foreground">Loading saved content…</p>}
    {phase === "error" && <div role="alert" className="rounded-xl border border-destructive/40 bg-card p-4">
      <p>{error}</p><button type="button" onClick={load} className="mt-3 min-h-11 underline">Try again</button>
    </div>}
    {phase === "ready" && items.length === 0 && <div className="rounded-2xl border border-border bg-card p-8 text-center">
      <FileText className="mx-auto mb-3 h-8 w-8 text-muted-foreground" aria-hidden="true"/>
      <p className="font-semibold">No matching saved content</p>
      <p className="mt-1 text-sm text-muted-foreground">Saved content in this account will appear here when it matches the selected status.</p>
    </div>}
    {phase === "ready" && items.length > 0 && <div className="grid gap-3">
      {items.map(item => <article key={item.id} className="rounded-2xl border border-border bg-card p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="break-words font-semibold">{item.title}</h3>
            <p className="mt-1 text-xs text-muted-foreground">{item.kind.replaceAll("_", " ")}{item.provider ? " · " + item.provider : ""}</p>
          </div>
          <span className="rounded-full border border-border px-3 py-1 text-xs font-semibold">{STATUS_LABELS[item.status] || item.status}</span>
        </div>
        {(item.status === "posted" || item.status === "scheduled") && <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
          {item.status === "scheduled" && <div><dt className="text-muted-foreground">Scheduled</dt><dd>{dateLabel(item.scheduled_at)}</dd></div>}
          {item.status === "posted" && <div><dt className="text-muted-foreground">Posted</dt><dd>{dateLabel(item.posted_at)}</dd></div>}
        </dl>}
        {item.status === "posted" && item.external_url && <p className="mt-3 text-sm"><a className="inline-flex min-h-11 items-center underline" href={item.external_url} target="_blank" rel="noopener noreferrer">Open verified external post</a></p>}
        {item.status === "posted" && item.receipt_url && <p className="mt-2 text-sm"><a className="inline-flex min-h-11 items-center underline" href={item.receipt_url} target="_blank" rel="noopener noreferrer">Open publication receipt</a></p>}
      </article>)}
    </div>}
    {refreshedAt && <p className="text-xs text-muted-foreground">Last refreshed {refreshedAt.toLocaleTimeString()}.</p>}
  </section>;
}
