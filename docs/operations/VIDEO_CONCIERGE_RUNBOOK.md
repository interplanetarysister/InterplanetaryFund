> **Historical / superseded where it conflicts.** Current state (Dec 17, 2026): [CURRENT_STATE_20261217.md](../operations/CURRENT_STATE_20261217.md) — tiers Free/Premium/Unlimited (7%/3%/1%), no 40-page cap, NEXUS single-agent front door, Supabase+Cloudflare canonical. Do not use old tier/fee/agent/Base44/Convex info below as current.

# Video concierge — operator runbook

The executive concierge is the outside agent that makes IFund's AI
videos. There is no video model call inside IFund on this route: a
member's request is briefed server-side, parked in a queue, and an
outside agent picks it up, makes the video elsewhere, and returns the
finished file through the pickup API. This runbook is the whole loop.

## Status (2026-11-30)

- Provider selected by the owner: `executive-concierge`
  (`IFUND_VIDEO_PROVIDER=executive-concierge`,
  `IFUND_VIDEO_AI_ENABLED=enabled`).
- The concierge database migration is already live in production
  Supabase: the jobs table carries `brief`/`campaign_id`, the state
  check accepts `awaiting_concierge`, and
  `ifund_ai_content_complete_for_owner` exists, granted to the service
  role only. (The migration file header still says "NOT applied to
  production" — that is stale; the live schema was verified
  2026-11-30.)
- The pickup secret `CONCIERGE_PICKUP_SECRET` is bound in the
  Cloudflare Pages production environment (secret, never in the repo).
  It takes effect on the next production deploy, like every Pages env
  var. Its value is held only through the secure channel to the
  operator — if the value is lost, rotate it (rebind a fresh value in
  Cloudflare Pages prod and share it the same way) rather than trying
  to read the old one back; Cloudflare never reveals it.
- **No pickup operator is assigned yet.** The executive-agent
  onboarding for cuddlemeplatonically@gmail.com is parked and
  unresolved; do not use that account or project for pickup until the
  owner designates an operator. Until someone runs the loop below, jobs
  wait in the queue and members see the honest queued state.
- **Live blocker to know about:** the video routes share the Supabase
  fetch helper that the caption/Library diagnosis found broken in the
  Cloudflare runtime (`redirect` option on Supabase fetches throws).
  The fix lives on branch `ifund/caption-generate-redirect-fix` and is
  not deployed yet. The concierge lifecycle works in tests but cannot
  complete live until that fix (or an equivalent) is deployed. Do not
  work around it by changing the helper in this branch — the merge
  order is: redirect fix first, then this branch rebased onto it.

## Prerequisites for the operator

1. The pickup secret, received through the secure channel (never chat,
   never a file in the repo, never a screenshot).
2. Node 22+ and this repo (for `scripts/concierge-pickup.mjs`).
3. A Google account for Flow (the free way to make the videos — see
   below). No paid model, no Alibaba key, no Workers AI billing: this
   route stays free-only.

## The loop

### 1. Look at the queue

```sh
CONCIERGE_PICKUP_SECRET=<secret> node scripts/concierge-pickup.mjs pending
```

This lists queued jobs oldest first, each with its server-built brief
and output constraints (mode, resolution, ratio, duration, starting
image link if any). At most 20 jobs ever wait — the 21st member request
is refused with "the video queue is full" and is not counted against
their AI creations. One runner at a time.

A short owner-readable summary (no briefs) is available any time:

```sh
CONCIERGE_PICKUP_SECRET=<secret> node scripts/concierge-pending-digest.mjs
```

It is **not** scheduled anywhere today. Scheduling a recurring digest
needs the owner's explicit approval first.

### 2. Make the video (outside IFund)

The brief is the whole job: the campaign's own story and real facts,
the member's direction, and the output constraints. Hard rules from
the brief — never break them:

- No text, letters, logos or watermarks anywhere in the video.
- Do not depict real people, claimed donations, or fundraising totals;
  illustrative scenes only.
- One idea and one clear call to action; hook in the first 1–2 seconds.
- Use only the real facts in the brief — never invent donors, amounts,
  quotes, deadlines or outcomes.
- Match the brief's mode, resolution, ratio and duration exactly
  (3–10 seconds). Image-to-video uses the brief's starting image link
  with the member's rights confirmation already recorded.

Free way to make it: **Google Flow** (flow.google.com) on its free
daily credits — every Google account gets 50 Flow credits a day, no
plan needed, which is five Veo 3.1 Lite clips a day (720p, 4–8
seconds). Limits to plan around: credits do not roll over, free
generation can be blocked during peak hours (about 2–5pm UTC), and
Flow is a website, not an API — the agent makes each clip by hand and
downloads the MP4. That is the intended shape of this route: queued,
hand-made, returned — not instant.

If Flow cannot make a brief (for example the subject needs footage
Flow refuses), do not substitute a different subject or invent
content: fail the job with the honest reason instead (step 4).

### 3. Return the finished video

```sh
CONCIERGE_PICKUP_SECRET=<secret> node scripts/concierge-pickup.mjs complete <request-id> <video-file.mp4>
```

The file must be a real MP4 or WebM, 1 KB–40 MB. IFund verifies the
bytes (size + video signature) and stores them in the member's private
media library through the same pipeline as an upload; only then is the
member's AI creation counted as completed and the job marked
`completed`. Completion is idempotent: returning the same job twice
reports the recorded result without storing or counting twice.

### 4. Or fail it honestly

```sh
CONCIERGE_PICKUP_SECRET=<secret> node scripts/concierge-pickup.mjs fail <request-id> "reason in plain words"
```

The reason is shown to the member. A failed generation never counts
against their AI creations, and the reservation lapses under the usual
rules. A job that is already `completed` or `failed` cannot be failed
again; completing a `failed` job is refused (409).

### 5. Keep polling

```sh
CONCIERGE_PICKUP_SECRET=<secret> node scripts/concierge-pickup.mjs watch 60
```

Polls the queue every 60 seconds and prints new arrivals. Stop with
Ctrl-C. Return finished videos promptly: the member's allowance
reservation lasts 30 minutes. A late return still delivers the video
and stores it, but the allowance receipt may not finalize — the job
records that note rather than losing the video.

## What the member sees

- After requesting, the Studio says the video is queued with the
  executive concierge, names the place in the queue when known, and
  says plainly that an outside agent prepares it by hand and it takes
  a little while, not seconds.
- When the video lands, it appears in the member's Saved media, exactly
  like an upload, and the Studio preview offers Save again / Edit.
- If the queue is full (20 waiting), the member is told so before
  anything is counted.

## Troubleshooting

| Symptom | Meaning | Action |
|---|---|---|
| `pending` → 401 | Secret missing or wrong | Check `CONCIERGE_PICKUP_SECRET` (no extra spaces); rotate if lost |
| `pending` → 503 "not configured" | Secret not bound, or deployment predates the binding | Check the Pages prod env list; the binding takes effect on the next deploy |
| `complete` → 409 | Job is not `awaiting_concierge` (already completed/failed, or changed under you) | Read the returned job state; do not re-upload blindly |
| `complete` → 503 "not a valid MP4" | Bytes failed verification | Re-export a real MP4/WebM under 40 MB and return again — the job stays queued |
| `complete` → 413 | File over 40 MB | Re-export shorter/lower-resolution per the brief and return again |
| `complete` → 404 | Unknown job id, or a job from another provider | Check the request id against `pending` |
| `fail` → 409 | Job already completed/failed | Nothing to do; the recorded state stands |
| Member job stuck in `awaiting_concierge` for hours | No runner is working the queue | Page the operator; check the digest for the oldest wait |

## What this route never does

- No paid model call, no Alibaba key, no Workers AI billing, no
  pilot quota: there are no provider credits to spend or spill into.
- The brief never reaches a member's job API response — it is only
  visible through the secret-authenticated pickup endpoint.
- The pickup secret never authenticates as a member and never grants
  access to any other member's data; each job's owner is proven by the
  job row itself before anything is stored or completed.
