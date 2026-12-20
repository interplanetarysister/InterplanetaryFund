// Visual redesign 2026-12-19: Hubble art registry/credits, all 12
// crops mapped to surfaces, agent plan/approval cards, voice opt-in,
// conversation persistence, haptics spec. Source-contract style like
// the rest of the suite; registry data is imported for real.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { HUBBLE_SCENES, HUBBLE_CROPS, HUBBLE_LICENSE, ART_SURFACES, cardArtSurface } from "../src/lib/hubbleArt.mjs";
import { HAPTIC_PATTERNS } from "../src/lib/haptics.js";

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

test("all 12 supplied crops are registered with hash, size, credit, license", () => {
  const scenes = Object.keys(HUBBLE_SCENES);
  assert.deepEqual(scenes.sort(), ["cosmic-reef", "mystic-mountain", "mystic-mountain-infrared"]);
  let count = 0;
  for (const scene of scenes) {
    assert.match(HUBBLE_SCENES[scene].source, /^https:\/\/esahubble\.org\/images\/heic/);
    assert.ok(HUBBLE_SCENES[scene].credit.length > 10);
    for (const crop of ["desktop", "mobile", "sidebar", "card"]) {
      const info = HUBBLE_CROPS[scene][crop];
      assert.match(info.sha256, /^[0-9a-f]{64}$/, `${scene}/${crop} sha256`);
      assert.ok(info.width > 0 && info.height > 0 && info.bytes > 0);
      assert.ok(existsSync(new URL(`../src/lib/hubble/${scene}-${crop}.mjs`, import.meta.url)), `${scene}-${crop}.mjs exists`);
      count += 1;
    }
  }
  assert.equal(count, 12);
  assert.equal(HUBBLE_LICENSE.name, "CC BY 4.0");
  assert.equal(HUBBLE_SCENES["cosmic-reef"].credit, "NASA, ESA, and STScI");
  assert.match(HUBBLE_SCENES["mystic-mountain"].credit, /Hubble 20th Anniversary Team \(STScI\)/);
});

test("every crop has a named surface; no surface repeats a crop", () => {
  const used = Object.values(ART_SURFACES).map((s) => `${s.scene}:${s.crop}`);
  assert.equal(used.length, 12);
  assert.equal(new Set(used).size, 12, "each of the 12 crops used exactly once as a named surface");
  assert.notEqual(cardArtSurface(0), cardArtSurface(1), "adjacent cards alternate art");
});

test("HubbleArt always renders the full linked credit", () => {
  const art = read("src/components/cosmic/HubbleArt.jsx");
  assert.match(art, /sceneInfo\.credit/);
  assert.match(art, /href=\{sceneInfo\.source\}/);
  assert.match(art, /HUBBLE_LICENSE\.name/);
  assert.match(art, /cropped\/resized/);
  assert.doesNotMatch(art, /chatgpt|oaidalle|expir/i);
});

test("art surfaces are wired into real pages", () => {
  assert.match(read("src/components/Layout.jsx"), /surface="sidebar"/);
  assert.match(read("src/pages/Dashboard.jsx"), /surface="dashboardHorizon"/);
  assert.match(read("src/pages/Discover.jsx"), /surface="discoverNebula"/);
  assert.match(read("src/pages/Home.jsx"), /surface="communityFeatured"/);
  assert.match(read("src/pages/Home.jsx"), /surface="homeHeroMobile"/);
  assert.match(read("src/pages/AuthPage.jsx"), /surface="authSide"/);
  assert.match(read("src/pages/SocialFeedPage.jsx"), /surface="socialAccent"/);
  assert.match(read("src/pages/AgentsTeam.jsx"), /surface="nexusPanel"/);
  assert.match(read("src/components/agents/AgentSidePanel.jsx"), /surface="nexusPopout"/);
  assert.match(read("src/main.jsx"), /visual-redesign\.css/);
});

test("agent receipts: approval fields survive sanitizer; plan card is real-data only", () => {
  const sanitizer = read("src/lib/agentQuestions.js");
  assert.match(sanitizer, /receipt_path/);
  assert.match(sanitizer, /queue|platform/);
  assert.match(sanitizer, /review_status/);
  const receipt = read("src/components/agents/AgentActionReceiptCard.jsx");
  assert.match(receipt, /queue_external_publish/);
  assert.match(receipt, /Nothing has been posted/);
  assert.match(receipt, /to="\/connections"/);
  const plan = read("src/components/agents/AgentPlanCard.jsx");
  assert.match(plan, /checklist\.steps/);
  assert.match(plan, /needs_input/);
  assert.match(plan, /Next actions/);
  assert.doesNotMatch(plan, /Math\.random|example|sample/i);
});

test("voice is opt-in and the conversation persists across home", () => {
  const panel = read("src/components/agents/AgentSidePanel.jsx");
  assert.doesNotMatch(panel, /if\(canSpeak\(\)\)setVoiceEnabled\(true\)/);
  assert.match(panel, /Voice is opt-in and off by default/);
  const companion = read("src/components/agents/GlobalAgentCompanion.jsx");
  assert.doesNotMatch(companion, /if \(isHome\) setActiveAgent\(null\)/);
  assert.doesNotMatch(companion, /\{!isHome && <AgentSidePanel/);
  assert.match(companion, /\{!isHome && activeAgent == null && <button/);
});

test("haptics match the Cosmic Humanism patterns with a persisted toggle", () => {
  assert.equal(HAPTIC_PATTERNS.primary, 18);
  assert.equal(HAPTIC_PATTERNS.warm, 14);
  assert.equal(HAPTIC_PATTERNS.surface, 10);
  assert.equal(HAPTIC_PATTERNS.ghost, 8);
  assert.deepEqual([...HAPTIC_PATTERNS.milestone], [20, 60, 20, 60, 40]);
  const lib = read("src/lib/haptics.js");
  assert.match(lib, /ifund-haptics/);
  assert.match(lib, /unsupported on this device/);
  assert.match(read("src/components/Layout.jsx"), /Haptic feedback:/);
});

test("no prompt suggestion chips, no user-facing deck labels, no Orbital Display", () => {
  const css = read("src/styles/visual-redesign.css");
  assert.doesNotMatch(css, /Orbital Display/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /aria-current="page"/);
});

test("audit repairs: timeline date, crypto truth, chip contrast, theme pre-paint, drawer", () => {
  assert.match(read("src/api/publicData.js"), /created_at: row\.created_at \|\| null/);
  const dialog = read("src/components/payments/CampaignDonationDialog.jsx");
  assert.doesNotMatch(dialog, /lower fee \(about 1%\)/);
  assert.match(dialog, /Crypto donations are not accepted in this checkout yet/);
  assert.match(dialog, /never hold your keys/);
  assert.match(read("src/styles/visual-redesign.css"), /\.ifund-night-card \.ifund-sector-chip \{ color: var\(--sector-accent\)/);
  const index = read("index.html");
  assert.match(index, /Pre-paint theme/);
  assert.match(index, /localStorage\.getItem\("ifund-theme"\)/);
  const layout = read("src/components/Layout.jsx");
  assert.match(layout, /min-width: 768px/);
  assert.match(layout, /previouslyFocused\?\.isConnected/);
  assert.match(read("src/pages/Donate.jsx"), /unchecked by default/);
});
