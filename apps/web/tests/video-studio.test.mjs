import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { onRequest } from "../functions/api/ai/videos/[[path]].js";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("video studio component drives the real job lifecycle and never fakes a result", () => {
  const component = read("../src/pages/AIVideoStudio.jsx");
  // Submit -> advance -> poll against the canonical Worker routes.
  assert.match(component, /\/api\/ai\/videos\/status/);
  assert.match(component, /\/api\/ai\/videos\/generate/);
  assert.match(component, /\/advance/);
  assert.match(component, /request_id: requestId\.current/);
  // The finished video is previewed only from the member's own library,
  // through the integrity-checked download path.
  assert.match(component, /listMyMedia/);
  assert.match(component, /downloadMyMedia/);
  // Recoverable save state is a first-class UI state, not a dead end.
  assert.match(component, /provider_completed/);
  assert.match(component, /Retry saving the finished video/);
  assert.match(component, /will not be repeated/);
  // Pilot visibility: remaining free seconds are shown, with the
  // no-paid-spillover promise stated in plain words.
  assert.match(component, /Free pilot:/);
  assert.match(component, /never switches to paid generation/);
  // Honest states: failed jobs surface the provider's reason; the shared
  // creation balance is shown like the image studio shows it.
  assert.match(component, /finished\.state === "failed"/);
  assert.match(component, /TrialCreationBalance/);
  // No provider URL is ever rendered as the member's video.
  assert.doesNotMatch(component, /provider_video_url/);
  // Unified image + video: start/end frames from the member's library
  // (IFund-generated or uploaded, provenance labelled) or a public image
  // link with an explicit rights confirmation; storyboard scenes ride
  // the same request. Library stills stay private — signed/authenticated
  // frame download, never a public URL.
  assert.match(component, /start_frame: framePayload\(startFrame, rightsConfirmed\)/);
  assert.match(component, /end_frame: framePayload\(endFrame, rightsConfirmed\)/);
  assert.match(component, /scenes: scenes\.map/);
  assert.match(component, /I confirm these linked images are mine or I have the right to animate them/);
  assert.match(component, /Library stills stay private/);
  assert.match(component, /labelled uploaded, never IFund-generated/);
  // The context doc shapes short clips for vertical feeds: 9:16 is the
  // default format, one idea per video, one clear ask.
  assert.match(component, /const \[ratio, setRatio\] = useState\(initialDraft\?\.ratio\|\|"9:16"\)/);
  assert.match(component, /One idea per video, with one clear ask/);
});

test("videos Pages Function only forwards the canonical video routes", async () => {
  const env = {}; // nothing configured: the handler must fail closed, not fake
  const status = await onRequest({
    request: new Request("https://interplanetaryfund.com/api/ai/videos/status"),
    env,
  });
  assert.equal(status.status, 200);
  assert.equal((await status.json()).videoGeneration, "not_configured");

  const generate = await onRequest({
    request: new Request("https://interplanetaryfund.com/api/ai/videos/generate", { method: "POST" }),
    env,
  });
  assert.equal(generate.status, 503);

  const foreign = await onRequest({
    request: new Request("https://interplanetaryfund.com/api/ai/videos/anything-else"),
    env,
  });
  assert.equal(foreign.status, 404);
});

test("migration for the jobs table is source-only and service-role-only", () => {
  const sql = read("../../../supabase/migrations/20261128000000_ifund_video_generation_jobs.sql");
  assert.match(sql, /SOURCE ONLY/);
  assert.match(sql, /NOT applied to production/);
  assert.match(sql, /create table if not exists public\.ifund_video_generations/);
  assert.match(sql, /revoke all on public\.ifund_video_generations from public,anon,authenticated/);
  assert.match(sql, /provider_completed/);
  assert.match(sql, /mode text not null default 'text' check\(mode in \('text','image'\)\)/);
  assert.match(sql, /rights_confirmed boolean not null default false/);
});

test("video studio component carries the concierge queue honestly", () => {
  const component = read("../src/pages/AIVideoStudio.jsx");
  // Campaign-scoped brief: the member picks one of their own campaigns
  // and its id rides the generate request.
  assert.match(component, /listOwnerCampaigns/);
  assert.match(component, /campaign_id: campaignId/);
  assert.match(component, /Campaign this video is for/);
  // Queued is a first-class state: the automated concierge checks the
  // queue about every 15 minutes and prepares the video — never an
  // instant fake completion, and never "by hand" copy. The Studio
  // names the member's place in the queue (job queue_position, with
  // the status endpoint's concierge_queue as fallback).
  assert.match(component, /awaiting_concierge/);
  assert.match(component, /automated concierge/i);
  assert.match(component, /Your video is queued with the automated concierge/);
  assert.match(component, /checks the queue about every 15 minutes/);
  assert.match(component, /Prepared for you \(automated concierge\)/);
  assert.match(component, /queue_position/);
  assert.match(component, /ahead of yours in the queue/);
  assert.match(component, /concierge_queue/);
  assert.doesNotMatch(component, /by hand|outside agent/);
  assert.doesNotMatch(component, /site AI is preparing/);
});

test("video studio requires a subject: a campaign, or a named goal or plan", () => {
  const component = read("../src/pages/AIVideoStudio.jsx");
  // The media-anchor rule on the client: with no campaign chosen, the
  // goal/plan subject fields are offered and ride the generate request;
  // the generate guard refuses a description alone for every provider.
  assert.match(component, /Goal or plan this video promotes/);
  assert.match(component, /goal_title: goalTitle/);
  assert.match(component, /Choose what this video is for/);
  assert.match(component, /never from a description alone/);
});

test("videos Pages Function forwards the concierge pickup routes to the handler", async () => {
  const env = {}; // no pickup secret configured: the handler fails closed, not 404
  const pending = await onRequest({
    request: new Request("https://interplanetaryfund.com/api/ai/videos/concierge/pending"),
    env,
  });
  assert.equal(pending.status, 503);

  const complete = await onRequest({
    request: new Request("https://interplanetaryfund.com/api/ai/videos/concierge/jobs/33333333-3333-4333-8333-333333333333/complete", { method: "POST" }),
    env,
  });
  assert.equal(complete.status, 503);

  const claim = await onRequest({
    request: new Request("https://interplanetaryfund.com/api/ai/videos/concierge/jobs/33333333-3333-4333-8333-333333333333/claim", { method: "POST" }),
    env,
  });
  assert.equal(claim.status, 503);

  const foreign = await onRequest({
    request: new Request("https://interplanetaryfund.com/api/ai/videos/concierge/anything-else"),
    env,
  });
  assert.equal(foreign.status, 404);
});

test("concierge migration is source-only, additive and service-role-only where it must be", () => {
  const sql = read("../../../supabase/migrations/20261128010000_ifund_video_concierge.sql");
  assert.match(sql, /SOURCE ONLY/);
  assert.match(sql, /NOT applied to production/);
  assert.match(sql, /add column if not exists campaign_id/);
  assert.match(sql, /add column if not exists brief/);
  assert.match(sql, /awaiting_concierge/);
  assert.match(sql, /ifund_ai_content_complete_for_owner/);
  assert.match(sql, /revoke all on function public\.ifund_ai_content_complete_for_owner\(uuid,uuid,text\)/);
  assert.match(sql, /to service_role/);
});
