import { useEffect, useId, useState } from "react";
import { Link } from "react-router-dom";
import { Globe } from "lucide-react";
import { useAuthSession } from "@/hooks/useAuthSession";
import {
  defaultPlanetPack, getPlanetCounts, getPlanetWallet, isPlanetBuyingReady,
  upvoteWithPlanets,
} from "@/lib/planetApi";
import { PLANET_PACKS, PLANET_PURCHASE_DISCLOSURE, planetPurchaseLine, topUpNeeded } from "@/lib/planets.mjs";
import PlanetCheckout from "@/components/planets/PlanetCheckout";
import { plural } from "@/lib/plural.mjs";

// Buying is gated on the server readiness contract (ready, $1 unit, exact
// packs, USD, no auto-renewal), never a hardcoded client flag. The export
// name stays for compatibility; it now derives from a readiness response.
export const PLANET_BUYING_ENABLED = (readiness) => isPlanetBuyingReady(readiness);

export function PlanetPurchase({ needed = 0, onClose, onPurchased }) {
  const { user, status } = useAuthSession();
  const [pack, setPack] = useState(() => defaultPlanetPack(needed));
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [buyingEnabled, setBuyingEnabled] = useState(false);
  return <div role="region" aria-label="Buy planets" data-buying-enabled={buyingEnabled}
    className="space-y-3 rounded-xl border border-border bg-card p-4">
    <div className="flex flex-wrap gap-2" role="group" aria-label="Planet packs">
      {PLANET_PACKS.map(p => <button key={p} type="button" aria-pressed={pack === p}
        disabled={checkoutBusy}
        onClick={() => setPack(p)}
        className={`min-h-11 rounded-xl border px-4 font-semibold disabled:opacity-50 ${pack === p ? "bg-primary text-primary-foreground" : "bg-card"}`}>
        {p}</button>)}
    </div>
    <p className="font-semibold">{planetPurchaseLine(pack)}</p>
    <p className="text-sm text-muted-foreground">{PLANET_PURCHASE_DISCLOSURE}</p>
    {status === "loading"
      ? <p role="status" className="text-sm text-muted-foreground">Checking sign-in…</p>
      : !user
        ? <p className="text-sm"><Link className="text-primary underline" to="/login?returnTo=%2Fsocial">Sign in</Link> to buy planets.</p>
        : <PlanetCheckout key={pack} pack={pack} onPurchased={onPurchased}
            onReadinessChange={setBuyingEnabled} onBusyChange={setCheckoutBusy} />}
    <div className="flex flex-wrap gap-2">
      <Link to="/help/planets" aria-label="Learn more about planets" className="inline-flex min-h-11 items-center rounded-xl border border-border px-4">Learn more</Link>
      {onClose && <button type="button" onClick={onClose} className="min-h-11 rounded-xl border border-border px-4">Close</button>}
    </div>
  </div>;
}

export default function PlanetButton({ type, id, count: countProp, onCount }) {
  const [fetchedCount, setFetchedCount] = useState(0);
  const count = countProp ?? fetchedCount;
  useEffect(() => {
    if (countProp !== undefined) return;
    let active = true;
    getPlanetCounts([{ type, id: String(id) }]).then(c => {
      if (active) setFetchedCount(c[`${type}:${id}`] || 0); });
    return () => { active = false; };
  }, [type, id, countProp]);
  const { user } = useAuthSession();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(1);
  const [balance, setBalance] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const panelId = useId();

  async function toggle() {
    setOpen(v => !v); setError(""); setNotice("");
    if (!open && user && balance === null) {
      const wallet = await getPlanetWallet();
      setBalance(wallet ? wallet.balance : 0);
    }
  }
  async function give() {
    if (!user || busy) return;
    setBusy(true); setError("");
    try {
      const result = await upvoteWithPlanets(type, id, amount);
      setBalance(result.balance);
      setFetchedCount(result.targetPlanets); onCount?.(result.targetPlanets);
      setNotice(`+${plural(amount, "planet")}`);
      setOpen(false);
    } catch (cause) {
      setError(/not enough/i.test(cause.message) ? "Not enough planets." : cause.message);
      const wallet = await getPlanetWallet();
      if (wallet) setBalance(wallet.balance);
    } finally { setBusy(false); }
  }
  async function handlePurchased({ planets, balance: capturedBalance } = {}) {
    // Re-fetch the wallet so the balance (and therefore `needed`, which
    // re-enables Upvote once covered) reflects the credited purchase; fall
    // back to the capture response balance if the wallet read fails.
    const wallet = await getPlanetWallet();
    if (wallet) setBalance(wallet.balance);
    else if (Number.isSafeInteger(capturedBalance)) setBalance(capturedBalance);
    setError("");
    if (planets) setNotice(`+${plural(planets, "planet")}`);
  }
  const needed = balance === null ? 0 : topUpNeeded(balance, amount);
  return <span className="inline-flex flex-col gap-2">
    <button type="button" onClick={toggle} aria-expanded={open} aria-controls={panelId}
      aria-label={`Upvote with planets, ${plural(count, "planet")}`}
      className="ifund-interactive inline-flex min-h-11 items-center gap-2 text-primary">
      <Globe size={17} aria-hidden="true" /> {plural(count, "Planet")}
    </button>
    {notice && <span role="status" className="text-sm text-primary">{notice}</span>}
    {open && (!user
      ? <span id={panelId} className="text-sm"><Link className="text-primary underline" to="/login?returnTo=%2Fsocial">Sign in</Link> to upvote with planets.</span>
      : <span id={panelId} className="space-y-3 rounded-xl border border-border p-3">
          <span className="flex flex-wrap items-center gap-2">
            {[1, 5, 10].map(n => <button key={n} type="button" aria-pressed={amount === n}
              onClick={() => setAmount(n)}
              className={`min-h-11 rounded-xl border px-4 font-semibold ${amount === n ? "bg-primary text-primary-foreground" : "bg-card"}`}>{n}</button>)}
            <button type="button" disabled={busy || needed > 0} onClick={give}
              className="min-h-11 rounded-xl bg-primary px-5 font-semibold text-primary-foreground disabled:opacity-50">
              {busy ? "Giving…" : "Upvote"}</button>
          </span>
          {balance !== null && <span className="block text-sm text-muted-foreground">Balance: {plural(balance, "planet")}</span>}
          {error && <span role="alert" className="block text-sm text-destructive">{error}</span>}
          {needed > 0 && <PlanetPurchase needed={needed} onPurchased={handlePurchased} />}
        </span>)}
  </span>;
}

export function PlanetFeatureButton({ type, id }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const panelId = useId();
  async function feature() {
    setBusy(true); setMsg("");
    try {
      const { featureWithPlanets } = await import("@/lib/planetApi");
      const result = await featureWithPlanets(type, id, 10);
      setMsg(`Featured until ${new Date(result.endsAt).toLocaleDateString()}`);
      setOpen(false);
    } catch (cause) { setMsg(cause.message); }
    finally { setBusy(false); }
  }
  return <span className="inline-flex flex-col gap-2">
    <button type="button" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(v => !v)}
      className="ifund-interactive inline-flex min-h-11 items-center text-primary">Feature</button>
    {msg && <span role="status" className="text-sm text-muted-foreground">{msg}</span>}
    {open && <span id={panelId} className="space-y-2 rounded-xl border border-border p-3">
      <span className="block text-sm">10 planets · 24 hours, labeled Featured.</span>
      <button type="button" disabled={busy} onClick={feature}
        className="min-h-11 rounded-xl bg-primary px-5 font-semibold text-primary-foreground disabled:opacity-50">
        {busy ? "Featuring…" : "Feature for 10 planets"}</button>
    </span>}
  </span>;
}
