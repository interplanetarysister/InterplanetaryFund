// Regression guard for Cloudflare observability settings.
//
// The legacy primary API Worker (interplanetary-fund-api-migration, not
// zone-routed) must persist only a 1% sample of request logs, with
// invocation logs and traces off, so routine telemetry cannot consume the
// shared account-level allowance or incur paid overage.
//
// Active production Workers are uniform by owner-directed Track A audit
// (2026-12-17): logs 1.0 persisted with invocation logs, traces 0.1,
// issues enabled, query strings redacted — already live via API; the
// repo configs must record it so a deploy cannot silently drop it.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const readJsonc = (path) =>
  JSON.parse(
    readFileSync(new URL(path, import.meta.url), "utf8")
      .replace(/^\s*\/\/.*$/gm, "")
      .replace(/,(\s*[}\]])/g, "$1"),
  );

test("legacy primary API Worker keeps observability within the Free allowance", () => {
  const config = readJsonc("../wrangler.jsonc");
  assert.equal(config.observability.enabled, true);
  assert.equal(config.observability.logs.enabled, true);
  assert.equal(config.observability.logs.head_sampling_rate, 0.01);
  assert.equal(config.observability.logs.invocation_logs, false);
  assert.equal(config.observability.traces.enabled, false);
});

const ACTIVE_WORKER_CONFIGS = [
  "../workers/ifund-agent-question/wrangler.jsonc",
  "../workers/ifund-story-agent/wrangler.jsonc",
  "../workers/ifund-email-addon-billing/wrangler.jsonc",
  "../workers/ifund-communications-agent-preview/wrangler.jsonc",
  "../workers/ifund-growth-agent-preview/wrangler.jsonc",
  "../workers/ifund-strategy-agent-preview/wrangler.jsonc",
  "../workers/ifund-managed-connections-agent-preview/wrangler.jsonc",
  "../workers/ifund-what-if-ai-preview/wrangler.jsonc",
  "../workers/ifund-image-studio/wrangler.jsonc",
  "../workers/ifund-studio-ai/wrangler.jsonc",
  "../workers/ifund-payments/wrangler.jsonc",
  "../worker/training/wrangler.jsonc",
  "../worker/training/wrangler.peer.jsonc",
  "../workers/ifund-email-ingress/wrangler.jsonc",
  "../workers/ifund-workflows/wrangler.jsonc",
  "../workers/ifund-notifications/wrangler.jsonc",
  "../workers/ifund-stitch-scheduler/wrangler.jsonc",
  "../workers/ifund-funding-source-monitor/wrangler.jsonc",
  "../workers/ifund-agent-ops-autonomy/wrangler.jsonc",
];

for (const path of ACTIVE_WORKER_CONFIGS) {
  test(`${path} records approved observability`, () => {
    const config = readJsonc(path);
    // Dec 20 production readback: agent-question uses the owner-approved
    // free-tier 1% sampling; other configuration records retain their rates.
    const expectedLogRate = path === "../workers/ifund-agent-question/wrangler.jsonc" ? 0.01 : 1;
    assert.equal(config.observability.enabled, true);
    assert.equal(config.observability.head_sampling_rate, expectedLogRate);
    assert.equal(config.observability.redact_query_string, true);
    assert.equal(config.observability.logs.enabled, true);
    assert.equal(config.observability.logs.head_sampling_rate, expectedLogRate);
    assert.equal(config.observability.logs.persist, true);
    assert.equal(config.observability.logs.invocation_logs, true);
    assert.equal(config.observability.traces.enabled, true);
    assert.equal(config.observability.traces.head_sampling_rate, 0.1);
    assert.equal(config.observability.issues.enabled, true);
  });
}
