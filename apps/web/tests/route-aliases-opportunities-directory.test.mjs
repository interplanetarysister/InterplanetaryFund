import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SAFE_REDIRECTS, mergeRedirectTarget } from "../src/lib/pageMeta.mjs";
import { isKnownSpaPath } from "../functions/[[path]].js";

const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");

/* Signed-out verification (2026-12-16, loop runs 890/891) found
   /opportunities and /directory rendering the real 404 page. The canonical
   Grants & Opportunities page (opportunity research directory) is
   /institutions, defaulting to its Opportunities tab. Both guessed/legacy
   URLs must alias there instead of 404ing. */

test("/opportunities aliases to the Grants & Opportunities tab", () => {
  assert.equal(SAFE_REDIRECTS["/opportunities"], "/institutions?tab=opportunities");
  assert.match(
    app,
    /<Route path="\/opportunities" element=\{<LegacyRedirect to="\/institutions\?tab=opportunities" \/>\} \/>/,
  );
  assert.equal(isKnownSpaPath("/opportunities"), true);
  // Incoming query survives; the destination tab wins over a conflicting one.
  assert.equal(
    mergeRedirectTarget("/institutions?tab=opportunities", "?campaign=abc&tab=hackathon", ""),
    "/institutions?tab=opportunities&campaign=abc",
  );
});

test("/directory aliases to the opportunity directory at /institutions", () => {
  assert.equal(SAFE_REDIRECTS["/directory"], "/institutions");
  assert.match(
    app,
    /<Route path="\/directory" element=\{<LegacyRedirect to="\/institutions" \/>\} \/>/,
  );
  assert.equal(isKnownSpaPath("/directory"), true);
});
