// Automated concierge operator renderer for IFund AI video generation.
//
// Owner direction 2026-12-20: an automated trigger works the concierge
// queue (a Muse cron every ~15 minutes — see
// docs/operations/VIDEO_CONCIERGE_RUNBOOK.md) so a member never waits for
// a result that is never coming. This script is the operator's hands:
// it claims the oldest unclaimed job (45-minute lease, attempts counted
// server-side), renders an image-first MP4 locally with ffmpeg from
// stills the operator agent supplies (IFund-generated stills, or the
// member's own library frames downloaded through the frame endpoints),
// and returns the finished bytes through /complete. $0: no provider
// call, no API key, nothing billed. Provenance stays honest — the job
// completes through the same verified storage path as any concierge
// return, labelled concierge-video in the member's library.
//
// Usage (Node 22+, ffmpeg/ffprobe on PATH, no dependencies):
//   node scripts/concierge-render.mjs pending [--json]
//   node scripts/concierge-render.mjs claim-next [--job <id>] [--force]
//        [--out job.json]
//   node scripts/concierge-render.mjs render --job job.json
//        --stills a.jpg,b.jpg [--captions captions.txt] [--audio a.m4a]
//        --out video.mp4
//   node scripts/concierge-render.mjs work-one [--job <id>] [--force]
//        [--stills a.jpg,b.jpg | --stills-dir dir] [--captions file]
//        [--audio file] [--out video.mp4] [--fail-on-error]
//
// The pickup secret comes from CONCIERGE_PICKUP_SECRET, or from a file
// named by CONCIERGE_PICKUP_SECRET_FILE (keep it 0600, outside the repo).
// It is never printed. CONCIERGE_API_BASE overrides the site
// (default https://interplanetaryfund.com).
//
// On a render/upload failure work-one releases the lease (the attempt
// already counted at claim time) so the next operator run retries; the
// server fails the job honestly once attempts are exhausted. With
// --fail-on-error it instead reports the job failed immediately.
import { execFile } from 'node:child_process';
import {
  existsSync, readFileSync, readdirSync, statSync, writeFileSync, mkdtempSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const DEFAULT_BASE = 'https://interplanetaryfund.com';
export const MAX_VIDEO_BYTES = 41943040; // member-media video cap (40 MB)
export const CLAIM_LEASE_MS = 45 * 60 * 1000;
export const MAX_STILLS = 8;
const FPS = 30;

export function apiBase(env = process.env) {
  const base = typeof env?.CONCIERGE_API_BASE === 'string' && env.CONCIERGE_API_BASE.trim()
    ? env.CONCIERGE_API_BASE.trim() : DEFAULT_BASE;
  return base.replace(/\/$/, '');
}

// Secret from the environment, or from a 0600 file outside the repo.
// Read only; never printed, logged or written anywhere by this script.
export function secretFromEnv(env = process.env, readFile = readFileSync) {
  if (typeof env?.CONCIERGE_PICKUP_SECRET === 'string' &&
      env.CONCIERGE_PICKUP_SECRET.trim())
    return env.CONCIERGE_PICKUP_SECRET.trim();
  if (typeof env?.CONCIERGE_PICKUP_SECRET_FILE === 'string' &&
      env.CONCIERGE_PICKUP_SECRET_FILE.trim()) {
    const file = env.CONCIERGE_PICKUP_SECRET_FILE.trim();
    try {
      const mode = statSync(file).mode;
      if (mode & 0o077)
        console.error('Warning: pickup secret file ' + file +
          ' is readable beyond its owner — chmod 600 it.');
    } catch { /* the read below reports a missing file as no secret */ }
    try {
      return String(readFile(file, 'utf8')).trim();
    } catch {
      return '';
    }
  }
  return '';
}

// Output dimensions for a job ratio, capped at 720p (the concierge route
// is free and phone-first; 1080P jobs render at 720p rather than
// ballooning past the 40 MB library cap). 'adaptive' renders vertical
// 9:16, the social-feed shape the brief asks for. All even numbers for
// yuv420p.
export function dimensionsForRatio(ratio, resolution = '720P') {
  const short = resolution === '480P' ? 480 : 720;
  const even = (value) => Math.max(2, Math.round(value / 2) * 2);
  switch (ratio) {
    case '16:9': return { width: even(short * 16 / 9), height: short };
    case '1:1': return { width: short, height: short };
    case '4:3': return { width: even(short * 4 / 3), height: short };
    case '3:4': return { width: even(short * 3 / 4), height: short };
    case '9:16':
    case 'adaptive':
    default: return { width: short, height: even(short * 16 / 9) };
  }
}

// Escape a value for an ffmpeg filtergraph option (paths, inline text):
// backslash and colon are filtergraph escapes, a quote closes and
// reopens the quoted run, and % would start drawtext expansion (also
// disabled with expansion=none in the graph). Captions themselves ride
// in textfiles (see buildFilterGraph) because filtergraph quoting
// silently eats caption punctuation — verified against ffmpeg 8.
export function escapeDrawtext(text) {
  return String(text ?? '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/:/g, '\\:')
    .replace(/%/g, '\\%')
    .replace(/'/g, "'\\''");
}

// Wrap a caption to at most maxChars per line (word-aware, hard-splits
// a single over-long word) so the lower-third never runs off frame.
export function wrapCaption(text, maxChars = 34) {
  const words = String(text ?? '').trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    const pieces = word.length > maxChars
      ? word.match(new RegExp('.{1,' + maxChars + '}', 'g')) : [word];
    for (const piece of pieces) {
      if (!line) line = piece;
      else if (line.length + 1 + piece.length <= maxChars) line += ' ' + piece;
      else { lines.push(line); line = piece; }
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, 3).join('\n');
}

// Caption sizing shared by the graph builder and the textfile writer,
// so wrapped lines always fit the frame they render on.
export function captionFontSize(width, height) {
  return Math.max(20, Math.round(Math.min(width, height) / 18));
}
export function captionMaxChars(width, height) {
  return Math.max(12, Math.floor((width * 0.9) / (captionFontSize(width, height) * 0.58)));
}

export const FONT_CANDIDATES = [
  '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
  '/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf',
  '/opt/homebrew/share/fonts/dejavu-fonts/DejaVuSans-Bold.ttf',
];

export function findFontFile(exists = existsSync) {
  return FONT_CANDIDATES.find((candidate) => exists(candidate)) || null;
}

// The image-first render graph: each still gets a slow Ken Burns zoom
// (alternating in/out), stills join with xfade crossfades, captions are
// burned in as a lower-third timed evenly across the video (sound-off
// first, per the brief). Pure: same inputs, same graph string.
export function buildFilterGraph({
  stillCount, width, height, durationSeconds, captionFiles = [],
  fps = FPS, fontFile = null,
}) {
  if (!Number.isInteger(stillCount) || stillCount < 1)
    throw new Error('Render needs at least one still.');
  const duration = Math.min(30, Math.max(1, Number(durationSeconds) || 5));
  const xfade = stillCount > 1
    ? Math.min(0.5, (duration / stillCount) * 0.3) : 0;
  // Segments overlap by the crossfade, so each still runs a little
  // longer than its share of the finished duration.
  const segment = (duration + (stillCount - 1) * xfade) / stillCount;
  const frames = Math.max(2, Math.round(segment * fps));
  const zoomStep = (0.12 / frames).toFixed(6);
  const parts = [];
  for (let i = 0; i < stillCount; i += 1) {
    // Scale to cover at 2x before zoompan so the zoom stays smooth and
    // never shows edges; crop to the exact frame shape first.
    const zoom = i % 2 === 0
      ? `min(1+${zoomStep}*on,1.12)`
      : `max(1.12-${zoomStep}*on,1.0)`;
    parts.push(
      `[${i}:v]scale=${width * 2}:${height * 2}:force_original_aspect_ratio=increase,` +
      `crop=${width * 2}:${height * 2},` +
      `zoompan=z='${zoom}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'` +
      `:d=${frames}:s=${width}x${height}:fps=${fps},` +
      `format=yuv420p,settb=AVTB[v${i}]`);
  }
  let current = 'v0';
  for (let i = 1; i < stillCount; i += 1) {
    const offset = (i * segment - i * xfade).toFixed(3);
    const label = i === stillCount - 1 ? 'joined' : 'x' + i;
    parts.push(
      `[${current}][v${i}]xfade=transition=fade:duration=${xfade.toFixed(3)}` +
      `:offset=${offset}[${label}]`);
    current = label;
  }
  if (stillCount === 1) {
    parts.push('[v0]null[joined]');
    current = 'joined';
  }
  const files = captionFiles.filter(Boolean);
  if (files.length === 0) {
    parts.push(`[${current}]null[vout]`);
  } else {
    const fontSize = captionFontSize(width, height);
    const windowSeconds = duration / files.length;
    let chain = `[${current}]`;
    files.forEach((file, i) => {
      const start = (i * windowSeconds).toFixed(3);
      const end = ((i + 1) * windowSeconds).toFixed(3);
      const font = fontFile ? `fontfile='${escapeDrawtext(fontFile)}':` : '';
      chain +=
        `drawtext=${font}textfile='${escapeDrawtext(file)}':expansion=none` +
        `:fontsize=${fontSize}:fontcolor=white:borderw=2:bordercolor=black@0.6` +
        `:box=1:boxcolor=black@0.55:boxborderw=18:line_spacing=6:text_align=center` +
        `:x=(w-text_w)/2:y=h-text_h-${Math.round(height * 0.07)}` +
        `:enable='between(t,${start},${end})'`;
      chain += i === files.length - 1 ? '[vout]' : ',';
    });
    parts.push(chain);
  }
  return { filter: parts.join(';'), segment, xfade, duration };
}

// Oldest job a runner may claim: unclaimed, or its lease has lapsed.
// Jobs arrive oldest-first from /pending.
export function pickClaimableJob(jobs, now = Date.now()) {
  return (jobs || []).find((job) => {
    const claimed = Date.parse(job?.claimed_at || '');
    return !Number.isFinite(claimed) || now - claimed >= CLAIM_LEASE_MS;
  }) || null;
}

function usageError(message) {
  const error = new Error(message);
  error.code = 'USAGE';
  return error;
}

const USAGE = 'Usage: concierge-render.mjs <pending|claim-next|render|work-one> [options]\n' +
  '  pending [--json]                     list queued jobs with lease state\n' +
  '  claim-next [--job <id>] [--force] [--out job.json]\n' +
  '                                       lease the oldest unclaimed job\n' +
  '  render --job job.json --stills a.jpg,b.jpg [--captions file]\n' +
  '         [--audio file] --out video.mp4\n' +
  '  work-one [--job <id>] [--force] [--stills a.jpg,b.jpg | --stills-dir dir]\n' +
  '         [--captions file] [--audio file] [--out video.mp4] [--fail-on-error]\n' +
  'Environment: CONCIERGE_PICKUP_SECRET or CONCIERGE_PICKUP_SECRET_FILE\n' +
  '  (0600, outside the repo), CONCIERGE_API_BASE (optional).';

export function parseArgs(argv) {
  const [command, ...rest] = argv;
  if (!['pending', 'claim-next', 'render', 'work-one'].includes(command))
    throw usageError(USAGE);
  const options = { command, force: false, failOnError: false, json: false };
  const valueFlags = {
    '--job': 'job', '--out': 'out', '--stills': 'stills',
    '--stills-dir': 'stillsDir', '--captions': 'captions', '--audio': 'audio',
  };
  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i];
    if (arg === '--force') options.force = true;
    else if (arg === '--fail-on-error') options.failOnError = true;
    else if (arg === '--json') options.json = true;
    else if (valueFlags[arg]) {
      if (i + 1 >= rest.length) throw usageError(arg + ' needs a value.\n' + USAGE);
      options[valueFlags[arg]] = rest[i + 1];
      i += 1;
    } else throw usageError('Unknown option: ' + arg + '\n' + USAGE);
  }
  if (command === 'render' && (!options.job || !options.out))
    throw usageError('render needs --job <job.json> and --out <video.mp4>.\n' + USAGE);
  return options;
}

async function callApi(base, secret, path, options = {}) {
  let response;
  try {
    response = await fetch(base + path, {
      ...options,
      headers: { 'x-concierge-secret': secret, ...(options.headers || {}) },
    });
  } catch {
    throw new Error('Could not reach ' + base + ' — check the network and CONCIERGE_API_BASE.');
  }
  const text = await response.text().catch(() => '');
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = null; }
  if (response.status === 401)
    throw new Error('Concierge pickup is not authorized (401) — check the pickup secret.');
  if (response.status === 503 && /not configured/i.test(body?.error || ''))
    throw new Error('Concierge pickup is not configured on this deployment (503).');
  return { status: response.status, ok: response.ok, body, text };
}

async function fetchPending(base, secret) {
  const { ok, status, body } = await callApi(base, secret, '/api/ai/videos/concierge/pending');
  if (!ok) throw new Error('Pending list failed (' + status + '): ' + (body?.error || 'no detail'));
  return Array.isArray(body?.jobs) ? body.jobs : [];
}

function describeJob(job) {
  const claimed = job.claimed_at ? ' · claimed ' + job.claimed_at : ' · unclaimed';
  return '- ' + job.request_id + '  created ' + job.created_at +
    (typeof job.age_seconds === 'number' ? ' (' + job.age_seconds + 's old)' : '') +
    claimed + ' · attempts ' + (job.attempts ?? 0) + '\n' +
    '  ' + (job.mode || 'text') + ' · ' + job.resolution + ' · ' + job.ratio +
    ' · ' + job.duration_seconds + 's' +
    (job.campaign_id ? ' · campaign ' + job.campaign_id : ' · goal/plan subject');
}

// Claim one job, walking the queue past jobs another runner holds and
// past exhausted jobs (the server fails those honestly on claim).
// Returns the claimed pending view, or null when nothing is claimable.
async function claimJob(base, secret, { jobId = null, force = false } = {}) {
  const jobs = await fetchPending(base, secret);
  const candidates = jobId
    ? jobs.filter((job) => job.request_id === jobId)
    : jobs;
  if (jobId && candidates.length === 0)
    throw new Error('Job ' + jobId + ' is not in the concierge queue (already finished, or unknown).');
  for (const candidate of candidates) {
    if (!jobId && !force && !pickClaimableJob([candidate])) continue;
    const { status, body } = await callApi(base, secret,
      '/api/ai/videos/concierge/jobs/' + candidate.request_id + '/claim',
      { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ force }) });
    if (status === 409) {
      console.error('Job ' + candidate.request_id + ' is already claimed; moving on.');
      continue;
    }
    if (status !== 200)
      throw new Error('Claim failed (' + status + '): ' + (body?.error || 'no detail'));
    if (body?.exhausted) {
      console.error('Job ' + candidate.request_id +
        ' exhausted its attempts and was failed honestly; moving on.');
      continue;
    }
    return body.job;
  }
  return null;
}

async function postJobAction(base, secret, requestId, action, payload) {
  const { status, body } = await callApi(base, secret,
    '/api/ai/videos/concierge/jobs/' + requestId + '/' + action,
    { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {}) });
  if (status !== 200)
    throw new Error(action + ' failed (' + status + '): ' + (body?.error || 'no detail'));
  return body;
}

function stillsFromDir(dir) {
  const images = readdirSync(dir)
    .filter((name) => ['.jpg', '.jpeg', '.png', '.webp'].includes(extname(name).toLowerCase()))
    .sort()
    .map((name) => join(dir, name));
  if (images.length === 0) throw usageError('No still images (.jpg/.png/.webp) in ' + dir);
  return images.slice(0, MAX_STILLS);
}

// The member's own frames, in story order: storyboard scene stills when
// present, else start then end. Library stills download through the
// secret-authenticated frame endpoints (never a public URL); external
// links fetch directly, rights already confirmed by the member.
export function jobFrameRefs(job) {
  const sceneFrames = (job.scenes || []).map((scene) => scene.frame).filter(Boolean);
  if (sceneFrames.length > 0) return sceneFrames;
  return [job.start_frame, job.end_frame].filter(Boolean);
}

async function downloadFrames(base, secret, job, dir) {
  const refs = jobFrameRefs(job).slice(0, MAX_STILLS);
  const files = [];
  for (const [index, frame] of refs.entries()) {
    let response;
    if (frame.source === 'url' && frame.url) {
      response = await fetch(frame.url);
    } else if (frame.download_path) {
      response = await fetch(base + frame.download_path, {
        headers: { 'x-concierge-secret': secret },
      });
    } else continue;
    if (!response.ok)
      throw new Error('Frame download failed (' + response.status + ') for still ' + (index + 1) + '.');
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length === 0) throw new Error('Frame download was empty for still ' + (index + 1) + '.');
    const type = response.headers.get('content-type') || '';
    const ext = type.includes('png') ? '.png' : type.includes('webp') ? '.webp' : '.jpg';
    const file = join(dir, 'frame-' + (index + 1) + ext);
    writeFileSync(file, bytes);
    files.push(file);
  }
  return files;
}

function readCaptions(file, job) {
  if (file) {
    return readFileSync(file, 'utf8').split(/\r?\n/)
      .map((line) => line.trim()).filter(Boolean).slice(0, 12);
  }
  // Storyboard scene prompts are the member's own scene words; without
  // them the operator agent supplies --captions from the brief.
  const scenePrompts = (job?.scenes || [])
    .map((scene) => String(scene.prompt || '').trim()).filter(Boolean);
  return scenePrompts;
}

async function runFfmpeg(args) {
  try {
    await execFileAsync('ffmpeg', args, { maxBuffer: 16 * 1024 * 1024 });
  } catch (error) {
    const tail = String(error.stderr || error.message || '')
      .split('\n').filter(Boolean).slice(-6).join('\n');
    throw new Error('ffmpeg render failed:\n' + tail);
  }
}

export async function renderVideo({ job, stills, captions = [], audio = null, out }) {
  if (!stills || stills.length === 0)
    throw usageError('Render needs stills: --stills a.jpg,b.jpg or --stills-dir dir, ' +
      'or a job with library frames.');
  for (const still of stills)
    if (!existsSync(still)) throw usageError('Still not found: ' + still);
  if (audio && !existsSync(audio)) throw usageError('Audio not found: ' + audio);
  const { width, height } = dimensionsForRatio(job.ratio, job.resolution);
  // Captions ride in textfiles: wrapped, real newlines, no filtergraph
  // quoting between the member's words and the screen.
  const captionDir = mkdtempSync(join(tmpdir(), 'ifund-concierge-captions-'));
  const captionFiles = captions.map((caption, i) => {
    const file = join(captionDir, 'caption-' + (i + 1) + '.txt');
    writeFileSync(file, wrapCaption(caption, captionMaxChars(width, height)) + '\n');
    return file;
  });
  const { filter, duration } = buildFilterGraph({
    stillCount: Math.min(stills.length, MAX_STILLS),
    width, height, durationSeconds: job.duration_seconds,
    captionFiles, fontFile: findFontFile(),
  });
  const inputs = stills.slice(0, MAX_STILLS).flatMap((still) => ['-i', still]);
  const attempt = async (crf) => {
    const args = [
      '-y', ...inputs,
      ...(audio ? ['-i', audio] : ['-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100']),
      '-filter_complex', filter,
      '-map', '[vout]', '-map', stills.slice(0, MAX_STILLS).length + ':a',
      '-c:v', 'libx264', '-preset', 'medium', '-crf', String(crf),
      '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-r', String(FPS),
      '-c:a', 'aac', '-b:a', '128k', '-ar', '44100',
      '-t', String(duration), '-movflags', '+faststart', out,
    ];
    await runFfmpeg(args);
    return statSync(out).size;
  };
  let size = await attempt(20);
  if (size > MAX_VIDEO_BYTES) size = await attempt(28); // one honest retry, smaller
  if (size > MAX_VIDEO_BYTES)
    throw new Error('Rendered video is ' + size + ' bytes, over the 40 MB library cap.');
  if (size < 1024) throw new Error('Rendered video is suspiciously small (' + size + ' bytes).');
  return { out, size, width, height, duration };
}

async function probeVideo(file) {
  try {
    const { stdout } = await execFileAsync('ffprobe', [
      '-v', 'error', '-show_entries', 'format=duration,size',
      '-show_entries', 'stream=codec_type,codec_name,width,height',
      '-of', 'json', file,
    ]);
    return JSON.parse(stdout);
  } catch {
    return null; // ffprobe is a report nicety; ffmpeg success stands
  }
}

async function completeJob(base, secret, requestId, file) {
  const bytes = readFileSync(file);
  if (bytes.length === 0 || bytes.length > MAX_VIDEO_BYTES)
    throw new Error('Video file must be between 1 byte and 40 MB: ' + file);
  const { status, body } = await callApi(base, secret,
    '/api/ai/videos/concierge/jobs/' + requestId + '/complete',
    { method: 'POST', headers: { 'Content-Type': 'video/mp4' }, body: bytes });
  if (status !== 200)
    throw new Error('Complete failed (' + status + '): ' + (body?.error || 'no detail'));
  return body.job;
}

async function workOne(base, secret, options) {
  const job = await claimJob(base, secret, { jobId: options.job, force: options.force });
  if (!job) {
    console.log('Concierge queue has no claimable job right now.');
    return null;
  }
  console.log('Claimed ' + job.request_id + ' (attempt ' + job.attempts + '):\n' +
    describeJob(job));
  const workDir = mkdtempSync(join(tmpdir(), 'ifund-concierge-'));
  const out = options.out || join(workDir, job.request_id + '.mp4');
  try {
    let stills = [];
    if (options.stills) stills = options.stills.split(',').map((s) => s.trim()).filter(Boolean);
    else if (options.stillsDir) stills = stillsFromDir(options.stillsDir);
    else stills = await downloadFrames(base, secret, job, workDir);
    if (stills.length === 0)
      throw new Error('No stills available: supply --stills/--stills-dir, or the job ' +
        'needs library frames. The operator agent generates stills from the brief first.');
    const captions = readCaptions(options.captions, job);
    if (captions.length === 0)
      console.error('Warning: no captions supplied (--captions) and no scene prompts; ' +
        'rendering without burned-in captions.');
    const rendered = await renderVideo({
      job, stills, captions, audio: options.audio || null, out,
    });
    const probe = await probeVideo(out);
    console.log('Rendered ' + out + ' (' + rendered.width + 'x' + rendered.height +
      ', ' + rendered.duration + 's, ' + rendered.size + ' bytes' +
      (probe?.format?.duration ? ', ffprobe duration ' + probe.format.duration + 's' : '') + ').');
    const completed = await completeJob(base, secret, job.request_id, out);
    console.log('Returned video for ' + job.request_id + ': state ' + completed.state +
      (completed.media_id ? ', saved as media ' + completed.media_id : '') +
      (completed.error ? ' — note: ' + completed.error : ''));
    return completed;
  } catch (error) {
    const note = String(error?.message || error).slice(0, 480);
    if (options.failOnError) {
      await postJobAction(base, secret, job.request_id, 'fail', {
        reason: 'The automated concierge could not finish this video. ' +
          'This attempt does not count as a completed creation.',
        note,
      }).catch(() => null);
      console.error('Job ' + job.request_id + ' reported failed (--fail-on-error).');
    } else {
      // Release, never silently abandon: the next operator run retries,
      // and the server fails the job honestly when attempts run out.
      await postJobAction(base, secret, job.request_id, 'release', { note })
        .catch(() => null);
      console.error('Job ' + job.request_id + ' released for retry: ' + note);
    }
    throw error;
  }
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  const options = parseArgs(argv);
  const base = apiBase(env);
  if (options.command === 'render') {
    // Offline render from a claimed job file; no secret needed.
    const parsed = JSON.parse(readFileSync(options.job, 'utf8'));
    const job = parsed.job || parsed;
    const stills = options.stills
      ? options.stills.split(',').map((s) => s.trim()).filter(Boolean)
      : options.stillsDir ? stillsFromDir(options.stillsDir) : [];
    const rendered = await renderVideo({
      job, stills, captions: readCaptions(options.captions, job),
      audio: options.audio || null, out: options.out,
    });
    console.log('Rendered ' + rendered.out + ' (' + rendered.width + 'x' +
      rendered.height + ', ' + rendered.duration + 's, ' + rendered.size + ' bytes).');
    return rendered;
  }
  const secret = secretFromEnv(env);
  if (secret.length < 16)
    throw usageError('Pickup secret is missing or too short — set CONCIERGE_PICKUP_SECRET ' +
      'or CONCIERGE_PICKUP_SECRET_FILE (0600, outside the repo; never in chat).');
  if (options.command === 'pending') {
    const jobs = await fetchPending(base, secret);
    if (options.json) console.log(JSON.stringify({ jobs }, null, 2));
    else if (jobs.length === 0) console.log('Concierge queue is empty — no videos waiting.');
    else {
      console.log(jobs.length + ' video' + (jobs.length === 1 ? '' : 's') +
        ' waiting (oldest first, queue limit 20):');
      for (const job of jobs) console.log(describeJob(job));
    }
    return jobs;
  }
  if (options.command === 'claim-next') {
    const job = await claimJob(base, secret, { jobId: options.job, force: options.force });
    if (!job) {
      console.log('Concierge queue has no claimable job right now.');
      return null;
    }
    if (options.out) {
      writeFileSync(options.out, JSON.stringify({ job }, null, 2));
      console.log('Claimed ' + job.request_id + ' (attempt ' + job.attempts +
        '); job brief written to ' + options.out + '.');
    } else console.log(JSON.stringify({ job }, null, 2));
    return job;
  }
  return workOne(base, secret, options);
}

const isMain = process.argv[1] && import.meta.url === new URL('file://' + process.argv[1]).href;
if (isMain) {
  main().catch((error) => {
    console.error(String(error?.message || error));
    process.exit(error?.code === 'USAGE' ? 2 : 1);
  });
}
