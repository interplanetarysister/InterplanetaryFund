import { Link } from "react-router-dom";
import {
  ArrowRight,
  AudioLines,
  Clapperboard,
  File,
  FileText,
  FolderOpen,
  Image as ImageIcon,
} from "lucide-react";
import { MEDIA_LIBRARY_HREF, mediaKindMeta } from "@/lib/mediaStudio.mjs";

// Shared media-library affordances (owner directive 2026-12-16): every
// place media is created shows an obviously clickable link to the real
// library (Media Studio Stage 4 · Library), and every saved item carries
// a small color-coded type icon — plus a real thumbnail where a viewable
// URL exists. Private R2 items have no public URL, so they get the icon
// chip only; nothing here invents a preview.

const KIND_ICONS = {
  video: Clapperboard,
  image: ImageIcon,
  audio: AudioLines,
  document: FileText,
  file: File,
};

/** Small color-coded type icon for one saved item. Decorative: the item's
 *  text label next to it carries the meaning for screen readers. */
export function MediaKindIcon({ kind, className = "size-10" }) {
  const meta = mediaKindMeta(kind);
  const Icon = KIND_ICONS[String(kind || "").toLowerCase()] || File;
  return (
    <span
      aria-hidden="true"
      title={meta.label}
      className={`inline-flex shrink-0 items-center justify-center rounded-xl shadow-sm ring-1 ring-black/10 ${meta.chip} ${className}`}
    >
      <Icon className="size-5" strokeWidth={2.25} />
    </span>
  );
}

/** Thumbnail for a saved item when a real viewable URL exists (image or
 *  video poster frame), with the type icon as a corner badge. Falls back
 *  to the icon chip for audio/documents and private files with no URL. */
export function MediaItemThumb({ kind, url, name = "" }) {
  const normalized = String(kind || "").toLowerCase();
  if (!url || (normalized !== "image" && normalized !== "video")) {
    return <MediaKindIcon kind={kind} className="size-14" />;
  }
  return (
    <span className="relative inline-block size-14 shrink-0 overflow-hidden rounded-xl ring-1 ring-black/10">
      {normalized === "image" ? (
        <img src={url} alt="" loading="lazy" className="size-full object-cover" />
      ) : (
        <video
          src={url}
          muted
          playsInline
          preload="metadata"
          aria-label={name ? `Video thumbnail: ${name}` : "Video thumbnail"}
          className="size-full object-cover"
        />
      )}
      <span className="absolute bottom-0.5 right-0.5">
        <MediaKindIcon kind={kind} className="size-6 [&>svg]:size-3.5" />
      </span>
    </span>
  );
}

/** Obviously clickable link to the member's media library. 44px target,
 *  glassy card surface, hazard-yellow library chip (Media Studio theme),
 *  2px input-token boundary that clears 3:1 in both themes. */
export default function MediaLibraryLink({
  label = "Open your media library",
  hint = "Stage 4 · Library — everything you saved",
  className = "",
}) {
  return (
    <Link
      to={MEDIA_LIBRARY_HREF}
      className={`ifund-interactive inline-flex min-h-11 items-center gap-3 rounded-2xl border-2 border-input bg-card/80 py-2 pl-2 pr-4 font-semibold text-foreground shadow-sm backdrop-blur transition hover:shadow-md ${className}`}
    >
      <span
        aria-hidden="true"
        className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-yellow-400 text-black shadow-sm ring-1 ring-black/20"
      >
        <FolderOpen className="size-5" strokeWidth={2.25} />
      </span>
      <span className="min-w-0 text-left leading-tight">
        <span className="block text-sm">{label}</span>
        {hint ? (
          <span className="block text-xs font-normal text-muted-foreground">{hint}</span>
        ) : null}
      </span>
      <ArrowRight aria-hidden="true" className="size-5 shrink-0" />
    </Link>
  );
}
