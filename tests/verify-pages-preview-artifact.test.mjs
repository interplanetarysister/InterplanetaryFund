import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { receiptName, verifiedPreviewOrigin, verifyPagesPreview } from "../scripts/verify-pages-preview-artifact.mjs";

const origin = "https://f0123456.interplanetaryfund-migration.pages.dev";
const js = "/assets/index-xyz.js";
const css = "/assets/index-xyz.css";
const html = '<script type="module" src="'+js+'"></script><link href="'+css+'" rel="stylesheet">';
const receipt = JSON.stringify({ revision: "a".repeat(40), artifact_sha256: "b".repeat(64) });
async function setup(t) {
  const dist = await mkdtemp(join(tmpdir(), "ifund-pages-proof-"));
  t.after(() => rm(dist, { recursive: true, force: true }));
  const remote = { ["/"]: html, ["/"+receiptName]: receipt, [js]: "hello()", [css]: "body{}" };
  await mkdir(join(dist, "assets"));
  await Promise.all(Object.entries(remote).map(([path, body]) => writeFile(join(dist, path === "/" ? "index.html" : path), body)));
  const requests = [];
  const request = async (url, options) => {
    assert.equal(options.redirect, "error");
    assert.equal(options.cache, "no-store");
    const endpoint = new URL(url);
    assert.equal(endpoint.origin, origin);
    requests.push(endpoint.pathname);
    return remote[endpoint.pathname] == null ? new Response("", { status: 404 }) : new Response(remote[endpoint.pathname]);
  };
  return { dist, remote, request, requests, origin };
}

test("recognizes only the project’s immutable preview URL", () => {
  assert.equal(verifiedPreviewOrigin(origin + "/"), origin);
  for (const url of [
    "https://preview.interplanetaryfund-migration.pages.dev",
    "https://interplanetaryfund-migration.pages.dev",
    "https://f0123456.other.pages.dev", origin + "/another/path", origin + "?x=y",
  ]) assert.throws(() => verifiedPreviewOrigin(url), /immutable/);
});
test("accepts matching entry assets even when the edge adds unrelated HTML", async (t) => {
  const x = await setup(t);
  x.remote["/"] += "<p>Edge decoration</p>";
  assert.deepEqual(await verifyPagesPreview(x), { preview: origin, revision: "a".repeat(40), checkedAssets: 2 });
  assert.deepEqual(x.requests, ["/"+receiptName, "/", js, css]);
});
test("rejects a different receipt without proceeding to the entry", async (t) => {
  const x = await setup(t);
  x.remote["/"+receiptName] = receipt.replace(/a{40}/, "c".repeat(40));
  await assert.rejects(verifyPagesPreview(x), /receipt differs/);
  assert.deepEqual(x.requests, ["/"+receiptName]);
});
test("rejects substituted, corrupted and missing entry assets", async (t) => {
  const x = await setup(t);
  x.remote["/"] = html.replace(js, "/assets/index-other.js");
  await assert.rejects(verifyPagesPreview(x), /different set/);
  x.remote["/"] = html;
  x.remote[js] = "changed()";
  await assert.rejects(verifyPagesPreview(x), /different bytes/);
  x.remote[js] = "hello()";
  delete x.remote[css];
  await assert.rejects(verifyPagesPreview(x), /unavailable/);
});
test("the owner-only workflow keeps its original gate and uses the approved SHA for preview only", async () => {
  const workflow = await readFile(new URL("../.github/workflows/deploy-web-pages.yml", import.meta.url), "utf8");
  assert.match(workflow, /^on:\s*\n\s+workflow_dispatch:/m);
  assert.doesNotMatch(workflow, /^\s+(?:push|pull_request):|--branch=(?:main|production)/m);
  assert.ok(workflow.indexOf("verify-route-readiness.mjs") < workflow.indexOf("pages deploy dist"));
  assert.match(workflow, /--branch=preview\s+--commit-hash=\$\{\{ steps.revision.outputs.sha \}\}/);
  assert.match(workflow, /verify-pages-preview-artifact\.mjs/);
});

test("actual Pages catch-all serves a real build receipt and rejects HTML fallback", async () => {
  const { onRequest } = await import("../apps/web/functions/[[path]].js");
  const request = new Request(origin + "/" + receiptName);
  const asset = await onRequest({ request, next: () => Response.json(JSON.parse(receipt)) });
  assert.equal(asset.status, 200);
  assert.equal((await asset.json()).revision, "a".repeat(40));
  const htmlFallback = await onRequest({ request, next: () => new Response(html, { headers: { "content-type": "text/html" } }) });
  assert.equal(htmlFallback.status, 404);
});
