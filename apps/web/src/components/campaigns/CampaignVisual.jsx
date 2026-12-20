import React, { useState } from "react";
import { campaignCoverSource, campaignTheme, isCampaignVideo } from "@/lib/campaignTheme.mjs";
import { useNatureImage } from "@/lib/useNatureImage";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";

// Published media and design scenery are different roles. An empty/broken
// upload never turns into a misleading brand-photo "campaign cover".
export default function CampaignVisual({ campaign, compact = false }) {
  const cover = campaignCoverSource(campaign);
  const [failed, setFailed] = useState("");
  const hasCover = Boolean(cover && failed !== cover);
  const { scenery } = campaignTheme(campaign);
  const natureSrc = useNatureImage(hasCover ? null : scenery);
  const prefersReducedMotion = usePrefersReducedMotion();
  const onMediaError = () => setFailed(cover);
  const src = hasCover ? cover : natureSrc;
  const video = hasCover && isCampaignVideo(cover);
  // User cover fits whole (contain); only template nature scenery fills.
  const mediaClass = `ifund-campaign-media-element block w-full h-full ${hasCover ? "object-contain" : "object-cover"}`;
  return (
    <figure className={compact ? "ifund-campaign-media m-0" : "ifund-campaign-media rounded-2xl border overflow-hidden m-0"} data-media-role={hasCover ? "campaign" : "scenery"}>
      <div className={compact ? "ifund-campaign-media-frame ifund-campaign-media-frame-compact aspect-[16/9] mx-auto w-full max-w-[calc(11rem*16/9)]" : "ifund-campaign-media-frame"}>
        {video ? (
          compact ? (
            <video src={src} onError={onMediaError} muted loop playsInline autoPlay={!prefersReducedMotion} preload="metadata"
              aria-hidden="true" tabIndex={-1} className={mediaClass} />
          ) : (
            <video src={src} onError={onMediaError} controls playsInline preload="metadata"
              aria-label={`Video for ${campaign.title}`} className={mediaClass} />
          )
        ) : src ? (
          <img src={src} onError={hasCover ? onMediaError : undefined}
            alt={hasCover ? campaign.title || "Campaign image" : ""}
            loading={compact ? "lazy" : "eager"} fetchpriority={compact ? undefined : "high"}
            className={mediaClass} />
        ) : (
          <div className="ifund-campaign-media-empty" aria-hidden="true" />
        )}
      </div>
      {!hasCover ? (
        <figcaption className="ifund-campaign-media-caption">
          {natureSrc ? "Theme scenery" : "Campaign imagery"} · {cover ? "Published image unavailable" : "No campaign image published"}
        </figcaption>
      ) : !compact && campaign.cover_image_is_ai ? (
        <figcaption className="ifund-campaign-media-caption">AI-generated illustration · People shown may represent the campaign subjects.</figcaption>
      ) : null}
    </figure>
  );
}
