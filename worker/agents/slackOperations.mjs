// Internal operations-only Slack delivery. No member data, no public routes,
// no scheduler, no user OAuth token, no retries after ambiguous delivery.
// Only a bound, trusted service may invoke a fixed notification explicitly.
const notices = Object.freeze({
  commissioning: "IFund Operations Bot: production Slack delivery verified.",
  operations_available: "IFund operations: the operations service is available.",
  attention_required: "IFund operations: an administrator should review the operations dashboard."
});
const json = (status, body) => Response.json(body, {status, headers:{"Cache-Control":"no-store"}});
function ready(env) {
  return env.SLACK_OPERATIONS_ENABLED === "enabled" &&
    /^xoxb-[A-Za-z0-9-]+$/.test(env.SLACK_BOT_TOKEN || "") &&
    /^[CG][A-Z0-9]{8,}$/.test(env.SLACK_OPERATIONS_CHANNEL_ID || "");
}
export async function slackOperationsRequest(request, env = {}, fetcher = fetch) {
  const path = new URL(request.url).pathname;
  if (path === "/health" && request.method === "GET")
    return json(200, {service:"ifund-slack-operations", configured:ready(env), request_only:true});
  const event = /^\/v1\/notify\/(commissioning|operations_available|attention_required)$/.exec(path)?.[1];
  if (!event) return json(404, {error:"Not found"});
  if (request.method !== "POST") return json(405, {error:"Method not allowed"});
  if (request.body !== null) return json(400, {error:"No request body accepted"});
  if (!ready(env)) return json(503, {error:"Slack delivery disabled or unconfigured"});
  try {
    const upstream = await fetcher("https://slack.com/api/chat.postMessage", {
      method:"POST", redirect:"error", signal:AbortSignal.timeout(8000),
      headers:{"Authorization":"Bearer " + env.SLACK_BOT_TOKEN,"Content-Type":"application/json; charset=utf-8"},
      body:JSON.stringify({channel:env.SLACK_OPERATIONS_CHANNEL_ID,text:notices[event],mrkdwn:false,unfurl_links:false,unfurl_media:false})
    });
    if (upstream.status === 429) return json(429,{error:"Slack rate limited; do not automatically retry"});
    if (!upstream.ok) return json(502,{error:"Slack delivery not confirmed"});
    const receipt = await upstream.json();
    if (receipt?.ok !== true || receipt.channel !== env.SLACK_OPERATIONS_CHANNEL_ID || !/^\d+\.\d+$/.test(receipt.ts || ""))
      return json(502,{error:"Slack delivery not confirmed"});
    return json(200,{delivered:true,event,channel:receipt.channel,ts:receipt.ts});
  } catch {
    return json(502,{error:"Slack delivery outcome unknown; check the channel before retrying"});
  }
}
export default {fetch:slackOperationsRequest};
