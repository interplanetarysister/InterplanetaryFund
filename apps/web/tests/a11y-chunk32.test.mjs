import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const srcRoot = new URL("../src/", import.meta.url);
const src = (path) => readFileSync(new URL(path, srcRoot), "utf8");

// A11y chunk 32: heading-order / landmark audit.
//
// Trace of all 547 literal headings (h1 120, h2 269, h3 128, h4 24,
// h5 6, h6 0) and 221 literal landmarks (main 98, nav 21, header 89,
// footer 4, aside 9) across the 254 .jsx files in apps/web/src,
// plus the dynamic patterns a literal scan cannot see:
// - 11 files pick Wrapper = embedded ? "section"/"div" : "main" so an
//   embedded panel never nests a second <main> inside its host page,
//   and FinanceDashboard/CampaignEngagement/PlanetaryImpact/
//   SupportTickets likewise demote their Heading/Title h1 -> h2/h3
//   when embedded. CollapsibleSection/StageHeader/CampaignCategoryGrid
//   take a headingLevel prop (h2 default, h3 when nested).
// - The 21 files with >1 literal <h1> are all mutually exclusive
//   branches (loading/error/ready, list/detail, auth modes, access
//   gates that replace their children) — never co-rendered.
// - Exactly one source-order heading skip exists:
//   CampaignAnalysis h1 -> h3, and it is not a rendered skip: the
//   StepCard between them renders StageHeader's default <h2>.
//   Components whose first heading is h3 (cards, dialogs) compose
//   under a page/section h2.
// - Duplicate landmarks: Layout owns no <main> (each routed page owns
//   the single main; LegalFooter is its sibling contentinfo).
//   ScrollableNav "Main navigation" is rendered for the desktop
//   sidebar and the mobile drawer, but the sidebar is hidden below
//   md and the drawer only mounts when open on mobile, so one
//   instance is exposed at a time. Page <header>/<footer> inside
//   <main> are generic, not banner/contentinfo. The 3 unlabeled
//   <aside> exceptions below are nested inside <main>, so they are
//   generic per HTML-AAM, not complementary landmarks.
// Two real defects were fixed in this chunk (attribute-only):
// - AuthPage's account-links <nav> was the only unlabeled nav of 21;
//   embedded in MobileStoreApp it duplicated the labeled "Mobile
//   app navigation" landmark with no distinguishing name.
// - Layout's desktop sidebar <aside> is a top-level complementary
//   landmark with no name; it coexists with labeled complementary
//   asides (AgentSidePanel "Chat with ZENITH", PremiumOpportunity
//   "Optional premium features"), so it now carries a label too.

const MULTI_H1_FILES = [
  "components/auth/AdminAccess.jsx",
  "components/auth/MemberAccess.jsx",
  "components/auth/SuperAdminAccess.jsx",
  "mobile/MobileStoreCampaign.jsx",
  "mobile/MobileStoreEvents.jsx",
  "pages/AuthPage.jsx",
  "pages/CampaignAnalysis.jsx",
  "pages/CampaignWorkspace.jsx",
  "pages/CommunityDetail.jsx",
  "pages/CreateCampaign.jsx",
  "pages/Dashboard.jsx",
  "pages/EmbedCampaign.jsx",
  "pages/Events.jsx",
  "pages/HelpArticle.jsx",
  "pages/MissionWorkspace.jsx",
  "pages/MyCampaigns.jsx",
  "pages/MyPublication.jsx",
  "pages/Profile.jsx",
  "pages/PublicMemberProfile.jsx",
  "pages/SocialFeedPage.jsx",
  "pages/StudioPublishedPage.jsx",
];

// Unlabeled <aside> that are nested in <main> (generic, not a
// complementary landmark). The top-level Layout sidebar is labeled.
const NESTED_ASIDE = new Set([
  "pages/AdminStudio.jsx",
  "pages/MissionWorkspace.jsx",
  "pages/SponsorWithIFund.jsx",
]);

function openingTagEnd(text, start) {
  let depth = 0;
  let quote = null;
  for (let j = start; j < text.length; j += 1) {
    const c = text[j];
    if (quote) {
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'" || c === "`") quote = c;
    else if (c === "{") depth += 1;
    else if (c === "}") depth -= 1;
    else if (c === ">" && depth === 0) return j;
  }
  return -1;
}

function scan() {
  const headings = [];
  const landmarks = [];
  const walk = (dir, prefix) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const url = new URL(`${entry.name}${entry.isDirectory() ? "/" : ""}`, dir);
      if (entry.isDirectory()) walk(url, `${prefix}${entry.name}/`);
      else if (entry.name.endsWith(".jsx")) {
        const text = readFileSync(url, "utf8");
        const file = `${prefix}${entry.name}`;
        for (const match of text.matchAll(/<(h[1-6]|main|nav|header|footer|aside)(?=[\s>/])/g)) {
          const end = openingTagEnd(text, match.index);
          const openTag = end < 0 ? "" : text.slice(match.index, end + 1);
          const site = {
            file,
            line: text.slice(0, match.index).split("\n").length,
            tag: match[1],
            labeled: /aria-label(ledby)?\s*=/.test(openTag),
            label: (openTag.match(/aria-label="([^"]+)"/) || [])[1] || null,
          };
          (/^h[1-6]$/.test(site.tag) ? headings : landmarks).push(site);
        }
      }
    }
  };
  walk(srcRoot, "");
  return { headings, landmarks };
}

// Defect predicates, self-checked below so the pins cannot pass
// vacuously: an unlabeled nav, an unlabeled top-level aside, and a
// rendered heading-level jump are each defects.
const isUnlabeledNav = (site) => site.tag === "nav" && !site.labeled;
const isUnlabeledTopAside = (site) =>
  site.tag === "aside" && !site.labeled && !NESTED_ASIDE.has(site.file);
const isSkip = (prev, next) => Number(next[1]) - Number(prev[1]) > 1;

test("scanner self-check: synthetic defects are caught, audited shapes are not", () => {
  assert.equal(isUnlabeledNav({ tag: "nav", labeled: false }), true);
  assert.equal(isUnlabeledNav({ tag: "nav", labeled: true }), false);
  assert.equal(isUnlabeledTopAside({ tag: "aside", labeled: false, file: "components/Layout.jsx" }), true);
  assert.equal(isUnlabeledTopAside({ tag: "aside", labeled: false, file: "pages/SponsorWithIFund.jsx" }), false);
  assert.equal(isSkip("h1", "h3"), true);
  assert.equal(isSkip("h1", "h2"), false);
  assert.equal(isSkip("h3", "h2"), false);
});

test("heading inventory pinned: 561 headings, multi-h1 files are the audited branch set", () => {
  const { headings } = scan();
  assert.equal(headings.length, 561); // +3 mail PRs drift on main, +3 visual redesign 2026-12-19
  const byTag = {};
  for (const site of headings) byTag[site.tag] = (byTag[site.tag] || 0) + 1;
  assert.deepEqual(byTag, { h1: 121, h2: 277, h3: 133, h4: 24, h5: 6 });
  const h1ByFile = {};
  for (const site of headings.filter((s) => s.tag === "h1")) {
    h1ByFile[site.file] = (h1ByFile[site.file] || 0) + 1;
  }
  assert.deepEqual(
    Object.keys(h1ByFile).filter((f) => h1ByFile[f] > 1).sort(),
    [...MULTI_H1_FILES].sort(),
    "a new multi-h1 file must be audited as mutually exclusive branches before pinning",
  );
});

test("only source-order heading skip is CampaignAnalysis, covered by StepCard's h2", () => {
  const { headings } = scan();
  const byFile = new Map();
  for (const site of headings) {
    if (!byFile.has(site.file)) byFile.set(site.file, []);
    byFile.get(site.file).push(site);
  }
  const skips = [];
  for (const [file, sites] of byFile) {
    for (let i = 1; i < sites.length; i += 1) {
      if (isSkip(sites[i - 1].tag, sites[i].tag)) {
        skips.push(`${file}:${sites[i - 1].tag}@${sites[i - 1].line}->${sites[i].tag}@${sites[i].line}`);
      }
    }
  }
  assert.deepEqual(skips, ["pages/CampaignAnalysis.jsx:h1@251->h3@325"]);
  // The rendered order is h1 -> StepCard h2 -> h3: StepCard renders
  // StageHeader with its default headingLevel 2 between them.
  assert.match(src("pages/CampaignAnalysis.jsx"), /<StepCard compact/);
  const stageKit = src("components/ui/StageKit.jsx");
  assert.match(stageKit, /headingLevel = 2/);
  assert.match(stageKit, /<StageHeader n=\{n\} name=\{name\} hint=\{hint\} onDark=\{onDark\} compact=\{compact\} \/>/);
});

test("landmarks pinned: 227 total, every nav labeled, no duplicate nav names", () => {
  const { landmarks } = scan();
  assert.equal(landmarks.length, 227); // +workspace groups nav 2026-12-19, +Our Story header+nav (labelled IFund) drawer repair
  const byTag = {};
  for (const site of landmarks) byTag[site.tag] = (byTag[site.tag] || 0) + 1;
  assert.deepEqual(byTag, { header: 92, main: 99, nav: 23, footer: 4, aside: 9 });
  assert.deepEqual(landmarks.filter(isUnlabeledNav), []);
  assert.deepEqual(landmarks.filter(isUnlabeledTopAside), []);
  // Literal nav names are unique; the one dynamic nav (StageKit)
  // takes its name from the caller's label prop.
  const labels = landmarks.filter((s) => s.tag === "nav" && s.label).map((s) => s.label);
  assert.equal(labels.length, 22); // +Our Story "IFund" nav
  assert.equal(new Set(labels).size, labels.length);
  assert.match(src("components/ui/StageKit.jsx"), /<nav aria-label=\{label\}/);
  assert.match(src("pages/CampaignAnalysis.jsx"), /label="Report stages"/);
  assert.match(src("pages/Walkthrough.jsx"), /label="Walkthrough steps"/);
});

test("chunk 32 fixes: AuthPage nav and Layout sidebar aside carry distinguishing labels", () => {
  assert.match(src("pages/AuthPage.jsx"), /<nav aria-label="Account options" className="mt-5/);
  // Embedded, that nav coexists with MobileStoreApp's labeled nav.
  assert.match(src("MobileStoreApp.jsx"), /<nav aria-label="Mobile app navigation"/);
  assert.match(src("MobileStoreApp.jsx"), /<AuthPage mode="login" embedded\/>/);
  assert.match(
    src("components/Layout.jsx"),
    /<aside id="ifund-desktop-sidebar" aria-label="IFund sidebar"/,
  );
  // The labeled complementary asides it coexists with keep theirs.
  assert.match(src("components/agents/AgentSidePanel.jsx"), /aria-label="Chat with ZENITH"/);
  assert.match(src("components/subscriptions/PremiumOpportunity.jsx"), /aria-label="Optional premium features"/);
});

test("dynamic Wrapper/Heading demotion keeps embedded panels to one main and one h1", () => {
  for (const file of [
    "pages/AdminFinance.jsx", "pages/AuthPage.jsx", "pages/CampaignEngagement.jsx",
    "pages/FinanceDashboard.jsx", "pages/HealthPrivacy.jsx", "pages/MemberOnboarding.jsx",
    "pages/PlanetaryImpact.jsx", "pages/Privacy.jsx", "pages/ResetPassword.jsx",
    "pages/SupportTickets.jsx", "pages/Terms.jsx",
  ]) {
    assert.match(src(file), /const Wrapper = embedded \? "(section|div)" : "main";/, file);
  }
  // Layout owns no main; each routed page owns the single main and
  // LegalFooter renders as the sibling contentinfo.
  assert.doesNotMatch(src("components/Layout.jsx"), /<main(?=[\s>/])/);
  assert.match(src("components/Layout.jsx"), /each routed page owns the single main/);
  // ScrollableNav's two instances never expose together: desktop
  // sidebar is hidden below md, the drawer mounts only when open.
  const layout = src("components/Layout.jsx");
  assert.match(layout, /ifund-desktop-sidebar hidden md:flex/);
  assert.match(layout, /\{open && \(/);
  assert.match(src("components/ScrollableNav.jsx"), /<nav aria-label="Main navigation"/);
});
