// Same-origin Pages entrypoint for the canonical video-generation Worker
// handler (allowance-gated durable jobs, finished videos stored in the
// member's private media library). It forwards the member routes plus
// the concierge pickup, self-hosted server/connector, and frame-download
// routes, which authenticate with their own shared
// secret inside the handler — this entrypoint adds no credential of its
// own. A missing provider credential, R2 media binding, jobs table or
// the IFUND_VIDEO_AI_ENABLED flag fails closed with HTTP 503 — the
// handler reports itself not configured rather than faking a generation.
import { routeVideoGeneration } from "../../../../../../worker/videoGeneration.js";
import { routeAudioClips } from "../../../../../../worker/audioClips.js";

const SECURE_HEADERS = { "cache-control": "no-store", "x-content-type-options": "nosniff" };

export async function onRequest({ request, env }) {
  const pathname = new URL(request.url).pathname;
  const isSoundtrack = /^\/api\/ai\/videos\/[0-9a-f-]{36}\/soundtrack$/i.test(pathname);
  if (pathname !== "/api/ai/videos/status" &&
      pathname !== "/api/ai/videos/generate" &&
      pathname !== "/api/ai/videos/concierge/pending" &&
      pathname !== "/api/ai/videos/self-hosted/server" &&
      pathname !== "/api/ai/videos/self-hosted/server/test" &&
      pathname !== "/api/ai/videos/self-hosted/pending" &&
      !/^\/api\/ai\/videos\/jobs\/[0-9a-f-]{36}(\/(advance|cancel))?$/i.test(pathname) &&
      !/^\/api\/ai\/videos\/jobs\/[0-9a-f-]{36}\/frames\/(start|end|scene-\d{1,2})$/i.test(pathname) &&
      !/^\/api\/ai\/videos\/concierge\/jobs\/[0-9a-f-]{36}\/(claim|release|complete|fail)$/i.test(pathname) &&
      !/^\/api\/ai\/videos\/concierge\/jobs\/[0-9a-f-]{36}\/frames\/(start|end|scene-\d{1,2})$/i.test(pathname) &&
      !/^\/api\/ai\/videos\/self-hosted\/jobs\/[0-9a-f-]{36}\/(complete|fail|callback)$/i.test(pathname) &&
      !/^\/api\/ai\/videos\/self-hosted\/jobs\/[0-9a-f-]{36}\/frames\/(start|end|scene-\d{1,2})$/i.test(pathname) && !isSoundtrack)
    return Response.json({ error: "Not found." }, { status: 404, headers: SECURE_HEADERS });

  try {
    // Pages routes by the /videos prefix, not by the audio handler's
    // logical ownership. Dispatch soundtrack URLs to the same server-side
    // authorization path used by the main Worker.
    const result = await (isSoundtrack ? routeAudioClips(request, env) : routeVideoGeneration(request, env));
    const headers = new Headers(result.headers);
    headers.set("cache-control", "no-store");
    headers.set("x-content-type-options", "nosniff");
    return new Response(result.body, { status: result.status, headers });
  } catch {
    return Response.json({ error: "Video generation service is temporarily unavailable." },
      { status: 503, headers: SECURE_HEADERS });
  }
}
