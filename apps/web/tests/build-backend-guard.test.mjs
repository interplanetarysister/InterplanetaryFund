import assert from "node:assert/strict";
import test from "node:test";
import { assertBuildBackendEnv, validateBuildBackendEnv } from "../buildBackendGuard.mjs";

// Regression for 2026-12-12 deployment c1cd1e65: built without the
// publishable Supabase vars, Discover failed signed-out in production
// while the database was healthy.
const good = {
  VITE_SUPABASE_URL: "https://ssibsfmtodgximseeqsv.supabase.co",
  VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
};

test("canonical backend env passes", () => {
  assert.deepEqual(validateBuildBackendEnv(good), []);
  assert.doesNotThrow(() => assertBuildBackendEnv(good));
});

test("missing URL and key (the c1cd1e65 build) is blocked", () => {
  assert.equal(validateBuildBackendEnv({}).length, 2);
  assert.throws(() => assertBuildBackendEnv({}), /no backend/);
});

test("wrong project host is blocked", () => {
  const errors = validateBuildBackendEnv({ ...good, VITE_SUPABASE_URL: "https://example.supabase.co" });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /VITE_SUPABASE_URL/);
});

test("anon key fallback satisfies the key requirement", () => {
  const env = { VITE_SUPABASE_URL: good.VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY: "anon" };
  assert.deepEqual(validateBuildBackendEnv(env), []);
});
