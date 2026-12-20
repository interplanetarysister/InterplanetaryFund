import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const categories = read("../src/components/campaigns/CampaignCategoryGrid.jsx");
const missions = read("../src/pages/MyMissions.jsx");
const templates = read("../src/pages/CampaignTemplates.jsx");
const editor = read("../src/pages/CreateCampaign.jsx");
const terms = read("../src/pages/Terms.jsx");
const privacy = read("../src/pages/Privacy.jsx");

test("campaign category cards use the shared cosmic surface and touch target", () => {
  assert.match(categories, /ifund-tap ifund-night-card ifund-cosmic-panel group flex min-h-\[92px\]/);
  assert.match(categories, /aria-pressed=\{active\}/);
});

test("private Mission and campaign editor surfaces use the shared cosmic panel", () => {
  // Night-sky cards (owner decision 2026-12-01): the night class sits
  // ALONGSIDE bg-card / border-border and the cosmic panel, never instead.
  assert.match(missions, /ifund-night-card ifund-cosmic-panel space-y-4 rounded-2xl/);
  assert.match(missions, /ifund-night-card ifund-cosmic-panel group flex flex-col justify-start/);
  assert.match(editor,/stepNames=\["Your idea","Your story","Ready to share"\]/);
  // Slice 3: wizard card outline is the color-coded stage outline
  // (2px, AA on slate-950) instead of the faint cyan-300/25 border.
  assert.match(editor,/ifund-stage-outline relative mx-auto w-full max-w-2xl overflow-hidden rounded-\[2rem\] bg-slate-950 text-white shadow-2xl/);
  assert.equal((editor.match(/<section className=\{/g)||[]).length,1);
  assert.doesNotMatch(editor,/ifund-cosmic-panel space-y-5 rounded-2xl border border-border bg-card/);
  assert.match(templates, /details className="ifund-night-card ifund-cosmic-panel rounded-2xl border/);
});

test("night-sky cards: campaign, discovery, dashboard and home cards carry ifund-night-card", () => {
  const card = read("../src/components/campaigns/CampaignCard.jsx");
  const discover = read("../src/pages/Discover.jsx");
  const dashboard = read("../src/pages/Dashboard.jsx");
  const events = read("../src/components/dashboard/EventsDashboardSection.jsx");
  const home = read("../src/pages/Home.jsx");
  // CampaignCard keeps bg-card / border-border alongside the night class,
  // and the image / progress / TrustBadge areas are untouched.
  assert.match(card, /ifund-night-card ifund-glass-card group bg-card rounded-2xl border border-border/);
  assert.match(card, /<TrustBadge donorCount=/);
  assert.match(card, /role="progressbar" aria-valuenow=\{Math\.round\(pct\)\}/); // progress vine Phase 2
  assert.match(discover, /ifund-night-card ifund-cosmic-panel ifund-art-integrated mb-6 rounded-2xl border border-border p-5/);
  assert.match(dashboard, /ifund-night-card ifund-dashboard-card ifund-dashboard-module/);
  assert.equal((dashboard.match(/ifund-night-card ifund-dashboard-card/g) || []).length, 3);
  assert.match(events, /ifund-night-card space-y-4 rounded-2xl border border-border bg-card/);
  // Events module inner tiles lost their light backgrounds so their text
  // stays readable on the navy night card in light mode.
  assert.doesNotMatch(events, /bg-background|bg-muted\/40/);
  // Home step cards extracted to StepLinkCard in StageKit (2026-12-17);
  // night-card surface contract follows the component.
  assert.match(home, /<StepLinkCard /);
  const stageKit = read("../src/components/ui/StageKit.jsx");
  assert.match(stageKit, /ifund-night-card group block rounded-2xl border border-border bg-card p-6/);
  // CampaignTemplates header and sections are night cards too.
  assert.match(templates, /ifund-night-card ifund-cosmic-panel relative overflow-hidden rounded-3xl/);
  // Forms, dialogs and checkout are NOT night cards: no night class on
  // the campaign editor (verified above) or the finance dashboard.
  const finance = read("../src/pages/FinanceDashboard.jsx");
  assert.doesNotMatch(finance, /ifund-night-card/);
});

test("standalone legal pages use the public cosmic background", () => {
  // Sprint 3 (2026-11-25): the ifund-legal modifier keeps the public cosmic
  // background (soft washes + side rails) while confining the sacred-geometry
  // lines off the body-text column.
  assert.match(terms, /className="ifund-public ifund-legal min-h-screen/);
  assert.match(privacy, /className="ifund-public ifund-legal min-h-screen/);
});

test("template handoff remains visible and does not change creator safeguards", () => {
  assert.match(editor, /Starting layout: \{templateStyle\(previewStyle\)\.name\}/);
  assert.match(editor, /Publishing does not need an AI review or a story-length target\. You can improve your campaign later in Command Center\./);
  assert.match(editor, /Your existing draft is never overwritten|Your account drafts will not be overwritten/i);
});
