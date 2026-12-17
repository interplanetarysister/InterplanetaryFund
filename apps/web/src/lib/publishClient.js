// Single HTTP surface for the publish API (/api/publish/*). Agent components
// are pinned to advisory-only behaviour (no raw fetch in their own files), so
// both the manual composer and the editorial review queue call publish through
// these helpers. Every call here is made only after the member presses a
// post button. Premium agent auto-posting is a server-side path on draft
// submit (worker/publish.js); there is no unattended or timed posting
// path in the browser.
import { authClient } from "@/api/auth";

async function sessionToken() {
  const { data, error } = await authClient().auth.getSession();
  if (error || !data?.session?.access_token) throw new Error("Sign in again, then return here to post.");
  return data.session.access_token;
}

async function publishJson(path, options = {}) {
  const token = await sessionToken();
  const result = await fetch(path, {
    ...options,
    headers: { Authorization: "Bearer " + token, ...(options.headers || {}) },
  });
  const payload = await result.json().catch(() => ({}));
  if (!result.ok) throw new Error(payload.error || "The publish service could not be reached.");
  return payload;
}

export async function fetchPublishReadiness() {
  return publishJson("/api/publish/readiness");
}

export async function listPublishTargets(provider) {
  const payload = await publishJson("/api/publish/" + provider + "/targets");
  const list = Array.isArray(payload.targets) ? payload.targets : [];
  return list;
}

export async function publishPost({ provider, target_id, text, link = null, campaign_id = null, draft_id = null }) {
  return publishJson("/api/publish", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      operation_id: crypto.randomUUID(),
      provider,
      target_id,
      text,
      link: link || null,
      campaign_id: campaign_id || null,
      draft_id: draft_id || null,
    }),
  });
}

export async function schedulePost({ provider, target_id, text, link = null, campaign_id = null, scheduled_at }) {
  return publishJson("/api/publish/drafts", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ operation_id: crypto.randomUUID(), provider, target_id,
      text, link: link || null, campaign_id, scheduled_at, auto: true }),
  });
}
export async function listScheduledPosts() {
  const payload = await publishJson("/api/publish/scheduled");
  return Array.isArray(payload.scheduled) ? payload.scheduled : [];
}
export async function cancelScheduledPost(id) {
  return publishJson("/api/publish/scheduled/cancel", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id }),
  });
}
export async function dispatchDueScheduledPosts() {
  return publishJson("/api/publish/scheduled/dispatch", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
  });
}
