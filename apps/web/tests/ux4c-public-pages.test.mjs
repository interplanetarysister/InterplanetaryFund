import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(resolve(root, p), "utf8");
function luminance(hex){const[r,g,b]=[0,2,4].map(i=>parseInt(hex.slice(1+i,3+i),16)/255).map(c=>c<=0.03928?c/12.92:((c+0.055)/1.055)**2.4);return 0.2126*r+0.7152*g+0.0722*b;}
function ratio(a,b){const[hi,lo]=[luminance(a),luminance(b)].sort((x,y)=>y-x);return(hi+0.05)/(lo+0.05);}

test("our story: numbered color chapters fold, copy preserved", () => {
  const s = read("src/pages/OurStory.jsx");
  assert.match(s, /\{STORY\.map\(\(s\) => \(/);
  assert.ok(s.includes("open={s.n === 1}"));
  assert.ok(s.includes("ifund-stage-outline ifund-stage-card"));
  assert.ok(s.includes("{s.n}. {s.h}"));
  for (const t of ["The problem we're solving","Turning What if into What happens next",
    "By <span","Michelle Rogers","Support Interplanetary Fund itself",
    "It is not credited to any individual campaign"]) assert.ok(s.includes(t), t);
});
test("home: numbered stage cards, relief honesty visible", () => {
  const s = read("src/pages/Home.jsx");
  assert.ok(s.includes("StepLinkCard"));
  assert.ok(s.includes("n={1}") || s.includes("n: 1") || /StepLinkCard[^>]*n=/.test(s));
  assert.ok(s.includes("The need is each owner"));
  assert.ok(s.includes("Your idea stays private until you choose to publish."));
});
test("discover: numbered tabs/filter, disclosures visible, detail folded", () => {
  const s = read("src/pages/Discover.jsx");
  assert.ok(s.includes("{index + 1}. {item.label}"));
  assert.ok(s.includes("1. Filter by category"));
  assert.ok(s.includes("2. Editorial picks"));
  assert.ok(s.includes("Featuring does not guarantee donations."));
  assert.ok(s.includes("3. Disaster relief — verified area"));
  assert.ok(s.includes("not independently verified."));
  assert.ok(s.includes("What &ldquo;verified area&rdquo; means"));
});
test("campaign detail: analytics/related folded, story+disaster honesty visible", () => {
  const s = read("src/pages/CampaignDetail.jsx");
  assert.ok(s.includes("1. The story"));
  assert.ok(s.includes("2. Campaign analytics"));
  assert.ok(s.includes("3. Related campaigns"));
  assert.ok(s.includes("it has not been independently verified"));
  assert.ok(s.includes("AI-generated illustration"));
});
test("help: numbered stages, connections folded, safety copy visible", () => {
  const s = read("src/pages/Help.jsx");
  for (const t of ["1. Browse by topic","2. Legal documents","3. Using connections and AI",
    "6. Still need help?","never include passwords, authentication codes, or card details"])
    assert.ok(s.includes(t), t);
  assert.match(s, /help-connections-heading" defaultOpen=\{false\}/);
});
test("events: 44px targets, payment clarity folded not cut, entry borders", () => {
  const s = read("src/pages/Events.jsx");
  assert.doesNotMatch(s, /min-h-9\b|min-h-10\b/);
  assert.ok(s.includes("Payment clarity: checkout is with the organizer"));
  assert.ok(s.includes("not an IFund payment, donation, verified receipt, or ledger entry"));
  assert.ok(s.includes("Already purchased externally?</summary>"));
  assert.ok(s.includes("IFund does not verify this provider payment."));
  assert.ok(s.includes("border-input bg-background"));
  for (const t of [". Upcoming fundraisers","1. Attend this fundraiser","2. Event items"])
    assert.ok(s.includes(t), t);
});
test("social/community: numbered nav pills, composer guidance folded not cut", () => {
  const s = read("src/pages/SocialFeedPage.jsx");
  assert.ok(s.includes("{index + 1}. {item.label}"));
  assert.ok(s.includes("1. Social Feed") && s.includes("5. IFund Newscaster"));
  assert.ok(s.includes("How posting and media work</summary>"));
  assert.ok(s.includes("Nothing is submitted until you publish there."));
  assert.ok(s.includes("publishing here does not automatically post elsewhere"));
  const c = read("src/pages/CommunityDetail.jsx");
  assert.ok(c.includes("1. About this group") && c.includes("2. Join in"));
  assert.doesNotMatch(c, /text-cyan-600|bg-cyan-600|text-emerald-600/);
});
test("public contrast pairs pass AA text / 3:1 boundaries, both themes", () => {
  // Stage outlines 1-6 both themes.
  for (const c of ["#1d4ed8","#c2410c","#047857","#6d28d9","#be185d","#0f766e"])
    assert.ok(ratio(c,"#ffffff")>=3,c);
  for (const c of ["#93c5fd","#fdba74","#6ee7b7","#c4b5fd","#f9a8d4","#5eead4"])
    assert.ok(ratio(c,"#131c30")>=3,c);
  // Stage badge text: white on light stages, #080c19 on dark stages.
  for (const c of ["#1d4ed8","#c2410c","#047857","#6d28d9","#be185d","#0f766e"])
    assert.ok(ratio("#ffffff",c)>=4.5,c);
  for (const c of ["#93c5fd","#fdba74","#6ee7b7","#c4b5fd","#f9a8d4","#5eead4"])
    assert.ok(ratio("#080c19",c)>=4.5,c);
  // Cyan-700 text/buttons light; cyan-300 dark; emerald-700/300.
  assert.ok(ratio("#0e7490","#ffffff")>=4.5); assert.ok(ratio("#ffffff","#0e7490")>=4.5);
  assert.ok(ratio("#67e8f9","#131c30")>=4.5);
  assert.ok(ratio("#047857","#ffffff")>=4.5); assert.ok(ratio("#6ee7b7","#131c30")>=4.5);
  // Entry-field border (border-input ~#64748b) both themes.
  for (const bg of ["#ffffff","#f8fafc","#131c30","#080c19"])
    assert.ok(ratio("#64748b",bg)>=3,bg);
  // Muted text both themes.
  assert.ok(ratio("#58677e","#f8fafc")>=4.5); assert.ok(ratio("#a9b8ce","#131c30")>=4.5);
});
