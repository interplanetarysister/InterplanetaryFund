import CosmicPhotoCredit from "@/components/cosmic/CosmicPhotoCredit";
import { photoForPath } from "@/lib/cosmicPhotos.mjs";
import { Link, useLocation } from "react-router-dom";

// Legal footer — copyright, disclaimer, and trust page links shown at the bottom of the platform.
// tone="light" (default) uses the theme tokens: foreground/80 is 7.66:1 on
// white and ivory-on-dark in dark mode. tone="dark" is only for a root that
// is genuinely hardcoded dark in both themes. Home is NOT such a page: its
// effective root background is the theme-aware .ifund-public surface (light
// pastel in light mode, overriding bg-[#080c18]), where the dark tone's
// slate-300 links measured 1.37:1 — Home uses the default tone.
export default function LegalFooter({ tone = "light" }) {
  const { pathname } = useLocation();
  const dark = tone === "dark";
  const bodyClass = dark ? "text-slate-400" : "text-muted-foreground";
  const linkClass = dark
    ? "text-slate-300 hover:text-white"
    : "text-foreground/80 hover:text-foreground";
  return (
    <footer className={`text-center text-xs ${bodyClass} py-4 px-4 border-t border-border`}>
      <CosmicPhotoCredit photoKey={photoForPath(pathname)} className="mb-2" />
      <div className="flex flex-wrap items-center justify-center gap-2 mb-1">
        <Link to="/our-story" className={`inline-flex min-h-11 items-center ${linkClass} transition-colors`}>Our Story</Link>
        <span>·</span>
        <Link to="/about" className={`inline-flex min-h-11 items-center ${linkClass} transition-colors`}>About</Link>
        <span>·</span>
        <Link to="/contact" className={`inline-flex min-h-11 items-center ${linkClass} transition-colors`}>Contact</Link>
        <span>·</span>
        <Link to="/terms" className={`inline-flex min-h-11 items-center ${linkClass} transition-colors`}>Terms</Link>
        <span>·</span>
        <Link to="/privacy" className={`inline-flex min-h-11 items-center ${linkClass} transition-colors`}>Privacy</Link>
        <span>·</span>
        <Link to="/health-privacy" className={`inline-flex min-h-11 items-center ${linkClass} transition-colors`}>Health Privacy</Link>
        <span>·</span>
        <Link to="/legal" className={`inline-flex min-h-11 items-center ${linkClass} transition-colors`}>Help & Legal</Link>
        <span>·</span>
        <Link to="/community-guidelines" className={`inline-flex min-h-11 items-center ${linkClass} transition-colors`}>Community Guidelines</Link>
        <span>·</span>
        <Link to="/ai-use-disclosure" className={`inline-flex min-h-11 items-center ${linkClass} transition-colors`}>AI Use</Link>
        <span>·</span>
        <Link to="/download" className={`inline-flex min-h-11 items-center ${linkClass} transition-colors`}>Get the app</Link>
        <span>·</span>
        <Link to="/templates" className={`inline-flex min-h-11 items-center ${linkClass} transition-colors`}>Templates</Link>
      </div>
      © 2026 <Link to="/help/copyright-and-intellectual-property"
        className={`inline-flex min-h-11 items-center ${linkClass} underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary`}
        aria-label="Interplanetary Fund copyright and intellectual property information">Interplanetary Fund</Link>
      {" · "}All rights reserved ·{" "}
      <span className="italic">Donations are voluntary and may not reach campaign goals.</span>
    </footer>
  );
}
