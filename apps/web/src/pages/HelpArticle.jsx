import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { helpArticleBySlug, splitHelpAnswer } from "@/lib/helpArticles";
import { helpStudioAnswer, helpStudioSlug } from "@/lib/studioHelpContent.mjs";
import usePageMeta from "@/hooks/usePageMeta";
import { articleMeta } from "@/lib/pageMeta.mjs";
import CollapsibleSection from "@/components/ui/CollapsibleSection";
import { ImageCredits } from "@/components/campaigns/SectorFilter";

export default function HelpArticle() {
  const { slug } = useParams();
  const article = helpArticleBySlug(slug);
  const [state, setState] = useState({ phase: "loading", answer: null });

  useEffect(() => {
    let active = true;
    setState({ phase: "loading", answer: null });
    if (!article) {
      setState({ phase: "missing", answer: null });
      return () => { active = false; };
    }
    fetch("/api/public/studio/pages/" + encodeURIComponent(helpStudioSlug(article.slug)), {
      method: "GET", cache: "no-store",
    }).then(async response => {
      if (response.status === 404) return { phase: "bundled", answer: null };
      if (!response.ok) throw new Error("Published Help Center updates are unavailable.");
      const result = await response.json();
      const answer = helpStudioAnswer(result, article.slug);
      if (!answer) throw new Error("The published Help Center response could not be verified.");
      return { phase: "published", answer };
    }).then(result => {
      if (active) setState(result);
    }).catch(() => {
      if (active) setState({ phase: "unavailable", answer: null });
    });
    return () => { active = false; };
  }, [article?.slug]);

  usePageMeta(article ? articleMeta({ title: article.question, summary: article.description, path: `/help/${article.slug}` }) : null);
  return <main className="max-w-3xl mx-auto px-4 sm:px-8 py-10 min-w-0 text-foreground">
    <Link to="/help" className="inline-flex min-h-11 items-center font-semibold text-cyan-700 underline">Back to Help Center</Link>
    {article ? <article className="mt-8">
      <p className="text-sm font-semibold text-cyan-700">{article.category}</p>
      <h1 className="font-display text-3xl sm:text-4xl mt-2 break-words">{article.question}</h1>
      <p className="text-muted-foreground mt-3">{article.description}</p>
      <div className="border-t border-border my-7" />
      {state.phase === "loading" && <p role="status" className="text-sm text-muted-foreground">Checking the latest published answer…</p>}
      {state.phase === "unavailable" && <p role="status" className="mb-4 rounded-lg border border-amber-500/30 p-3 text-sm">The current online Help Center revision could not be checked. Showing the bundled guidance.</p>}
      {(() => {
        const { body, relatedSlugs } = splitHelpAnswer(state.answer || article.answer);
        const related = relatedSlugs.map((relatedSlug) => helpArticleBySlug(relatedSlug)).filter(Boolean);
        return <>
          <div className="whitespace-pre-wrap leading-8 break-words">{body}</div>
          {article.slug === "image-credits" && <ImageCredits />}
          {related.length > 0 && <nav aria-label="Related articles" className="mt-8">
            <h2 className="font-display text-xl">Related articles</h2>
            <ul className="mt-3 space-y-2">
              {related.map((relatedArticle) => <li key={relatedArticle.slug}>
                <Link to={`/help/${relatedArticle.slug}`} className="inline-flex min-h-11 items-center font-semibold text-cyan-700 underline">{relatedArticle.question}</Link>
              </li>)}
            </ul>
          </nav>}
        </>;
      })()}
      <CollapsibleSection title="Still need help?" accent="amber" className="mt-8">
        <Link to="/support" className="mt-3 inline-flex min-h-11 items-center font-semibold text-cyan-700 underline">
          Open a support request
        </Link>
        <p className="mt-2 text-xs text-muted-foreground">Support requests require you to sign in. Never include passwords, payment cards, or verification codes.</p>
      </CollapsibleSection>
    </article> : <section className="mt-8" role="status">
      <h1 className="font-display text-3xl">Help article unavailable</h1>
      <p className="mt-4">This article is not in the current Help Center.</p>
      <Link to="/help" className="mt-4 inline-flex min-h-11 items-center text-cyan-700 underline">Browse current help topics</Link>
    </section>}
  </main>;
}
