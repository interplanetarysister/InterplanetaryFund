import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const composer = readFileSync(
  new URL("../src/components/connections/PublishComposer.jsx", import.meta.url), "utf8");
// The Connections surface is a shell over the shared hook + detail panel
// (also used by onboarding); read all three so assertions follow the code.
const connections = readFileSync(
  new URL("../src/pages/Connections.jsx", import.meta.url), "utf8")
  + readFileSync(new URL("../src/components/connections/ConnectionDetailPanel.jsx", import.meta.url), "utf8");
const queue = readFileSync(
  new URL("../src/components/agents/EditorialAgentQueue.jsx", import.meta.url), "utf8");
const publishWorker = readFileSync(
  new URL("../../../worker/publish.js", import.meta.url), "utf8");
const publishClient = readFileSync(
  new URL("../src/lib/publishClient.js", import.meta.url), "utf8");

test("the composer posts only when the member presses Post now", () => {
  assert.match(composer, /import \{ fetchPublishReadiness, listPublishTargets, publishPost \} from "@\/lib\/publishClient";/);
  assert.match(composer, /const payload = await publishPost\(\{/);
  assert.match(composer, /provider,\s*target_id: targetId,/);
  assert.match(composer, /text: text\.trim\(\),/);
  assert.match(composer, /Post now/);
  assert.match(composer, /nothing is posted until you press Post now/i);
  assert.match(composer, /This publishes to the Page you chose/);
  // Auto-posting is server-side Premium; the composer only reports status.
  assert.match(composer, /Agent auto-posting:/);
  assert.match(composer, /Premium feature for paid subscribers/);
  assert.doesNotMatch(composer, /scheduled_at|setInterval/i);
  assert.doesNotMatch(composer, /fetch\(/);
});

test("the publish client is the single HTTP surface for the publish API", () => {
  assert.match(publishClient, /const result = await fetch\(path, \{/);
  assert.match(publishClient, /publishJson\("\/api\/publish\/readiness"\)/);
  assert.match(publishClient, /publishJson\("\/api\/publish\/" \+ provider \+ "\/targets"\)/);
  assert.match(publishClient, /publishJson\("\/api\/publish", \{\s*method: "POST"/);
  assert.match(publishClient, /operation_id: crypto\.randomUUID\(\)/);
  assert.match(publishClient, /authClient\(\)\.auth\.getSession\(\)/);
  assert.match(publishClient, /export async function fetchPublishReadiness/);
  assert.match(publishClient, /export async function listPublishTargets/);
  assert.match(publishClient, /export async function publishPost/);
  assert.doesNotMatch(publishClient, /scheduled_at|setInterval/i);
});

test("the composer checks readiness and lists only eligible posting targets", () => {
  assert.match(composer, /await fetchPublishReadiness\(\)/);
  assert.match(composer, /await listPublishTargets\(provider\)/);
  assert.match(composer, /Choose the Page to post to/);
  assert.match(composer, /No Pages with posting access were found/);
  assert.match(composer, /Facebook Pages posting isn&apos;t live yet/);
  assert.match(composer, /Meta app review/);
});

test("the composer never presents a saved public link as a connection", () => {
  assert.match(composer, /Saved public page links do not count as a connection for posting/);
  assert.match(composer, /No connected platform can post yet/);
  assert.match(composer, /ifund_my_publish_receipts/);
  assert.match(composer, /View the post/);
  assert.match(composer, /View post/);
});

test("the composer validates its own input and reports provider failures", () => {
  assert.match(composer, /maxLength=\{MAX_TEXT\}/);
  assert.match(composer, /\/ \{MAX_TEXT\} characters/);
  assert.match(composer, /disabled=\{Boolean\(busy\) \|\| !targetId \|\| !text\.trim\(\)\}/);
  assert.match(composer, /role="alert"/);
  assert.match(composer, /role="status"/);
  assert.match(composer, /type="url"/);
});

test("Connections mounts the composer with its connected accounts", () => {
  assert.match(connections, /import PublishComposer from "@\/components\/connections\/PublishComposer";/);
  assert.match(connections, /<PublishComposer connected=\{connected\} providerReady=\{providerReady\} campaigns=\{campaigns\} user=\{user\}\/>/);
});

test("the review queue posts a queued draft only on the member's press", () => {
  assert.match(queue, /post_draft/);
  assert.match(queue, /Post draft/);
  assert.match(queue, /Post this draft/);
  assert.match(queue, /import \{ listPublishTargets, publishPost \} from "@\/lib\/publishClient";/);
  assert.match(queue, /await listPublishTargets\(draftNote\.provider\)/);
  assert.match(queue, /await publishPost\(\{/);
  assert.match(queue, /draft_id: item\.review_id/);
  assert.match(queue, /Nothing is posted until you press Post/);
  assert.match(queue, /Choose a Page…/);
  // Agent components stay advisory-only: no raw fetch in the queue file.
  assert.doesNotMatch(queue, /fetch\(/);
});

test("the publish worker exposes exactly one adapter and no scheduling", () => {
  assert.match(publishWorker, /export const PUBLISH_ADAPTERS = Object\.freeze\(\{/);
  assert.match(publishWorker, /facebook_pages: Object\.freeze\(\{/);
  assert.doesNotMatch(publishWorker, /setInterval|setTimeout\(.*schedul|scheduled\(/i);
  assert.match(publishWorker, /No scheduling/);
  assert.match(publishWorker, /classifyMemberAccess/);
  assert.match(publishWorker, /ifund_story_subscription/);
  assert.match(publishWorker, /export async function routePublishRequest/);
  assert.match(publishWorker, /ifund_publish_claim/);
  assert.match(publishWorker, /ifund_publish_complete/);
  assert.match(publishWorker, /ifund_submit_post_draft/);
});

test("Connections offers Premium auto-post opt-in only for publishable platforms", () => {
  assert.match(connections, /Auto-post agent drafts \(Premium\)/);
  assert.match(connections, /Review each post first \(free\)/);
  assert.match(connections, /AUTO_POST_PLATFORMS = new Set\(\["facebook"\]\)/);
  assert.match(connections, /sharingChoices\.map/);
  assert.match(connections, /turn it off here any time/);
});
