import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Regression: production 2026-11-28 — Google/YouTube readiness was true
// while every start failed with a 503, and the page showed only the generic
// "Please try connecting again from your iFund account." because manage()
// discarded the gateway's error body. The gateway's error is value-free
// (no credentials or bindings), so the page must surface it when present
// and keep the generic message only as the fallback for an empty body.
// The Connections surface is a shell over the shared hook + detail panel
// (also used by onboarding); read all three so assertions follow the code.
const page = readFileSync(new URL("../src/pages/Connections.jsx", import.meta.url), "utf8")
  + readFileSync(new URL("../src/hooks/useConnectionWorkspace.js", import.meta.url), "utf8");

test("Connections surfaces the OAuth gateway error instead of only the generic retry message", () => {
  assert.match(
    page,
    /if \(!response\.ok\) throw new Error\(typeof payload\?\.error === "string" && payload\.error \? payload\.error : "Please try connecting again from your iFund account\."\);/,
  );
  assert.doesNotMatch(
    page,
    /if \(!response\.ok\) throw new Error\("Please try connecting again from your iFund account\."\);/,
  );
});
