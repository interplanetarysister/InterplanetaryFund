import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  IMAGE_MODEL, FALLBACK_IMAGE_MODEL, IMAGE_PROVIDER,
  renderFreeArtwork, detectImageMime, validImageBase64, isImageQuotaError,
} from "../../../worker/imageStudio.js";
import { decodeGeneratedArtwork, generatedArtworkProviderLabel } from "../src/lib/imageArtwork.mjs";
import { IMAGE_NEXT_SLICE_TEXT } from "../src/lib/eclipseGemini.mjs";

const jpeg = "/9j/" + "A".repeat(200);
const png = "iVBORw0KGgo" + "A".repeat(201);

test("free agent is Workers AI FLUX.2 klein with schnell fallback, no Gemini/Pollinations route", () => {
  assert.equal(IMAGE_PROVIDER, "cloudflare-workers-ai");
  assert.equal(IMAGE_MODEL, "@cf/black-forest-labs/flux-2-klein-4b");
  assert.equal(FALLBACK_IMAGE_MODEL, "@cf/black-forest-labs/flux-1-schnell");
  const worker = readFileSync(new URL("../../../worker/imageStudio.js", import.meta.url), "utf8");
  assert.doesNotMatch(worker, /pollinations|generativelanguage|nano-banana/i);
});

test("klein primary renders via multipart and reports provider/model", async () => {
  const calls = [];
  const env = { AI: { run: async (model, options) => {
    calls.push(model);
    const text = await new Response(options.multipart.body).text();
    assert.match(text, /hopeful valley/);
    return { image: png };
  } } };
  const rendered = await renderFreeArtwork(env, "hopeful valley");
  assert.deepEqual(calls, [IMAGE_MODEL]);
  assert.equal(rendered.mimeType, "image/png");
  assert.equal(rendered.fallbackUsed, false);
});

test("model failure falls back once to schnell; quota never retries", async () => {
  const calls = [];
  const env = { AI: { run: async (model) => {
    calls.push(model);
    if (model === IMAGE_MODEL) throw new Error("model unavailable");
    return { image: jpeg };
  } } };
  const rendered = await renderFreeArtwork(env, "hopeful valley");
  assert.deepEqual(calls, [IMAGE_MODEL, FALLBACK_IMAGE_MODEL]);
  assert.equal(rendered.fallbackUsed, true);
  assert.equal(rendered.mimeType, "image/jpeg");

  const quotaCalls = [];
  const quotaEnv = { AI: { run: async (model) => {
    quotaCalls.push(model);
    throw Object.assign(new Error("429 daily allocation 3036"), { status: 429 });
  } } };
  await assert.rejects(() => renderFreeArtwork(quotaEnv, "hopeful valley"),
    (cause) => isImageQuotaError(cause));
  assert.deepEqual(quotaCalls, [IMAGE_MODEL], "shared-pool quota must not hammer the fallback");
});

test("format detection accepts JPEG/PNG only and client decode matches mime", () => {
  assert.equal(detectImageMime(jpeg), "image/jpeg");
  assert.equal(detectImageMime(png), "image/png");
  assert.equal(detectImageMime("R0lGODlh" + "A".repeat(200)), null);
  assert.equal(validImageBase64(png), true);
  const bytes = decodeGeneratedArtwork({ generated: true, mime_type: "image/png", image_base64: png });
  assert.equal(bytes[0], 0x89);
  assert.throws(() => decodeGeneratedArtwork({ generated: true, mime_type: "image/jpeg", image_base64: png }));
});

test("honest labelling: provider label and Gemini text-only copy", () => {
  assert.equal(
    generatedArtworkProviderLabel({ provider_label: "Cloudflare Workers AI (free)", model_label: "FLUX.2 klein 4B" }),
    "Generated free with Cloudflare Workers AI (free) · FLUX.2 klein 4B");
  assert.match(IMAGE_NEXT_SLICE_TEXT, /not free through the API/);
  assert.match(IMAGE_NEXT_SLICE_TEXT, /Cloudflare Workers AI/);
  const studio = readFileSync(new URL("../src/pages/AIImageStudio.jsx", import.meta.url), "utf8");
  assert.match(studio, /providerLabel/);
  assert.match(studio, /Gemini helps with prompts only/);
});

import { routeImageStudio } from "../../../worker/imageStudio.js";

test("Eclipse default route: status names free provider, generate alias is authenticated route", async () => {
  const env = {
    IFUND_IMAGE_AI_ENABLED: "enabled",
    AI: { run: async () => ({ image: jpeg }) },
    SUPABASE_URL: "https://ssibsfmtodgximseeqsv.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_testvalue",
  };
  const status = await routeImageStudio(
    new Request("https://interplanetaryfund.com/api/eclipse/image/status"), env);
  assert.equal(status.status, 200);
  const body = await status.json();
  assert.equal(body.provider, "cloudflare-workers-ai");
  assert.equal(body.free_route, true);
  assert.equal(body.auth, "member_jwt");
  assert.equal(body.gemini_image, "byok_only");
  assert.equal(body.generate_path, "/api/eclipse/image/generate");
  const unauth = await routeImageStudio(new Request(
    "https://interplanetaryfund.com/api/eclipse/image/generate",
    { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Test title", description: "A hopeful valley at sunrise for families", style: "interstellar" }) }),
    env, async () => Response.json({}, { status: 401 }));
  assert.equal(unauth.status, 401, "standalone Eclipse must send member JWT; no keys in app");
});

test("Gemini image is BYOK-only in worker routing", () => {
  const worker = readFileSync(new URL("../../../worker/eclipseGemini.js", import.meta.url), "utf8");
  assert.match(worker, /gemini_image_byok_only/);
  assert.match(worker, /kind === "image" && source !== "member_key"/);
  assert.match(worker, /defaultImageRoute: "\/api\/eclipse\/image\/generate"/);
});

test("Eclipse status delegates to isolated image worker (Pages env lacks flag)", async () => {
  const { readFile } = await import("node:fs/promises");
  const src = await readFile(new URL("../functions/api/ai/images/[action].js", import.meta.url), "utf8");
  assert.ok(!src.includes('pathname === "/api/eclipse/image/status"\n        ? await routeImageStudio'),
    "status must not answer locally in Pages env (enabled:false defect)");
  assert.ok(src.includes("IFUND_IMAGE_STUDIO?.fetch"));
});
