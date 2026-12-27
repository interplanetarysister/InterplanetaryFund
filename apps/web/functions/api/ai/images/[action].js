// Same-origin Pages entrypoint for the canonical, quota-limited image Worker handlers.
// A missing AI binding or unapproved quota migration fails closed with HTTP 503.
// No duplicate token vault, image storage, service-role key or model credentials here.
import { routeImageStudio } from "../../../../../../worker/imageStudio.js";
import { attestTrustedImageResponse } from "../../../../../../worker/mediaProvenance.js";
import { routeImageImprove } from "../../../../../../worker/imageImprove.js";
import {
  hasExecutiveToken,
  authorizeExecutive,
} from "../../../../../../worker/executiveCredentials.js";

const SECURE_HEADERS = { "cache-control": "no-store", "x-content-type-options": "nosniff" };

export async function onRequest({ request, env }) {
  const pathname = new URL(request.url).pathname;
  if (!["/api/ai/images/generate", "/api/ai/images/improve", "/api/eclipse/image/generate", "/api/eclipse/image/status"].includes(pathname))
    return Response.json({ error: "Not found." }, { status: 404, headers: SECURE_HEADERS });

  try {
    // The isolated Workers AI service holds its own authenticated quota gate.
    // When absent, local handlers remain disabled rather than making unaudited calls.
    // Executive-agent credentials (media:generate) are authorized here
    // and served locally; the isolated image Worker only understands
    // member JWTs. Improve stays member-only.
    let result;
    if (hasExecutiveToken(request)) {
      if (pathname !== "/api/ai/images/generate" && pathname !== "/api/eclipse/image/generate")
        return Response.json(
          { error: "Executive credentials cannot access this endpoint." },
          { status: 403, headers: SECURE_HEADERS });
      const verdict = await authorizeExecutive(request, env, "media:generate");
      if (verdict.response) return verdict.response;
      result = await routeImageStudio(request, {
        ...env,
        SUPABASE_URL: env.SUPABASE_URL || env.VITE_SUPABASE_URL,
        SUPABASE_PUBLISHABLE_KEY:
          env.SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY,
      }, fetch, verdict.principal);
    } else {
      // Eclipse status delegates to the isolated image worker too: its
      // env holds IFUND_IMAGE_AI_ENABLED + AI binding. Answering in
      // Pages env reported enabled:false while generation worked.
      result = typeof env.IFUND_IMAGE_STUDIO?.fetch === "function"
          ? await env.IFUND_IMAGE_STUDIO.fetch(request)
          : pathname === "/api/ai/images/improve"
            ? await routeImageImprove(request, env)
            : await routeImageStudio(request, env);
      result = await attestTrustedImageResponse(request, result, env);
    }
    const headers = new Headers(result.headers);
    headers.set("cache-control", "no-store");
    headers.set("x-content-type-options", "nosniff");
    return new Response(result.body, { status: result.status, headers });
  } catch {
    return Response.json({ error: "Artwork service is temporarily unavailable." },
      { status: 503, headers: SECURE_HEADERS });
  }
}
