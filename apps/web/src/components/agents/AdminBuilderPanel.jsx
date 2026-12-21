import { useCallback, useEffect, useRef, useState } from "react";
import { authClient } from "@/api/auth";

/**
 * Admin Builder Coordinator panel — super-admin only (mounted inside the
 * super-admin-gated Operations/Studio tabs; the /api/admin/builder/*
 * endpoints re-verify verified super_admin server-side on every call).
 * Advisory chat + explicit audited task queue. It does not edit source
 * code, dispatch a builder job, approve, release or deploy anything.
 */
const STAGES = [
  { n: 1, label: "Ask", chip: "bg-cyan-700 text-white dark:bg-cyan-300 dark:text-slate-950" },
  { n: 2, label: "Review", chip: "bg-violet-700 text-white dark:bg-violet-300 dark:text-slate-950" },
  { n: 3, label: "Queue", chip: "bg-amber-700 text-white dark:bg-amber-300 dark:text-slate-950" },
];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HANDOFF_LABELS = {
  awaiting_handoff: "Awaiting handoff", claimed: "Claimed for work",
  review_requested: "Review requested (not verified)",
};
const TRANSITION_RECEIPTS = {
  claim: { state: "queued", handoff: "claimed" },
  complete: { state: "review_required", handoff: "review_requested" },
  fail: { state: "failed", handoff: null },
};

async function builderFetch(path, { method = "GET", body } = {}) {
  const { data, error } = await authClient().auth.getSession();
  if (error || !data?.session?.access_token)
    throw new Error("Sign in as the super administrator.");
  const response = await fetch(path, {
    method,
    headers: {
      Authorization: "Bearer " + data.session.access_token,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok)
    throw new Error(typeof result?.error === "string"
      ? result.error.slice(0, 300) : "Admin Builder unavailable.");
  return result;
}

export default function AdminBuilderPanel() {
  const [live, setLive] = useState(null); // null=checking, true, false
  const [tasks, setTasks] = useState([]);
  const [entry, setEntry] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [queued, setQueued] = useState(null);
  const [actionType, setActionType] = useState("other");
  const [priority, setPriority] = useState("normal");
  const [messages, setMessages] = useState([{
    id: crypto.randomUUID(),
    role: "builder",
    text: "I'm the Admin Builder Coordinator, a disclosed AI agent. Ask about build work or queue a task — queueing records it for handoff, it does not implement or deploy anything.",
  }]);
  const scrollRef = useRef(null);
  // Synchronous duplicate-submit guard: busy state updates async, so a
  // fast double-click could otherwise queue the same task twice.
  const submittingRef = useRef(false);
  const queueRequestRef = useRef(null);
  const pinnedRef = useRef(true);

  const refreshStatus = useCallback(async () => {
    try {
      const result = await builderFetch("/api/admin/builder/status");
      setLive(result?.live === true);
      setTasks(Array.isArray(result?.tasks) ? result.tasks.slice(0, 5) : []);
    } catch {
      setLive(false);
    }
  }, []);

  useEffect(() => { refreshStatus(); }, [refreshStatus]);

  // Chat starts at the bottom (newest) and follows new messages while
  // pinned; scrolling up unpins so reading history is not interrupted.
  useEffect(() => {
    const el = scrollRef.current;
    if (el && pinnedRef.current) el.scrollTop = el.scrollHeight;
  }, [messages, busy]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (el) pinnedRef.current =
      el.scrollHeight - el.scrollTop - el.clientHeight < 48;
  };

  const stage = queued ? 3
    : messages.some((m) => m.role === "builder" && m.answered) ? 2 : 1;

  async function ask() {
    const message = entry.trim();
    if (!message || busy || submittingRef.current) return;
    submittingRef.current = true;
    setBusy("ask"); setError(""); setQueued(null); pinnedRef.current = true;
    setMessages((m) => [...m, { id: crypto.randomUUID(), role: "you", text: message }]);
    try {
      const result = await builderFetch("/api/admin/builder/chat", {
        method: "POST",
        body: { message, request_id: crypto.randomUUID() },
      });
      if (typeof result?.answer !== "string" || !result.answer.trim())
        throw new Error("Admin Builder did not return a usable answer.");
      setLive(true);
      setMessages((m) => [...m,
        { id: crypto.randomUUID(), role: "builder", text: result.answer.trim(), answered: true }]);
      // Clear the entry on success (unless the admin already typed more).
      setEntry((current) => current.trim() === message ? "" : current);
    } catch (e) {
      setError(e.message || "Admin Builder unavailable.");
    } finally { setBusy(""); submittingRef.current = false; }
  }

  async function queue() {
    const task = entry.trim();
    if (!task || busy || submittingRef.current) return;
    submittingRef.current = true;
    setBusy("queue"); setError(""); pinnedRef.current = true;
    try {
      if (!queueRequestRef.current) queueRequestRef.current = crypto.randomUUID();
      const result = await builderFetch("/api/admin/builder/tasks", {
        method: "POST",
        body: { task, request_id: queueRequestRef.current, action_type: actionType, priority },
      });
      if (!UUID.test(result?.audit_id || "") || !UUID.test(result?.task?.builder_task_id || "") ||
          !UUID.test(result?.task?.id || "") ||
          !(result?.duplicate === true ||
            (result?.queued === true && result?.task?.builder_execution_state === "queued")))
        throw new Error("Builder task receipt could not be verified.");
      queueRequestRef.current = null;
      setQueued(result.task);
      setEntry((current) => current.trim() === task ? "" : current);
      setMessages((m) => [...m, {
        id: crypto.randomUUID(),
        role: "builder",
        text: `${result.duplicate ? "Recovered existing" : "Queued"} task ${result.task.builder_task_id} · ${HANDOFF_LABELS[result.task.handoff_state] || result.task.builder_execution_state}. This receipt does not prove implementation or deployment.`,
      }]);
      refreshStatus();
    } catch (e) {
      setError(e.message || "Builder task could not be queued.");
      refreshStatus();
    } finally { setBusy(""); submittingRef.current = false; }
  }

  async function transition(task, verb) {
    if (busy || submittingRef.current) return;
    submittingRef.current = true;
    setBusy(verb); setError("");
    try {
      const result = await builderFetch("/api/admin/builder/tasks/transition", {
        method: "POST",
        body: { task_id: task.id, transition: verb, request_id: crypto.randomUUID() },
      });
      const expected = TRANSITION_RECEIPTS[verb];
      if (!expected || result?.transitioned !== true || result?.transition !== verb ||
          !UUID.test(result?.audit_id || "") || result?.task?.id !== task.id ||
          result?.task?.builder_execution_state !== expected.state ||
          result?.task?.handoff_state !== expected.handoff)
        throw new Error("Builder transition could not be verified. Refresh status.");
      setMessages((m) => [...m, { id: crypto.randomUUID(), role: "builder",
        text: `Task ${result.task.builder_task_id || result.task.id}: ${HANDOFF_LABELS[result.task.handoff_state] || result.task.builder_execution_state}. No deployment is attested by this action.` }]);
      refreshStatus();
    } catch (e) { setError(e.message || "Builder transition unavailable."); refreshStatus(); }
    finally { setBusy(""); submittingRef.current = false; }
  }

  return <section className="rounded-xl border border-border bg-card p-5 text-card-foreground"
    aria-label="Admin Builder Coordinator">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-xl font-semibold text-card-foreground">Admin Builder Coordinator</h2>
      <span role="status" className={"inline-flex min-h-11 items-center rounded-full px-3 text-sm font-semibold " +
        (live === true
          ? "bg-emerald-700 text-white dark:bg-emerald-300 dark:text-slate-950"
          : "bg-slate-700 text-white dark:bg-slate-300 dark:text-slate-950")}>
        {live === null ? "Checking…" : live ? "Live" : "Unavailable"}
      </span>
    </div>
    <ol className="mt-3 flex flex-wrap gap-2" aria-label="Builder stages">
      {STAGES.map((s) => <li key={s.n} aria-current={stage === s.n ? "step" : undefined}
        className={"inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-sm font-semibold " +
          (stage === s.n ? s.chip : "bg-muted text-muted-foreground")}>
        <span aria-hidden="true">{s.n}</span> {s.label}
      </li>)}
    </ol>
    <div ref={scrollRef} onScroll={onScroll} tabIndex={0}
      role="region"
      aria-label="Builder conversation"
      className="mt-4 max-h-80 space-y-3 overflow-y-auto rounded-lg border border-border bg-background p-3">
      {messages.map((m) => <div key={m.id}
        className={m.role === "you" ? "flex justify-end" : "flex justify-start"}>
        <p className={"max-w-[85%] whitespace-pre-wrap rounded-2xl px-4 py-3 text-sm " +
          (m.role === "you"
            ? "bg-primary text-primary-foreground"
            : "bg-muted text-foreground")}>
          <span className="mb-1 block text-xs font-semibold">
            {m.role === "you" ? "You" : "Builder (AI)"}
          </span>
          {m.text}
        </p>
      </div>)}
      {busy === "ask" && <p role="status" className="text-sm text-muted-foreground">Builder is thinking…</p>}
    </div>
    {error && <p role="alert" className="mt-3 text-sm font-medium text-red-700 dark:text-red-300">{error}</p>}
    <label htmlFor="admin-builder-entry" className="mt-4 block text-sm font-semibold text-card-foreground">
      Message or task
    </label>
    <textarea id="admin-builder-entry" rows={3} maxLength={2000} value={entry}
      onChange={(e) => { setEntry(e.target.value); queueRequestRef.current = null; if (queued) setQueued(null); }}
      placeholder="Describe the build task or ask about status…"
      className="mt-2 min-h-11 w-full rounded-lg border-2 border-slate-500 bg-background px-3 py-2 text-base text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary dark:border-slate-400" />
    <div className="mt-3 flex flex-wrap gap-2">
      <button type="button" onClick={ask} disabled={!entry.trim() || Boolean(busy)}
        className="min-h-11 min-w-11 rounded-lg bg-primary px-5 font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50">
        {busy === "ask" ? "Asking…" : "1 · Ask builder"}
      </button>
      <label className="flex min-h-11 items-center gap-2 text-sm font-semibold text-card-foreground">
        Type
        <select aria-label="Builder task type" value={actionType}
          onChange={(e) => { setActionType(e.target.value); queueRequestRef.current = null; }}
          className="min-h-11 rounded-lg border-2 border-slate-500 bg-background px-2 text-foreground dark:border-slate-400">
          {["other", "code_change", "bug_fix", "feature", "audit", "deploy_request", "content"]
            .map((t) => <option key={t} value={t}>{t.replaceAll("_", " ")}</option>)}
        </select>
      </label>
      <label className="flex min-h-11 items-center gap-2 text-sm font-semibold text-card-foreground">
        Priority
        <select aria-label="Builder task priority" value={priority}
          onChange={(e) => { setPriority(e.target.value); queueRequestRef.current = null; }}
          className="min-h-11 rounded-lg border-2 border-slate-500 bg-background px-2 text-foreground dark:border-slate-400">
          {["low", "normal", "high", "urgent"].map((t) =>
            <option key={t} value={t}>{t}</option>)}
        </select>
      </label>
      <button type="button" onClick={queue} disabled={!entry.trim() || Boolean(busy)}
        className="min-h-11 min-w-11 rounded-lg bg-amber-700 px-5 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50 dark:bg-amber-300 dark:text-slate-950">
        {busy === "queue" ? "Queueing…" : "3 · Queue task"}
      </button>
      <button type="button" onClick={refreshStatus} disabled={Boolean(busy)}
        className="min-h-11 min-w-11 rounded-lg border-2 border-slate-500 bg-card px-5 font-semibold text-card-foreground disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-400">
        Refresh status
      </button>
    </div>
    <h3 className="mt-5 text-sm font-semibold text-card-foreground">Recent builder tasks</h3>
    {tasks.length === 0
      ? <p className="mt-1 text-sm text-muted-foreground">No queued builder tasks yet.</p>
      : <ul className="mt-2 space-y-2">
          {tasks.map((t) => <li key={t.id}
            className="rounded-lg border border-border bg-background p-3 text-sm text-foreground">
            <span className="font-semibold">{HANDOFF_LABELS[t.handoff_state] || t.builder_execution_state || t.status || "recorded"}</span>
            {t.action_type ? ` · ${t.action_type.replaceAll("_", " ")}` : ""}
            {t.priority ? ` · ${t.priority}` : ""}
            {" · "}{t.summary || t.builder_task_id || t.id}
            {(t.builder_execution_state === "queued" &&
              ["awaiting_handoff", "claimed"].includes(t.handoff_state)) &&
              <span className="mt-2 flex flex-wrap gap-2">
                {t.handoff_state === "awaiting_handoff" &&
                  <button type="button" disabled={Boolean(busy)}
                    onClick={() => transition(t, "claim")}
                    className="min-h-11 min-w-11 rounded-lg bg-primary px-4 font-semibold text-primary-foreground disabled:opacity-50">
                    Claim
                  </button>}
                {t.handoff_state === "claimed" &&
                  <button type="button" disabled={Boolean(busy)}
                    onClick={() => transition(t, "complete")}
                    className="min-h-11 min-w-11 rounded-lg bg-emerald-700 px-4 font-semibold text-white disabled:opacity-50 dark:bg-emerald-300 dark:text-slate-950">
                    Request review
                  </button>}
                <button type="button" disabled={Boolean(busy)}
                  onClick={() => transition(t, "fail")}
                  className="min-h-11 min-w-11 rounded-lg border-2 border-slate-500 bg-card px-4 font-semibold text-card-foreground disabled:opacity-50 dark:border-slate-400">
                  Mark failed
                </button>
              </span>}
          </li>)}
        </ul>}
  </section>;
}
