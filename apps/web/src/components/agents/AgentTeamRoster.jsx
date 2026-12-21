import React from "react";
import { Link } from "react-router-dom";
import { AGENT_IDENTITIES, AgentIdentityIcon } from "@/components/agents/AgentIdentityIcon";

// Single-agent front door (owner directive 2026-12-15): members chat with
// ZENITH only — no agent picker, no forced selection. The specialists are
// functioning members of the IFund team behind ZENITH: ZENITH routes each
// task to the right specialist, they do the work, and ZENITH verifies it
// and returns the receipt in the same chat. That team-behind-one-chat
// model is how ZENITH can do more than a single general chatbot: writing,
// finance checks, strategy, outreach, growth and connections each get a
// specialist, while the member keeps one conversation. Specialist
// workspaces stay reachable from the roster, but they are optional —
// never a required step to get work done.
export const TEAM_SPECIALIST_IDS = Object.freeze([
  "story", "polaris", "orbit", "echo", "pulse", "forge", "link", "discover", "reach",
]);

export const SINGLE_AGENT_EXPLANATION =
  "You chat with ZENITH — one agent, one conversation, no picking who to ask. " +
  "Behind ZENITH is your IFund specialist team: ZENITH routes each task to the right specialist, " +
  "they do the work, and ZENITH verifies it and brings back the finished result with a receipt. " +
  "That is how ZENITH can handle writing, budgets, strategy, outreach, growth and connections in one chat, " +
  "instead of one general chatbot trying to do everything alone.";

export const ONE_PERMISSION_EXPLANATION =
  "One AI permission covers ZENITH and the whole specialist team — you never grant access agent by agent. " +
  "Inside the team, each specialist still only gets the tools its job needs, and money movement, " +
  "publishing, sending and account connections always stop for your go-ahead.";

// onDark: rendered inside the always-dark AgentSidePanel, where theme
// tokens (text-muted-foreground/bg-card/border-border) resolve to light-
// theme values and become invisible (~1.09:1). Explicit slate colors
// keep the roster readable there; light surfaces keep theme tokens.
export default function AgentTeamRoster({ compact = false, onDark = false }) {
  const muted = onDark ? "text-slate-300" : "text-muted-foreground";
  const chip = onDark
    ? "border-slate-600 bg-slate-800/70 text-slate-100 hover:bg-cyan-500/20 focus-visible:ring-cyan-300"
    : "border-border bg-card hover:bg-cyan-500/10 focus-visible:ring-ring";
  return (
    <section aria-label="Your IFund specialist team behind ZENITH" className="space-y-2">
      <p className={"text-sm " + muted}>{SINGLE_AGENT_EXPLANATION}</p>
      <p className={"text-xs " + muted}>{ONE_PERMISSION_EXPLANATION}</p>
      <ul className="flex flex-wrap gap-2" aria-label="Specialists on your team">
        {TEAM_SPECIALIST_IDS.map(id => {
          const agent = AGENT_IDENTITIES[id];
          return (
            <li key={id}>
              <Link
                to={`/agents?agent=${id}`}
                title={`${agent.name} — ${agent.role} (optional workspace)`}
                aria-label={`${agent.name}, ${agent.role}, on your team behind ZENITH. Open optional workspace.`}
                className={"inline-flex min-h-11 items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 " + chip}
              >
                <AgentIdentityIcon identity={id} size={compact ? 22 : 28} />
                <span>{agent.name}</span>
                {!compact && <span className={"text-xs " + muted}>{agent.role}</span>}
              </Link>
            </li>
          );
        })}
      </ul>
      <p className={"text-xs " + muted}>
        Specialist workspaces are optional shortcuts — ask ZENITH here and the team does the work in this chat.
      </p>
    </section>
  );
}
