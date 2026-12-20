import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(resolve(root, path), "utf8");

// Light-mode night-sky repair (owner decision 2026-12-01): the night sky
// was white-on-white in light mode, not deleted. These tests pin the light
// variants, the opt-in night-card class, and the dark islands that must
// NOT be lightened.

function luminance(hex) {
  const channels = [0, 2, 4].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test("light night sky: star field and glow layers get deep-hued light variants, dark untouched", () => {
  const css = read("src/styles-cosmic-events.css");
  // Dark rules still use white dots / pale gold.
  assert.match(css, /\.ce-stars \{[^}]*rgba\(255, 255, 255, 0\.9\)/);
  assert.match(css, /\.ce-burst-core \{[^}]*#ffd27a/);
  // Light variants exist for every pale layer and use deep hues.
  for (const layer of ["ce-stars", "ce-burst-core", "ce-burst-ring", "ce-burst-rays",
    "ce-comet-head", "ce-comet-tail", "ce-nebula-1", "ce-nebula-2", "ce-nebula-3",
    "ce-galaxy-core", "ce-galaxy-spiral", "ce-orbit", "ce-pulsar-core",
    "ce-pulsar-beam", "ce-meteor", "ce-aurora-1", "ce-aurora-2"]) {
    assert.match(css, new RegExp(`html:not\\(\\.dark\\) \\.${layer} \\{`), `${layer} has no light variant`);
  }
  assert.match(css, /html:not\(\.dark\) \.ce-stars \{[^}]*rgba\(30, 58, 138, 0\.55\)/);
  assert.match(css, /html:not\(\.dark\) \.ce-nebula-1 \{[^}]*rgba\(109, 40, 217, 0\.55\)/);
  assert.match(css, /html:not\(\.dark\) \.ce-meteor \{[^}]*rgba\(30, 64, 175, 0\.9\)/);
  // No light variant recolors the dark-island layers: eclipse, lunar,
  // flare and black-hole layers are dark/saturated already and stay.
  for (const layer of ["ce-eclipse-disc", "ce-lunar-disc", "ce-flare-arc", "ce-hole"]) {
    assert.doesNotMatch(css, new RegExp(`html:not\\(\\.dark\\) \\.${layer} \\{`), `${layer} must not gain a light variant`);
  }
  // Light event opacity stays .5 (dark keeps .85).
  assert.match(css, /\.cosmic-event \{[^}]*opacity: 0\.5;/);
  assert.match(css, /\.dark \.cosmic-event \{[^}]*opacity: 0\.85;/);
});

test("night cards: shared opt-in class is light-scoped with the night palette", () => {
  const css = read("src/index.css");
  const night = css.slice(css.indexOf("html:not(.dark) .ifund-night-card {"));
  assert.ok(night.length > 0, ".ifund-night-card light rule exists");
  // Nebula washes + navy gradient + faint dot field.
  assert.match(night, /linear-gradient\(160deg, #0B1230, #131C30\)/);
  assert.match(night, /hsl\(189 94% 60% \/ \.18\)/);
  assert.match(night, /hsl\(262 83% 62% \/ \.25\)/);
  assert.match(night, /radial-gradient\(circle 1px, rgba\(255, 255, 255, 0\.28\)/);
  assert.match(night, /border: 1px solid hsl\(189 94% 60% \/ \.25\)/);
  assert.match(night, /box-shadow: 0 18px 45px hsl\(229 60% 10% \/ \.35\)/);
  assert.match(night, /color: #F7F3EC;/);
  // Forced night text: ivory body, silver-mist muted, photon-cyan links.
  assert.match(css, /html:not\(\.dark\) \.ifund-night-card :is\(\.text-foreground, \.text-card-foreground, \.text-white, \.text-slate-100\):not\(\[class~="bg-card"\]\):not\(\[class~="bg-white"\]\) \{\s*color: #F7F3EC;/);
  assert.match(css, /html:not\(\.dark\) \.ifund-night-card :is\(\.text-muted-foreground, \.text-slate-300, \.text-slate-400\):not\(\[class~="bg-card"\]\):not\(\[class~="bg-white"\]\) \{\s*color: #A9B8CE;/);
  assert.match(css, /html:not\(\.dark\) \.ifund-night-card :is\(a, \.text-primary, \.text-cyan-700, \.text-cyan-800\):not\(\[class~="bg-card"\]\):not\(\[class~="bg-white"\]\) \{\s*color: #72E8F3;/);
  // No dark-mode night-card rule: dark cards keep their current styling.
  assert.doesNotMatch(css, /\.dark \.ifund-night-card/);
  // AA contrast of the forced night text on the night gradient.
  assert.ok(contrast("F7F3EC", "0B1230") >= 4.5, "Lunar Ivory on night-card top");
  assert.ok(contrast("F7F3EC", "131C30") >= 4.5, "Lunar Ivory on night-card bottom");
  assert.ok(contrast("A9B8CE", "0B1230") >= 4.5, "Silver Mist on night-card top");
  assert.ok(contrast("72E8F3", "0B1230") >= 4.5, "Photon Cyan links on night-card top");
});

test("light brand gradient: deeper stops that stay AA on white", () => {
  const css = read("src/index.css");
  assert.match(css, /\.brand-gradient-text \{\s*@apply bg-gradient-to-r from-cyan-300 via-blue-400 to-violet-400 bg-clip-text text-transparent;/);
  assert.match(css, /html:not\(\.dark\) \.brand-gradient-text \{\s*background-image: linear-gradient\(to right, #335CFF, #4338CA, #6D28D9\);/);
  assert.ok(contrast("335CFF", "FFFFFF") >= 4.5, "#335CFF on white");
  assert.ok(contrast("4338CA", "FFFFFF") >= 4.5, "#4338CA on white");
  assert.ok(contrast("6D28D9", "FFFFFF") >= 4.5, "#6D28D9 on white");
  // The pale dark-mode stops must NOT appear in the light variant.
  const lightRule = css.slice(css.indexOf("html:not(.dark) .brand-gradient-text"));
  assert.doesNotMatch(lightRule.slice(0, 200), /cyan-300|violet-400/);
});

test("launch stars: the dead class is implemented as a faint starfield", () => {
  const css = read("src/styles-connected-interactions.css");
  assert.match(css, /\.ifund-launch-stars \{[^}]*position: absolute;[^}]*border-radius: 50%;[^}]*radial-gradient\(circle 1px, rgba\(255, 255, 255, 0\.85\)/);
  const component = read("src/components/campaigns/CampaignLaunchSuccess.jsx");
  assert.match(component, /<div className="ifund-launch-stars" \/>/);
});

test("card haptics: CampaignCard taps the existing haptic helper", () => {
  const card = read("src/components/campaigns/CampaignCard.jsx");
  assert.match(card, /import \{ hapticTap \} from "@\/lib\/haptics";/);
  assert.match(card, /<Link to=\{to\} onClick=\{\(\) => hapticTap\(\)\}/);
  // The helper itself is unchanged (8ms tap) and theme-independent.
  const haptics = read("src/lib/haptics.js");
  assert.match(haptics, /export const hapticTap = hapticGhost;/);
  assert.match(haptics, /ghost: 8/);
  // navigator.vibrate is Android-only in practice; the helper no-ops
  // elsewhere, so the tap never throws on desktop or iOS.
  assert.match(haptics, /navigator\.vibrate/);
});

test("light ink: pages with white text on the bare public background are recolored in light only", () => {
  const css = read("src/index.css");
  assert.match(css, /html:not\(\.dark\) \.ifund-light-ink \{\s*color: #1F2937;/);
  assert.match(css, /html:not\(\.dark\) \.ifund-light-ink :where\(\[class~="text-white"\], \[class~="text-slate-100"\]\)/);
  assert.match(css, /html:not\(\.dark\) \.ifund-light-ink :where\(\[class~="text-cyan-200"\]\)/);
  const callback = read("src/pages/AuthCallback.jsx");
  assert.match(callback, /className="ifund-public ifund-light-ink min-h-dvh p-8 text-white"/);
  const publication = read("src/pages/MyPublication.jsx");
  assert.equal((publication.match(/ifund-public ifund-light-ink/g) || []).length, 3);
  // MobileAuthCallbackNotice is NOT in scope: its text sits inside a
  // dark bg-slate-950/90 section in both themes.
  const mobile = read("src/pages/MobileAuthCallbackNotice.jsx");
  assert.doesNotMatch(mobile, /ifund-light-ink/);
  assert.match(mobile, /bg-slate-950\/90/);
});

test("dark islands kept: auth pages keep white text on their dark surfaces", () => {
  // AuthPage, PageNotFound and LegacyAuthorizationNotice render white text
  // inside .ifund-auth / .ifund-auth-card, which are dark in both themes —
  // the white text is correct there and must not be "fixed" to dark ink.
  for (const file of ["src/pages/AuthPage.jsx", "src/lib/PageNotFound.jsx", "src/pages/LegacyAuthorizationNotice.jsx"]) {
    const source = read(file);
    assert.match(source, /ifund-public ifund-auth/);
    assert.match(source, /text-white/);
    assert.doesNotMatch(source, /ifund-light-ink/);
  }
  // The design doc records the night-card owner decision and the light
  // card token stays paper.
  const design = read("../../.stitch/DESIGN.md");
  assert.match(design, /Night-sky cards \(owner decision 2026-12-01\)/);
  assert.match(design, /card: "#FFFFFF"/);
});

test("Discover main-grid cards paint night surface in light theme (2026-12-12 regression)", () => {
  // Root cause: CampaignCard's root <Link> was inline. As a direct grid
  // item (Trending/Related/Dashboard) the browser blockifies it and the
  // night background paints; inside Discover's main-grid wrapper <div>
  // (and embedded max-w-sm cards) it stayed inline, so the night/glass
  // background never painted behind its block children — white cards
  // under cream titles in settled light theme, through PR #468/#469/#473.
  // Earlier tests only asserted the CSS rules exist, never the card's
  // display type or its parent context, so they could not catch this.
  const card = read("src/components/campaigns/CampaignCard.jsx");
  assert.match(card, /<Link to=\{to\} onClick=\{\(\) => hapticTap\(\)\} data-sector=\{sector\.id\}[^>]*className="ifund-campaign-theme ifund-sector ifund-mission-card block ifund-interactive-card ifund-night-card ifund-glass-card group bg-card /,
    "CampaignCard root must be block-level with night+glass classes");
  assert.match(card, /<h3 className="ifund-card-title /);
  // The two parent contexts that diverged: Trending = direct grid child,
  // main grid = wrapper div (Compare button sibling). Both must keep
  // working with the block root; embedded cards are wrapper-div too.
  const discover = read("src/pages/Discover.jsx");
  assert.match(discover, /<div key=\{c\.id\} className="min-w-0"><CampaignCard campaign=\{c\} \/>/);
  const trending = read("src/components/discover/RecommendedCampaigns.jsx");
  assert.match(trending, /\{recs\.map\(\(c\) => <CampaignCard key=\{c\.id\} campaign=\{c\} \/>\)\}/);
  assert.match(read("src/components/campaigns/CampaignEmbeddedText.jsx"), /className="max-w-sm">\s*\{byId\.get\(block\.id\) \? <CampaignCard/);
  // Tips: nested inside the night header, its own surface must not be
  // cream-on-white. Dark glass button + white text, no bg-card pairing.
  const tips = read("src/components/coach/PageTips.jsx");
  assert.match(tips, /border-cyan-400\/40 bg-slate-900[^"]*font-semibold text-white/);
  assert.doesNotMatch(tips, /bg-card[^"]*text-foreground/);
  // Compare: explicit dark surface + white semibold label in both themes.
  assert.match(discover, /aria-label=\{compareIds\.includes\(c\.id\) \? `Remove \$\{c\.title\} from comparison` : `Compare \$\{c\.title\}`\} className="[^"]*bg-slate-900[^"]*font-semibold text-white/);
  // Collapsed rail: wordmark carries the nav-label class the rail hides,
  // so only the planet icon shows and nothing spills outside the rail.
  assert.match(read("src/components/Layout.jsx"), /font-display text-sm font-bold text-foreground">IFund/);
  assert.match(read("src/styles-connected-interactions.css"), /\.ifund-rail \.ifund-nav-label[^{]*\{ display: none; \}/);
});
