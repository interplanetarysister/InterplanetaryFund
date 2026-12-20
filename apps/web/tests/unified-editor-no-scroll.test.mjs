import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

// Owner direction 2026-12-20, repaired after the signed-in phone check
// found the unified editor buried in a long scrolling Media Studio page:
// the whole studio is one fixed no-scroll screen, the unified editor is
// the Generator tab (image studio inside its Image tab, same project),
// tab labels fit a phone, and Save/Generate/Post stay together.
test("media studio is one fixed no-scroll screen with the unified editor first", () => {
  const studio = read("../src/pages/MediaStudio.jsx");
  const video = read("../src/pages/AIVideoStudio.jsx");
  const css = read("../src/styles-ifund-studio.css");

  // Fixed screen shell; panels scroll internally, the page does not.
  assert.match(studio, /ifund-studio-screen mx-auto flex w-full max-w-6xl flex-col/);
  assert.match(css, /\.ifund-studio-screen \{\s*height: calc\(100dvh - 13\.25rem/);
  assert.match(css, /\.ifund-studio-panel \{\s*flex: 1 1 auto; min-height: 0; overflow-y: auto;/);
  for (const panel of ["editor", "audio", "library", "publish"]) {
    assert.match(studio, new RegExp(`studio-panel-${panel}"[^>]*ifund-studio-panel`));
  }

  // Generator tab is the unified editor filling the screen — never a
  // collapsed section under a long image page.
  assert.match(studio, /studio-panel-generator"[^>]*flex min-h-0 flex-1 flex-col/);
  assert.doesNotMatch(studio, /Make a video/);
  assert.match(studio, /<AIVideoStudio\s+imageStudio=\{/);
  assert.match(video, /\{imageStudio\}/);
  assert.match(css, /\.ifund-unified-editor \{\s*display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0;/);
  assert.doesNotMatch(css, /\.ifund-unified-editor \{[^}]*100dvh/);

  // Phone-fit labels: short visible text, full names for assistive tech.
  assert.match(video, /\["storyboard", "Scenes", "Storyboard"\]/);
  assert.match(video, /\["publish", "Post", "Publish"\]/);
  assert.match(video, /aria-label=\{fullLabel\}/);
  assert.match(studio, /ifund-studio-tab-short/);
  assert.match(css, /\.ifund-studio-tabbar > \[role="tab"\] \{\s*flex: 1 1 0; min-width: 0;/);

  // Save / Generate / Post: one bar, never wraps, always reachable.
  assert.match(video, /aria-label="Save project">\s*Save\s*</);
  assert.match(video, /"Generate"\}/);
  assert.match(video, />\s*Post\s*<\/button>/);
  assert.match(css, /\.ifund-unified-bar > button, \.ifund-unified-bar > a \{\s*flex: 1 1 0; min-width: 0; white-space: nowrap;/);
});

test("library still picker shows visible options with provenance badges", () => {
  const video = read("../src/pages/AIVideoStudio.jsx");
  const library = read("../src/components/media/PrivateMediaLibrary.jsx");
  const lib = read("../src/lib/mediaStudio.mjs");
  // No datalist (unreliable on Android, exact-match only): filtered
  // option buttons, each with its provenance badge, honest empty state.
  assert.doesNotMatch(video, /<datalist/);
  assert.match(video, /library options/);
  assert.match(video, /<ProvenanceBadge frame=\{row\} \/>/);
  assert.match(video, /No library stills yet/);
  assert.match(video, /refreshLibrary\(\)\.catch/);
  assert.match(library, /provenanceMeta\(item\.provenance\)\.label/);
  assert.match(lib, /"self-hosted-video": Object\.freeze\(\{ label: "Generated on your server"/);
});

test("post carries media and caption into the social composer", () => {
  const video = read("../src/pages/AIVideoStudio.jsx");
  const studio = read("../src/pages/MediaStudio.jsx");
  const social = read("../src/pages/SocialFeedPage.jsx");
  assert.match(video, /attachMedia=" \+ encodeURIComponent\(job\.media_id\)/);
  assert.match(studio, /navigate\("\/social\?attachMedia="/);
  assert.match(studio, /uploadMyMedia\(authClient\(\), file\)/);
  assert.match(social, /params\.get\("attachMedia"\)/);
  assert.match(social, /params\.get\("caption"\)/);
  assert.match(social, /\["video", "image", "audio"\]\.includes\(entry\.content_kind\)/);
  assert.doesNotMatch(studio, /cannot be attached to an IFund Social post yet/);
});
