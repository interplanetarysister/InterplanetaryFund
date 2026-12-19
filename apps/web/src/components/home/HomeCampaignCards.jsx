// General campaign cards for the homepage (2026-12-14). Separable from
// the landing hero/tour work: Home passes the campaigns it already
// fetched for the disaster-relief section; this component only renders
// the general (non-relief) cards, reusing Discover's CampaignCard so
// totals, categories, and links behave identically. Renders nothing
// when there are no general campaigns — no placeholder cards.
import React, { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import CampaignCard from "@/components/campaigns/CampaignCard";
import SectorFilter from "@/components/campaigns/SectorFilter";
import { SECTORS, filterBySector } from "@/lib/sectorThemes.mjs";

export default function HomeCampaignCards({ campaigns = [] }) {
  const [sector, setSector] = useState("all");
  const counts = useMemo(() => Object.fromEntries(
    SECTORS.map((s) => [s.id, filterBySector(campaigns, s.id).length])), [campaigns]);
  const visible = filterBySector(campaigns, sector);
  if (!campaigns.length) return null;
  return (
    <section className="mx-auto max-w-6xl px-5 pb-2 pt-10 sm:px-8" aria-label="Campaigns to explore">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-foreground">Missions in Orbit</h2>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            Campaigns to explore — real campaigns people are running now, by Star Chart sector. Amounts shown are provider-verified totals.
          </p>
        </div>
        <Link to="/discover" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary underline underline-offset-4">
          Explore all campaigns <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
      <div className="mt-4"><SectorFilter value={sector} onChange={setSector} counts={counts} /></div>
      {visible.length === 0 ? (
        <p role="status" className="mt-5 text-sm text-muted-foreground">No missions in this sector yet. Try another sector, or start the first one.</p>
      ) : (
      <div className="ifund-card-grid mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {visible.map((campaign) => (
          <div key={campaign.id} className="min-w-0">
            <CampaignCard campaign={campaign} />
          </div>
        ))}
      </div>
      )}
    </section>
  );
}
