import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { onRequest } from "../functions/[[path]].js";

const shell = "<!doctype html><main id='root'></main>";
const run = (path, method = "GET") => onRequest({
  request: new Request("https://interplanetaryfund.com" + path, { method }),
  next: async () => new Response(shell, { headers: { "content-type": "text/html" } }),
});

test("public catch-all: unknown routes and docs-prefix siblings return a noindex recovery shell", async () => {
  for (const path of ["/not-an-ifund-route", "/docsnot-a-page"]) {
    const response = await run(path);
    assert.equal(response.status, 404, path);
    assert.equal(response.headers.get("x-robots-tag"), "noindex");
    assert.equal(await response.text(), shell);
    assert.equal((await run(path, "HEAD")).body, null);
  }
});

test("public catch-all: known routes and static docs pass through; missing asset is not cacheable HTML", async () => {
  for (const path of ["/", "/discover", "/docs", "/docs/guide", "/fonts/example"])
    assert.equal((await run(path)).status, 200, path);
  const asset = await run("/assets/missing.js");
  assert.equal(asset.status, 404);
  assert.match(asset.headers.get("content-type"), /^text\/plain/);
  assert.equal(asset.headers.get("cache-control"), "no-store");
  assert.equal(await asset.text(), "Not found\n");
});

test("unknown routes mount the recovery view, not a blank or redirect", () => {
  const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
  assert.match(read("../src/App.jsx"), /<Route path="\*" element=\{<PageNotFound \/>\} \/>/);
  const view = read("../src/lib/PageNotFound.jsx");
  assert.match(view, /<main id="main-content"/);
  assert.match(view, /robots: "noindex"/);
  for (const route of ["/", "/discover", "/help"]) assert.ok(view.includes('to="' + route + '"'));
});
