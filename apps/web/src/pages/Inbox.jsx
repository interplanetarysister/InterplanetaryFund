import { useCallback, useEffect, useMemo, useState } from "react";
import { Bell, CheckCircle2, Loader2, MailOpen, RefreshCw, Search } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { authClient } from "@/api/auth";
import { loadUniversalInbox, markInboxItemDone, markInboxNotificationRead } from "@/lib/inbox";
import { safeNoticeDestination } from "@/lib/notifications";
import { useAdminAccess } from "@/hooks/useAdminAccess";
import { useAuthSession } from "@/hooks/useAuthSession";
import { moderationQueue } from "@/lib/socialCommunity";
import { readMemberMailAccess, loadMemberMail, setMemberMailRead, composeMemberMail, cancelMemberMail, replyBusinessMail, loadBusinessMailOutbox } from "@/lib/memberMail.mjs";
import SearchableSelect from "@/components/ui/SearchableSelect";

function localDestination(value) {
  // Parity with the notification link contract: safeNoticeDestination
  // already restricts destinations to real internal routes with bounded
  // tab/section/item query keys and hashes, so deep links to the proof
  // item or repair page survive while tokens/codes cannot ride along.
  return safeNoticeDestination(value);
}


export default function Inbox() {
  const [params] = useSearchParams();
  const { user } = useAuthSession();
  const isAdmin = useAdminAccess(user) === "admin";
  const [reports, setReports] = useState([]);
  const [reportStatus, setReportStatus] = useState("loading");
  const [businessMail, setBusinessMail] = useState([]);
  const [businessMailStatus, setBusinessMailStatus] = useState("loading");
  const [businessMailError, setBusinessMailError] = useState("");
  const [businessMailBusy, setBusinessMailBusy] = useState("");
  const [businessOutbox, setBusinessOutbox] = useState([]);
  const [businessReply, setBusinessReply] = useState({ messageId: null, body: "" });
  const [businessReplyBusy, setBusinessReplyBusy] = useState(false);
  const [businessReplyNotice, setBusinessReplyNotice] = useState("");
  const [memberMail, setMemberMail] = useState(null);
  const [memberMailStatus, setMemberMailStatus] = useState("loading");
  const [memberMailError, setMemberMailError] = useState("");
  const [compose, setCompose] = useState({ to: "", subject: "", body: "", inReplyTo: null });
  const [composeBusy, setComposeBusy] = useState(false);
  // Only the server's combined compose validation blames fields; split
  // it by the same ranges ifund_member_mail_compose checks. Every other
  // member-mail failure (read toggle, cancel, generic) stays section-level.
  const composeValidationError = memberMailError === "Check the recipient, subject, message, and retry key";
  const recipientInvalid = composeValidationError && (!/^[a-z0-9][a-z0-9._%+-]*@[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/.test(compose.to.trim().toLowerCase()) || compose.to.trim().length > 254);
  const subjectInvalid = composeValidationError && compose.subject.trim().length > 240;
  const bodyInvalid = composeValidationError && (compose.body.trim().length < 1 || compose.body.length > 12000);
  const [composeNotice, setComposeNotice] = useState("");

  const loadMemberMailbox = useCallback(async () => {
    try {
      const access = await readMemberMailAccess(authClient());
      if (!access.allowed) { setMemberMail(null); setMemberMailStatus("not-active"); return; }
      setMemberMail(await loadMemberMail(authClient()));
      setMemberMailStatus("ready");
    } catch {
      setMemberMail(null); setMemberMailStatus("unavailable");
    }
  }, []);
  useEffect(() => { void loadMemberMailbox(); }, [loadMemberMailbox]);

  async function toggleMemberMailRead(message) {
    setMemberMailError("");
    try {
      await setMemberMailRead(authClient(), message.id, !message.is_read);
      setMemberMail(current => current && { ...current,
        messages: current.messages.map(m => m.id === message.id ? { ...m, is_read: !m.is_read } : m) });
    } catch (err) { setMemberMailError(err?.message || "Could not update this message."); }
  }

  async function submitCompose(event) {
    event.preventDefault();
    if (composeBusy) return;
    setComposeBusy(true); setMemberMailError(""); setComposeNotice("");
    try {
      const queued = await composeMemberMail(authClient(), {
        ...compose, idempotencyKey: crypto.randomUUID(),
      });
      setComposeNotice(queued.status === "sent"
        ? "Message sent."
        : "Message queued. Sending opens once outbound mail is verified — it has not been sent yet.");
      setCompose({ to: "", subject: "", body: "", inReplyTo: null });
      await loadMemberMailbox();
    } catch (err) { setMemberMailError(err?.message || "Your message could not be queued."); }
    finally { setComposeBusy(false); }
  }

  const loadBusinessMail = useCallback(async () => {
    setBusinessMailStatus("loading");
    setBusinessMailError("");
    const { data, error } = await authClient().rpc("ifund_admin_mail_list");
    if (error || !Array.isArray(data)) {
      setBusinessMailStatus("unavailable");
      setBusinessMailError(error?.message || "Business mail could not be verified.");
      return;
    }
    setBusinessMail(data);
    setBusinessMailStatus("ready");
    try { setBusinessOutbox(await loadBusinessMailOutbox(authClient())); }
    catch { setBusinessOutbox([]); }
  }, []);

  useEffect(() => {
    if (isAdmin) void loadBusinessMail();
    else { setBusinessMail([]); setBusinessMailStatus("not-authorized"); }
  }, [isAdmin, loadBusinessMail]);

  async function setBusinessMailRead(id, read) {
    setBusinessMailBusy(id);
    const { data, error } = await authClient().rpc("ifund_admin_mail_set_read", {
      p_message: id, p_read: read
    });
    if (error || data !== true) {
      setBusinessMailError(error?.message || "Could not update business mail.");
    } else {
      setBusinessMail(rows => rows.map(m => m.id === id ? { ...m, is_read: read } : m));
    }
    setBusinessMailBusy("");
  }

  async function submitBusinessReply(event) {
    event.preventDefault();
    if (businessReplyBusy || !businessReply.messageId) return;
    setBusinessReplyBusy(true); setBusinessMailError(""); setBusinessReplyNotice("");
    try {
      const queued = await replyBusinessMail(authClient(), {
        messageId: businessReply.messageId, body: businessReply.body,
        idempotencyKey: crypto.randomUUID(),
      });
      setBusinessReplyNotice(queued.status === "sent"
        ? "Reply sent."
        : `Reply queued from ${queued.from_address} to ${queued.to_address}. Sending opens once outbound mail is verified — it has not been sent yet.`);
      setBusinessReply({ messageId: null, body: "" });
      await loadBusinessMail();
    } catch (err) { setBusinessMailError(err?.message || "Your reply could not be queued."); }
    finally { setBusinessReplyBusy(false); }
  }

  useEffect(() => {
    let active = true;
    if (isAdmin) {
      setReportStatus("loading");
      moderationQueue()
        .then(rows => {
          if (!active) return;
          setReports(rows.filter(row => row.status === "open"));
          setReportStatus("ready");
        })
        .catch(() => { if (active) setReportStatus("unavailable"); });
    }
    return () => { active = false; };
  }, [isAdmin]);
  const requestedCampaign = params.get("campaign") || "all";
  const [campaignFilter, setCampaignFilter] = useState(requestedCampaign);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [tab, setTab] = useState("open");
  const [platform, setPlatform] = useState("all");
  const [search, setSearch] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setItems(await loadUniversalInbox(authClient()));
    } catch (err) {
      setError(err?.message || "We couldn't load your inbox. Please try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setCampaignFilter(requestedCampaign); }, [requestedCampaign]);

  const platforms = useMemo(() => [...new Set(items.map(item => item.platform))].sort(), [items]);
  const campaigns = useMemo(() => [...new Map(items.filter(item => item.campaign_id && item.campaign_title).map(item => [item.campaign_id, item.campaign_title])).entries()], [items]);
  const visible = useMemo(() => items.filter(item =>
    (tab === "all" || item.status === tab) &&
    (platform === "all" || item.platform === platform) &&
    (campaignFilter === "all" || item.campaign_id === campaignFilter) &&
    (!search || [item.author, item.content, item.campaign_title, item.platform]
      .filter(Boolean).join(" ").toLowerCase().includes(search.toLowerCase()))
  ), [items, tab, platform, campaignFilter, search]);

  async function markDone(item) {
    if (busy) return;
    setBusy(item.key);
    setError("");
    try {
      if (item.source === "inbox") await markInboxItemDone(authClient(), item.id);
      else await markInboxNotificationRead(authClient(), item.id);
      setItems(current => current.map(row => row.key === item.key ? { ...row, status: "done" } : row));
    } catch (err) {
      setError(err?.message || "This item could not be updated.");
    } finally {
      setBusy("");
    }
  }

  return (
    <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-10 space-y-6">
      <header className="space-y-2">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-500 to-blue-700 text-white">
            <MailOpen className="h-5 w-5" />
          </span>
          <div>
            <h1 className="font-display text-3xl font-semibold">Mail</h1>
            <p className="text-sm text-muted-foreground">Your IFund mail, connected-platform inbox items, and account notifications. Agent conversations are in Messaging.</p>
          </div>
        </div>
      </header>

      {isAdmin && <section aria-label="Community moderation alerts" className="space-y-2 rounded-2xl border border-primary/30 bg-card p-4">
        <h2 className="font-semibold">Community moderation · {reportStatus === "ready" ? `${reports.length} open reports` : reportStatus === "loading" ? "Loading reports…" : "Reports unavailable"}</h2>
        {reports.slice(0, 3).map(report => <p className="line-clamp-2 text-sm" key={report.id}>{report.reason}</p>)}
        <Link to="/admin/social-moderation" className="inline-flex min-h-11 items-center text-primary underline">Review community post reports</Link>
      </section>}
      {isAdmin && <section id="business-mail" aria-label="Private IFund business mail" className="scroll-mt-24 space-y-3 rounded-2xl border border-cyan-700/30 bg-card p-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-semibold">Business email inbox</h2>
            <p className="text-xs text-muted-foreground">Received @interplanetaryfund.com mail · restricted to approved administrators</p>
          </div>
          <button type="button" className="min-h-11 rounded-xl border border-border px-3 text-sm"
            onClick={loadBusinessMail} disabled={businessMailStatus === "loading"}>
            Refresh mail
          </button>
        </div>
        {businessMailError && <p role="alert" className="text-sm text-red-700">{businessMailError}</p>}
        {businessMailStatus === "loading" && <p role="status" className="text-sm text-muted-foreground">Loading private business mail…</p>}
        {businessMailStatus === "ready" && !businessMail.length && <p className="text-sm text-muted-foreground">No business email received yet.</p>}
        {businessMailStatus === "ready" && businessMail.map(message => (
          <article key={message.id} className="space-y-2 rounded-xl border border-border bg-background p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="break-words text-sm font-semibold">{message.subject || "(No subject)"}</p>
                <p className="break-all text-xs text-muted-foreground">From: {message.sender_address} · To: {message.recipient_address}</p>
                <p className="text-xs text-muted-foreground">{message.received_at ? new Date(message.received_at).toLocaleString() : "Date unavailable"}</p>
              </div>
              <button type="button" disabled={Boolean(businessMailBusy)}
                className="min-h-11 rounded-lg border border-border px-3 text-xs"
                onClick={() => setBusinessMailRead(message.id, !message.is_read)}>
                {message.is_read ? "Mark unread" : "Mark read"}
              </button>
            </div>
            <p className="whitespace-pre-wrap break-words text-sm">{message.body_text || "(No text body)"}</p>
            {businessReply.messageId === message.id ? (
              <form onSubmit={submitBusinessReply} className="space-y-2" aria-label={`Reply to ${message.sender_address}`}>
                <textarea required value={businessReply.body} aria-label="Reply message" maxLength={12000} rows={4}
                  onChange={e => setBusinessReply(r => ({ ...r, body: e.target.value }))}
                  placeholder={`Reply as ${message.recipient_address}…`}
                  className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm" />
                <div className="flex gap-2">
                  <button type="submit" disabled={businessReplyBusy}
                    className="min-h-11 rounded-xl bg-cyan-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                    {businessReplyBusy ? "Queueing…" : "Queue reply"}
                  </button>
                  <button type="button" className="min-h-11 rounded-lg border border-border px-3 text-xs"
                    onClick={() => setBusinessReply({ messageId: null, body: "" })}>Cancel</button>
                </div>
                <p className="text-xs text-muted-foreground">Replies queue safely and send once outbound mail is verified. A queued reply has not been sent.</p>
              </form>
            ) : (
              <button type="button" className="min-h-11 rounded-lg border border-border px-3 text-xs"
                onClick={() => setBusinessReply({ messageId: message.id, body: "" })}>Reply</button>
            )}
          </article>
        ))}
        {businessReplyNotice && <p role="status" className="text-sm text-emerald-700">{businessReplyNotice}</p>}
      </section>}
      <section aria-label="Your IFund mailbox" aria-describedby={memberMailError && !recipientInvalid && !subjectInvalid && !bodyInvalid ? "member-mail-error" : undefined} className="space-y-3 rounded-2xl border border-cyan-700/30 bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-semibold">Your @interplanetaryfund.com mailbox</h2>
            <p className="text-xs text-muted-foreground">Included with Unlimited, or +$1/month with Premium. Read and reply here.</p>
          </div>
          <button type="button" className="min-h-11 rounded-xl border border-border px-3 text-sm"
            onClick={loadMemberMailbox} disabled={memberMailStatus === "loading"}>Refresh mailbox</button>
        </div>
        {memberMailError && <p id="member-mail-error" role="alert" className="text-sm text-red-700">{memberMailError}</p>}
        {composeNotice && <p role="status" className="text-sm text-emerald-700">{composeNotice}</p>}
        {memberMailStatus === "loading" && <p role="status" className="text-sm text-muted-foreground">Checking your mailbox…</p>}
        {memberMailStatus === "unavailable" && <p className="text-sm text-muted-foreground">Mailbox status could not be verified right now.</p>}
        {memberMailStatus === "not-active" && <p className="text-sm text-muted-foreground">No active mailbox on this account yet. <Link className="font-semibold text-cyan-600 underline" to="/subscriptions">See Premium email and Unlimited</Link> — an address activates only after payment (where required) and routing are verified.</p>}
        {memberMailStatus === "ready" && memberMail && <>
          <p className="text-sm">Address: <strong>{memberMail.address}</strong></p>
          {!memberMail.messages.length && <p className="text-sm text-muted-foreground">No mail received yet.</p>}
          {memberMail.messages.map(message => (
            <article key={message.id} className="space-y-2 rounded-xl border border-border bg-background p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="break-all text-sm font-semibold">From: {message.sender_address}</p>
                  <p className="text-xs text-muted-foreground">{message.received_at ? new Date(message.received_at).toLocaleString() : "Date unavailable"}{message.is_read ? "" : " · unread"}</p>
                </div>
                <div className="flex gap-2">
                  <button type="button" className="min-h-11 rounded-lg border border-border px-3 text-xs"
                    onClick={() => toggleMemberMailRead(message)}>{message.is_read ? "Mark unread" : "Mark read"}</button>
                  <button type="button" className="min-h-11 rounded-lg border border-border px-3 text-xs"
                    onClick={() => setCompose({ to: message.sender_address || "", subject: "Re: your message", body: "", inReplyTo: message.id })}>Reply</button>
                </div>
              </div>
              <p className="whitespace-pre-wrap break-words text-sm">{message.content || "(No text body)"}</p>
            </article>
          ))}
          <form onSubmit={submitCompose} className="space-y-2" aria-label="Compose mail">
            <h3 className="text-sm font-semibold">{compose.inReplyTo ? "Reply" : "Compose"}</h3>
            <input required type="email" autoComplete="off" inputMode="email" value={compose.to} aria-label="Recipient" aria-invalid={recipientInvalid || undefined} aria-errormessage={recipientInvalid ? "member-mail-error" : undefined} aria-describedby={recipientInvalid ? "member-mail-error" : undefined}
              onChange={e => setCompose(c => ({ ...c, to: e.target.value }))}
              placeholder="Recipient email" className="min-h-11 w-full rounded-xl border border-border bg-background px-3 text-sm" />
            <input value={compose.subject} aria-label="Subject" maxLength={240} aria-invalid={subjectInvalid || undefined} aria-errormessage={subjectInvalid ? "member-mail-error" : undefined} aria-describedby={subjectInvalid ? "member-mail-error" : undefined}
              onChange={e => setCompose(c => ({ ...c, subject: e.target.value }))}
              placeholder="Subject" className="min-h-11 w-full rounded-xl border border-border bg-background px-3 text-sm" />
            <textarea required value={compose.body} aria-label="Message" maxLength={12000} rows={5} aria-invalid={bodyInvalid || undefined} aria-errormessage={bodyInvalid ? "member-mail-error" : undefined} aria-describedby={bodyInvalid ? "member-mail-error" : undefined}
              onChange={e => setCompose(c => ({ ...c, body: e.target.value }))}
              placeholder="Write your message…" className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm" />
            <button type="submit" disabled={composeBusy}
              className="min-h-11 rounded-xl bg-cyan-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
              {composeBusy ? "Queueing…" : "Queue message"}
            </button>
            <p className="text-xs text-muted-foreground">Messages queue safely and send once outbound mail is verified. A queued message has not been sent.</p>
          </form>
        </>}
      </section>
      <section id="outbox" aria-label="Outbox" className="scroll-mt-24 space-y-3 rounded-2xl border border-cyan-700/30 bg-card p-4">
        <div>
          <h2 className="font-semibold">Outbox</h2>
          <p className="text-xs text-muted-foreground">Queued, sending, sent, failed, and cancelled mail. Queued mail has not been sent until outbound mail is verified.</p>
        </div>
        {memberMailStatus === "loading" && <p role="status" className="text-sm text-muted-foreground">Checking your outbox…</p>}
        {memberMailStatus === "unavailable" && <p className="text-sm text-muted-foreground">Your outbox could not be verified right now.</p>}
        {memberMailStatus === "not-active" && !isAdmin && <p className="text-sm text-muted-foreground">No queued mail. An active @interplanetaryfund.com mailbox is needed to queue mail.</p>}
        {memberMailStatus === "ready" && memberMail && (memberMail.outbox.length ? memberMail.outbox.map(message => (
          <p key={message.id} className="break-words rounded-xl border border-border bg-background p-3 text-sm">
            To {message.to_address} — {message.subject || "(No subject)"} · <span className="capitalize">{message.status}</span>
            {message.status === "queued" && <span className="text-muted-foreground"> (not sent yet{message.failure_reason ? ` — last attempt: ${String(message.failure_reason).replaceAll("_", " ")}; it will retry automatically` : " — outbound mail is being verified"})</span>}
            {message.status === "failed" && <span className="text-muted-foreground"> (not sent{message.failure_reason ? ` — ${String(message.failure_reason).replaceAll("_", " ")}` : ""}. Compose a new message to try again.)</span>}
            {message.status === "cancelled" && <span className="text-muted-foreground"> (not sent)</span>}
            {message.status === "queued" && <button type="button" className="ml-2 min-h-11 rounded-lg border border-border px-3 text-xs"
              onClick={async () => { try { await cancelMemberMail(authClient(), message.id); await loadMemberMailbox(); } catch (e) { setMemberMailError(e.message); } }}>Cancel queued</button>}
          </p>
        )) : <p className="text-sm text-muted-foreground">No queued mail.</p>)}
        {isAdmin && <div className="space-y-2">
          <h3 className="text-sm font-semibold">Business outbox</h3>
          {businessMailStatus === "loading" && <p role="status" className="text-sm text-muted-foreground">Checking business outbox…</p>}
          {businessMailStatus === "unavailable" && <p className="text-sm text-muted-foreground">Business outbox could not be verified right now.</p>}
          {businessMailStatus === "ready" && (businessOutbox.length ? businessOutbox.map(message => (
            <p key={message.id} className="break-words rounded-xl border border-border bg-background p-3 text-sm">
              From {message.from_address} to {message.to_address} — {message.subject || "(No subject)"} · <span className="capitalize">{message.status}</span>
              {message.status === "queued" && <span className="text-muted-foreground"> (not sent yet{message.failure_reason ? ` — last attempt: ${String(message.failure_reason).replaceAll("_", " ")}; it will retry automatically` : " — outbound mail is being verified"})</span>}
              {message.status === "failed" && <span className="text-muted-foreground"> (not sent{message.failure_reason ? ` — ${String(message.failure_reason).replaceAll("_", " ")}` : ""}. Reply again to try again.)</span>}
              {message.status === "cancelled" && <span className="text-muted-foreground"> (not sent)</span>}
            </p>
          )) : <p className="text-sm text-muted-foreground">No queued business mail.</p>)}
        </div>}
      </section>
      <p className="text-sm text-muted-foreground">To talk to an IFund agent, open <Link to="/messaging" className="font-semibold text-cyan-600 underline">Messaging</Link>. Mail does not show private agent conversations.</p>
      <section className="flex flex-wrap gap-2" aria-label="Mail filters">
        {["open", "done", "all"].map(value => (
          <button key={value} type="button" onClick={() => setTab(value)}
            aria-pressed={tab === value}
            className={`min-h-11 rounded-full border px-4 text-sm font-medium capitalize ${tab === value ? "border-cyan-700 bg-cyan-700 text-white" : "border-border bg-card hover:bg-muted"}`}>
            {value}
          </button>
        ))}
        <label className="relative min-w-[12rem] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input value={search} onChange={event => setSearch(event.target.value)}
            placeholder="Search mail…" aria-label="Search mail"
            className="min-h-11 w-full rounded-xl border border-border bg-background pl-9 pr-3 text-sm" />
        </label>
        <select value={platform} onChange={event => setPlatform(event.target.value)}
          aria-label="Filter by platform"
          className="min-h-11 rounded-xl border border-border bg-background px-3 text-sm">
          <option value="all">All platforms</option>
          {platforms.map(name => <option key={name} value={name}>{name}</option>)}
        </select>
        <SearchableSelect label="Filter by campaign — type to find" value={campaignFilter}
          options={[{ value: "all", label: "All campaigns" }, ...campaigns.map(([id, title]) => ({ value: id, label: title }))]}
          onChange={setCampaignFilter} className="min-w-56 flex-1 sm:max-w-72" />
        <button type="button" onClick={load} disabled={loading}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border px-3 text-sm hover:bg-muted disabled:opacity-50">
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Refresh
        </button>
      </section>

      {error && <p role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {loading ? (
        <div role="status" className="flex min-h-48 items-center justify-center gap-2 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" /> Loading inbox…
        </div>
      ) : visible.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card px-5 py-14 text-center">
          <Bell className="mx-auto h-8 w-8 text-muted-foreground" />
          <h2 className="mt-3 font-semibold">{items.length ? "Nothing in this view" : "Your inbox is clear"}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {items.length ? "Try another filter or search term." : "IFund mail, imported platform messages, and notifications will appear here when available."}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {visible.map(item => {
            const local = localDestination(item.link);
            return (
              <article key={item.key} className="rounded-2xl border border-border bg-card p-4 sm:p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold uppercase tracking-wide text-cyan-800">{item.platform}</span>
                      <span className="rounded-full bg-muted px-2 py-0.5 text-xs capitalize">{item.type}</span>
                      {item.priority && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-900">Priority</span>}
                    </div>
                    <h2 className="mt-2 break-words font-semibold">{item.author || item.campaign_title || "IFund notification"}</h2>
                    <p className="mt-1 whitespace-pre-wrap break-words text-sm text-muted-foreground">{item.content}</p>
                    <p className="mt-3 text-xs text-muted-foreground">{item.date ? new Date(item.date).toLocaleString() : "Date unavailable"}</p>
                    {local && <Link to={local} className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-cyan-800 underline">View in IFund</Link>}
                    {!local && item.link && <p className="mt-2 text-xs text-muted-foreground">External links are not opened from imported inbox records.</p>}
                  </div>
                  {item.status === "open" ? (
                    <button type="button" onClick={() => markDone(item)} disabled={Boolean(busy)}
                      className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-border px-3 text-sm hover:bg-muted disabled:opacity-50">
                      {busy === item.key ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                      Done
                    </button>
                  ) : <span className="shrink-0 text-xs text-muted-foreground">Done</span>}
                </div>
              </article>
            );
          })}
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        This view currently includes owner-scoped inbox messages and notifications. Campaign donation details and admin approval actions remain disabled until their separate privacy and authorization paths are verified.
      </p>
    </main>
  );
}
