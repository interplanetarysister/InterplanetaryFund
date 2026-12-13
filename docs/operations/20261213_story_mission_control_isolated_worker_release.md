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
