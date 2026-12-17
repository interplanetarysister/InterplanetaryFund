// General campaign cards for the homepage (2026-12-14). Separable from
// the landing hero/tour work: Home passes the campaigns it already
// fetched for the disaster-relief section; this component only renders
// the general (non-relief) cards, reusing Discover's CampaignCard so
// totals, categories, and links behave identically. Renders nothing
// when there are no general campaigns — no placeholder cards.
import React from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import CampaignCard from "@/components/campaigns/CampaignCard";

export default function HomeCampaignCards({ campaigns = [] }) {
  if (!campaigns.length) return null;
  return (
    <section className="mx-auto max-w-6xl px-5 pb-2 pt-10 sm:px-8" aria-label="Campaigns to explore">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-foreground">Campaigns to explore</h2>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            Real campaigns people are running now. Amounts shown are provider-verified totals.
          </p>
        </div>
        <Link to="/discover" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary underline underline-offset-4">
          Explore all campaigns <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
      <div className="ifund-card-grid mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {campaigns.map((campaign) => (
          <div key={campaign.id} className="min-w-0">
            <CampaignCard campaign={campaign} />
          </div>
        ))}
      </div>
    </section>
  );
}
