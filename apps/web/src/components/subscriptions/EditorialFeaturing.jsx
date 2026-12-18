import { useEffect, useState } from "react";
import { authClient } from "@/api/auth";
import { listOwnerCampaigns } from "@/api/ownerCampaigns";

// Editorial featuring is a paid-Premium entitlement, distinct from planet
// featuring (points spend). Owners submit; IFund editors pick. Featuring
// never guarantees donations or reach.
export default function EditorialFeaturing() {
  const [state, setState] = useState(null);
  const [campaigns, setCampaigns] = useState([]);
  const [note, setNote] = useState("");
  const [busyId, setBusyId] = useState("");

  async function refresh() {
    try {
      const client = authClient();
      const [{ data, error }, mine] = await Promise.all([
        client.rpc("ifund_my_editorial_features"),
        listOwnerCampaigns(client).catch(() => []),
      ]);
      if (error) throw error;
      setState(data);
      setCampaigns((Array.isArray(mine) ? mine : []).filter((c) => c.status === "active"));
    } catch { setState({ eligible: false, features: [], unavailable: true }); }
  }
  useEffect(() => { refresh(); }, []);

  async function submit(campaignId) {
    setBusyId(campaignId); setNote("");
    try {
      const { data, error } = await authClient()
        .rpc("ifund_editorial_feature_submit", { p_campaign_id: campaignId });
      if (error) throw error;
      setNote(data?.ok
        ? "Submitted for editorial review. Editors choose the picks — featuring never guarantees donations."
        : "That campaign could not be submitted. Editorial featuring needs paid Premium and a published campaign.");
      await refresh();
    } catch { setNote("Couldn't submit right now. Nothing was changed."); }
    finally { setBusyId(""); }
  }

  if (!state) return null;
  const byCampaign = new Map((state.features || []).map((f) => [f.campaign_id, f]));
  return (
    <section className="rounded-2xl border border-border bg-card p-5" aria-labelledby="editorial-featuring-heading">
      <h2 id="editorial-featuring-heading" className="text-lg font-semibold">Editorial featuring</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        Paid Premium campaigns can be submitted for IFund editorial picks on Discover.
        Editors choose the picks; featuring never guarantees donations.
      </p>
      {state.unavailable
        ? <p role="status" className="mt-3 text-sm text-muted-foreground">Editorial featuring isn't available on this deployment yet.</p>
        : !state.eligible
          ? <p role="status" className="mt-3 text-sm text-muted-foreground">Editorial featuring is a paid Premium feature. The free trial does not include it.</p>
          : campaigns.length === 0
            ? <p role="status" className="mt-3 text-sm text-muted-foreground">Publish a campaign first, then submit it here.</p>
            : <ul className="mt-3 space-y-2">
                {campaigns.map((campaign) => {
                  const feature = byCampaign.get(campaign.id);
                  return <li key={campaign.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3">
                    <span className="min-w-0 text-sm font-semibold">{campaign.title}</span>
                    {feature?.status === "featured"
                      ? <span className="text-sm text-muted-foreground">Editorial pick until {new Date(feature.featured_until).toLocaleDateString()}</span>
                      : feature?.status === "submitted"
                        ? <span className="text-sm text-muted-foreground">Submitted — awaiting editor review</span>
                        : <button type="button" disabled={busyId === campaign.id}
                            onClick={() => submit(campaign.id)}
                            className="min-h-11 rounded-xl bg-cyan-700 px-4 text-sm font-semibold text-white disabled:opacity-50">
                            {busyId === campaign.id ? "Submitting…" : "Submit for editorial pick"}
                          </button>}
                  </li>;
                })}
              </ul>}
      {note && <p role="status" className="mt-3 text-sm">{note}</p>}
    </section>
  );
}

// Admin pick/end controls. Server RPCs require a verified admin; this UI is
// only a form. Grandfathered placement is for pre-existing featured
// campaigns and is labeled as such.
export function EditorialFeaturingAdmin() {
  const [campaignId, setCampaignId] = useState("");
  const [days, setDays] = useState("7");
  const [grandfathered, setGrandfathered] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const validId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(campaignId.trim());

  async function run(action) {
    if (!validId || busy) return;
    setBusy(true); setNote("");
    try {
      const { data, error } = action === "pick"
        ? await authClient().rpc("ifund_editorial_feature_pick", {
            p_campaign_id: campaignId.trim(),
            p_days: Math.min(30, Math.max(1, Number(days) || 7)),
            p_grandfathered: grandfathered,
          })
        : await authClient().rpc("ifund_editorial_feature_end", { p_campaign_id: campaignId.trim() });
      if (error) throw error;
      setNote(data?.ok
        ? action === "pick"
          ? `Featured as an editorial pick until ${new Date(data.featured_until).toLocaleString()}.`
          : "Editorial placement ended."
        : "Not accepted — check the campaign is published and its owner has paid Premium (or use grandfathered for pre-existing placement).");
    } catch { setNote("Couldn't complete that. Nothing was changed."); }
    finally { setBusy(false); }
  }

  return (
    <section className="rounded-2xl border border-border bg-card p-5" aria-labelledby="editorial-admin-heading">
      <h2 id="editorial-admin-heading" className="text-lg font-semibold">Editorial picks</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        Feature a paid Premium campaign on Discover, or end a placement. This is
        IFund placement only — it never publishes anywhere external.
      </p>
      <label className="mt-4 block text-sm font-semibold">Campaign ID
        <input type="text" value={campaignId} onChange={(e) => setCampaignId(e.target.value)}
          placeholder="Campaign UUID"
          className="mt-1 block min-h-11 w-full rounded-xl border border-border bg-background px-3 font-mono text-sm" />
      </label>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="text-sm font-semibold">Days (1–30)
          <input type="number" inputMode="numeric" min="1" max="30" value={days} onChange={(e) => setDays(e.target.value)}
            className="mt-1 block min-h-11 w-24 rounded-xl border border-border bg-background px-3 text-sm" />
        </label>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={grandfathered} onChange={(e) => setGrandfathered(e.target.checked)} />
          Grandfathered (pre-existing featured placement)
        </label>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" disabled={!validId || busy} onClick={() => run("pick")}
          className="min-h-11 rounded-xl bg-cyan-700 px-4 text-sm font-semibold text-white disabled:opacity-50">
          Feature as editorial pick
        </button>
        <button type="button" disabled={!validId || busy} onClick={() => run("end")}
          className="min-h-11 rounded-xl border border-border px-4 text-sm font-semibold disabled:opacity-50">
          End placement
        </button>
      </div>
      {note && <p role="status" className="mt-3 text-sm">{note}</p>}
    </section>
  );
}
