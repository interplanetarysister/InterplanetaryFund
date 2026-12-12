// Accessible collapsible section — the prototype's "everything collapsible"
// pattern as a shared primitive. A real <button> header (keyboard operable,
// aria-expanded / aria-controls), a labelled region, and a colorful Cosmic
// accent rail per section. Content stays mounted while collapsed so form
// state, media playback elements and in-progress work are never destroyed
// by folding a section; `hidden` removes it from layout and tab order.
import { useEffect, useId, useState } from "react";
import { hapticTap } from "@/lib/haptics";
import { ChevronDown } from "lucide-react";

const ACCENTS = {
  cyan: "ifund-accent-cyan",
  violet: "ifund-accent-violet",
  fuchsia: "ifund-accent-fuchsia",
  amber: "ifund-accent-amber",
  emerald: "ifund-accent-emerald",
  rose: "ifund-accent-rose",
  hazard: "ifund-accent-hazard",
};

export default function CollapsibleSection({
  title,
  description = "",
  accent = "cyan",
  defaultOpen = true,
  headingLevel = 2,
  headingId,
  ariaLabel,
  storageKey,
  className = "",
  children,
}) {
  const [open, setOpen] = useState(() => {
    try {
      const saved = storageKey ? window.localStorage.getItem(`ifund-collapsible:${storageKey}`) : null;
      if (saved !== null) return saved === "open";
    } catch { /* private mode */ }
    return defaultOpen;
  });
  // Deep link: #<headingId> opens this section.
  useEffect(() => {
    const check = () => { if (headingId && window.location.hash === `#${headingId}`) setOpen(true); };
    check(); window.addEventListener("hashchange", check);
    const all = (e) => setOpen(Boolean(e.detail?.open));
    window.addEventListener("ifund-collapsible-all", all);
    return () => { window.removeEventListener("hashchange", check); window.removeEventListener("ifund-collapsible-all", all); };
  }, [headingId]);
  const toggle = () => setOpen((value) => {
    hapticTap();
    try { if (storageKey) window.localStorage.setItem(`ifund-collapsible:${storageKey}`, value ? "closed" : "open"); } catch { /* ignore */ }
    return !value;
  });
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const panelId = `collapsible-panel-${reactId}`;
  const buttonId = `collapsible-button-${reactId}`;
  const Heading = headingLevel === 3 ? "h3" : "h2";
  return (
    <section
      className={`ifund-collapsible ${ACCENTS[accent] || ACCENTS.cyan} rounded-2xl border border-border bg-card ${className}`}
      aria-label={ariaLabel || title}
      data-open={open ? "true" : "false"}
    >
      <Heading className="m-0">
        <button
          type="button"
          id={buttonId}
          aria-expanded={open}
          aria-controls={panelId}
          onClick={toggle}
          className="ifund-collapsible-toggle ifund-interactive flex min-h-11 w-full items-center gap-3 rounded-2xl px-5 py-4 text-left sm:px-6"
        >
          <span className="ifund-collapsible-dot" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span id={headingId} className="block text-xl font-semibold">{title}</span>
            {description ? (
              <span className="mt-0.5 block text-sm font-normal text-muted-foreground">{description}</span>
            ) : null}
          </span>
          <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {open ? "Collapse" : "Expand"}
          </span>
          <ChevronDown
            className={`ifund-collapsible-chevron h-5 w-5 shrink-0 ${open ? "rotate-180" : ""}`}
            aria-hidden="true"
          />
        </button>
      </Heading>
      <div
        id={panelId}
        role="region"
        aria-labelledby={buttonId}
        hidden={!open}
        className="ifund-collapsible-panel space-y-4 px-5 pb-5 sm:px-6 sm:pb-6"
      >
        {children}
      </div>
    </section>
  );
}
