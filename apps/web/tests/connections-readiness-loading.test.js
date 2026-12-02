import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("connections page does not claim a provider is not set up while readiness is still loading", () => {
  // The detail panel lives in ConnectionDetailPanel.jsx now.
  const panel = read("../src/components/connections/ConnectionDetailPanel.jsx");
  // Regression (live test 2026-12-01): YouTube's panel read "Secure sign-in
  // for YouTube isn't set up yet" even though the server-side YouTube config
  // passes (unauthenticated start returns 401, which only follows a passing
  // providerConfig). The message rendered whenever canStart was false,
  // including while providerReady was still {} and loading was true — so a
  // configured provider looked unconfigured before its readiness arrived.
  // The message must wait until loading has finished.
  assert.match(
    panel,
    /selectedOAuth && !loading && !canStart && <p role="status"/,
    "not-set-up message must be gated on loading being finished"
  );
  assert.doesNotMatch(
    panel,
    /selectedOAuth && !canStart && <p role="status"/,
    "not-set-up message must not render during the readiness load"
  );
});
