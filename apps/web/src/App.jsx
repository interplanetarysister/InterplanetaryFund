import { lazy, Suspense, useEffect, useLayoutEffect } from "react";
import "@/styles-connected-interactions.css";
import { BrowserRouter as Router, Navigate, Route, Routes, useLocation, useParams } from "react-router-dom";
import { legacyAuthCallbackUrl } from "./lib/authFlow";
import { agentsRedirectSearch } from "./lib/agentsPage.mjs";
import PageNotFound from "./lib/PageNotFound";
import { canonicalUrlFor, documentTitleFor, mergeRedirectTarget } from "./lib/pageMeta.mjs";
import ScrollToTop from "./components/ScrollToTop";
import GlobalAgentCompanion from "./components/agents/GlobalAgentCompanion";
import PlatformSupportHostedButton from "./components/payments/PlatformSupportHostedButton";
import ErrorBoundary from "@/components/ErrorBoundary";
import MemberAccess from "@/components/auth/MemberAccess";
import AdminAccess from "@/components/auth/AdminAccess";
import SuperAdminAccess from "@/components/auth/SuperAdminAccess";

const Layout = lazy(() => import("./components/Layout"));
const Home = lazy(() => import("./pages/Home"));
const OurStory = lazy(() => import("./pages/OurStory"));
const HackathonDemo = lazy(() => import("./pages/HackathonDemo"));
const HackathonTracker = lazy(() => import("./pages/HackathonTracker"));
const About = lazy(() => import("./pages/About"));
const Discover = lazy(() => import("./pages/Discover"));
const Institutions = lazy(() => import("./pages/Institutions"));
const FundYourMission = lazy(() => import("./pages/FundYourMission"));
const SponsorWithIFund = lazy(() => import("./pages/SponsorWithIFund"));
const CampaignDetail = lazy(() => import("./pages/CampaignDetail"));
const Terms = lazy(() => import("./pages/Terms"));
const Privacy = lazy(() => import("./pages/Privacy"));
const DeleteAccount = lazy(() => import("./pages/DeleteAccount"));
const HealthPrivacy = lazy(() => import("./pages/HealthPrivacy"));
const Help = lazy(() => import("./pages/Help"));
const FundraisingTips = lazy(() => import("./pages/FundraisingTips"));
const Contact = lazy(() => import("./pages/Contact"));
const AgentsTeam = lazy(() => import("./pages/AgentsTeam"));
const AuthCallback = lazy(() => import("./pages/AuthCallback"));
const MobileAuthCallbackNotice = lazy(() => import("./pages/MobileAuthCallbackNotice"));
const AuthPage = lazy(() => import("./pages/AuthPage"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const Events = lazy(() => import("./pages/Events"));
const FinanceDashboard = lazy(() => import("./pages/FinanceDashboard"));
function SocialRoute() {
  const { search } = useLocation();
  // Sprint 8 (2026-11-25): the legacy ?tab=publications deep link folds into
  // the IFund Social news tab instead of the retired standalone /news route.
  // Audit repair 2026-12-15: keep the publications anchor so the link lands
  // on the "Official publications" section, not buried under Reporter
  // stories at the top of News. Blogs scrolls to it once data loads.
  return new URLSearchParams(search).get("tab") === "publications"
    ? <Navigate to="/social?tab=news#publications" replace />
    : <SocialFeedPage />;
}
const SocialFeedPage = lazy(() => import("./pages/SocialFeedPage"));
const SocialPostPage = lazy(() => import("./pages/SocialPostPage"));
const CreateCampaign = lazy(() => import("./pages/CreateCampaign"));
const CampaignTemplates = lazy(() => import("./pages/CampaignTemplates"));
const WhatIfStart = lazy(() => import("./pages/WhatIfStart"));
const GenerateDonationPage = lazy(() => import("./pages/GenerateDonationPage"));
const MyMissions = lazy(() => import("./pages/MyMissions"));
const MissionWorkspace = lazy(() => import("./pages/MissionWorkspace"));
// What If? / Missions launched 2026-12-02: the routes render unconditionally.
// They were previously gated on a build-time What If? flag, which is a
// build-time inline that no production build sets, so /what-if and /missions
// redirected away while workspace and voice flows still linked to them.
// The missions backend is live (/api/missions/*), so the gate is removed
// rather than set — there is no flag left to drift out of sync with a deploy.
const MyCampaigns = lazy(() => import("./pages/MyCampaigns"));
const EditCampaign = lazy(() => import("./pages/EditCampaign"));
const CampaignWorkspace = lazy(() => import("./pages/CampaignWorkspace"));
const CampaignAnalysis = lazy(() => import("./pages/CampaignAnalysis"));
const PublicMemberProfile = lazy(() => import("./pages/PublicMemberProfile"));
const Profile = lazy(() => import("./pages/Profile"));
const OAuthCallback = lazy(() => import("./pages/OAuthCallback"));
const FundraisingPartners = lazy(() => import("./pages/FundraisingPartners"));
const ExternalFundingHub = lazy(() => import("./pages/ExternalFundingHub"));
const ResetPassword = lazy(() => import("./pages/ResetPassword"));
const WithdrawalVerification = lazy(() => import("./pages/WithdrawalVerification"));
const FoundingMembers = lazy(() => import("./pages/FoundingMembers"));
const HelpArticle = lazy(() => import("./pages/HelpArticle"));
const LegacyAuthorizationNotice = lazy(() => import("./pages/LegacyAuthorizationNotice"));
const CommunityDetail = lazy(() => import("./pages/CommunityDetail"));
const FollowedCampaigns = lazy(() => import("./pages/FollowedCampaigns"));
const Notifications = lazy(() => import("./pages/Notifications"));
const Donate = lazy(() => import("./pages/Donate"));
const Inbox = lazy(() => import("./pages/Inbox"));
const Messaging = lazy(() => import("./pages/Messaging"));
const BlogArticle = lazy(() => import("./pages/BlogArticle"));
const PublicationArticle = lazy(() => import("./pages/PublicationArticle"));
const MyPublication = lazy(() => import("./pages/MyPublication"));
const EmbedCampaign = lazy(() => import("./pages/EmbedCampaign"));
const DownloadApp = lazy(() => import("./pages/DownloadApp"));
const AdminHub = lazy(() => import("./pages/AdminHub"));
const StudioPublishedPage = lazy(() => import("./pages/StudioPublishedPage"));
const Subscriptions = lazy(() => import("./pages/Subscriptions"));
const CampaignEngagement = lazy(() => import("./pages/CampaignEngagement"));
const ManagePermissions = lazy(() => import("./pages/ManagePermissions"));
const PublicSubscriptionPlans = lazy(() => import("./pages/PublicSubscriptionPlans"));
const MemberOnboarding = lazy(() => import("./pages/MemberOnboarding"));
const Walkthrough = lazy(() => import("./pages/Walkthrough"));
const MediaKit = lazy(() => import("./pages/MediaKit"));
const AdminSustainability = lazy(() => import("./pages/AdminSustainability"));
const PlanetaryImpact = lazy(() => import("./pages/PlanetaryImpact"));
const MediaStudio = lazy(() => import("./pages/MediaStudio"));
const SupportTickets = lazy(() => import("./pages/SupportTickets"));
const LegalHub = lazy(() => import("./pages/StandaloneInfoPages").then(m => ({ default: m.LegalHub })));
const Faq = lazy(() => import("./pages/StandaloneInfoPages").then(m => ({ default: m.Faq })));
const Volunteer = lazy(() => import("./pages/StandaloneInfoPages").then(m => ({ default: m.Volunteer })));
const CommunityGuidelines = lazy(() => import("./pages/PolicyPages").then(m => ({ default: m.CommunityGuidelines })));
const EditorialStandards = lazy(() => import("./pages/PolicyPages").then(m => ({ default: m.EditorialStandards })));
const Corrections = lazy(() => import("./pages/PolicyPages").then(m => ({ default: m.Corrections })));
const AiUseDisclosure = lazy(() => import("./pages/PolicyPages").then(m => ({ default: m.AiUseDisclosure })));

// These two legacy routes still need independent, authorized backend parity.
// A release gate prevents preview publication while either is a placeholder.
const STANDALONE_COMING_SOON = [];
const LAYOUT_COMING_SOON = [];

// Loading screen icon — the planet favicon (/favicon-48.png, native 48px),
// not the old brand photo (/ifund-logo.jpg). A plain <img> on purpose: the
// shared Image component falls back to /ifund-logo.jpg on error, which would
// silently bring the old icon back if the favicon ever failed to load.
const LOADING_ICON = "/icon-192.png"; // 192px source for 48 CSS px = retina-crisp
const Loading = () => <div className="fixed inset-0 flex items-center justify-center bg-background"><img src={LOADING_ICON} alt="Interplanetary Fund" className="h-12 w-12 animate-pulse rounded-2xl object-contain" /></div>;

// Sprint 6 (2026-11-25): the legacy /analytics, /strategy and
// /communications routes fold into the single tabbed Agents page (40-page
// list, page 28). The redirect preserves any campaign query parameter and
// the #hash (for example /communications#reviewed-delivery), and stays
// behind MemberAccess exactly as the old routes were.
function LegacyAgentsRedirect({ tab }) {
  const { search, hash } = useLocation();
  return <Navigate to={{ pathname: "/agents", search: agentsRedirectSearch(tab, search), hash }} replace />;
}

// Follow-up (2026-11-26): /admin/ops and /admin/platform had no route at all —
// they fell through to the /admin/* 404, while every other admin sub-route
// redirects to its Admin Console tab (40-page list, page 40). This catch-all
// maps any known Admin Console tab id under /admin/* to /admin?tab=<id>, using
// the same bare-Navigate mechanism as the /globe, /blogs, /news and /mission
// redirects; the destination (/admin) gates itself behind MemberAccess +
// AdminAccess and per-tab super-admin checks. Unknown segments still render
// PageNotFound, exactly as before — this is not a blanket redirect.
const ADMIN_CONSOLE_TAB_IDS = ["overview", "ops", "platform", "integrations", "sustainability", "social-moderation", "audit", "deletions", "studio", "help", "sponsor-inquiries"];
function AdminLegacyRedirect() {
  const { "*": segment } = useParams();
  const tab = (segment || "").split("/")[0].toLowerCase();
  if (ADMIN_CONSOLE_TAB_IDS.includes(tab)) return <Navigate to={`/admin?tab=${tab}`} replace />;
  return <PageNotFound />;
}

// B2 (2026-12-12): document title + canonical for EVERY route, set in a
// layout effect on every location change (including Back/Forward and
// tab-only search changes). Previously only Layout routes set a title, so
// navigating back Home — or Forward to a tab — kept the previous page's
// title, and standalone pages (Home, About, Auth…) never reset it. A
// layout effect runs before detail pages' passive usePageMeta effects, so
// a loaded campaign/profile/event/article title still wins; PageNotFound
// likewise overrides with its own 404 title.
function RouteTitle() {
  const { pathname, search } = useLocation();
  useLayoutEffect(() => {
    document.title = documentTitleFor(pathname, search);
    let canonical = document.head.querySelector('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement("link");
      canonical.setAttribute("rel", "canonical");
      document.head.appendChild(canonical);
    }
    canonical.setAttribute("href", canonicalUrlFor(pathname, search));
  }, [pathname, search]);
  return null;
}

// B1 (2026-12-12): safe legacy/dead-route redirects (see SAFE_REDIRECTS in
// lib/pageMeta.mjs). Query parameters and hash are preserved unless the
// destination defines its own.
function LegacyRedirect({ to }) {
  const { search, hash } = useLocation();
  return <Navigate to={mergeRedirectTarget(to, search, hash)} replace />;
}

function AppRoutes() {
  const location = useLocation();
  const legacy = legacyAuthCallbackUrl(window.location.origin + location.pathname + location.search + location.hash);
  if (legacy) return <Navigate to={legacy} replace />;
  return <Suspense fallback={<Loading />}><Routes>
    <Route path="/" element={<Home />} />
    <Route path="/our-story" element={<OurStory />} />
    <Route path="/hackathon" element={<HackathonDemo />} />
    <Route path="/hackathon/tracker" element={<MemberAccess><SuperAdminAccess><HackathonTracker /></SuperAdminAccess></MemberAccess>} />
    <Route path="/about" element={<About />} />
    <Route path="/terms" element={<Terms />} />
    <Route path="/privacy" element={<Privacy />} />
    <Route path="/delete-account" element={<DeleteAccount />} />
    <Route path="/health-privacy" element={<HealthPrivacy />} />
    <Route path="/contact" element={<Contact />} />
    <Route path="/login" element={<AuthPage key="login" mode="login" />} />
    <Route path="/register" element={<AuthPage key="register" mode="register" />} />
    <Route path="/forgot-password" element={<AuthPage key="forgot-password" mode="forgot-password" />} />
    <Route path="/reset-password" element={<ResetPassword />} />
    <Route path="/oauth/callback/:provider" element={<OAuthCallback />} />
    <Route path="/auth/callback" element={<AuthCallback />} />
    <Route path="/auth/mobile-callback" element={<MobileAuthCallbackNotice />} />
    <Route path="/onboarding" element={<MemberAccess><MemberOnboarding /></MemberAccess>} />
    <Route path="/activate" element={<Navigate to="/login" replace />} />
    <Route path="/founding-members" element={<FoundingMembers />} />
    <Route path="/download" element={<DownloadApp />} />
    <Route path="/walkthrough" element={<Walkthrough />} />
    <Route path="/guide" element={<Navigate to="/walkthrough" replace />} />
    <Route path="/press" element={<Navigate to="/media-kit" replace />} />
    <Route path="/p/:slug" element={<StudioPublishedPage />} />
    <Route path="/embed/campaign/:id" element={<EmbedCampaign />} />
    <Route path="/oauth/consent" element={<LegacyAuthorizationNotice />} />
    <Route element={<Layout />}>
      {/* Media kit carries the standard nav wrapper (sidebar/drawer/dock,
          footer, pill clearance) like other public pages in Layout. */}
      <Route path="/media-kit" element={<MediaKit />} />
      <Route path="/discover" element={<Discover />} />
      <Route path="/shorts" element={<Navigate to="/social?tab=shorts" replace />} />
      {/* Sprint 8 (2026-11-25): /globe folds into Discover (40-page list,
          page 2) as the Globe tab rendering Atlas. /atlas pointed at /globe;
          it now goes straight to the same tab instead of chaining. */}
      <Route path="/globe" element={<Navigate to="/discover?tab=globe" replace />} />
      <Route path="/institutions" element={<Institutions />} />
      <Route path="/fund-your-mission" element={<FundYourMission />} />
      <Route path="/sponsor" element={<SponsorWithIFund />} />
      <Route path="/institutions/:id" element={<Institutions />} />
      <Route path="/atlas" element={<Navigate to="/discover?tab=globe" replace />} />
      <Route path="/agents" element={<AgentsTeam />} />
      <Route path="/messaging" element={<MemberAccess><Messaging /></MemberAccess>} />
      {/* Sprint 8 (2026-11-25): /mission was an Agents alias ("Mission Control")
          rendering AgentsTeam directly. It now redirects to the single tabbed
          Agents page (40-page list, page 28); the /missions list and workspace
          stay as compatibility routes under Campaign Workspace (page 19). */}
      <Route path="/mission" element={<Navigate to="/agents" replace />} />
      <Route path="/media-studio" element={<MemberAccess><MediaStudio /></MemberAccess>} />
      <Route path="/ai-images" element={<MemberAccess><Navigate to="/media-studio?tab=generator" replace /></MemberAccess>} />
      {/* Sprint 8 (2026-11-25): /devices folds into the Settings page as a
          section (40-page list, page 34). /permissions is the Settings page;
          ManagePermissions renders Devices.jsx under ?section=devices. */}
      <Route path="/devices" element={<MemberAccess><Navigate to="/permissions?section=devices" replace /></MemberAccess>} />
      {/* Sprint 8 (2026-11-25): /ops and /platform fold into the Admin
          Console (40-page list, page 40) as the Ops and Platform tabs.
          AdminHub gates those tabs behind super-admin access, exactly as
          these routes were gated; the redirect keeps the same wrappers. */}
      <Route path="/ops" element={<MemberAccess><SuperAdminAccess><Navigate to="/admin?tab=ops" replace /></SuperAdminAccess></MemberAccess>} />
      <Route path="/platform" element={<MemberAccess><SuperAdminAccess><Navigate to="/admin?tab=platform" replace /></SuperAdminAccess></MemberAccess>} />
      <Route path="/analytics" element={<MemberAccess><LegacyAgentsRedirect tab="analytics" /></MemberAccess>} />
      {/* Sprint 8 (2026-11-25): /donors and /engagement rendered the same
          CampaignEngagement component. /donors now redirects to /engagement,
          kept as the compatibility route under Campaign Workspace (page 19). */}
      <Route path="/donors" element={<MemberAccess><Navigate to="/engagement" replace /></MemberAccess>} />
      <Route path="/connect" element={<Navigate to="/connections" replace />} />
      <Route path="/dashboard" element={<Dashboard />} />
      <Route path="/events" element={<Events />} />
      <Route path="/events/:id" element={<Events />} />
      <Route path="/finances" element={<MemberAccess><FinanceDashboard /></MemberAccess>} />
      <Route path="/ledger" element={<Navigate to="/finances#campaign-finances" replace />} />
      <Route path="/giving" element={<Navigate to="/finances#giving-receipts" replace />} />
      <Route path="/withdrawals" element={<WithdrawalVerification />} />
      <Route path="/plans" element={<PublicSubscriptionPlans />} />
      <Route path="/subscriptions" element={<MemberAccess><Subscriptions /></MemberAccess>} />
      {/* Sprint 8 (2026-11-25): /support folds into Help Center (40-page
          list, page 11) as the Support tickets tab. The tab itself gates
          SupportTickets behind sign-in (AgentsTeam member-tab pattern); the
          redirect keeps the old route's MemberAccess wrapper. */}
      <Route path="/support" element={<MemberAccess><Navigate to="/help?tab=tickets" replace /></MemberAccess>} />
      <Route path="/engagement" element={<MemberAccess><CampaignEngagement /></MemberAccess>} />
      <Route path="/preferences" element={<Navigate to="/permissions?section=marketing" replace />} />
      <Route path="/permissions" element={<MemberAccess><ManagePermissions /></MemberAccess>} />
      <Route path="/strategy" element={<MemberAccess><LegacyAgentsRedirect tab="strategy" /></MemberAccess>} />
      <Route path="/communications" element={<MemberAccess><LegacyAgentsRedirect tab="communications" /></MemberAccess>} />
      <Route path="/admin" element={<MemberAccess><AdminAccess><AdminHub /></AdminAccess></MemberAccess>} />
      {/* Sprint 8 (2026-11-25): the admin sub-routes fold into the Admin
          Console (40-page list, page 40) as tabs. Each redirect keeps the
          route's original MemberAccess + AdminAccess/SuperAdminAccess
          wrappers, and AdminHub gates the same tabs per-tab. Exceptions:
          /admin/finance already redirects to /finances#platform-finance,
          and /planetary-impact stays its own public destination (page 39). */}
      <Route path="/admin/sponsor-inquiries" element={<MemberAccess><SuperAdminAccess><Navigate to="/admin?tab=sponsor-inquiries" replace /></SuperAdminAccess></MemberAccess>} />
      <Route path="/admin/finance" element={<MemberAccess><AdminAccess><Navigate to="/finances#platform-finance" replace /></AdminAccess></MemberAccess>} />
      <Route path="/admin/studio" element={<MemberAccess><SuperAdminAccess><Navigate to="/admin?tab=studio" replace /></SuperAdminAccess></MemberAccess>} />
      <Route path="/planetary-impact" element={<PlanetaryImpact />} />
      <Route path="/admin/sustainability" element={<MemberAccess><AdminAccess><Navigate to="/admin?tab=sustainability" replace /></AdminAccess></MemberAccess>} />
      <Route path="/admin/audit" element={<MemberAccess><SuperAdminAccess><Navigate to="/admin?tab=audit" replace /></SuperAdminAccess></MemberAccess>} />
      <Route path="/admin/deletions" element={<MemberAccess><SuperAdminAccess><Navigate to="/admin?tab=deletions" replace /></SuperAdminAccess></MemberAccess>} />
      <Route path="/admin/integrations" element={<MemberAccess><AdminAccess><Navigate to="/admin?tab=integrations" replace /></AdminAccess></MemberAccess>} />
      <Route path="/admin/help" element={<MemberAccess><SuperAdminAccess><Navigate to="/admin?tab=help" replace /></SuperAdminAccess></MemberAccess>} />
      <Route path="/social" element={<SocialRoute />} />
      <Route path="/social/post/:id" element={<SocialPostPage />} />
      <Route path="/admin/social-moderation" element={<MemberAccess><AdminAccess><Navigate to="/admin?tab=social-moderation" replace /></AdminAccess></MemberAccess>} />
      <Route path="/community" element={<SocialFeedPage community />} />
      <Route path="/community/:id" element={<CommunityDetail />} />
      <Route path="/what-if" element={<MemberAccess><WhatIfStart/></MemberAccess>} />
      <Route path="/donation-page" element={<MemberAccess><GenerateDonationPage/></MemberAccess>} />
      <Route path="/missions" element={<MemberAccess><MyMissions/></MemberAccess>} />
      <Route path="/missions/:id" element={<MemberAccess><MissionWorkspace/></MemberAccess>} />
      <Route path="/missions/:id/analysis" element={<MemberAccess><CampaignAnalysis kind="mission" /></MemberAccess>} />
      <Route path="/create" element={<MemberAccess><CreateCampaign /></MemberAccess>} />
      <Route path="/templates" element={<CampaignTemplates />} />
      <Route path="/campaigns" element={<MemberAccess><MyCampaigns /></MemberAccess>} />
      <Route path="/campaigns/:id/edit" element={<MemberAccess><EditCampaign /></MemberAccess>} />
      <Route path="/campaigns/:id/analysis" element={<MemberAccess><CampaignAnalysis /></MemberAccess>} />
      <Route path="/workspace/campaign/:id" element={<MemberAccess><CampaignWorkspace /></MemberAccess>} />
      <Route path="/profile" element={<MemberAccess><Profile /></MemberAccess>} />
      <Route path="/my-profile" element={<Navigate to="/profile" replace />} />
      <Route path="/u/:id" element={<PublicMemberProfile />} />
      <Route path="/connections" element={<MemberAccess><ManagePermissions /></MemberAccess>} />
      <Route path="/fundraising-partners" element={<FundraisingPartners />} />
      <Route path="/fundraising-hub" element={<MemberAccess><ExternalFundingHub /></MemberAccess>} />
      <Route path="/following" element={<MemberAccess><FollowedCampaigns /></MemberAccess>} />
      <Route path="/notifications" element={<MemberAccess><Notifications /></MemberAccess>} />
      <Route path="/mail" element={<MemberAccess><Inbox /></MemberAccess>} />
      {/* Legacy deep links remain valid; do not lose saved /inbox message destinations. */}
      <Route path="/inbox" element={<MemberAccess><Inbox /></MemberAccess>} />
      {/* Sprint 8 (2026-11-25): /blogs and /news fold into IFund Social
          (40-page list, page 24) as the Stories and News tabs. Detail routes
          /blogs/:id and /publications/:id stay standalone. */}
      <Route path="/blogs" element={<LegacyRedirect to="/social?tab=stories" />} />
      <Route path="/blog" element={<Navigate to="/social" replace />} />
      <Route path="/news" element={<LegacyRedirect to="/social?tab=news" />} />
      <Route path="/newscaster" element={<LegacyRedirect to="/social?tab=news" />} />
      <Route path="/blogs/:id" element={<BlogArticle />} />
      <Route path="/publications/:id" element={<PublicationArticle />} />
      <Route path="/publication" element={<MemberAccess><MyPublication /></MemberAccess>} />
      <Route path="/my-blog" element={<MemberAccess><MyPublication /></MemberAccess>} />
      <Route path="/campaign/:id" element={<CampaignDetail />} />
      {/* Sprint 7 (2026-11-25): standalone Donate / Checkout page (40-page
          list, page 31). Public, like Campaign Detail — guests donate through
          the same embedded PayPal checkout. Campaign Detail keeps its own
          embedded Donate button and summary; this is an additional
          destination, not a replacement. */}
      <Route path="/donate" element={<Donate />} />
      <Route path="/help" element={<Help />} />
      <Route path="/fundraising-tips" element={<FundraisingTips />} />
      <Route path="/help/legal" element={<LegacyRedirect to="/legal" />} />
      <Route path="/help/:slug" element={<HelpArticle />} />
      {/* B1 (2026-12-12): safe legacy/dead-route redirects. Destinations
          are live routes; editorial-policy destinations are owner-content
          decisions and deliberately not guessed here. Pure aliases keep
          redirects for canonical/SEO reasons, not a page limit. */}
      {/* No-40 cap (2026-12-12): standalone pages built only from existing
          repo copy — Legal hub (41), FAQ (42), Volunteer (37, now routed),
          New Support Request (43, existing SupportTickets form). */}
      <Route path="/signup" element={<LegacyRedirect to="/register" />} />
      <Route path="/messages" element={<LegacyRedirect to="/messaging" />} />
      <Route path="/impact" element={<LegacyRedirect to="/planetary-impact" />} />
      <Route path="/pricing" element={<LegacyRedirect to="/plans" />} />
      <Route path="/partners" element={<LegacyRedirect to="/fundraising-partners" />} />
      <Route path="/faq" element={<Faq />} />
      <Route path="/volunteer" element={<Volunteer />} />
      <Route path="/donations" element={<LegacyRedirect to="/finances#giving-receipts" />} />
      <Route path="/billing" element={<LegacyRedirect to="/subscriptions" />} />
      <Route path="/stories" element={<LegacyRedirect to="/social?tab=stories" />} />
      <Route path="/support/new" element={<MemberAccess><SupportTickets /></MemberAccess>} />
      <Route path="/legal" element={<LegalHub />} />
      {/* Policy pages (2026-12-14): real standalone pages with plain-language
          copy grounded in the Terms + Help articles (lib/policyPages.mjs). /community-guidelines
          was a redirect to /community; the other three were true 404s. */}
      <Route path="/community-guidelines" element={<CommunityGuidelines />} />
      <Route path="/editorial-standards" element={<EditorialStandards />} />
      <Route path="/corrections" element={<Corrections />} />
      <Route path="/ai-use-disclosure" element={<AiUseDisclosure />} />
      <Route path="/explore" element={<LegacyRedirect to="/discover" />} />
      <Route path="/help-and-legal" element={<LegacyRedirect to="/help" />} />
      <Route path="/opportunities" element={<LegacyRedirect to="/institutions?tab=opportunities" />} />
      <Route path="/directory" element={<LegacyRedirect to="/institutions" />} />
      <Route path="/admin/*" element={<AdminLegacyRedirect />} />

    </Route>
    <Route path="*" element={<PageNotFound />} />
  </Routes>{(["/", "/about", "/terms", "/privacy", "/health-privacy", "/contact", "/founding-members", "/download"].includes(location.pathname)) && <PlatformSupportHostedButton />}</Suspense>;
}

function App() {
  useEffect(() => {
    // Follow the device until someone explicitly picks a theme. Never override
    // a member's saved light/dark accessibility preference on system changes.
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      let preference = "system";
      try { preference = localStorage.getItem("ifund-theme") || "system"; } catch { /* storage unavailable */ }
      document.documentElement.classList.toggle("dark", preference === "dark" || (preference === "system" && mq.matches));
      document.documentElement.style.colorScheme = document.documentElement.classList.contains("dark") ? "dark" : "light";
    };
    apply();
    mq.addEventListener("change", apply);
    window.addEventListener("ifund-theme-changed", apply);
    return () => { mq.removeEventListener("change", apply); window.removeEventListener("ifund-theme-changed", apply); };
  }, []);
  return <Router><RoutedApp /></Router>;
}

// Outer shell boundary, reset on every route change so a crash on one page
// never sticks after Back/navigation (2026-12-12 Layout title crash).
function RoutedApp() {
  const location = useLocation();
  return <ErrorBoundary resetKey={location.pathname + location.search}><RouteTitle /><ScrollToTop /><GlobalAgentCompanion><AppRoutes /></GlobalAgentCompanion></ErrorBoundary>;
}
export default App;
