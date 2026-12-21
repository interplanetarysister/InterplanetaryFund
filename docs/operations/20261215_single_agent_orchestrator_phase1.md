# Single-agent orchestrator Phase 1 — 2026-12-15

Owner approval 2026-12-15 23:51 PST, refinement 23:54 PST.

## What changed

- **One chat: ZENITH.** Messaging, the side panel, the global companion and
  the Agents console all talk to ZENITH. There is no agent picker and no
  forced selection; legacy `?agent=` links land in the ZENITH chat with
  campaign context preserved.
- **Specialists are the team behind ZENITH**, shown in the roster
  (`AgentTeamRoster`) and named in receipts ("STORY drafted this, ZENITH
  verified it"). Their workspaces remain reachable as optional shortcuts,
  never a required step.
- **Dispatch executes.** A single-specialist draft/save request to ZENITH
  ("draft my story and save it", "make me a strategy brief", "check my
  budget breakdown", "prepare a thank-you email") runs server-side in the
  same reply: specialist draft → owner-scoped verified save → finished
  work + receipt URL. Status `completed` is set only after a verified
  save; an unverified save falls back to the honest `prepared` dispatch.
- **Least privilege stays.** `SPECIALIST_TOOL_MATRIX` in
  `worker/agents/chiefOfStaffDispatch.js` grants each specialist exactly
  one SAFE/SCOPED policy action through dispatch, checked by
  `agentActionPolicy`. ZENITH holds no money/publish tools of its own.
- **Checkpoints stay.** Money, external publishing/sending, submissions,
  fees, OAuth consent and account control never execute through dispatch;
  they remain `prepared`/`needs_input` with the member's go-ahead step
  named. Advice questions never produce a completed edit. Replies stay
  ≤2 paragraphs, story output exempt; grounding guards unchanged.
- **One permission covers the team.** The single AI Assistance switch
  grants ZENITH and every specialist together (all backend consent columns
  saved as one choice). Internal per-specialist tool limits and
  money/publish checkpoints still apply.

## Boundaries preserved

No payout-flag change, no live/simulated payments, no DNS/hosting change,
no TERMS_VERSION change, no migration. Mixed-domain decomposition is
Phase 2; standing-consent external actions are Phase 3.

## Release targets

Pages + `ifund-story-agent` + `ifund-agent-question` from the same merged
main commit (see 20261213 release rule), then signed-in verification:
ZENITH single chat + roster, "draft my story and save it" receipt URL,
advice without fake completion, send/money checkpoint.
