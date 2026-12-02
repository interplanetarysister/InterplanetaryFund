// Same-origin Pages entrypoint for the canonical sound-clips Worker
// handler (member clips, admin-shared clips, MeloTTS narration, and video
// soundtracks). It forwards the member routes plus the admin share routes,
// which authenticate with the verified-admin RPC inside the handler — this
// entrypoint adds no credential of its own. A missing Supabase/R2/AI
// binding fails closed with HTTP 503 — the handler reports itself not
// configured rather than faking a clip.
import { routeAudioClips } from "../../../../../../worker/audioClips.js";

const SECURE_HEADERS = { "cache-control": "no-store", "x-content-type-options": "nosniff" };

export async function onRequest({ request, env }) {
  const pathname = new URL(request.url).pathname;
  if (pathname !== "/api/ai/audio/status" &&
      pathname !== "/api/ai/audio/clips" &&
      pathname !== "/api/ai/audio/narrate" &&
      !/^\/api\/ai\/audio\/clips\/[0-9a-f-]{36}(\/(share|unshare))?$/i.test(pathname) &&
      !/^\/api\/ai\/videos\/[0-9a-f-]{36}\/soundtrack$/i.test(pathname))
    return Response.json({ error: "Not found." }, { status: 404, headers: SECURE_HEADERS });

  try {
    const result = await routeAudioClips(request, env);
    const headers = new Headers(result.headers);
    headers.set("cache-control", "no-store");
    headers.set("x-content-type-options", "nosniff");
    return new Response(result.body, { status: result.status, headers });
  } catch {
    return Response.json({ error: "Sound clips are temporarily unavailable." },
      { status: 503, headers: SECURE_HEADERS });
  }
}
