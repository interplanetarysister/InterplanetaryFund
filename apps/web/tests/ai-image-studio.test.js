import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { routeImageStudio, validateImageRequest, IMAGE_MODEL } from "../../../worker/imageStudio.js";
import { IMAGE_TEXT_MODEL } from "../../../worker/imageTextCheck.js";

const API = "https://interplanetaryfund.com/api/ai/images/generate";
const OWNER = "11111111-1111-4111-8111-111111111111";
const payload = {
  title: "Help a family recover",
  description: "An illustrated cover supporting housing and emergency expenses.",
  style: "interstellar",
};
const validImage = "/9j/" + "A".repeat(80);
const baseEnv = {
  IFUND_IMAGE_AI_ENABLED: "enabled",
  SUPABASE_URL: "https://ssibsfmtodgximseeqsv.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_mock_public",
};
const imageRequest = (value = payload, extra = {}) => new Request(API, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: "Bearer signed.mock.jwt",
    ...extra },
  body: JSON.stringify(value),
});
function fakeServices({ quota = true, verified = true, aiAllowed = true, foreign = false } = {}) {
  const calls = [];
  const fetcher = async (url, options) => {
    calls.push({ url, options });
    if (url.endsWith("/auth/v1/user"))
      return Response.json(verified ? { id: OWNER, app_metadata: { role: "member" } } : {}, {status: verified ? 200 : 401});
    if (url.includes("/rest/v1/ifund_ai_permission_preferences?"))
      return Response.json([{owner_id:foreign ? "22222222-2222-4222-8222-222222222222" : OWNER,allow_ai_campaign_drafts:aiAllowed,allow_ai_outreach_drafts:aiAllowed,allow_future_internal_ai_assistance:aiAllowed}]);
    if (url.endsWith("/rpc/ifund_current_user_is_verified_admin")) return Response.json(false);
    if (url.endsWith("/rpc/ifund_ai_content_reserve")) return Response.json({allowed:true,state:"reserved",limit:15,remaining:14});
    if (url.endsWith("/rpc/ifund_ai_content_complete")) return Response.json(true);
    if (url.endsWith("/rpc/ifund_trial_ai_generation_release")) return Response.json(true);
    if (url.endsWith("/rest/v1/rpc/ifund_ai_image_consume_free_quota"))
      return Response.json(quota);
    throw Error("Unexpected external network call.");
  };
  return { fetcher, calls };
}

test("validated image prompt has four approved styles, capped length, no custom model or actor", () => {
  const { prompt, style } = validateImageRequest(payload);
  assert.equal(style, "interstellar");
  assert.ok(prompt.length <= 2048);
  assert.match(prompt, /no.*real people/i);
  assert.equal(IMAGE_MODEL, "@cf/black-forest-labs/flux-2-klein-4b");
  for (const invalid of [
    { ...payload, style: "photorealistic" },
    { ...payload, title: "x" },
    { ...payload, description: "too short" },
    { ...payload, arbitrary_provider: "paid-model" },
    { ...payload, description: "x".repeat(901) },
  ]) assert.throws(() => validateImageRequest(invalid));
});

test("image prompt never hands the campaign title to the model as renderable text", () => {
  const { prompt } = validateImageRequest(payload);
  assert.ok(!prompt.includes(payload.title),
    "the model renders prompt words as signage, so the title stays out of the prompt");
  assert.ok(prompt.includes(payload.description), "the description still carries the subject");
  assert.match(prompt, /never render any of these words as text/i);
  assert.match(prompt, /Do not include signs/i);
});

test("enabled image generation verifies owner, consumes quota before AI, and returns JPEG only", async () => {
  const service = fakeServices();
  let aiCalls = 0;
  let visionCalls = 0;
  const env = { ...baseEnv, AI: { run: async (model, options) => {
    if (model === IMAGE_TEXT_MODEL) { visionCalls++; return { response: "NONE" }; }
    aiCalls++;
    assert.equal(model, IMAGE_MODEL);
    const formText = await new Response(options.multipart.body).text();
    assert.ok(formText.includes(payload.description));
    assert.ok(!formText.includes(payload.title),
      "the campaign title must never be handed to the model as renderable text");
    assert.ok(service.calls.some(call => call.url.endsWith("/rpc/ifund_ai_image_consume_free_quota")),
      "inference must happen only after a server-verified quota result");
    return { image: validImage };
  } } };
  const result = await routeImageStudio(imageRequest(), env, service.fetcher);
  assert.equal(result.status, 200);
  assert.equal(result.headers.get("cache-control"), "no-store");
  const json = await result.json();
  assert.equal(json.mime_type, "image/jpeg");
  assert.equal(json.image_base64, validImage);
  assert.equal(json.generated, true);
  assert.equal(json.lettering_check, "passed");
  assert.equal(aiCalls, 1);
  assert.equal(visionCalls, 1, "the render must be read back for lettering before it is returned");
  // auth user + AI consent + trial reserve + verified-admin check + image quota + trial complete
  assert.equal(service.calls.length, 6);
  assert.ok(!JSON.stringify(json).includes(OWNER), "owner identities must not be returned");
});

test("image generation refuses anonymous, malformed, over-quota and disabled requests", async () => {
  const ai = { run: async () => { throw Error("An unverified request must never infer."); } };
  const badAuth = fakeServices({ verified: false });
  assert.equal((await routeImageStudio(imageRequest(), { ...baseEnv, AI: ai }, badAuth.fetcher)).status, 401);
  const quota = fakeServices({ quota: false });
  assert.equal((await routeImageStudio(imageRequest(), { ...baseEnv, AI: ai }, quota.fetcher)).status, 429);
  assert.equal((await routeImageStudio(imageRequest(), { ...baseEnv, IFUND_IMAGE_AI_ENABLED: "off", AI: ai })).status, 503);
  const valid = fakeServices();
  assert.equal((await routeImageStudio(imageRequest({ ...payload, style: "unknown" }),
    { ...baseEnv, AI: ai }, valid.fetcher)).status, 422);
  assert.equal(valid.calls.length, 0);
  const badType = new Request(API, {method: "POST", headers: {"Content-Type": "text/plain"},
    body: JSON.stringify(payload) });
  assert.equal((await routeImageStudio(badType, { ...baseEnv, AI: ai })).status, 415);
});

test("invalid provider image is never returned as a successful cover", async () => {
  for (const image of ["bad", "A".repeat(84), "/9j/" + "A".repeat(7000000)]) {
    const service = fakeServices();
    const env = { ...baseEnv, AI: { run: async () => ({ image }) } };
    const result = await routeImageStudio(imageRequest(), env, service.fetcher);
    assert.equal(result.status, 502);
  }
});

test("page gates access and routes images into existing verified cover storage", () => {
  const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
  const page = readFileSync(new URL("../src/pages/AIImageStudio.jsx", import.meta.url), "utf8");
  const worker = readFileSync(new URL("../../../worker/index.js", import.meta.url), "utf8");
  // Sprint 5 (2026-11-25): /ai-images is a compatibility redirect into the
  // unified Media Studio Generator tab; image generation itself still lives
  // in AIImageStudio, now embedded in MediaStudio.jsx.
  assert.ok(app.includes('path="/ai-images" element={<MemberAccess><Navigate to="/media-studio?tab=generator"'));
  assert.ok(app.includes('path="/media-studio" element={<MemberAccess><MediaStudio'));
  assert.ok(worker.includes("routeImageStudio(request, env, fetch, principal)"));
  assert.match(page, /uploadCampaignCover\(authClient\(\), file, \{expectedOwnerId:artworkOwner.current\}\)/);
  assert.match(page, /paste this link into the cover URL field/i);
  assert.doesNotMatch(page, /base44/i, "independent image studio must not depend on Base44");
});

test("staged quota SQL is atomic and does not grant anonymous image attempts", () => {
  const sql = readFileSync(new URL("../../../supabase/migrations/pending/20261113_ifund_ai_image_free_quota.sql", import.meta.url), "utf8");
  assert.match(sql, /ifund_ai_image_consume_free_quota/);
  assert.match(sql, /pg_advisory_xact_lock/);
  assert.match(sql, /DELETE FROM ifund_ops\.ai_image_daily/, "quota identifiers must expire");
  assert.match(sql, /v_total >= 50/);
  assert.match(sql, /q\.attempts < 3/);
  assert.match(sql, /email_confirmed_at IS NOT NULL/);
  assert.match(sql, /is_anonymous/);
  assert.match(sql, /explicit_consent IS TRUE/);
  const policy = readFileSync(new URL("../src/lib/legalPolicy.js", import.meta.url), "utf8");
  const version = policy.match(/export const TERMS_VERSION = "([^"]+)"/)?.[1];
  // Dual-accept window (2026-12-17): v5 or current v6, matching
  // worker/agents/agentActions.js terms_version=in.(2026-12-15-v5,2026-12-17-v6).
  // Historical-only pins (pre-v6 SQL pinned = '2026-12-15-v5') must fail.
  assert.ok(version && (sql.includes("accepted.terms_version = '" + version + "'") ||
    new RegExp("accepted\\.terms_version IN \\(\\s*'[^']+'\\s*,\\s*'" + version + "'\\s*\\)").test(sql)),
    "image quota must require current explicit legal agreement, not any historical terms");
  assert.match(sql, /REVOKE ALL ON FUNCTION[\s\S]*FROM PUBLIC, anon, authenticated;/);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION[\s\S]*TO authenticated;/);
});

test("editing image inputs invalidates generated artwork and saved links", () => {
  const page = readFileSync(new URL("../src/pages/AIImageStudio.jsx", import.meta.url), "utf8");
  assert.match(page, /function invalidateArtwork\(\) \{\s*clearArtwork\(\)/);
  assert.match(page, /setTitle\(e\.target\.value\); invalidateArtwork\(\)/);
  assert.match(page, /setDescription\(e\.target\.value\); invalidateArtwork\(\)/);
  assert.match(page, /setStyle\(e\.target\.value\); invalidateArtwork\(\)/);
  assert.match(page, /setReferenceFile\(next\);\s*setConfirmedRights\(false\);\s*invalidateArtwork\(\)/);
  assert.match(page, /if \(!e\.target\.checked\) invalidateArtwork\(\)/);
  assert.match(page, /function clearArtwork\(\) \{[\s\S]*?setImageUrl\(""\);[\s\S]*?setFile\(null\);[\s\S]*?setSavedUrl\(""\)/);
});

test("switch off or foreign AI consent blocks artwork before quota and inference", async () => {
  for (const options of [{aiAllowed:false},{foreign:true}]) {
    const mock = fakeServices(options);
    const res = await routeImageStudio(imageRequest(),{...baseEnv,AI:{run:()=>assert.fail("AI ran without consent")}},mock.fetcher);
    assert.equal(res.status,403);
    assert.ok(!mock.calls.some(call => call.url.endsWith("/rpc/ifund_ai_image_consume_free_quota")));
  }
});
