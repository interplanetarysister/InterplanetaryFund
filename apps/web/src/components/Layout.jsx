import React, { useState, useEffect, useRef } from "react";
import { Outlet, NavLink, Link, useLocation, useNavigate } from "react-router-dom";
import { LayoutDashboard, Compass, CalendarDays, PlusCircle, HeartHandshake, MessageSquare, Sparkles, Users, Building2, BarChart3, Server, Menu, X, User, CreditCard, Wallet, Link2, MailOpen, Heart, ChevronLeft, Globe2, Bot, Satellite, Plug, Radio, BookOpen, House, CircleHelp, Leaf, FolderKanban, Orbit } from "lucide-react";
import BrandLogo from "@/components/brand/BrandLogo";
import { SLOGAN } from "@/components/brand/brand";
import useSwipeBack from "@/hooks/useSwipeBack";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import OfflineBanner from "@/components/mobile/OfflineBanner";
import LegalFooter from "@/components/LegalFooter";
import ThemeToggle from "@/components/ThemeToggle";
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
import { pageTitle } from "@/lib/pageMeta.mjs";
import { useAuthSession } from "@/hooks/useAuthSession";
import { useAdminAccess } from "@/hooks/useAdminAccess";
import { useSuperAdminAccess } from "@/hooks/useSuperAdminAccess";
import { LifeBuoy, ArrowUpRight } from "lucide-react";

// Order follows the tasks people do: explore, create, connect, then manage.
// Keep a single destination per section and preserve existing authorization gates.
const navSections = [
  {
    label: "AI Tools",
    items: [
      { to: "/agents", label: "AI Team", icon: Bot },
      { to: "/messaging", label: "Messaging", icon: MessageSquare },
      { to: "/mission", label: "Mission Control", icon: Sparkles },
      { to: "/what-if", label: "What If? Engine", icon: Orbit },
      { to: "/media-studio", label: "Media Studio", icon: Sparkles },
    ],
  },
  {
    label: "Explore",
    items: [
      { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
      { to: "/analytics", label: "Command Center", icon: BarChart3 },
      { to: "/campaigns", label: "My Campaigns", icon: FolderKanban },
      { to: "/missions", label: "My Missions", icon: Orbit },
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
      { to: "/what-if", label: "Start a Mission", icon: PlusCircle },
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
  const prefersReducedMotion = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [rail, setRail] = useState(() => { try { return window.localStorage.getItem("ifund-sidebar-rail") === "1"; } catch { return false; } });
  const toggleRail = () => setRail((v) => { try { window.localStorage.setItem("ifund-sidebar-rail", v ? "0" : "1"); } catch { /* ignore */ } return !v; });
  const drawerCloseRef = useRef(null);
  // Session-aware navigation. The status is a client hint only; every
  // protected read and write is still enforced by Supabase row level security.
  const { status: sessionStatus, user } = useAuthSession();
  const isAdmin = useAdminAccess(user) === "admin";
  const isSuperAdmin = useSuperAdminAccess(user) === "super-admin";
  // The Story writing workspace is implemented; do not hide it behind an
  // unverified direct agent advisory chat. Individual agent capabilities remain
  // described accurately on the destination page.
  const hasAiAgents = true;
  const { pathname, search } = useLocation();
  const title = pageTitle(pathname, search);
  // Document title is set centrally in App.jsx (RouteTitle) for every
  // route — including standalone pages outside this Layout — on every
  // location change, so Back/Forward and tab switches never leave a
  // stale title. pageTitle here only labels the mobile header.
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
          <p className="ifund-nav-section-title px-4 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400/90">Explore</p>
          <div className="flex flex-col gap-0.5">
            {publicNavItems.map(({ to, label, icon: Icon }) => (
              <NavLink key={to} to={to} aria-label={label} title={label} end={to === "/"} onClick={() => setOpen(false)} className={({ isActive }) => `ifund-nav-link flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium whitespace-nowrap transition-colors ${isActive ? "bg-cyan-500/15 text-cyan-300" : "text-slate-400 hover:text-slate-100 hover:bg-white/5"}`}>
                <span className="ifund-nav-icon"><Icon className="w-5 h-5 shrink-0" strokeWidth={1.85} /></span><span className="ifund-nav-label">{label}</span>
              </NavLink>
            ))}
          </div>
        </div>
      ) : navSections.filter(section => isAdmin || isSuperAdmin || section.label !== "Administration").map((section) => (
        <div key={section.label} data-ifund-nav-group={section.label}>
          <p className="ifund-nav-section-title px-4 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400/90">{section.label}</p>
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
                aria-label={label}
                title={label}
                end={to === "/"}
                onClick={() => setOpen(false)}
                className={({ isActive }) =>
                `ifund-nav-link flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium whitespace-nowrap transition-colors ${
                  isActive ? "bg-cyan-500/15 text-cyan-300" : "text-slate-400 hover:text-slate-100 hover:bg-white/5"
                }`
                }
              >
                <span className="ifund-nav-icon"><Icon className="w-5 h-5 shrink-0" strokeWidth={1.85} /></span>
                <span className="ifund-nav-label">{label}</span>
              </NavLink>
            ))}
          </div>
        </div>
      ))}
    </ScrollableNav>
  );

  return (
    <div className="ifund-shell h-dvh w-full min-w-0 overflow-hidden bg-background text-foreground flex flex-col md:flex-row">
      <aside data-rail={rail ? "true" : "false"} className={`ifund-sidebar ifund-glass-sidebar ifund-desktop-sidebar hidden md:flex relative self-stretch shrink-0 w-max flex-col py-6 z-40 ${rail ? "ifund-rail" : ""}`}>
        <div className="px-3 mb-5">
          <div className="flex items-center justify-between gap-2">
            <Link to={user ? "/dashboard" : "/"} className="min-h-11 min-w-0 flex items-center gap-2 cursor-pointer" aria-label={user ? "Go to dashboard" : "Go home"}>
              <BrandLogo size="sm" showName={false} />
              <span className="ifund-nav-label font-display text-sm font-bold text-foreground">IFund</span>
            </Link>
            <ThemeToggle className="ifund-sidebar-theme min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl p-2" />
          </div>
          <p className="ifund-nav-label mt-3 font-display text-base brand-gradient-text">{SLOGAN}</p>
          <button type="button" onClick={toggleRail} aria-expanded={!rail} aria-label={rail ? "Expand sidebar" : "Collapse sidebar to icons"} className="ifund-tap mt-3 inline-flex min-h-11 items-center gap-2 rounded-xl border border-current/15 px-3 text-sm font-semibold"><ChevronLeft className={`h-4 w-4 transition-transform duration-200 ${rail ? "rotate-180" : ""}`} aria-hidden="true" /><span className="ifund-nav-label">Collapse</span></button>
        </div>
        {nav}
      </aside>

      <header className="ifund-mobile-header md:hidden sticky top-0 z-40 flex items-center justify-between gap-2 px-3 py-3 pt-safe">
        <div className="flex items-center gap-1 min-w-0">
          <button onClick={() => setOpen(true)} aria-expanded={open} aria-controls="mobile-menu"
                  className="ifund-header-action p-2 min-w-[44px] min-h-[44px] flex items-center justify-center"
                  aria-label="Open navigation"><Menu className="w-5 h-5" /></button>
          {!isRoot && (
            <button onClick={goBack} aria-label="Back" className="ifund-header-action p-2 -ml-1 min-w-[44px] min-h-[44px] flex items-center justify-center transition-colors">
              <ChevronLeft className="w-6 h-6" />
            </button>
          )}
          <Link to={user ? "/dashboard" : "/"} className="min-h-11 min-w-0 flex items-center cursor-pointer" aria-label={user ? "Go to dashboard" : "Go home"}>
            <BrandLogo size="sm" showName={isRoot} nameClassName="ifund-brand-title text-[15px] truncate" />
          </Link>
          {!isRoot && <span className="font-display ifund-mobile-title text-lg truncate">{pageTitle(pathname, search)}</span>}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <Link to={helpPathForLocation(pathname)} className="ifund-header-action min-w-[44px] min-h-[44px] flex items-center justify-center" aria-label="Visit IFund Help Center"><LifeBuoy className="h-5 w-5" aria-hidden="true" /></Link>
          <ThemeToggle className="ifund-header-action min-w-[44px] min-h-[44px] flex items-center justify-center" />
        </div>
      </header>
      <OfflineBanner />
      {open && (
        <>
          <div className="ifund-drawer-backdrop md:hidden fixed inset-0 z-[60] bg-slate-950/25 backdrop-blur-[1px]" onClick={() => setOpen(false)} aria-hidden="true" />
          <div id="mobile-menu" role="dialog" aria-modal="true" aria-label="IFund navigation"
               className="ifund-sidebar ifund-glass-sidebar ifund-drawer md:hidden fixed inset-y-0 left-0 z-[70] pt-safe shadow-2xl flex flex-col overflow-hidden">
            <div className="flex items-center justify-between gap-2 px-3 py-3 border-b border-current/10">
              <span className="font-display text-base font-bold">Explore IFund</span>
              <button type="button" ref={drawerCloseRef} onClick={() => setOpen(false)} className="ifund-sidebar-theme rounded-xl p-3" aria-label="Close navigation"><X className="w-5 h-5" /></button>
            </div>
            {nav}
          </div>
        </>
      )}

      <MobileBottomNav user={user} onNavigate={() => setOpen(false)} />

      {/* Scroll container only: each routed page owns the single main
          landmark, and LegalFooter below is its sibling so it renders as
          the top-level contentinfo instead of nesting inside main. */}
      <div id="main-content" tabIndex={-1} data-page-scroll className="ifund-experience ifund-stage flex-1 min-h-0 w-full min-w-0 pb-[calc(9rem+env(safe-area-inset-bottom))] md:pb-0 overflow-x-hidden overflow-y-auto overscroll-y-contain bg-background text-foreground">
        <CosmicEventBackground event={eventForPath(pathname)} />
        <div className="ifund-workspace-bar hidden md:flex sticky top-0 z-20 items-center justify-between gap-3 px-4 py-3 sm:px-7">
          <div className="flex items-center gap-3 min-w-0">
            <span className="ifund-page-icon" aria-hidden="true"><PageIcon className="w-5 h-5" strokeWidth={1.85} /></span>
            <div className="min-w-0">
              <p className="ifund-workspace-kicker">{section}</p>
              <p className="ifund-workspace-title truncate">{title}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Link to={helpPathForLocation(pathname)} className="ifund-workspace-utility inline-flex min-h-11 items-center gap-2 px-3 text-xs font-semibold" aria-label="Visit IFund Help Center">
              <LifeBuoy className="h-4 w-4" />
              <span className="hidden sm:inline">Help Center</span>
            </Link>
            {user && (
              <Link to="/create" className="hidden lg:inline-flex min-h-10 items-center gap-2 rounded-full bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800" aria-label="Create a campaign">
                New campaign <ArrowUpRight className="h-4 w-4" />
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
              <div key={pathname} className="ifund-page-settle"><Outlet /></div>
            </ErrorBoundary>
          </motion.div>
        </AnimatePresence>
        <QuickActions user={user} />
        <BackToTop />
        {!pathname.startsWith("/campaign/") && !pathname.startsWith("/campaigns/") && !pathname.startsWith("/workspace/campaign/") && <PlatformSupportHostedButton />}
        <LegalFooter />
      </div>
    </div>
  );
}
