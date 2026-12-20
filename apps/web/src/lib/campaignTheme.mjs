import { templateCategory, templateStyle } from "./campaignTemplates.js";
import { sectorForCategory, natureImageForCategory } from "./sectorThemes.mjs";

// The saved template supplies the main color; the actual cause supplies a
// complementary accent and an independently credited scenery fallback.
export function campaignTheme(campaign = {}) {
  return {
    style: templateStyle(campaign.template_style || templateCategory(campaign.category).style).id,
    sector: sectorForCategory(campaign.category).id,
    scenery: natureImageForCategory(campaign.category),
  };
}

export function campaignCoverSource(campaign = {}) {
  return typeof campaign.cover_image_url === "string" ? campaign.cover_image_url.trim() : "";
}

export const isCampaignVideo = (url = "") => /\.(mp4|webm|ogg|mov|m4v)(?:[?#]|$)/i.test(url);
