import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getPlanetLeaderboard, getPlanetWallet } from "@/lib/planetApi";
import { useAuthSession } from "@/hooks/useAuthSession";
import { plural } from "@/lib/plural.mjs";

const PERIODS = [["lifetime", "Lifetime"], ["monthly", "Monthly"], ["weekly", "Weekly"]];
const KINDS = [["creators", "Creators"], ["gifters", "Gifters"]];

export default function PlanetLeaderboard() {
  const { user } = useAuthSession();
  const [period, setPeriod] = useState("lifetime");
  const [kind, setKind] = useState("creators");
  const [rows, setRows] = useState([]);
  const [wallet, setWallet] = useState(null);
  useEffect(() => {
    let active = true;
    getPlanetLeaderboard(period, kind).then(data => { if (active) setRows(data); });
    return () => { active = false; };
  }, [period, kind]);
  useEffect(() => {
    if (!user) { setWallet(null); return; }
    let active = true;
    getPlanetWallet().then(data => { if (active) setWallet(data); });
    return () => { active = false; };
  }, [user]);
  return <details className="rounded-2xl border border-border bg-card p-4">
    <summary className="flex min-h-11 cursor-pointer items-center font-semibold">
      Planet leaderboard{wallet ? ` · ${plural(wallet.balance, "planet")} · ${wallet.lifetimeReceived} lifetime` : ""}
    </summary>
    <div className="mt-3 space-y-3">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Leaderboard period">
        {PERIODS.map(([id, label]) => <button key={id} type="button" aria-pressed={period === id}
          onClick={() => setPeriod(id)}
          className={`min-h-11 rounded-xl border px-4 font-semibold ${period === id ? "bg-primary text-primary-foreground" : "bg-card"}`}>{label}</button>)}
        {KINDS.map(([id, label]) => <button key={id} type="button" aria-pressed={kind === id}
          onClick={() => setKind(id)}
          className={`min-h-11 rounded-xl border px-4 font-semibold ${kind === id ? "bg-primary text-primary-foreground" : "bg-card"}`}>{label}</button>)}
      </div>
      {rows.length ? <ol className="space-y-1">
        {rows.map((row, i) => <li key={row.memberId || `member-${i}`} className="flex min-h-11 items-center justify-between gap-3">
          <span className="min-w-0 truncate">{i + 1}. {row.handle
            ? <Link className="text-primary underline" to={`/u/${row.memberId}`}>{row.displayName}</Link>
            : row.displayName}</span>
          <span className="font-semibold">{plural(row.planets, "planet")}</span>
        </li>)}
      </ol> : <p className="text-sm text-muted-foreground">No planets yet. Be the first.</p>}
      <Link to="/help/planets" className="inline-flex min-h-11 items-center text-primary underline">How planets work</Link>
    </div>
  </details>;
}
