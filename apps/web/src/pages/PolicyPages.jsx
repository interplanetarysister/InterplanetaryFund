// Public policy pages (2026-12-14): Community Guidelines, Editorial
// Standards, Corrections, AI Use Disclosure. Copy lives in
// lib/policyPages.mjs (grounded in the Terms + Help articles); this file
// only renders it — collapsible sections, plain wording, cross-links to
// the controlling documents. Rendered inside <Layout /> like /legal.
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import CollapsibleSection from "@/components/ui/CollapsibleSection";
import usePageMeta from "@/hooks/usePageMeta";
import {
  POLICY_OPERATOR_LINE,
  POLICY_PAGES,
  policyPageByRoute,
} from "@/lib/policyPages.mjs";

const linkCard =
  "flex min-h-11 items-center justify-between gap-2 rounded-xl border border-border bg-card px-4 py-3 font-medium text-foreground hover:border-cyan-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-500";

function PolicyPage({ route }) {
  const page = policyPageByRoute(route);
  usePageMeta({
    title: page.title,
    description: page.description,
    url: "https://interplanetaryfund.com" + page.route,
  });
  const others = POLICY_PAGES.filter((p) => p.route !== route);
  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-8">
      <header className="space-y-3">
        <h1 className="text-3xl font-bold text-foreground sm:text-4xl">{page.title}</h1>
        <p className="max-w-3xl text-sm leading-6 text-muted-foreground">{page.intro}</p>
        <p className="max-w-3xl text-sm leading-6 text-muted-foreground">{POLICY_OPERATOR_LINE}</p>
      </header>
      {page.sections.map((section, index) => (
        <CollapsibleSection
          key={section.heading}
          title={section.heading}
          accent="cyan"
          defaultOpen={index === 0}
          headingId={`${route.slice(1)}-${index}-heading`}
        >
          <div className="space-y-3">
            {section.paragraphs.map((paragraph) => (
              <p key={paragraph} className="text-sm leading-6 text-muted-foreground">
                {paragraph}
              </p>
            ))}
          </div>
        </CollapsibleSection>
      ))}
      <CollapsibleSection
        title="Related pages"
        accent="cyan"
        headingId={`${route.slice(1)}-related-heading`}
        description="The Terms of Service and Privacy Policy are the controlling documents; these pages explain them in plain words."
      >
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {others.map((other) => (
            <li key={other.route}>
              <Link to={other.route} className={linkCard}>
                {other.title}
                <ArrowRight className="h-4 w-4 shrink-0 text-cyan-600" aria-hidden="true" />
              </Link>
            </li>
          ))}
          <li>
            <Link to="/legal" className={linkCard}>
              Legal documents
              <ArrowRight className="h-4 w-4 shrink-0 text-cyan-600" aria-hidden="true" />
            </Link>
          </li>
          <li>
            <Link to="/contact" className={linkCard}>
              Contact
              <ArrowRight className="h-4 w-4 shrink-0 text-cyan-600" aria-hidden="true" />
            </Link>
          </li>
        </ul>
      </CollapsibleSection>
    </main>
  );
}

export function CommunityGuidelines() {
  return <PolicyPage route="/community-guidelines" />;
}
export function EditorialStandards() {
  return <PolicyPage route="/editorial-standards" />;
}
export function Corrections() {
  return <PolicyPage route="/corrections" />;
}
export function AiUseDisclosure() {
  return <PolicyPage route="/ai-use-disclosure" />;
}
