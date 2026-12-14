import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SAFE_REDIRECTS, mergeRedirectTarget } from "../src/lib/pageMeta.mjs";
import { isKnownSpaPath } from "../functions/[[path]].js";

const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");

/* Signed-out verification (2026-12-12) found /explore and /help-and-legal
   rendering the real 404 page: the canonical explore route is /discover,
   and the footer's "Help & Legal" link hrefs /help. Both guessed/legacy
   URLs must alias to those live destinations instead of 404ing. */

test("/explore aliases to the canonical /discover route", () => {
  assert.equal(SAFE_REDIRECTS["/explore"], "/discover");
  assert.match(
    app,
    /<Route path="\/explore" element=\{<LegacyRedirect to="\/discover" \/>\} \/>/,
  );
  assert.equal(isKnownSpaPath("/explore"), true);
  // Incoming query/hash survive the alias (e.g. /explore?tab=globe).
  assert.equal(mergeRedirectTarget("/discover", "?tab=globe", ""), "/discover?tab=globe");
});

test("/help-and-legal aliases to /help, where the footer link points", () => {
  assert.equal(SAFE_REDIRECTS["/help-and-legal"], "/help");
  assert.match(
    app,
    /<Route path="\/help-and-legal" element=\{<LegacyRedirect to="\/help" \/>\} \/>/,
  );
  assert.equal(isKnownSpaPath("/help-and-legal"), true);
});
