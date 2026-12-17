import { Link } from "react-router-dom";
import { Image } from "@/components/ui/image";
import { FALLBACK_IMAGE } from "@/components/brand/brand";
import { hapticTap } from "@/lib/haptics";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";

const isVideo = (url = "") => /\.(mp4|webm|ogg|mov|m4v)(\?|$)/i.test(url);

// A campaign-picker selection row shows JUST the campaign image and title.
// Status, check counts, story length, goals, categories and summaries live on
// the campaign's own detail/edit page, never in the picker list. The row stays
// tappable: as a button it selects the campaign (onSelect), as a link it
// navigates to the campaign (to). The image is decorative — the adjacent title
// text names the campaign — so it carries an empty alt.
export default function CampaignPickerRow({ campaign, selected = false, onSelect, to, controlsId = "", className = "" }) {
  const prefersReducedMotion = usePrefersReducedMotion();
  const title = campaign?.title || "Untitled campaign";
  const coverUrl = campaign?.cover_image_url || "";
  const media = isVideo(coverUrl)
    ? <video src={coverUrl} muted loop playsInline autoPlay={!prefersReducedMotion} preload="metadata" aria-hidden="true" tabIndex={-1} className="h-full w-full object-cover" />
    : <Image src={coverUrl || FALLBACK_IMAGE} alt="" className="h-full w-full object-cover" />;
  const inner = <>
    <span className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-muted" aria-hidden="true">{media}</span>
    <span className="min-w-0 flex-1 truncate text-left text-base font-semibold text-foreground">{title}</span>
  </>;
  const sharedClass = `ifund-interactive flex min-h-16 w-full items-center gap-3 rounded-xl border px-3 py-2 transition hover:border-cyan-500/60 hover:bg-accent/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-500 ${selected ? "border-cyan-500/60 bg-accent/40" : "border-border bg-card"} ${className}`;
  if (to) {
    return <Link to={to} onClick={() => hapticTap()} aria-current={selected ? "true" : undefined} className={sharedClass}>{inner}</Link>;
  }
  // Selecting a row discloses that campaign's detail panel below the list,
  // so the row is a disclosure button: aria-expanded is the selection state
  // and aria-controls names the panel (passed as controlsId by the list).
  return <button type="button" onClick={() => { hapticTap(); onSelect?.(campaign); }}
    aria-expanded={selected} aria-controls={controlsId || undefined} className={sharedClass}>{inner}</button>;
}
