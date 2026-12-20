import React from "react";
import { Link } from "react-router-dom";

// UX Slice 3 — reusable stage kit. Every stage is numbered AND named and
// color-coded (one hue per stage, AA in both themes — see
// styles/nav-stage.css); color is never the only cue. All interactive
// elements are >=44px. Used by the analysis report (Slice 2 retrofit),
// the /create wizard, and onboarding; Slice 4 reuses it page by page.

export function stageClass(n, onDark = false) {
  const num = Math.min(6, Math.max(1, Number(n) || 1));
  return `ifund-stage ifund-stage-${num}${onDark ? " ifund-stage-on-dark" : ""}`;
}

// Number badge + "N. Name" heading (+ optional one-line hint).
export function StageHeader({ n, name, hint, headingLevel = 2, onDark = false, compact = false }) {
  const Heading = headingLevel === 3 ? "h3" : "h2";
  return (
    <div className={compact ? "flex items-center gap-2.5" : "flex items-center gap-3"}>
      <span aria-hidden="true"
        className={`${stageClass(n, onDark)} ifund-stage-badge flex ${compact ? "size-9 text-base" : "size-11 text-lg"} shrink-0 items-center justify-center rounded-full font-bold`}>
        {n}
      </span>
      <div className="min-w-0">
        <Heading className={compact ? "text-lg font-bold leading-tight" : "text-xl font-bold"}>{n}. {name}</Heading>
        {hint ? <p className={compact ? "text-xs text-muted-foreground sm:text-sm" : "text-sm text-muted-foreground"}>{hint}</p> : null}
      </div>
    </div>
  );
}

// One stage's card: color outline + header + body. Renders a <section>
// labelled "Stage N: Name" unless `as` says otherwise (e.g. a <form>).
export function StepCard({ n, name, hint, onDark = false, compact = false, className = "", children, ...rest }) {
  return (
    <section aria-label={`Stage ${n}: ${name}`}
      className={`${stageClass(n, onDark)} ifund-stage-outline ${compact ? "space-y-3 p-3.5 sm:p-5" : "space-y-4 p-4 sm:p-6"} rounded-2xl bg-card text-card-foreground ${className}`}
      {...rest}>
      <StageHeader n={n} name={name} hint={hint} onDark={onDark} compact={compact} />
      {children}
    </section>
  );
}

// Numbered+named jump pills for a multi-stage flow. `stages` is
// [{ n, name }]; disabled stages (e.g. wizard steps not reached yet)
// stay visible but inert, exactly like the flows they retrofit.
export function StageJumpNav({ stages, current, onSelect, label, disabledFor, onDark = false, compact = false }) {
  return (
    <nav aria-label={label} className={`flex flex-wrap ${compact ? "gap-1.5" : "gap-2"}`}>
      {stages.map((s) => (
        <button key={s.n} type="button" onClick={() => onSelect(s.n)}
          disabled={disabledFor ? disabledFor(s.n) : false}
          aria-current={current === s.n ? "step" : undefined}
          aria-label={`Step ${s.n}: ${s.name}`}
          className={`${stageClass(s.n, onDark)} ifund-stage-jump min-h-11 shrink-0 whitespace-nowrap rounded-full ${compact ? "px-3" : "px-4"} text-sm font-semibold`}>
          {s.n}. {s.name}
        </button>
      ))}
    </nav>
  );
}

// Sticky Back / "Stage N of M · Name" / Next bar. Pass `doneTo` for a
// final Done link instead of Next on the last stage. Extra actions
// (e.g. Save draft) can be slotted via `children` without changing the
// Back/Next behavior of the host flow.
export function NextBar({ n, total, name, onBack, onNext, nextLabel = "Next", doneTo, doneLabel = "Done", backDisabled, nextDisabled, children }) {
  return (
    <div className="ifund-nextbar">
      <div className={`${stageClass(n)} ifund-stage-outline mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 rounded-2xl bg-card px-3 py-2 text-card-foreground`}>
        <button type="button" disabled={backDisabled ?? n <= 1} onClick={onBack}
          className="min-h-11 rounded-xl border-2 border-input px-4 font-semibold disabled:opacity-50">
          Back
        </button>
        <span className="text-sm font-semibold" aria-live="polite">Stage {n} of {total} · {name}</span>
        {children}
        {doneTo
          ? <Link to={doneTo} className="ifund-stage-button inline-flex min-h-11 items-center rounded-xl px-5 font-semibold">{doneLabel}</Link>
          : <button type="button" disabled={nextDisabled} onClick={onNext}
              className="ifund-stage-button min-h-11 rounded-xl px-5 font-semibold disabled:opacity-50">{nextLabel}</button>}
      </div>
    </div>
  );
}

// Interactive step card (owner directive 2026-12-17): anywhere a step is
// described, the whole card is a link to that step — never a dead panel.
export function StepLinkCard({ n, name, hint, to, onDark = false, className = "" }) {
  // Same-page section links: one explicit scroll to the target (its
  // scroll-margin clears the sticky header), instead of router-hash +
  // native anchor double-jump which overshot past the section inside
  // the app's nested scroll container (Photos tab, 2026-12-20).
  const onClick = typeof to === "string" && to.startsWith("#") ? (e) => {
    const target = document.getElementById(to.slice(1));
    if (!target) return;
    e.preventDefault();
    target.scrollIntoView({ block: "start", behavior: "auto" });
    window.history.replaceState(null, "", to);
    target.focus?.({ preventScroll: true });
  } : undefined;
  return (
    <Link to={to} onClick={onClick} aria-label={`Step ${n}: ${name}`}
      className={`${stageClass(n, onDark)} ifund-stage-outline ifund-night-card group block rounded-2xl border border-border bg-card p-6 transition-transform active:scale-[.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${className}`}>
      <span aria-hidden="true" className="ifund-stage-badge inline-flex size-11 items-center justify-center rounded-full text-lg font-bold">{n}</span>
      <span className="mt-3 block text-lg font-semibold text-foreground">{n}. {name}</span>
      {hint ? <span className="mt-2 block text-sm leading-relaxed text-muted-foreground">{hint}</span> : null}
      <span className="mt-3 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-cyan-700 underline underline-offset-4 group-hover:text-cyan-600 dark:text-cyan-300">Go to this step →</span>
    </Link>
  );
}
