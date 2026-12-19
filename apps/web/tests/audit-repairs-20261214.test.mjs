import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  createSearchInputState, typeSearchInput, reconcileSearchParam,
} from "../src/lib/searchInputSync.mjs";
import { SAFE_REDIRECTS } from "../src/lib/pageMeta.mjs";
import { isKnownSpaPath } from "../functions/[[path]].js";

const read = (name) => readFileSync(new URL("../" + name, import.meta.url), "utf8");

// 2026-12-14 browser sweep + feature audit repairs.

// --- Search inputs dropping typed characters ----------------------------
// Root cause: Discover/Help bound the input value to the ?q= URL param
// and wrote each keystroke through an async router replace; re-renders
// from the stale param ate characters ("Vader" -> "Vder").
test("rapid typing survives lagging URL echoes (Vader / donate)", () => {
  for (const word of ["Vader", "donate"]) {
    let state = createSearchInputState("");
    // Type the whole word before any router echo lands.
    for (let i = 1; i <= word.length; i++) state = typeSearchInput(state, word.slice(0, i));
    assert.equal(state.local, word);
    // Lagging intermediate echoes arrive afterwards, in order.
    for (let i = 1; i <= word.length; i++) {
      state = reconcileSearchParam(state, word.slice(0, i));
      assert.equal(state.local, word, `echo ${word.slice(0, i)} must not overwrite ${word}`);
    }
  }
});

test("interleaved typing and echoes never lose characters", () => {
  let state = createSearchInputState("");
  state = typeSearchInput(state, "V");
  state = typeSearchInput(state, "Va");
  state = reconcileSearchParam(state, "V"); // stale echo
  assert.equal(state.local, "Va");
  state = typeSearchInput(state, "Vad");
  state = reconcileSearchParam(state, "Va"); // stale echo
  assert.equal(state.local, "Vad");
  state = typeSearchInput(state, "Vader");
  state = reconcileSearchParam(state, "Vad");
  state = reconcileSearchParam(state, "Vader");
  assert.equal(state.local, "Vader");
});

test("external param changes are adopted (Back / shared link / clear)", () => {
  let state = createSearchInputState("vader");
  state = reconcileSearchParam(state, "animals");
  assert.equal(state.local, "animals");
  state = reconcileSearchParam(state, "");
  assert.equal(state.local, "");
});

test("Discover, Help and Atlas use the local-state search hook", () => {
  for (const [page, param] of [
    ["src/pages/Discover.jsx", "q"],
    ["src/pages/Help.jsx", "q"],
    ["src/pages/Atlas.jsx", "atlasQ"],
  ]) {
    const src = read(page);
    assert.match(src, new RegExp(`useSearchParamInput\\("${param}"\\)`), page);
    assert.doesNotMatch(src, new RegExp(`params\\.get\\("${param}"\\)|searchParams\\.get\\("${param}"\\)`),
      page + " must not bind the input value to the URL param");
  }
  const hook = read("src/hooks/useUrlState.js");
  assert.match(hook, /reconcileSearchParam/);
  assert.match(hook, /\{ replace: true \}/);
});

// --- Footer "Help & Legal" ----------------------------------------------
// /help/legal matched /help/:slug with no such article ("Help article
// unavailable"); the working page is /legal.
test("footer Help & Legal href resolves to the existing /legal route", () => {
  const footer = read("src/components/LegalFooter.jsx");
  const match = footer.match(/<Link to="([^"]+)"[^>]*>Help & Legal<\/Link>/);
  assert.ok(match, "footer carries a Help & Legal link");
  assert.equal(match[1], "/legal");
  const app = read("src/App.jsx");
  assert.match(app, /<Route path="\/legal" element=\{<LegalHub \/>\} \/>/);
  assert.equal(isKnownSpaPath("/legal"), true);
});

test("/help/legal redirects to /legal instead of an unavailable article", () => {
  assert.equal(SAFE_REDIRECTS["/help/legal"], "/legal");
  const app = read("src/App.jsx");
  assert.match(app, /<Route path="\/help\/legal" element=\{<LegacyRedirect to="\/legal" \/>\} \/>/);
  assert.equal(isKnownSpaPath("/help/legal"), true);
});

// --- Minor visual / aria repairs -----------------------------------------
test("footer PayPal hosted-page link is AA-readable in dark theme", () => {
  const src = read("src/components/payments/PlatformSupportHostedButton.jsx");
  // .dark remaps the card's bg-white to a dark surface; the arbitrary
  // #003087 text was not remapped (dark blue on dark). sky-300 on the
  // dark card surface is >7:1.
  assert.match(src, /text-\[#003087\][^"]*dark:text-sky-300/);
});

test("Globe chart cards follow the .dark class, not the OS preference", () => {
  const css = read("src/index.css");
  assert.match(css, /\.dark \.ifund-chart-card\{background:#131c30/);
  assert.doesNotMatch(css, /prefers-color-scheme:dark\)\{\.dark \.ifund-chart-card/);
  const chart = read("src/components/analytics/CampaignMetrics.jsx");
  assert.match(chart, /background:\{fill:dark \? "#131c30" : "#fff"\}/);
  assert.match(chart, /ifund-theme-changed/);
});

test("PACIFIC label sits in open ocean, not clipped by the coastline", () => {
  const map = read("src/components/atlas/USCampaignMap.jsx");
  assert.match(map, /rotate\(-90\)" textAnchor="middle"[^>]*>PACIFIC</);
  assert.doesNotMatch(map, /<text x="85" y="70"[^>]*>PACIFIC</);
});

test("Discover category chips wrap (no scrollbar / cut-off chip) with clear pressed state", () => {
  const src = read("src/pages/Discover.jsx");
  assert.match(src, /flex flex-wrap gap-2 pb-2 mb-6" role="group" aria-label="Filter campaigns by category"/);
  assert.doesNotMatch(src, /overflow-x-auto pb-2 mb-6/);
  assert.match(src, /aria-pressed=\{category === c\}/);
  // Unselected chips are transparent/muted so "All" cannot read as
  // highlighted while another category (e.g. Animals) is pressed.
  assert.match(src, /bg-transparent font-medium text-muted-foreground/);
  assert.match(src, /bg-primary font-semibold text-primary-foreground shadow-md ring-2/);
});

test("Pill rail hides while the Agents panel owns the right edge", () => {
  const companion = read("src/components/agents/GlobalAgentCompanion.jsx");
  assert.match(companion, /activeAgent != null \? " is-panel-open"/);
  const css = read("src/styles/agent-companion.css");
  assert.match(css, /\.ifund-global-pill-rail\.is-panel-open \{ display:none; \}/);
});

test("theme toggle pressed state names the state it controls", () => {
  const src = read("src/components/ThemeToggle.jsx");
  assert.match(src, /aria-pressed=\{darkTheme\}/);
  assert.match(src, /aria-label="Dark theme"/);
  assert.doesNotMatch(src, /aria-label=\{darkTheme \? "Switch to light theme"/);
});

// --- Home campaign cards: intended design, pinned -------------------------
test("Home is deliberately focused; relief section plus general campaign cards render", () => {
  const home = read("src/pages/Home.jsx");
  assert.match(home, /Public entry is deliberately focused/);
  assert.match(home, /reliefCampaigns\.length > 0/);
  // 2026-12-14: general cards added below relief via the shared split,
  // which keeps relief rows out of the general grid (no duplicates).
  assert.match(home, /splitHomeCampaigns\(homeCampaigns\)/);
  assert.match(home, /<HomeCampaignCards campaigns=\{generalCampaigns\} \/>/);
  assert.match(home, /to="\/discover"[^>]*>.*Star Map — explore campaigns/s);
});
