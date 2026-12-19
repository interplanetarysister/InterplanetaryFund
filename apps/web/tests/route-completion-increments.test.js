import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
const page = name => readFileSync(new URL("../src/pages/" + name + ".jsx", import.meta.url), "utf8");
const route = path => app.split("\n").find(line => line.includes('path="' + path + '"'));

test("member onboarding and device controls require account verification", () => {
  const onboarding = route("/onboarding");
  assert.ok(onboarding?.includes("<MemberAccess>") && onboarding.includes("<MemberOnboarding"),
    "/onboarding must be protected by verified account access");
  assert.doesNotMatch(onboarding, /ComingSoon/);
  // Sprint 8 (2026-11-25): /devices folds into the Settings page as a
  // section; the route stays a MemberAccess-guarded redirect.
  const devices = route("/devices");
  assert.ok(devices?.includes("<MemberAccess>") && devices.includes('to="/permissions?section=devices"'),
    "/devices must be protected by verified account access");
  assert.doesNotMatch(devices, /ComingSoon/);
  assert.match(page("MemberOnboarding"), /saveMyProfile\(/, "onboarding must save via existing owner-scoped RPC");
  assert.match(page("Devices"), /signOut\(\{ scope \}\)/, "session controls must call Supabase Auth");
  assert.doesNotMatch(page("Devices"), /auth\.admin\./, "a public browser may never list admin user sessions");
});

test("admin operations paths are guarded and do not silently grant privileges", () => {
  for (const path of ["/ops", "/platform"]) {
    const entry = route(path);
    assert.ok(entry?.includes("<MemberAccess>") && entry.includes("<SuperAdminAccess>"),
      path + " must be restricted to verified super-admin");
  }
  assert.match(page("OperationsHub"), /BuilderOperationalReview/, "ops uses server-verified read-only diagnostics");
  assert.match(page("OperationsHub"), /WorkflowRegistry/, "ops surfaces the existing restricted workflow registry");
  assert.match(readFileSync(new URL("../src/components/agents/WorkflowRegistry.jsx", import.meta.url), "utf8"), /ifund_admin_workflow_registry/, "workflow source must use its verified administrator RPC");
  // Follow-up (2026-11-26): /admin/* maps known Admin Console tab ids to
  // /admin?tab=<id>; unknown admin paths still 404 via AdminLegacyRedirect.
  assert.ok(route("/admin/*")?.includes("<AdminLegacyRedirect"), "unknown admin path should be handled by the admin legacy redirect, not ComingSoon");
  assert.match(app, /function AdminLegacyRedirect\(\) \{[\s\S]*?return <PageNotFound \/>;/, "unknown admin segments must still render the real 404 page");
});

test("member analytics is discoverable without exposing administrator links", () => {
  // Slice 3: nav destinations live in lib/navModel.mjs and point at final
  // routes — Analytics is the Agents analytics tab, in member "More",
  // never in Administration; admin section is gated in Layout.
  const layout = readFileSync(new URL("../src/components/Layout.jsx", import.meta.url), "utf8");
  const model = readFileSync(new URL("../src/lib/navModel.mjs", import.meta.url), "utf8");
  const more = model.split("MORE_NAV")[1]?.split("ADMIN_NAV")[0];
  const administration = model.split("ADMIN_NAV")[1]?.split("PUBLIC_PRIMARY_NAV")[0];
  assert.match(more || "", /to: "\/agents\?tab=analytics", label: "Analytics"/);
  assert.doesNotMatch(administration || "", /tab=analytics/);
  assert.match(layout, /\(isAdmin \|\| isSuperAdmin\) && renderCollapsible\(instance, "administration"/);
  // Sprint 6 (2026-11-25): /analytics folds into the tabbed Agents page;
  // the legacy route stays a MemberAccess-guarded redirect, not an admin route.
  assert.ok(route("/analytics")?.includes('<MemberAccess><LegacyAgentsRedirect tab="analytics"'),
    "member analytics must remain account-protected rather than administrator-only");
});

test("working aliases keep public agent identity and private financial boundaries", () => {
  assert.ok(route("/agents")?.includes("<AgentsTeam />"), "/agents must expose the read-only agent directory");
  assert.doesNotMatch(route("/agents") || "", /MemberAccess/, "public agent identities do not require registration");
  // Sprint 8 (2026-11-25): /mission was an Agents alias; it now redirects to
  // the tabbed Agents page and stays public.
  assert.ok(route("/mission")?.includes('to="/agents"'), "/mission must redirect to the Agents page");
  assert.doesNotMatch(route("/mission") || "", /MemberAccess/, "public agent identities do not require registration");
  const team = page("AgentsTeam");
  assert.match(team, /\{user && <details[\s\S]*?3\. Prepublication review queue<\/summary>[\s\S]*?<EditorialAgentQueue \/>/, "member editorial queue stays protected (folded, Slice 4d)");
  assert.match(team, /\{user && <details id=\"saved-work\" open=\{Boolean\(savedWorkId\)\}[\s\S]*?4\. Shared team history[\s\S]*?<TeamConversationHistory highlightId=\{savedWorkId\} \/>/, "private team history stays protected (folded, Slice 4d)");
  assert.match(team, /\{user && showWriting &&/, "private writing remains member-scoped");
  assert.match(team, /\{user && selected === "nexus"/, "owner briefing remains member-scoped");
  // Sprint 8 (2026-11-25): /donors folds into /engagement, which keeps
  // rendering the engagement surface behind MemberAccess.
  assert.ok(route("/donors")?.includes('<MemberAccess><Navigate to="/engagement"'),
    "/donors must stay member-guarded and redirect to the engagement route");
  assert.ok(route("/engagement")?.includes("<MemberAccess><CampaignEngagement"),
    "/engagement must keep rendering the engagement surface");
  assert.ok(route("/analytics")?.includes('<MemberAccess><LegacyAgentsRedirect tab="analytics"'));
  assert.ok(route("/connect")?.includes('to="/connections"'));
  assert.ok(route("/activate")?.includes('to="/login"'));
  assert.match(page("AnalyticsCenter"), /FinanceDashboard/, "analytics must reuse verified finance views");
  assert.match(page("AnalyticsCenter"), /CampaignEngagement/, "analytics must retain owner-scoped engagement");
  assert.match(page("AnalyticsCenter"), /Atlas/, "public map must enforce location opt-ins");
});

test("planet reporting is restricted to administrators and counts verified public campaigns", () => {
  const entry = route("/admin/sustainability");
  // Sprint 8 (2026-11-25): /admin/sustainability folds into the Admin Console
  // as the Sustainability tab; the route stays an admin-guarded redirect.
  assert.ok(entry?.includes('<MemberAccess><AdminAccess><Navigate to="/admin?tab=sustainability"'),
    "environment reporting must use verified administrator access");
  const source = page("PlanetaryImpact");
  assert.match(source, /row\.category === "environment"/);
  assert.match(source, /moneyCents\(c\.raised_amount\)/);
  assert.match(source, /Number\.isSafeInteger\(totalCents\)/, "aggregate only safe integer cents");
  assert.doesNotMatch(source, /\b(fetch|POST|INSERT|UPDATE|DELETE)\b\s*\(/i, "read-only reporting cannot mutate campaign records");
  assert.match(source, /No estimated carbon savings/, "no unsupported impact outcomes");
  // Repo audit gap #17 (2026-11-27): the reporting lives in the dedicated
  // public component; the admin file is only a thin wrapper around it, so
  // future admin-only content cannot leak through the public route.
  const adminWrapper = page("AdminSustainability");
  assert.match(adminWrapper, /import PlanetaryImpact from "\.\/PlanetaryImpact"/);
  assert.match(adminWrapper, /return <PlanetaryImpact embedded \/>/);
  assert.doesNotMatch(adminWrapper, /listActiveCampaigns|useEffect|useState/,
    "the admin wrapper adds no data of its own");
});

test("guest navigation exposes campaign drafting without bypassing account protections", () => {
  // Slice 3: public nav in lib/navModel.mjs; label is "New Campaign"
  // (matches the /create page title), still a primary public item.
  const model = readFileSync(new URL("../src/lib/navModel.mjs", import.meta.url), "utf8");
  const publicNav = model.split("PUBLIC_PRIMARY_NAV")[1]?.split("PUBLIC_MORE_NAV")[0];
  assert.ok(publicNav, "public navigation must be declared");
  assert.match(publicNav, /to: "\/create", label: "Launch Campaign", sub: "Create a campaign"/,
    "guests need a visible entry to the browser-only campaign composer");
  assert.ok(route("/create")?.includes("<CreateCampaign />"),
    "public creator must remain available without a member route gate");
  const composer = page("CreateCampaign");
  assert.match(composer, /user\.is_anonymous === true \|\| !user\.email_confirmed_at/,
    "cloud save and publishing must still require verified identity");
  assert.match(composer, /rememberBrowserCampaign\(sessionStorage, null, activeForm/,
    "guest draft saves must remain browser-local");
});


test("anonymous auth sessions retain guest draft scope for verified-account handoff", () => {
  const composer = page("CreateCampaign");
  assert.match(composer, /session\.user\?\.is_anonymous === true \|\| !session\.user\?\.email_confirmed_at \? null : \(session\.user\?\.id \|\| null\)/,
    "anonymous Supabase identities must not claim the draft under a transient account ID");
  assert.match(composer, /key=\{\(draftId \|\| "new"\) \+ ":" \+ \(ownerId \|\| "guest"\)\}/,
    "the editor must remount when a verified account takes ownership");
  const browserDraft = readFileSync(new URL("../src/lib/browserCampaignDraft.js", import.meta.url), "utf8");
  assert.match(browserDraft, /record\.owner_id !== ownerId/,
    "drafts attributed to a different account must not be restored");
});


test("guest owner declaration survives source comments and remains executable", () => {
  const composer = page("CreateCampaign");
  assert.match(composer, /\/\/ Anonymous Supabase sessions[^\n]*\n\s*\/\/ Keep their browser draft[^\n]*\n\s*const ownerId\s*=/,
    "ownerId must be on a real source line, not swallowed by a single-line comment");
  assert.doesNotMatch(composer, /\/\/ Anonymous Supabase sessions[^\n]*\\\\n[^\n]*const ownerId/,
    "literal backslash-n in comments must not comment out the owner declaration");
});

test("browser drafts use isolated owner and guest keys", () => {
  const draft = readFileSync(new URL("../src/lib/browserCampaignDraft.js", import.meta.url), "utf8");
  assert.ok(draft.includes('KEY + ":guest"'));
  assert.ok(draft.includes('KEY + ":owner:" + encodeURIComponent(ownerId)'));
  assert.ok(draft.includes("record?.version === 2 && record.owner_id === null"));
  assert.ok(draft.includes('return invalid ? { invalid: true } : null;'));
  assert.ok(draft.includes("parsed?.version === 2 && parsed.owner_id === ownerId"));
});

test("unverified sessions cannot claim guest drafts or falsely acknowledge rejected writes", () => {
  const composer = page("CreateCampaign");
  assert.match(composer, /!session\.user\?\.email_confirmed_at \? null : \(session\.user\?\.id \|\| null\)/,
    "only email-verified identities can claim a guest draft");
  assert.match(composer, /const stored = rememberBrowserCampaign\(sessionStorage, null, activeForm/,
    "guest save must retain the storage helper result");
  assert.match(composer, /setBrowserSaved\(stored&&wizardStored\)/,
    "a rejected owner-mismatch write must not show a saved receipt");
  assert.match(composer, /if \(!stored\|\|!wizardStored\) setError\(/,
    "rejected writes must provide a visible error");
});

test("successful cloud save only clears the matching browser draft", () => {
  const draft = readFileSync(new URL("../src/lib/browserCampaignDraft.js", import.meta.url), "utf8");
  const composer = page("CreateCampaign");
  assert.ok(draft.includes("export function forgetBrowserCampaign(storage, ownerId)"));
  assert.ok(draft.includes("record.owner_id !== ownerId) return false"));
  assert.ok(composer.includes("forgetBrowserCampaign(sessionStorage, ownerId)"));
});

test("autosave failures are announced to the editor", () => {
  const composer = page("CreateCampaign");
  assert.ok(composer.includes('setAutosaveError(stored ? "" :'));
  assert.ok(composer.includes('setAutosaveError("Browser storage is unavailable.'));
  assert.match(composer, /autosaveError && <(?:p|div)(?: id="[^"]+")? role="alert"/);
});

test("campaign cloud saves reject changed sessions and never downgrade verified drafts to guest storage", () => {
  const composer = page("CreateCampaign");
  assert.match(composer, /if \(ownerId\) \{\s*setError\("Your account session could not be verified/);
  assert.match(composer, /if \(!ownerId \|\| user\.id !== ownerId\)/);
  assert.match(composer, /Copy any unsaved changes, then reload the campaign editor/);
});

test("website studio never silently unpublishes a dirty page during navigation", () => {
  const studio = page("AdminStudio");
  assert.match(studio, /const requireCleanEditor = \(\) => \{/);
  assert.match(studio, /if \(busy \|\| !requireCleanEditor\(\)\) return;/);
  assert.match(studio, /if \(!page\?\.id \|\| busy \|\| !requireCleanEditor\(\)\) return;/);
  assert.doesNotMatch(studio, /const selectPage = async[\s\S]*?await save\("draft"\)/);
  assert.doesNotMatch(studio, /const startNew = async[\s\S]*?await save\("draft"\)/);
  assert.match(studio, /serverPageOffset\.current \+= rows\.length/);
  assert.match(studio, /offset=" \+ serverPageOffset\.current/);
});

test("team history invalidates in-flight actions on account changes and permits manual recovery", () => {
  const history = readFileSync(new URL("../src/components/agents/TeamConversationHistory.jsx", import.meta.url), "utf8");
  assert.match(history, /status:"error",items:\[\],message:"Account session changed/);
  assert.match(history, /const generation=requestGeneration\.current;\s*setRemoving\(row\.id\)/);
  assert.match(history, /generation===requestGeneration\.current\)\s*setState\(prev=>\(\{\.\.\.prev,items:prev\.items\.filter/);
  assert.match(history, /generation===requestGeneration\.current\)\{\s*setEditing\(""\)/);
  assert.match(history, /disabled=\{state\.status==="loading"\}/);
});

test("private Atlas campaign reads verify the same confirmed owner on both sides of the request", () => {
  const atlas = page("Atlas");
  assert.match(atlas, /!user\.email_confirmed_at/);
  assert.match(atlas, /const before = await client\.auth\.getUser\(\)/);
  assert.match(atlas, /before\.data\?\.user\?\.id !== user\.id/);
  assert.match(atlas, /const rows = await listOwnerAtlasCampaigns\(client\)/);
  assert.match(atlas, /const after = await client\.auth\.getUser\(\)/);
  assert.match(atlas, /after\.data\?\.user\?\.id !== user\.id/);
  assert.match(atlas, /setOwnerCampaigns\(\{ownerId:user\.id,rows:rows\.map\(mapAtlasCampaign\)\}\)/);
});

test("studio requests bind to one administrator identity and reject stale auth changes", () => {
  const studio = page("AdminStudio");
  assert.match(studio, /const generation = accountGeneration\.current/);
  assert.match(studio, /db\.auth\.getUser\(\), db\.auth\.getSession\(\)/);
  assert.match(studio, /session\.data\?\.session\?\.user\?\.id !== ownerId/);
  assert.match(studio, /after\.data\?\.user\?\.id !== ownerId \|\| generation !== accountGeneration\.current/);
  assert.match(studio, /setPages\(\[\]\); setPage\(null\); setVersions\(\[\]\)/);
});

test("admin moderation and platform finance links are visible only through authorized navigation", () => {
  // Slice 3: final-route destinations in lib/navModel.mjs with access
  // tiers; Layout filters by admin/super-admin exactly as before. The
  // legacy /admin/* redirect routes stay gated in App.jsx (below).
  const layout = readFileSync(new URL("../src/components/Layout.jsx", import.meta.url), "utf8");
  const model = readFileSync(new URL("../src/lib/navModel.mjs", import.meta.url), "utf8");
  assert.match(model, /to: "\/admin\?tab=social-moderation", label: "Community Moderation", icon: "radio", access: "admin"/);
  assert.match(model, /to: "\/finances#platform-finance", label: "Platform Finance", icon: "wallet", access: "admin"/);
  assert.match(layout, /item\.access === "super" \? isSuperAdmin : \(isAdmin \|\| isSuperAdmin\)/);
  for (const path of ["/admin/social-moderation", "/admin/finance"]) {
    const entry = route(path);
    assert.ok(entry?.includes("<AdminAccess>"), path + " must enforce the member/admin route gate");
  }
  assert.match(model, /to: "\/agents\?tab=analytics", label: "Analytics"/,
    "member analytics stays independent of admin-only finance");
});

test("sustainability screen does not mislabel public campaign totals as verified payments", () => {
  const sustainability = page("PlanetaryImpact");
  assert.match(sustainability, /Publicly reported fundraising/);
  assert.match(sustainability, /does not independently establish provider verification/);
  assert.doesNotMatch(sustainability, /"Provider-verified fundraising"/);
  assert.doesNotMatch(sustainability, /Financial figures exclude pending, refunded, unverified and sandbox transactions/);
});

test("operations finance navigation enters administrator-gated route", () => {
  const operations = page("OperationsHub");
  assert.match(operations, /to: "\/admin\/finance", label: "Platform finance"/);
  assert.doesNotMatch(operations, /to: "\/finances#platform-finance"/);
  assert.match(route("/admin/finance"), /<AdminAccess>/);
});

test("help editor prevents changing the target topic while a revision is saving", () => {
  const helpEditor = page("AdminHelpEditor");
  assert.match(helpEditor, /disabled=\{busy\} onClick=\{\(\) => \{ setSelected\(item\.slug\)/);
  assert.match(helpEditor, /setBusy\(true\); setError\(""\); setNotice\(""\)/);
  assert.match(helpEditor, /finally \{ setBusy\(false\); \}/);
});

test("member analytics tabs support roving focus and directional keyboard navigation", () => {
  const analytics = page("AnalyticsCenter");
  for (const key of ["ArrowRight", "ArrowLeft", "Home", "End"]) {
    assert.ok(analytics.includes('key === "' + key + '"'));
  }
  assert.match(analytics, /tabIndex=\{view===id \? 0 : -1\}/);
  assert.match(analytics, /tabRefs\.current\[next\]\?\.focus\(\)/);
  assert.match(analytics, /role="tabpanel" tabIndex=\{0\}/);
  assert.match(analytics, /aria-labelledby=\{"analytics-tab-"\+view\}/);
  assert.match(analytics, /aria-controls="analytics-panel"/);
  assert.match(analytics, /id="analytics-panel" role="tabpanel"/);
  assert.match(analytics, /event\.preventDefault\(\)/);
});

test("planetary impact is guest-accessible while admin sustainability remains protected", () => {
  const publicEntry = route("/planetary-impact");
  const adminEntry = route("/admin/sustainability");
  assert.ok(publicEntry?.includes("<PlanetaryImpact />"), "the public page must render the dedicated public component");
  assert.doesNotMatch(publicEntry || "", /AdminSustainability/,
    "the public route must not render the admin component (repo audit gap #17)");
  assert.doesNotMatch(publicEntry || "", /MemberAccess|AdminAccess|SuperAdminAccess/,
    "visitors may explore planetary impact without an account");
  assert.ok(adminEntry?.includes("<MemberAccess><AdminAccess>"),
    "the legacy admin route must not lose its authorization guard");

  // Slice 3: Planetary Impact lives in member "More" and public "More"
  // (lib/navModel.mjs) — still guest-accessible, one tap behind More.
  const model = readFileSync(new URL("../src/lib/navModel.mjs", import.meta.url), "utf8");
  const memberMore = model.split("MORE_NAV")[1]?.split("ADMIN_NAV")[0];
  const guestMore = model.split("PUBLIC_MORE_NAV")[1]?.split("BOTTOM_TABS")[0];
  assert.match(guestMore || "", /to: "\/planetary-impact", label: "Planetary Impact"/);
  assert.match(memberMore || "", /to: "\/planetary-impact", label: "Planetary Impact"/);

  const about = page("About");
  assert.match(about, /to="\/planetary-impact"/);
  const impact = page("PlanetaryImpact");
  const publicData = readFileSync(new URL("../src/api/publicData.js", import.meta.url), "utf8");
  assert.ok(impact.includes('listActiveCampaigns({ limit: 500, category: "environment" })'));
  assert.ok(publicData.includes('if (category === "environment") query = query.eq("category", "environment");'),
    "category must be filtered by Supabase before applying the 500-record limit");
  assert.match(impact, /Counts are limited to this result window/,
    "do not claim a complete environmental campaign census from a bounded query");
  assert.match(impact, /Cloudflare Pages and Workers/);
  assert.match(impact, /100% renewable-energy matching/);
  assert.match(impact, /31,000 metric tons CO₂e/);
  assert.match(impact, /company-wide disclosures, not independently measured carbon savings/);
  assert.match(impact, /https:\/\/www\.cloudflare\.com\/impact\//);
  assert.doesNotMatch(impact, /IFund is carbon neutral|IFund has saved [0-9]+ tons/i);
});
