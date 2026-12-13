import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { onRequest } from "../functions/api/[[path]].js";

// Studio flags are env-driven with the previous hardcoded defaults
// (Studio enabled, Studio AI disabled), so production can switch Studio AI
// on by binding IFUND_STUDIO_AI_ENABLED=enabled instead of editing code.
const baseEnv = {
  SUPABASE_URL: "https://ssibsfmtodgximseeqsv.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test_only",
};
function context(path, env, method = "GET") {
  return {
    request: new Request("https://interplanetaryfund.com" + path, {
      method,
      headers: method === "POST" ? { "content-type": "application/json" } : {},
      ...(method === "POST" ? { body: JSON.stringify({ prompt: "Build a landing page" }) } : {}),
    }),
    env,
  };
}

test("Studio defaults to enabled and Studio AI to disabled without env bindings", async () => {
  const status = await onRequest(context("/api/studio/status", { ...baseEnv }));
  assert.equal(status.status, 401, "studio gate passes, sign-in required");
  const generate = await onRequest(context("/api/studio/generate",
    { ...baseEnv, AI: { run: async () => ({}) } }, "POST"));
  assert.equal(generate.status, 503, "Studio AI stays disabled by default");
});

test("bound env values override the Studio defaults", async () => {
  const disabled = await onRequest(context("/api/studio/status",
    { ...baseEnv, IFUND_STUDIO_ENABLED: "disabled" }));
  assert.equal(disabled.status, 503);
  const aiOn = await onRequest(context("/api/studio/generate",
    { ...baseEnv, IFUND_STUDIO_AI_ENABLED: "enabled", AI: { run: async () => ({}) } }, "POST"));
  assert.equal(aiOn.status, 401, "AI gate passes when bound enabled, sign-in required");
});

test("the gateway reads flags from env instead of hardcoding them", () => {
  const gateway = readFileSync(new URL("../functions/api/[[path]].js", import.meta.url), "utf8");
  assert.match(gateway, /IFUND_STUDIO_ENABLED: context\.env\.IFUND_STUDIO_ENABLED \|\| "enabled"/);
  assert.match(gateway, /IFUND_STUDIO_AI_ENABLED: context\.env\.IFUND_STUDIO_AI_ENABLED \|\| "disabled"/);
});
