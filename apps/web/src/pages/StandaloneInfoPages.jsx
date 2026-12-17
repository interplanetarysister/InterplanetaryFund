// Standalone pages added 2026-12-12 when the exactly-40-page cap was
// removed (hubs/tabs stay; the ceiling goes). Every line of copy here is
// reused from existing repo content — helpArticles, the Help Center legal
// section, and the Grants & Opportunities volunteer-directory copy. No
// policy, legal, or pricing text is invented on these pages; the linked
// documents remain the controlling text.
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import CollapsibleSection from "@/components/ui/CollapsibleSection";
import { helpArticles } from "@/lib/helpArticles";
import { helpArticlePath } from "@/lib/helpCenter";
import usePageMeta from "@/hooks/usePageMeta";

const linkCard =
  "flex min-h-11 items-center justify-between gap-2 rounded-xl border border-border bg-card px-4 py-3 font-medium text-foreground hover:border-cyan-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-500";
const cta =
  "inline-flex min-h-11 items-center gap-2 rounded-xl bg-cyan-600 px-4 py-2 font-semibold text-white hover:bg-cyan-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-500";

function Hero({ title, line, ctaTo, ctaLabel }) {
  return (
    <header className="space-y-3">
      <h1 className="text-3xl font-bold text-foreground sm:text-4xl">{title}</h1>
      <p className="max-w-3xl text-sm leading-6 text-muted-foreground">{line}</p>
      <Link to={ctaTo} className={cta}>
        {ctaLabel} <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </Link>
    </header>
  );
}

// Page 41: legal hub. Links only — the documents themselves are unchanged.
export function LegalHub() {
  usePageMeta({
    title: "Legal",
    description: "Public IFund agreements and privacy information. No sign-in required.",
    url: "https://interplanetaryfund.com/legal",
  });
  const documents = [
    ["/terms", "Terms of Service"],
    ["/privacy", "Privacy Policy"],
    ["/health-privacy", "Health Privacy"],
    ["/delete-account", "Delete Account"],
    ["/community-guidelines", "Community Guidelines"],
    ["/editorial-standards", "Editorial Standards"],
    ["/corrections", "Corrections"],
    ["/ai-use-disclosure", "AI Use Disclosure"],
  ];
  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-8">
      <Hero
        title="Legal"
        line="Public IFund agreements and privacy information. No sign-in required."
        ctaTo="/terms"
        ctaLabel="Read the Terms of Service"
      />
      <CollapsibleSection
        title="Legal documents & rights"
        accent="cyan"
        headingId="legal-documents-heading"
        description="Only the published, current legal documents control your rights; a summary cannot replace their text."
      >
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {documents.map(([path, label]) => (
            <li key={path}>
              <Link to={path} className={linkCard}>
                {label}
                <ArrowRight className="h-4 w-4 shrink-0 text-cyan-600" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      </CollapsibleSection>
    </main>
  );
}

// Page 42: FAQ. Questions, descriptions, and answers are the existing
// bundled helpArticles, verbatim; each answer links its full article.
export function Faq() {
  usePageMeta({
    title: "Frequently Asked Questions",
    description: "Answers from the Interplanetary Fund Help Center.",
    url: "https://interplanetaryfund.com/faq",
  });
  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-8">
      <Hero
        title="Frequently Asked Questions"
        line="The Interplanetary Fund Help Center"
        ctaTo="/help"
        ctaLabel="Open the Help Center"
      />
      {helpArticles.length === 0 ? (
        <p role="status" className="rounded-2xl border border-border bg-card px-5 py-8 text-center text-foreground">
          No answers are available right now.{" "}
          <Link to="/help" className="font-semibold text-cyan-700 underline underline-offset-4">
            Visit the Help Center
          </Link>
        </p>
      ) : (
        helpArticles.map((article, index) => (
          <CollapsibleSection
            key={article.slug}
            title={article.question}
            description={article.description}
            accent="cyan"
            defaultOpen={index === 0}
            headingId={`faq-${article.slug}-heading`}
          >
            <p className="whitespace-pre-line text-sm leading-6 text-muted-foreground">{article.answer}</p>
            <Link
              to={helpArticlePath(article.slug)}
              className="inline-flex min-h-11 items-center gap-2 font-semibold text-cyan-700 underline underline-offset-4"
            >
              Read the full article <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </CollapsibleSection>
        ))
      )}
    </main>
  );
}

// Page 37 (existing inventory entry, now with its own route): volunteer
// research. Copy is the Grants & Opportunities page's own directory copy;
// listings themselves stay on /institutions — nothing is duplicated or
// presented as an IFund-run volunteer program.
export function Volunteer() {
  usePageMeta({
    title: "Volunteer",
    description:
      "Connect campaign needs with independent funding, procurement, and volunteer directories.",
    url: "https://interplanetaryfund.com/volunteer",
  });
  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-8">
      <Hero
        title="Volunteer"
        line="Connect campaign needs with independent funding, procurement, and volunteer directories."
        ctaTo="/register?returnTo=%2Fvolunteer"
        ctaLabel="Create a free account to volunteer"
      />
      <p className="text-sm leading-6 text-muted-foreground">
        Already have an account? <Link className="font-semibold underline" to="/login?returnTo=%2Fvolunteer">Sign in</Link>,
        then browse the directories below and apply with the official provider.
      </p>
      <CollapsibleSection
        title="Volunteer research"
        accent="emerald"
        headingId="volunteer-research-heading"
        description="Sources are real external organizations."
      >
        <p className="text-sm leading-6 text-muted-foreground">
          Sources below are real external organizations. IFund has not verified eligibility for
          individual opportunities and is not affiliated with these directories.
        </p>
        <p className="text-sm leading-6 text-muted-foreground">
          A program listing is not a guarantee of an available award, vacancy, partnership, or
          eligibility. Applications stay with official providers.
        </p>
        <Link to="/institutions?kind=volunteer" className={cta}>
          Browse volunteer listings <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </CollapsibleSection>
    </main>
  );
}
