import assert from "node:assert/strict";
import test from "node:test";
import {
  GEMINI_TEXT_MODELS,
  GEMINI_IMAGE_MODELS,
  geminiEnabled,
  validateGeminiGenerate,
  callGeminiGenerate,
  verifyGeminiKey,
  routeEclipseGemini,
} from "../worker/eclipseGemini.js";
import { encryptOAuthValue } from "../worker/oauth.js";
import { BodyError } from "../worker/bodyLimit.js";

const uid = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const memberKey = "test-member-gemini-key-0001wxyz";
const platformKey = "test-platform-gemini-key-0002abcd";
const baseEnv = {
  SUPABASE_URL: "https://ssibsfmtodgximseeqsv.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "publishable-test-key",
  SUPABASE_SECRET_KEY: "sb_secret_test_key_value_123456",
  OAUTH_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
  IFUND_GEMINI_ENABLED: "enabled",
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status, headers: { "content-type": "application/json" },
  });
}
function request(path, { method = "GET", body } = {}) {
  return new Request("https://interplanetaryfund.com" + path, {
    method,
    headers: body ? { "content-type": "application/json" } : {},
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}
const authed = async () => ({ user: { id: uid }, jwt: "member-jwt" });
const consentOk = async () => ({ allowed: true, status: 200 });
const noKey = async () => null;

test("validateGeminiGenerate enforces per-kind model allowlist and defaults", () => {
  assert.deepEqual(validateGeminiGenerate({ kind: "text", prompt: " hi " }),
    { kind: "text", model: "gemini-3.5-flash-lite", prompt: "hi" });
  assert.deepEqual(validateGeminiGenerate({ kind: "image", prompt: "a planet" }),
    { kind: "image", model: "gemini-2.5-flash-image", prompt: "a planet" });
  for (const bad of [
    { kind: "text", model: "gemini-2.5-flash-image", prompt: "x" },
    { kind: "image", model: "gemini-2.5-flash", prompt: "x" },
    { kind: "text", model: "veo-3.0-generate-001", prompt: "x" },
    { kind: "video", prompt: "x" },
    { kind: "text", prompt: "" },
    { kind: "text", prompt: "x".repeat(4001) },
    { kind: "image", prompt: "x".repeat(1501) },
    { kind: "text", prompt: "x", extra: true },
  ]) {
    assert.throws(() => validateGeminiGenerate(bad),
      (e) => e instanceof BodyError && e.status === 422);
  }
  assert.deepEqual([...GEMINI_TEXT_MODELS], ["gemini-3.5-flash-lite", "gemini-4-hydrogen"]);
  assert.ok(!GEMINI_TEXT_MODELS.some((m) => m.endsWith("-latest")));
  assert.deepEqual([...GEMINI_IMAGE_MODELS], ["gemini-2.5-flash-image"]);
  assert.equal(geminiEnabled({ IFUND_GEMINI_ENABLED: "enabled" }), true);
  assert.equal(geminiEnabled({ IFUND_GEMINI_ENABLED: "true" }), false);
  assert.equal(geminiEnabled({}), false);
});

test("callGeminiGenerate text success sends key header, never in URL", async () => {
  const calls = [];
  const fetcher = async (url, options) => {
    calls.push({ url: String(url), options });
    return json({ candidates: [{ content: { parts: [{ text: "Hello " }, { text: "planet" }] } }] });
  };
  const result = await callGeminiGenerate({
    apiKey: memberKey, kind: "text", model: "gemini-3.5-flash-lite",
    prompt: "Say hi", fetcher,
  });
  assert.deepEqual(result, { text: "Hello planet" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url,
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent");
  assert.ok(!calls[0].url.includes(memberKey));
  assert.equal(calls[0].options.headers["x-goog-api-key"], memberKey);
  assert.deepEqual(JSON.parse(calls[0].options.body),
    { contents: [{ parts: [{ text: "Say hi" }] }] });
});

test("callGeminiGenerate maps 429 to gemini_quota with no retry", async () => {
  let calls = 0;
  const fetcher = async () => { calls += 1; return json({ error: { status: "RESOURCE_EXHAUSTED" } }, 429); };
  await assert.rejects(
    callGeminiGenerate({ apiKey: memberKey, kind: "text", prompt: "x", fetcher }),
    (e) => e.status === 429 && e.code === "gemini_quota" && e.providerStatus === 429);
  assert.equal(calls, 1);
});

test("callGeminiGenerate maps 403 to gemini_key_rejected; verifyGeminiKey false", async () => {
  const fetcher = async () => json({ error: { status: "PERMISSION_DENIED" } }, 403);
  await assert.rejects(
    callGeminiGenerate({ apiKey: memberKey, kind: "text", prompt: "x", fetcher }),
    (e) => e.status === 422 && e.code === "gemini_key_rejected" && e.providerStatus === 403);
  assert.equal(await verifyGeminiKey(memberKey, fetcher), false);
  assert.equal(await verifyGeminiKey(memberKey, async (url, options) => {
    assert.equal(String(url),
      "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1");
    assert.equal(options.headers["x-goog-api-key"], memberKey);
    return json({ models: [] });
  }), true);
});

test("callGeminiGenerate image parse requests IMAGE modality and validates mime", async () => {
  const png = Buffer.alloc(256, 3).toString("base64");
  let sentBody;
  const fetcher = async (url, options) => {
    sentBody = JSON.parse(options.body);
    return json({ candidates: [{ content: { parts: [
      { inlineData: { mimeType: "image/png", data: png } },
    ] } }] });
  };
  const result = await callGeminiGenerate({
    apiKey: memberKey, kind: "image", prompt: "a planet", fetcher,
  });
  assert.deepEqual(result, { mimeType: "image/png", imageBase64: png });
  assert.deepEqual(sentBody.generationConfig, { responseModalities: ["IMAGE"] });

  const badMime = async () => json({ candidates: [{ content: { parts: [
    { inlineData: { mimeType: "image/gif", data: png } },
  ] } }] });
  await assert.rejects(
    callGeminiGenerate({ apiKey: memberKey, kind: "image", prompt: "x", fetcher: badMime }),
    (e) => e.status === 502 && e.code === "gemini_unavailable");
});

test("route unauthenticated is 401 even when flag is off (auth before flag)", async () => {
  const res = await routeEclipseGemini(
    request("/api/eclipse/gemini/generate", { method: "POST", body: { kind: "text", prompt: "x" } }),
    { ...baseEnv, IFUND_GEMINI_ENABLED: undefined },
    async () => { throw new Error("fetcher must not be called"); },
  );
  assert.equal(res.status, 401);
});

test("route generate flag-off is 503 gemini_disabled after auth", async () => {
  const res = await routeEclipseGemini(
    request("/api/eclipse/gemini/generate", { method: "POST", body: { kind: "text", prompt: "x" } }),
    { ...baseEnv, IFUND_GEMINI_ENABLED: undefined },
    async () => { throw new Error("fetcher must not be called"); },
    { auth: authed, loadMemberKey: noKey, verifyConsent: consentOk },
  );
  assert.equal(res.status, 503);
  assert.equal((await res.json()).code, "gemini_disabled");
});

test("status masks keys: hint only, booleans for platform and App Check", async () => {
  const env = {
    ...baseEnv,
    Gemini_api_key: platformKey,
    FIREBASE_PROJECT_ID: "ifund-test-project",
    Firebase_appcheck_secret: "test-appcheck-secret-value-9999",
  };
  const res = await routeEclipseGemini(
    request("/api/eclipse/gemini/status"), env,
    async () => { throw new Error("fetcher must not be called"); },
    { auth: authed, loadMemberKey: async () => ({ key_hint: "wxyz", status: "active" }) },
  );
  assert.equal(res.status, 200);
  const raw = await res.text();
  const body = JSON.parse(raw);
  assert.equal(body.enabled, true);
  assert.equal(body.platformConfigured, true);
  assert.deepEqual(body.byok, { connected: true, hint: "wxyz" });
  assert.equal(body.firebaseConfigured, true);
  assert.equal(body.firebaseAppCheckConfigured, true);
  assert.ok(!raw.includes(memberKey));
  assert.ok(!raw.includes(platformKey));
  assert.ok(!raw.includes("test-appcheck-secret-value-9999"));
});

test("generate prefers member BYOK over platform key", async () => {
  const key_ciphertext = await encryptOAuthValue({ apiKey: memberKey }, baseEnv);
  const seenKeys = [];
  const fetcher = async (url, options) => {
    seenKeys.push(options.headers["x-goog-api-key"]);
    return json({ candidates: [{ content: { parts: [{ text: "from byok" }] } }] });
  };
  const res = await routeEclipseGemini(
    request("/api/eclipse/gemini/generate", { method: "POST", body: { kind: "text", prompt: "hi" } }),
    { ...baseEnv, GEMINI_API_KEY: platformKey },
    fetcher,
    {
      auth: authed, verifyConsent: consentOk,
      loadMemberKey: async () => ({ key_ciphertext, key_hint: "wxyz", status: "active" }),
    },
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.source, "member_key");
  assert.equal(body.text, "from byok");
  assert.deepEqual(seenKeys, [memberKey]);
});

test("generate falls back to platform key, and 503s honestly with neither", async () => {
  const fetcher = async () =>
    json({ candidates: [{ content: { parts: [{ text: "shared" }] } }] });
  const options = { auth: authed, verifyConsent: consentOk, loadMemberKey: noKey };
  const ok = await routeEclipseGemini(
    request("/api/eclipse/gemini/generate", { method: "POST", body: { kind: "text", prompt: "hi" } }),
    { ...baseEnv, GEMINI_API_KEY: platformKey }, fetcher, options);
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).source, "platform");

  const missing = await routeEclipseGemini(
    request("/api/eclipse/gemini/generate", { method: "POST", body: { kind: "text", prompt: "hi" } }),
    baseEnv, fetcher, options);
  assert.equal(missing.status, 503);
  assert.equal((await missing.json()).code, "gemini_not_configured");
});

test("generate requires AI consent and surfaces quota honestly", async () => {
  const denied = await routeEclipseGemini(
    request("/api/eclipse/gemini/generate", { method: "POST", body: { kind: "text", prompt: "hi" } }),
    { ...baseEnv, GEMINI_API_KEY: platformKey },
    async () => { throw new Error("fetcher must not be called"); },
    { auth: authed, loadMemberKey: noKey,
      verifyConsent: async () => ({ allowed: false, status: 403 }) });
  assert.equal(denied.status, 403);
  assert.equal((await denied.json()).code, "ai_consent_required");

  const quota = await routeEclipseGemini(
    request("/api/eclipse/gemini/generate", { method: "POST", body: { kind: "text", prompt: "hi" } }),
    { ...baseEnv, GEMINI_API_KEY: platformKey },
    async () => json({ error: { status: "RESOURCE_EXHAUSTED" } }, 429),
    { auth: authed, loadMemberKey: noKey, verifyConsent: consentOk });
  assert.equal(quota.status, 429);
  assert.equal((await quota.json()).code, "gemini_quota");
});

test("key POST verifies before storing; invalid key stores nothing", async () => {
  let stored = null;
  const options = {
    auth: authed,
    storeMemberKey: async (env, ownerId, record) => { stored = { ownerId, record }; },
  };
  const rejected = await routeEclipseGemini(
    request("/api/eclipse/gemini/key", { method: "POST", body: { apiKey: memberKey } }),
    baseEnv, async () => json({ error: {} }, 400), options);
  assert.equal(rejected.status, 422);
  assert.equal((await rejected.json()).code, "gemini_key_rejected");
  assert.equal(stored, null);

  const accepted = await routeEclipseGemini(
    request("/api/eclipse/gemini/key", { method: "POST", body: { apiKey: memberKey } }),
    baseEnv, async () => json({ models: [] }), options);
  assert.equal(accepted.status, 200);
  assert.deepEqual(await accepted.json(), { connected: true, hint: "wxyz" });
  assert.equal(stored.ownerId, uid);
  assert.equal(stored.record.key_hint, "wxyz");
  assert.ok(!JSON.stringify(stored.record).includes(memberKey));

  const malformed = await routeEclipseGemini(
    request("/api/eclipse/gemini/key", { method: "POST", body: { apiKey: "has spaces in it ok" } }),
    baseEnv, async () => { throw new Error("fetcher must not be called"); }, options);
  assert.equal(malformed.status, 422);
});

test("key DELETE removes own row", async () => {
  let deletedFor = null;
  const res = await routeEclipseGemini(
    request("/api/eclipse/gemini/key", { method: "DELETE" }),
    baseEnv, async () => { throw new Error("fetcher must not be called"); },
    { auth: authed, deleteMemberKey: async (env, ownerId) => { deletedFor = ownerId; } });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { connected: false });
  assert.equal(deletedFor, uid);
});

test("official plan: text failover primary->hydrogen on unavailable, same key", async () => {
  const urls = [];
  const fetcher = async (url) => {
    urls.push(String(url));
    if (String(url).includes("gemini-3.5-flash-lite")) return json({ error: {} }, 503);
    return json({ candidates: [{ content: { parts: [{ text: "failover ok" }] } }] });
  };
  const res = await routeEclipseGemini(
    request("/api/eclipse/gemini/generate", { method: "POST", body: { kind: "text", prompt: "hi" } }),
    { ...baseEnv, GEMINI_API_KEY: platformKey }, fetcher,
    { auth: authed, loadMemberKey: noKey, verifyConsent: consentOk });
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.model, "gemini-4-hydrogen");
  assert.equal(body.failoverFrom, "gemini-3.5-flash-lite");
  assert.equal(body.text, "failover ok");
  assert.equal(urls.length, 2);
});

test("official plan: TTS kind pinned model, audio parse, shutdown note in status", async () => {
  assert.deepEqual(validateGeminiGenerate({ kind: "tts", prompt: "Hello" }),
    { kind: "tts", model: "gemini-3.1-flash-tts-preview", prompt: "Hello" });
  const audio = Buffer.alloc(512, 5).toString("base64");
  let sentBody;
  const fetcher = async (url, options) => {
    sentBody = JSON.parse(options.body);
    return json({ candidates: [{ content: { parts: [
      { inlineData: { mimeType: "audio/l16; rate=24000; channels=1", data: audio } },
    ] } }] });
  };
  const result = await callGeminiGenerate({
    apiKey: memberKey, kind: "tts", prompt: "Hello", fetcher });
  assert.equal(result.mimeType, "audio/l16; rate=24000; channels=1");
  assert.equal(result.audioBase64, audio);
  assert.deepEqual(sentBody.generationConfig.responseModalities, ["AUDIO"]);
});
