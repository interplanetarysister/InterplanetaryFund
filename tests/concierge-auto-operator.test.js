// Automated concierge operator (owner direction 2026-12-20): claim
// lease, attempt cap, honest exhaustion, queue visibility, and the
// render script's pure helpers. The operator loop itself (cron +
// scripts/concierge-render.mjs work-one) is documented in
// docs/operations/VIDEO_CONCIERGE_RUNBOOK.md.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  routeVideoGeneration, CONCIERGE_CLAIM_LEASE_MS, CONCIERGE_MAX_ATTEMPTS,
  CONCIERGE_EXHAUSTED_MESSAGE,
} from "../worker/videoGeneration.js";
import {
  dimensionsForRatio, escapeDrawtext, wrapCaption, buildFilterGraph,
  pickClaimableJob, secretFromEnv, parseArgs, jobFrameRefs,
  captionMaxChars,
} from "../scripts/concierge-render.mjs";

const API = "https://interplanetaryfund.com";
const OWNER = "11111111-1111-4111-8111-111111111111";
const JWT = "header.payload.signature-0123456789abcdef";
const PROMPT = "A slow sunrise over a community garden book stall";
const GOAL = "Community garden tools library plan";
const SECRET = "concierge-test-secret-0123456789";
const CLAIM_LEASE = 45 * 60 * 1000;
const rid = (n) => "33333333-3333-4333-8333-33333333333" + n;

function mp4Bytes(size = 2048) {
  const bytes = new Uint8Array(size);
  bytes.set([0, 0, 0, 24, 102, 116, 121, 112, 105, 115, 111, 109], 0);
  return bytes;
}
function fakeBucket() {
  const store = new Map();
  return {
    store,
    async put(key, bytes, options = {}) {
      const copy = new Uint8Array(bytes);
      store.set(key, { bytes: copy, size: copy.length, etag: "etag-" + copy.length,
        httpMetadata: options.httpMetadata, customMetadata: options.customMetadata,
        uploaded: new Date() });
    },
    async head(key) {
      const object = store.get(key);
      return object ? { size: object.size, etag: object.etag,
        httpMetadata: object.httpMetadata, customMetadata: object.customMetadata,
        uploaded: object.uploaded } : null;
    },
    async get(key) {
      const object = store.get(key);
      if (!object) return null;
      return { size: object.size, etag: object.etag,
        httpMetadata: object.httpMetadata, customMetadata: object.customMetadata,
        arrayBuffer: async () => object.bytes.slice().buffer };
    },
    async delete(key) { store.delete(key); },
    async list() { return { objects: [], truncated: false }; },
  };
}

// Minimal Supabase stand-in. PATCH honors the state, attempts and lease
// (or=claimed_at...) conditions the claim's single-winner update uses.
function fakeServices() {
  const jobs = new Map();
  const media = [];
  const state = { ownerCompleteCalls: 0, reserveKinds: [] };
  const key = (owner, request) => owner + "/" + request;
  const fetcher = async (url, options = {}) => {
    if (url.endsWith("/auth/v1/user"))
      return Response.json({ id: OWNER, is_anonymous: false, email_confirmed_at: "2026-01-01T00:00:00Z" });
    if (url.includes("/rest/v1/ifund_profiles?"))
      return Response.json([{ account_status: "active", account_deletion_pending: false }]);
    if (url.includes("/rest/v1/ifund_ai_permission_preferences?"))
      return Response.json([{ owner_id: OWNER, allow_ai_campaign_drafts: true,
        allow_ai_outreach_drafts: true, allow_future_internal_ai_assistance: true }]);
    if (url.endsWith("/rpc/ifund_ai_content_reserve")) {
      state.reserveKinds.push(JSON.parse(options.body).p_kind);
      return Response.json({ allowed: true, state: "reserved", remaining: 14 });
    }
    if (url.endsWith("/rpc/ifund_ai_content_complete_for_owner")) {
      state.ownerCompleteCalls++;
      return Response.json(true);
    }
    if (url.includes("/rest/v1/ifund_video_generations")) {
      const parsed = new URL(url);
      if (options.method !== "POST" && options.method !== "PATCH" &&
          !parsed.searchParams.get("owner_id")) {
        const requestId = parsed.searchParams.get("request_id")?.slice(3);
        if (requestId) {
          const job = [...jobs.values()].find((row) => row.request_id === requestId);
          return Response.json(job ? [job] : []);
        }
        const provider = parsed.searchParams.get("provider")?.slice(3);
        const wanted = parsed.searchParams.get("state")?.slice(3);
        return Response.json([...jobs.values()].filter((row) =>
          row.provider === provider && row.state === wanted));
      }
      const owner = parsed.searchParams.get("owner_id")?.slice(3);
      const requestId = parsed.searchParams.get("request_id")?.slice(3);
      if (options.method === "POST") {
        const row = JSON.parse(options.body);
        jobs.set(key(row.owner_id, row.request_id), {
          provider_job_id: null, provider_video_url: null, media_id: null,
          error: null, claimed_at: null, attempts: 0, operator_note: null, ...row,
        });
        return Response.json([jobs.get(key(row.owner_id, row.request_id))]);
      }
      const job = jobs.get(key(owner, requestId));
      if (options.method === "PATCH") {
        if (!job) return Response.json([]);
        const stateFilter = parsed.searchParams.get("state")?.slice(3);
        if (stateFilter && job.state !== stateFilter) return Response.json([]);
        const attemptsFilter = parsed.searchParams.get("attempts")?.slice(3);
        if (attemptsFilter && job.attempts !== Number(attemptsFilter))
          return Response.json([]);
        const or = parsed.searchParams.get("or") || "";
        if (or.includes("claimed_at")) {
          const lt = /claimed_at\.lt\.([^,)]+)/.exec(or)?.[1];
          const leaseFree = job.claimed_at === null ||
            (lt && Date.parse(job.claimed_at) < Date.parse(decodeURIComponent(lt)));
          if (!leaseFree) return Response.json([]);
        }
        Object.assign(job, JSON.parse(options.body));
        return Response.json([job]);
      }
      return Response.json(job ? [job] : []);
    }
    if (url.includes("/rest/v1/ifund_member_media")) {
      if (options.method === "POST") {
        const row = JSON.parse(options.body);
        media.push(row);
        return Response.json([{ id: row.id, owner_id: row.owner_id, object_sha256: row.object_sha256 }]);
      }
      return Response.json([]);
    }
    throw Error("Unexpected external network call: " + url);
  };
  return { fetcher, jobs, media, state };
}

function conciergeEnv(bucket) {
  return {
    IFUND_VIDEO_AI_ENABLED: "enabled",
    IFUND_VIDEO_PROVIDER: "executive-concierge",
    CONCIERGE_PICKUP_SECRET: SECRET,
    SUPABASE_URL: "https://ssibsfmtodgximseeqsv.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_mock_public",
    SUPABASE_SECRET_KEY: "sb_secret_mock_service",
    IFUND_CAMPAIGN_MEDIA_ENABLED: "enabled",
    IFUND_CAMPAIGN_MEDIA: bucket,
  };
}

const generate = (env, service, n = 1) => routeVideoGeneration(new Request(
  API + "/api/ai/videos/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + JWT },
    body: JSON.stringify({ prompt: PROMPT, request_id: rid(n), goal_title: GOAL }),
  }), env, service.fetcher);
const concierge = (env, service, path, { method = "POST", body, secret = SECRET } = {}) =>
  routeVideoGeneration(new Request(API + path, {
    method,
    headers: { "x-concierge-secret": secret,
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  }), env, service.fetcher);
const claim = (env, service, n = 1, body = {}) =>
  concierge(env, service, "/api/ai/videos/concierge/jobs/" + rid(n) + "/claim", { body });
const stored = (service, n = 1) => service.jobs.get(OWNER + "/" + rid(n));

test("claim leases a queued job, counts the attempt, and refuses a second live claim", async () => {
  const service = fakeServices();
  const env = conciergeEnv(fakeBucket());
  await generate(env, service);

  const claimed = await claim(env, service);
  assert.equal(claimed.status, 200);
  const { job } = await claimed.json();
  assert.equal(job.request_id, rid(1));
  assert.equal(job.attempts, 1);
  assert.ok(job.claimed_at);
  assert.ok(job.claim_expires_at > job.claimed_at);
  assert.equal(typeof job.age_seconds, "number");
  assert.match(job.brief, /personal goal or plan/);
  assert.equal(stored(service).attempts, 1);
  assert.equal(stored(service).state, "awaiting_concierge");

  const second = await claim(env, service);
  assert.equal(second.status, 409);
  const refused = await second.json();
  assert.equal(refused.claimed_at, job.claimed_at);
  assert.match(refused.error, /already claimed/);
  assert.equal(stored(service).attempts, 1);

  // Force is the operator's explicit override (previous runner known gone).
  const forced = await claim(env, service, 1, { force: true });
  assert.equal(forced.status, 200);
  assert.equal((await forced.json()).job.attempts, 2);
});

test("an expired lease is claimable again without force", async () => {
  const service = fakeServices();
  const env = conciergeEnv(fakeBucket());
  await generate(env, service);
  await claim(env, service);
  stored(service).claimed_at =
    new Date(Date.now() - CONCIERGE_CLAIM_LEASE_MS - 60000).toISOString();
  const reclaimed = await claim(env, service);
  assert.equal(reclaimed.status, 200);
  assert.equal((await reclaimed.json()).job.attempts, 2);
});

test("release gives the lease back for a prompt retry; the attempt stays counted", async () => {
  const service = fakeServices();
  const env = conciergeEnv(fakeBucket());
  await generate(env, service);
  await claim(env, service);
  const released = await concierge(env, service,
    "/api/ai/videos/concierge/jobs/" + rid(1) + "/release",
    { body: { note: "ffmpeg exited 1 on still 2" } });
  assert.equal(released.status, 200);
  assert.equal((await released.json()).job.claimed_at, null);
  assert.equal(stored(service).attempts, 1);
  assert.equal(stored(service).operator_note, "ffmpeg exited 1 on still 2");
  const again = await claim(env, service);
  assert.equal(again.status, 200);
  assert.equal((await again.json()).job.attempts, 2);
});

test("the claim past the attempt cap fails the job honestly and never completes allowance", async () => {
  const service = fakeServices();
  const env = conciergeEnv(fakeBucket());
  await generate(env, service);
  stored(service).attempts = CONCIERGE_MAX_ATTEMPTS;
  const result = await claim(env, service);
  assert.equal(result.status, 200);
  const body = await result.json();
  assert.equal(body.exhausted, true);
  assert.equal(body.job.state, "failed");
  assert.equal(body.job.error, CONCIERGE_EXHAUSTED_MESSAGE);
  assert.equal(body.job.claimed_at, null);
  assert.equal(stored(service).state, "failed");
  assert.equal(service.state.ownerCompleteCalls, 0);
  assert.equal(service.media.length, 0);
  // A failed job cannot be claimed again.
  assert.equal((await claim(env, service)).status, 409);
});

test("complete clears the lease and completes allowance exactly once", async () => {
  const service = fakeServices();
  const env = conciergeEnv(fakeBucket());
  await generate(env, service);
  await claim(env, service);
  const completed = await routeVideoGeneration(new Request(
    API + "/api/ai/videos/concierge/jobs/" + rid(1) + "/complete", {
      method: "POST",
      headers: { "Content-Type": "video/mp4", "x-concierge-secret": SECRET },
      body: mp4Bytes(),
    }), env, service.fetcher);
  assert.equal(completed.status, 200);
  const { job } = await completed.json();
  assert.equal(job.state, "completed");
  assert.equal(job.claimed_at, null);
  assert.equal(job.attempts, 1);
  assert.equal(stored(service).claimed_at, null);
  assert.equal(service.state.ownerCompleteCalls, 1);
  assert.equal((await claim(env, service)).status, 409);
});

test("fail clears the lease and keeps the operator note out of the view", async () => {
  const service = fakeServices();
  const env = conciergeEnv(fakeBucket());
  await generate(env, service);
  await claim(env, service);
  const failed = await concierge(env, service,
    "/api/ai/videos/concierge/jobs/" + rid(1) + "/fail",
    { body: { reason: "The brief could not be rendered.", note: "still download 404" } });
  assert.equal(failed.status, 200);
  const { job } = await failed.json();
  assert.equal(job.state, "failed");
  assert.equal(job.claimed_at, null);
  assert.equal(job.operator_note, undefined);
  assert.equal(stored(service).operator_note, "still download 404");
  assert.equal(service.state.ownerCompleteCalls, 0);
});

test("claim and release fail closed: wrong secret 401, unset secret 503, unknown job 404", async () => {
  const service = fakeServices();
  const env = conciergeEnv(fakeBucket());
  await generate(env, service);
  const wrong = await concierge(env, service,
    "/api/ai/videos/concierge/jobs/" + rid(1) + "/claim",
    { body: {}, secret: "concierge-test-secret-9999999999" });
  assert.equal(wrong.status, 401);
  const unconfigured = { ...env, CONCIERGE_PICKUP_SECRET: undefined };
  assert.equal((await claim(unconfigured, service)).status, 503);
  assert.equal((await claim(env, service, 9)).status, 404);
  assert.equal(stored(service).attempts, 0);
  assert.equal(stored(service).claimed_at, null);
});

test("pending, status and the member poll expose lease, age and queue position", async () => {
  const service = fakeServices();
  const env = conciergeEnv(fakeBucket());
  await generate(env, service, 1);
  await generate(env, service, 2);
  stored(service, 1).created_at = new Date(Date.now() - 600000).toISOString();
  await claim(env, service, 1);

  const pending = await concierge(env, service, "/api/ai/videos/concierge/pending",
    { method: "GET" });
  const { jobs } = await pending.json();
  assert.equal(jobs.length, 2);
  assert.equal(jobs[0].attempts, 1);
  assert.ok(jobs[0].claimed_at);
  assert.ok(jobs[0].age_seconds >= 600, JSON.stringify(jobs.map(j=>[j.request_id,j.created_at,j.age_seconds])));
  assert.equal(jobs[1].attempts, 0);
  assert.equal(jobs[1].claimed_at, null);

  const status = await routeVideoGeneration(
    new Request(API + "/api/ai/videos/status"), env, service.fetcher);
  const queue = (await status.json()).concierge_queue;
  assert.equal(queue.pending, 2);
  assert.equal(queue.limit, 20);
  assert.equal(queue.claimed, 1);
  assert.ok(queue.oldest_pending_age_seconds >= 600);

  const polled = await routeVideoGeneration(new Request(
    API + "/api/ai/videos/jobs/" + rid(2),
    { headers: { Authorization: "Bearer " + JWT } }), env, service.fetcher);
  const memberJob = (await polled.json()).job;
  assert.equal(memberJob.queue_position, 2);
  assert.equal(memberJob.queue_pending, 2);
  assert.equal(memberJob.claimed_at, null);
  assert.equal(memberJob.attempts, 0);
  assert.equal(memberJob.brief, undefined);
  assert.equal(memberJob.operator_note, undefined);
});

test("migration adds the lease columns and queue index additively, RLS untouched", () => {
  const sql = readFileSync(new URL(
    "../supabase/migrations/20261220040000_ifund_concierge_auto_operator.sql",
    import.meta.url), "utf8");
  assert.match(sql, /add column if not exists claimed_at timestamptz/);
  assert.match(sql, /add column if not exists attempts integer not null default 0/);
  assert.match(sql, /add column if not exists operator_note text/);
  assert.match(sql, /create index if not exists ifund_video_generations_concierge_claim/);
  assert.match(sql, /where provider = 'executive-concierge' and state = 'awaiting_concierge'/);
  const statements = sql.split("\n").filter((line) => !line.trim().startsWith("--")).join("\n");
  assert.doesNotMatch(statements, /row level security|revoke|grant|drop table|delete from/i);
});

// --- Render script pure helpers --------------------------------------------

test("dimensions cap at 720p and map every ratio to even pixels", () => {
  assert.deepEqual(dimensionsForRatio("9:16", "720P"), { width: 720, height: 1280 });
  assert.deepEqual(dimensionsForRatio("16:9", "720P"), { width: 1280, height: 720 });
  assert.deepEqual(dimensionsForRatio("1:1", "720P"), { width: 720, height: 720 });
  assert.deepEqual(dimensionsForRatio("4:3", "720P"), { width: 960, height: 720 });
  assert.deepEqual(dimensionsForRatio("3:4", "720P"), { width: 540, height: 720 });
  assert.deepEqual(dimensionsForRatio("adaptive", "480P"), { width: 480, height: 854 });
  // A 1080P job still renders at the 720p cap.
  assert.deepEqual(dimensionsForRatio("9:16", "1080P"), { width: 720, height: 1280 });
  for (const ratio of ["16:9", "9:16", "1:1", "4:3", "3:4", "adaptive"])
    for (const res of ["480P", "720P", "1080P"]) {
      const { width, height } = dimensionsForRatio(ratio, res);
      assert.equal(width % 2, 0, ratio + " " + res + " width");
      assert.equal(height % 2, 0, ratio + " " + res + " height");
    }
});

test("caption escaping and wrapping keep punctuation and fit the frame", () => {
  assert.equal(escapeDrawtext("It's 100%: go"), "It'\\''s 100\\%\\: go");
  assert.equal(escapeDrawtext("a\\b"), "a\\\\b");
  assert.equal(wrapCaption("one two three four five", 7), "one two\nthree\nfour");
  const wrapped = wrapCaption("word ".repeat(30).trim(), captionMaxChars(720, 1280));
  for (const line of wrapped.split("\n"))
    assert.ok(line.length <= captionMaxChars(720, 1280), line);
  assert.equal(wrapCaption(""), "");
});

test("filter graph: Ken Burns per still, xfade joins, timed caption textfiles", () => {
  const { filter, duration } = buildFilterGraph({
    stillCount: 3, width: 720, height: 1280, durationSeconds: 6,
    captionFiles: ["/tmp/c1.txt", "/tmp/c2.txt"],
    fontFile: "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
  });
  assert.equal(duration, 6);
  assert.equal(filter.match(/zoompan=/g).length, 3);
  assert.equal(filter.match(/xfade=transition=fade/g).length, 2);
  assert.match(filter, /drawtext=fontfile='[^']*DejaVuSans-Bold\.ttf':textfile='\/tmp\/c1\.txt':expansion=none/);
  assert.match(filter, /enable='between\(t,0\.000,3\.000\)'/);
  assert.match(filter, /enable='between\(t,3\.000,6\.000\)'/);
  assert.match(filter, /\[vout\]$/);
  // Raw caption words never ride the filtergraph.
  assert.doesNotMatch(filter, /text='/);

  const single = buildFilterGraph({
    stillCount: 1, width: 1280, height: 720, durationSeconds: 5,
  });
  assert.doesNotMatch(single.filter, /xfade/);
  assert.match(single.filter, /null\[vout\]$/);
  assert.throws(() => buildFilterGraph({
    stillCount: 0, width: 720, height: 1280, durationSeconds: 5,
  }), /at least one still/);
});

test("pickClaimableJob skips live leases and takes the oldest free job", () => {
  const now = Date.now();
  const fresh = { request_id: "a", claimed_at: new Date(now - 60000).toISOString() };
  const expired = { request_id: "b", claimed_at: new Date(now - CLAIM_LEASE).toISOString() };
  const free = { request_id: "c", claimed_at: null };
  assert.equal(pickClaimableJob([fresh, expired, free], now).request_id, "b");
  assert.equal(pickClaimableJob([fresh], now), null);
  assert.equal(pickClaimableJob([], now), null);
});

test("secret comes from env or the secret file, never invented", () => {
  assert.equal(secretFromEnv({ CONCIERGE_PICKUP_SECRET: " abc " }), "abc");
  assert.equal(secretFromEnv(
    { CONCIERGE_PICKUP_SECRET_FILE: "/run/secrets/concierge" },
    (path) => path === "/run/secrets/concierge" ? " file-secret \n" : ""), "file-secret");
  assert.equal(secretFromEnv({ CONCIERGE_PICKUP_SECRET_FILE: "/missing" },
    () => { throw new Error("nope"); }), "");
  assert.equal(secretFromEnv({}), "");
});

test("render CLI argument parsing is strict", () => {
  const work = parseArgs(["work-one", "--stills-dir", "stills", "--fail-on-error"]);
  assert.equal(work.command, "work-one");
  assert.equal(work.stillsDir, "stills");
  assert.equal(work.failOnError, true);
  assert.equal(parseArgs(["claim-next", "--force"]).force, true);
  assert.throws(() => parseArgs(["render", "--job", "job.json"]), /--out/);
  assert.throws(() => parseArgs(["work-one", "--bogus"]), /Unknown option/);
  assert.throws(() => parseArgs(["dance"]), /Usage/);
});

test("job frames ride in story order: scenes first, else start then end", () => {
  const start = { source: "library", download_path: "/frames/start" };
  const end = { source: "library", download_path: "/frames/end" };
  const scene = { source: "url", url: "https://images.example.org/a.jpg" };
  assert.deepEqual(jobFrameRefs({ start_frame: start, end_frame: end, scenes: [] }),
    [start, end]);
  assert.deepEqual(jobFrameRefs({
    start_frame: start, end_frame: end,
    scenes: [{ prompt: "a", frame: scene }, { prompt: "b", frame: null }],
  }), [scene]);
  assert.deepEqual(jobFrameRefs({ scenes: [] }), []);
});

test("concierge completion inventory reads service-role when no member JWT", async () => {
  // Regression 2026-12-20 live: complete returned 403 "not authorized
  // for this media" because memberRows used member RLS with no JWT.
  const { storeMemberMediaBytes } = await import("../worker/media/memberMedia.js");
  const seen = [];
  const env = {
    SUPABASE_URL: "https://ssibsfmtodgximseeqsv.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
    SUPABASE_SECRET_KEY: "sb_secret_test",
  };
  const fetcher = async (url, options = {}) => {
    seen.push({ url, headers: options.headers || {}, method: options.method || "GET" });
    if (url.includes("ifund_current_user_is_verified_admin"))
      return Response.json(false);
    if (options.method === "POST" && url.includes("ifund_member_media")) {
      const body = JSON.parse(options.body);
      return Response.json([{ id: body.id, owner_id: body.owner_id, object_sha256: body.object_sha256 }]);
    }
    return Response.json([]);
  };
  const stored = await storeMemberMediaBytes(env, fetcher, fakeBucket(),
    { id: OWNER }, { bytes: mp4Bytes(), type: "video/mp4",
      name: "AI-generated video.mp4", provenance: "concierge-video" });
  assert.ok(stored.id);
  const inventory = seen.find((r) => r.method === "GET" && r.url.includes("ifund_member_media"));
  assert.equal(inventory.headers.apikey, "sb_secret_test");
});
