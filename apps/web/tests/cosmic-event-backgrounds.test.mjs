import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { COSMIC_EVENTS, COSMIC_EVENT_NONE, eventForPath } from "../src/lib/cosmicEvents.js";

const webRoot = new URL("../", import.meta.url);

// The 40 primary pages of the consolidation, each with its own event
// (owner choice 2026-11-28: per-page, not site-wide).
const FORTY_PAGES = {
  "/": "supernova",
  "/discover": "comet",
  "/campaign/:id": "eclipse",
  "/create": "solar-flare",
  "/our-story": "nebula",
  "/about": "galaxy",
  "/fundraising-partners": "planetary-alignment",
  "/plans": "pulsar",
  "/download": "meteor-shower",
  "/contact": "aurora",
  "/help": "lunar-eclipse",
  "/terms": "starfield",
  "/privacy": "starfield",
  "/health-privacy": "starfield",
  "/login": "lunar-eclipse",
  "/register": "nebula",
  "/forgot-password": "lunar-eclipse",
  "/reset-password": "lunar-eclipse",
  "/dashboard": "galaxy",
  "/workspace/campaign/:id": "supernova",
  "/campaigns": "eclipse",
  "/following": "aurora",
  "/notifications": "meteor-shower",
  "/media-studio": "nebula",
  "/social": "meteor-shower",
  "/community": "aurora",
  "/events": "comet",
  "/finances": "pulsar",
  "/agents": "solar-flare",
  "/institutions": "galaxy",
  "/connections": "planetary-alignment",
  "/donate": "eclipse",
  "/giving": "aurora",
  "/profile": "galaxy",
  "/permissions": "starfield",
  "/subscriptions": "pulsar",
  "/fundraising-hub": "planetary-alignment",
  "/planetary-impact": "eclipse",
  "/admin": "black-hole",
};

// Public pages mount the background themselves (they render outside Layout).
const PUBLIC_PAGES = {
  // Home.jsx: Eclipse Deck CSS eclipse replaces supernova (Phase 1).
  "src/pages/OurStory.jsx": "nebula",
  "src/pages/About.jsx": "galaxy",
  "src/pages/FundraisingPartners.jsx": "planetary-alignment",
  "src/pages/PublicSubscriptionPlans.jsx": "pulsar",
  "src/pages/DownloadApp.jsx": "meteor-shower",
  "src/pages/Contact.jsx": "aurora",
  "src/pages/Terms.jsx": "starfield",
  "src/pages/Privacy.jsx": "starfield",
  "src/pages/HealthPrivacy.jsx": "starfield",
  "src/pages/DeleteAccount.jsx": "starfield",
  "src/pages/ResetPassword.jsx": "lunar-eclipse",
  "src/pages/StudioPublishedPage.jsx": "nebula",
  "src/lib/PageNotFound.jsx": "starfield",
  "src/pages/HackathonDemo.jsx": "comet",
  "src/pages/HackathonTracker.jsx": "comet",
};

test("every one of the 40 pages maps to a real cosmic event", () => {
  // 39 routable pages: Referrals & Rewards (35) and Volunteer & In-Kind
  // (37) have no standalone route — they inherit their host page's event.
  assert.equal(Object.keys(FORTY_PAGES).length, 39);
  for (const [path, event] of Object.entries(FORTY_PAGES)) {
    assert.ok(COSMIC_EVENTS.includes(event), `${path} maps to unknown event ${event}`);
    // Detail routes resolve through the prefix rules, not exact entries.
    const probe = path.replace(":id", "abc123");
    assert.equal(eventForPath(probe), event, `${path} should resolve to ${event}`);
  }
});

test("eventForPath falls back safely and keeps embeds clean", () => {
  assert.equal(eventForPath("/embed/campaign/123"), COSMIC_EVENT_NONE);
  assert.equal(eventForPath("/embed/campaign/123?x=1"), COSMIC_EVENT_NONE);
  assert.equal(eventForPath("/some-future-route"), "starfield");
  assert.equal(eventForPath(""), "starfield");
  assert.equal(eventForPath("/campaign/abc123"), "eclipse");
  assert.equal(eventForPath("/workspace/campaign/abc123"), "supernova");
  assert.equal(eventForPath("/admin/audit"), "black-hole");
  assert.equal(eventForPath("/social/post/abc123"), "meteor-shower");
  assert.equal(eventForPath("/u/abc123"), "galaxy");
});

test("the background component covers every variant and stays out of the way", async () => {
  const component = await readFile(new URL("src/components/cosmic/CosmicEventBackground.jsx", webRoot), "utf8");
  assert.match(component, /aria-hidden="true"/);
  assert.match(component, /data-cosmic-event=\{event\}/);
  assert.match(component, /event === COSMIC_EVENT_NONE/);
  assert.match(component, /return null/);
  for (const event of COSMIC_EVENTS) {
    assert.match(component, new RegExp(`["']${event.replace("-", "\\-")}["']|\\b${event.replace("-", "\\-")}:`), `${event} has no layers in the component`);
  }
});

test("the event stylesheet defines every variant and freezes on reduced motion", async () => {
  const css = await readFile(new URL("src/styles-cosmic-events.css", webRoot), "utf8");
  const indexCss = await readFile(new URL("src/index.css", webRoot), "utf8");
  assert.match(indexCss, /@import "\.\/styles-cosmic-events\.css";/);
  assert.match(css, /\.cosmic-event \{[^}]*position: fixed/);
  assert.match(css, /\.cosmic-event \{[^}]*pointer-events: none/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /animation: none !important/);
  for (const layer of [
    "ce-stars", "ce-burst-core", "ce-burst-ring", "ce-burst-rays",
    "ce-comet-head", "ce-comet-tail", "ce-eclipse-corona", "ce-eclipse-disc",
    "ce-lunar-glow", "ce-lunar-disc", "ce-flare-arc", "ce-flare-ember",
    "ce-nebula", "ce-galaxy-core", "ce-galaxy-spiral", "ce-orbit",
    "ce-pulsar-core", "ce-pulsar-beam", "ce-meteor", "ce-aurora", "ce-accretion", "ce-hole",
  ]) {
    assert.match(css, new RegExp(`\\.${layer}\\b`), `${layer} has no CSS`);
  }
});

test("Layout paints the page event behind the app content", async () => {
  const layout = await readFile(new URL("src/components/Layout.jsx", webRoot), "utf8");
  assert.match(layout, /import CosmicEventBackground from "@\/components\/cosmic\/CosmicEventBackground";/);
  assert.match(layout, /import \{ eventForPath \} from "@\/lib\/cosmicEvents";/);
  assert.match(layout, /<CosmicEventBackground event=\{eventForPath\(pathname\)\} \/>/);
  assert.match(layout, /className="relative z-10 w-full min-w-0 max-w-full overflow-x-hidden"/);
});

test("every public page mounts its own mapped event", async () => {
  for (const [file, event] of Object.entries(PUBLIC_PAGES)) {
    const source = await readFile(new URL(file, webRoot), "utf8");
    assert.match(source, /import CosmicEventBackground from "@\/components\/cosmic\/CosmicEventBackground";/, `${file} does not import the background`);
    assert.match(source, new RegExp(`<CosmicEventBackground event="${event}" \\/>`), `${file} should mount ${event}`);
  }
  const auth = await readFile(new URL("src/pages/AuthPage.jsx", webRoot), "utf8");
  assert.match(auth, /const cosmicEvent = isRegister \? "nebula" : "lunar-eclipse";/);
  assert.match(auth, /<CosmicEventBackground event=\{cosmicEvent\} \/>/);
});
