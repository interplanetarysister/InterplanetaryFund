// Accessible collapsible section — the prototype's "everything collapsible"
// pattern as a shared primitive. A real <button> header (keyboard operable,
// aria-expanded / aria-controls), a labelled region, and a colorful Cosmic
// accent rail per section. Content stays mounted while collapsed so form
// state, media playback elements and in-progress work are never destroyed
// by folding a section; `hidden` removes it from layout and tab order.
import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";

const ACCENTS = {
  cyan: "ifund-accent-cyan",
  violet: "ifund-accent-violet",
  fuchsia: "ifund-accent-fuchsia",
  amber: "ifund-accent-amber",
  emerald: "ifund-accent-emerald",
  rose: "ifund-accent-rose",
};

export default function CollapsibleSection({
  title,
  description = "",
  accent = "cyan",
  defaultOpen = true,
  headingLevel = 2,
  ariaLabel,
  className = "",
  children,
}) {
  const [open, setOpen] = useState(defaultOpen);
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
          onClick={() => setOpen((value) => !value)}
          className="ifund-collapsible-toggle ifund-interactive flex min-h-11 w-full items-center gap-3 rounded-2xl px-5 py-4 text-left sm:px-6"
        >
          <span className="ifund-collapsible-dot" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block text-xl font-semibold">{title}</span>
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
