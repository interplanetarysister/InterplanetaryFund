// Regression: single-attempt Supabase reads turned a dropped connection
// into a hard 503 ("Account verification is unavailable." / "Private media
// database could not be reached.") for the Media Studio Library and for
// the caption generate chain (member + AI-consent checks). A fetch throw
// or timeout is retried once after a short bounded delay; an HTTP error
// response is never retried, and writes are never retried.
import test from "node:test";
import assert from "node:assert/strict";
import { supabase } from "../worker/media/privateDocuments.js";
import { ownerIdentity } from "../apps/web/functions/api/media/campaign/upload.js";
import { verifyOwnerAIConsent } from "../worker/aiConsent.js";

const CANONICAL = "https://ssibsfmtodgximseeqsv.supabase.co";
const OWNER = "11111111-1111-4111-8111-111111111111";
const JWT = "header.payload.signature-0123456789abcdef";

const env = {
  SUPABASE_URL: CANONICAL,
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_mock_public",
};

function consentRow() {
  return [{
    owner_id: OWNER,
    allow_ai_campaign_drafts: true,
    allow_ai_outreach_drafts: true,
    allow_future_internal_ai_assistance: true,
  }];
}

test("private-document Supabase GET retries once after a dropped connection", async () => {
  let calls = 0;
  const fetcher = async () => {
    calls++;
    if (calls === 1) throw new Error("connection reset");
    return Response.json([{ id: OWNER }]);
  };
  const rows = await supabase(env, fetcher, "/rest/v1/ifund_profiles?id=eq." + OWNER);
  assert.deepEqual(rows, [{ id: OWNER }]);
  assert.equal(calls, 2);
});

test("private-document Supabase GET still fails closed after two dropped connections", async () => {
  let calls = 0;
  const fetcher = async () => {
    calls++;
    throw new Error("connection reset");
  };
  await assert.rejects(
    supabase(env, fetcher, "/rest/v1/ifund_profiles?id=eq." + OWNER),
    (error) => {
      assert.equal(error.status, 503);
      assert.match(error.message, /could not be reached/i);
      return true;
    },
  );
  assert.equal(calls, 2);
});

test("private-document Supabase writes are never retried", async () => {
  let calls = 0;
  const fetcher = async () => {
    calls++;
    throw new Error("connection reset");
  };
  await assert.rejects(
    supabase(env, fetcher, "/rest/v1/ifund_campaign_documents", {
      method: "POST",
      body: { id: OWNER },
    }),
    (error) => {
      assert.equal(error.status, 503);
      return true;
    },
  );
  assert.equal(calls, 1);
});

test("private-document Supabase HTTP errors are never retried", async () => {
  let calls = 0;
  const fetcher = async () => {
    calls++;
    return Response.json({ error: "denied" }, { status: 401 });
  };
  await assert.rejects(
    supabase(env, fetcher, "/rest/v1/ifund_profiles?id=eq." + OWNER),
    (error) => {
      assert.equal(error.status, 403);
      return true;
    },
  );
  assert.equal(calls, 1);
});

test("owner identity verification retries a dropped user lookup once", async () => {
  let calls = 0;
  const fetcher = async (url) => {
    calls++;
    if (url.endsWith("/auth/v1/user") && calls === 1)
      throw new Error("connection reset");
    if (url.endsWith("/auth/v1/user"))
      return Response.json({
        id: OWNER,
        is_anonymous: false,
        email_confirmed_at: "2026-01-01T00:00:00Z",
      });
    return Response.json([{ account_status: "active", account_deletion_pending: false }]);
  };
  const request = new Request("https://interplanetaryfund.com/api/media/campaign/covers", {
    headers: { authorization: "Bearer " + JWT },
  });
  assert.equal(await ownerIdentity(request, env, fetcher), OWNER);
  assert.equal(calls, 3);
});

test("owner identity verification still throws after two dropped lookups", async () => {
  const fetcher = async () => {
    throw new Error("connection reset");
  };
  const request = new Request("https://interplanetaryfund.com/api/media/campaign/covers", {
    headers: { authorization: "Bearer " + JWT },
  });
  await assert.rejects(ownerIdentity(request, env, fetcher));
});

test("AI consent check retries a dropped read once", async () => {
  let calls = 0;
  const fetcher = async () => {
    calls++;
    if (calls === 1) throw new Error("connection reset");
    return Response.json(consentRow());
  };
  const result = await verifyOwnerAIConsent(env, { uid: OWNER, jwt: JWT }, fetcher);
  assert.equal(result.allowed, true);
  assert.equal(result.status, 200);
  assert.equal(calls, 2);
});

test("AI consent check still fails closed after two dropped reads", async () => {
  let calls = 0;
  const fetcher = async () => {
    calls++;
    throw new Error("connection reset");
  };
  const result = await verifyOwnerAIConsent(env, { uid: OWNER, jwt: JWT }, fetcher);
  assert.equal(result.allowed, false);
  assert.equal(result.status, 503);
  assert.equal(calls, 2);
});
