#!/usr/bin/env node
// Read-only live connectivity check for every AI/edit-save surface that
// must stay wired on the production site. No auth, no writes, no
// generation calls — only public status endpoints, so a missing binding or
// a dropped service fallback shows up here before members hit it.
//
// Usage: node scripts/check-live-ai-connectivity.mjs [--base-url https://interplanetaryfund.com]
// Exit code is 0 when every surface matches its expected live state and
// non-zero on any regression. Video is enabled via the executive concierge
// (provider: executive-concierge); it fails the check if it ever reports
// anything other than enabled with that provider.

import { pathToFileURL } from "node:url";

const DEFAULT_BASE = "https://interplanetaryfund.com";

function parseBaseUrl(args) {
  let base = DEFAULT_BASE;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--base-url" && args[i + 1]) base = args[++i];
    else throw new Error("Unsupported argument: " + args[i]);
  }
  const url = new URL(base);
  if (url.protocol !== "https:" && url.hostname !== "localhost")
    throw new Error("Base URL must be https (or localhost for a local check).");
  return url.origin;
}

async function getJson(base, path) {
  const response = await fetch(base + path, {
    method: "GET",
    redirect: "manual",
    signal: AbortSignal.timeout(15000),
    headers: { accept: "application/json" },
  });
  let body = null;
  try { body = await response.json(); } catch { body = null; }
  return { status: response.status, body };
}

const CHECKS = [
  {
    name: "team chat",
    path: "/api/agents/team/status",
    expect: ({ status, body }) =>
      status === 200 && body?.configured === true
        ? null
        : `expected 200 with configured:true, got ${status} ${JSON.stringify(body)}`,
  },
  {
    name: "captions",
    path: "/api/ai/captions/status",
    expect: ({ status, body }) =>
      status === 200 && body?.captionAi === "enabled"
        ? null
        : `expected 200 with captionAi:"enabled", got ${status} ${JSON.stringify(body)}`,
  },
  {
    name: "video (executive concierge)",
    path: "/api/ai/videos/status",
    expect: ({ status, body }) =>
      status === 200 && body?.videoGeneration === "enabled" && body?.provider === "executive-concierge"
        ? null
        : `expected 200 with videoGeneration:"enabled" and provider:"executive-concierge", got ${status} ${JSON.stringify(body)}`,
  },
  {
    name: "studio status",
    path: "/api/studio/status",
    expect: ({ status }) =>
      status === 401
        ? null
        : `expected 401 (super-admin gate), got ${status}`,
  },
  {
    name: "services status",
    path: "/api/services/status",
    expect: ({ status }) =>
      status === 401
        ? null
        : `expected 401 (auth gate), got ${status}`,
  },
  {
    name: "strategy workspace",
    path: "/api/agents/strategy/workspace",
    expect: ({ status }) =>
      status === 401
        ? null
        : `expected 401 (auth-gated, service reachable), got ${status} — 503 means the isolated-service proxy regressed`,
  },
  {
    name: "growth workspace",
    path: "/api/agents/growth/workspace",
    expect: ({ status }) =>
      status === 401
        ? null
        : `expected 401 (auth-gated, service reachable), got ${status} — 503 means the isolated-service proxy regressed`,
  },
  {
    name: "connections workspace",
    path: "/api/agents/connections/workspace",
    expect: ({ status }) =>
      status === 401
        ? null
        : `expected 401 (auth-gated, service reachable), got ${status} — 503 means the isolated-service proxy regressed`,
  },
  {
    name: "health",
    path: "/api/health",
    expect: ({ status, body }) =>
      status === 200 && (body?.status === "ok" || body?.ok === true)
        ? null
        : `expected 200 with ok status, got ${status} ${JSON.stringify(body)}`,
  },
];

export async function checkLiveAiConnectivity(baseUrl = DEFAULT_BASE) {
  const base = parseBaseUrl(["--base-url", baseUrl]);
  const results = [];
  for (const check of CHECKS) {
    let failure = null;
    let observed = null;
    try {
      observed = await getJson(base, check.path);
      failure = check.expect(observed);
    } catch (error) {
      failure = `request failed: ${error?.message || String(error)}`;
    }
    results.push({ name: check.name, path: check.path, ok: !failure, failure, observed });
  }
  return { base, results, ok: results.every((r) => r.ok) };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const base = parseBaseUrl(process.argv.slice(2));
  const { results, ok } = await checkLiveAiConnectivity(base);
  for (const result of results) {
    // eslint-disable-next-line no-console
    console.log(
      `${result.ok ? "PASS" : "FAIL"} ${result.name} (${result.path})` +
      (result.ok ? "" : ` — ${result.failure}`),
    );
  }
  process.exit(ok ? 0 : 1);
}
