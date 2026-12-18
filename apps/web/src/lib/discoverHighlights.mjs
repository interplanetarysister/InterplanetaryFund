import { rankTrendingCampaigns } from "./urlState.mjs";

// Editorial order is deliberate. A campaign shown there should not also
// consume a Trending slot or appear in the grid. Filtered views show all hits.
export function buildDiscoverHighlights(campaigns, editorialIds, unfiltered) {
  if (!unfiltered) {
    return { editorialCampaigns: [], trendingCampaigns: [], highlightedIds: new Set() };
  }
  const campaignsById = new Map(campaigns.map((campaign) => [campaign.id, campaign]));
  const editorialCampaigns = [...new Set(editorialIds)].map((id) => campaignsById.get(id)).filter(Boolean);
  const highlightedIds = new Set(editorialCampaigns.map((campaign) => campaign.id));
  const trendingCampaigns = rankTrendingCampaigns(campaigns.filter((campaign) => !highlightedIds.has(campaign.id)), 3);
  for (const campaign of trendingCampaigns) highlightedIds.add(campaign.id);
  return { editorialCampaigns, trendingCampaigns, highlightedIds };
}
