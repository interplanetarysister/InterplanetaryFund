// Uniform empty state (B7): one honest message, one in-context next step.
// Rendered as a status region so assistive tech announces it when a list
// becomes empty after filtering; the CTA is supplied by the page so it
// always points at the action that fills this exact list.
export default function EmptyState({ title, description = "", children = null, className = "" }) {
  return (
    <section role="status" className={`rounded-2xl border border-dashed border-border bg-card p-6 text-center ${className}`}>
      <h2 className="text-lg font-semibold">{title}</h2>
      {description ? <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">{description}</p> : null}
      {children ? <div className="mt-5 flex flex-wrap justify-center gap-3">{children}</div> : null}
    </section>
  );
}

export const emptyStatePrimaryCta =
  "ifund-interactive inline-flex min-h-11 items-center rounded-xl bg-primary px-5 font-semibold text-primary-foreground";
export const emptyStateSecondaryCta =
  "inline-flex min-h-11 items-center rounded-xl border border-border px-5 font-semibold";
