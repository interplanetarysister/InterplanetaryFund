import { InterfaceLanguageSelect, useInterfaceLanguage } from "@/locales/LocaleProvider";
import React, { useState, useEffect, useRef } from "react";
import { Outlet, NavLink, Link, useLocation, useNavigate } from "react-router-dom";
import { LayoutDashboard, Compass, CalendarDays, PlusCircle, HeartHandshake, MessageSquare, Sparkles, Users, Building2, BarChart3, Server, Menu, X, User, CreditCard, Wallet, Link2, MailOpen, Heart, ChevronLeft, Globe2, Bot, Satellite, Plug, Radio, BookOpen, House, CircleHelp, Leaf, FolderKanban, Orbit } from "lucide-react";
import BrandLogo from "@/components/brand/BrandLogo";
import { SLOGAN } from "@/components/brand/brand";
import useSwipeBack from "@/hooks/useSwipeBack";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import OfflineBanner from "@/components/mobile/OfflineBanner";
import LegalFooter from "@/components/LegalFooter";
import PlatformSupportHostedButton from "@/components/payments/PlatformSupportHostedButton";
import ErrorBoundary from "@/components/ErrorBoundary";
import BackToTop from "@/components/BackToTop";
import CosmicEventBackground from "@/components/cosmic/CosmicEventBackground";
import { eventForPath } from "@/lib/cosmicEvents";
import QuickActions from "@/components/QuickActions";
import ScrollableNav from "@/components/ScrollableNav";
import MobileBottomNav from "@/components/MobileBottomNav";
import { navigationBackFallback, canReturnWithinApp } from "@/lib/navigation";
import { helpPathForLocation } from "@/lib/helpCenter";
import { useAuthSession } from "@/hooks/useAuthSession";
import { useAdminAccess } from "@/hooks/useAdminAccess";
import { useSuperAdminAccess } from "@/hooks/useSuperAdminAccess";
import { LifeBuoy, ArrowUpRight, Sun, Moon } from "lucide-react";

const WHAT_IF_LAUNCHED = import.meta.env.VITE_IFUND_WHAT_IF_ENABLED === "enabled";
const PAGE_TITLES = {
  "/what-if": "What If?", "/missions": "My Missions", "/fund-your-mission": "Fund Your Mission", "/sponsor": "Sponsor with IFund", "/admin/sponsor-inquiries": "Sponsor Inquiries",
  "/admin": "Administration",
  "/dashboard": "Overview", "/help": "Help Center", "/fundraising-tips": "Fundraising Guide", "/admin/help": "Help Center Editor", "/devices": "Connected Devices",
  "/discover": "Discover", "/events": "Fundraising Events", "/shorts": "Orbit Shorts", "/globe": "Global Globe", "/finances": "Financial Center", "/giving": "My Giving", "/communications": "ECHO Outreach", "/agents": "Agents — Analysis & Recommendations", "/messaging": "Messaging", "/mail": "Mail",
  "/inbox": "Mail", "/following": "Following", "/mission": "Mission Control", "/media-studio": "Media Studio", "/ai-images": "AI Image Studio", "/ops": "Ops Center",
  "/connections": "Connections", "/community": "Community", "/institutions": "Grants & Opportunities",
  "/analytics": "Command Center", "/plans": "Plans", "/subscriptions": "Manage subscriptions", "/withdrawals": "Withdrawals",
  "/admin/studio": "Website Studio", "/platform": "Platform", "/create": "New Campaign", "/profile": "My Profile", "/notifications": "Notifications",
  "/campaigns": "My Campaigns", "/donate": "Donate / Checkout",
  "/our-story": "Our Story", "/terms": "Terms of Service", "/privacy": "Privacy Policy", "/health-privacy": "Health Privacy",
  "/social": "Social Feed", "/news": "IFund Newscaster", "/blogs": "Stories & Blogs", "/my-blog": "My Blog Studio", "/donors": "Supporters", "/ledger": "Financial Ledger", "/connect": "AI Connections", "/admin/external-accounts": "Connections", "/admin/integrations": "Admin Integrations", "/admin/audit": "Audit Log", "/admin/sustainability": "Planet Impact", "/planetary-impact": "Planetary Impact",
  "/templates": "Campaign Templates", "/about": "About", "/contact": "Contact", "/download": "Download IFund",
  "/login": "Sign In", "/register": "Create Account", "/forgot-password": "Forgot Password", "/reset-password": "Reset Password",
  "/auth/callback": "Signing In", "/auth/mobile-callback": "Signing In", "/oauth/consent": "Authorization Notice",
  "/onboarding": "Set Up Your Workspace", "/founding-members": "Founding Members", "/delete-account": "Delete Account",
  "/hackathon": "Hackathon Demo", "/hackathon/tracker": "Hackathon Tracker",
  "/support": "Support Requests", "/engagement": "Campaign Engagement", "/permissions": "Permissions",
  "/admin/deletions": "Deletion Queue", "/admin/social-moderation": "Community Moderation",
  "/fundraising-partners": "Fundraising Partners", "/fundraising-hub": "Fundraising Hub", "/publication": "My Publication",
};
function pageTitle(pathname) {
  if (PAGE_TITLES[pathname]) return PAGE_TITLES[pathname];
  if (pathname.startsWith("/missions/")) return "Private Mission";
  if (pathname.startsWith("/workspace/campaign/")) return "Campaign Workspace";
  if (pathname.startsWith("/campaign/")) return "Campaign";
  if (pathname.startsWith("/campaigns/")) return "Edit Campaign";
  if (pathname.startsWith("/u/")) return "Member Profile";
  if (pathname.startsWith("/blogs/")) return "IFund Story";
  if (pathname.startsWith("/help/")) return "Help Article";
  if (pathname.startsWith("/community/")) return "Community";
  if (pathname.startsWith("/institutions/")) return "Institution";
  if (pathname.startsWith("/oauth/callback/")) return "Signing In";
  if (pathname.startsWith("/events/")) return "Fundraising Events";
  if (pathname.startsWith("/social/post/")) return "Social Post";
  if (pathname.startsWith("/publications/")) return "Publication";
  if (pathname.startsWith("/p/")) return "Published Page";
  if (pathname.startsWith("/embed/campaign/")) return "Campaign";
  return "Interplanetary Fund";
}

// Order follows the tasks people do: explore, create, connect, then manage.
// Keep a single destination per section and preserve existing authorization gates.
const navSections = [
  {
    label: "AI Tools",
    items: [
      { to: "/agents", label: "AI Team", icon: Bot },
      { to: "/messaging", label: "Messaging", icon: MessageSquare },
      { to: "/mission", label: "Mission Control", icon: Sparkles },
      ...(WHAT_IF_LAUNCHED ? [{ to: "/what-if", label: "What If? Engine", icon: Orbit }] : []),
      { to: "/media-studio", label: "Media Studio", icon: Sparkles },
    ],
  },
  {
    label: "Explore",
    items: [
      { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
      { to: "/analytics", label: "Command Center", icon: BarChart3 },
      { to: "/campaigns", label: "My Campaigns", icon: FolderKanban },
      ...(WHAT_IF_LAUNCHED ? [{ to: "/missions", label: "My Missions", icon: Orbit }] : []),
      { to: "/discover", label: "Discover", icon: Compass },
      { to: "/fund-your-mission", label: "Fund Your Mission", icon: HeartHandshake },
      { to: "/events", label: "Fundraising Events", icon: CalendarDays },
      { to: "/globe", label: "Global Globe", icon: Globe2 },
      { to: "/planetary-impact", label: "Planetary Impact", icon: Leaf },
  { to: "/institutions", label: "Grants & Opportunities", icon: Building2 },
    ],
  },
  {
    label: "Campaigns & Giving",
    items: [
      { to: WHAT_IF_LAUNCHED ? "/what-if" : "/create", label: WHAT_IF_LAUNCHED ? "Start a Mission" : "New Campaign", icon: PlusCircle },
      { to: "/donors", label: "Supporters", icon: Users },
      { to: "/finances", label: "Financial Center", icon: Wallet },
      { to: "/following", label: "Following", icon: Heart },
      { to: "/withdrawals", label: "Withdrawals", icon: Wallet },

    ],
  },
  {
    label: "Community",
    items: [
      { to: "/social", label: "Social Feed", icon: Radio },
      { to: "/community", label: "Public Discussions", icon: Users },
      { to: "/news", label: "IFund Newscaster", icon: Radio },
      { to: "/my-blog", label: "My Blog", icon: BookOpen },
          { to: "/communications", label: "ECHO Outreach", icon: Sparkles },
      { to: "/mail", label: "Mail", icon: MailOpen },
    ],
  },
  {
    label: "Account & Help",
    items: [
      { to: "/profile", label: "My Profile", icon: User },
      { to: "/connections", label: "Connections", icon: Link2 },
      { to: "/plans", label: "Plans", icon: CreditCard },
      { to: "/fundraising-tips", label: "Fundraising Guide", icon: BookOpen },
  { to: "/help", label: "Help Center", icon: CircleHelp },
    ],
  },
  {
    label: "Administration",
    items: [
      { to: "/admin", label: "Admin Home", icon: LayoutDashboard },
      { to: "/ops", label: "Ops Center", icon: Satellite },
      { to: "/admin/studio", label: "Website Studio", icon: Sparkles },
      { to: "/platform", label: "Platform", icon: Server },
      { to: "/admin/integrations", label: "Admin Integrations", icon: Plug },
      { to: "/admin/sponsor-inquiries", label: "Sponsor Inquiries", icon: Building2 },
      { to: "/admin/audit", label: "Audit Log", icon: Server },
      { to: "/admin/sustainability", label: "Planet Impact", icon: Leaf },
      { to: "/admin/social-moderation", label: "Community Moderation", icon: Radio },
      { to: "/admin/finance", label: "Platform Finance", icon: Wallet },
      { to: "/admin/help", label: "Help Center Editor", icon: BookOpen },
    ],
  },
];

// Flat list kept for backward-compatible lookups (e.g. mobile menu).
const navItems = navSections.flatMap((s) => s.items);

const publicNavItems = [
  { to: "/", label: "Home", icon: House },
  { to: "/discover", label: "Discover", icon: Compass },
  { to: "/fund-your-mission", label: "Fund Your Mission", icon: HeartHandshake },
  { to: "/events", label: "Fundraising Events", icon: CalendarDays },
  { to: "/create", label: "Create a campaign", icon: PlusCircle },
  { to: "/community", label: "Community", icon: Users },
  { to: "/social", label: "Social Feed", icon: Radio },
  { to: "/globe", label: "Global Globe", icon: Globe2 },
  { to: "/planetary-impact", label: "Planetary Impact", icon: Leaf },
  { to: "/news", label: "IFund Newscaster", icon: Radio },
  { to: "/fundraising-tips", label: "Fundraising Guide", icon: BookOpen },
  { to: "/help", label: "Help Center", icon: CircleHelp },
];



export default function Layout() {
  const { language, t } = useInterfaceLanguage();
  const prefersReducedMotion = useReducedMotion();
  const [open, setOpen] = useState(false);
  const drawerCloseRef = useRef(null);
  const [darkTheme, setDarkTheme] = useState(() => typeof document !== "undefined" && document.documentElement.classList.contains("dark"));
  const toggleTheme = () => {
    const next = !document.documentElement.classList.contains("dark");
    try { localStorage.setItem("ifund-theme", next ? "dark" : "light"); } catch {}
    document.documentElement.classList.toggle("dark", next);
    document.documentElement.style.colorScheme = next ? "dark" : "light";
    setDarkTheme(next);
    window.dispatchEvent(new Event("ifund-theme-changed"));
  };
  useEffect(() => {
    const sync = () => setDarkTheme(document.documentElement.classList.contains("dark"));
    sync();
    window.addEventListener("ifund-theme-changed", sync);
    return () => window.removeEventListener("ifund-theme-changed", sync);
  }, []);
  // Session-aware navigation. The status is a client hint only; every
  // protected read and write is still enforced by Supabase row level security.
  const { status: sessionStatus, user } = useAuthSession();
  const isAdmin = useAdminAccess(user) === "admin";
  const isSuperAdmin = useSuperAdminAccess(user) === "super-admin";
  // The Story writing workspace is implemented; do not hide it behind an
  // unverified direct agent advisory chat. Individual agent capabilities remain
  // described accurately on the destination page.
  const hasAiAgents = true;
  const { pathname } = useLocation();
  const title = t(pageTitle(pathname));
  // Per-route document title (Sprint 2, 2026-11-25): the homepage keeps the
  // shared brand title, every other route gets its own distinct title.
  // Previously every route shared "Interplanetary Fund — What If?".
  useEffect(() => {
    document.title = title === "Interplanetary Fund"
      ? "Interplanetary Fund — What If?"
      : `${title} — Interplanetary Fund`;
  }, [title]);
  // Keep each area recognizable beyond the sidebar, including nested pages.
  const PageIcon = navItems.find((item) => item.to === pathname)?.icon
    || publicNavItems.find((item) => item.to === pathname)?.icon
    || (pathname.startsWith("/campaign/") ? HeartHandshake
      : pathname.startsWith("/community/") ? Users
      : pathname.startsWith("/blogs/") ? BookOpen
      : pathname.startsWith("/help/") ? CircleHelp : Compass);
  const section = pathname.startsWith("/admin/") ? "Administration"
    : ["/discover", "/campaign", "/community", "/help"].some(v => pathname.startsWith(v)) ? "Explore"
    : "Your workspace";
  const navigate = useNavigate();
  const isRoot = ["/", "/dashboard", "/discover", "/social", "/inbox", "/mail", "/messaging",
    "/profile", "/community", "/help", "/globe", "/campaigns"].includes(pathname);
  const goBack = () => {
    if (canReturnWithinApp(window.history.state)) navigate(-1);
    else navigate(navigationBackFallback(pathname, !!user), { replace: true });
  };
  useSwipeBack(!isRoot, goBack);
  useEffect(() => { setOpen(false); }, [pathname]);
  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement;
    const focusFrame = window.requestAnimationFrame(() => drawerCloseRef.current?.focus());
    const onKey = (e) => {
      if (e.key === "Escape") { setOpen(false); return; }
      if (e.key !== "Tab") return;
      const drawer = document.getElementById("mobile-menu");
      const items = Array.from(drawer?.querySelectorAll('a[href],button:not([disabled])') || []);
      if (!items.length) return;
      if (e.shiftKey && document.activeElement === items[0]) { e.preventDefault(); items.at(-1)?.focus(); }
      else if (!e.shiftKey && document.activeElement === items.at(-1)) { e.preventDefault(); items[0]?.focus(); }
    };
    window.addEventListener("keydown", onKey);
    // Keep scrolling and keyboard focus inside the modal drawer.
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.cancelAnimationFrame(focusFrame);
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus?.();
    };
  }, [open]);

  const nav = (
    <ScrollableNav>
      {!user ? (
        <div>
          <p className="ifund-nav-section-title px-4 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400/90">{t("Explore")}</p>
          <div className="flex flex-col gap-0.5">
            {publicNavItems.map(({ to, label, icon: Icon }) => (
              <NavLink key={to} to={to} end={to === "/"} onClick={() => setOpen(false)} className={({ isActive }) => `ifund-nav-link flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium whitespace-nowrap transition-colors ${isActive ? "bg-cyan-500/15 text-cyan-300" : "text-slate-400 hover:text-slate-100 hover:bg-white/5"}`}>
                <span className="ifund-nav-icon"><Icon className="w-5 h-5 shrink-0" strokeWidth={1.85} /></span><span className="ifund-nav-label">{t(label)}</span>
              </NavLink>
            ))}
          </div>
        </div>
      ) : navSections.filter(section => isAdmin || isSuperAdmin || section.label !== "Administration").map((section) => (
        <div key={section.label} data-ifund-nav-group={section.label}>
          <p className="ifund-nav-section-title px-4 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400/90">{t(section.label)}</p>
          <div className="flex flex-col gap-0.5">
            {section.items.filter(({ to }) => {
              if (to === "/agents") return hasAiAgents;
              const superAdminOnly = ["/ops", "/platform", "/admin/studio", "/admin/audit", "/admin/help"].includes(to);
              if (superAdminOnly) return isSuperAdmin;
              const adminOnly = ["/admin/integrations", "/admin/sustainability", "/admin/social-moderation", "/admin/finance"].includes(to);
              return !adminOnly || isAdmin || isSuperAdmin;
            }).map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                end={to === "/"}
                onClick={() => setOpen(false)}
                className={({ isActive }) =>
                `ifund-nav-link flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium whitespace-nowrap transition-colors ${
                  isActive ? "bg-cyan-500/15 text-cyan-300" : "text-slate-400 hover:text-slate-100 hover:bg-white/5"
                }`
                }
              >
                <span className="ifund-nav-icon"><Icon className="w-5 h-5 shrink-0" strokeWidth={1.85} /></span>
                <span className="ifund-nav-label">{t(label)}</span>
              </NavLink>
            ))}
          </div>
        </div>
      ))}
    </ScrollableNav>
  );

  return (
    <div className="ifund-shell h-dvh w-full min-w-0 overflow-hidden bg-background text-foreground flex flex-col md:flex-row">
      <aside className="ifund-sidebar ifund-desktop-sidebar hidden md:flex relative self-stretch shrink-0 w-max flex-col py-6 z-40" lang={language}>
        <div className="px-3 mb-5">
          <div className="flex items-center justify-between gap-2">
            <Link to={user ? "/dashboard" : "/"} className="min-h-11 min-w-0 flex items-center gap-2 cursor-pointer" aria-label={t(user ? "Go to dashboard" : "Go home")}>
              <BrandLogo size="sm" showName={false} />
              <span className="font-display text-sm font-bold text-foreground">IFund</span>
            </Link>
            <button type="button" onClick={toggleTheme} className="ifund-sidebar-theme min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl p-2" aria-label={t(darkTheme ? "Switch to light theme" : "Switch to dark theme")} title={t(darkTheme ? "Light theme" : "Dark theme")}>{darkTheme ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}</button>
          </div>
          <p lang="en" className="mt-3 font-display text-base brand-gradient-text">{SLOGAN}</p>
        </div>
        <InterfaceLanguageSelect />
        {nav}
      </aside>

      <header lang={language} className="ifund-mobile-header md:hidden sticky top-0 z-40 flex items-center justify-between gap-2 px-3 py-3 pt-safe">
        <div className="flex items-center gap-1 min-w-0">
          <button onClick={() => setOpen(true)} aria-expanded={open} aria-controls="mobile-menu"
                  className="ifund-header-action p-2 min-w-[44px] min-h-[44px] flex items-center justify-center"
                  aria-label={t("Open navigation")}><Menu className="w-5 h-5" /></button>
          {!isRoot && (
            <button onClick={goBack} aria-label={t("Back")} className="ifund-header-action p-2 -ml-1 min-w-[44px] min-h-[44px] flex items-center justify-center transition-colors">
              <ChevronLeft className="w-6 h-6" />
            </button>
          )}
          <Link to={user ? "/dashboard" : "/"} className="min-h-11 min-w-0 flex items-center cursor-pointer" aria-label={t(user ? "Go to dashboard" : "Go home")}>
            <BrandLogo size="sm" showName={isRoot} nameClassName="ifund-brand-title text-[15px] truncate" />
          </Link>
          {!isRoot && <span className="font-display ifund-mobile-title text-lg truncate">{title}</span>}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button type="button" onClick={toggleTheme} className="ifund-header-action min-w-[44px] min-h-[44px] flex items-center justify-center" aria-label={t(darkTheme ? "Switch to light theme" : "Switch to dark theme")}>{darkTheme ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}</button>
        </div>
      </header>
      <OfflineBanner />
      {open && (
        <>
          <div className="ifund-drawer-backdrop md:hidden fixed inset-0 z-[60] bg-slate-950/25 backdrop-blur-[1px]" onClick={() => setOpen(false)} aria-hidden="true" />
          <div id="mobile-menu" role="dialog" aria-modal="true" lang={language} aria-label={t("IFund navigation")}
               className="ifund-sidebar ifund-drawer md:hidden fixed inset-y-0 left-0 z-[70] pt-safe shadow-2xl flex flex-col overflow-hidden">
            <div className="flex items-center justify-between gap-2 px-3 py-3 border-b border-current/10">
              <span className="font-display text-base font-bold">{t("Explore IFund")}</span>
              <button type="button" ref={drawerCloseRef} onClick={() => setOpen(false)} className="ifund-sidebar-theme rounded-xl p-3" aria-label={t("Close navigation")}><X className="w-5 h-5" /></button>
            </div>
            <InterfaceLanguageSelect />
            {nav}
          </div>
        </>
      )}

      <MobileBottomNav user={user} onNavigate={() => setOpen(false)} />

      <main data-page-scroll className="ifund-experience ifund-stage flex-1 min-h-0 w-full min-w-0 pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-0 overflow-x-hidden overflow-y-auto overscroll-y-contain bg-background text-foreground">
        <CosmicEventBackground event={eventForPath(pathname)} />
        <div lang={language} className="ifund-workspace-bar hidden md:flex sticky top-0 z-20 items-center justify-between gap-3 px-4 py-3 sm:px-7">
          <div className="flex items-center gap-3 min-w-0">
            <span className="ifund-page-icon" aria-hidden="true"><PageIcon className="w-5 h-5" strokeWidth={1.85} /></span>
            <div className="min-w-0">
              <p className="ifund-workspace-kicker">{t(section)}</p>
              <p className="ifund-workspace-title truncate">{title}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Link to={helpPathForLocation(pathname)} className="ifund-workspace-utility inline-flex min-h-11 items-center gap-2 px-3 text-xs font-semibold" aria-label={t("Visit IFund Help Center")}>
              <LifeBuoy className="h-4 w-4" />
              <span className="hidden sm:inline">{t("Help Center")}</span>
            </Link>
            {user && (
              <Link to="/create" className="hidden lg:inline-flex min-h-10 items-center gap-2 rounded-full bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800" aria-label={t("Create a campaign")}>
                {t("New campaign")} <ArrowUpRight className="h-4 w-4" />
              </Link>
            )}
          </div>
        </div>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={pathname}
            initial={prefersReducedMotion ? false : { opacity: 0, x: "100%" }}
            animate={{ opacity: 1, x: 0 }}
            exit={prefersReducedMotion ? { opacity: 1, x: 0 } : { opacity: 0, x: "100%" }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.25, ease: "easeOut" }}
            className="relative z-10 w-full min-w-0 max-w-full overflow-x-hidden"
          >
            <ErrorBoundary key={pathname}>
              <Outlet />
            </ErrorBoundary>
          </motion.div>
        </AnimatePresence>
        <QuickActions user={user} />
        <BackToTop />
        {!pathname.startsWith("/campaign/") && !pathname.startsWith("/campaigns/") && !pathname.startsWith("/workspace/campaign/") && <PlatformSupportHostedButton />}
        <div><LegalFooter /></div>
      </main>
    </div>
  );
}
