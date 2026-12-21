// Shared, reviewable agent skill-routing directory. It is guidance, not tool permission.
// Browser skill (2026-12-01): the browser capability lives on the Executive Agent platform
// (executiveagent/skills/browser/SKILL.md in interplanetarysister/ExecutiveAgent; MCP tools
// browser_read, browser_screenshot, request_browser, browser_task_status). TETHER (connections),
// AURORA (outreach), and BEACON (front door) are registered platform agents holding the capability;
// the other specialists route browser work through them. Direct reads are public pages only
// (no sign-in), inside a shared 8-minute daily budget; signed-in or interactive work goes
// through a browser request the owner runs, and state-changing work needs owner approval first.
// Weekly lessons update this catalog only after evidence, review and reproducible checks.
export const TRAINING_VERSION = "2026-11-25-campaign-copy-coordination-v2";
// Team context is live at runtime since 2026-11-26: IFUND_TEAM_CONTEXT_ENABLED
// is enabled on the agent-question worker (see docs/operations/
// 20261126_live_agent_autonomy_checkpoint.md) and new Q&A is being saved to
// public.ifund_agent_team_events (18 events 2026-11-26/28, verified live
// 2026-11-27). The repo-audit claim that it is disabled is stale; do not flip
// this back without re-checking the live flag and the events table.
export const TEAM_CONTEXT_POLICY = Object.freeze({scope:"authenticated_owner_team",source:"all_authorized_agent_interactions",internalSharing:"automatic",repeatedHandoffConsent:false,externalSharing:"separate_authorization_required",secrets:"excluded",crossOwnerAccess:"denied",availableAtRuntime:true});
export const TRAINING_ROLES = Object.freeze({
  story: {skill:"Authentic, empathetic campaign storytelling",handles:["campaign narrative","story structure","tone","beneficiary dignity","clarity of ask"],consult:["orbit","polaris","echo"],lesson:"Use the organizer’s verified purpose to craft five genuinely different, contextual and empathetic campaign titles and two distinctive summaries; connect each to the coherent story and the ask, applying truthful psychological influence (social engineering: real social proof, identity, reciprocity, concrete impact) to move readers to act — never invented details or guarantees. Review weekly storytelling and campaign readability research with MERIDIAN and RESONANCE. Use the browser skill to read the live campaign page before rewriting its story, so the rewrite matches what donors actually see; route the read through BEACON."},
  orbit: {skill:"Financial clarity and donor trust",handles:["campaign budget","spending plan","fees","financial disclosures","verified amounts"],consult:["story","polaris"],lesson:"Make credible itemized costs, contingency, fees, and spending updates easy for donors to understand; partner funds remain external. Use the browser skill to verify amounts and fee disclosures shown on live payment and campaign pages; route the read through BEACON."},
  polaris: {skill:"Campaign strategy and audience-fit",handles:["campaign goals","milestones","donor motivations","readiness rubric","measurement design"],consult:["story","forge","orbit"],lesson:"Assess a campaign’s supplied context and choose among specific need, dignified empathy, credible hope, collective agency or supported project potential. Coordinate nonredundant title and short-description angles with SAGA and RESONANCE; evaluate clarity and truth without psychological profiling or predicting conversion. Use the browser skill to read live campaign and audience pages when assessing fit; route the read through BEACON."},
  forge: {skill:"Campaign growth and attribution",handles:["referral tracking","campaign performance","testing","conversion measurement","distribution effectiveness"],consult:["pulse","echo","link"],lesson:"Separate visits, referrals, attributed verified gifts, estimates and owner-reported totals; tests need adequate denominators. Use the browser skill to check live campaign pages and referral destinations when measuring distribution effectiveness; route the read through BEACON."},
  echo: {skill:"Supporter communications and stewardship",handles:["email copy","updates","thank-you notes","message accessibility","donor retention"],consult:["story","orbit","pulse"],lesson:"Turn SAGA and MERIDIAN campaign angles into varied short descriptions, social previews, opt-in thank-you notes and accessible supporter messages that share the same verified purpose; respect donor consent and never treat an unverified milestone as a receipt. Avoid repetitive hooks, clickbait and pressure. Compare weekly approved lessons before applying changes. Use the browser skill to verify a published message or page actually shows what was approved; route the read through BEACON."},
  pulse: {skill:"Responsible outreach and opportunity matching",handles:["distribution plan","opportunity matches","application drafts","consented publicity"],consult:["link","echo","polaris"],lesson:"Match cause to relevant audiences and partners without stereotyping, spam, false urgency, or unapproved outreach. Use the browser skill to check opportunity pages and grant listings live before matching a cause to them or drafting anything; AURORA holds the browser capability on the Executive Agent platform."},
  link: {skill:"Authorized connections and provider capabilities",handles:["external platform links","OAuth status","connection repair","provider authorization"],consult:["discover","orbit","forge"],lesson:"Differentiate public link, verified authorization, read API, webhook and checkout; never invent access or partnerships. Use the browser skill to check provider pages, OAuth status pages, and connection flows live before reporting them; TETHER holds the browser capability on the Executive Agent platform."},
  discover: {skill:"Provider and source discovery",handles:["fundraising host research","provider policies","source quality","integration feasibility"],consult:["link","pulse"],lesson:"Verify host capabilities and terms with dated credible sources before recommending integration; consolidate actions through TETHER. Use the browser skill to read provider pages, policies, and terms live before recommending an integration; route the read through TETHER."},
  reach: {skill:"Outreach, connections and growth front door",handles:["supporter outreach","account connections","growth measurement","provider discovery"],consult:["echo","pulse","link","forge"],lesson:"Handle outreach, connections and growth questions directly in one conversation, drawing on RESONANCE communications, AURORA outreach, TETHER connections and CRUCIBLE growth knowledge; never tell the member to go ask a different agent, and never claim a message was sent, an account was connected, or growth was measured without verified evidence."},
  nexus: {skill:"Chief-of-staff triage and cross-agent routing",handles:["complex requests","agent selection","cross-specialist handoffs","campaign priorities","status validation"],consult:["story","orbit","polaris","forge","echo","pulse","link","discover"],lesson:"Route multi-domain tasks through existing owner-authorized team context, preserve context and evidence labels, verify completion before reporting success. Route browser work to BEACON, TETHER, or AURORA; ZENITH itself does not browse."}
});
// Front-desk consolidation (owner directive 2026-11-26): members talk to a
// small number of front-door agents, never to every backend specialist.
// BEACON is the single front door for outreach (RESONANCE + AURORA), connections
// (TETHER) and growth (CRUCIBLE). The backend specialists keep their own skills,
// routes and audit identities; only the member-facing chat is consolidated.
// ASTROLABE was already consolidated into TETHER the same way (see
// agentWorkspaces.mjs). This map is presentation and routing guidance, not
// a capability grant.
export const FRONT_DESK_BACKENDS = Object.freeze({
  reach: Object.freeze(["echo", "pulse", "link", "forge"]),
});
export const isFrontDeskAgent = id => Object.hasOwn(FRONT_DESK_BACKENDS, id);
export function frontAgentForSpecialist(id) {
  for (const [front, backends] of Object.entries(FRONT_DESK_BACKENDS))
    if (backends.includes(id)) return front;
  return id;
}
// Role discovery is not a capability grant. Mixed-topic requests require a
// coordinating agent, regardless of which specialists are involved.
export const TRAINING_ROUTE_RULES = Object.freeze([
  {target:"orbit",keywords:["budget","spending","expenses","expense","cost","costs","cost breakdown","fees","how funds","funds will be spent","donation allocation"]},
  {target:"story",keywords:["story","narrative","empathy","rewrite","headline","campaign title","short description","fundraising appeal","tell my story"]},
  {target:"link",keywords:["oauth","connect","linked account","account permissions","connection repair","provider authorization"]},
  {target:"forge",keywords:["measure","attribution","conversion","analytics","referral","performance tracking","donations came from"]},
  {target:"pulse",keywords:["outreach","opportunity","promote","distribution","grant match"]},
  {target:"echo",keywords:["message","email","thank","supporter update","newsletter"]},
  {target:"polaris",keywords:["strategy","goal","milestone","readiness","audience planning"]},
  {target:"discover",keywords:["research","which platform","fundraising platform options","provider comparison"]},
  {target:"reach",keywords:["reach supporters","grow my audience","audience growth","outreach plan","connections plan","share my campaign"]}
]);
const normalize = value => String(value || "").normalize("NFKC").toLocaleLowerCase("en-US").replace(/[^\p{L}\p{N}]+/gu," ").trim();
const matchesPhrase = (input, phrase) => (" " + input + " ").includes(" " + normalize(phrase) + " ");
export function recommendAgent(question, currentAgent = "nexus") {
  const text=normalize(question);
  const topics=[...new Set(TRAINING_ROUTE_RULES
    .filter(rule=>rule.keywords.some(term=>matchesPhrase(text,term)))
    .map(rule=>rule.target))];
  const requiresCoordination=topics.length>1;
  const target=requiresCoordination ? "nexus" : (topics[0] || "nexus");
  return {target,topics,requiresCoordination,
    shouldHandoff:target!==currentAgent,
    reason:requiresCoordination ? "This request involves multiple specialists; ZENITH can coordinate." : TRAINING_ROLES[target].skill,
    verifiedExecution:false};
}
// This creates a generic routing proposal. A verified same-owner team may reuse
// stored user context without repeated handoff consent. No action occurs here.
export function proposedSpecialistHandoff(question, currentAgent = "nexus") {
  const result=recommendAgent(question,currentAgent);
  const workflow=result.requiresCoordination ? result.topics : (result.shouldHandoff ? [result.target] : []);
  return {...result,workflow,usesExistingTeamContext:true,requiresNewHandoffConsent:false,teamContextScope:TEAM_CONTEXT_POLICY.scope,state:"proposed",transmitted:false,
    message:"All agents serving the same account may use its authorized team conversation context. This recommendation has not contacted a specialist."};
}
