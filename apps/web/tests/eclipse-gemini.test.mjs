import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  IMAGE_NEXT_SLICE_TEXT,
  QUOTA_HONESTY_TEXT,
  QUOTA_LIMIT_TEXT,
  appCheckLabel,
  buildGeneratePayload,
  buildKeyPayload,
  connectGeminiKey,
  fetchGeminiStatus,
  geminiErrorText,
  generateWithGemini,
  isQuotaError,
  quotaHonestyText,
  statusLabel,
  validateKeyInput,
} from "../src/lib/eclipseGemini.mjs";
import {
  firebaseCreationsStatus,
  readFirebaseConfig,
  saveCreationMetadata,
} from "../src/lib/firebaseCreations.mjs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const readRoot = (path) => readFileSync(new URL("../../../" + path, import.meta.url), "utf8");

test("statusLabel is honest for unknown, disabled, unconfigured, platform, and BYOK states", () => {
  assert.match(statusLabel(null), /Checking/);
  assert.match(statusLabel({ enabled: false }), /not switched on/);
  assert.match(
    statusLabel({ enabled: true, platformConfigured: false, byok: { connected: false } }),
    /no key is configured yet/,
  );
  assert.match(
    statusLabel({ enabled: true, platformConfigured: true, byok: { connected: false } }),
    /shared|IFund's free quota/,
  );
  assert.match(
    statusLabel({ enabled: true, platformConfigured: false, byok: { connected: true, hint: "…1234" } }),
    /your own free key/,
  );
});

test("quota honesty copy is exact and names whose quota is spent", () => {
  assert.equal(
    QUOTA_HONESTY_TEXT,
    "Free-tier quota permitting, $0 to IFund. Free-tier content may be reviewed by Google — do not send sensitive or personal information. Video is not included in Gemini free tier.",
  );
  assert.match(quotaHonestyText({ byok: { connected: true } }), /your own Google free quota/);
  assert.match(quotaHonestyText({ platformConfigured: true }), /shared free quota/);
  assert.equal(quotaHonestyText(null), QUOTA_HONESTY_TEXT);
  assert.match(IMAGE_NEXT_SLICE_TEXT, /not free through the API/);
  assert.match(IMAGE_NEXT_SLICE_TEXT, /Cloudflare Workers AI/);
});

test("appCheckLabel reads only the boolean status field", () => {
  assert.equal(appCheckLabel(null), "");
  assert.match(appCheckLabel({ firebaseAppCheckConfigured: true }), /configured on the server/);
  assert.match(appCheckLabel({ firebaseAppCheckConfigured: false }), /not configured yet/);
  assert.match(appCheckLabel({}), /not configured yet/);
});

test("validateKeyInput trims and rejects empty, spaced, short, and oversized keys", () => {
  assert.deepEqual(validateKeyInput("  " + "k".repeat(39) + "  "), {
    ok: true,
    value: "k".repeat(39),
  });
  assert.equal(validateKeyInput("").ok, false);
  assert.equal(validateKeyInput(null).ok, false);
  assert.equal(validateKeyInput("two words here padded out").ok, false);
  assert.equal(validateKeyInput("short").ok, false);
  assert.equal(validateKeyInput("k".repeat(201)).ok, false);
  assert.deepEqual(buildKeyPayload("k".repeat(39)), { apiKey: "k".repeat(39) });
  assert.throws(() => buildKeyPayload(""), /Paste your free Gemini key/);
});

test("buildGeneratePayload shapes text/image payloads and omits an unchosen model", () => {
  assert.deepEqual(buildGeneratePayload({ kind: "text", prompt: "  a lighthouse  " }), {
    kind: "text",
    prompt: "a lighthouse",
  });
  assert.deepEqual(
    buildGeneratePayload({ kind: "image", model: " some-model ", prompt: "a lighthouse" }),
    { kind: "image", prompt: "a lighthouse", model: "some-model" },
  );
  assert.throws(() => buildGeneratePayload({ kind: "video", prompt: "x" }), /text, image or voice/);
  assert.throws(() => buildGeneratePayload({ kind: "text", prompt: "  " }), /Write what/);
  assert.throws(
    () => buildGeneratePayload({ kind: "text", prompt: "x".repeat(8001) }),
    /under 8000/,
  );
});

test("quota errors are distinct from disabled and unconfigured errors", () => {
  const quota = Object.assign(new Error("slow down"), { code: "gemini_quota", status: 429 });
  assert.equal(isQuotaError(quota), true);
  assert.equal(geminiErrorText(quota), QUOTA_LIMIT_TEXT);
  assert.match(geminiErrorText({ code: "gemini_disabled" }), /not switched on/);
  assert.match(geminiErrorText({ code: "gemini_not_configured" }), /No Gemini key/);
  assert.equal(isQuotaError(new Error("nope")), false);
});

test("API client sends the member Bearer token and surfaces error codes", async () => {
  const calls = [];
  const okFetcher = async (path, options) => {
    calls.push([path, options]);
    return { ok: true, status: 200, json: async () => ({ enabled: true }) };
  };
  const status = await fetchGeminiStatus({ getToken: async () => "member-token", fetcher: okFetcher });
  assert.equal(status.enabled, true);
  assert.equal(calls[0][0], "/api/eclipse/gemini/status");
  assert.equal(calls[0][1].headers.Authorization, "Bearer member-token");

  await connectGeminiKey("k".repeat(39), { getToken: "member-token", fetcher: okFetcher });
  assert.equal(calls[1][0], "/api/eclipse/gemini/key");
  assert.deepEqual(JSON.parse(calls[1][1].body), { apiKey: "k".repeat(39) });

  const quotaFetcher = async () => ({
    ok: false,
    status: 429,
    json: async () => ({ error: "Quota", code: "gemini_quota" }),
  });
  await assert.rejects(
    generateWithGemini({ kind: "text", prompt: "hi" }, { getToken: "t", fetcher: quotaFetcher }),
    (error) => error.code === "gemini_quota" && error.status === 429,
  );
  await assert.rejects(
    fetchGeminiStatus({ getToken: async () => "", fetcher: okFetcher }),
    /Sign in again/,
  );
});

test("readFirebaseConfig requires apiKey, projectId, and appId", () => {
  assert.equal(readFirebaseConfig(null), null);
  assert.equal(readFirebaseConfig({}), null);
  assert.equal(
    readFirebaseConfig({ VITE_FIREBASE_API_KEY: "k", VITE_FIREBASE_PROJECT_ID: "p" }),
    null,
  );
  const config = readFirebaseConfig({
    VITE_FIREBASE_API_KEY: " k ",
    VITE_FIREBASE_PROJECT_ID: "proj",
    VITE_FIREBASE_APP_ID: "app",
    VITE_FIREBASE_AUTH_DOMAIN: "proj.firebaseapp.com",
  });
  assert.deepEqual(config, {
    apiKey: "k",
    authDomain: "proj.firebaseapp.com",
    projectId: "proj",
    appId: "app",
  });
  assert.equal(firebaseCreationsStatus(null).mode, "ifund-library");
  assert.equal(firebaseCreationsStatus(null).configured, false);
  assert.equal(firebaseCreationsStatus(config).mode, "firestore");
});

test("saveCreationMetadata without config falls back with no network call", async () => {
  let called = false;
  const result = await saveCreationMetadata(
    null,
    { ownerId: "member-1", title: "Lighthouse", kind: "image" },
    async () => { called = true; throw new Error("must not be called"); },
  );
  assert.equal(called, false);
  assert.deepEqual(result, {
    saved: false,
    reason: "firebase_not_configured",
    fallback: "ifund-library",
  });
});

test("saveCreationMetadata posts Firestore fields and never claims a rejected save", async () => {
  const config = { apiKey: "k", projectId: "proj", appId: "app" };
  const creation = {
    ownerId: "member-1",
    title: "Lighthouse",
    kind: "image",
    model: "some-model",
    mediaRef: "library/abc",
    createdAt: "2026-12-20T00:00:00.000Z",
  };
  let seen;
  const saved = await saveCreationMetadata(config, creation, async (url, options) => {
    seen = [url, options];
    return { ok: true, status: 200, json: async () => ({ name: "projects/proj/…" }) };
  });
  assert.equal(saved.saved, true);
  assert.match(seen[0], /firestore\.googleapis\.com\/v1\/projects\/proj\//);
  assert.match(seen[0], /documents\/eclipse_creations/);
  const fields = JSON.parse(seen[1].body).fields;
  assert.equal(fields.ownerId.stringValue, "member-1");
  assert.equal(fields.mediaRef.stringValue, "library/abc");
  assert.equal(fields.createdAt.timestampValue, "2026-12-20T00:00:00.000Z");

  const rejected = await saveCreationMetadata(config, creation, async () => ({
    ok: false,
    status: 403,
    json: async () => ({}),
  }));
  assert.deepEqual(rejected, {
    saved: false,
    reason: "firestore_rejected",
    status: 403,
    fallback: "ifund-library",
  });
});

test("card mounts in Connections, clears the key, and keeps honest copy", () => {
  const page = read("src/pages/Connections.jsx");
  assert.match(page, /import EclipseGeminiCard from "@\/components\/media\/EclipseGeminiCard";/);
  assert.match(page, /<EclipseGeminiCard \/>/);

  const card = read("src/components/media/EclipseGeminiCard.jsx");
  assert.match(card, /Eclipse Studio — Gemini/);
  assert.match(card, /type="password"/);
  assert.match(card, /setKeyInput\(""\);/);
  assert.doesNotMatch(card, /localStorage|sessionStorage/);
  assert.match(card, /aistudio\.google\.com\/apikey|GEMINI_KEY_PAGE/);
  assert.match(card, /IMAGE_NEXT_SLICE_TEXT/);
  assert.match(card, /firebaseAppCheckConfigured|appCheckLabel/);
  // No prompt-option lists and no banned label anywhere in the slice.
  for (const source of [card, read("src/lib/eclipseGemini.mjs"), read("src/lib/firebaseCreations.mjs")]) {
    assert.doesNotMatch(source, /\bdeck\b/i);
  }
});

test("firestore rules are owner-scoped with default deny and a deploy gate", () => {
  const rules = readRoot("firebase/firestore.rules");
  assert.match(rules, /match \/eclipse_creations\/\{creationId\}/);
  assert.match(rules, /request\.auth\.uid == ownerId/);
  assert.match(rules, /allow read, write: if false;/);
  assert.match(rules, /App Check/);
  assert.match(rules, /Spark/);
});

test("docs name the env vars and the Spark/App Check boundaries", () => {
  const docs = readRoot("docs/integrations/ECLIPSE_STUDIO_GEMINI_FIREBASE.md");
  for (const name of [
    "GEMINI_API_KEY",
    "FIREBASE_APPCHECK_SECRET",
    "IFUND_GEMINI_ENABLED",
    "VITE_FIREBASE_API_KEY",
    "VITE_FIREBASE_AUTH_DOMAIN",
    "VITE_FIREBASE_PROJECT_ID",
    "VITE_FIREBASE_STORAGE_BUCKET",
    "VITE_FIREBASE_MESSAGING_SENDER_ID",
    "VITE_FIREBASE_APP_ID",
  ]) {
    assert.match(docs, new RegExp(name));
  }
  assert.match(docs, /Spark \(free\) plan only/);
  assert.match(docs, /never route Gemini through Vertex AI|never.*Vertex/);
  assert.match(docs, /firebaseAppCheckConfigured/);
  // The App Check secret name stays out of client code.
  assert.doesNotMatch(read("src/lib/eclipseGemini.mjs"), /APPCHECK_SECRET/);
  assert.doesNotMatch(read("src/components/media/EclipseGeminiCard.jsx"), /APPCHECK_SECRET/);
  assert.doesNotMatch(read("src/lib/firebaseCreations.mjs"), /APPCHECK_SECRET/);
});
