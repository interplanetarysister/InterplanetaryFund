import { useState } from "react";
import { Link } from "react-router-dom";
import { authClient } from "@/api/auth";
import { saveOwnerCampaign } from "@/api/ownerCampaigns";
import { requestCampaignDraft } from "@/api/campaignDraft";
import { CAMPAIGN_CATEGORIES } from "@/lib/campaignLifecycle";
import { captionWithDonationLink, donationPageUrl, draftFromText, validateImportUrl } from "@/lib/donationPage.mjs";
import { isOutlineResult, writingDisclosure } from "@/lib/writingAssistance.mjs";

// Donation-page draft (owner direction Dec 20): built from the user's
// own words (template extraction — no AI, labelled as such), or
// imported from their other page. An optional AI polish reuses the
// campaign-preview writing route and is shown as a proposal to review;
// when AI writing is unavailable for the account that route returns a
// free outline, which is labelled as an outline, never as AI polish.
// Always a private, editable draft first — publishing stays the
// owner's explicit step in workspace.
export default function GenerateDonationPage() {
  const [mode, setMode] = useState("text");
  const [text, setText] = useState("");
  const [url, setUrl] = useState("");
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(null);
  const [copied, setCopied] = useState(false);
  const [polish, setPolish] = useState(null);

  function buildFromText() {
    setError(""); setSaved(null); setPolish(null);
    const next = draftFromText(text);
    if (!next) { setError("Tell us a little more — at least a sentence or two about your cause."); return; }
    setDraft(next);
  }

  // Editing the draft retires any polish proposal, so "Use" can never
  // silently overwrite edits made after the proposal arrived.
  function updateDraft(patch) {
    setPolish(null);
    setDraft(current => ({ ...current, ...patch }));
  }

  async function polishWithAi() {
    if (!draft || busy) return;
    setBusy("polish"); setError(""); setPolish(null);
    try {
      // Same authenticated campaign-preview route as the campaign
      // creator. It reads the first 1,500 characters of the story and
      // invents no facts; the result is a proposal, not an overwrite.
      const result = await requestCampaignDraft(authClient(), {
        details: draft.story,
        beneficiary: "",
        need: "",
        cause: draft.category,
        goal: draft.goal_amount,
      });
      setPolish({
        title: result.titles[0],
        summary: result.summaries[0],
        story: result.story,
        assistance: result.assistance,
      });
    } catch (cause) {
      setError((cause.message || "AI polish is unavailable.") + " Your draft is unchanged.");
    } finally { setBusy(""); }
  }

  async function importFromPage() {
    setError(""); setSaved(null); setPolish(null);
    if (!validateImportUrl(url)) { setError("Paste a public https link to your page."); return; }
    setBusy("import");
    try {
      const { data: session } = await authClient().auth.getSession();
      const token = session?.session?.access_token;
      if (!token) throw new Error("Sign in to import your page.");
      const res = await fetch("/api/donation-page/import", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ url }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.draft) throw new Error(data.error || "That page could not be imported.");
      setDraft(data.draft);
    } catch (cause) {
      setError(cause.message || "That page could not be imported.");
    } finally { setBusy(""); }
  }

  async function saveDraft() {
    if (!draft || busy) return;
    setBusy("save"); setError("");
    try {
      const row = await saveOwnerCampaign(authClient(), {
        title: draft.title, summary: draft.summary, story: draft.story,
        category: draft.category, goal_amount: draft.goal_amount,
        cover_image_url: draft.cover_image_url,
      }, { status: "draft" });
      setSaved(row);
    } catch (cause) {
      setError(cause.message || "Your donation page draft was not saved.");
    } finally { setBusy(""); }
  }

  const field = "w-full rounded-xl border border-input bg-background p-3";
  const donationUrl = saved ? donationPageUrl(window.location.origin, saved.id) : "";

  return <main className="mx-auto max-w-3xl space-y-6 px-4 py-8">
    <header>
      <h1 className="font-display text-3xl font-bold">Build your donation page draft</h1>
      <p className="mt-2 text-muted-foreground">From your words, or imported from your other page. You review and edit everything — nothing publishes without you.</p>
    </header>

    <div className="flex flex-wrap gap-2" role="group" aria-label="How to build your draft">
      {[["text", "1. Describe it"], ["import", "2. Import my other page"]].map(([id, label]) =>
        <button key={id} type="button" aria-pressed={mode === id} onClick={() => setMode(id)}
          className={`ifund-interactive min-h-11 rounded-xl border px-4 font-semibold ${mode === id ? "bg-primary text-primary-foreground" : "bg-card"}`}>{label}</button>)}
    </div>

    {mode === "text" ? <section className="space-y-3 rounded-2xl border border-border bg-card p-5">
      <label htmlFor="donation-text" className="font-semibold">What are you raising for?</label>
      <textarea id="donation-text" rows={6} maxLength={8000} value={text} onChange={e => setText(e.target.value)}
        className={field} placeholder="Describe your cause in your own words…" />
      <p className="text-sm text-muted-foreground">This organizes your own words into a draft — no AI is used and nothing is added. After building it, you can ask for an optional AI polish if your account has AI writing.</p>
      <button type="button" onClick={buildFromText} disabled={text.trim().length < 20}
        className="ifund-interactive min-h-11 rounded-xl bg-primary px-5 font-semibold text-primary-foreground disabled:opacity-50">
        Build draft from my text
      </button>
    </section> : <section className="space-y-3 rounded-2xl border border-border bg-card p-5">
      <label htmlFor="donation-url" className="font-semibold">Link to your other page</label>
      <input id="donation-url" type="url" inputMode="url" value={url} onChange={e => setUrl(e.target.value)}
        className={field} placeholder="https://…" />
      <p className="text-sm text-muted-foreground">Your GoFundMe or other campaign page. We read only its public title, description, and cover — and only publish with your say-so.</p>
      <button type="button" onClick={importFromPage} disabled={busy === "import" || !url.trim()}
        className="ifund-interactive min-h-11 rounded-xl bg-primary px-5 font-semibold text-primary-foreground disabled:opacity-50">
        {busy === "import" ? "Importing…" : "Import my page"}
      </button>
    </section>}

    {error && <p role="alert" className="ifund-feedback-error">{error}</p>}

    {draft && !saved && <section className="space-y-4 rounded-2xl border border-border bg-card p-5" aria-label="Your donation page draft">
      <h2 className="text-xl font-semibold">Your donation page draft</h2>
      <p className="text-sm text-muted-foreground">{draft.provenance}</p>
      {draft.cover_image_url && <img src={draft.cover_image_url} alt="Imported cover" className="max-h-64 w-full rounded-xl object-contain" />}
      <div className="space-y-2">
        <label htmlFor="draft-title" className="font-medium">Title</label>
        <input id="draft-title" maxLength={120} value={draft.title} className={field}
          onChange={e => updateDraft({ title: e.target.value })} />
      </div>
      <div className="space-y-2">
        <label htmlFor="draft-summary" className="font-medium">Short description</label>
        <textarea id="draft-summary" rows={2} maxLength={240} value={draft.summary} className={field}
          onChange={e => updateDraft({ summary: e.target.value })} />
      </div>
      <div className="space-y-2">
        <label htmlFor="draft-story" className="font-medium">Story</label>
        <textarea id="draft-story" rows={7} maxLength={6000} value={draft.story} className={field}
          onChange={e => updateDraft({ story: e.target.value })} />
      </div>
      <div className="flex flex-wrap gap-4">
        <div className="space-y-2">
          <label htmlFor="draft-goal" className="font-medium">Goal (USD)</label>
          <input id="draft-goal" type="number" min="1" max="1000000" value={draft.goal_amount} className={field}
            onChange={e => updateDraft({ goal_amount: e.target.value })} />
        </div>
        <div className="space-y-2">
          <label htmlFor="draft-category" className="font-medium">Category</label>
          <select id="draft-category" value={draft.category} className={field}
            onChange={e => updateDraft({ category: e.target.value })}>
            {CAMPAIGN_CATEGORIES.map(c => <option key={c} value={c}>{c.replace(/_/g, " ")}</option>)}
          </select>
        </div>
      </div>
      <div className="space-y-2 rounded-2xl border border-border p-4">
        <p className="font-medium">Polish with AI (optional)</p>
        <p className="text-sm text-muted-foreground">Asks IFund's writing assistant to rewrite this draft from the first 1,500 characters of your story. When AI writing runs, it uses one AI creation from your allowance. If AI writing isn't available for your account, you'll get a free outline instead — labelled as such, and no AI creation is used. Nothing changes until you use the result.</p>
        <button type="button" onClick={polishWithAi} disabled={busy !== "" || draft.story.trim().length < 12}
          className="ifund-interactive min-h-11 rounded-xl border border-border px-5 font-semibold disabled:opacity-50">
          {busy === "polish" ? "Polishing…" : "Polish with AI"}
        </button>
        {polish && <div className="space-y-2" aria-label={isOutlineResult(polish) ? "Free outline proposal" : "AI polish proposal"}>
          <p className="text-sm font-medium">{writingDisclosure(polish)}</p>
          <p className="font-semibold">{polish.title}</p>
          <p className="text-sm text-muted-foreground">{polish.summary}</p>
          <p className="max-h-40 overflow-auto whitespace-pre-wrap text-sm">{polish.story}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="ifund-interactive min-h-11 rounded-xl bg-primary px-5 font-semibold text-primary-foreground"
              onClick={() => { setDraft({ ...draft, title: polish.title, summary: polish.summary, story: polish.story }); setPolish(null); }}>
              {isOutlineResult(polish) ? "Use this outline" : "Use polished version"}
            </button>
            <button type="button" className="min-h-11 rounded-xl border border-border px-4" onClick={() => setPolish(null)}>Discard</button>
          </div>
        </div>}
      </div>
      <button type="button" onClick={saveDraft} disabled={busy === "save" || !draft.title.trim()}
        className="ifund-interactive min-h-11 rounded-xl bg-primary px-5 font-semibold text-primary-foreground disabled:opacity-50">
        {busy === "save" ? "Saving…" : "Save my donation page draft"}
      </button>
      <p className="text-sm text-muted-foreground">Private draft. Add cover art and publish from your campaign workspace when ready.</p>
    </section>}

    {saved && <section className="space-y-3 rounded-2xl border border-border bg-card p-5" aria-label="Donation page saved">
      <h2 className="text-xl font-semibold">Your donation page is saved</h2>
      <p className="break-words text-sm">Your link: <span className="font-medium">{donationUrl}</span></p>
      <p className="text-sm text-muted-foreground">Generated content you post from Eclipse/Media Studio will link here. Publish it from your workspace to start receiving donations. Until then the link opens privately for you as the owner.</p>
      <div className="space-y-2">
        <span className="font-medium">Share caption</span>
        <textarea aria-label="Share caption" readOnly rows={2} className={field}
          value={captionWithDonationLink("", donationUrl, saved.title)} />
        {copied && <p role="status" className="text-sm font-medium">Share caption copied.</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        <Link to={`/workspace/campaign/${saved.id}`} className="inline-flex min-h-11 items-center rounded-xl bg-primary px-4 font-semibold text-primary-foreground">Open workspace</Link>
        <button type="button" className="min-h-11 rounded-xl border border-border px-4"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(captionWithDonationLink("", donationUrl, saved.title));
              setCopied(true);
            } catch { setError("Copy is unavailable — select the caption above and copy it by hand."); }
          }}>
          Copy share caption
        </button>
        <Link to={`/media-studio?donationCampaign=${encodeURIComponent(saved.id)}`} className="inline-flex min-h-11 items-center rounded-xl border border-border px-4">Create content for it</Link>
      </div>
    </section>}
  </main>;
}
