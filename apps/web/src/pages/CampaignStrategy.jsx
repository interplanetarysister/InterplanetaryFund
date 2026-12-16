import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { authClient } from "@/api/auth";
import { listOwnerCampaigns } from "@/api/ownerCampaigns";
import { reviewCampaignPublication } from "@/lib/prepublicationReview.mjs";
import { reviewCampaignWideEditorial } from "@/lib/campaignEditorialImprovements.mjs";
import { agentWorkspaceHref } from "@/lib/agentFeatureRoutes.mjs";
import CampaignBudgetPlanner from "@/components/agents/CampaignBudgetPlanner";
import CampaignPickerRow from "@/components/campaigns/CampaignPickerRow";
import AgentDocumentReferences from "@/components/agents/AgentDocumentReferences";
import GoalSuccessAnalysis from "@/components/agents/GoalSuccessAnalysis";
import AnalyzeButton from "@/components/campaigns/AnalyzeButton";

const fieldId = finding => finding.field === "title" || finding.id === "title_repetition" ? "campaign-title"
  : finding.field === "summary" || finding.id === "summary_repeated" ? "campaign-summary"
  : finding.id === "budget_clarity" ? "campaign-goal" : "campaign-story";

const CHECKS = [
  ["has_clear_title", "A specific, descriptive title", "State who needs help and why"],
  ["has_summary", "An understandable short summary", "Explain the need in at least a few sentences"],
  ["has_story", "A detailed campaign story", "Explain the background and intended impact"],
  ["has_goal", "A fundraising target", "Use a realistic amount supported by your budget"],
  ["has_cover_reference", "A campaign cover reference", "Choose an image you own or can use"],
];
export default function CampaignStrategy() {
  const [state, setState] = useState({ status: "loading", items: [], error: "" });
  const [retry, setRetry] = useState(0);
  const [selectedId, setSelectedId] = useState(null);
  useEffect(() => {
    let active = true;
    setState({ status: "loading", items: [], error: "" });
    const client=authClient();
    (async()=>{
      const before=await client.auth.getUser();
      const owner=before?.data?.user?.id;
      if(before?.error||!owner)throw Error("Sign in to review your strategy.");
      const [{data,error},campaigns]=await Promise.all([
        client.rpc("ifund_owner_campaign_strategy_readiness"),
        listOwnerCampaigns(client),
      ]);
      const after=await client.auth.getUser();
      if(!active)return;
      if(after?.error||after?.data?.user?.id!==owner)
        throw Error("Your account changed. Reload strategy before viewing its recommendations.");
      if(error||!Array.isArray(data)||!Array.isArray(campaigns))
        throw Error("Your private campaign readiness could not be verified.");
      const owned=new Map(campaigns.filter(c=>c.owner_id===owner).map(c=>[c.id,c]));
      const items=data.filter(item=>owned.has(item.campaign_id)).map(item=>{
        const campaign=owned.get(item.campaign_id);
        return {...item,ownerCampaign:campaign,editorial:reviewCampaignPublication(campaign),
          campaignWide:reviewCampaignWideEditorial(campaign)};
      });
      if(items.length!==data.length)throw Error("Strategy results did not match your owned campaigns.");
      setState({status:"ready",items,error:""});
    })().catch(e => {if(active)setState({status:"error",items:[],error:e.message||"Unavailable"});});
    return () => { active = false };
  }, [retry]);

  // The picker shows just the campaign image and title. The selected
  // campaign's readiness detail (status, checks, story length, writing
  // guidance, edit links) renders below the list; a stale or empty selection
  // falls back to the first campaign so the detail is never blank.
  const item = state.status === "ready"
    ? state.items.find(entry => entry.campaign_id === selectedId) ?? state.items[0] ?? null
    : null;
  const passed = item ? CHECKS.filter(([key]) => item[key] === true).length : 0;

  return <section className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-8">
    <header className="space-y-2">
      <h2 className="text-3xl font-bold">Strategy workspace</h2>
      <p className="text-sm text-muted-foreground">
        Owner-scoped campaign readiness and Goal Success Analysis, covering grants, earnings, sponsorships, practical help, and crowdfunding.
        Opportunities are planning avenues until independently verified; these checks do not guarantee donations, funding or publication.
        No new AI inference, grant submissions or fundraising claims are generated here.
      </p>
    </header>
    <CampaignBudgetPlanner />
    {state.status === "loading" && <p role="status" className="ifund-feedback-loading">Checking your owned campaign drafts…</p>}
    {state.status === "error" && <section role="alert" className="rounded-xl border border-red-500/40 p-5">
      <p>{state.error}</p><button className="ifund-interactive mt-3 min-h-11 rounded-lg border px-4" onClick={() => setRetry(n => n + 1)}>Retry</button>
    </section>}
    {state.status === "ready" && (state.items.length === 0
      ? <section className="space-y-3 rounded-xl border border-border p-5">
        <p>You do not have an owned campaign to review yet.</p>
        <Link to="/create" className="ifund-interactive inline-flex min-h-11 items-center rounded-lg bg-cyan-600 px-4 font-semibold text-white">Start a campaign</Link>
      </section>
      : <div className="space-y-4">
        <ul className="space-y-2" aria-label="Choose a campaign to work on">
          {state.items.map(entry => <li key={entry.campaign_id}>
            <CampaignPickerRow campaign={entry.ownerCampaign} selected={item?.campaign_id === entry.campaign_id} onSelect={campaign => setSelectedId(campaign.id)} controlsId="campaign-detail" />
          </li>)}
        </ul>
        {item && <article key={item.campaign_id} id="campaign-detail" className="space-y-4 rounded-xl border border-border bg-card p-5">
          <div>
            <h3 className="text-lg font-semibold">{item.campaign_title || "Untitled campaign"}</h3>
            <p className="mt-1 text-sm text-muted-foreground capitalize">Current status: {item.campaign_status || "unknown"}</p>
            <p className="mt-1 text-sm font-semibold">{passed} of {CHECKS.length} content checks met</p>
            <p className="mt-1 text-sm font-semibold">
              Story length: {item.editorial ? item.editorial.storyCharacters.toLocaleString()+" characters (no minimum)" : "Unavailable"}
            </p>
            {item.editorial && item.editorial.remainingCharacters>0 &&
              <p className="mt-1 text-sm text-amber-700">Optional: add more background or budget context if it helps your supporters. There is no minimum story length.</p>}
          </div>
          <ul className="space-y-3">{CHECKS.map(([key, label, help]) =>
            <li key={key} className="text-sm">
              <span className="font-medium">{item[key] === true ? "Present: " : "Review: "}{label}</span>
              <p className="text-muted-foreground">{item[key] === true ? "Double-check accuracy before publishing." : help}</p>
            </li>
          )}</ul>
          <p className="text-xs text-muted-foreground">Cover check verifies only that a reference exists, not that its image URL loads or that you have image rights.</p>
          <AgentDocumentReferences campaignId={item.campaign_id}/>
          <GoalSuccessAnalysis campaign={item.campaign||item.ownerCampaign} />
          {item.editorial && [...item.editorial.findings, ...item.campaignWide.filter(f=>!item.editorial.findings.some(g=>g.id===f.id))].length>0 && <section className="space-y-3 rounded-xl border border-border p-3" aria-label="Contextual campaign writing guidance">
            <h4 className="font-semibold">POLARIS · Writing improvements</h4>
            <p className="text-xs text-muted-foreground">These recommendations come from this campaign's saved text. They never fabricate supporting facts or rewrite your story without approval.</p>
            <ul className="space-y-3">{[...item.editorial.findings, ...item.campaignWide.filter(f=>!item.editorial.findings.some(g=>g.id===f.id))].slice(0,6).map(finding=><li key={finding.id} className="rounded-lg bg-muted/40 p-3 text-sm">
              <p className="font-semibold">{finding.title}</p>
              <p className="mt-1 text-muted-foreground">{finding.advice}</p>
              <Link className="mt-2 inline-flex min-h-11 items-center underline" to={"/campaigns/"+encodeURIComponent(item.campaign_id)+"/edit#"+fieldId(finding)}>
                Open the relevant campaign field
              </Link>
              {fieldId(finding) === "campaign-story" && <Link className="ml-4 mt-2 inline-flex min-h-11 items-center underline" to={agentWorkspaceHref("story", item.campaign_id)}>
                Edit this story with the Story Agent
              </Link>}
            </li>)}</ul>
          </section>}
          <div className="flex flex-wrap gap-3">
            <AnalyzeButton id={item.campaign_id} label="Open full analysis report" />
            <Link to={"/campaigns/" + encodeURIComponent(item.campaign_id) + "/edit#campaign-story"}
              className="inline-flex min-h-11 items-center rounded-lg border border-border px-4 font-semibold">
              Edit campaign
            </Link>
            <Link to={agentWorkspaceHref("story", item.campaign_id)}
              className="inline-flex min-h-11 items-center rounded-lg border border-border px-4 font-semibold">
              Edit story with the Story Agent
            </Link>
          </div>
        </article>}
      </div>)}
  </section>;
}
