// Fit-to-size pass 2026-12-20: placement variants, AI provenance,
// glass/readability, uploaded-image fit-only rules.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { ART_SURFACES, FIT_VARIANTS, hubbleSurface } from "../src/lib/hubbleArt.mjs";
const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

test("every wide/strip surface has a fit variant at/above placement size", () => {
  for (const name of ["sidebar","dashboardHorizon","cardAlternateA","cardAlternateB","discoverNebula","nexusPanel","nexusPopout","communityFeatured","authSide","socialAccent","promotion"]) {
    const info = hubbleSurface(name);
    assert.ok(info.variantInfo, `${name} variant`);
    assert.ok(info.variantInfo.width >= 768, `${name} width`);
    assert.match(info.variantInfo.sha256, /^[0-9a-f]{64}$/);
    assert.ok(existsSync(new URL(`../src/lib/hubble/${info.variantInfo.file}.mjs`, import.meta.url)), info.variantInfo.file);
    assert.ok(info.position, `${name} focal position`);
  }
  // Banner variants are wide (aspect >= 3) so banners no longer
  // discard 55-79% of a near-square source.
  for (const v of ["dashboard-wide","discover-wide","nexus-wide","community-wide"]) {
    assert.ok(FIT_VARIANTS[v].width / FIT_VARIANTS[v].height >= 3, v);
    assert.equal(FIT_VARIANTS[v].kind, "ai", `${v} honest AI kind`);
  }
  for (const v of ["sidebar-pano","card-a-pano","card-b-pano","popout-pano","social-2x","promotion-2x","auth-16x10"]) {
    assert.equal(FIT_VARIANTS[v].kind, "refit", v);
  }
});

test("AI adaptations are labelled, original credit retained", () => {
  const art = read("src/components/cosmic/HubbleArt.jsx");
  assert.match(art, /AI-recreated adaptation of the credited image/);
  assert.match(art, /sceneInfo\.credit/);
  assert.match(read("src/pages/OurStory.jsx"), /AI-recreated wide adaptation/);
  assert.ok(existsSync(new URL("../src/lib/story/planet-wide-ai.mjs", import.meta.url)));
});

test("glassy scrim only behind hero text; wells stay readable", () => {
  const css = read("src/styles/visual-redesign.css");
  assert.match(css, /\.ifund-hero-text-scrim/);
  assert.match(css, /\.ifund-story-hero-well/);
  assert.match(css, /prefers-reduced-transparency/);
  assert.match(css, /clamp\(10rem, 32vw, 20rem\)/);
  assert.match(read("src/pages/Home.jsx"), /ifund-hero-text-scrim/);
  assert.match(read("src/pages/Discover.jsx"), /ifund-art-integrated/); // 2026-12-20 integrated, not separate banner
});

test("uploaded images: fit only, never recreated/cut out/overlaid", () => {
  const detail = read("src/pages/CampaignDetail.jsx");
  assert.match(detail, /aspect-\[4\/3\][^"]*object-contain/);
  const visual = read("src/components/campaigns/CampaignVisual.jsx");
  assert.match(visual, /object-contain/);
  assert.doesNotMatch(visual, /backdrop-filter|clip-path/);
});
