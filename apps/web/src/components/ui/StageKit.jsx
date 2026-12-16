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
export function StageHeader({ n, name, hint, headingLevel = 2, onDark = false }) {
  const Heading = headingLevel === 3 ? "h3" : "h2";
  return (
    <div className="flex items-center gap-3">
      <span aria-hidden="true"
        className={`${stageClass(n, onDark)} ifund-stage-badge flex size-11 shrink-0 items-center justify-center rounded-full text-lg font-bold`}>
        {n}
      </span>
      <div className="min-w-0">
        <Heading className="text-xl font-bold">{n}. {name}</Heading>
        {hint ? <p className="text-sm text-muted-foreground">{hint}</p> : null}
      </div>
    </div>
  );
}

// One stage's card: color outline + header + body. Renders a <section>
// labelled "Stage N: Name" unless `as` says otherwise (e.g. a <form>).
export function StepCard({ n, name, hint, onDark = false, className = "", children, ...rest }) {
  return (
    <section aria-label={`Stage ${n}: ${name}`}
      className={`${stageClass(n, onDark)} ifund-stage-outline space-y-4 rounded-2xl bg-card p-4 sm:p-6 ${className}`}
      {...rest}>
      <StageHeader n={n} name={name} hint={hint} onDark={onDark} />
      {children}
    </section>
  );
}

// Numbered+named jump pills for a multi-stage flow. `stages` is
// [{ n, name }]; disabled stages (e.g. wizard steps not reached yet)
// stay visible but inert, exactly like the flows they retrofit.
export function StageJumpNav({ stages, current, onSelect, label, disabledFor, onDark = false }) {
  return (
    <nav aria-label={label} className="flex gap-2 overflow-x-auto pb-1">
      {stages.map((s) => (
        <button key={s.n} type="button" onClick={() => onSelect(s.n)}
          disabled={disabledFor ? disabledFor(s.n) : false}
          aria-current={current === s.n ? "step" : undefined}
          aria-label={`Step ${s.n}: ${s.name}`}
          className={`${stageClass(s.n, onDark)} ifund-stage-jump min-h-11 shrink-0 rounded-full px-4 text-sm font-semibold`}>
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
      <div className={`${stageClass(n)} ifund-stage-outline mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 rounded-2xl bg-card px-3 py-2`}>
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
