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

test("repair round: credits never overlapped, banners fill width", () => {
  const css = read("src/styles/visual-redesign.css");
  // Caption well follows the credit in flow — no negative margin over it.
  assert.doesNotMatch(css, /\.ifund-art-banner-well \{[^}]*margin:\s*-/);
  // 2026-12-20 art integration: well moved INSIDE the frame as overlay.
  assert.match(css, /\.ifund-art-integrated \.ifund-hubble-art-frame/);
  assert.match(css, /\.ifund-art-overlay \{/);
  // Capped frames fill container width at fixed height (aspect-ratio +
  // max-height shrank banners to ~370px); cover keeps aspect undistorted.
  assert.match(css, /\.ifund-art-banner \.ifund-hubble-art-frame \{ height: clamp\(10rem, 32vw, 20rem\)/);
  assert.match(css, /aspect-ratio: auto !important/);
  assert.match(css, /\.ifund-hubble-art-frame > img \{[^}]*object-fit: cover/);
  assert.doesNotMatch(css, /\.ifund-(art-banner|sidebar-art|card-art-strip) \.ifund-hubble-art-frame \{ max-height/);
  // Credit renders after the frame in DOM order, in normal flow.
  const art = read("src/components/cosmic/HubbleArt.jsx");
  assert.ok(art.indexOf("ifund-hubble-art-frame") < art.indexOf("ifund-hubble-credit"));
});

test("repair round: light home heading contrast, sidebar art in nav flow", () => {
  const css = read("src/styles/visual-redesign.css");
  // Eclipse layer is hero-only; below-hero light surface + token text.
  assert.match(css, /\.ifund-eclipse \{ inset: 0 0 auto; height: min\(100dvh, 72rem\)/);
  assert.match(read("src/components/home/HomeCampaignCards.jsx"), /Missions in Orbit<\/h2>/);
  assert.match(read("src/components/home/HomeCampaignCards.jsx"), /text-foreground">Missions in Orbit/);
  // Sidebar art + orbit render inside the scrollable nav, not fixed below it.
  const layout = read("src/components/Layout.jsx");
  assert.match(layout, /renderNav\("desktop", rail, \(<>/);
  assert.match(layout, /renderNav\("drawer", false, \(<>/);
  assert.doesNotMatch(layout, /ifund-sidebar-art shrink-0/);
});

test("repair round: no stray brace, floating controls yield to drawer", () => {
  const companion = read("src/components/agents/GlobalAgentCompanion.jsx");
  assert.doesNotMatch(companion, /AgentSidePanel[^>]*\/>\}/);
  const css = read("src/styles/visual-redesign.css");
  assert.match(css, /body:has\(#mobile-menu\) \.ifund-global-pill-rail/);
  assert.match(css, /body:has\(#mobile-menu\) \.ifund-quick-actions/);
  assert.match(read("src/components/QuickActions.jsx"), /ifund-quick-actions fixed/);
  assert.match(css, /\[data-page-scroll\] \{ scroll-padding-bottom/);
  assert.match(read("src/components/Layout.jsx"), /md:pb-28/);
});

test("repair round: tab rows wrap, Zenith voice controls reachable", () => {
  const css = read("src/styles/visual-redesign.css");
  assert.match(css, /\.ifund-tabbar \{ flex-wrap: wrap; overflow-x: visible/);
  assert.match(css, /\.ifund-agent-side-panel \{ overflow-y: auto/);
  assert.match(css, /\.ifund-agent-panel-compose \{\s*position: sticky; bottom: 0/);
});

// --- Repair round 2 2026-12-20: portrait recheck (c) + (f) ---
function luminance(hex) {
  const c = hex.replace("#", "");
  const rgb = [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

test("(c) home hero strip is a dark well with AA text in both themes", () => {
  const home = read("src/pages/Home.jsx");
  assert.match(home, /ifund-home-hero-strip/);
  // Strip wraps walkthrough/app/count/cue/credit, not just part of it.
  const strip = home.slice(home.indexOf("ifund-home-hero-strip"));
  for (const text of ["New? Take the walkthrough", "Get the IFund app",
    "active missions in orbit right now", "Missions in Orbit",
    "Eclipse artwork generated in-browser"]) {
    assert.ok(strip.includes(text), `strip contains: ${text}`);
  }
  const css = read("src/styles/visual-redesign.css");
  const bg = css.match(/\.ifund-home-hero-strip \{[^}]*background: (#[0-9a-f]{6})/i)[1];
  const fg = css.match(/\.ifund-home-hero-strip \{[^}]*color: (#[0-9a-f]{6})/i)[1];
  const muted = css.match(/\.ifund-home-hero-strip p \{ color: (#[0-9a-f]{6})/i)[1];
  const link = css.match(/\.ifund-home-hero-strip a \{ color: (#[0-9a-f]{6})/i)[1];
  for (const [name, color] of [["text", fg], ["muted", muted], ["link", link]]) {
    assert.ok(contrast(color, bg) >= 4.5, `${name} ${color} on ${bg} = ${contrast(color, bg).toFixed(2)}:1 >= 4.5`);
  }
  // No light-theme override may lighten the well (both themes same).
  assert.doesNotMatch(css, /:not\(\.dark\)[^{]*\.ifund-home-hero-strip/);
});

test("(f) floating rail + QuickActions hidden below lg, replacements reachable", async () => {
  const css = read("src/styles/visual-redesign.css");
  assert.match(css, /@media \(max-width: 1023\.98px\) \{\s*\.ifund-global-pill-rail,\s*\.ifund-quick-actions \{ display: none !important; \}/);
  const { BOTTOM_TABS, PUBLIC_BOTTOM_TABS, PRIMARY_NAV, MORE_NAV } = await import("../src/lib/navModel.mjs");
  for (const tabs of [BOTTOM_TABS, PUBLIC_BOTTOM_TABS]) {
    assert.ok(tabs.some((t) => t.to === "/create" && t.label === "Launch"), "Launch in bottom nav");
    assert.ok(tabs.some((t) => t.to === "/agents" && t.label === "ZENITH"), "ZENITH in bottom nav");
  }
  // Bottom-nav ZENITH opens the one chat panel, not just the page.
  assert.match(read("src/components/MobileBottomNav.jsx"),
    /to === "\/agents"\) window\.dispatchEvent\(new CustomEvent\("ifund-open-agent"/);
  // Account reachable: drawer row (signed-in profile / signed-out
  // login) + nav model profile/following destinations preserved.
  const layout = read("src/components/Layout.jsx");
  assert.match(layout, /ifund-drawer-account/);
  assert.match(layout, /showMemberNav \? "\/profile" : "\/login"/);
  const all = [...PRIMARY_NAV, ...MORE_NAV];
  assert.ok(all.some((t) => t.to === "/profile"), "profile in drawer/sidebar nav");
  assert.ok(all.some((t) => t.to === "/following"), "following in drawer/sidebar nav");
});
