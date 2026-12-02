// Regression: Supabase fetches with redirect:"error" (or "manual") throw
// inside the deployed Cloudflare runtime — Pages Functions and Workers —
// while identical calls without a redirect option succeed. Live 2026-11-30
// evidence: a bogus-bearer POST /api/ai/captions/generate returned 503
// "Private media database could not be reached." and GET
// /api/media/campaign/covers returned 503 "Account verification is
// unavailable.", yet the same request from outside Cloudflare answers in
// under a second, and the live controls that omit the redirect option
// (reads.js authenticatedUser, the public opportunity-sources function)
// succeed from the same runtime. The one-retry logic could not help: the
// failure is deterministic, not transient. These tests pin the contract:
// no Supabase fetch may set a redirect option, and an HTTP error response
// must surface as its mapped error, never as the fetch-throw 503.
import test from "node:test";
import assert from "node:assert/strict";
import { supabase, member } from "../worker/media/privateDocuments.js";
import { ownerIdentity } from "../apps/web/functions/api/media/campaign/upload.js";
import { verifyOwnerAIConsent } from "../worker/aiConsent.js";
import { onRequestGet as listCovers } from "../apps/web/functions/api/media/campaign/covers.js";

const CANONICAL = "https://ssibsfmtodgximseeqsv.supabase.co";
const OWNER = "11111111-1111-4111-8111-111111111111";
const JWT = "header.payload.signature-0123456789abcdef";

const env = {
  SUPABASE_URL: CANONICAL,
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_mock_public",
  SUPABASE_SECRET_KEY: "sb_secret_mock_server_key",
  IFUND_CAMPAIGN_MEDIA_ENABLED: "enabled",
};

function consentRow() {
  return [{
    owner_id: OWNER,
    allow_ai_campaign_drafts: true,
    allow_ai_outreach_drafts: true,
    allow_future_internal_ai_assistance: true,
  }];
}

// Simulates the deployed Cloudflare runtime's redirect handling for a
// Supabase fetch: redirect:"error" throws on the Auth endpoint's response,
// redirect:"manual" hands the redirect back as the response, and a call
// with no redirect option reaches the HTTP layer. `respond` supplies the
// canned HTTP response for the no-redirect case.
function runtimeFetcher(respond) {
  return async (url, options = {}) => {
    if (options.redirect === "error")
      throw new TypeError("Redirects are not allowed here.");
    if (options.redirect === "manual")
      return new Response(null, { status: 302, headers: { location: "/auth/v1/user" } });
    return respond(url, options);
  };
}

function bearerRequest(path) {
  return new Request("https://interplanetaryfund.com" + path, {
    headers: { authorization: "Bearer " + JWT },
  });
}

test("private-document Supabase GET sets no redirect option and surfaces HTTP errors", async () => {
  const seen = [];
  const fetcher = runtimeFetcher(async (url, options) => {
    seen.push(options);
    return Response.json({ error: "denied" }, { status: 401 });
  });
  await assert.rejects(
    supabase(env, fetcher, "/rest/v1/ifund_profiles?id=eq." + OWNER),
    (error) => {
      assert.equal(error.status, 403);
      assert.match(error.message, /not authorized/i);
      return true;
    },
  );
  assert.equal(seen.length, 1);
  assert.equal(seen[0].redirect, undefined);
});

test("member() surfaces the Auth 403 instead of the unreachable 503", async () => {
  const fetcher = runtimeFetcher(async () => Response.json(
    { code: 403, error_code: "bad_jwt", msg: "invalid JWT" },
    { status: 403 },
  ));
  await assert.rejects(
    member(bearerRequest("/api/ai/captions/generate"), env, fetcher),
    (error) => {
      assert.equal(error.status, 403);
      assert.match(error.message, /not authorized/i);
      return true;
    },
  );
});

test("owner identity returns null on Auth failure instead of throwing", async () => {
  const seen = [];
  const fetcher = runtimeFetcher(async (url, options) => {
    seen.push(options);
    return Response.json({ code: 401, msg: "invalid JWT" }, { status: 401 });
  });
  assert.equal(await ownerIdentity(bearerRequest("/api/media/campaign/covers"), env, fetcher), null);
  assert.ok(seen.length >= 1);
  for (const options of seen) assert.equal(options.redirect, undefined);
});

test("AI consent check reads the consent row instead of failing on a redirect", async () => {
  const seen = [];
  const fetcher = runtimeFetcher(async (url, options) => {
    seen.push(options);
    return Response.json(consentRow());
  });
  const result = await verifyOwnerAIConsent(env, { uid: OWNER, jwt: JWT }, fetcher);
  assert.equal(result.allowed, true);
  assert.equal(result.status, 200);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].redirect, undefined);
});

test("covers list reaches the inventory under deployed-runtime fetch behavior", async () => {
  const seen = [];
  const stub = runtimeFetcher(async (url, options) => {
    seen.push(options);
    if (String(url).includes("/auth/v1/user"))
      return Response.json({
        id: OWNER, is_anonymous: false, email_confirmed_at: "2026-01-01T00:00:00Z",
      });
    if (String(url).includes("/rest/v1/ifund_profiles"))
      return Response.json([{ account_status: "active", account_deletion_pending: false }]);
    return Response.json([{
      object_key: "campaigns/public/22222222-2222-4222-8222-222222222222.png",
      owner_id: OWNER,
      content_type: "image/png",
      byte_count: 100,
      object_sha256: "a".repeat(64),
      created_at: "2026-11-30T00:00:00.000Z",
    }]);
  });
  const previousFetch = globalThis.fetch;
  globalThis.fetch = stub;
  try {
    const response = await listCovers({ request: bearerRequest("/api/media/campaign/covers"), env });
    assert.equal(response.status, 200);
    const payload = await response.json();
    assert.equal(payload.items.length, 1);
    assert.match(payload.items[0].url, /\/api\/media\/campaign\/file\/22222222-2222-4222-8222-222222222222\.png$/);
  } finally {
    globalThis.fetch = previousFetch;
  }
  assert.ok(seen.length >= 3);
  for (const options of seen) assert.equal(options.redirect, undefined);
});
