// Concierge pickup client for IFund AI video generation.
//
// The executive concierge is an outside agent: it works the queued
// video jobs through the secret-authenticated pickup endpoints, makes
// each video outside IFund (by hand — see
// docs/operations/VIDEO_CONCIERGE_RUNBOOK.md), and returns the finished
// bytes through /complete, or reports the failure through /fail.
//
// Usage (Node 22+, no dependencies):
//   CONCIERGE_PICKUP_SECRET=<secret> node scripts/concierge-pickup.mjs pending
//   CONCIERGE_PICKUP_SECRET=<secret> node scripts/concierge-pickup.mjs complete <request-id> <video-file.mp4|video-file.webm>
//   CONCIERGE_PICKUP_SECRET=<secret> node scripts/concierge-pickup.mjs fail <request-id> [reason]
//   CONCIERGE_PICKUP_SECRET=<secret> node scripts/concierge-pickup.mjs watch [interval-seconds]
//
// CONCIERGE_API_BASE overrides the site (default https://interplanetaryfund.com).
// The secret is read only from the environment and is never printed, logged
// or written anywhere by this script. One runner at a time; completion is
// idempotent, so a re-return after a dropped connection is safe.
import { readFileSync } from 'node:fs';
import { extname } from 'node:path';

export const DEFAULT_BASE = 'https://interplanetaryfund.com';
export const MAX_VIDEO_BYTES = 41943040;

export function contentTypeForFile(file) {
  const ext = extname(file).toLowerCase();
  if (ext === '.mp4') return 'video/mp4';
  if (ext === '.webm') return 'video/webm';
  return null;
}

export function apiBase(env = process.env) {
  const base = typeof env?.CONCIERGE_API_BASE === 'string' && env.CONCIERGE_API_BASE.trim()
    ? env.CONCIERGE_API_BASE.trim() : DEFAULT_BASE;
  return base.replace(/\/$/, '');
}

export function pickupSecret(env = process.env) {
  return typeof env?.CONCIERGE_PICKUP_SECRET === 'string'
    ? env.CONCIERGE_PICKUP_SECRET.trim() : '';
}

function usageError(message) {
  const error = new Error(message);
  error.code = 'USAGE';
  return error;
}

function parseArgs(argv) {
  const [command, ...rest] = argv;
  if (!command || command === '--help' || command === '-h')
    throw usageError('Usage: concierge-pickup.mjs <pending|complete|fail|watch> [args]\n' +
      '  pending                        list queued jobs with their briefs\n' +
      '  complete <request-id> <file>   return a finished video (MP4 or WebM, max 40 MB)\n' +
      '  fail <request-id> [reason]     report a job that could not be finished\n' +
      '  watch [interval-seconds]       poll for new queued jobs (default 60s)\n' +
      'Environment: CONCIERGE_PICKUP_SECRET (required), CONCIERGE_API_BASE (optional).');
  if (command === 'pending' && rest.length === 0) return { command };
  if (command === 'complete' && rest.length === 2) {
    const [requestId, file] = rest;
    const type = contentTypeForFile(file);
    if (!type) throw usageError('Complete needs an MP4 or WebM file: ' + file);
    return { command, requestId, file, type };
  }
  if (command === 'fail' && (rest.length === 1 || rest.length === 2))
    return { command, requestId: rest[0], reason: rest[1] || '' };
  if (command === 'watch' && rest.length <= 1) {
    const seconds = rest.length === 1 ? Number(rest[0]) : 60;
    if (!Number.isFinite(seconds) || seconds < 5 || seconds > 3600)
      throw usageError('Watch interval must be 5 to 3600 seconds.');
    return { command, seconds };
  }
  throw usageError('Unknown or malformed command: ' + argv.join(' '));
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
    throw new Error('Concierge pickup is not authorized (401) — check CONCIERGE_PICKUP_SECRET.');
  if (response.status === 503)
    throw new Error('Concierge pickup is not configured on this deployment (503).');
  if (!response.ok)
    throw new Error('Request failed (' + response.status + '): ' + (body?.error || text || 'no detail'));
  return body;
}

function describeJob(job) {
  const lines = [
    '- ' + job.request_id + '  created ' + job.created_at,
    '  ' + (job.mode || 'text') + ' · ' + job.resolution + ' · ' + job.ratio +
      ' · ' + job.duration_seconds + 's' +
      (job.campaign_id ? ' · campaign ' + job.campaign_id : ' · goal/plan subject') +
      (job.image_url ? ' · starting image ' + job.image_url : ''),
  ];
  if (job.brief) lines.push('  brief:\n' + job.brief.split('\n').map((line) => '    ' + line).join('\n'));
  return lines.join('\n');
}

async function runPending(base, secret) {
  const body = await callApi(base, secret, '/api/ai/videos/concierge/pending');
  const jobs = Array.isArray(body?.jobs) ? body.jobs : [];
  if (jobs.length === 0) {
    console.log('Concierge queue is empty — no videos waiting for pickup.');
    return jobs;
  }
  console.log(jobs.length + ' video' + (jobs.length === 1 ? '' : 's') +
    ' waiting for pickup (oldest first, queue limit 20):');
  for (const job of jobs) console.log(describeJob(job));
  return jobs;
}

async function runComplete(base, secret, { requestId, file, type }) {
  let bytes;
  try {
    bytes = readFileSync(file);
  } catch {
    throw usageError('Could not read video file: ' + file);
  }
  if (bytes.length === 0 || bytes.length > MAX_VIDEO_BYTES)
    throw usageError('Video file must be between 1 byte and 40 MB: ' + file);
  const body = await callApi(base, secret,
    '/api/ai/videos/concierge/jobs/' + requestId + '/complete',
    { method: 'POST', headers: { 'Content-Type': type }, body: bytes });
  const job = body?.job;
  console.log('Returned video for ' + requestId + ': state ' + (job?.state || 'unknown') +
    (job?.media_id ? ', saved as media ' + job.media_id : '') +
    (job?.error ? ' — note: ' + job.error : ''));
  return body;
}

async function runFail(base, secret, { requestId, reason }) {
  const body = await callApi(base, secret,
    '/api/ai/videos/concierge/jobs/' + requestId + '/fail',
    { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }) });
  const job = body?.job;
  console.log('Failed ' + requestId + ': state ' + (job?.state || 'unknown') +
    (job?.error ? ' — ' + job.error : ''));
  return body;
}

async function runWatch(base, secret, seconds) {
  console.log('Watching the concierge queue every ' + seconds + 's (Ctrl-C to stop).');
  const seen = new Set();
  for (;;) {
    let jobs;
    try {
      jobs = await runPending(base, secret);
    } catch (error) {
      console.error(String(error?.message || error));
      jobs = [];
    }
    for (const job of jobs) {
      if (!seen.has(job.request_id)) {
        seen.add(job.request_id);
        if (jobs.length > 1 || seen.size > 1) console.log('New queued job: ' + job.request_id);
      }
    }
    await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
  }
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  const parsed = parseArgs(argv);
  const secret = pickupSecret(env);
  if (secret.length < 16)
    throw usageError('CONCIERGE_PICKUP_SECRET is missing or too short — set it in the environment (never in a file or chat).');
  const base = apiBase(env);
  if (parsed.command === 'pending') return runPending(base, secret);
  if (parsed.command === 'complete') return runComplete(base, secret, parsed);
  if (parsed.command === 'fail') return runFail(base, secret, parsed);
  return runWatch(base, secret, parsed.seconds);
}

const isMain = process.argv[1] && import.meta.url === new URL('file://' + process.argv[1]).href;
if (isMain) {
  main().catch((error) => {
    if (error?.code === 'USAGE') {
      console.error(String(error.message));
      process.exit(2);
    }
    console.error(String(error?.message || error));
    process.exit(1);
  });
}
