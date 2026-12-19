import { Link, useLocation } from "react-router-dom";
import { useEnumParam } from "@/hooks/useUrlState";
import AIPermissionPreferences from "@/components/permissions/AIPermissionPreferences";
import AgentSocialCredentials from "@/components/permissions/AgentSocialCredentials";
import AgentToolPermissions from "@/components/permissions/AgentToolPermissions";
import MarketingPreferences from "./MarketingPreferences";
import CommunicationPreferences from "@/components/CommunicationPreferences";
import Connections from "./Connections";
import PublishingWorkflowNav from "@/components/communications/PublishingWorkflowNav";
import CampaignDocumentPermissions from "@/components/permissions/CampaignDocumentPermissions";
import Devices from "./Devices";
import useDocumentTitle from "@/hooks/useDocumentTitle";
import { SETTINGS_SECTION_TITLES } from "@/lib/pageMeta.mjs";

const SETTINGS_SECTIONS = ["ai","platforms","marketing","supporter-updates","documents","devices"];

export default function ManagePermissions() {
  const location = useLocation();
  // B4: section state lives in the URL (?section=devices) with history
  // push, so sections are deep-linkable and Back returns to the previous
  // section; invalid values are normalized away with a replace. The
  // /connections alias still opens Connected platforms by default.
  const [open,setOpen] = useEnumParam({ param: "section", allowed: SETTINGS_SECTIONS, fallback: location.pathname === "/connections" ? "platforms" : "ai" });
  // B2: per-section Settings title follows the open section (now the URL).
  useDocumentTitle(SETTINGS_SECTION_TITLES[open] || "Settings — Permissions");
  return <main className="mx-auto max-w-5xl space-y-6 px-4 py-8">
    <PublishingWorkflowNav current="connections"/>
    <header className="space-y-2">
      <p className="text-sm font-semibold text-primary">My Account / My Profile</p>
      <h1 className="font-display text-3xl font-bold">Manage IFund Permissions</h1>
      <p className="text-muted-foreground">AI help, connected accounts, notifications. Change anytime.</p>
      <Link className="inline-flex min-h-11 items-center underline" to="/profile">Back to My Profile</Link>
    </header>
    <div className="flex flex-wrap gap-2" role="group" aria-label="Permission categories">
      {[
        ["ai","AI Assistance"],["platforms","Connected platforms"],["marketing","Optional marketing"],["supporter-updates","Supporter updates"],["documents","Campaign documents"],["devices","Devices"]
      ].map(([id,label],index)=><button key={id} type="button" onClick={()=>setOpen(id)} aria-pressed={open===id} className={`ifund-stage ifund-stage-${index+1} ifund-stage-outline ifund-interactive min-h-11 rounded-xl px-4 font-semibold ${open===id ? "bg-primary/10 ring-2 ring-primary" : "bg-card"}`}>{index+1}. {label}</button>)}
    </div>
    {open==="ai" && <div className="space-y-6"><AIPermissionPreferences /><AgentSocialCredentials /><AgentToolPermissions /></div>}
    {open==="platforms" && <div className="space-y-3">
      <p className="text-sm text-muted-foreground">Connect your accounts and manage their permissions here. Connecting an account does not give IFund permission to publish for you.</p>
      <Connections/>
    </div>}
    {open==="marketing" && <MarketingPreferences/>}
    {open==="supporter-updates" && <CommunicationPreferences/>}
    {open==="documents" && <CampaignDocumentPermissions/>}
    {open==="devices" && <Devices/>}
    <details className="ifund-stage-card rounded-2xl border border-border bg-card p-4"><summary className="font-semibold">About revoking access</summary><p className="mt-2 text-sm text-muted-foreground">Revoking an IFund preference cannot revoke permissions you granted directly at an external provider; disconnect the account here and check the provider's settings to revoke its authorization.</p></details>
  </main>;
}
