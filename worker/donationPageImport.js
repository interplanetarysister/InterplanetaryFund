// Donation-page import: fetch a public page the signed-in user provides
// (their GoFundMe/other campaign page) and return draft fields extracted
// from public metadata only, with provenance. Nothing is saved or
// published here; the owner reviews/edits and publishes themselves.
import { authenticatedUser, response } from './reads.js';
import { draftFromImportedPage, validateImportUrl } from '../apps/web/src/lib/donationPage.mjs';

export async function routeDonationPageImport(request, env, fetcher = fetch) {
  if (request.method !== 'POST') return response(405, { error: 'Use POST.' });
  const user = await authenticatedUser(request, env, fetcher);
  if (!user) return response(401, { error: 'Sign in to import your page.' });
  let body;
  try { body = await request.json(); } catch { return response(400, { error: 'Send your page link.' }); }
  const url = validateImportUrl(body?.url);
  if (!url) return response(400, { error: 'Paste a public https link to your page.' });
  let page;
  try {
    page = await fetcher(url, {
      headers: { accept: 'text/html', 'user-agent': 'InterplanetaryFund-DonationPageImport/1.0' },
      redirect: 'follow',
      signal: AbortSignal.timeout(12000),
    });
  } catch {
    return response(502, { error: 'That page could not be reached. Check the link, or describe your cause in text instead.' });
  }
  // Redirects must land on a public https page too.
  const finalUrl = validateImportUrl(page.url || url);
  if (!page.ok || !finalUrl) {
    return response(502, { error: 'That page could not be read. Check the link, or describe your cause in text instead.' });
  }
  const type = page.headers.get('content-type') || '';
  if (!/text\/html/i.test(type)) return response(415, { error: 'That link is not a web page we can import.' });
  const html = (await page.text()).slice(0, 400_000);
  const draft = draftFromImportedPage(html, finalUrl);
  if (!draft) return response(422, { error: 'No title or description found on that page. Describe your cause in text instead.' });
  return response(200, { draft });
}
