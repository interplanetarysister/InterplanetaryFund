import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

// Gating-intent family: a sign-in prompt shown in context must carry
// returnTo back to that context (the MemberAccess pattern), not drop the
// member on the dashboard after login. /activate and /founding-members
// already preserve intent; these four prompts did not.
const RETURN_TO =
  /"\/login\?returnTo=" \+ encodeURIComponent\(safeReturnTo\(location\.pathname \+ location\.search \+ location\.hash\)\)/;

for (const [name, path] of [
  ["AdminAccess", "../src/components/auth/AdminAccess.jsx"],
  ["SuperAdminAccess", "../src/components/auth/SuperAdminAccess.jsx"],
  ["Atlas", "../src/pages/Atlas.jsx"],
  ["MyPublication", "../src/pages/MyPublication.jsx"],
]) {
  test(`${name} sign-in link preserves returnTo`, () => {
    const source = read(path);
    assert.match(source, RETURN_TO);
    assert.doesNotMatch(source, /to="\/login"/);
  });
}
