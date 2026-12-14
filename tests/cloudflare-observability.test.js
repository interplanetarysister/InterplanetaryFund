// Regression guard for the Cloudflare Free observability allowance.
//
// The primary API Worker and the What-If AI preview Worker must persist only
// a 1% sample of request logs, with invocation logs and traces off, so
// routine telemetry cannot consume the shared account-level allowance or
// incur paid overage. Raising the sampling rate or re-enabling invocation
// logs/traces requires a deliberate cost review, not a config drive-by.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const readJsonc = (path) =>
  JSON.parse(
    readFileSync(new URL(path, import.meta.url), "utf8")
      .replace(/^\s*\/\/.*$/gm, "")
      .replace(/,(\s*[}\]])/g, "$1"),
  );

for (const [label, path] of [
  ["primary API Worker", "../wrangler.jsonc"],
  ["What-If AI preview Worker", "../workers/ifund-what-if-ai-preview/wrangler.jsonc"],
]) {
  test(`${label} keeps observability within the Free allowance`, () => {
    const config = readJsonc(path);
    assert.equal(config.observability.enabled, true);
    assert.equal(config.observability.logs.enabled, true);
    assert.equal(config.observability.logs.head_sampling_rate, 0.01);
    assert.equal(config.observability.logs.invocation_logs, false);
    assert.equal(config.observability.traces.enabled, false);
  });
}
