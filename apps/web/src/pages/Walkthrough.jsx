import CosmicPhotoCredit from "@/components/cosmic/CosmicPhotoCredit";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Check, Download, Sparkles } from "lucide-react";
import { StepCard, StageJumpNav } from "@/components/ui/StageKit";
import { useAuthSession } from "@/hooks/useAuthSession";

// New-user walkthrough (owner directive 2026-12-14 landing + 2026-12-17
// finish): one sequenced guide, few words per step, every step card links
// to the real step, detail folded in collapsibles, progress kept locally
// (never a consent grant). Works signed-out and signed-in.
export const WALKTHROUGH_STEPS = Object.freeze([
  { n: 1, name: "Create your free account", hint: "One minute. No card needed.", to: "/register", cta: "Sign up free",
    detail: "Guests can browse everything. An account lets you save drafts, create campaigns and use your AI team. Free plan: 7% withdrawal fee, 15 AI creations a week." },
  { n: 2, name: "Tell us your idea", hint: "A sentence is enough.", to: "/create?manual=1", cta: "Start a campaign",
    detail: "Write what you want to make possible. It stays a private draft until you choose to publish. Add a goal, photo and details only when ready." },
  { n: 3, name: "Meet your AI team", hint: "NEXUS leads. Specialists help.", to: "/agents", cta: "Meet the agents",
    detail: "Chat with NEXUS; STORY writes, ORBIT explains money, POLARIS plans, PULSE finds opportunities. Agents draft and prepare — publishing, posting and payments always need your go-ahead." },
  { n: 4, name: "Connect your accounts", hint: "Optional. Only what you choose.", to: "/connections", cta: "See connections",
    detail: "Link social or crowdfunding accounts so sharing is one tap. Nothing connects automatically, and you can disconnect anytime." },
  { n: 5, name: "Publish and share", hint: "You press publish. Then share.", to: "/discover", cta: "See live campaigns",
    detail: "Review your draft, publish when it feels right, then share the link anywhere. Donations are $1 to $1,000,000; supporters may optionally cover PayPal fees." },
  { n: 6, name: "Track your funds", hint: "Receipts, balance, withdrawals.", to: "/finances", cta: "Open finances",
    detail: "Verified receipts stay separate from pending amounts. Withdrawal minimum is $10, with your plan's fee shown before you confirm." },
]);
const KEY = "ifund-walkthrough-progress-v1";

export default function Walkthrough() {
  const { user } = useAuthSession();
  const signedIn = Boolean(user && !user.is_anonymous);
  const [done, setDone] = useState([]);
  const [current, setCurrent] = useState(1);
  useEffect(() => {
    try { const v = JSON.parse(localStorage.getItem(KEY) || "[]"); if (Array.isArray(v)) setDone(v.filter(n => n >= 1 && n <= 6)); } catch {}
  }, []);
  function toggle(n) {
    setDone(prev => {
      const next = prev.includes(n) ? prev.filter(x => x !== n) : [...prev, n].sort();
      try { localStorage.setItem(KEY, JSON.stringify(next)); } catch {}
      return next;
    });
  }
  const steps = signedIn ? WALKTHROUGH_STEPS.map(s => s.n === 1
    ? { ...s, name: "You're signed in", hint: "Account ready. Keep going.", to: "/dashboard", cta: "Go to my dashboard",
        detail: "Your account is ready — drafts, campaigns and your AI team are saved to it. Free plan: 7% withdrawal fee, 15 AI creations a week." }
    : s) : WALKTHROUGH_STEPS;
  const step = steps[current - 1];
  return <main className="mx-auto max-w-3xl space-y-5 px-5 py-9 text-foreground sm:px-8">
    <header className="space-y-3 text-center">
      <p className="text-xs font-bold uppercase tracking-[.2em] text-cyan-600 dark:text-cyan-300">New here? Start here</p>
      <h1 className="text-3xl font-bold sm:text-4xl">Your IFund walkthrough</h1>
      <p className="text-sm text-muted-foreground">Six short steps. Tap any step to do it now.</p>
      <p aria-live="polite" className="text-sm font-semibold">{done.length} of 6 done</p>
      <div className="flex flex-wrap justify-center gap-3">
        {signedIn
          ? <Link to="/dashboard" className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-cyan-600 px-6 font-bold text-white dark:bg-cyan-300 dark:text-slate-950"><Sparkles className="h-5 w-5" /> Go to my dashboard</Link>
          : <Link to="/register" className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-cyan-600 px-6 font-bold text-white dark:bg-cyan-300 dark:text-slate-950"><Sparkles className="h-5 w-5" /> Create free account</Link>}
        <Link to="/download" className="inline-flex min-h-12 items-center gap-2 rounded-xl border-2 border-input px-5 font-semibold"><Download className="h-5 w-5" /> Get the app</Link>
      </div>
    </header>
    <StageJumpNav stages={steps} current={current} onSelect={setCurrent} label="Walkthrough steps" />
    <StepCard n={step.n} name={step.name} hint={step.hint}>
      <details className="rounded-xl border border-border p-3">
        <summary className="flex min-h-11 cursor-pointer items-center font-semibold">How this step works</summary>
        <p className="pt-2 text-sm leading-relaxed text-muted-foreground">{step.detail}</p>
      </details>
      <div className="flex flex-wrap items-center gap-3">
        <Link to={step.to} className="ifund-stage-button inline-flex min-h-12 items-center rounded-xl px-6 font-bold">{step.cta} →</Link>
        <button type="button" onClick={() => toggle(step.n)} aria-pressed={done.includes(step.n)}
          className="inline-flex min-h-12 items-center gap-2 rounded-xl border-2 border-input px-5 font-semibold">
          {done.includes(step.n) ? <><Check className="h-5 w-5" /> Done</> : "Mark done"}
        </button>
        {current < 6 && <button type="button" onClick={() => setCurrent(current + 1)} className="min-h-12 rounded-xl px-4 font-semibold underline underline-offset-4">Next step</button>}
      </div>
    </StepCard>
    <section aria-label="All walkthrough steps" className="ifund-card-grid grid gap-3 sm:grid-cols-2">
      {steps.map(s => <button key={s.n} type="button" onClick={() => setCurrent(s.n)} aria-current={current === s.n ? "step" : undefined}
        className="min-h-11 rounded-2xl border border-border bg-card p-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span className="font-bold">{s.n}. {s.name}</span>
        <span className="mt-1 block text-sm text-muted-foreground">{s.hint}{done.includes(s.n) ? " · Done ✓" : ""}</span>
      </button>)}
    </section>
    <p className="text-center text-sm text-muted-foreground">Stuck? <Link to="/help" className="inline-flex min-h-11 items-center font-semibold text-cyan-700 underline underline-offset-4 dark:text-cyan-300">Help Center</Link> · <Link to="/plans" className="inline-flex min-h-11 items-center font-semibold text-cyan-700 underline underline-offset-4 dark:text-cyan-300">Plans</Link></p>
  <CosmicPhotoCredit photoKey="milky" className="text-muted-foreground" />
  </main>;
}
