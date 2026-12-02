// Concierge queue digest for the IFund owner.
//
// Prints a plain-text summary of the videos waiting for the executive
// concierge: how many, how long the oldest has waited, and one line per
// job. Intended to be run by hand, or by a scheduler the owner approves
// later — it is NOT scheduled anywhere today, and enabling any recurring
// run needs the owner's explicit approval first.
//
// Usage (Node 22+, no dependencies):
//   CONCIERGE_PICKUP_SECRET=<secret> node scripts/concierge-pending-digest.mjs
// CONCIERGE_API_BASE overrides the site (default https://interplanetaryfund.com).
// The secret is read only from the environment and is never printed.
import { apiBase, pickupSecret } from './concierge-pickup.mjs';

function ageText(createdAt, now) {
  const ms = now - new Date(createdAt).getTime();
  if (!Number.isFinite(ms) || ms < 0) return 'unknown age';
  const minutes = Math.floor(ms / 60000);
  if (minutes < 1) return 'less than a minute';
  if (minutes < 60) return minutes + ' minute' + (minutes === 1 ? '' : 's');
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours + ' hour' + (hours === 1 ? '' : 's');
  return Math.floor(hours / 24) + ' day' + (Math.floor(hours / 24) === 1 ? '' : 's');
}

export async function main(env = process.env) {
  const secret = pickupSecret(env);
  if (secret.length < 16) {
    console.error('CONCIERGE_PICKUP_SECRET is missing or too short — set it in the environment (never in a file or chat).');
    process.exitCode = 2;
    return;
  }
  const base = apiBase(env);
  let response;
  try {
    response = await fetch(base + '/api/ai/videos/concierge/pending', {
      headers: { 'x-concierge-secret': secret },
    });
  } catch {
    console.error('Could not reach ' + base + ' — check the network and CONCIERGE_API_BASE.');
    process.exitCode = 1;
    return;
  }
  if (response.status === 401) {
    console.error('Concierge pickup is not authorized (401) — check CONCIERGE_PICKUP_SECRET.');
    process.exitCode = 1;
    return;
  }
  if (response.status === 503) {
    console.error('Concierge pickup is not configured on this deployment (503).');
    process.exitCode = 1;
    return;
  }
  if (!response.ok) {
    console.error('Queue check failed (' + response.status + ').');
    process.exitCode = 1;
    return;
  }
  const body = await response.json().catch(() => null);
  const jobs = Array.isArray(body?.jobs) ? body.jobs : [];
  const now = new Date();
  console.log('IFund video concierge queue — ' + now.toISOString());
  if (jobs.length === 0) {
    console.log('Queue is empty: no videos waiting for pickup.');
    return;
  }
  console.log(jobs.length + ' video' + (jobs.length === 1 ? '' : 's') +
    ' waiting (limit 20); oldest waiting ' + ageText(jobs[0].created_at, now) + '.');
  for (const job of jobs) {
    console.log('- ' + job.request_id + ' · waiting ' + ageText(job.created_at, now) +
      ' · ' + (job.mode || 'text') + ' ' + job.resolution + ' ' + job.ratio +
      ' ' + job.duration_seconds + 's' +
      (job.campaign_id ? ' · campaign ' + job.campaign_id : ' · goal/plan subject'));
  }
}

const isMain = process.argv[1] && import.meta.url === new URL('file://' + process.argv[1]).href;
if (isMain) main();
