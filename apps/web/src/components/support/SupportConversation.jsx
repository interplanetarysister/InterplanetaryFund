import { useEffect, useState } from "react";
import { authClient } from "@/api/auth";
import { useChatScroll } from "@/hooks/useChatScroll";
import ChatNewMessagePill from "@/components/chat/ChatNewMessagePill";

/** Server authorization is enforced independently for every read and reply RPC. */
export default function SupportConversation({ ticketId, ticketStatus }) {
  const [expanded, setExpanded] = useState(false);
  const [sequence, setSequence] = useState(0);
  const [state, setState] = useState({ phase: "idle", replies: [], error: "" });
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  // Bounded thread that opens at the newest reply; a reply the member
  // just sent (sequence bump) lands instantly at the bottom.
  const chat = useChatScroll({
    resetKey: ticketId + ":" + expanded + ":" + sequence,
    itemCount: state.replies.length,
    growthKey: state.replies[state.replies.length - 1]?.reply_id || "empty",
  });

  useEffect(() => {
    if (!expanded) return;
    let alive = true;
    setState({ phase: "loading", replies: [], error: "" });
    authClient().rpc("ifund_support_ticket_replies", { p_ticket_id: ticketId })
      .then(({ data, error }) => {
        if (!alive) return;
        if (error || !Array.isArray(data))
          setState({ phase: "error", replies: [], error: "This conversation could not be verified." });
        else setState({ phase: "ready", replies: data, error: "" });
      })
      .catch(() => {
        if (alive) setState({ phase: "error", replies: [], error: "Support conversation is unavailable." });
      });
    return () => { alive = false; };
  }, [expanded, ticketId, sequence]);

  async function submit(event) {
    event.preventDefault();
    if (busy || ticketStatus !== "open") return;
    const body = reply.trim();
    if (body.length < 2 || body.length > 4000) {
      setState(s => ({ ...s, error: "Replies must be 2–4000 characters." }));
      return;
    }
    setBusy(true); setNotice(""); chat.pinToBottom();
    try {
      const { data, error } = await authClient().rpc("ifund_add_support_reply", {
        p_ticket_id: ticketId, p_message: body,
      });
      if (error || !Array.isArray(data) || !data[0]?.reply_id)
        throw new Error(error?.message || "Reply could not be recorded.");
      setReply("");
      setNotice("Reply recorded in your support conversation.");
      setSequence(n => n + 1);
    } catch (cause) {
      setState(s => ({ ...s, error: cause.message || "Reply unavailable." }));
    } finally { setBusy(false); }
  }

  return <div className="mt-3 border-t border-border pt-3">
    <button type="button" aria-expanded={expanded} aria-controls={"support-conversation-" + ticketId} onClick={() => setExpanded(s => !s)}
      className="min-h-11 rounded-lg border border-border px-4 py-2 text-sm font-semibold">
      {expanded ? "Hide conversation" : "View conversation"}
    </button>
    {expanded && <section id={"support-conversation-" + ticketId} aria-label="Support conversation" className="mt-3 space-y-3">
      {state.phase === "loading" && <p role="status" className="text-sm">Loading verified conversation…</p>}
      {state.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
      {notice && <p role="status" className="text-sm text-cyan-800">{notice}</p>}
      {state.phase === "ready" && (state.replies.length === 0
        ? <p className="text-sm text-muted-foreground">No replies yet.</p>
        : <div className="relative">
          <ol ref={chat.scrollRef} {...chat.scrollProps} aria-label="Support replies, oldest first"
            className="max-h-96 space-y-2 overflow-y-auto rounded-xl border border-border bg-background/70 p-3">{state.replies.map(row => <li key={row.reply_id} className="rounded-lg bg-muted/50 p-3">
            <strong className="text-sm">{row.author_role === "super_admin" ? "IFund support" : "Member"}</strong>
            <p className="mt-1 whitespace-pre-wrap break-words text-sm">{row.reply_body}</p>
            <p className="mt-1 text-xs text-muted-foreground">{new Date(row.posted_at).toLocaleString()}</p>
          </li>)}</ol>
          <ChatNewMessagePill show={chat.showNew} onClick={chat.jumpToBottom}/>
          </div>)}
      {ticketStatus === "open" ? <form onSubmit={submit} className="space-y-2">
        <label className="block text-sm font-semibold" htmlFor={"support-reply-" + ticketId}>Add a reply</label>
        <textarea id={"support-reply-" + ticketId} value={reply} maxLength={4000} required
          onChange={event => setReply(event.target.value)}
          className="w-full min-h-28 rounded-lg border border-input bg-background p-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        <p className="text-xs text-muted-foreground">Messages are stored in your private ticket thread. Never include passwords or payment card data.</p>
        <button type="submit" disabled={busy} className="min-h-11 rounded-lg bg-cyan-700 px-4 py-2 font-semibold text-white disabled:opacity-50">
          {busy ? "Saving reply…" : "Send reply"}
        </button>
      </form> : <p className="text-sm text-muted-foreground">This ticket is closed and cannot receive more replies.</p>}
    </section>}
  </div>;
}
