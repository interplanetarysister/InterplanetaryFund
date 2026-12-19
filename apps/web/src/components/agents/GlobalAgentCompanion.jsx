import { useEffect, useState } from "react";
import { Bot, Compass, LogIn, UserRound } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { useAuthSession } from "@/hooks/useAuthSession";
import SiteTour from "@/components/onboarding/SiteTour";
import SkipLink from "@/components/SkipLink";
import AgentSidePanel from "@/components/agents/AgentSidePanel";
import "@/styles/agent-companion.css";
import { photoForPath } from "@/lib/cosmicPhotos.mjs";
import { useNatureImage } from "@/lib/useNatureImage";
import ReferralTrialBootstrap from "@/components/referrals/ReferralTrialBootstrap";

/**
 * One persistent companion for both public pages and member workspaces.
 * Chat stays mounted across client-side navigation, while every AI request
 * continues through the existing verified member/permission/billing checks.
 */
export default function GlobalAgentCompanion({ children }) {
  const [activeAgent, setActiveAgent] = useState(null);
  const [voiceSuggestion,setVoiceSuggestion]=useState(null);
  const { pathname } = useLocation();
  const { status: sessionStatus, user } = useAuthSession();
  const photoKey = photoForPath(pathname);
  const photo = useNatureImage(photoKey);
  const isHome = pathname === "/";
  const signedIn = Boolean(user?.id && !user.is_anonymous);
  useEffect(() => {
    const openAgent = event => { if (window.location.pathname !== "/") {
      // Single-agent chat: every open request lands in the NEXUS chat,
      // whatever specialist a legacy link named. Prefill is preserved.
      setActiveAgent("nexus");
      if(typeof event.detail?.prefill==="string" && event.detail.prefill.trim())setVoiceSuggestion({id:Date.now(),text:event.detail.prefill.slice(0,1600)});
    }};
    window.addEventListener("ifund-open-agent", openAgent);
    return () => window.removeEventListener("ifund-open-agent", openAgent);
  }, []);
  useEffect(() => { if (isHome) setActiveAgent(null); }, [isHome]);
  return <div data-cosmic-photo={photoKey || "none"} style={{ "--ifund-cosmic-photo": photo ? `url("${photo}")` : "none" }} className={"ifund-global-companion-shell"+(pathname==="/dashboard"?" ifund-preserve-earth":"")}>
    <SkipLink />
    <ReferralTrialBootstrap />
    <div className="ifund-global-companion-main">{children}</div>
    <SiteTour />
    {/* One fixed flex rail owns both pills: no magic right offsets, labels
        always visible (the rail stacks vertically when tight instead of
        collapsing to icon-only). While the session is still loading a
        neutral placeholder holds the account slot so neither "Log in" nor
        "Account" flashes before the session resolves. */}
    <div className={"ifund-global-pill-rail" + (activeAgent != null ? " is-panel-open" : "")}>
      {sessionStatus === "loading" ? (
        <span className="ifund-global-account-launcher is-loading" aria-hidden="true"><span>…</span></span>
      ) : (
        <Link to={signedIn ? "/profile" : "/login"} className="ifund-global-account-launcher" aria-label={signedIn ? "Open my account profile" : "Log in to Interplanetary Fund"}>
          {signedIn ? <UserRound size={20} aria-hidden="true"/> : <LogIn size={20} aria-hidden="true"/>}
          <span>{signedIn ? "Account" : "Log in"}</span>
        </Link>
      )}
      {!isHome && activeAgent == null && <button type="button"
        className="ifund-global-agent-launcher"
        aria-label="Chat with NEXUS, your IFund agent"
        onClick={() => setActiveAgent("nexus")}>
        <Bot size={21} aria-hidden="true" />
        <span>Ask NEXUS</span>
        <Compass size={15} aria-hidden="true" />
      </button>}
    </div>
    {!isHome && <AgentSidePanel agent={activeAgent} voiceSuggestion={voiceSuggestion} onSelect={setActiveAgent} onClose={() => setActiveAgent(null)} />}
  </div>;
}
