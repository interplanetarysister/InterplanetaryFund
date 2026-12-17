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
});

test("worker wrangler records preserve logs 1.0 / traces 0.1 observability", () => {
  for (const path of [
    "workers/ifund-payments/wrangler.jsonc",
    "worker/training/wrangler.jsonc",
    "worker/training/wrangler.peer.jsonc",
  ]) {
    const src = read(path);
    assert.match(src, /"logs": \{ "enabled": true, "head_sampling_rate": 1, "persist": true, "invocation_logs": true \}/, path);
    assert.match(src, /"traces": \{ "enabled": true, "persist": true, "head_sampling_rate": 0\.1 \}/, path);
  }
});
