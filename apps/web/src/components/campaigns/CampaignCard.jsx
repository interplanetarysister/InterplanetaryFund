import React from "react";
import { Link } from "react-router-dom";
import { Image } from "@/components/ui/image";
import { Progress } from "@/components/ui/progress";
import { FALLBACK_IMAGE } from "@/components/brand/brand";
import TrustBadge from "@/components/campaigns/TrustBadge";
import { WaysToHelp } from "@/components/campaigns/WaysToHelp";
import { hapticTap } from "@/lib/haptics";
import { plural } from "@/lib/plural.mjs";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";

const isVideo = (url = "") => /\.(mp4|webm|ogg|mov|m4v)(\?|$)/i.test(url);

export const categoryLabels = {
  medical: "Medical", emergency: "Emergency", education: "Education", community: "Community",
  animals: "Animals", business: "Business", memorial: "Memorial", disaster_relief: "Disaster Relief",
  creative: "Creative", environment: "Planet & Environment", other: "Other",
};

export const DISASTER_RELIEF_BADGE = "Disaster relief — verified area";

// Disaster-relief campaigns rank first in Discover. The sort is stable:
// flagged campaigns keep their existing relative order, and so do the rest.
export function sortDisasterReliefFirst(campaigns) {
  return [...campaigns].sort((a, b) => Number(b.disaster_relief === true) - Number(a.disaster_relief === true));
}

// Where an owner-campaign row leads: a draft goes back into the editor, a
// paused campaign goes to owner management (the public detail page only
// serves active campaigns), and an active campaign goes to its public page.
// Shared by CampaignCard and the image-and-title picker rows on Dashboard.
export function campaignCardHref(campaign) {
  if (campaign.status === "draft") return `/create?draft=${encodeURIComponent(campaign.id)}`;
  // A paused campaign opens its editor, never the list it already sits on:
  // the picker rows that use this link show no status, so a self-link
  // would look like a dead row.
  if (campaign.status === "paused") return `/campaigns/${encodeURIComponent(campaign.id)}/edit`;
  return `/campaign/${campaign.id}`;
}

export default function CampaignCard({ campaign }) {
  const prefersReducedMotion = usePrefersReducedMotion();
  const isDraft = campaign.status === "draft";
  // Disaster-relief flag (boolean), not the "disaster_relief" category: the
  // campaign's area matched an authoritative disaster alert after the owner
  // confirmed they need emergency assistance. The need itself is the
  // owner's statement, not independently verified.
  const isDisasterRelief = campaign.disaster_relief === true;
  // A paused campaign is hidden from Discover and the public detail page only
  // serves active campaigns, so its card must lead the owner back to management
  // rather than to a dead public link.
  const isPaused = campaign.status === "paused";
  const to = campaignCardHref(campaign);
  // Public preview data has no funding totals yet; hide them instead of
  // showing misleading zeros.
  const hasTotals = Number.isFinite(Number(campaign.goal_amount)) && Number(campaign.goal_amount) > 0 && Number.isFinite(Number(campaign.raised_amount)) && campaign.raised_amount !== null && campaign.raised_amount !== undefined && Number.isFinite(Number(campaign.donor_count)) && campaign.donor_count !== null && campaign.donor_count !== undefined;
  const pct = hasTotals ? Math.max(0, Math.min(100, (Number(campaign.raised_amount) / Number(campaign.goal_amount)) * 100)) : 0;
  // Root must be block-level: as a direct grid item (Trending/Related) the
  // browser blockifies the anchor and the night-sky background paints, but
  // inside a wrapper div (Discover main grid, embedded cards) an inline
  // anchor's background does not paint behind its block children — light
  // theme showed white cards under cream titles (2026-12-12 regression).
  return (
    <Link to={to} onClick={() => hapticTap()} className="block ifund-interactive-card ifund-night-card ifund-glass-card group bg-card rounded-2xl border border-border overflow-hidden shadow-sm hover:shadow-md transition-all duration-300">
      <div className="aspect-[16/9] max-h-44 bg-muted overflow-hidden">
        {isVideo(campaign.cover_image_url) ? <video src={campaign.cover_image_url} muted loop playsInline autoPlay={!prefersReducedMotion} preload="metadata" aria-hidden="true" tabIndex={-1} className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-500" /> : <Image src={campaign.cover_image_url || FALLBACK_IMAGE} alt={campaign.title} className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-500" />}
      </div>
      <div className="p-4">
        <div className="flex items-center justify-between gap-2 mb-1.5"><p className="text-[11px] font-medium uppercase tracking-wider text-primary">{categoryLabels[campaign.category] || "Other"}</p>{campaign.donor_count !== null && campaign.donor_count !== undefined && Number.isFinite(Number(campaign.donor_count)) ? <TrustBadge donorCount={Number(campaign.donor_count)} /> : null}</div>
        {isDisasterRelief && <p className="mb-2 inline-flex rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-xs font-semibold text-amber-800 dark:text-amber-200">{DISASTER_RELIEF_BADGE}</p>}
        <h3 className="ifund-card-title font-display text-lg text-foreground leading-snug mb-2 line-clamp-2">{campaign.title || "Untitled draft"}</h3>
        {isDraft ? (
          <p className="text-sm text-muted-foreground">Private draft · Tap to continue</p>
        ) : isPaused ? (
          <p className="text-sm text-muted-foreground">Paused · Hidden from Discover</p>
        ) : !hasTotals ? (
          campaign.summary ? <p className="text-sm text-muted-foreground line-clamp-2">{campaign.summary}</p> : null
        ) : (
          <>
            <Progress value={pct} className="h-1.5 mb-2.5" />
            <p className="text-sm text-muted-foreground"><span className="font-semibold text-foreground">${(campaign.raised_amount || 0).toLocaleString()}</span><span className="text-muted-foreground"> of ${campaign.goal_amount?.toLocaleString()} · {plural(campaign.donor_count || 0, "donor")}</span></p>
          </>
        )}
        {!isDraft && !isPaused && <WaysToHelp variant="compact" supportTypes={campaign.support_types} />}
      </div>
    </Link>
  );
}
