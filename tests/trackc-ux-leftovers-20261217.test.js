import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker from "../worker/index.js";
import { IFUND_WORKER_RELEASE } from "../worker/agents/workerMeta.js";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("CreateCampaign's three formerly unlabeled controls have accessible names", () => {
  const src = read("apps/web/src/pages/CreateCampaign.jsx");
  assert.match(src, /aria-label=\{field\.label\+" "\+\(index\+1\)\+" of "\+field\.maxItems\}/);
  assert.match(src, /id="campaign-cover-url" aria-label="Cover image URL"/);
  assert.match(src, /aria-label=\{"Story section "\+\(i\+1\)\}/);
});

test("/api/health carries the worker release marker and answers HEAD", async () => {
  const get = await worker.fetch(new Request("https://api.example.org/api/health"));
  assert.equal(get.status, 200);
  const body = await get.json();
  assert.equal(body.status, "ok");
  assert.equal(body.service, "ifund-migration-api");
  assert.equal(body.release, IFUND_WORKER_RELEASE);
  const head = await worker.fetch(new Request("https://api.example.org/api/health", { method: "HEAD" }));
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
  const post = await worker.fetch(new Request("https://api.example.org/api/health", { method: "POST" }));
  assert.equal(post.status, 405);
  assert.equal(post.headers.get("allow"), "GET, HEAD");
  assert.equal((await post.json()).code, "method_not_allowed");
  // Uniform transport headers on 200 and 405; supplied safe id echoed.
  for (const res of [get, head, post]) {
    assert.match(res.headers.get("x-request-id"), /^[A-Za-z0-9._-]{8,64}$/);
    assert.equal(res.headers.get("x-ifund-worker-release"), IFUND_WORKER_RELEASE);
  }
  const echoed = await worker.fetch(new Request("https://api.example.org/health",
    { headers: { "x-request-id": "audit-probe-20261217" } }));
  assert.equal(echoed.headers.get("x-request-id"), "audit-probe-20261217");
  assert.equal(body.production, false); // non-apex, no branch env
});

test("/api/health production derives from Pages branch or apex host", async () => {
  const branch = await worker.fetch(
    new Request("https://preview.example.org/api/health"), { CF_PAGES_BRANCH: "main" });
  assert.equal((await branch.json()).production, true);
  const preview = await worker.fetch(
    new Request("https://preview.example.org/api/health"), { CF_PAGES_BRANCH: "feature-x" });
  assert.equal((await preview.json()).production, false);
  const apex = await worker.fetch(new Request("https://interplanetaryfund.com/health"));
  assert.equal(apex.status, 200);
  assert.equal((await apex.json()).production, true);
});

test("apex /health Pages Function delegates to the shared worker router", async () => {
  const { onRequest } = await import("../apps/web/functions/health.js");
  const res = await onRequest({
    request: new Request("https://interplanetaryfund.com/health"),
    env: {},
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.service, "ifund-migration-api");
  assert.equal(body.production, true);
  assert.equal(res.headers.get("x-ifund-worker-release"), IFUND_WORKER_RELEASE);
  assert.match(res.headers.get("x-request-id"), /^[A-Za-z0-9._-]{8,64}$/);
  // Env shaping mirrors functions/api/[[path]].js.
  const src = read("apps/web/functions/health.js");
  assert.match(src, /SUPABASE_PUBLISHABLE_KEY.*VITE_SUPABASE_PUBLISHABLE_KEY/);
  assert.match(src, /IFUND_STUDIO_ENABLED/);
  assert.match(src, /IFUND_STUDIO_AI_ENABLED/);
});

test("legalPolicy canonical and legacy copies are byte-identical", () => {
  assert.equal(read("src/lib/legalPolicy.js"), read("apps/web/src/lib/legalPolicy.js"));
});

test("worker wrangler records preserve logs 0.01 / traces 0.1 observability", () => {
  for (const path of [
    "workers/ifund-payments/wrangler.jsonc",
    "worker/training/wrangler.jsonc",
    "worker/training/wrangler.peer.jsonc",
  ]) {
    const src = read(path);
    assert.match(src, /"logs": \{ "enabled": true, "head_sampling_rate": 0\.01, "persist": true, "invocation_logs": true \}/, path);
    assert.match(src, /"traces": \{ "enabled": true, "persist": true, "head_sampling_rate": 0\.1 \}/, path);
  }
});
