import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const source = readFileSync(new URL("../src/pages/SocialFeedPage.jsx", import.meta.url), "utf8");

// Execute the actual pre-JSX hook setup with deterministic hook substitutes.
// Dependency arrays are evaluated eagerly, just as in React. This catches
// the production TDZ before any render branch or effect callback executes.
function evaluateSetup(user, mode) {
  const body = source.split("export default function SocialFeedPage({ community = false }) {")[1].split("  const socialTabList = (")[0];
  const setup = new Function("community", "useState", "useSearchParams", "useEnumParam", "SOCIAL_FEED_TABS", "normalizeTag", "useMemo", "unifiedSocialEntries", "useEffect", "useAuthSession", "rankFeed", "chronologicalFeed", body + "\nreturn timeline;");
  return setup(false, value => [value, () => {}], () => [new URLSearchParams(), () => {}], ({param,fallback}) => [param==="feed"?mode:fallback, () => {}], [], x=>x,
    fn=>fn(), ()=>[], ()=>{}, ()=>({user,status:user?"ready":"anonymous"}), entries=>entries, entries=>entries);
}
for (const user of [null,{id:"marketing-admin-fixture"}]) {
  for (const mode of ["foryou","following"]) {
    test(`feed setup initializes auth before ranking: ${user?"member":"anonymous"} ${mode}`, () => assert.deepEqual(evaluateSetup(user,mode),[]));
  }
}
