import React, { useMemo } from "react";
import CampaignCard from "@/components/campaigns/CampaignCard";
import { TrendingUp } from "lucide-react";
import { rankTrendingCampaigns } from "@/lib/urlState.mjs";

// Public-site port: personalized recommendations need a signed-in member, so
// visitors see the original "Trending campaigns" feed. B6: ranking is a
// deterministic total order keyed by campaign id (raised, donors, newest,
// id) with same-id duplicates collapsed — a refetch of the same data can
// never re-rank cards between render and click, and each card links by
// campaign id to the detail page whose H1 is that campaign's title.
export default function RecommendedCampaigns({ allCampaigns }) {
  const recs = useMemo(() => rankTrendingCampaigns(allCampaigns, 3), [allCampaigns]);

  if (!recs || recs.length === 0) return null;

  return (
    <section className="mb-8">
      <h2 className="flex items-center gap-2 font-display text-xl text-foreground mb-1">
        <TrendingUp className="w-4 h-4 text-primary" /> Trending campaigns
      </h2>
      <p className="text-xs text-muted-foreground mb-4">Gaining the most momentum right now.</p>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {recs.map((c) => <CampaignCard key={c.id} campaign={c} />)}
      </div>
    </section>
  );
}
