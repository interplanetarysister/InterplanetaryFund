import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

// Owner direction 2026-12-20, repaired after the signed-in phone check
// found the unified editor buried in a long scrolling Media Studio page:
// the whole studio is one fixed no-scroll screen, the unified editor is
// the Generator tab (image studio inside its Image tab, same project),
// tab labels fit a phone, and Save/Generate/Post stay together.
test("media studio outer shell is fixed; project content has its own panel and pinned controls", () => {
  const studio = read("../src/pages/MediaStudio.jsx");
  const video = read("../src/pages/AIVideoStudio.jsx");
  const css = read("../src/styles-ifund-studio.css");

  // Fixed screen shell; panels scroll internally, the page does not.
  assert.match(studio, /ifund-studio-screen ifund-project-frame mx-auto flex w-full max-w-6xl flex-col/);
  assert.match(css, /\.ifund-studio-screen \{\s*flex: 1 1 auto; min-height: 0;/);
  assert.doesNotMatch(css, /\.ifund-studio-screen \{[^}]*100dvh/);

  // Page scroll locked on the Media Studio route at every width
  // (2026-12-20 desktop check: page scrolled past the editor to the
  // support card/footer): Layout marks the route, the container does
  // not scroll, and no support/footer/quick-actions render below it.
  const layout = read("../src/components/Layout.jsx");
  assert.match(layout, /const isMediaStudio = pathname === "\/media-studio"/);
  assert.match(layout, /isMediaStudio \? "ifund-studio-route overflow-hidden"/);
  assert.match(layout, /\{!isMediaStudio && <LegalFooter \/>\}/);
  assert.match(layout, /!isMediaStudio && !pathname\.startsWith\("\/campaign\/"\)[^\n]*<PlatformSupportHostedButton \/>/);
  assert.match(layout, /\{!isMediaStudio && <QuickActions/);
  assert.match(css, /\.ifund-shell \[data-page-scroll\]\.ifund-studio-route \{\s*display: flex; flex-direction: column;\s*overflow: hidden;/);
  assert.match(css, /@media \(min-width: 768px\) \{\s*\.ifund-shell \[data-page-scroll\]\.ifund-studio-route \{ padding-bottom: 0; \}/);
  // Phone clearance exceeds the fixed bottom nav's measured height
  // (~76.5px + safe-area: tab border/padding/icon/gap/two-line label
  // 63.3px + .35rem tab margins 11.2px + nav top border 2px) with a
  // visible gap. 3.5rem clipped Save/Generate/Post behind the nav and
  // 4.5rem (72px, PR #609) still hid button bottoms at phone portrait
  // (2026-12-20); 5.5rem (88px, PR #613) left buttons flush touching
  // the nav with no visible gap; 6.5rem (104px) clears it by ~27px.
  assert.match(css, /\.ifund-shell \[data-page-scroll\]\.ifund-studio-route \{[^}]*padding-bottom: calc\(6\.5rem \+ env\(safe-area-inset-bottom\)\);/);
  assert.doesNotMatch(css, /padding-bottom: calc\((?:3\.5|4\.5|5\.5)rem \+ env\(safe-area-inset-bottom\)\)/);
  assert.match(css, /\.ifund-studio-panel \{\s*flex: 1 1 auto; min-height: 0; overflow-y: auto;/);
  for (const panel of ["editor", "audio", "library", "publish"]) {
    assert.match(studio, new RegExp(`studio-panel-${panel}"[^>]*ifund-studio-panel`));
  }

  // Generator tab is the unified editor filling the screen — never a
  // collapsed section under a long image page.
  assert.match(studio, /studio-panel-generator"[^>]*flex min-h-0 flex-1 flex-col/);
  assert.doesNotMatch(studio, /Make a video/);
  assert.match(studio, /<AIVideoStudio[\s\S]*?imageStudio=\{/);
  assert.match(video, /\{imageStudio\}/);
  assert.match(css, /\.ifund-unified-editor \{\s*display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0;/);
  assert.doesNotMatch(css, /\.ifund-unified-editor \{[^}]*100dvh/);

  // Phone-fit labels: short visible text, full names for assistive tech.
  assert.match(video, /\["storyboard", "Scenes", "Storyboard"\]/);
  assert.match(video, /\["publish", "Post", "Publish"\]/);
  assert.match(video, /aria-label=\{fullLabel\}/);
  assert.match(studio, /PROJECT_TABS\.map/);
  assert.match(studio,/className="ifund-project-tabs|ifund-project-tabs shrink-0/);
  assert.match(css,/\.ifund-project-content \{[^}]*overflow:auto/);
  assert.match(css, /\.ifund-studio-tabbar > \[role="tab"\] \{\s*flex: 1 1 0; min-width: 0;/);

  // Save / Generate / Post: one bar, never wraps, always reachable.
  assert.match(studio,/onClick=\{storeProject\}>Save draft/);
  assert.match(studio,/onClick=\{requestGenerate\}>Generate/);
  assert.match(studio,/goMode\("publish"\)\}>Post \/ Publish/);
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
  // "No still matches" only when a search is actually typed and matches
  // nothing — never alongside the visible options (2026-12-20 bug: the
  // empty-query filter counted zero matches and showed it always, with
  // the count glued to "all").
  assert.match(video, /libraryImages\.length > 0 && stillQuery\[label\] &&/);
  assert.match(video, /clear it to see all \$\{libraryImages\.length\}\./);
  assert.doesNotMatch(video, /filter\(\(row\) => stillQuery\[label\] &&/);
  assert.match(library, /provenanceMeta\(item\.provenance\)\.label/);
  assert.match(lib, /"self-hosted-video": Object\.freeze\(\{ label: "Generated on your server"/);
});

test("post carries media and caption into the social composer", () => {
  const video = read("../src/pages/AIVideoStudio.jsx");
  const studio = read("../src/pages/MediaStudio.jsx");
  const social = read("../src/pages/SocialFeedPage.jsx");
  assert.match(video, /attachMedia=" \+ encodeURIComponent\(job\.media_id\)/);
  assert.match(studio, /navigate\("\/social\?attachMedia="/);
  assert.match(studio, /uploadMyMedia\(authClient\(\), file, \{expectedOwnerId:scope.owner\}\)/);
  assert.match(social, /params\.get\("attachMedia"\)/);
  assert.match(social, /params\.get\("caption"\)/);
  assert.match(social, /\["video", "image", "audio"\]\.includes\(entry\.content_kind\)/);
  assert.doesNotMatch(studio, /cannot be attached to an IFund Social post yet/);
});
