import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(resolve(root, path), "utf8");

// P1 (2026-12-20 agent-generation audit): the existing-campaign workspace
// gains the same generation the creator already had — per-field writing
// help, cover generation/upload, and a transmission draft assist — by
// reusing the existing components and routes, never a parallel backend.

test("Workspace story tab mounts FieldAiControls for title, summary and story", () => {
  const page = read("src/pages/CampaignWorkspace.jsx");
  assert.match(page, /import FieldAiControls from "@\/components\/campaigns\/FieldAiControls"/);
  for (const field of ["title", "summary", "story"]) {
    assert.match(page, new RegExp(`<FieldAiControls field="${field}"`));
    assert.match(page, new RegExp(`onGenerate=\\{\\(action\\) => adjustField\\("${field}", action\\)\\}`));
    assert.match(page, new RegExp(`onApply=\\{\\(text\\) => applyFieldSuggestion\\("${field}", text\\)\\}`));
  }
  // Same gateway contract as the creator, linked to this campaign so the
  // server owner-checks it; the full result (assistance state included)
  // returns to FieldAiControls for its outline labelling.
  assert.match(page, /requestFieldAdjust\(authClient\(\), \{/);
  assert.match(page, /campaign_id: id,/);
  assert.match(page, /return result;/);
  // Applying only fills the field — persistence stays the existing
  // autosave / Save changes flow, never a direct write from generation.
  const apply = page.slice(page.indexOf("function applyFieldSuggestion"), page.indexOf("// Cover selection"));
  assert.match(apply, /change\(field, text\)/);
  assert.doesNotMatch(apply, /saveOwnerCampaign|fetch\(/);
});

test("Workspace media tab mounts cover generation and upload, URL paste kept", () => {
  const page = read("src/pages/CampaignWorkspace.jsx");
  assert.match(page, /import CampaignImageChoices from "@\/components\/campaigns\/CampaignImageChoices"/);
  assert.match(page, /<CampaignImageChoices title=\{form\.title\}/);
  assert.match(page, /provenance\?\.cover_image_is_ai === true/);
  // Upload rides the canonical cover route helper (POST
  // /api/media/campaign/upload) with the creator's validation.
  assert.match(page, /uploadCampaignCover\(authClient\(\), file\)/);
  assert.match(page, /validateCoverFile\(file\)/);
  assert.match(page, /type="file" accept="image\/jpeg,image\/png,image\/webp,image\/avif,image\/gif"/);
  // URL paste remains as the fallback, and selection persists only
  // through the existing form save (cover_image_url + provenance flag).
  assert.match(page, /Or paste a cover image URL \(optional\)/);
  assert.match(page, /id="campaign-cover"/);
  const applyCover = page.slice(page.indexOf("function applyCover"), page.indexOf("async function handleCoverUpload"));
  assert.match(applyCover, /cover_image_url: coverImageUrl\(url\)/);
  assert.match(applyCover, /cover_image_is_ai: isAi === true/);
  assert.doesNotMatch(applyCover, /saveOwnerCampaign|fetch\(/);
  // Loaded provenance round-trips so an AI cover is never re-saved as a photo.
  assert.match(page, /cover_image_is_ai: coverIsAI\(campaign\.cover_image_url \|\| ""\)/);
});

test("Transmission composer drafts with AI but only publishes on the human click", () => {
  const composer = read("src/components/campaigns/CampaignUpdateComposer.jsx");
  assert.match(composer, />\s*\{drafting \? "Drafting…" : "Draft with AI"\}/);
  assert.match(composer, /<button type="button" onClick=\{draftWithAi\}/);
  // Cleanest existing authed route: the campaign-preview writing gateway,
  // owner-checked campaign context, no agent action surface.
  assert.match(composer, /loadOwnerCampaign\(authClient\(\), campaignId\)/);
  assert.match(composer, /requestFieldAdjust\(authClient\(\), \{/);
  assert.doesNotMatch(composer, /agents\/team\/question/);
  // The draft only fills the composer text; the updates route is called
  // solely from publish(), never from the draft path.
  const draft = composer.slice(composer.indexOf("async function draftWithAi"), composer.indexOf("async function publish"));
  assert.match(draft, /setBody\(text\.slice\(0, 5000\)\)/);
  assert.doesNotMatch(draft, /\/updates|publish\(/);
  const publish = composer.slice(composer.indexOf("async function publish"));
  assert.match(publish, /"\/api\/campaigns\/" \+ encodeURIComponent\(campaignId\) \+ "\/updates"/);
  // Nested inside the workspace form: publishing must not trigger its save.
  assert.match(publish, /event\.stopPropagation\(\)/);
  // Honest labelling: a free-outline result is never sold as AI prose, and
  // the draft needs the owner's own notes so progress is never invented.
  assert.match(composer, /Free outline draft filled in — no AI model wrote this/);
  assert.match(composer, /never invents progress/);
  assert.match(composer, /Nothing is published yet/);
});
