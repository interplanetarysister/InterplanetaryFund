import { Link } from "react-router-dom";

// Legal footer — copyright, disclaimer, and trust page links shown at the bottom of the platform.
// tone="light" (default) uses the theme tokens: for pages on bg-background,
// foreground/80 is 7.66:1 on white. tone="dark" is for pages whose root is a
// hardcoded dark background (Home, bg-[#080c18]): the theme tokens are dark
// in light mode, so foreground/80 would be 1.23:1 there — effectively
// invisible. The dark tone uses fixed light colours instead (slate-300 links
// 13.14:1, slate-400 body 7.61:1 on #080c18), readable in either theme.
export default function LegalFooter({ tone = "light" }) {
  const dark = tone === "dark";
  const bodyClass = dark ? "text-slate-400" : "text-muted-foreground";
  const linkClass = dark
    ? "text-slate-300 hover:text-white"
    : "text-foreground/80 hover:text-foreground";
  return (
    <footer className={`text-center text-xs ${bodyClass} py-4 px-4 border-t border-border`}>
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
        <Link to="/help" className={`inline-flex min-h-11 items-center ${linkClass} transition-colors`}>Help & Legal</Link>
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
