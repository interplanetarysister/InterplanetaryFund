import React from "react";
import { NavLink, useLocation } from "react-router-dom";
import { Bot, Compass, FolderKanban, PlusCircle, User } from "lucide-react";
import { BOTTOM_TABS } from "@/lib/navModel.mjs";
import { owningNavigationTab } from "@/lib/navigation";
import { hapticTap } from "@/lib/haptics";

// A single mobile tab bar shared by the public home, web app and installed
// PWA. UX Slice 3 (owner plan): Discover, Create, My Campaigns, AI Team,
// Profile — the five most likely intents. Destinations/labels live in
// lib/navModel.mjs; icons stay here.
const TAB_ICONS = { compass: Compass, plus: PlusCircle, folder: FolderKanban, bot: Bot, user: User };
export const IFUND_BOTTOM_TABS = BOTTOM_TABS.map((tab) => ({ ...tab, icon: TAB_ICONS[tab.icon] }));
// Only Discover is public; the rest route signed-out visitors to register
// with a return target, exactly as the previous bar did.
const PUBLIC_BOTTOM = ["/discover"];
export default function MobileBottomNav({ user, onNavigate }) {
  const { pathname } = useLocation();
  const active = owningNavigationTab(pathname, !!user);
  return <nav aria-label="Bottom navigation" className="ifund-mobile-nav md:hidden fixed inset-x-0 bottom-0 z-40 flex pb-safe">
    {IFUND_BOTTOM_TABS.map(({ to, label, icon: Icon }) => {
      const destination = user || PUBLIC_BOTTOM.includes(to)
        ? to : `/register?returnTo=${encodeURIComponent(to)}`;
      const selected = active === to;
      return <NavLink key={to} to={destination} end onClick={() => { hapticTap(); onNavigate?.(); }}
        aria-current={selected ? "page" : undefined}
        className="ifund-bottom-tab flex flex-1 min-w-0 flex-col items-center justify-center gap-0.5 py-2 min-h-[48px] text-xs font-semibold">
        <Icon className="w-5 h-5 shrink-0" strokeWidth={1.75} />
        <span className="max-w-full truncate px-0.5 text-center">{label}</span>
      </NavLink>;
    })}
  </nav>;
}
