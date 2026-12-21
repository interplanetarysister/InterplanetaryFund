> **Historical / superseded where it conflicts.** Current state (Dec 17, 2026): [CURRENT_STATE_20261217.md](../operations/CURRENT_STATE_20261217.md) — tiers Free/Premium/Unlimited (7%/3%/1%), no 40-page cap, ZENITH (formerly NEXUS) single-agent front door, Supabase+Cloudflare canonical. Do not use old tier/fee/agent/Base44/Convex info below as current.

# Video concierge — automated operator runbook

The executive concierge is how IFund's AI videos get made on this route:
there is no video model call inside IFund, a member's request is briefed
server-side and parked in a queue, and the operator makes the video
outside IFund and returns the finished file through the pickup API.

**Owner direction 2026-12-20: the operator is automated.** A Muse cron
checks the queue about every 15 minutes and works it, so a member never
waits for a result that is never coming. The Studio copy says exactly
that ("Prepared for you (automated concierge)"). The manual pickup loop
at the bottom of this runbook remains as a fallback.

## Status

- Provider selected by the owner: `executive-concierge`
  (`IFUND_VIDEO_PROVIDER=executive-concierge`,
  `IFUND_VIDEO_AI_ENABLED=enabled`).
- The pickup secret `CONCIERGE_PICKUP_SECRET` is bound in the Cloudflare
  Pages production environment (secret, never in the repo). Cloudflare
  never reveals it back; if the value is lost, rotate it (rebind a fresh
  value in Pages prod, replace the operator's secret file) rather than
  trying to read the old one.
- **Migration `20261220040000_ifund_concierge_auto_operator.sql` must be
  applied to production Supabase BEFORE deploying Worker code that
  selects `claimed_at`/`attempts`** (`JOB_SELECT` in
  `worker/videoGeneration.js`). It is additive only (lease timestamp,
  attempt counter, operator note, partial queue index); RLS and grants
  are unchanged — the jobs table stays service-role-only.
- Queue cap is 20 pending; the 21st member request is refused before any
  allowance is reserved and is not counted against their AI creations.

## The automated operator loop (every ~15 minutes)

The cron agent (Muse, scheduled by the owner — this repo never assumes
GitHub Actions) runs one pass:

1. **Check the queue.** `node scripts/concierge-render.mjs pending`
   lists queued jobs oldest first with lease state (`claimed_at`),
   `attempts`, and age. Empty queue: stop, say nothing.
2. **Claim the oldest unclaimed job.**
   `node scripts/concierge-render.mjs claim-next --out job.json` leases
   it for 45 minutes and counts one attempt. A job another runner holds
   returns 409 and the script moves to the next. A job that has already
   used its 4 attempts is failed honestly by the server on claim (the
   member is told; the allowance is never completed) and the script
   moves on.
3. **Make the stills from the brief.** The claimed job JSON carries the
   discretion-scanned brief, output constraints (mode, resolution,
   ratio, duration), and frame references. The operator agent generates
   stills with IFund's own image tools (provenance stays honest: these
   are IFund-generated stills animated into a concierge video), or uses
   the member's own library frames — `work-one` downloads those through
   the secret-authenticated frame endpoints when no `--stills` are
   given. Hard rules from the brief never break: no text/logos/
   watermarks in the imagery, no real people or claimed donations,
   illustrative scenes only, one idea and one clear call to action,
   only the real facts in the brief.
4. **Write caption lines** (one per line in a text file) from the brief
   — hook first, the single ask last. Captions are burned in
   (sound-off first); scene prompts are used automatically when the job
   has a storyboard and no `--captions` file is given.
5. **Render and return in one step:**

   ```sh
   CONCIERGE_PICKUP_SECRET_FILE=~/.config/ifund/concierge-secret \
     node scripts/concierge-render.mjs work-one \
       --stills still1.jpg,still2.jpg,still3.jpg \
       --captions captions.txt
   ```

   `work-one` claims, renders, and uploads through `/complete`. IFund
   verifies the bytes (real MP4, 1 KB–40 MB) and stores them in the
   member's private media library labelled `concierge-video`; only then
   is the member's AI creation counted as completed. Completion is
   idempotent — a re-return after a dropped connection reports the
   recorded result without storing or counting twice.
6. **Repeat** while claimable jobs remain, one at a time, oldest first.
   A 6-second 720×1280 render takes well under a minute locally; the
   45-minute lease is headroom, not a target.

### Render pipeline (`scripts/concierge-render.mjs`)

Node 22+, no dependencies, `ffmpeg`/`ffprobe` on PATH. Image-first MP4:

- Each still gets a slow Ken Burns zoom (alternating in/out), stills
  join with crossfades; total length is the job's `duration_seconds`.
- Ratio from the job, capped at 720p (`adaptive` renders vertical
  9:16); 1080P jobs render at 720p rather than risking the 40 MB
  library cap. H.264 + AAC, faststart; silent AAC track when no
  `--audio` is supplied.
- Captions burn in as a lower-third, timed evenly across the video.
  They ride in ffmpeg textfiles, not filtergraph text, so punctuation
  (`'`, `%`, `:`) renders exactly as written.
- Over 40 MB re-renders once at a higher CRF; still over, it errors
  honestly instead of uploading something the library would refuse.
- `render --job job.json --stills ... --out video.mp4` renders offline
  from a claimed job file (no secret needed) for inspection before
  returning anything.

### Secret handling

- The operator reads the pickup secret from `CONCIERGE_PICKUP_SECRET`,
  or from a file named by `CONCIERGE_PICKUP_SECRET_FILE`. Keep that
  file **0600 and outside the repo** (e.g.
  `~/.config/ifund/concierge-secret`); never in chat, never in a commit,
  never printed — the script never logs it.
- The secret authenticates only the concierge endpoints. It never
  authenticates as a member and grants no access to member data beyond
  the queued jobs' briefs and frames.

### Honest failure and retry

- A render or upload failure in `work-one` **releases** the lease
  (`POST .../release`, with an operator-only note) so the next cron run
  retries promptly. The attempt already counted at claim time.
- After 4 claims without a finished video, the next claim fails the job
  with member-safe copy ("could not finish … stopped rather than left
  waiting … does not count as a completed creation"). Nothing waits
  forever, and a failed generation never completes the allowance.
- `--fail-on-error` reports the job failed immediately instead of
  releasing — for briefs that cannot be made at all (for example the
  subject cannot be depicted within the brief's hard rules). Do not
  substitute a different subject or invent content to avoid failing.
- A crashed operator's lease lapses after 45 minutes and the job is
  claimable again; `--force` overrides a live lease only when the
  previous runner is known gone.
- Status visibility: `GET /api/ai/videos/status` reports
  `concierge_queue` with `pending`, `claimed`, and
  `oldest_pending_age_seconds`; the member's job poll reports
  `queue_position`/`queue_pending` and `claimed_at`, so the wait is
  visible instead of silent.

### What this route never does

- **No public publish.** The finished video lands in the member's
  private media library only. Publishing is the member's own action in
  the Studio; the operator never posts it anywhere.
- No paid model call, no Alibaba key, no Workers AI billing, no pilot
  quota, and **no API-key prompt to the member**: there are no provider
  credits to spend or spill into, and the route stays $0.
- The brief never reaches a member's job API response — it is visible
  only through the secret-authenticated pickup endpoints.
- Payout execution is untouched by this route; nothing here flips
  `IFUND_PAYOUT_EXECUTION_ENABLED` or moves money.

## Manual fallback loop

`scripts/concierge-pickup.mjs` still works the queue by hand
(`pending` / `complete <id> <file>` / `fail <id> [reason]` / `watch`),
with the secret in `CONCIERGE_PICKUP_SECRET`. Claim first
(`concierge-render.mjs claim-next --job <id>`) so the automated operator
does not double-render the same job. Google Flow on free daily credits
remains a free way to make a clip by hand when a brief needs motion the
image-first renderer cannot give; match the brief's mode, resolution,
ratio and duration, and return the MP4 through `complete`.

## What the member sees

- After requesting, the Studio says the video is queued with the
  automated concierge, that it checks the queue about every 15 minutes,
  and names the member's place in the queue and waiting-since time when
  known. While claimed it says the video is being prepared now.
- When the video lands, it appears in the member's Saved media, exactly
  like an upload, and the Studio preview offers Save again / Edit.
- If the queue is full (20 waiting), the member is told so before
  anything is counted. If attempts run out, the member is told plainly
  and the attempt does not count as a completed creation.

## Troubleshooting

| Symptom | Meaning | Action |
|---|---|---|
| `pending` → 401 | Secret missing or wrong | Check the secret file/env (no extra spaces); rotate if lost |
| `pending` → 503 "not configured" | Secret not bound, or deployment predates the binding | Check the Pages prod env list; the binding takes effect on the next deploy |
| `claim` → 409 "already claimed" | Another runner holds the 45-minute lease | Move to the next job; `--force` only if that runner is known gone |
| `claim` → `exhausted: true` | Job used its 4 attempts | Nothing to do — the server failed it honestly; move on |
| `complete` → 409 | Job is not `awaiting_concierge` (already completed/failed) | Read the returned job state; do not re-upload blindly |
| `complete` → 503 "not a valid MP4" | Bytes failed verification | Re-render a real MP4 under 40 MB and return again — the job stays queued |
| `complete` → 413 | File over 40 MB | Re-render shorter/lower-resolution per the brief and return again |
| Job stuck `awaiting_concierge` with rising age | Operator cron not running, or every attempt failing | Check the cron is scheduled and the secret file is readable; read `operator_note` trail via the queue age/attempts in `pending` |
| Member job API 503 after deploy | Migration `20261220040000` not applied before the Worker deploy | Apply the migration; job reads select `claimed_at`/`attempts` |
