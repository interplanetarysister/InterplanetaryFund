import React, { useState, useEffect, useRef } from "react";
import { Outlet, Link, useLocation, useNavigate } from "react-router-dom";
import { LayoutDashboard, Compass, CalendarDays, PlusCircle, HeartHandshake, MessageSquare, Sparkles, Users, Building2, BarChart3, Server, Menu, X, User, CreditCard, Wallet, Link2, MailOpen, Heart, ChevronLeft, ChevronRight, ChevronDown, Globe2, Bot, Satellite, Plug, Radio, BookOpen, House, CircleHelp, Leaf, FolderKanban, Orbit } from "lucide-react";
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
import HubbleArt from "@/components/cosmic/HubbleArt";
import { hapticsEnabled, setHapticsEnabled, hapticSurface } from "@/lib/haptics";
import { navigationBackFallback, canReturnWithinApp } from "@/lib/navigation";
import { helpPathForLocation } from "@/lib/helpCenter";
import { pageTitle } from "@/lib/pageMeta.mjs";
import { useAuthSession } from "@/hooks/useAuthSession";
import { useAdminAccess } from "@/hooks/useAdminAccess";
import { useSuperAdminAccess } from "@/hooks/useSuperAdminAccess";
import { LifeBuoy, Bell, Search, Rocket } from "lucide-react";
import { authClient } from "@/api/auth";
import { loadNotifications } from "@/lib/notifications";
import { getPlanetWallet } from "@/lib/planetApi";
import { PRIMARY_NAV, MORE_NAV, ADMIN_NAV, PUBLIC_PRIMARY_NAV, PUBLIC_MORE_NAV, NAV_SECTIONS, PUBLIC_NAV_SECTIONS, sectionItems, isNavItemActive, sectionHasActive, workspaceSection } from "@/lib/navModel.mjs";

// UX Slice 3: nav destinations live in lib/navModel.mjs (pure + tested):
// 14 primary items, the rest behind collapsible "More"/"Administration"
// headers, every item pointing at its final non-redirect route with a
// plain-language label. Icons stay here, keyed by the model's icon name.
const NAV_ICONS = {
  dashboard: LayoutDashboard, compass: Compass, plus: PlusCircle, folder: FolderKanban,
  orbit: Orbit, sparkles: Sparkles, bot: Bot, message: MessageSquare, media: Sparkles,
  users: Users, calendar: CalendarDays, mail: MailOpen, user: User, help: CircleHelp,
  "heart-handshake": HeartHandshake, building: Building2, chart: BarChart3, radio: Radio,
  news: Radio, globe: Globe2, leaf: Leaf, wallet: Wallet, heart: Heart, book: BookOpen,
  link: Link2, card: CreditCard, satellite: Satellite, server: Server, plug: Plug, house: House,
};
const withIcons = (items) => items.map((item) => ({ ...item, icon: NAV_ICONS[item.icon] || Compass }));
const primaryNavItems = withIcons(PRIMARY_NAV);
const moreNavItems = withIcons(MORE_NAV);
const adminNavItems = withIcons(ADMIN_NAV);
const publicNavItems = withIcons(PUBLIC_PRIMARY_NAV);
const publicMoreNavItems = withIcons(PUBLIC_MORE_NAV);
// Flat list kept for backward-compatible lookups (page icon, titles).
const navItems = [...primaryNavItems, ...moreNavItems, ...adminNavItems];



export default function Layout() {
  const prefersReducedMotion = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [rail, setRail] = useState(() => { try { return window.localStorage.getItem("ifund-sidebar-rail") === "1"; } catch { return false; } });
  const toggleRail = () => setRail((v) => { try { window.localStorage.setItem("ifund-sidebar-rail", v ? "0" : "1"); } catch { /* ignore */ } return !v; });
  const drawerCloseRef = useRef(null);
  const menuButtonRef = useRef(null);
  // Collapsible "More"/"Administration" headers: closed by default, but a
  // section containing the current page always renders open so the active
  // item is never hidden. Rail (icon-only) mode shows every item.
  const [openSections, setOpenSections] = useState({});
  const [hapticsOn, setHapticsOn] = useState(() => hapticsEnabled());
  const toggleHaptics = () => { const next = !hapticsOn; setHapticsEnabled(next); setHapticsOn(next); if (next) hapticSurface(); };
  const toggleSection = (key) => setOpenSections((v) => ({ ...v, [key]: !v[key] }));
  // Session-aware navigation. The status is a client hint only; every
  // protected read and write is still enforced by Supabase row level security.
  const { status: sessionStatus, user } = useAuthSession();
  // Until the session resolves, render the public nav: member items must
  // never flash in (or swap out) while auth state is still loading.
  const sessionResolved = sessionStatus !== "loading";
  const showMemberNav = sessionResolved && !!user;
  const isAdmin = useAdminAccess(user) === "admin";
  const isSuperAdmin = useSuperAdminAccess(user) === "super-admin";
  // The Story writing workspace is implemented; do not hide it behind an
  // unverified direct agent advisory chat. Individual agent capabilities remain
  // described accurately on the destination page.
  const hasAiAgents = true;
  const { pathname, search, hash } = useLocation();
  // Media Studio is one fixed no-scroll screen (owner direction
  // 2026-12-20): on this route the page container never scrolls and the
  // support card / legal footer / floating quick actions do not render
  // below the editor — tab panels scroll internally instead.
  const isMediaStudio = pathname === "/media-studio" || pathname === "/media-studio/";
  // Orbit Shorts is a full-screen vertical feed on mobile (owner
  // direction 2026-12-20): the page container does not scroll there,
  // the clip fills the screen between the social tabs and the bottom
  // nav, and swipe/arrows move between clips. Desktop keeps scrolling.
  const isShortsFeed = (pathname === "/social" || pathname === "/social/")
    && new URLSearchParams(search).get("tab") === "shorts";
  const isFullScreenRoute = isMediaStudio || isShortsFeed;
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
  const section = workspaceSection(pathname, showMemberNav);
  const navigate = useNavigate();
  const [searchQuery, setSearchQuery] = useState("");
  const searchRef = useRef(null);
  const [unreadTransmissions, setUnreadTransmissions] = useState(null);
  const [orbit, setOrbit] = useState(null);
  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault(); searchRef.current?.focus(); searchRef.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    // Resizing to desktop while open must not leave a scroll-locked
    // page with focus on a hidden close button.
    const desktopQuery = window.matchMedia("(min-width: 768px)");
    const onDesktop = (e) => { if (e.matches) setOpen(false); };
    desktopQuery.addEventListener?.("change", onDesktop);
    return () => {
      window.removeEventListener("keydown", onKey);
      desktopQuery.removeEventListener?.("change", onDesktop);
    };
  }, []);
  // Real Transmissions unread count + Your Orbit data. Failures stay
  // honest: count hidden, orbit card shows "unavailable", never invented.
  useEffect(() => {
    if (!showMemberNav) { setUnreadTransmissions(null); setOrbit(null); return; }
    let active = true;
    loadNotifications(authClient())
      .then((items) => { if (active) setUnreadTransmissions(items.filter((i) => !i.read).length); })
      .catch(() => { if (active) setUnreadTransmissions(null); });
    (async () => {
      const wallet = await getPlanetWallet().catch(() => null);
      let plan = null;
      try {
        const { data } = await authClient().auth.getSession();
        const token = data?.session?.access_token;
        if (token) {
          const res = await fetch("/api/payments/subscriptions/status", { cache: "no-store", headers: { authorization: "Bearer " + token } });
          const body = await res.json().catch(() => ({}));
          if (res.ok && body.ok !== false) plan = body.subscription || null;
        }
      } catch { plan = null; }
      if (active) setOrbit({ wallet, plan, ready: true });
    })();
    return () => { active = false; };
  }, [showMemberNav, user?.id]);
  const planLabel = orbit?.plan?.tier === "unlimited" ? "Unlimited · 1% withdrawal fee"
    : orbit?.plan?.tier === "basic" ? "Premium · 3% withdrawal fee"
    : orbit?.ready ? "Free · 7% withdrawal fee" : null;
  const isRoot = ["/", "/dashboard", "/discover", "/social", "/inbox", "/mail", "/messaging",
    "/profile", "/community", "/help", "/globe", "/campaigns", "/agents", "/social"].includes(pathname);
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
      const items = Array.from(drawer?.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),summary,[tabindex]:not([tabindex="-1"])') || [])
        .filter((el) => el.offsetParent !== null || el === document.activeElement);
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
      // Focus returns to the menu button that opened the drawer (or
      // whatever had focus before), never to the unmounted close button.
      const target = previouslyFocused?.isConnected && previouslyFocused !== document.body
        ? previouslyFocused : menuButtonRef.current;
      target?.focus?.({ preventScroll: true });
    };
  }, [open]);

  const visibleAdminItems = adminNavItems.filter((item) =>
    item.access === "super" ? isSuperAdmin : (isAdmin || isSuperAdmin));
  const renderNavLink = ({ to, label, sub, icon: Icon }) => {
    const active = isNavItemActive(to, pathname, search, hash);
    const accessible = sub ? `${label} — ${sub}` : label;
    return (
      <Link key={to} to={to} aria-label={accessible} title={accessible}
        aria-current={active ? "page" : undefined}
        onClick={() => setOpen(false)}
        className="ifund-nav-link flex min-h-11 min-w-0 items-center gap-2.5 px-3 py-2.5 text-sm font-semibold">
        <span className="ifund-nav-icon"><Icon className="w-5 h-5 shrink-0" strokeWidth={1.85} aria-hidden="true" /></span>
        <span className="ifund-nav-label flex min-w-0 flex-col leading-tight"><span>{label}</span>{sub && <span className="ifund-nav-sub">{sub}</span>}</span>
        <ChevronRight className="ifund-nav-chevron h-4 w-4" aria-hidden="true" />
      </Link>
    );
  };
  // instance ("desktop" | "drawer") namespaces every collapsible id and
  // its open-state, so the two mounted navs never duplicate an id and
  // aria-controls always points at the section in the same nav.
  const renderCollapsible = (instance, key, label, items, railMode, sub) => {
    if (!items.length) return null;
    const sectionKey = `${instance}-${key}`;
    const expanded = railMode || openSections[sectionKey] || sectionHasActive(items, pathname, search, hash);
    return (
      <div key={key} data-ifund-nav-group={label}>
        {!railMode && (
          <button type="button" aria-expanded={expanded} aria-controls={`ifund-nav-${sectionKey}`}
            onClick={() => toggleSection(sectionKey)}
            className="ifund-nav-section-toggle flex min-h-11 min-w-0 items-center gap-2.5 px-3 py-2.5 text-sm font-bold">
            <span className="ifund-nav-label flex min-w-0 flex-col leading-tight"><span>{label}</span>{sub && <span className="ifund-nav-sub">{sub}</span>}</span>
            <ChevronDown className="ifund-nav-section-chevron ifund-nav-chevron h-4 w-4" aria-hidden="true" />
          </button>
        )}
        {expanded && (
          <div id={`ifund-nav-${sectionKey}`} className="flex flex-col gap-1.5 pt-1.5">
            {items.map(renderNavLink)}
          </div>
        )}
      </div>
    );
  };
  const renderNav = (instance, railMode, footer = null) => (
    <ScrollableNav>
      {!showMemberNav ? (
        <div className="flex flex-col gap-1.5 px-1" data-session-status={sessionStatus} aria-busy={!sessionResolved || undefined}>
          {PUBLIC_NAV_SECTIONS.map((sec) => renderCollapsible(instance, sec.key, sec.label,
            sectionItems(sec, [...publicNavItems, ...publicMoreNavItems]), railMode, sec.sub))}
        </div>
      ) : (
        <div className="flex flex-col gap-1.5 px-1">
          {NAV_SECTIONS.map((sec) => renderCollapsible(instance, sec.key, sec.label,
            sectionItems(sec, [...primaryNavItems, ...moreNavItems]).filter(({ to }) => to !== "/agents" || hasAiAgents), railMode, sec.sub))}
          {(isAdmin || isSuperAdmin) && renderCollapsible(instance, "administration", "Administration", visibleAdminItems, railMode, "Admin tools")}
        </div>
      )}
      {footer}
    </ScrollableNav>
  );
  const yourOrbit = (
    <div className="ifund-your-orbit mx-3 mb-4 mt-3 shrink-0" aria-label="Your Orbit">
      {showMemberNav ? (<>
        <p className="ifund-nav-label text-xs font-bold uppercase tracking-[.14em]">Your Orbit</p>
        <p className="ifund-nav-label mt-1 text-sm"><span className="ifund-tabular font-bold">{orbit?.wallet ? orbit.wallet.balance : "—"}</span> planets <span className="opacity-80">(points only, never cash)</span></p>
        <p className="ifund-nav-label mt-0.5 text-xs opacity-90">{planLabel || "Checking your plan…"}</p>
        <Link to="/plans" className="ifund-nav-label mt-1 inline-flex min-h-11 items-center text-xs font-semibold underline underline-offset-4">Warp Plans — plans &amp; pricing</Link>
        <button type="button" onClick={toggleHaptics} aria-pressed={hapticsOn} className="ifund-nav-label mt-1 flex min-h-11 items-center text-xs font-semibold underline underline-offset-4">Haptic feedback: {hapticsOn ? "on" : "off"}</button>
      </>) : (<>
        <p className="ifund-nav-label text-xs font-bold uppercase tracking-[.14em]">Your Orbit</p>
        <p className="ifund-nav-label mt-1 text-sm">Sign in to see your planets and plan.</p>
        <Link to="/login" className="ifund-nav-label mt-1 inline-flex min-h-11 items-center text-xs font-semibold underline underline-offset-4">Log in</Link>
      </>)}
    </div>
  );

  return (
    <div className="ifund-shell h-dvh w-full min-w-0 overflow-hidden bg-background text-foreground flex flex-col md:flex-row">
      <aside id="ifund-desktop-sidebar" aria-label="IFund sidebar" data-rail={rail ? "true" : "false"} className={`ifund-sidebar ifund-glass-sidebar ifund-desktop-sidebar hidden md:flex relative self-stretch shrink-0 flex-col py-6 z-40 ${rail ? "ifund-rail" : ""}`}>
        <div className="px-3 mb-5">
          <div className="flex items-center justify-between gap-2">
            <Link to={showMemberNav ? "/dashboard" : "/"} className="min-h-11 min-w-0 flex items-center gap-2 cursor-pointer" aria-label={showMemberNav ? "Go to dashboard" : "Go home"}>
              <BrandLogo size="sm" showName={false} />
              <span className="ifund-nav-label flex flex-col leading-tight"><span className="font-display text-sm font-bold text-foreground">IFund <Leaf className="inline h-3.5 w-3.5" aria-hidden="true" /></span><span className="ifund-nav-sub">Mission Control</span></span>
            </Link>
            <ThemeToggle className="ifund-sidebar-theme min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl p-2" />
          </div>
          <p className="ifund-nav-label mt-3 font-display text-base brand-gradient-text">{SLOGAN}</p>
          <button type="button" onClick={toggleRail} aria-expanded={!rail} aria-controls="ifund-desktop-sidebar" aria-label={rail ? "Expand sidebar" : "Collapse sidebar to icons"} className="ifund-tap mt-3 inline-flex min-h-11 items-center gap-2 rounded-xl border border-current/15 px-3 text-sm font-semibold"><ChevronLeft className={`h-4 w-4 transition-transform duration-200 ${rail ? "rotate-180" : ""}`} aria-hidden="true" /><span className="ifund-nav-label">Collapse</span></button>
        </div>
        {renderNav("desktop", rail, (<>
          <HubbleArt surface="sidebar" decorative className="ifund-sidebar-art ifund-art-integrated">{yourOrbit}</HubbleArt>
        </>))}
      </aside>

      <header className="ifund-mobile-header md:hidden sticky top-0 z-40 flex min-w-0 items-center justify-between gap-2 px-3 py-3 pt-safe">
        {/* Brand box owns the leftover width (flex-1 + min-w-0) and the
            action cluster is shrink-0, so the wordmark can shrink/wrap
            inside its own box but never slide under the bell. */}
        <div className="flex min-w-0 flex-1 items-center gap-1">
          <button ref={menuButtonRef} onClick={() => setOpen(true)} aria-haspopup="dialog" aria-expanded={open} aria-controls="mobile-menu"
                  className="ifund-header-action p-2 min-w-[44px] min-h-[44px] flex items-center justify-center"
                  aria-label="Open navigation"><Menu className="w-5 h-5" aria-hidden="true" /></button>
          {!isRoot && (
            <button onClick={goBack} aria-label="Back" className="ifund-header-action p-2 -ml-1 min-w-[44px] min-h-[44px] flex items-center justify-center transition-colors">
              <ChevronLeft className="w-6 h-6" aria-hidden="true" />
            </button>
          )}
          <Link to={showMemberNav ? "/dashboard" : "/"} className="min-h-11 min-w-0 flex items-center overflow-hidden cursor-pointer" aria-label={showMemberNav ? "Go to dashboard" : "Go home"}>
            {/* Smaller + wrapping (not truncating) on narrow phones:
                "Interplanetary / Fund" on two lines fits 320px beside
                menu + bell + theme; one line from 430px up. */}
            <BrandLogo size="sm" showName={isRoot} className="min-w-0" nameClassName="ifund-brand-title min-w-0 text-[13px] leading-[1.05] [overflow-wrap:anywhere] min-[430px]:text-[15px]" />
          </Link>
          {!isRoot && <span className="font-display ifund-mobile-title min-w-0 flex-1 truncate text-lg">{pageTitle(pathname, search)}</span>}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {showMemberNav && <Link to="/notifications" className="ifund-header-action relative min-w-[44px] min-h-[44px] flex items-center justify-center" aria-label={unreadTransmissions ? `Transmissions — notifications, ${unreadTransmissions} unread` : "Transmissions — notifications"}><Bell className="h-5 w-5" aria-hidden="true" />{unreadTransmissions > 0 && <span className="ifund-transmission-badge">{unreadTransmissions > 99 ? "99+" : unreadTransmissions}</span>}</Link>}
          {/* Help stays one tap away in the drawer nav; below 430px its
              header slot is what squeezed the brand under the bell. */}
          <Link to={helpPathForLocation(pathname)} className="ifund-header-action min-w-[44px] min-h-[44px] hidden items-center justify-center min-[430px]:flex" aria-label="Visit IFund Help Center"><LifeBuoy className="h-5 w-5" aria-hidden="true" /></Link>
          <ThemeToggle className="ifund-header-action min-w-[44px] min-h-[44px] flex items-center justify-center" />
        </div>
      </header>
      <OfflineBanner />
      {open && (
        <>
          <div className="ifund-drawer-backdrop md:hidden fixed inset-0 z-[60] bg-slate-950/25 backdrop-blur-[1px]" onClick={() => setOpen(false)} aria-hidden="true" />
          <div id="mobile-menu" role="dialog" aria-modal="true" aria-label="IFund navigation"
               className="ifund-sidebar ifund-glass-sidebar ifund-drawer md:hidden fixed inset-y-0 left-0 z-[70] pt-safe pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-2xl flex flex-col overflow-hidden">
            <div className="flex shrink-0 items-center justify-between gap-2 px-3 py-3 border-b border-current/10">
              <span className="font-display text-base font-bold">Mission Control</span>
              <button type="button" ref={drawerCloseRef} onClick={() => setOpen(false)} className="ifund-sidebar-theme min-h-11 min-w-11 rounded-xl p-3" aria-label="Close navigation"><X className="w-5 h-5" aria-hidden="true" /></button>
            </div>
            {/* Account always reachable without the floating pill
                (hidden below lg): signed-in profile, signed-out login. */}
            <Link to={showMemberNav ? "/profile" : "/login"} onClick={() => setOpen(false)}
              className="ifund-drawer-account flex shrink-0 min-h-11 items-center gap-2 px-4 py-2.5 text-sm font-bold border-b border-current/10"
              aria-label={showMemberNav ? "Account — my profile and settings" : "Log in to Interplanetary Fund"}>
              <User className="h-4 w-4" aria-hidden="true" /> {showMemberNav ? "Account" : "Log in"}
            </Link>
            {renderNav("drawer", false, (<>
              <HubbleArt surface="sidebar" decorative className="ifund-sidebar-art ifund-art-integrated">{yourOrbit}</HubbleArt>
            </>))}
          </div>
        </>
      )}

      <MobileBottomNav user={showMemberNav ? user : null} onNavigate={() => setOpen(false)} />

      {/* Scroll container only: each routed page owns the single main
          landmark, and LegalFooter below is its sibling so it renders as
          the top-level contentinfo instead of nesting inside main. */}
      <div id="main-content" tabIndex={-1} data-page-scroll className={`ifund-experience ifund-stage flex-1 min-h-0 w-full min-w-0 overflow-x-hidden overscroll-y-contain bg-background text-foreground ${isMediaStudio ? "ifund-studio-route overflow-hidden" : isShortsFeed ? "ifund-shorts-route overflow-hidden pb-[calc(4.75rem+env(safe-area-inset-bottom))] md:overflow-y-auto md:pb-28" : "pb-[calc(9rem+env(safe-area-inset-bottom))] md:pb-28 overflow-y-auto"}`}>
        <CosmicEventBackground event={eventForPath(pathname)} />
        <div className="ifund-workspace-bar ifund-command-bar hidden shrink-0 md:flex sticky top-0 z-20 items-center gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-3 min-w-0 shrink-0">
            <span className="ifund-page-icon" aria-hidden="true"><PageIcon className="w-5 h-5" strokeWidth={1.85} /></span>
            <div className="min-w-0">
              <p className="ifund-workspace-kicker">{section} · All systems nominal</p>
              <p className="ifund-workspace-title truncate">{title}</p>
            </div>
          </div>
          <form role="search" className="ifund-command-search mx-auto hidden min-w-0 flex-1 max-w-md lg:flex"
            onSubmit={(e) => { e.preventDefault(); const q = searchQuery.trim(); navigate(q ? `/discover?q=${encodeURIComponent(q)}` : "/discover"); }}>
            <label className="sr-only" htmlFor="ifund-command-search">Search missions — discover campaigns</label>
            <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
            <input id="ifund-command-search" ref={searchRef} value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)} type="search"
              placeholder="Search missions…" autoComplete="off" inputMode="search" />
            <kbd aria-hidden="true">⌘K</kbd>
          </form>
          <div className="flex shrink-0 items-center gap-2">
            <button type="button" className="ifund-nexus-pill inline-flex min-h-11 items-center gap-2 px-3 text-xs font-bold"
              aria-label="ZENITH online — chat with ZENITH, your IFund agent"
              onClick={() => window.dispatchEvent(new CustomEvent("ifund-open-agent", { detail: { agent: "nexus" } }))}>
              <span className="ifund-nexus-dot" aria-hidden="true" /> ZENITH online
            </button>
            {showMemberNav && (
              <Link to="/notifications" className="ifund-workspace-utility relative inline-flex min-h-11 min-w-11 items-center justify-center px-2"
                aria-label={unreadTransmissions ? `Transmissions — notifications, ${unreadTransmissions} unread` : "Transmissions — notifications"}>
                <Bell className="h-5 w-5" aria-hidden="true" />
                {unreadTransmissions > 0 && <span className="ifund-transmission-badge">{unreadTransmissions > 99 ? "99+" : unreadTransmissions}</span>}
              </Link>
            )}
            <Link to={helpPathForLocation(pathname)} className="ifund-workspace-utility inline-flex min-h-11 items-center gap-2 px-3 text-xs font-semibold" aria-label="Visit IFund Help Center">
              <LifeBuoy className="h-4 w-4" aria-hidden="true" />
              <span className="hidden xl:inline">Help Center</span>
            </Link>
            <Link to="/create" className="inline-flex min-h-11 items-center gap-2 rounded-full bg-cyan-300 px-4 text-xs font-bold text-slate-950 hover:bg-cyan-200" aria-label="Launch Campaign — create a campaign">
              <Rocket className="h-4 w-4" aria-hidden="true" /> Launch Campaign
            </Link>
            <Link to={showMemberNav ? "/profile" : "/login"} className="ifund-workspace-utility inline-flex min-h-11 items-center gap-2 px-3 text-xs font-semibold"
              aria-label={showMemberNav ? `Ship Settings — my profile${planLabel ? `, ${planLabel}` : ""}` : "Log in"}>
              <User className="h-4 w-4" aria-hidden="true" />
              <span className="hidden xl:inline">{showMemberNav ? (planLabel ? planLabel.split(" ·")[0] : "Account") : "Log in"}</span>
            </Link>
          </div>
        </div>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={pathname}
            initial={prefersReducedMotion ? false : { opacity: 0, x: "100%" }}
            animate={{ opacity: 1, x: 0 }}
            exit={prefersReducedMotion ? { opacity: 1, x: 0 } : { opacity: 0, x: "100%" }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.25, ease: "easeOut" }}
            className={`relative z-10 w-full min-w-0 max-w-full overflow-x-hidden ${isFullScreenRoute ? "flex min-h-0 flex-1 flex-col" : ""}`}
          >
            <ErrorBoundary key={pathname}>
              <div key={pathname} className={`ifund-page-settle ${isFullScreenRoute ? "flex min-h-0 flex-1 flex-col" : ""}`}><Outlet /></div>
            </ErrorBoundary>
          </motion.div>
        </AnimatePresence>
        {!isFullScreenRoute && <QuickActions user={showMemberNav ? user : null} />}
        {!isFullScreenRoute && <BackToTop />}
        {/* /donate renders its own platform-support card in-page; the
            footer card there duplicated it (audit 2026-12-16). Media
            Studio is a fixed screen: no support card or footer below it. */}
        {!isFullScreenRoute && !pathname.startsWith("/campaign/") && !pathname.startsWith("/campaigns/") && !pathname.startsWith("/workspace/campaign/") && pathname !== "/donate" && pathname !== "/donate/" && <PlatformSupportHostedButton />}
        {!isFullScreenRoute && <LegalFooter />}
      </div>
    </div>
  );
}
