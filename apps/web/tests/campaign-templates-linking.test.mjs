import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const app = read('../src/App.jsx');
const home = read('../src/pages/Home.jsx');
const create = read('../src/pages/CreateCampaign.jsx');
const footer = read('../src/components/LegalFooter.jsx');
const sitemapFunction = read('../functions/sitemap.xml.js');
const staticSitemap = read('../public/sitemap.xml');

/* Bug 2 (2026-11-25 audit): /templates (CampaignTemplates) was routed but
   unreachable — no link from Home, /create, or the footer, and absent from
   both sitemaps. The gallery links back to /create, so only the inbound
   links were missing. */

test('/templates route exists and is linked from Start-a-Campaign entry points', () => {
  assert.match(app, /<Route path="\/templates" element={<MemberAccess><CampaignTemplates \/><\/MemberAccess>} \/>/, 'the /templates route exists behind the account gate');
  assert.match(home, /to="\/templates"/, 'Home links to the template gallery');
  assert.match(create, /to="\/templates"/, 'Start a Campaign links to the template gallery');
  assert.match(footer, /to="\/templates"/, 'the site-wide footer links to the template gallery');
});

test('gallery → editor → detail chain carries the category design and support choices', () => {
  const gallery = read('../src/pages/CampaignTemplates.jsx');
  const editor = read('../src/pages/CreateCampaign.jsx');
  const detail = read('../src/pages/CampaignDetail.jsx');
  // Gallery: the category signature renders by default, the page says what
  // the template asks for, and the one design choice travels with the link.
  assert.match(gallery, /template-design-heading/);
  assert.match(gallery, /What this template asks for/);
  assert.match(gallery, /templateParams\(category\)\.map/);
  assert.match(gallery, /design_choice=/);
  assert.match(gallery, /CampaignTemplatePreview template=\{style\} category=\{category\} params=\{previewParams\}/);
  // Editor: the gallery choice arrives in the link and seeds the parameters;
  // the Step 3 preview uses the category design with those parameters.
  assert.match(editor, /params\.get\("design_choice"\)/);
  assert.match(editor, /CampaignTemplatePreview template=\{previewStyle\} category=\{form\.category\} content=\{form\} params=\{templateParamsValue\}/);
  // Detail: the design and the support choices render from the stored record.
  assert.match(detail, /WaysToHelp supportTypes=\{campaign\.support_types\}/);
  assert.match(detail, /templateStyle\(campaign\.template_style/);
});

test('/templates is listed in both sitemaps', () => {
  assert.match(sitemapFunction, /"\/templates"/, 'the Pages Function sitemap lists /templates');
  assert.match(staticSitemap, /<loc>https:\/\/interplanetaryfund\.com\/templates<\/loc>/, 'the static sitemap lists /templates');
});

/* Slice 26 (2026-11-25 audit): /events and /download are routed and linked
   from the member nav, but absent from both sitemaps — same gap class as
   /templates. They are public routes, so they belong in the static lists. */
test('/events and /download are routed and listed in both sitemaps', () => {
  assert.match(app, /<Route path="\/events" element={<Events \/>} \/>/, 'the /events route exists');
  assert.match(app, /<Route path="\/download" element={<DownloadApp \/>} \/>/, 'the /download route exists');
  for (const path of ['/events', '/download']) {
    assert.match(sitemapFunction, new RegExp(`"${path.replace('/', '\\/')}"`), `the Pages Function sitemap lists ${path}`);
    assert.match(staticSitemap, new RegExp(`<loc>https:\\/\\/interplanetaryfund\\.com${path.replace('/', '\\/')}<\\/loc>`), `the static sitemap lists ${path}`);
  }
});

/* Repair follow-up (2026-11-25): /fundraising-partners and /plans were the
   last two public routes absent from both sitemaps — same gap class as
   /templates, /events, and /download. Both are already linked from Home. */
test('/fundraising-partners and /plans are routed and listed in both sitemaps', () => {
  assert.match(app, /<Route path="\/fundraising-partners" element={<FundraisingPartners \/>} \/>/, 'the /fundraising-partners route exists');
  assert.match(app, /<Route path="\/plans" element={<PublicSubscriptionPlans \/>} \/>/, 'the /plans route exists');
  for (const path of ['/fundraising-partners', '/plans']) {
    assert.match(sitemapFunction, new RegExp(`"${path.replace('/', '\\/')}"`), `the Pages Function sitemap lists ${path}`);
    assert.match(staticSitemap, new RegExp(`<loc>https:\\/\\/interplanetaryfund\\.com${path.replace('/', '\\/')}<\\/loc>`), `the static sitemap lists ${path}`);
  }
});

test('both sitemaps list the same static paths', () => {
  // Bug 5 (2026-11-25 sweep): Sprint 3 added /our-story to public/sitemap.xml
  // and its test only reads that file — but the Pages Function sitemap, which
  // serves /sitemap.xml live, was never updated, so the two sources disagreed.
  // The function list and the static file must stay in sync.
  const fnBlock = sitemapFunction.match(/const STATIC_PATHS = \[([\s\S]*?)\];/);
  assert.ok(fnBlock, 'the function defines STATIC_PATHS');
  const fnPaths = [...fnBlock[1].matchAll(/"(\/[^"]*)"/g)].map(m => m[1]);
  const staticPaths = [...staticSitemap.matchAll(/<loc>https:\/\/interplanetaryfund\.com(\/[a-z0-9\-/]*)<\/loc>/g)].map(m => m[1]);
  const missingInStatic = fnPaths.filter(p => !staticPaths.includes(p));
  const missingInFunction = staticPaths.filter(p => !fnPaths.includes(p));
  assert.deepEqual(missingInStatic, [], 'every function static path is in public/sitemap.xml');
  assert.deepEqual(missingInFunction, [], 'every public/sitemap.xml path is in the function list');
  assert.ok(fnPaths.includes('/our-story'), 'the function sitemap lists /our-story');
});
