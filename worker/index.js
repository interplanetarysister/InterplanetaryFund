import { routeReadRequest, response } from './reads.js';
import { routeCampaignWrite } from './campaignWrites.js';
import { routeCampaignUpdates } from './campaignUpdates.js';
import { routeCommunityWrite } from './communityWrites.js';
import { routeAccountRequest } from './accountRoutes.js';
import { oauthCorsOrigin, routeOAuthRequest } from './oauth.js';
import { serviceGateway } from './services/gateway.js';
import { routeImageStudio } from './imageStudio.js';
import { routeImageImprove } from './imageImprove.js';
import { routeVideoGeneration } from './videoGeneration.js';
import { routeAudioClips } from './audioClips.js';
import { routeCaptionGeneration } from './captionGeneration.js';
import { routeEclipseGemini } from './eclipseGemini.js';
import { routeDonationPageImport } from './donationPageImport.js';
import { routeGeocodeCity } from './geocodeCity.js';
import { routeNexusMaps } from './nexusMaps.js';
import { routeAgentTools } from './tools/mcpRoute.js';
import { routeCoordinationStatus } from './coordination.js';
import { strategyRoute } from './agents/strategy.js';
import { routeTeamQuestion } from './agents/teamQuestion.js';
import { routeMissionExplore } from './missions/explore.js';
import { routeMissionPlan } from './missions/plan.js';
import { routeAgentOperations } from './agents/opsRoom.js';
import { growthRoute } from './agents/growth.js';
import { communicationsRoute } from './agents/communications.js';
import { handleManagedConnections } from './agents/managedConnections.js';
import { routePublishRequest } from './publish.js';
import { routeExecutiveRequest } from './agents/michelle.js';
import { guardExecutiveToken, routeExecutiveCredentialAdmin, routeUserAgentCredentials } from './executiveCredentials.js';
import { routeExecutiveExecutor } from './executiveAgentActions.js';
import { routeAdminBuilder } from './adminBuilder.js';
import { routeAdminTraining } from './adminTraining.js';
import { routeAdminUserData } from './adminUserData.js';
import { IFUND_WORKER_RELEASE, requestId } from './agents/workerMeta.js';
import { routeStudioRequest, routePublicStudioPage, routeStudioGenerateRequest, routeStudioStatusRequest, routeStudioVersionRequest, routePublicHelpIndex } from './studioRoutes.js';

/** Independent migration API. No Base44 proxy or payment functionality. */
export default {
  async fetch(request, env = {}) {
    const pathname = new URL(request.url).pathname;
    // Executive-agent credentials: authorized here, once, against the
    // route->scope map. Unmapped routes (admin, payout, payment, OAuth,
    // account, studio, executive) are 403 before any dispatch. Requests
    // without an executive token take the unchanged member paths below.
    const executive = await guardExecutiveToken(request, env);
    if (executive?.response) return executive.response;
    const principal = executive?.principal || null;
    if (pathname === '/api/admin/executive-credentials' ||
        pathname.startsWith('/api/admin/executive-credentials/')) {
      return routeExecutiveCredentialAdmin(request, env);
    }
    if (pathname === '/api/agent-credentials' ||
        pathname.startsWith('/api/agent-credentials/')) {
      // User-issued agent social-post credentials: signed-in member only;
      // agent tokens are rejected inside the handler and by the guard.
      return routeUserAgentCredentials(request, env);
    }
    if (pathname === '/api/admin/builder/status' ||
        pathname === '/api/admin/builder/chat' ||
        pathname === '/api/admin/builder/tasks' ||
        pathname === '/api/admin/builder/tasks/transition') {
      // Private Admin Builder Coordinator (super_admin only, verified
      // server-side in adminBuilder.js). Executive tokens never reach
      // here: /api/admin/* is unmapped in the executive scope guard.
      return routeAdminBuilder(request, env);
    }
    if (pathname === '/api/admin/user-data') {
      // Explicit-select admin user-data view (super_admin, reason +
      // audit before data; no ambient cross-user browsing).
      return routeAdminUserData(request, env);
    }
    if (pathname === '/api/admin/agents/training/run') {
      // Super-admin agent-training trigger from the admin agent chat
      // (verified server-side in adminTraining.js, audit-logged,
      // reuses the existing ifund-training-research /run route).
      return routeAdminTraining(request, env);
    }
    if (pathname === '/api/executive-agent/executor') {
      return routeExecutiveExecutor(request, env, fetch, principal);
    }
    if (pathname === '/api/payments/email-addon/status' ||
        pathname === '/api/payments/email-addon/start' ||
        pathname === '/api/payments/email-addon/webhook') {
      // Isolated recurring PayPal checkout never falls through to donation rails.
      if (typeof env.IFUND_EMAIL_ADDON_BILLING?.fetch !== 'function')
        return response(503, { error: 'Recurring email checkout is not configured.' });
      return env.IFUND_EMAIL_ADDON_BILLING.fetch(request);
    }
    if (pathname === '/api/donation-page/import') return routeDonationPageImport(request, env);
    if (pathname === '/api/missions/explore') return routeMissionExplore(request, env);
    if (pathname === '/api/missions/plan') {
      // Mission inference uses isolated Workers AI only when explicitly enabled.
      // Do not send mission requests to the legacy question service until its
      // dedicated Mission route has been deployed and verified.
      if (env.IFUND_WHAT_IF_AI_ENABLED === 'enabled' && typeof env.AI?.run === 'function')
        return routeMissionPlan(request, env);
      if (env.IFUND_WHAT_IF_AI_SERVICE?.fetch && env.IFUND_WHAT_IF_AI_ENABLED === 'enabled')
        return env.IFUND_WHAT_IF_AI_SERVICE.fetch(request);
      return routeMissionPlan(request, env);
    }
    if (pathname === '/api/geocode/city') return routeGeocodeCity(request, env);
    if (pathname === '/api/nexus/maps') return routeNexusMaps(request, env);
    if (pathname === '/api/agents/tools/invoke' ||
        pathname === '/api/agents/tools/catalog' ||
        pathname === '/api/agents/tools/permissions' ||
        pathname === '/api/agents/tools/audit') {
      // Member-JWT only: executive/user-agent credential tokens are unmapped
      // in the scope guard and 403 before dispatch.
      return routeAgentTools(request, env, fetch, principal);
    }
    if (pathname === '/api/coordination/status') return routeCoordinationStatus(request, env);
    if (pathname.startsWith('/api/executive/') || pathname.startsWith('/api/investor-meeting/')) {
      return routeExecutiveRequest(request, env, fetch, principal);
    }
    if (pathname === '/api/agents/ops/analyze') return routeAgentOperations(request, env);
    if (pathname === '/api/agents/team/status' || pathname === '/api/agents/team/question') {
      // Prefer the isolated Workers AI service when Cloudflare Pages binds it.
      // The local route remains fail-closed when inference is not configured.
      if (!principal && typeof env.IFUND_AGENT_SERVICE?.fetch === 'function') {
        return env.IFUND_AGENT_SERVICE.fetch(request);
      }
      return routeTeamQuestion(request, env, fetch, principal);
    }
    if (pathname.startsWith('/api/agents/strategy/')) {
      // Production Pages binds the isolated Strategy Worker. Direct local
      // invocation has no IFUND_STRATEGY_* flags and falsely reports 503.
      if (typeof env.IFUND_STRATEGY_AGENT?.fetch === 'function')
        return env.IFUND_STRATEGY_AGENT.fetch(request);
      return strategyRoute(request, env);
    }
    if (pathname.startsWith('/api/agents/growth/')) {
      // Production Pages binds the isolated Growth Worker. Direct local
      // invocation has no IFUND_GROWTH_* flags and falsely reports 503.
      if (typeof env.IFUND_GROWTH_AGENT?.fetch === 'function')
        return env.IFUND_GROWTH_AGENT.fetch(request);
      return growthRoute(request, env);
    }
    if (pathname.startsWith('/api/agents/communications/')) {
      // Production Pages binds the isolated Communications Worker. Direct local
      // invocation has no IFUND_COMMUNICATIONS_* flags and falsely reports 503.
      // Do not synthesize successful delivery when the service is unavailable.
      if (typeof env.IFUND_COMMUNICATIONS_AGENT?.fetch === 'function')
        return env.IFUND_COMMUNICATIONS_AGENT.fetch(request);
      return communicationsRoute(request, env);
    }
    if (pathname.startsWith('/api/agents/connections/')) {
      // Production Pages binds the isolated Managed Connections Worker.
      // Direct local invocation has no IFUND_CONNECTIONS_* flags and
      // falsely reports 503.
      if (typeof env.IFUND_CONNECTIONS_AGENT?.fetch === 'function')
        return env.IFUND_CONNECTIONS_AGENT.fetch(request);
      return handleManagedConnections(request, env);
    }
    if (pathname.startsWith('/api/publish/') || pathname === '/api/publish') return routePublishRequest(request, env, fetch, principal);
    if (pathname.startsWith('/api/oauth/')) {
      const origin = oauthCorsOrigin(request, env);
      if (request.method === 'OPTIONS' && !origin) return response(403, { error: 'Origin not allowed.' });
      const result = request.method === 'OPTIONS'
        ? new Response(null, { status: 204 })
        : await routeOAuthRequest(request, env);
      if (!origin) return result;
      const headers = new Headers(result.headers);
      headers.set('Access-Control-Allow-Origin', origin);
      headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      headers.append('Vary', 'Origin');
      return new Response(result.body, { status: result.status, headers });
    }
    if (pathname === '/api/public/help/index') return routePublicHelpIndex(request, env);
    if (pathname === '/api/ai/images/generate' || pathname === '/api/eclipse/image/generate' || pathname === '/api/eclipse/image/status') // Eclipse status must answer from the isolated image worker (its env
    // holds IFUND_IMAGE_AI_ENABLED + AI binding); Pages env lacks the flag,
    // so answering locally reported enabled:false while generation worked.
    return ((pathname === '/api/eclipse/image/status' || !principal) && env.IFUND_IMAGE_STUDIO?.fetch) ? env.IFUND_IMAGE_STUDIO.fetch(request) : routeImageStudio(request, env, fetch, principal);
    if (pathname === '/api/ai/images/improve') return env.IFUND_IMAGE_STUDIO?.fetch ? env.IFUND_IMAGE_STUDIO.fetch(request) : routeImageImprove(request, env);
    if (pathname === '/api/ai/videos/status' || pathname === '/api/ai/videos/generate' || pathname.startsWith('/api/ai/videos/jobs/') || pathname.startsWith('/api/ai/videos/concierge/') || pathname.startsWith('/api/ai/videos/self-hosted/')) return routeVideoGeneration(request, env);
    if (pathname === '/api/ai/audio/status' || pathname === '/api/ai/audio/clips' || pathname === '/api/ai/audio/narrate' || pathname.startsWith('/api/ai/audio/clips/') || /^\/api\/ai\/videos\/[0-9a-f-]{36}\/soundtrack$/i.test(pathname)) return routeAudioClips(request, env);
    if (pathname === '/api/ai/captions/status' || pathname === '/api/ai/captions/generate') return env.IFUND_IMAGE_STUDIO?.fetch ? env.IFUND_IMAGE_STUDIO.fetch(request) : routeCaptionGeneration(request, env);
    if (pathname === '/api/eclipse/gemini/status' || pathname === '/api/eclipse/gemini/key' || pathname === '/api/eclipse/gemini/generate') return routeEclipseGemini(request, env, fetch);
    if (pathname === '/api/services' || pathname.startsWith('/api/services/')) return serviceGateway(request, env);
    if (pathname === '/api/studio/pages' || /^\/api\/studio\/pages\/[0-9a-f-]+$/i.test(pathname)) return routeStudioRequest(request, env);
    if (pathname === '/api/studio/generate') return env.IFUND_STUDIO_AI_SERVICE?.fetch ? env.IFUND_STUDIO_AI_SERVICE.fetch(request) : routeStudioGenerateRequest(request, env);
    if (pathname === '/api/studio/status') return env.IFUND_STUDIO_AI_SERVICE?.fetch ? env.IFUND_STUDIO_AI_SERVICE.fetch(request) : routeStudioStatusRequest(request, env);
    if (/^\/api\/studio\/pages\/[0-9a-f-]+\/versions(?:\/[0-9]+\/restore)?$/i.test(pathname)) return routeStudioVersionRequest(request, env);
    if (/^\/api\/public\/studio\/pages\/[a-z0-9-]+$/i.test(pathname)) return routePublicStudioPage(request, env);
    if (pathname === '/api/health' || pathname === '/health') {
      const healthHeaders = {
        'x-request-id': requestId(request),
        'x-ifund-worker-release': IFUND_WORKER_RELEASE,
      };
      if (!['GET', 'HEAD'].includes(request.method))
        return response(405, { error: 'Method not allowed.', code: 'method_not_allowed' },
          { allow: 'GET, HEAD', ...healthHeaders });
      // Production = Pages production branch, or the apex canonical host
      // (Pages Functions runtime does not always expose CF_PAGES_BRANCH;
      // preview deployments serve from *.pages.dev, never the apex).
      const production = env.CF_PAGES_BRANCH === 'main' ||
        new URL(request.url).hostname === 'interplanetaryfund.com';
      const health = response(200, {
        ok: true, status: 'ok', service: 'ifund-migration-api',
        release: IFUND_WORKER_RELEASE, production,
      }, { 'cache-control': 'public, max-age=30', ...healthHeaders });
      return request.method === 'HEAD'
        ? new Response(null, { status: health.status, headers: health.headers })
        : health;
    }
    if (pathname === '/api/community/feed' ||
        pathname === '/api/campaigns/public' ||
        pathname === '/api/campaigns/mine' ||
        /^\/api\/campaigns\/[a-f0-9-]+\/draft$/i.test(pathname)) {
      return routeReadRequest(request, env, fetch, principal);
    }
    if (request.method === 'GET' && /^\/api\/campaigns\/[^/]+$/.test(pathname)) {
      return routeReadRequest(request, env, fetch, principal);
    }
    if (pathname === '/api/account/me' ||
        pathname === '/api/account/profile' ||
        pathname === '/api/account/connections') {
      return routeAccountRequest(request, env);
    }
    if (pathname === '/api/community/posts' ||
        /^\/api\/community\/posts\/[^/]+$/.test(pathname)) {
      return routeCommunityWrite(request, env, fetch, principal);
    }
    if (/^\/api\/campaigns\/[^/]+\/updates$/.test(pathname)) {
      return routeCampaignUpdates(request, env, fetch, principal);
    }
    if (pathname === '/api/campaigns' || /^\/api\/campaigns\/[^/]+$/.test(pathname)) {
      return routeCampaignWrite(request, env, fetch, principal);
    }
    return response(404, { error: 'Not found.' });
  },
};
