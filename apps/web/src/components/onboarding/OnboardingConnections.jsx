import { useState } from "react";
import { useConnectionWorkspace } from "@/hooks/useConnectionWorkspace";
import ConnectionDetailPanel, { BUTTON, BrandMark } from "@/components/connections/ConnectionDetailPanel";
import { CONNECTION_PLATFORMS, selectedConnectionPlatform, matchesStoredConnection, OAUTH_PLATFORM_IDS, connectedGlowStyle, connectionIconState } from "@/lib/connectionCatalog.mjs";

// Step 3 of the revived /onboarding flow: offer integrations after the
// agent-permissions choice and after email verification.
//
// Tile order follows the town.ai parity design: Google first (the core
// integration), then YouTube, then the social platforms fundraisers publish
// to, then work apps with real OAuth, then link-only fundraisers, then
// Google-app shortcuts that are honestly labeled as no-access.
//
// Every tile reuses the shared ConnectionDetailPanel and
// useConnectionWorkspace — the same authorization request, persistent-link
// tick, host-checked provider sign-in, and owner-scoped RPCs as the
// Connections page. Connecting never authorizes posting; nothing here
// publishes, and each provider is an affirmative tap. Skip is always
// available, and the step never blocks reaching the dashboard.
//
// What this step does NOT do: it cannot pull saved passwords out of the
// user's Google account or device. When IFund sends the member to a
// provider's own sign-in page, the member's own browser or device can fill
// in that provider's saved login there — that is the real meaning of
// "device saved account info" in this flow, and the copy says exactly that.
const GROUPS = [
  {
    id: "google",
    title: "Start with Google",
    note: "One Google sign-in covers your identity here, and YouTube uses the same Google account.",
    ids: ["google", "youtube"],
  },
  {
    id: "social",
    title: "Social — where fundraisers are shared",
    note: "Connect the profiles you publish from. Connecting never posts for you.",
    ids: ["instagram", "facebook", "x", "tiktok", "linkedin"],
  },
  {
    id: "work",
    title: "Work apps",
    note: "Real account connections for the team apps you use.",
    ids: ["slack", "discord", "github"],
  },
  {
    id: "fundraisers",
    title: "Your existing fundraisers",
    note: "Saved as private links — these are not account connections.",
    ids: ["justgiving", "gofundme", "kickstarter", "indiegogo", "fundrazr", "fundly", "givesendgo", "kofi", "buymeacoffee", "spotfund", "gumroad", "givebutter", "donorbox"],
  },
  {
    id: "google-apps",
    title: "Google apps — shortcuts",
    note: "Open in Google — no account access shared.",
    ids: ["gmail", "googledrive", "googlecalendar", "googledocs", "googlesheets", "googleforms", "google_contacts", "google_photos", "googletasks"],
  },
];

export const ONBOARDING_CONNECTION_GROUPS = GROUPS;

export default function OnboardingConnections({ onExit }) {
  const [selectedId, setSelectedId] = useState("google");
  const selected = selectedConnectionPlatform(selectedId) || CONNECTION_PLATFORMS[0];
  const workspace = useConnectionWorkspace(selected);
  const { user, records, links, loading, providerReady } = workspace;
  const signedInWithGoogle = Array.isArray(user?.app_metadata?.providers) && user.app_metadata.providers.includes("google");

  function tileState(platform) {
    const verified = records.some((row) => row.status === "connected" && row.verified_at && matchesStoredConnection(row, OAUTH_PLATFORM_IDS[platform.id]));
    const savedLink = links.some((link) => link.provider === platform.id);
    return { verified, savedLink };
  }

  return (
    <div className="space-y-5">
      <p className="text-sm text-muted-foreground">
        Connect your accounts and manage their permissions here. Connecting an account does not give iFund permission to publish for you.
      </p>
      {signedInWithGoogle && (
        <p role="status" className="rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-3 text-sm">
          You signed in with Google — connect it here too so your agents can use it. You&apos;ll still review the request and approve it on Google&apos;s own page.
        </p>
      )}
      <p className="text-sm text-muted-foreground">
        You&apos;ll sign in on each provider&apos;s own page. If your device has your login saved for that provider, it can fill it in there.
      </p>
      {GROUPS.map((group) => (
        <div key={group.id} className="space-y-2">
          <h3 className="font-semibold">{group.title}</h3>
          <p className="text-xs text-muted-foreground">{group.note}</p>
          {/* Container-sized grid (PR #459): auto-fill/minmax(112px,1fr) keeps
            tiles >=112px at any column width; overflow-hidden + break-normal
            keep labels inside their tile. */}
          <div className="grid grid-cols-[repeat(auto-fill,minmax(112px,1fr))] gap-3" aria-label={group.title}>
            {group.ids.map((id) => {
              const platform = selectedConnectionPlatform(id);
              if (!platform) return null;
              const active = selected.id === platform.id;
              const { verified, savedLink } = tileState(platform);
              const state = connectionIconState(platform, { connected: verified, providerReady });
              const stateLabel = state === "connected" ? "Securely connected" : state === "available" ? "Available to connect" : "Secure sign-in not set up yet";
              return (
                <button
                  type="button"
                  key={platform.id}
                  aria-pressed={active}
                  aria-controls="connection-details"
                  aria-label={platform.name + " — " + stateLabel}
                  data-connection-state={state}
                  onClick={() => setSelectedId(platform.id)}
                  title={"View " + platform.name + " connection steps" + (state === "unavailable" ? " — secure sign-in is not set up yet" : "")}
                  style={state === "connected" ? connectedGlowStyle(platform) : undefined}
                  className={
                    "relative flex min-h-28 min-w-0 flex-col items-center justify-start gap-2 overflow-hidden rounded-2xl border bg-card px-2 py-3 text-center text-xs font-semibold leading-tight hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary " +
                    (active ? "border-primary ring-2 ring-primary/30" : state === "connected" ? "border-emerald-500/50" : "border-border")
                  }
                >
                  <BrandMark platform={platform} tone={state === "unavailable" ? "muted" : "color"} />
                  <span title={platform.name} className="w-full min-w-0 break-normal">{platform.name}</span>
                  {(verified || savedLink) && (
                    <span className={"absolute right-1 top-1 size-2.5 rounded-full " + (verified ? "bg-emerald-500" : "bg-cyan-500")} aria-label={verified ? "Securely connected" : "Saved page link"} />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      ))}
      {loading ? (
        <p role="status" className="text-sm text-muted-foreground">
          Loading your connections…
        </p>
      ) : (
        <ConnectionDetailPanel workspace={workspace} />
      )}
      <div className="flex flex-wrap gap-3">
        <button type="button" className={BUTTON} onClick={onExit}>
          Skip for now
        </button>
        <button type="button" className={BUTTON} onClick={onExit}>
          I&apos;ll do this later
        </button>
      </div>
    </div>
  );
}
