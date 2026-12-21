import React from "react";
import { Link, useLocation } from "react-router-dom";
import { Bot, Compass, FolderKanban, House, PlusCircle, Users } from "lucide-react";
import { BOTTOM_TABS, PUBLIC_BOTTOM_TABS } from "@/lib/navModel.mjs";
import { isCurrentTabActivation, owningNavigationTab } from "@/lib/navigation";
import { hapticTap, isTactileActivation } from "@/lib/haptics";

// A single mobile tab bar shared by the public home, web app and installed
// PWA. Signed-in (UX Slice 3 owner plan): Discover, Create, My Campaigns,
// AI Team, Profile. Signed-out: public labels only — Discover, Create,
// AI Team (the public /agents page), Help, Log in — so visitors are never
// shown member tabs or forced through register to reach a public page.
// Destinations/labels live in lib/navModel.mjs; icons stay here.
const TAB_ICONS = { compass: Compass, plus: PlusCircle, house: House, bot: Bot, folder: FolderKanban, users: Users };
export const IFUND_BOTTOM_TABS = BOTTOM_TABS.map((tab) => ({ ...tab, icon: TAB_ICONS[tab.icon] }));
export const IFUND_PUBLIC_BOTTOM_TABS = PUBLIC_BOTTOM_TABS.map((tab) => ({ ...tab, icon: TAB_ICONS[tab.icon] }));
export default function MobileBottomNav({ user, onNavigate }) {
  const { pathname } = useLocation();
  const active = owningNavigationTab(pathname, !!user);
  const tabs = user ? IFUND_BOTTOM_TABS : IFUND_PUBLIC_BOTTOM_TABS;
  return <nav aria-label="Bottom navigation" className="ifund-mobile-nav ifund-dock md:hidden fixed inset-x-0 bottom-0 z-40 flex pb-safe">
    {tabs.map(({ to, label, sub, icon: Icon }) => {
      const selected = active === to;
      return <Link key={to} to={to} onClick={(event) => {
          if (!isCurrentTabActivation(event)) return;
          if (isTactileActivation(event)) hapticTap();
          onNavigate?.();
          // NEXUS tab opens the one chat panel (replacement for the
          // floating Ask NEXUS pill, hidden below lg) while still
          // landing on the real /agents page behind it.
          if (to === "/agents") window.dispatchEvent(new CustomEvent("ifund-open-agent", { detail: { agent: "nexus" } }));
        }}
        aria-current={selected ? "page" : undefined} aria-label={sub ? `${label} — ${sub}` : label} title={sub || label}
        className="ifund-bottom-tab flex flex-1 min-w-0 flex-col items-center justify-center gap-0.5 px-0.5 py-1.5 min-h-[56px] text-[11px] font-semibold">
        <Icon className="w-5 h-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        {/* Never truncate: at 320px each of 5 tabs is ~64px, too narrow for
            "My Campaigns" on one 12px line. 11px + wrapping puts it on two
            full lines ("My" / "Campaigns"); the 56px min-height fits icon +
            two label lines and stays well over the 44px target minimum. */}
        <span className="max-w-full text-center leading-[1.15] [overflow-wrap:anywhere]">{label}</span>
      </Link>;
    })}
  </nav>;
}
