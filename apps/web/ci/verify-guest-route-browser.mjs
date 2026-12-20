/**
 * Repeatable local source/browser probe; deliberately NOT live role/provider
 * acceptance. Start Vite with the canonical Supabase URL and an inert local
 * fixture key. No requests leave loopback, and all /api writes/reads fail closed.
 * Run from repo root: IFUND_QA_ORIGIN=http://127.0.0.1:5191
 *   node apps/web/ci/verify-guest-route-browser.mjs
 * Optional IFUND_CHROMIUM_EXECUTABLE selects an existing local browser.
 */
import { chromium } from "playwright";
import assert from "node:assert/strict";
const origin = new URL(process.env.IFUND_QA_ORIGIN || "http://127.0.0.1:5191");
assert.ok(["127.0.0.1", "localhost"].includes(origin.hostname) && origin.protocol === "http:", "local source only");
const cases = [
  ["*", "/qa-missing-route", "/qa-missing-route", /This page isn't available/i],
  ["/", "/", "/", /What if anything were possible/i],
  ["/our-story", "/our-story", "/our-story", /Why we built Interplanetary Fund/i],
  ["/about", "/about", "/about", /About Interplanetary Fund/i],
  ["/contact", "/contact", "/contact", /Get in touch/i],
  ["/terms", "/terms", "/terms", /Terms of Service/i],
  ["/privacy", "/privacy", "/privacy", /Privacy Policy/i],
  ["/health-privacy", "/health-privacy", "/health-privacy", /Consumer Health Data Privacy Notice/i],
  ["/login", "/login", "/login", /Welcome back/i],
  ["/register", "/register", "/register", /Review our Terms and Privacy Policy/i],
  ["/forgot-password", "/forgot-password", "/forgot-password", /Reset your password/i],
  ["/reset-password", "/reset-password", "/reset-password?returnTo=%2Fdashboard", /Choose a new password/i],
  ["/download", "/download", "/download", /Download IFund/i],
  ["/walkthrough", "/walkthrough", "/walkthrough", /Your IFund walkthrough/i],
  ["/media-kit", "/media-kit", "/media-kit", /Interplanetary Fund media kit/i],
  ["/fundraising-partners", "/fundraising-partners", "/fundraising-partners", /Your cause. Your choice of fundraising platform/i],
  ["/help", "/help", "/help", /How can we help/i],
  ["/help/:slug", "/help/find-your-way-around-ifund", "/help/find-your-way-around-ifund", /How do I find pages in IFund/i],
  ["/templates", "/templates", "/templates", /Start with a beautiful layout/i],
  ["/activate", "/activate", "/login", /Welcome back/i],
  ["/signup", "/signup?returnTo=%2Fdiscover", "/register?returnTo=%2Fdiscover", /Review our Terms and Privacy Policy/i],
  ["/founding-members", "/founding-members", "/register", /Review our Terms and Privacy Policy/i],
  ["/guide", "/guide", "/walkthrough", /Your IFund walkthrough/i],
  ["/press", "/press", "/media-kit", /Interplanetary Fund media kit/i],
  ["/partners", "/partners", "/fundraising-partners", /Your cause. Your choice of fundraising platform/i],
  ["/help-and-legal", "/help-and-legal", "/help", /How can we help/i],
  ["/help/legal", "/help/legal", "/legal", /^Legal$/i],
  ["/explore", "/explore", "/discover", /Star Map/i],
  ["/atlas", "/atlas", "/discover?tab=globe", /Star Map/i, "globe"],
  ["/globe", "/globe", "/discover?tab=globe", /Star Map/i, "globe"],
  ["/opportunities", "/opportunities", "/institutions?tab=opportunities", /Grants & Opportunities/i, "opportunities"],
  ["/directory", "/directory", "/institutions", /Grants & Opportunities/i],
  ["/blog", "/blog", "/social", /IFund Social Feed/i],
  ["/blogs", "/blogs", "/social?tab=stories", /IFund Social Feed/i, "stories"],
  ["/stories", "/stories", "/social?tab=stories", /IFund Social Feed/i, "stories"],
  ["/news", "/news", "/social?tab=news", /IFund Social Feed/i, "news"],
  ["/newscaster", "/newscaster", "/social?tab=news", /IFund Social Feed/i, "news"],
  ["/shorts", "/shorts", "/social?tab=shorts", /IFund Social Feed/i, "shorts"],
  ["/pricing", "/pricing", "/plans", /IFund plans/i],
  ["/mission", "/mission", "/agents", /Your mission. Your AI Team./i],
  ["/impact", "/impact", "/planetary-impact", /Planetary Impact/i],
  ["/admin/* unknown case", "/admin/qa-missing-admin-tab", "/admin/qa-missing-admin-tab", /This page isn't available/i],
  ["/create guest denial", "/create?manual=1", "/login?returnTo=%2Fcreate%3Fmanual%3D1", /Welcome back/i],
  ["/what-if guest denial", "/what-if", "/login?returnTo=%2Fwhat-if", /Welcome back/i],
  ["/help/:slug missing case", "/help/qa-missing-article", "/help/qa-missing-article", /Help article unavailable/i],
];
const browser = await chromium.launch({
  executablePath: process.env.IFUND_CHROMIUM_EXECUTABLE || undefined,
  headless: true, args: ["--disable-dev-shm-usage", "--disable-gpu"],
});
let failed = 0;
try {
  const context = await browser.newContext({ viewport: {width: 390,height: 900}, serviceWorkers: "block", reducedMotion: "reduce" });
  await context.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin === origin.origin && ["GET", "HEAD"].includes(route.request().method()) && !/^\/api(?:\/|$)/.test(url.pathname)) return route.continue();
    // No live Supabase queries, payment requests, third-party sessions or writes.
    return route.fulfill({status:503,contentType:"application/json",body:'{"error":"Offline local QA"}',headers:{"access-control-allow-origin":"*"}});
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const requested = new Set((process.env.IFUND_QA_ROUTES || "").split(",").filter(Boolean));
  for (const [route, request, expected, heading, tab] of cases) {
    if (requested.size && !requested.has(route)) continue;
    errors.length = 0;
    try {
      await page.setViewportSize({width:390,height:900});
      await page.goto(origin.origin + request, {waitUntil:"domcontentloaded",timeout:20000});
      await page.getByRole("heading", {level:1,name:heading}).first().waitFor({timeout:12000});
      if (route === "/reset-password") {
        await page.getByText("Open a valid recovery email or request a new one.").waitFor({timeout:5000});
        assert.ok(await page.getByRole("button",{name:"Update password",exact:true}).isDisabled(), "an invalid recovery link must not enable password changes");
      }
      const location = new URL(page.url());
      assert.equal(location.pathname + location.search, expected);
      if (tab) await page.locator('[role="tab"][data-tab-id="'+tab+'"][aria-selected="true"]').waitFor({timeout:5000});
      for (const theme of ["light","dark"]) {
        await page.emulateMedia({colorScheme:theme, reducedMotion:"reduce"});
        await page.evaluate(theme => {
          localStorage.setItem("ifund-theme",theme);
          window.dispatchEvent(new Event("ifund-theme-changed"));
        },theme);
        await page.waitForFunction(theme => document.documentElement.classList.contains("dark") === (theme === "dark"),theme);
        for (const width of [320,390,768,1440]) {
          await page.setViewportSize({width,height:900});
          const metrics = await page.evaluate(() => ({width:innerWidth,documentWidth:document.documentElement.scrollWidth,bodyWidth:document.body.scrollWidth}));
          assert.ok(metrics.documentWidth <= width+1 && metrics.bodyWidth <= width+1, "horizontal overflow " + theme + " " + JSON.stringify(metrics));
          assert.ok(await page.getByRole("heading",{level:1,name:heading}).first().isVisible(),"missing heading");
        }
      }
      assert.deepEqual(errors,[]);
      if(route==="/register" || route==="/signup") {
        assert.ok(await page.getByRole("button",{name:"Agree and continue to registration"}).isDisabled(), "consent must not be preselected");
      }
      if(route==="*" || route==="/help/:slug missing case") {
        assert.ok(await page.getByRole("link",{name:/home|help|campaign/i}).first().count(),"recovery link missing");
      }
      console.log(JSON.stringify({route,status:"PASS",path:expected,heading:await page.getByRole("heading",{level:1,name:heading}).first().innerText(),viewports:[320,390,768,1440],themes:["light","dark"],mode:"local/offline"}));
    } catch (error) {
      failed++;
      console.log(JSON.stringify({route,status:"FAIL",path:page.url(),reason:String(error.message).slice(0,300),body:(await page.locator("body").innerText().catch(()=> "")).slice(0,160),pageErrors:errors.slice(0,3)}));
    }
  }
  await context.close();
} finally { await browser.close(); }
process.exitCode = failed ? 1 : 0;
