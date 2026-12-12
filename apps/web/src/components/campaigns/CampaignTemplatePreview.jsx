import React from "react";
import { CheckCircle2, Image as ImageIcon, Megaphone, Milestone, ReceiptText, Share2, Target, User, Users } from "lucide-react";
import { categoryDesign, resolveDesignChoice, resolveTemplateStyle, templateCallout, templateCategory, templateStyle, visibleTemplateSections } from "@/lib/campaignTemplates";
import { CategoryGlyph } from "./CampaignCategoryGrid";

/**
 * A real, responsive preview of a campaign layout. It renders the owner's
 * current content when supplied; otherwise it shows clearly-labelled example
 * text. It never shows fabricated donations, supporters or progress: those
 * areas say what will appear once verified activity exists.
 *
 * The layout follows the category's signature design: its section order,
 * its callout block (fed only by the owner's template parameters — empty
 * until the owner fills them), and its one design choice. A deliberately
 * picked generic style overrides the signature look.
 */
export default function CampaignTemplatePreview({
  template = "clean",
  category = "other",
  content = {},
  params = {},
  viewport = "desktop",
  example = false,
}) {
  // No look picked yet: the category signature renders, not the generic
  // "clean" fallback — resolveTemplateStyle exists for exactly this case.
  const style = templateStyle(resolveTemplateStyle(category, template));
  const cat = templateCategory(category);
  const design = categoryDesign(category);
  const callout = templateCallout(category, params);
  const order = visibleTemplateSections(category, params);
  const choice = resolveDesignChoice(category, params);
  const dark = style.id === "cosmic";
  const title = String(content.title || "").trim() || "Your campaign title";
  const summary = String(content.summary || "").trim() ||
    "One or two sentences about what you are raising for and why it matters.";
  const story = String(content.story || "").trim() ||
    "Your story appears here, in your own words. Add only details you are comfortable sharing publicly.";
  const goal = String(content.goal_amount || content.goal || "").trim();
  const numericGoal = Number(goal);
  const cover = String(content.cover_image_url || "").trim();
  // Emergency hero choice: a hero photo when one is supplied, otherwise a
  // plain high-contrast urgent banner.
  const showHeroPhoto = design.choice.effect === "hero" && design.choice.id === "hero_emphasis" && choice === "photo";
  const showUrgentBanner = design.choice.effect === "hero" && design.choice.id === "hero_emphasis" && choice === "banner";

  const card = `rounded-2xl border p-4 ${dark ? "border-white/10 bg-white/5" : "border-black/5 bg-white/80"}`;
  const muted = dark ? "text-slate-400" : "text-stone-500";
  const body = dark ? "text-slate-300" : "text-stone-700";

  const sectionCard = (id) => {
    switch (id) {
      case "goal":
        return (
          <section key="goal" className={card} aria-label="Funding goal">
            <p className={`flex items-center gap-2 text-xs font-semibold uppercase tracking-wide ${style.accent}`}>
              <Target className="h-4 w-4" aria-hidden="true" /> Funding goal
            </p>
            <p className="mt-2 font-display text-2xl">{goal && Number.isFinite(numericGoal) && numericGoal > 0 ? `$${numericGoal.toLocaleString()}` : "Set your goal"}</p>
            <p className={`mt-1 text-xs ${muted}`}>
              A goal is the amount you are working toward. It is not a guarantee of funds.
            </p>
          </section>
        );
      case "progress":
        return (
          <section key="progress" className={card} aria-label="Progress">
            <p className={`flex items-center gap-2 text-xs font-semibold uppercase tracking-wide ${style.accent}`}>
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> Progress
            </p>
            <div className={`mt-3 h-2 overflow-hidden rounded-full ${dark ? "bg-white/10" : "bg-stone-200"}`}>
              <div className={`h-full w-0 rounded-full ${style.accentBg}`} />
            </div>
            <p className={`mt-2 text-xs ${muted}`}>
              Verified donations appear here once the payment provider confirms them. Nothing is invented.
            </p>
          </section>
        );
      case "story":
        return (
          <section key="story" className={card} aria-label="Campaign story">
            <p className={`text-xs font-semibold uppercase tracking-wide ${style.accent}`}>Your story</p>
            <p className={`mt-2 whitespace-pre-wrap text-sm leading-relaxed ${body}`}>{story.slice(0, 900)}</p>
          </section>
        );
      default:
        return null;
    }
  };

  const TILE_SECTIONS = {
    gallery: { icon: ImageIcon, label: "Gallery" },
    updates: { icon: Megaphone, label: "Updates" },
    spending: { icon: ReceiptText, label: "Spending" },
    milestones: { icon: Milestone, label: "Milestones" },
    supporters: { icon: Users, label: "Supporters" },
    sharing: { icon: Share2, label: "Sharing" },
    creator: { icon: User, label: "Creator" },
  };

  // Walk the category's section order, grouping consecutive small tiles
  // into one grid row so the order stays visible without a stack of boxes.
  const blocks = [];
  let tiles = [];
  const flushTiles = () => {
    if (tiles.length) { blocks.push({ kind: "tiles", ids: tiles }); tiles = []; }
  };
  for (const id of order) {
    if (id === "goal" || id === "progress" || id === "story") { flushTiles(); blocks.push({ kind: id }); }
    else if (TILE_SECTIONS[id]) tiles.push(id);
  }
  flushTiles();

  // Goal and progress sit side by side when they are adjacent in the order.
  const renderedBlocks = [];
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    if (block.kind === "goal" && blocks[i + 1]?.kind === "progress") {
      renderedBlocks.push(
        <div key="goal-progress" className={`grid gap-3 ${viewport === "mobile" ? "" : "sm:grid-cols-2"}`}>
          {sectionCard("goal")}
          {sectionCard("progress")}
        </div>,
      );
      i++;
      continue;
    }
    if (block.kind === "tiles") {
      renderedBlocks.push(
        <div key={"tiles-" + block.ids.join("-")} className={`grid grid-cols-2 gap-3 ${viewport === "mobile" ? "" : "sm:grid-cols-4"}`}>
          {block.ids.map((id) => {
            const tile = TILE_SECTIONS[id];
            const Icon = tile.icon;
            return (
              <div key={id} className={card}>
                <Icon className={`h-4 w-4 ${style.accent}`} aria-hidden="true" />
                <p className="mt-2 text-sm font-medium">{tile.label}</p>
                <p className={`mt-1 text-xs ${muted}`}>Ready for your content</p>
              </div>
            );
          })}
        </div>,
      );
      continue;
    }
    renderedBlocks.push(sectionCard(block.kind));
  }

  return (
    <article
      className={`overflow-hidden rounded-3xl border ${style.ring} bg-gradient-to-br ${style.surface} ${style.surfaceDark} shadow-xl ${dark ? "text-slate-100" : "text-stone-900"} ${viewport === "mobile" ? "mx-auto w-full max-w-[390px]" : "w-full"}`}
      aria-label={`${style.name} campaign preview`}
    >
      <div className={`relative border-b ${dark ? "border-white/10" : "border-black/5"} p-5 sm:p-7`}>
        <div className="flex flex-wrap items-center gap-2">
          <span className={`inline-flex min-h-7 items-center gap-1.5 rounded-full px-3 text-xs font-semibold ${dark ? "bg-white/10 text-cyan-200" : "bg-white/80 text-stone-700"} border ${style.ring}`}>
            <CategoryGlyph icon={cat.icon} className="h-3.5 w-3.5" />
            {cat.label}
          </span>
          <span className={`inline-flex min-h-7 items-center rounded-full px-3 text-xs font-medium ${dark ? "bg-white/5 text-slate-300" : "bg-white/70 text-stone-600"}`}>
            {style.name}
          </span>
          {example && (
            <span className={`inline-flex min-h-7 items-center rounded-full px-3 text-xs font-medium ${dark ? "bg-amber-300/15 text-amber-200" : "bg-amber-100 text-amber-900"}`}>
              Example layout
            </span>
          )}
        </div>
        {showUrgentBanner && (
          <p className="mt-4 rounded-xl bg-orange-600 px-4 py-2 text-sm font-semibold text-white">
            Urgent · Emergency assistance
          </p>
        )}
        {showHeroPhoto && (
          cover
            ? <img src={cover} alt="Campaign hero" className="mt-4 max-h-56 w-full rounded-2xl object-cover" />
            : <p className={`mt-4 rounded-2xl border border-dashed p-4 text-sm ${dark ? "border-white/20 text-slate-300" : "border-stone-300 text-stone-600"}`}>Add a hero photo — your image appears here.</p>
        )}
        <h3 className={`mt-4 font-display text-2xl leading-tight sm:text-3xl ${dark ? "text-white" : "text-stone-950"}`}>{title}</h3>
        <p className={`mt-2 max-w-2xl text-sm leading-relaxed sm:text-base ${dark ? "text-slate-300" : "text-stone-600"}`}>{summary}</p>
      </div>

      <div className="space-y-4 p-5 sm:p-7">
        {callout && (
          <section className={card} aria-label={callout.heading}>
            <p className={`text-xs font-semibold uppercase tracking-wide ${style.accent}`}>{callout.heading}</p>
            {callout.empty ? (
              <p className={`mt-2 text-sm ${muted}`}>Ready for your content</p>
            ) : callout.layout === "paragraph" ? (
              <p className={`mt-2 text-sm leading-relaxed ${body}`}>
                {callout.lines.map((line) => (line.list ? line.value.join(", ") : line.value)).join(" · ")}
              </p>
            ) : (
              <ul className="mt-2 space-y-2">
                {callout.lines.map((line) => (
                  <li key={line.key} className={`text-sm leading-relaxed ${body}`}>
                    <span className="font-semibold">{line.label}: </span>
                    {line.list ? (
                      <span>{line.value.join(" · ")}</span>
                    ) : (
                      <span>{line.value}</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {renderedBlocks}

        <div className={`flex flex-wrap items-center gap-3 rounded-2xl border p-4 ${dark ? "border-white/10 bg-white/5" : "border-black/5 bg-white/80"}`}>
          <span className={`inline-flex min-h-12 flex-1 items-center justify-center rounded-xl px-5 font-semibold ${style.accentBg} ${dark ? "text-slate-950" : "text-white"}`}>
            Donate
          </span>
          <span className={`inline-flex min-h-12 items-center gap-2 rounded-xl border px-4 text-sm font-semibold ${dark ? "border-white/20 text-slate-200" : "border-stone-300 text-stone-800"}`}>
            <Share2 className="h-4 w-4" aria-hidden="true" /> Share
          </span>
        </div>
      </div>
    </article>
  );
}
