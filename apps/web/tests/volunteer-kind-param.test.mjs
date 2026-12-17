import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (name) => readFileSync(new URL("../" + name, import.meta.url), "utf8");

// The /volunteer page sends visitors to Grants & Opportunities for volunteer
// listings. That intent must survive the link: the kind filter is
// URL-addressable (?kind=volunteer), mirroring the existing ?tab= handling,
// instead of local state that always starts unfiltered.
test("Institutions kind filter is validated from the ?kind= param", () => {
  const src = read("src/pages/Institutions.jsx");
  assert.match(src, /export function institutionsKindFromParam\(value\)/);
  assert.match(src, /KINDS\.find\(\(kind\) => kind\.id === String\(value \|\| ""\)\.toLowerCase\(\)\)/);
  assert.match(src, /const type = institutionsKindFromParam\(params\.get\("kind"\)\);/);
  assert.doesNotMatch(src, /const \[type,setType\]=useState\("all"\)/);
});

test("kind pills write back to the URL, preserving other params", () => {
  const src = read("src/pages/Institutions.jsx");
  assert.match(src, /function setType\(next\)\{/);
  assert.match(src, /nextParams\.set\("kind",kind\)/);
  assert.match(src, /nextParams\.delete\("kind"\)/);
});

test("Volunteer page links to the volunteer-filtered listings", () => {
  const src = read("src/pages/StandaloneInfoPages.jsx");
  assert.match(src, /<Link to="\/institutions\?kind=volunteer" className=\{cta\}>/);
});
