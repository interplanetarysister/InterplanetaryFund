// Concierge pickup client: drives the real pickup endpoints against a
// local stub of the IFund API and asserts the client sends the secret
// header, the right bodies and content types, and never prints the
// secret. The stub mirrors the Worker contract: pending lists queued
// jobs with briefs, complete stores bytes and completes the job, fail
// records the reason; a missing or wrong secret is 401.
import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const run = promisify(execFile);
const SCRIPT = fileURLToPath(new URL("../scripts/concierge-pickup.mjs", import.meta.url));
const SECRET = "concierge-pickup-test-secret-0123456789";
const REQUEST_ID = "33333333-3333-4333-8333-333333333333";
const JOBS = [
  {
    request_id: REQUEST_ID, campaign_id: "44444444-4444-4444-8444-444444444444",
    brief: "Original short promotional video for a personal fundraiser campaign on Interplanetary Fund.\n\nCampaign: Community Garden Book Stall",
    prompt: "A slow sunrise over a community garden book stall",
    mode: "text", image_url: null, resolution: "480P", ratio: "9:16",
    duration_seconds: 5, created_at: "2026-11-30T18:00:00.000Z",
  },
];

function stubServer() {
  const seen = { pending: 0, complete: [], fail: [] };
  const server = createServer((request, response) => {
    const chunks = [];
    request.on("data", (chunk) => chunks.push(chunk));
    request.on("end", () => {
      const body = Buffer.concat(chunks);
      if (request.headers["x-concierge-secret"] !== SECRET) {
        response.writeHead(401, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ error: "Concierge pickup is not authorized." }));
        return;
      }
      if (request.method === "GET" && request.url === "/api/ai/videos/concierge/pending") {
        seen.pending += 1;
        response.writeHead(200, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ jobs: JOBS }));
        return;
      }
      if (request.method === "POST" &&
          request.url === "/api/ai/videos/concierge/jobs/" + REQUEST_ID + "/complete") {
        seen.complete.push({ contentType: request.headers["content-type"], size: body.length });
        response.writeHead(200, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ job: { request_id: REQUEST_ID, state: "completed", media_id: "media-1" } }));
        return;
      }
      if (request.method === "POST" &&
          request.url === "/api/ai/videos/concierge/jobs/" + REQUEST_ID + "/fail") {
        const parsed = JSON.parse(body.toString("utf8"));
        seen.fail.push(parsed);
        response.writeHead(200, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ job: { request_id: REQUEST_ID, state: "failed", error: parsed.reason } }));
        return;
      }
      response.writeHead(404, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ error: "Not found." }));
    });
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({ server, seen, base: "http://127.0.0.1:" + port });
    });
  });
}

async function runClient(args, env) {
  try {
    const { stdout, stderr } = await run(process.execPath, [SCRIPT, ...args], {
      env: { ...process.env, ...env },
    });
    return { code: 0, stdout, stderr };
  } catch (error) {
    return { code: error.code, stdout: error.stdout || "", stderr: error.stderr || "" };
  }
}

function mp4File() {
  const dir = mkdtempSync(join(tmpdir(), "concierge-pickup-"));
  const file = join(dir, "clip.mp4");
  const bytes = new Uint8Array(2048);
  bytes.set([0, 0, 0, 24, 102, 116, 121, 112, 105, 115, 111, 109], 0);
  writeFileSync(file, bytes);
  return file;
}

test("pickup pending lists queued jobs with briefs using the secret header", async () => {
  const { server, seen, base } = await stubServer();
  try {
    const result = await runClient(["pending"], {
      CONCIERGE_PICKUP_SECRET: SECRET, CONCIERGE_API_BASE: base,
    });
    assert.equal(result.code, 0, result.stderr);
    assert.equal(seen.pending, 1);
    assert.match(result.stdout, new RegExp(REQUEST_ID));
    assert.match(result.stdout, /Community Garden Book Stall/);
    assert.match(result.stdout, /480P/);
    assert.ok(!result.stdout.includes(SECRET));
  } finally {
    server.close();
  }
});

test("pickup complete uploads video bytes with the video content type", async () => {
  const { server, seen, base } = await stubServer();
  try {
    const file = mp4File();
    const result = await runClient(["complete", REQUEST_ID, file], {
      CONCIERGE_PICKUP_SECRET: SECRET, CONCIERGE_API_BASE: base,
    });
    assert.equal(result.code, 0, result.stderr);
    assert.equal(seen.complete.length, 1);
    assert.equal(seen.complete[0].contentType, "video/mp4");
    assert.equal(seen.complete[0].size, 2048);
    assert.match(result.stdout, /completed/);
    assert.match(result.stdout, /media-1/);
    assert.ok(!result.stdout.includes(SECRET));
  } finally {
    server.close();
  }
});

test("pickup fail posts the reason and reports the failed job", async () => {
  const { server, seen, base } = await stubServer();
  try {
    const result = await runClient(["fail", REQUEST_ID, "Flow refused the subject."], {
      CONCIERGE_PICKUP_SECRET: SECRET, CONCIERGE_API_BASE: base,
    });
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(seen.fail, [{ reason: "Flow refused the subject." }]);
    assert.match(result.stdout, /failed/);
    assert.ok(!result.stdout.includes(SECRET));
  } finally {
    server.close();
  }
});

test("pickup refuses a wrong secret and a missing secret without printing it", async () => {
  const { server, base } = await stubServer();
  try {
    const wrong = await runClient(["pending"], {
      CONCIERGE_PICKUP_SECRET: "concierge-pickup-test-secret-9999999999",
      CONCIERGE_API_BASE: base,
    });
    assert.equal(wrong.code, 1);
    assert.match(wrong.stderr, /not authorized/);
    assert.doesNotMatch(wrong.stderr, /9999999999/);

    const missing = await runClient(["pending"], {
      CONCIERGE_PICKUP_SECRET: "", CONCIERGE_API_BASE: base,
    });
    assert.equal(missing.code, 2);
    assert.match(missing.stderr, /CONCIERGE_PICKUP_SECRET is missing/);
  } finally {
    server.close();
  }
});

test("pickup rejects a non-video file and an unknown command", async () => {
  const { server, base } = await stubServer();
  try {
    const dir = mkdtempSync(join(tmpdir(), "concierge-pickup-"));
    const textFile = join(dir, "notes.txt");
    writeFileSync(textFile, "not a video");
    const badFile = await runClient(["complete", REQUEST_ID, textFile], {
      CONCIERGE_PICKUP_SECRET: SECRET, CONCIERGE_API_BASE: base,
    });
    assert.equal(badFile.code, 2);
    assert.match(badFile.stderr, /MP4 or WebM/);

    const badCommand = await runClient(["dance"], {
      CONCIERGE_PICKUP_SECRET: SECRET, CONCIERGE_API_BASE: base,
    });
    assert.equal(badCommand.code, 2);
    assert.match(badCommand.stderr, /Unknown or malformed command/);
  } finally {
    server.close();
  }
});
