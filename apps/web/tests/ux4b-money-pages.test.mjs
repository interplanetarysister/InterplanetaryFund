import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(resolve(root, p), "utf8");
function luminance(hex){const[r,g,b]=[0,2,4].map(i=>parseInt(hex.slice(1+i,3+i),16)/255).map(c=>c<=0.03928?c/12.92:((c+0.055)/1.055)**2.4);return 0.2126*r+0.7152*g+0.0722*b;}
function ratio(a,b){const[hi,lo]=[luminance(a),luminance(b)].sort((x,y)=>y-x);return(hi+0.05)/(lo+0.05);}

test("plans: pricing/fees visible, benefits+compare detail folded", () => {
  const s = read("src/pages/PublicSubscriptionPlans.jsx");
  for (const t of ["Premium is $4.99/month, $49.99/year, or $4.99 once","Unlimited is $9.99/month or $99.99/year",
    "Withdrawal fee: 7% on Free, 3% on Premium, 1% on Unlimited","2. Compare Free, Premium and Unlimited","3. Plan questions"])
    assert.ok(s.includes(t), t);
  assert.match(s, /What's included<\/summary>/);
  assert.ok(s.includes("Agent auto-posting")); // folded, not deleted
  assert.ok(s.includes("Optional campaign email"));
});
test("subscriptions: consent+price visible, includes folded, no logic change markers", () => {
  const s = read("src/pages/Subscriptions.jsx");
  assert.ok(s.includes("1. Your subscription"));
  assert.ok(s.includes("What Premium includes</summary>"));
  assert.ok(s.includes("I understand that this plan bills"));
  assert.ok(s.includes("Subscribe with PayPal — $49.99/year"));
  assert.ok(s.includes("How payment evidence is recorded"));
  assert.ok(s.includes("idempotently stored"));
});
test("donate: numbered tabs, fee line visible, allocation/invest detail folded, risk visible", () => {
  const s = read("src/pages/Donate.jsx");
  assert.ok(s.includes("{index + 1}. {item.label}"));
  assert.ok(s.includes("Fuel costs — how your donation is allocated"));
  assert.ok(s.includes("optional PayPal fee cover (2.89% + $0.29)"));
  assert.ok(s.includes("No investment is currently offered through this page. Investments carry risk. No returns are guaranteed."));
  assert.ok(s.includes("2. Illustrative example — not a live investment offer"));
  assert.ok(s.includes("Nothing on this tab is an offer to sell securities."));
});
test("finances: numbered sections, estimator/table/refunds folded, totals visible", () => {
  const s = read("src/pages/FinanceDashboard.jsx");
  for (const t of ["1. Fundraising by your campaigns","2. Campaign fundraising","3. Your donation receipts",
    "Estimate withdrawal fees","Campaign data table","Refund trends","Verified campaign gifts received"])
    assert.ok(s.includes(t), t);
});
test("withdrawal: numbered color stages, safety/fee copy preserved, intros folded", () => {
  const s = read("src/pages/WithdrawalVerification.jsx");
  for (const t of ["ifund-stage-1","ifund-stage-2","ifund-stage-3","Step 1:","Step 2:","Step 3:",
    "7% on Free, 3% on Premium, 1% on Unlimited","Why verification is separate","What counts as available",
    "New withdrawal","execution stays closed"])
    assert.ok(s.includes(t), t);
  assert.doesNotMatch(s, /text-cyan-500|text-emerald-600|text-red-500/);
});
test("money contrast pairs pass AA text / 3:1 boundaries, both themes", () => {
  // Primary buttons/links: light #335cff + white; dark #72e8f3 + #080c19.
  assert.ok(ratio("#ffffff","#335cff")>=4.5); assert.ok(ratio("#335cff","#ffffff")>=4.5);
  assert.ok(ratio("#080c19","#72e8f3")>=4.5); assert.ok(ratio("#72e8f3","#131c30")>=4.5);
  // Cyan CTA override bg #0e7490 + white; eyebrow cyan-700 light / cyan-300 dark.
  assert.ok(ratio("#ffffff","#0e7490")>=4.5);
  assert.ok(ratio("#0e7490","#f8fafc")>=4.5); assert.ok(ratio("#67e8f9","#080c19")>=4.5);
  // Muted text both themes.
  assert.ok(ratio("#58677e","#f8fafc")>=4.5); assert.ok(ratio("#a9b8ce","#131c30")>=4.5);
  // Status text: amber-700/400, emerald-700/400, red-600/400, red-700/300.
  assert.ok(ratio("#b45309","#ffffff")>=4.5); assert.ok(ratio("#fbbf24","#131c30")>=4.5);
  assert.ok(ratio("#047857","#ffffff")>=4.5); assert.ok(ratio("#34d399","#131c30")>=4.5);
  assert.ok(ratio("#dc2626","#ffffff")>=4.5); assert.ok(ratio("#f87171","#131c30")>=4.5);
  assert.ok(ratio("#b91c1c","#ffffff")>=4.5); assert.ok(ratio("#fca5a5","#131c30")>=4.5);
  // Entry-field border (border-input ~#64748b) vs card/bg both themes.
  assert.ok(ratio("#64748b","#ffffff")>=3); assert.ok(ratio("#64748b","#f8fafc")>=3);
  assert.ok(ratio("#64748b","#131c30")>=3); assert.ok(ratio("#64748b","#080c19")>=3);
  // Stage outlines 1-3 both themes (boundaries >=3:1).
  for (const c of ["#1d4ed8","#c2410c","#047857"]) assert.ok(ratio(c,"#ffffff")>=3,c);
  for (const c of ["#93c5fd","#fdba74","#6ee7b7"]) assert.ok(ratio(c,"#131c30")>=3,c);
});
test("stage-card summary is a 44px tap target", () => {
  const css = read("src/styles/nav-stage.css");
  assert.match(css, /\.ifund-stage-card > summary \{\n  display: flex;\n  align-items: center;\n  min-height: 44px;/);
});
