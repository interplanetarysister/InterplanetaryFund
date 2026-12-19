import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

test("download page resolves its background and the route marker renders", { timeout: 60000 }, async () => {
  // hmr/watch off: a watching Vite server kept the full suite alive
  // (observed >18min hang); this test only needs transform + SSR load.
  const server = await createServer({ server: { middlewareMode: true, hmr: false, watch: null }, appType: "custom", optimizeDeps: { noDiscovery: true, include: [] } });
  try {
    const page = await server.transformRequest("/src/pages/DownloadApp.jsx");
    assert.match(page.code, /src\/components\/cosmic\/CosmicEventBackground\.jsx/);
    assert.match(page.code, /meteor-shower/);
    assert.match(page.code, /Install IFund/);
    const { default: Background } = await server.ssrLoadModule("/src/components/cosmic/CosmicEventBackground.jsx");
    const html = renderToStaticMarkup(React.createElement(Background, { event: "meteor-shower" }));
    assert.match(html, /data-cosmic-event="meteor-shower"/);
    assert.match(html, /class="cosmic-event"/);
    assert.doesNotMatch(html, /ce-meteor/);
    assert.equal(renderToStaticMarkup(React.createElement(Background, { event: "none" })), "");
    assert.equal(renderToStaticMarkup(React.createElement(Background, { event: "unknown" })), "");

    const [index, css] = await Promise.all([
      readFile(new URL("../src/index.css", import.meta.url), "utf8"),
      readFile(new URL("../src/styles-cosmic-events.css", import.meta.url), "utf8"),
    ]);
    assert.match(index, /@import "\.\/styles-cosmic-events\.css";/);
    assert.match(css, /\.cosmic-event\s*\{[^}]*pointer-events:\s*none/);
    assert.doesNotMatch(css, /@keyframes/);
  } finally {
    await server.close();
  }
});
