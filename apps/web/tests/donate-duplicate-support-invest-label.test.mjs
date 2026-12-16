import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { DONATE_TABS, tabFromParam } from "../src/lib/donatePage.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(resolve(root, path), "utf8");

// Audit 2026-12-16: /donate showed the platform-support card twice —
// once in-page and once from the global Layout footer — and its second
// tab read "2. Invest" although no investment is offered there.

test("/donate does not also render the footer platform-support card", () => {
  const layout = read("src/components/Layout.jsx");
  assert.match(layout, /pathname !== "\/donate" && pathname !== "\/donate\/"/);
  // The in-page card remains the single platform-support surface,
  // separate from campaign donations, with no fabricated campaign id.
  const page = read("src/pages/Donate.jsx");
  assert.equal(page.match(/<h2 className="text-xl font-bold">Support Interplanetary Fund<\/h2>/g)?.length, 1);
  assert.match(page, /No portion of this payment is assigned to an individual fundraiser/);
  assert.doesNotMatch(page, /PlatformSupportHostedButton/);
});

test("second tab is informational, not an Invest action; deep link kept", () => {
  assert.deepEqual(DONATE_TABS.map((t) => t.label), ["Donate", "About investing"]);
  assert.equal(tabFromParam("invest"), "invest");
  const page = read("src/pages/Donate.jsx");
  assert.doesNotMatch(page, />Invest<\/h2>|aria-label="Donate and invest sections"/);
  assert.match(page, /About investing/);
  assert.match(page, /No investment is currently offered through this page/);
});
