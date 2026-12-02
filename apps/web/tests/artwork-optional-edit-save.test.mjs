import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(resolve(root, path), "utf8");

// Owner decision 2026-11-30: Edit and Save are OPTIONAL on every Media
// Studio tab and campaign editor page — never a forced flow, never
// auto-run, never a prerequisite for each other. Edit opens the editor;
// Save stores the work; clicking one must never trigger the other.

test("Generator review: Edit and Save sit side by side, both optional", () => {
  const studio = read("src/pages/AIImageStudio.jsx");
  // Edit is labelled Edit and opens the Editor with the generated item.
  // It renders whenever an image exists, with or without the
  // onSendToEditor prop (editInEditor falls back to naming the Editor
  // tab when no handler was passed).
  assert.match(studio, /onClick=\{editInEditor\}>\s*Edit\s*<\/button>/);
  assert.match(studio, /function editInEditor\(\) \{[\s\S]*?onSendToEditor\(\{ file, url: imageUrl, kind: artworkKind \}\)/);
  // Save is never disabled just because the image was already saved once;
  // a second save is an explicit re-save, not a blocked action.
  assert.doesNotMatch(studio, /disabled=\{Boolean\(busy\) \|\| Boolean\(savedUrl\)\}/);
  assert.match(studio, /savedUrl \? "Save again to IFund cover storage" : "Save to IFund cover storage"/);
  assert.match(studio, /<button type="button" onClick=\{save\} className=\{button\} disabled=\{Boolean\(busy\)\}>/);
  // Download stays available alongside both.
  assert.match(studio, />Download JPEG<\/a>/);
  // Generating never auto-saves and never auto-opens the Editor.
  const generate = studio.slice(
    studio.indexOf("  async function generate("),
    studio.indexOf("  async function save()"),
  );
  assert.doesNotMatch(generate, /[^A-Za-z]save\(/);
  assert.doesNotMatch(generate, /onSendToEditor\(/);
});

test("Editor tab: an explicit Edit state plus a Save that never hides", () => {
  const page = read("src/pages/MediaStudio.jsx");
  // The edit surface is named as Edit, not just sliders.
  assert.match(page, /Edit — \{selected\.name\}\./);
  assert.match(page, /they do not change the original file/);
  // Save is shown for every loaded image, including one already saved.
  // (Scoped to the Editor panel: the Publish panel still branches on
  // savedUrl to decide which share controls to show, which is fine —
  // the button itself is never gated there either.)
  const editor = page.slice(page.indexOf('id="studio-panel-editor"'), page.indexOf('id="studio-panel-audio"'));
  assert.doesNotMatch(editor, /selected\.kind === "image" && !selected\.savedUrl && \(/);
  assert.match(page, /selected\.savedUrl \? "Save again to IFund cover storage" : "Save to IFund cover storage"/);
  // Edit (framing/viewing) never saves, Save never opens the Editor.
  const editorSave = page.slice(
    page.indexOf("async function saveItemToCoverStorage"),
    page.indexOf("async function downloadFrameStill"),
  );
  assert.doesNotMatch(editorSave, /sendToEditor\(/);
});

test("Library: every image row has both Edit and Save; Save survives a first save", () => {
  const page = read("src/pages/MediaStudio.jsx");
  assert.match(page, /sendToEditor\(item\)\}>Edit<\/button>/);
  assert.doesNotMatch(page, /item\.kind === "image" && !item\.savedUrl && \(/);
  assert.match(page, /item\.savedUrl \? "Save again to cover storage" : "Save to cover storage"/);
  // Audio items keep their own edit action and get no fake cover save.
  assert.match(page, /Load into Audio mix/);
  const library = page.slice(page.indexOf('id="studio-panel-library"'));
  assert.doesNotMatch(library, /item\.kind === "audio" && !item\.savedUrl/);
});

test("Publish tab: Edit and Save for the selected item, no new publish action", () => {
  const page = read("src/pages/MediaStudio.jsx");
  const publish = page.slice(page.indexOf('id="studio-panel-publish"'));
  // Edit opens the selected item in the Editor, in the saved, unsaved and
  // video branches; it never publishes anything.
  assert.ok((publish.match(/sendToEditor\(selected\)\}>Edit<\/button>/g) || []).length >= 3,
    "expected Edit in the saved, unsaved and video Publish branches");
  // Save is offered in both branches: plain "Save to IFund cover storage"
  // before the first save, "Save again to IFund cover storage" after it.
  assert.match(publish, /"Save again to IFund cover storage"/);
  assert.match(publish, /"Save to IFund cover storage"/);
  // The existing share path is untouched: copy post text + social composer,
  // and no new publish-to-social call was added.
  assert.match(publish, /Copy post text with link/);
  assert.match(publish, /Open the social composer/);
  assert.doesNotMatch(publish, /fetch\(.*social|publishToSocial|postToSocial/);
});

test("Campaign creator review step: optional Edit and Save draft next to Publish", () => {
  const page = read("src/pages/CreateCampaign.jsx");
  const footer = page.slice(page.indexOf("<footer className="), page.indexOf("</footer>"));
  assert.match(footer, /\{step===2&&<button type="button" className=\{btn\} disabled=\{disabled\} onClick=\{\(\)=>save\("draft"\)\}>Save draft<\/button>\}/);
  assert.match(footer, /\{step===2&&<button type="button" className=\{btn\} disabled=\{disabled\} onClick=\{\(\)=>setWizard\(previous=>\(\{\.\.\.previous,draft_step:0\}\)\)\}>Edit<\/button>\}/);
  // Edit only navigates back to the first editing step; it never saves.
  const editAt = footer.indexOf(">Edit</button>");
  const editButton = footer.slice(Math.max(0, editAt - 220), editAt);
  assert.match(editButton, /draft_step:0/);
  assert.doesNotMatch(editButton, /save\(/);
  // Publish is unchanged: still gated on readiness.
  assert.match(footer, /disabled=\{disabled\|\|!readiness\.ready\}/);
  assert.match(footer, /"Publish campaign"\}<\/button>/);
});

test("Campaign Workspace: Edit and Save changes share the footer, both optional", () => {
  const page = read("src/pages/CampaignWorkspace.jsx");
  assert.match(page, /const EDITABLE_TABS = \["story", "media", "goals"\]/);
  assert.match(page, /function editCurrentTab\(\)/);
  assert.match(page, /querySelector\("input:not\(\[disabled\]\)/);
  assert.match(page, /aria-label="Edit this section"/);
  assert.match(page, /\{EDITABLE_TABS\.includes\(tab\) && \(/);
  assert.match(page, /<Save className="h-4 w-4" aria-hidden="true" \/> \{busy \? "Saving…" : "Save changes"\}/);
  // Edit only moves the cursor to the first field of the active tab; it
  // never saves and never publishes.
  const edit = page.slice(page.indexOf("function editCurrentTab()"), page.indexOf("async function save("));
  assert.doesNotMatch(edit, /\bsave\(/);
  assert.doesNotMatch(edit, /saveOwnerCampaign|setCampaignStatus/);
});
