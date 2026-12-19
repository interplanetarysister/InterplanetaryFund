// Regression tests for the CampaignWorkspace autosave gap (2026-12-03):
// the same gap the goal-autosave fix closed in the campaign editor
// existed in the workspace — edits were lost when leaving via
// "Back to my campaigns" without saving. The tab-switch save already
// covered tab navigation, but the header link unmounted the page with
// no save at all. The workspace now mirrors the editor: a changed
// draft is written back after a short quiet period, and leaving the
// workspace flushes a dirty draft immediately. Only unpublished
// campaigns auto-save; active campaigns keep the explicit Save button.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const page = read("../src/pages/CampaignWorkspace.jsx");

test("workspace imports and creates the draft autosaver", () => {
  assert.match(page, /import \{ createDraftAutosaver, draftAutosaveSnapshot \} from "@\/lib\/campaignDraftAutosave";/);
  assert.match(page, /workspaceAutosaver\.current = createDraftAutosaver\(\{/);
  assert.match(page, /delayMs: 1500,/);
  // The autosave reuses the workspace save with the current status, in
  // autosave mode, without freezing the form.
  assert.match(page, /onSave: \(\) => saveRef\.current\?\.\(statusRef\.current, \{ autosave: true \}\)/);
});

test("workspace tracks a canonical autosave snapshot and only unpublished campaigns auto-save", () => {
  assert.match(page, /const workspaceSnapshot = useMemo\(\(\) => draftAutosaveSnapshot\(form\), \[form\]\);/);
  assert.match(page, /const autosaveCanSave = Boolean\(phase === "ready" && status !== "active" && !disabled && user\?\.id\);/);
  assert.match(page, /autosaver\.schedule\(workspaceSnapshot, autosaveCanSave\);/);
});

test("leaving the workspace flushes a dirty draft instead of dropping the edit", () => {
  // The flush lives in the mount effect's cleanup, so both "Back to my
  // campaigns" links (header and error state) are covered by unmount —
  // neither link needs its own save handler.
  const start = page.indexOf("  useEffect(() => {\n    alive.current = true;\n    load();");
  assert.notEqual(start, -1, "mount effect with the unmount flush is missing");
  const body = page.slice(start, page.indexOf("  }, [load]);", start));
  assert.match(body, /workspaceAutosaver\.current\?\.flush\(flushState\.snapshot, flushState\.canSave\)/);
  assert.match(body, /const flushState = flushStateRef\.current;/);
  // The flush reads the latest snapshot, refreshed after every render.
  assert.match(page, /useEffect\(\(\) => \{ flushStateRef\.current = \{ snapshot: workspaceSnapshot, canSave: autosaveCanSave \}; \}\);/);
  // The autosaver always reaches the latest save() and status.
  assert.match(page, /useEffect\(\(\) => \{ saveRef\.current = save; statusRef\.current = status; \}\);/);
});

test("the loaded row is the confirmed server state, never rewritten as an edit", () => {
  const start = page.indexOf("      setForm(loaded);");
  assert.notEqual(start, -1, "workspace load is missing");
  const body = page.slice(start, page.indexOf("      setStatus(campaign.status);", start));
  assert.match(body, /savedFormRef\.current = loaded;/);
  assert.match(body, /workspaceAutosaver\.current\?\.setSaved\(draftAutosaveSnapshot\(loaded\)\);/);
});

test("workspace save accepts autosave mode and stays quiet while syncing the autosaver", () => {
  assert.match(page, /async function save\(nextStatus, \{ autosave = false \} = \{\}\)/);
  const start = page.indexOf("  async function save(nextStatus,");
  const body = page.slice(start, page.indexOf("  async function switchTab(target)", start));
  // The lock guard and the success bookkeeping are unchanged.
  assert.match(body, /if \(lock\.current \|\| handoffBusy \|\| phase !== "ready"\) return false;/);
  assert.match(body, /savedFormRef\.current = form;/);
  assert.match(body, /workspaceAutosaver\.current\?\.setSaved\(draftAutosaveSnapshot\(form\)\);/);
  assert.match(body, /return true;/);
  // An autosave skips invalid forms quietly instead of flashing an error
  // and jumping tabs on every keystroke pause.
  assert.match(body, /if \(!autosave\) \{\n\s+setError\(problems\[0\]\); setNotice\(""\)/);
  // A background autosave must not freeze the form or clear an
  // explicit-save error, and must not post a notice per keystroke pause.
  assert.match(body, /if \(!autosave\) \{ setBusy\(true\); setError\(""\); setNotice\(""\); \}/);
  assert.match(body, /if \(!autosave\) setNotice\(nextStatus === "active"/);
});

test("tab switch and explicit saves are unchanged: they still save with autosave off", () => {
  // switchTab keeps calling save(status) with no options (autosave off).
  const switchStart = page.indexOf("  async function switchTab(target)");
  const switchBody = page.slice(switchStart, page.indexOf("  async function toggleStatus()", switchStart));
  assert.match(switchBody, /const ok = await save\(status\);/);
  assert.doesNotMatch(switchBody, /autosave: true/);
  // The footer Save and the Publish button keep their explicit calls.
  assert.match(page, /onSubmit=\{\(event\) => \{ event\.preventDefault\(\); save\(status\); \}\}/);
  assert.match(page, /onClick=\{\(\) => save\("active"\)\}/);
});

test("campaign and account navigation create independent draft and tab lifetimes", () => {
  assert.match(page, /<CampaignWorkspaceSession key=\{JSON\.stringify\(\[user\?\.id, id\]\)\} id=\{id\} user=\{user\} \/>/);
  assert.match(page, /loadOwnerCampaign\(authClient\(\), id, scope\)/);
  assert.match(page, /saveOwnerCampaign\(authClient\(\), form, \{ id, status: nextStatus, expectedStatus: status, scope \}\)/);
  assert.match(page, /setCampaignStatus\(authClient\(\), id, next, \{ expectedOwner: user\?\.id, expectedStatus: status \}\)/);
});

test("failed finance and mission reads wait for explicit Retry and do not masquerade as empty data", () => {
  assert.match(page, /phase === "ready" && tab === "finance" && financePhase === "idle"/);
  assert.match(page, /phase === "ready" && \(tab === "tasks" \|\| tab === "missions"\) && linkedPhase === "idle"/);
  assert.doesNotMatch(page, /listMission(?:CampaignLinks|Tasks)\([^\n]+\.catch\(/);
});
