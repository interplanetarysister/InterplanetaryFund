import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { authClient } from "@/api/auth";
import { fetchPublishReadiness, listPublishTargets, publishPost, schedulePost, listScheduledPosts, cancelScheduledPost, dispatchDueScheduledPosts } from "@/lib/publishClient";

// Manual posting automation for every member (free): the composer plus
// agent drafts approved one post at a time. Nothing here posts until the
// member presses "Post now", and every post is recorded in the publish
// receipts. Premium subscribers may instead opt into agent auto-posting in
// the sharing preference above; that happens server-side on draft submit,
// never from this component. Only Facebook Pages is publishable in this
// version, and only once Meta app review (pages_manage_posts) and the
// credential bindings are in place — until then this composer says so
// plainly. A saved public page link is never presented as a secure
// connection here — only verified OAuth rows count.
const BUTTON = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border px-4 py-2 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-40";
const PRIMARY = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40";
const INPUT = "min-h-11 w-full rounded-xl border border-input bg-background px-3 py-2 text-sm";
const PUBLISHABLE = [{ id: "facebook_pages", name: "Facebook Pages" }];
const MAX_TEXT = 2000;

function postUrlFor(providerPostId) {
  const match = /^(\d+)_(\d+)$/.exec(providerPostId || "");
  return match ? "https://www.facebook.com/" + match[1] + "/posts/" + match[2] : null;
}

export default function PublishComposer({ connected = [], providerReady = {}, campaigns = [], user = null }) {
  const publishable = PUBLISHABLE.filter((platform) =>
    connected.some((row) => row.provider === platform.id));
  const [provider, setProvider] = useState("facebook_pages");
  const [ready, setReady] = useState(null);
  const [targets, setTargets] = useState([]);
  const [targetId, setTargetId] = useState("");
  const [text, setText] = useState("");
  const [link, setLink] = useState("");
  const [campaignId, setCampaignId] = useState("");
  const [receipts, setReceipts] = useState(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [postedUrl, setPostedUrl] = useState("");
  const [scheduleAt, setScheduleAt] = useState("");
  const [scheduled, setScheduled] = useState([]);
  const busyLock = useRef(false);

  const selectedReady = ready?.providers?.[provider] === true;
  const selectedConnected = publishable.some((platform) => platform.id === provider);
  // Auto-posting can only actually publish when posting is switched on, a
  // publishable platform is connected, and that provider is ready (Meta
  // posting approval + app credentials). The status copy below must not
  // claim it is on or available until all three hold — the server reports
  // each piece truthfully in the readiness payload.
  const canAutoPost = ready?.enabled === true && publishable.length > 0 && selectedReady;
  const autoPostBlocker = ready?.enabled !== true
    ? "posting from IFund isn't switched on yet"
    : publishable.length === 0
      ? "no connected Facebook Page can post yet"
      : "Facebook Pages posting isn't live yet (Meta posting approval and app credentials are still pending)";

  useEffect(() => {
    let active = true;
    setReady(null); setTargets([]); setTargetId(""); setReceipts(null); setScheduled([]);
    if (!user?.id) return () => { active = false; };
    (async () => {
      try {
        const payload = await fetchPublishReadiness();
        if (!active) return;
        setReady(payload);
      } catch {
        if (active) setReady({ enabled: false, providers: {} });
      }
      if (!active) return;
      try { await dispatchDueScheduledPosts(); } catch { /* dispatch requires Premium */ }
      if (!active) return;
      try { const rows = await listScheduledPosts(); if (active) setScheduled(rows); } catch { /* list unavailable */ }
      try {
        const { data, error: issue } = await authClient().rpc("ifund_my_publish_receipts");
        if (active && !issue && Array.isArray(data)) setReceipts(data);
      } catch {
        if (active) setReceipts(null);
      }
    })();
    return () => { active = false; };
  }, [user?.id]);

  useEffect(() => {
    let active = true;
    setTargets([]); setTargetId(""); setError("");
    if (!user?.id || !selectedReady || !selectedConnected) return () => { active = false; };
    (async () => {
      try {
        const list = await listPublishTargets(provider);
        if (!active) return;
        setTargets(list);
        if (list.length === 1) setTargetId(list[0].id);
      } catch (cause) {
        if (active) setError(cause.message || "Posting targets could not be loaded.");
      }
    })();
    return () => { active = false; };
  }, [user?.id, provider, selectedReady, selectedConnected]);

  async function postNow(event) {
    event.preventDefault();
    if (!user?.id || busyLock.current || !targetId || !text.trim()) return;
    busyLock.current = true; setBusy("post"); setError(""); setNotice(""); setPostedUrl("");
    try {
      const payload = await publishPost({
        provider,
        target_id: targetId,
        text: text.trim(),
        link: link.trim() || null,
        campaign_id: campaignId || null,
      });
      setPostedUrl(payload.post_url || postUrlFor(payload.provider_post_id) || "");
      setNotice("Posted to " + (PUBLISHABLE.find((p) => p.id === provider)?.name || provider) + ".");
      setText(""); setLink(""); setCampaignId("");
      try { setScheduled(await listScheduledPosts()); } catch { /* list unavailable */ }
      try {
        const { data, error: issue } = await authClient().rpc("ifund_my_publish_receipts");
        if (!issue && Array.isArray(data)) setReceipts(data);
      } catch { /* history is best-effort; the post itself succeeded */ }
    } catch (cause) {
      setError(cause.message || "This post could not be published.");
    } finally {
      busyLock.current = false; setBusy("");
    }
  }

  async function scheduleNow() {
    if (!scheduleAt || !text.trim() || !campaignId || busyLock.current) { setError("Choose a campaign, write the post, and pick a future time to schedule (Premium)."); return; }
    busyLock.current = true; setBusy("schedule"); setError(""); setNotice("");
    try {
      await schedulePost({ provider, target_id: targetId || null, text: text.trim(), link: link.trim() || null,
        campaign_id: campaignId, scheduled_at: new Date(scheduleAt).toISOString() });
      setNotice("Queued. Due posts are attempted when you open Connections with an eligible account; automatic background delivery is not confirmed.");
      setText(""); setScheduleAt("");
      try { setScheduled(await listScheduledPosts()); } catch { /* queued successfully; list refresh is best-effort */ }
    } catch (cause) { setError(cause.message || "This post could not be scheduled."); }
    finally { busyLock.current = false; setBusy(""); }
  }

  return <section className="space-y-4 rounded-2xl border border-border bg-card p-5" aria-label="Post to a connected platform">
    <h2 className="text-xl font-semibold">Post to a connected platform</h2>
    <p className="text-sm text-muted-foreground">
      Write a post and publish it to one of your connected Pages right now. Posting here publishes
      immediately — nothing is posted until you press Post now. Agent drafts appear in your review
      queue for your approval. Premium subscribers can turn on Auto-post in the sharing preference
      above; it publishes on submit only once posting is switched on and a connected Facebook Page
      is approved to post.
    </p>
    {user && ready?.member && <p className="text-sm text-muted-foreground">
      Agent auto-posting: {!ready.member.subscription_eligible
        ? "Premium feature for paid subscribers. On a free account you review and post each draft yourself."
        : !canAutoPost
          ? (ready.member.share_choices?.[provider] === "auto"
            ? "your Auto-post preference is saved, but it is not active yet — " + autoPostBlocker + "; your drafts stay in your review queue meanwhile."
            : "not active yet — " + autoPostBlocker + "; your drafts stay in your review queue meanwhile.")
          : ready.member.share_choices?.[provider] === "auto"
            ? "on (Premium) — agent drafts publish to your connected Page on submit."
            : "available with your subscription — turn it on in the sharing preference above."}
    </p>}
    {!user && <p className="text-sm text-muted-foreground">
      <Link className="text-primary underline" to="/login?returnTo=%2Fconnections">Sign in to IFund</Link> to post from a connected account.
    </p>}
    {user && ready && ready.enabled !== true && <p role="status" className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-amber-900 dark:text-amber-200">
      Posting from IFund isn&apos;t enabled yet. Connect a platform above; when posting is switched on for your account, this composer becomes available.
    </p>}
    {user && ready?.enabled === true && publishable.length === 0 && <p role="status" className="rounded-xl border border-border p-3 text-sm text-muted-foreground">
      No connected platform can post yet. Connect Facebook Pages above — it is the first platform
      with posting wired in. Saved public page links do not count as a connection for posting.
    </p>}
    {user && ready?.enabled === true && publishable.length > 0 && <>
      <label className="block space-y-2 text-sm font-medium">Post from
        <select className={INPUT} value={provider} onChange={(event) => setProvider(event.target.value)}>
          {publishable.map((platform) => <option key={platform.id} value={platform.id}>{platform.name}</option>)}
        </select>
      </label>
      {!selectedReady && <p role="status" className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-amber-900 dark:text-amber-200">
        Facebook Pages posting isn&apos;t live yet — it activates after Meta app review for posting
        permission and IFund&apos;s app credentials are connected. Manual sharing still works meanwhile.
      </p>}
      {selectedReady && <>
        <label className="block space-y-2 text-sm font-medium">Choose the Page to post to
          <select className={INPUT} value={targetId} disabled={targets.length === 0}
            onChange={(event) => setTargetId(event.target.value)}>
            <option value="">{targets.length === 0 ? "No Pages available" : "Choose a Page…"}</option>
            {targets.map((target) => <option key={target.id} value={target.id}>{target.name}</option>)}
          </select>
        </label>
        {targets.length === 0 && !error && <p className="text-sm text-muted-foreground">No Pages with posting access were found on this account.</p>}
        <form className="space-y-3" onSubmit={postNow}>
          <label className="block space-y-2 text-sm font-medium">Post text
            <textarea className="w-full rounded-xl border border-input bg-background p-3 text-sm" rows={4} maxLength={MAX_TEXT}
              value={text} onChange={(event) => setText(event.target.value)}
              placeholder="Share your campaign update…" aria-describedby="publish-char-count" />
          </label>
          <p id="publish-char-count" className="text-xs text-muted-foreground">{text.length} / {MAX_TEXT} characters</p>
          <label className="block space-y-2 text-sm font-medium">Link to share (optional)
            <input type="url" className={INPUT} value={link} maxLength={2000}
              onChange={(event) => setLink(event.target.value)} placeholder="https://interplanetaryfund.com/campaign/…" />
          </label>
          <label className="block space-y-2 text-sm font-medium">Pair with an IFund campaign (optional)
            <select className={INPUT} value={campaignId} onChange={(event) => setCampaignId(event.target.value)}>
              <option value="">No campaign</option>
              {campaigns.map((item) => <option key={item.id} value={item.id}>{item.title || "Untitled campaign"}</option>)}
            </select>
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" disabled={Boolean(busy) || !targetId || !text.trim()} className={PRIMARY}>
              {busy === "post" ? "Posting…" : "Post now"}
            </button>
            <span className="text-xs text-muted-foreground">This publishes to the Page you chose.</span>
            <label className="text-sm font-medium">Schedule for (Premium)
              <input type="datetime-local" className={INPUT} value={scheduleAt} onChange={(e) => setScheduleAt(e.target.value)} />
            </label>
            <button type="button" onClick={scheduleNow} disabled={Boolean(busy) || !scheduleAt || !text.trim()} className={BUTTON}>
              {busy === "schedule" ? "Scheduling…" : "Schedule post"}
            </button>
          </div>
        </form>
      </>}
    </>}
    {notice && <p role="status" className="rounded-xl border border-emerald-500/30 p-3 text-sm text-emerald-700 dark:text-emerald-300">
      {notice} {postedUrl && <a className="underline" href={postedUrl} target="_blank" rel="noopener noreferrer">View the post</a>}
    </p>}
    {error && <p role="alert" className="rounded-xl border border-destructive/30 p-3 text-sm text-destructive">{error}</p>}
    {scheduled.length > 0 && <div className="space-y-2"><h3 className="font-semibold">Scheduled posts</h3>
      <ol className="space-y-2">{scheduled.slice(0, 10).map((row) => (
        <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2 text-sm">
          <span className="min-w-0 break-words">{row.text} · {row.status} · {new Date(row.scheduled_at).toLocaleString()}</span>
          {row.status === "queued" && <button type="button" className={BUTTON}
            onClick={async () => { try { await cancelScheduledPost(row.id); setScheduled(await listScheduledPosts()); } catch (e) { setError(e.message); } }}>Cancel</button>}
        </li>))}</ol></div>}
    {Array.isArray(receipts) && receipts.length > 0 && <div className="space-y-2">
      <h3 className="font-semibold">Recent posts from IFund</h3>
      <ol className="space-y-2">{receipts.slice(0, 5).map((receipt) => {
        const url = postUrlFor(receipt.provider_post_id);
        return <li key={receipt.operation_id} className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2 text-sm">
          <span>{receipt.provider === "facebook_pages" ? "Facebook Pages" : receipt.provider} · {receipt.status}</span>
          <span className="flex items-center gap-3">
            {url && receipt.status === "posted" && <a className="text-primary underline" href={url} target="_blank" rel="noopener noreferrer">View post</a>}
            <time className="text-xs text-muted-foreground" dateTime={receipt.created_at}>{new Date(receipt.created_at).toLocaleDateString()}</time>
          </span>
        </li>;
      })}</ol>
    </div>}
  </section>;
}
