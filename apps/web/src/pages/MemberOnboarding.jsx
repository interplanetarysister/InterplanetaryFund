import CosmicPhotoCredit from "@/components/cosmic/CosmicPhotoCredit";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { loadMyProfile, saveMyProfile } from "@/lib/memberProfile";
import { markOnboardingSeen } from "@/lib/onboardingProgress";
import { authClient } from "@/api/auth";
import AIPermissionPreferences from "@/components/permissions/AIPermissionPreferences";
import OnboardingConnections from "@/components/onboarding/OnboardingConnections";
import { StageHeader, stageClass } from "@/components/ui/StageKit";

const fieldClass = "mt-1 min-h-11 w-full rounded-xl border border-input bg-background px-3 py-2";
const buttonClass = "inline-flex min-h-11 items-center justify-center rounded-xl border border-border px-4 py-2 font-semibold";

/**
 * A real member onboarding path using the same owner-scoped profile RPCs as
 * /profile. Provider connections, marketing authorization and campaign posting
 * are deliberately separate affirmative actions, not implied consent.
 */
export default function MemberOnboarding({ embedded = false }) {
  const Wrapper = embedded ? "section" : "main";
  const navigate = useNavigate();
  const [phase, setPhase] = useState("loading");
  const [profile, setProfile] = useState(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let live = true;
    setPhase("loading"); setError(""); setSaved(false);
    loadMyProfile().then(data => {
      if (!live) return;
      setProfile({
        ...data,
        display_name: data.display_name || "",
        handle: data.handle || "",
        bio: data.bio || "",
        public_profile_enabled: data.public_profile_enabled === true,
        show_posts: data.show_posts === true,
        featured_campaign_ids: Array.isArray(data.featured_campaign_ids) ? data.featured_campaign_ids : [],
      });
      setPhase("ready");
    }).catch(cause => {
      if (live) { setError(cause?.message || "Your profile could not be loaded."); setPhase("error"); }
    });
    return () => { live = false; };
  }, [revision]);

  function change(field, value) {
    setProfile(current => ({ ...current, [field]: value }));
    setSaved(false);
  }
  // Finishing or skipping the connections step records the first-run marker
  // (best effort — a missing marker column must never block the dashboard)
  // and returns the member to the dashboard.
  async function finishOnboarding() {
    if (profile?.id) {
      try { await markOnboardingSeen(authClient(), profile.id); } catch { /* Marker is best effort. */ }
    }
    navigate("/dashboard", { replace: true });
  }
  async function save(event) {
    event.preventDefault();
    if (phase !== "ready" || !profile) return;
    const name = profile.display_name.trim();
    const handle = profile.handle.trim();
    if (profile.public_profile_enabled && !name) {
      setError("Add a display name before making your profile public."); return;
    }
    if (handle && !/^[A-Za-z0-9_-]{3,32}$/.test(handle)) {
      setError("Use 3–32 letters, numbers, underscores, or hyphens for your handle."); return;
    }
    setPhase("saving"); setError(""); setSaved(false);
    try {
      const updated = await saveMyProfile({
        ...profile, display_name: name, handle, bio: profile.bio.trim(),
      });
      setProfile(current => ({ ...current, ...updated }));
      setSaved(true); setPhase("ready");
    } catch (cause) {
      setError(cause?.message || "Profile changes were not saved.");
      setPhase("ready");
    }
  }

  // Only unambiguous client validation messages mark a field invalid;
  // generic save failures stay form-level (the form's aria-describedby)
  // rather than blaming display name or handle.
  const errorFieldId = error === "Add a display name before making your profile public." ? "onboarding-display-name"
    : error === "Use 3–32 letters, numbers, underscores, or hyphens for your handle." ? "onboarding-handle"
    : null;

  return <Wrapper className="mx-auto max-w-3xl space-y-6 px-5 py-9 text-foreground sm:px-8">
    <header className="space-y-3">
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-500">Welcome to Interplanetary Fund</p>
      <h1 className="text-3xl font-bold">Set up your fundraising workspace</h1>
      <p className="text-sm text-muted-foreground">Choose what to share, then create a campaign or connect an outside account when you are ready. Nothing is published or connected automatically.</p>
    </header>
    <section className="rounded-2xl border border-cyan-400/30 bg-gradient-to-br from-cyan-500/10 to-indigo-500/10 p-5 sm:p-6" aria-label="Meet your helpers and take a quick tour">
      <h2 className="text-xl font-semibold">Meet your team</h2>
      <p className="mt-2 text-sm text-muted-foreground">Ten agent helpers are available for writing, campaign plans, finances, opportunities, growth, connections and communications. NEXUS helps you choose the right one. Advice is yours to review, and no message, post, payment or connection is authorized just by opening a chat.</p>
      <div className="ifund-card-grid mt-4 grid gap-2 sm:grid-cols-3">
        <div className="rounded-xl border border-border bg-card p-3"><strong className="text-sm">NEXUS</strong><p className="text-xs text-muted-foreground">Where do I begin?</p></div>
        <div className="rounded-xl border border-border bg-card p-3"><strong className="text-sm">STORY</strong><p className="text-xs text-muted-foreground">Help me tell my story.</p></div>
        <div className="rounded-xl border border-border bg-card p-3"><strong className="text-sm">ORBIT</strong><p className="text-xs text-muted-foreground">Help me understand my funds.</p></div>
      </div>
      <p className="mt-3 text-sm">Look for <strong>Log in / Account</strong> and <strong>Ask IFund</strong> floating side by side at the bottom right. Log in / Account is on the homepage too; agent chat appears on other pages. The <strong>+</strong> button at bottom left opens quick actions.</p>
      <p className="mt-2 text-sm text-muted-foreground">A short guide pops up the first time you visit each main page after onboarding. Select Got it to dismiss that page's tip permanently in this browser.</p>
      <div className="mt-4 flex flex-wrap gap-3"><Link to="/walkthrough" className={buttonClass}>Open the walkthrough guide</Link><Link to="/agents" className={buttonClass}>Meet all agents</Link><Link to="/dashboard" className={buttonClass}>Explore your dashboard</Link></div>
    </section>
    {phase === "loading" && <p role="status">Loading your private profile…</p>}
    {phase === "error" && <section className="space-y-3 rounded-xl border border-destructive/40 p-5" role="alert">
      <p>{error}</p>
      <button type="button" className={buttonClass} onClick={() => setRevision(n => n + 1)}>Retry loading</button>
    </section>}
    {profile && (phase === "ready" || phase === "saving") && <>
      <form onSubmit={save} aria-describedby={error ? "onboarding-form-error" : undefined} className={`${stageClass(1)} ifund-stage-outline space-y-5 rounded-2xl bg-card p-5 sm:p-7`}>
        <StageHeader n={1} name="Your profile" />
        <p className="text-sm text-muted-foreground">Your changes are saved only to your verified account after you select Save.</p>
        <fieldset disabled={phase === "saving"} className="space-y-4 disabled:opacity-60">
          <label className="block text-sm font-medium">Display name
            <input id="onboarding-display-name" className={fieldClass} value={profile.display_name} onChange={event => change("display_name", event.target.value)} maxLength={100} required={profile.public_profile_enabled} autoComplete="nickname" aria-invalid={errorFieldId === "onboarding-display-name" || undefined} aria-errormessage={errorFieldId === "onboarding-display-name" ? "onboarding-form-error" : undefined} aria-describedby={errorFieldId === "onboarding-display-name" ? "onboarding-form-error" : undefined} />
          </label>
          <label className="block text-sm font-medium">Handle (optional)
            <input id="onboarding-handle" className={fieldClass} value={profile.handle} onChange={event => change("handle", event.target.value)} maxLength={32} pattern="[A-Za-z0-9_-]{3,32}" aria-invalid={errorFieldId === "onboarding-handle" || undefined} aria-errormessage={errorFieldId === "onboarding-handle" ? "onboarding-form-error" : undefined} aria-describedby={errorFieldId === "onboarding-handle" ? "onboarding-handle-help onboarding-form-error" : "onboarding-handle-help"} />
            <span id="onboarding-handle-help" className="block pt-1 text-xs text-muted-foreground">3–32 letters, numbers, underscores or hyphens.</span>
          </label>
          <label className="block text-sm font-medium">About you (optional)
            <textarea className={fieldClass} rows={3} maxLength={900} value={profile.bio} onChange={event => change("bio", event.target.value)} />
          </label>
          <label className="flex min-h-11 items-center gap-3 text-sm">
            <input type="checkbox" checked={profile.public_profile_enabled} onChange={event => change("public_profile_enabled", event.target.checked)} />
            Let others visit my public profile
          </label>
          <label className="flex min-h-11 items-center gap-3 text-sm">
            <input type="checkbox" checked={profile.show_posts} onChange={event => change("show_posts", event.target.checked)} />
            Show my public posts on my profile
          </label>
          {error && <p id="onboarding-form-error" role="alert" className="text-sm text-destructive">{error}</p>}
          {saved && <p role="status" className="text-sm text-emerald-600 dark:text-emerald-400">Your profile was saved to your account.</p>}
          <button type="submit" className="min-h-11 rounded-xl bg-primary px-5 font-semibold text-primary-foreground" disabled={phase === "saving"}>{phase === "saving" ? "Saving…" : "Save profile"}</button>
        </fieldset>
      </form>
      <section aria-label="Stage 2: AI Assistance" className={`${stageClass(2)} ifund-stage-outline space-y-3 rounded-2xl bg-card p-5 sm:p-7`}>
        <StageHeader n={2} name="AI Assistance" />
        <p className="text-sm text-muted-foreground">You can turn IFund AI help on or off anytime from your account. It can help with campaigns and ideas, but posting, outside accounts, messages, and payments still require separate approval.</p>
        <AIPermissionPreferences />
        <Link className={buttonClass} to="/permissions">Manage IFund Permissions</Link>
      </section>
      <section aria-label="Stage 3: Connect your accounts" className={`${stageClass(3)} ifund-stage-outline space-y-3 rounded-2xl bg-card p-5 sm:p-7`}>
        <StageHeader n={3} name="Connect your accounts" />
        <OnboardingConnections onExit={finishOnboarding} />
      </section>
      <section aria-label="Stage 4: Start fundraising" className={`${stageClass(4)} ifund-stage-outline space-y-3 rounded-2xl bg-card p-5 sm:p-7`}>
        <StageHeader n={4} name="Start fundraising" />
        <p className="text-sm text-muted-foreground">Explore campaigns or write a private draft. Saving or publishing requires your explicit action.</p>
        <div className="flex flex-wrap gap-3">
          <Link className={buttonClass} to="/create">Create a campaign</Link>
          <Link className={buttonClass} to="/dashboard">Go to dashboard</Link>
          <Link className={buttonClass} to="/discover">Explore campaigns</Link>
        </div>
      </section>
    </>}
  <CosmicPhotoCredit photoKey="nebula" className="text-muted-foreground" />
  </Wrapper>;
}
