import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Search, LifeBuoy, Link2, ArrowRight, BookOpen, Rocket,
  Megaphone, HeartHandshake, Wallet, ShieldCheck, CreditCard, Bot, Users,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { HELP_CATEGORIES, helpArticlePath } from "@/lib/helpCenter";
import { helpArticles, searchHelpArticles } from "@/lib/helpArticles";
import { parsePublicHelpIndex } from "@/lib/studioHelpContent.mjs";
import { useAuthSession } from "@/hooks/useAuthSession";
import SupportTickets from "./SupportTickets";
import CollapsibleSection from "@/components/ui/CollapsibleSection";
import { useEnumParam, useSearchParamInput } from "@/hooks/useUrlState";
import SearchableSelect from "@/components/ui/SearchableSelect";
import { handleTablistKeyDown } from "@/lib/tablistKeyboard.mjs";

const CATEGORY_ICONS = { Rocket, Megaphone, HeartHandshake, Link2, Wallet, ShieldCheck, CreditCard, Bot, Users };

// Sprint 8 (2026-11-25): the Help Center is the single tabbed page for
// public help and member support tickets (40-page list). "Help articles"
// is the entire pre-existing Help content; "Tickets" reuses the existing
// SupportTickets page — no second ticket form is built here.
export const HELP_TABS = Object.freeze([
  { id: "help", label: "Help articles" },
  { id: "tickets", label: "Support tickets" },
]);

// Tab state lives in the URL (?tab=tickets) so Help tabs are deep-linkable.
// Unknown or missing values fall back to Help articles.
export function tabFromParam(value) {
  const found = HELP_TABS.find((tab) => tab.id === String(value || "").toLowerCase());
  return found ? found.id : "help";
}

export default function Help() {
  const [params, setParams] = useSearchParams();
  // B4: shared tab pattern — push history, preserve ?q=/?category=/
  // ?request= and the hash, normalize invalid ?tab= away with replace.
  const [tab, setTab] = useEnumParam({ param: "tab", allowed: HELP_TABS, fallback: "help" });
  const { user, status: authStatus } = useAuthSession();
  // Local state mirrored into ?q= — binding the input to the URL param
  // ate characters when typing outran the router (see useUrlState).
  const [query, setQuery, syncQueryLocal] = useSearchParamInput("q");
  const category = params.get("category") || "";
  const [publishedAnswers, setPublishedAnswers] = useState({});
  const [updates, setUpdates] = useState("loading");
  useEffect(() => {
    let active = true;
    fetch("/api/public/help/index", { method: "GET", cache: "no-store" })
      .then(async response => {
        if (!response.ok) throw new Error("Published Help Center updates are unavailable.");
        return parsePublicHelpIndex(await response.json(), helpArticles.map(article => article.slug));
      })
      .then(answers => { if (active) { setPublishedAnswers(answers); setUpdates("ready"); } })
      .catch(() => { if (active) setUpdates("unavailable"); });
    return () => { active = false; };
  }, []);
  const filtered = useMemo(
    () => searchHelpArticles(helpArticles, query, category, publishedAnswers),
    [query, category, publishedAnswers]);

  function updateFilter(key, value) {
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (value) next.set(key, value);
      else next.delete(key);
      return next;
    }, { replace: true });
  }

  // The tickets panel used to sit behind the Member gate on /support, and
  // /help is public — so SupportTickets must not mount for signed-out
  // visitors. While the session is resolving, show a loading state so the
  // panel does not fire owner-scoped reads as anonymous; signed-out
  // visitors get a sign-in card instead of the panel.
  function ticketsPanel() {
    if (authStatus === "loading")
      return <p role="status" className="mx-auto max-w-5xl px-4 sm:px-8 py-8 text-sm text-muted-foreground">Checking your account…</p>;
    if (!user) return <HelpTicketsSignIn />;
    return <SupportTickets embedded />;
  }

  return <main className="w-full min-w-0">
    {updates === "unavailable" && <p role="status" className="mx-auto max-w-5xl px-4 py-2 text-xs text-muted-foreground">Recent Help Center updates could not be checked; search uses bundled guidance.</p>}
    <header className="bg-slate-950 text-white border-b border-cyan-500/20 px-4 sm:px-8 py-10 sm:py-14">
      <div className="max-w-5xl mx-auto">
        <div className="flex justify-center mb-4">
          <LifeBuoy className="w-9 h-9 text-cyan-300" aria-hidden="true" />
        </div>
        <h1 className="font-display text-3xl sm:text-4xl text-center text-white">How can we help?</h1>
        <p className="text-slate-300 mt-2 text-center">The Interplanetary Fund Help Center</p>
        {tab === "help" && <>
        <label htmlFor="help-search" className="sr-only">Search IFund help articles</label>
        <div className="relative mt-7 max-w-2xl mx-auto">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-500" aria-hidden="true" />
          <Input id="help-search" type="search" inputMode="search" autoComplete="off" value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search for answers…"
            className="min-h-12 pl-12 bg-white text-slate-950 placeholder:text-slate-500 border-slate-300" />
        </div>
        </>}
      </div>
    </header>

    <div className="max-w-5xl mx-auto px-4 sm:px-8 pt-6 sm:pt-8">
      <div role="tablist" aria-label="Help Center sections" className="flex flex-wrap gap-2" onKeyDown={(e)=>handleTablistKeyDown(e,setTab)}>
        {HELP_TABS.map((item, index) => (
          <button key={item.id} type="button" role="tab" id={`help-tab-${item.id}`} data-tab-id={item.id} tabIndex={tab === item.id ? 0 : -1}
            aria-selected={tab === item.id} aria-controls={`help-panel-${item.id}`}
            className={`ifund-interactive min-h-11 rounded-xl border px-4 py-2 font-semibold ${tab === item.id ? "bg-primary text-primary-foreground" : "bg-card"}`}
            onClick={() => setTab(item.id)}>
            {index + 1}. {item.label}
          </button>
        ))}
      </div>
    </div>

    {tab === "help" && <div role="tabpanel" id="help-panel-help" aria-labelledby="help-tab-help" className="max-w-5xl mx-auto px-4 sm:px-8 py-8 sm:py-10 space-y-8">
      <section aria-labelledby="help-topics-heading">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h2 id="help-topics-heading" className="font-display text-xl sm:text-2xl text-foreground">1. Browse by topic</h2>
          {category && <button type="button" className="inline-flex min-h-11 items-center text-sm font-semibold text-cyan-700 dark:text-cyan-300 underline underline-offset-4"
            onClick={() => updateFilter("category", "")}>Show all topics</button>}
        </div>
        <SearchableSelect label="Topic — type to find an answer area" value={category}
          options={[{ value: "", label: "All topics" }, ...HELP_CATEGORIES.map((item) => ({ value: item.name, label: item.name, hint: item.description }))]}
          onChange={(value) => updateFilter("category", value)} className="mb-4 max-w-md" />
        <div className="ifund-card-grid grid grid-cols-1 min-[420px]:grid-cols-2 lg:grid-cols-3 gap-3">
          {HELP_CATEGORIES.map((item) => {
            const Icon = CATEGORY_ICONS[item.icon] || BookOpen;
            const selected = category === item.name;
            return <button type="button" key={item.name} aria-pressed={selected}
              onClick={() => updateFilter("category", selected ? "" : item.name)}
              className={"min-w-0 min-h-[100px] text-left rounded-2xl border p-4 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-600 " +
                (selected ? "bg-cyan-50 border-cyan-500 text-slate-950" : "bg-card border-border text-foreground hover:border-cyan-400")}>
              <Icon className="w-6 h-6 text-cyan-600 mb-2" aria-hidden="true" />
              <span className="block font-semibold leading-snug">{item.name}</span>
              <span className="block text-sm mt-1 text-muted-foreground">{item.description}</span>
            </button>;
          })}
        </div>
      </section>

      <CollapsibleSection title="2. Legal documents &amp; rights" accent="cyan" headingId="help-legal-heading" defaultOpen={false} storageKey="help-legal"
        description="Public IFund agreements and privacy information. No sign-in required.">
        <ul className="ifund-card-grid mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
          {[["/terms", "Terms of Service"], ["/privacy", "Privacy Policy"]].map(([path, label]) =>
            <li key={path}><Link to={path}
              className="flex min-h-11 items-center justify-between gap-2 rounded-xl border border-border px-4 py-3 font-medium text-foreground hover:border-cyan-500">
              {label}<ArrowRight className="h-4 w-4 shrink-0 text-cyan-600" aria-hidden="true" />
            </Link></li>)}
        </ul>
      </CollapsibleSection>

      <CollapsibleSection title="3. Using connections and AI" accent="violet" headingId="help-connections-heading" defaultOpen={false} storageKey="help-connections"
        description="Find the original connection and AI-permissions guidance, with current migration availability clearly identified.">
        <div className="space-y-2">
          {helpArticles.filter(a => ["Connections & Publishing", "AI Assistance"].includes(a.category)).map((article) =>
            <Link key={article.slug} to={helpArticlePath(article.slug)}
              className="block rounded-xl border border-border px-4 py-3 font-semibold hover:border-cyan-400">
              {article.question} <ArrowRight className="inline w-4 h-4 text-cyan-600 ml-1" aria-hidden="true" />
            </Link>)}
        </div>
      </CollapsibleSection>

      <section aria-labelledby="help-articles-heading">
        <h2 id="help-articles-heading" className="font-display text-xl sm:text-2xl text-foreground mb-4">
          4. {query || category ? "Matching articles" : "Help articles"}
        </h2>
        {filtered.length > 0 ? <ul className="space-y-3">
          {filtered.map((article) => <li key={article.slug}>
            <Link to={helpArticlePath(article.slug)}
              className="flex gap-4 items-center justify-between rounded-xl border border-border bg-card px-5 py-4 hover:border-cyan-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-500">
              <span className="min-w-0">
                <span className="block text-xs font-semibold text-cyan-700 mb-1">{article.category}</span>
                <span className="block text-base font-semibold text-foreground">{article.question}</span>
                <span className="block text-sm text-muted-foreground mt-1">{article.description}</span>
              </span>
              <ArrowRight className="w-5 h-5 shrink-0 text-cyan-600" aria-hidden="true" />
            </Link>
          </li>)}
        </ul> : <div className="rounded-2xl bg-card border border-border px-5 py-8 text-center text-foreground">
          <BookOpen className="w-7 h-7 text-cyan-600 mx-auto mb-3" aria-hidden="true" />
          <p className="font-semibold">No articles match that search.</p>
          <button type="button" className="mt-3 inline-flex min-h-11 items-center text-sm underline text-cyan-700 dark:text-cyan-300"
            onClick={() => { syncQueryLocal(""); setParams({}, { replace: true }); }}>Clear search and filters</button>
        </div>}
      </section>

      <section aria-labelledby="connection-assistance" className="ifund-stage ifund-stage-4 ifund-stage-outline rounded-2xl bg-cyan-50 p-5 text-slate-950">
        <h2 id="connection-assistance" className="flex gap-2 items-center text-lg font-semibold">
          <Link2 className="h-5 w-5 shrink-0" aria-hidden="true" />5. Need help connecting an account?
        </h2>
        <details className="mt-2">
          <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-semibold underline underline-offset-4">What each connection can and cannot do</summary>
          <p className="mt-1 text-sm text-slate-800">Secure sign-in, saved links, and guides allow different things. See what each connection can and cannot do before publishing.</p>
        </details>
        <Link to="/help/connect-another-platform"
          className="inline-flex min-h-11 items-center mt-3 rounded-xl bg-blue-800 text-white font-semibold px-4 py-2 text-sm hover:bg-blue-900">
          Read connection guide <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
        </Link>
      </section>

      <section aria-labelledby="help-contact-heading" className="rounded-2xl border border-border bg-card p-5 sm:p-7">
        <h2 id="help-contact-heading" className="text-xl font-semibold text-foreground">6. Still need help?</h2>
        <p className="text-muted-foreground text-sm mt-1">
          Signed-in members can open a support ticket and track its status. Public email contact remains available; never include passwords, authentication codes, or card details.
        </p>
        <Link to="/help?tab=tickets" className="inline-flex min-h-11 items-center mt-4 mr-4 text-cyan-700 font-semibold underline underline-offset-4">Open a support ticket <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" /></Link>
        <Link to="/notifications#report-issue" className="inline-flex min-h-11 items-center mt-4 mr-4 text-cyan-700 font-semibold underline underline-offset-4">Report an issue &amp; track its repair <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" /></Link>
        <a href="mailto:support@interplanetaryfund.com" className="inline-flex min-h-11 items-center mt-4 text-cyan-700 font-semibold underline underline-offset-4">
          Email IFund support <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
        </a>
      </section>
    </div>}

    {tab === "tickets" && <div role="tabpanel" id="help-panel-tickets" aria-labelledby="help-tab-tickets">
      {ticketsPanel()}
    </div>}
  </main>;
}

// Signed-out visitors on the tickets tab get a sign-in card instead of the
// SupportTickets panel (same pattern as the AgentsTeam member tabs). The
// return link brings them back to the tickets tab after signing in.
function HelpTicketsSignIn() {
  return <section className="mx-auto max-w-5xl px-4 sm:px-8 py-8" aria-label="Sign in to view support tickets">
    <div className="space-y-3 rounded-2xl border border-border bg-card p-5 sm:p-7">
      <h2 className="text-xl font-semibold">Sign in to view support tickets</h2>
      <p className="text-sm text-muted-foreground">Tickets are private to your account.</p>
      <Link className="inline-flex min-h-11 items-center rounded-xl bg-cyan-600 px-4 py-2 font-semibold text-white hover:bg-cyan-700" to={`/login?returnTo=${encodeURIComponent("/help?tab=tickets")}`}>Sign in</Link>
    </div>
  </section>;
}
