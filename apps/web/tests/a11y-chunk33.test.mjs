import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const srcRoot = new URL("../src/", import.meta.url);
const src = (path) => readFileSync(new URL(path, srcRoot), "utf8");

// A11y chunk 33: ID-reference integrity audit.
//
// Trace of the 254 .jsx files in apps/web/src (post-fix counts):
// - 216 literal id="..." attributes, 204 unique values. The 9
//   duplicated literal values (21 occurrences) never co-render:
//   campaign-title/-summary/-story/-category/-cover/-goal are the
//   same field ids on the distinct /create and /workspace/campaign/:id
//   routes (campaign-story also labels the read-only story section on
//   the campaign detail route); campaign-detail is the single
//   selected row's panel in MyCampaigns / CampaignStrategy /
//   MobileMyCampaigns (three distinct routes, one selected at a
//   time); main-content is Layout's scroll container vs the
//   standalone Home and 404 routes, which render outside Layout;
//   saved-work is AgentsTeam's signed-out sign-in section vs the
//   signed-in history <details> (mutually exclusive on `user`).
// - 130 literal ID references (aria-labelledby 80, htmlFor 31,
//   aria-controls 12, aria-describedby 7; aria-owns 0). 48
//   aria-labelledby targets have no literal id because they name
//   tab buttons whose ids are built as id={`<prefix>-tab-${item.id}`}
//   in the same file, with the suffixes coming from the tab
//   definition arrays. Every other literal reference resolves to a
//   literal id in the same file, except the two
//   aria-controls="connection-details" tile groups, whose single
//   panel is rendered by ConnectionDetailPanel in both hosts.
//   All 31 literal htmlFor targets are labelable elements
//   (input/textarea/select, or the Input wrapper) in the same file.
// - Dynamic ids: useId() namespaces the reusable disclosure/panel
//   components (CollapsibleSection, SearchableSelect, PlanetButton,
//   PromptComposer, PostAccessibilityEditor, ...); list items key
//   their ids by record id (post-${post.id}, "draft-target-" +
//   item.review_id, ...); Layout namespaces its desktop/drawer nav
//   section ids by instance so the two mounted navs never collide.
// One real defect was fixed in this chunk: CampaignShareButton is
// rendered once per active campaign in the MyCampaigns list, but its
// panel/heading/embed-code ids were literals, so with two share
// panels open the ids duplicated and every button's aria-controls
// (and the embed label's htmlFor) resolved to the first campaign's
// panel. Its ids are now useId()-namespaced per instance.

const DUPLICATE_IDS = {
  "campaign-category": 2,
  "campaign-cover": 2,
  "campaign-detail": 3,
  "campaign-goal": 2,
  "campaign-story": 3,
  "campaign-summary": 2,
  "campaign-title": 2,
  "main-content": 3,
  "saved-work": 2,
};

function scan() {
  const ids = [];
  const refs = [];
  const texts = new Map();
  const walk = (dir, prefix) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const url = new URL(`${entry.name}${entry.isDirectory() ? "/" : ""}`, dir);
      if (entry.isDirectory()) walk(url, `${prefix}${entry.name}/`);
      else if (entry.name.endsWith(".jsx")) {
        const text = readFileSync(url, "utf8");
        const file = `${prefix}${entry.name}`;
        texts.set(file, text);
        for (const match of text.matchAll(/(?<![\w-])id\s*=\s*"([^"]+)"/g)) {
          ids.push({ id: match[1], file });
        }
        for (const match of text.matchAll(
          /(?<![\w-])(aria-labelledby|aria-describedby|aria-controls|aria-owns|htmlFor)\s*=\s*"([^"]+)"/g,
        )) {
          for (const target of match[2].split(/\s+/)) {
            refs.push({ attr: match[1], target, file });
          }
        }
      }
    }
  };
  walk(srcRoot, "");
  return { ids, refs, texts };
}

// Defect predicates, self-checked below so the pins cannot pass
// vacuously: a duplicated literal id and a dangling literal
// reference are each defects unless audited above.
const duplicatesOf = (ids) => {
  const counts = {};
  for (const { id } of ids) counts[id] = (counts[id] || 0) + 1;
  return Object.fromEntries(Object.entries(counts).filter(([, n]) => n > 1));
};
const danglingOf = (ids, refs) => {
  const known = new Set(ids.map(({ id }) => id));
  return refs.filter(({ target }) => !known.has(target));
};

test("scanner self-check: synthetic duplicates and dangling refs are caught", () => {
  assert.deepEqual(
    duplicatesOf([{ id: "a" }, { id: "a" }, { id: "b" }]),
    { a: 2 },
  );
  assert.deepEqual(duplicatesOf([{ id: "a" }, { id: "b" }]), {});
  assert.deepEqual(
    danglingOf([{ id: "a" }], [{ target: "a" }, { target: "gone" }]),
    [{ target: "gone" }],
  );
  assert.deepEqual(danglingOf([{ id: "a" }], [{ target: "a" }]), []);
});

test("literal id inventory pinned: 222 ids, only the audited non-co-rendering duplicates", () => {
  const { ids } = scan();
  assert.equal(ids.length, 222); // +planet-vault, planet-vault-heading Phase 3
  assert.equal(new Set(ids.map(({ id }) => id)).size, 210); // +planet-vault ids Phase 3
  assert.deepEqual(duplicatesOf(ids), DUPLICATE_IDS);
  // saved-work: signed-out section vs signed-in details.
  const agents = src("pages/AgentsTeam.jsx");
  assert.match(agents, /\{savedWorkId && !user && authStatus!=="loading" && <section id="saved-work"/);
  assert.match(agents, /\{user && <details id="saved-work"/);
  // main-content: Home and the 404 are standalone routes outside Layout.
  const app = src("App.jsx");
  assert.match(app, /<Route path="\/" element=\{<Home \/>\} \/>/);
  assert.match(app, /<Route path="\*" element=\{<PageNotFound \/>\} \/>/);
  assert.match(app, /<Route element=\{<Layout \/>\}>/);
  // campaign field ids: distinct create vs workspace routes.
  assert.match(app, /<Route path="\/create" element=\{<MemberAccess><CreateCampaign \/><\/MemberAccess>\} \/>/);
  assert.match(app, /<Route path="\/workspace\/campaign\/:id" element=\{<MemberAccess><CampaignWorkspace \/><\/MemberAccess>\} \/>/);
  // campaign-detail: only the selected row expands.
  assert.match(src("pages/MyCampaigns.jsx"), /\{isSelected && <div id="campaign-detail"/);
  assert.match(src("mobile/MobileMyCampaigns.jsx"), /\{selected\?\.id===c\.id&&<div id="campaign-detail"/);
});

test("literal references pinned: 133 total, dangling set is exactly the dynamic tab ids", () => {
  const { ids, refs, texts } = scan();
  assert.equal(refs.length, 133); // +aria-labelledby planet-vault-heading Phase 3
  const byAttr = {};
  for (const ref of refs) byAttr[ref.attr] = (byAttr[ref.attr] || 0) + 1;
  assert.deepEqual(byAttr, {
    "aria-labelledby": 82, // +planet-vault-heading Phase 3
    htmlFor: 32, // +command-search label Phase 1
    "aria-controls": 12,
    "aria-describedby": 7,
  });
  const dangling = danglingOf(ids, refs);
  assert.equal(dangling.length, 48);
  for (const ref of dangling) {
    assert.equal(ref.attr, "aria-labelledby", `${ref.file} ${ref.target}`);
    const prefix = ref.target.match(/^(.+)-tab-/)[1];
    // The tab button id is built from the same prefix in the same file.
    assert.ok(
      texts.get(ref.file).includes("id={`" + prefix + "-tab-${"),
      `${ref.file} must build ${ref.target} dynamically`,
    );
  }
  // Every resolvable reference resolves in its own file, except the
  // two connection-details tile groups (single shared panel).
  const idsByFile = new Map();
  for (const { id, file } of ids) {
    if (!idsByFile.has(file)) idsByFile.set(file, new Set());
    idsByFile.get(file).add(id);
  }
  const crossFile = refs.filter(
    (ref) => !dangling.includes(ref) && !idsByFile.get(ref.file)?.has(ref.target),
  );
  assert.deepEqual(
    crossFile.map((r) => `${r.file}:${r.attr}=${r.target}`).sort(),
    [
      "components/onboarding/OnboardingConnections.jsx:aria-controls=connection-details",
      "pages/Connections.jsx:aria-controls=connection-details",
    ],
  );
  assert.match(src("components/onboarding/OnboardingConnections.jsx"), /<ConnectionDetailPanel workspace=\{workspace\} \/>/);
  assert.match(src("pages/Connections.jsx"), /<ConnectionDetailPanel workspace=\{workspace\} \/>/);
  assert.match(src("components/connections/ConnectionDetailPanel.jsx"), /<section id="connection-details"/);
});

test("every literal htmlFor targets a labelable element in the same file", () => {
  const { refs, texts } = scan();
  const labelable = new Set(["input", "textarea", "select", "Input"]);
  for (const ref of refs.filter((r) => r.attr === "htmlFor")) {
    const tag = texts.get(ref.file).match(
      new RegExp(`<(\\w+)[^>]*\\bid="${ref.target}"`, "s"),
    )?.[1];
    assert.ok(labelable.has(tag), `${ref.file} htmlFor=${ref.target} -> ${tag}`);
  }
});

test("chunk 33 fix: CampaignShareButton ids are per-instance, safe in the MyCampaigns list", () => {
  const button = src("components/campaigns/CampaignShareButton.jsx");
  // No literal ids remain in the component.
  assert.doesNotMatch(button, /(?<![\w-])id\s*=\s*"/);
  assert.doesNotMatch(button, /aria-controls="campaign-share-panel"/);
  assert.doesNotMatch(button, /htmlFor="campaign-embed-code"/);
  assert.match(button, /import \{ useEffect, useId, useRef, useState \} from "react";/);
  assert.match(button, /const uid = useId\(\);/);
  assert.match(button, /const panelId = `campaign-share-panel-\$\{uid\}`;/);
  assert.match(button, /const embedHeadingId = `campaign-embed-heading-\$\{uid\}`;/);
  assert.match(button, /const embedCodeId = `campaign-embed-code-\$\{uid\}`;/);
  assert.match(button, /aria-controls=\{panelId\}/);
  assert.match(button, /<div id=\{panelId\} className="mt-3 space-y-3">/);
  assert.match(button, /<section aria-labelledby=\{embedHeadingId\}/);
  assert.match(button, /<h3 id=\{embedHeadingId\}/);
  assert.match(button, /<label htmlFor=\{embedCodeId\}/);
  assert.match(button, /<textarea id=\{embedCodeId\}/);
  // It really is rendered per campaign row, which is why literals broke.
  assert.match(src("pages/MyCampaigns.jsx"), /<CampaignShareButton campaign=\{campaign\} ownerView \/>/);
});

test("dynamic id patterns stay collision-safe: useId, record-keyed, instance-namespaced", () => {
  const { texts } = scan();
  let useIdCalls = 0;
  for (const text of texts.values()) useIdCalls += [...text.matchAll(/useId\(\)/g)].length;
  assert.equal(useIdCalls, 24);
  // Layout's two mounted navs namespace section ids by instance.
  assert.match(src("components/Layout.jsx"), /const sectionKey = `\$\{instance\}-\$\{key\}`;/);
  assert.match(src("components/Layout.jsx"), /aria-controls=\{`ifund-nav-\$\{sectionKey\}`\}/);
  assert.match(src("components/Layout.jsx"), /<div id=\{`ifund-nav-\$\{sectionKey\}`\}/);
  // PromptComposer suffixes its caller id with useId.
  assert.match(src("components/prompt/PromptComposer.jsx"), /const inputId = `\$\{id\}-\$\{generatedId\}`;/);
  // List-item ids are keyed by the record, not shared literals.
  assert.match(src("components/SocialPostList.jsx"), /id=\{`post-\$\{post\.id\}`\}/);
  assert.match(src("components/agents/EditorialAgentQueue.jsx"), /id=\{"draft-target-" \+ item\.review_id\}/);
  // CampaignDocuments' literal file-input id can only mount once:
  // MyCampaigns expands a single campaign's documents at a time.
  assert.match(src("pages/MyCampaigns.jsx"), /documentCampaignId===campaign\.id&&<div id=\{"campaign-documents-"\+campaign\.id\}/);
});
