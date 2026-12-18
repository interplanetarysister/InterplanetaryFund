import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const srcRoot = new URL("../src/", import.meta.url);
const src = (path) => readFileSync(new URL(path, srcRoot), "utf8");

// A11y chunk 20: open-only disclosure buttons missed by earlier chunks.
// Each button below only opens (never toggles) an inline panel/form/
// confirm/workspace that conditionally renders, but declared neither
// aria-expanded nor aria-controls, so assistive tech got no expanded
// state and no controlled-element pairing. Traced targets:
// - Events "Edit event details" and empty-state "Create an event" set
//   showCreator, rendering the creator section (creatorPanelId useId;
//   detail and list branches are mutually exclusive, so one id at a time).
// - Events item "Edit" calls editItem, which sets showItemForm and
//   editingItemId, rendering the single item form (itemFormPanelId);
//   repeated rows share that one panel, so expanded is row-scoped.
// - AgentsTeam "Open Story writing assistant" sets showWriting,
//   rendering #agents-writing-workspace (same pairing as the writing
//   workspace toggle); both button and workspace are user-gated.
// - SavedPaymentMethods "Add a card" sets adding, swapping the button
//   for the PayPal card-fields form, which had no id — it now carries
//   a useId panel id.
// - ConnectionDetailPanel "Disconnect" sets confirmDisconnect, swapping
//   the button for the inline disconnect confirm, which had no id —
//   it now carries a useId panel id (the panel mounts on two surfaces).
// Attribute/id-only: handlers, copy, and layout are unchanged. These
// are inline disclosures, not dialogs, so none declares aria-haspopup
// (pinned by chunk 19).

const cases = [
  // [file, exact opener snippet including the new attributes]
  ["pages/Events.jsx",
    '<button type="button" aria-expanded={showCreator} aria-controls={creatorPanelId} onClick={()=>{setForm({...form,starts_at:localDateTime(event.starts_at),ends_at:localDateTime(event.ends_at)});setEditingEventId(event.id);setShowCreator(true);}}'],
  ["pages/Events.jsx",
    '<button type="button" aria-expanded={showCreator} aria-controls={creatorPanelId} onClick={()=>{setForm(blankEvent());setEditingEventId(null);setShowCreator(true);}}'],
  ["pages/Events.jsx",
    '<button aria-expanded={showItemForm&&editingItemId===item.id} aria-controls={itemFormPanelId} onClick={()=>editItem(item)}'],
  ["pages/AgentsTeam.jsx",
    'aria-expanded={showWriting} aria-controls="agents-writing-workspace" onClick={() => setShowWriting(true)}>Open Story writing assistant</button>'],
  ["components/subscriptions/SavedPaymentMethods.jsx",
    '<button type="button" aria-expanded={adding} aria-controls={addCardPanelId} onClick={()=>{setError("");setNotice("");setAdding(true);}}'],
  ["components/connections/ConnectionDetailPanel.jsx",
    '<button type="button" className={BUTTON} aria-expanded={confirmDisconnect} aria-controls={disconnectConfirmId} onClick={() => setConfirmDisconnect(true)}>'],
];

for (const [file, snippet] of cases) {
  test(`open-only disclosure declares aria-expanded/aria-controls in ${file}: ${snippet.slice(0, 60)}…`, () => {
    assert.ok(src(file).includes(snippet), `${file} missing: ${snippet}`);
  });
}

test("controlled panels carry the paired ids", () => {
  const events = src("pages/Events.jsx");
  assert.ok(events.includes("{isOwner&&showCreator&&<section id={creatorPanelId}"),
    "detail creator section lacks id={creatorPanelId}");
  assert.ok(events.includes("{showCreator&&<section id={creatorPanelId}"),
    "list creator section lacks id={creatorPanelId}");
  assert.ok(events.includes("{showItemForm&&<form id={itemFormPanelId}"),
    "item form lacks id={itemFormPanelId}");
  assert.ok(src("pages/AgentsTeam.jsx").includes('{user && showWriting && <div id="agents-writing-workspace"'),
    "writing workspace lacks id=\"agents-writing-workspace\"");
  const saved = src("components/subscriptions/SavedPaymentMethods.jsx");
  assert.ok(saved.includes("const addCardPanelId=useId();"),
    "SavedPaymentMethods lacks useId panel id");
  assert.ok(saved.includes('<div id={addCardPanelId} className="mt-4 space-y-2">'),
    "add-card form lacks id={addCardPanelId}");
  const panel = src("components/connections/ConnectionDetailPanel.jsx");
  assert.ok(panel.includes("const disconnectConfirmId = useId();"),
    "ConnectionDetailPanel lacks useId panel id");
  assert.ok(panel.includes('<div id={disconnectConfirmId} className="space-y-3">'),
    "disconnect confirm lacks id={disconnectConfirmId}");
});
