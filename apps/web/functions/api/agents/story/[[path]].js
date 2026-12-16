// Same-origin Pages service binding: no browser key or token is put into URLs.
//
// Executive-agent credentials (story:generate) are authorized here and
// served by the local Story handler, because the isolated Story Worker
// only understands member JWTs. Member requests keep the service binding.
import {
  hasExecutiveToken,
  authorizeExecutive,
} from "../../../../../../worker/executiveCredentials.js";
import { storyRoute } from "../../../../../../worker/agents/story.js";

export async function onRequest({ request, env }) {
  if (hasExecutiveToken(request)) {
    const verdict = await authorizeExecutive(request, env, "story:generate");
    if (verdict.response) return verdict.response;
    return storyRoute(request, {
      ...env,
      SUPABASE_URL: env.SUPABASE_URL || env.VITE_SUPABASE_URL,
      SUPABASE_PUBLISHABLE_KEY:
        env.SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY,
      IFUND_STORY_ENABLED: "enabled",
    }, fetch, verdict.principal);
  }
  if (!env.IFUND_STORY_AGENT)
    return Response.json(
      { error: "Your writing assistant is not available yet." },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  return env.IFUND_STORY_AGENT.fetch(request);
}
