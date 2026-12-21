> **Historical / superseded where it conflicts.** Current state (Dec 17, 2026): [CURRENT_STATE_20261217.md](../operations/CURRENT_STATE_20261217.md) — tiers Free/Premium/Unlimited (7%/3%/1%), no 40-page cap, ZENITH (formerly NEXUS) single-agent front door, Supabase+Cloudflare canonical. Do not use old tier/fee/agent/Base44/Convex info below as current.

# Story and Mission Control isolated Worker release — 2026-12-13

## Why this exists

Pages production and the bound agent Workers are separate deployment targets.
Updating Pages alone does not update either bound Worker:

| Member path | Pages binding | Standalone Worker | Source entrypoint |
| --- | --- | --- | --- |
| Story suggestions | `IFUND_STORY_AGENT` | `ifund-story-agent` | `worker/agents/story.js` |
| Ask Mission Control | `IFUND_AGENT_SERVICE` | `ifund-agent-question` | `worker/agents/teamQuestionWorker.js` |

The 2026-12-13 signed-in failures were deployment drift: Pages contained the
hosted-fallback and executor repairs, while the two bound Workers still ran
older bundles. Story therefore kept returning “Writing suggestions are
temporarily unavailable” after the workforce free-plan verification expired,
and Mission Control kept returning receipts without campaign links and with
echoed draft text.

## Release rule

Whenever Story, workforce, provider, team-question, agent-action, or shared
agent-context code changes, release all affected targets from the same merged
main commit:

1. Cloudflare Pages `interplanetaryfund-migration`.
2. `ifund-story-agent` from `worker/agents/story.js`.
3. `ifund-agent-question` from `worker/agents/teamQuestionWorker.js`.

Preserve each Worker's existing bindings and secret bindings. Do not deploy
Pages with a Wrangler config inside `apps/web`; that can replace the Pages
production configuration. Do not change DNS, payout execution, or publish
flags as part of this release.

## Verification markers

After deployment, read back each Worker's settings and deployed code markers:

- Story contains `hosted_fallback` and `runTextModel`.
- Mission Control contains `campaign_path` and `runTextModel`, and no longer
  uses “open it from My Campaigns” as the create-receipt fallback.
- Pages still has its AI and R2 bindings, service bindings, plain variables,
  secret variables, `fail_open`, and disabled Git-connected deployments.

Signed-out checks are necessary but not sufficient. Completion requires the
signed-in owner flow: Story generation, exact draft creation with a working
receipt link and authored fields, advice-editor opening, and advice answers
without false action claims.

## 2026-12-16 Worker update (release `2026.12.16-1`)

Both isolated Workers report the shared release marker from
`worker/agents/workerMeta.js`: `GET /health` on each Worker returns
`service`, `release`, enabled/configured flags, team-context state and
membership/publishing truth (public, `max-age=30`); every JSON response
carries `x-ifund-worker-release`. Mission Control previously had no
`/health` (404) — it now mirrors Story. Error bodies carry
machine-readable `code` values (`daily_limit`, `already_reserved`,
`request_conflict`, `method_not_allowed`, `not_found`), 405s carry
`Allow`, queued Story replies carry `Retry-After`, and 5xx errors log a
content-free structured event (service/path/status/code/release only).
Deploy both Workers from the same merged main commit with existing
bindings preserved (`keep_bindings: ["secret_text"]`); verify `/health`
release matches the merged marker and signed-out question/draft calls
still return 401.
