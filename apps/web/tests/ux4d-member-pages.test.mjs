import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(resolve(root, p), "utf8");
function luminance(hex){const[r,g,b]=[0,2,4].map(i=>parseInt(hex.slice(1+i,3+i),16)/255).map(c=>c<=0.03928?c/12.92:((c+0.055)/1.055)**2.4);return 0.2126*r+0.7152*g+0.0722*b;}
function ratio(a,b){const[hi,lo]=[luminance(a),luminance(b)].sort((x,y)=>y-x);return(hi+0.05)/(lo+0.05);}

test("dashboard: numbered stages, secondary modules folded, approval copy visible", () => {
  const s = read("src/pages/Dashboard.jsx");
  for (const t of ["1. Start here","2. Ten agents, one workspace","3. Your fundraising hub",
    "4. Following</summary>","5. Referrals","6. Plan","7. Events","8. Your saved campaigns",
    "9. Discover active campaigns</summary>","Meet your specialists</summary>",
    "Nothing posts, sends, pays, or publishes without your approval",
    "One chat with NEXUS; specialists work behind it"])
    assert.ok(s.includes(t), t);
  assert.ok(!s.includes("bg-cyan-600"));
});

test("my campaigns: numbered color steps, publish honesty preserved", () => {
  const s = read("src/pages/MyCampaigns.jsx");
  for (const t of ['aria-label="Campaign steps"',"Pick a campaign","Edit or Analyze",
    "Publish, pause or share","Published campaigns cannot be deleted here",
    "Raised totals are not shown until independently reconciled","dark:text-amber-300"])
    assert.ok(s.includes(t), t);
});

test("profile: numbered sections, email/friends/workspace folded, deletion+session visible", () => {
  const s = read("src/pages/Profile.jsx");
  for (const t of ["1. Profile","2. Referrals","1. iFund AI & account permissions",
    "2. Your media library</summary>","3. Campaign email address</summary>","optional additional $1 per month",
    "4. Account","5. Public profile","Featured campaigns</summary>",
    "6. Friends","open={requests.length > 0}","What deletion does</summary>",
    "immediately erase confirmed financial records","7. Your workspace</summary>","8. Session",
    "border border-input"])
    assert.ok(s.includes(t), t);
});

test("settings/connections: numbered color tabs, revocation+help folded not deleted", () => {
  const s = read("src/pages/ManagePermissions.jsx");
  assert.ok(s.includes("{index+1}. {label}"));
  assert.ok(s.includes("ifund-stage-${index+1}"));
  assert.ok(s.includes("About revoking access</summary>"));
  assert.ok(s.includes("cannot revoke permissions you granted directly at an external provider"));
  assert.ok(s.includes("Connecting an account does not give iFund permission to publish for you"));
  const c = read("src/pages/Connections.jsx");
  for (const t of ["Campaign email identity</summary>","1. Your connected accounts",
    "2. Choose a platform","3. iFund connection help</summary>",
    "never signs in to your outside accounts","4. Share a campaign</summary>",
    "5. Post to a connected platform</summary>","6. Recent connection activity</summary>",
    "text-cyan-700 dark:text-cyan-300"])
    assert.ok(c.includes(t), t);
});

test("agents/messaging: NEXUS front door, detail folded, go-ahead copy preserved", () => {
  const s = read("src/pages/AgentsTeam.jsx");
  for (const t of ["1. Your team behind NEXUS","Optional specialist workspaces</summary>",
    "2. Ask NEXUS","How NEXUS works</summary>",
    "publishing, sending, submissions and money always stop for your go-ahead",
    "About permission","3. Prepublication review queue</summary>",
    "4. Shared team history</summary>","5. Campaign writing studio","defaultOpen={false}",
    "text-red-700 dark:text-red-300"])
    assert.ok(s.includes(t), t);
  const m = read("src/pages/Messaging.jsx");
  assert.ok(m.includes("Chat with NEXUS, your single IFund agent"));
  assert.ok(m.includes("always stop for your go-ahead"));
  assert.ok(m.includes("text-cyan-800 dark:text-cyan-300"));
  assert.ok(!/text-cyan-800(?! dark:)/.test(m));
});

test("member contrast pairs pass AA text / 3:1 boundaries, both themes", () => {
  // Cyan CTA cyan-700 + white; cyan links cyan-800 light / cyan-300 dark.
  assert.ok(ratio("#ffffff","#0e7490")>=4.5);
  assert.ok(ratio("#155e75","#f8fafc")>=4.5); assert.ok(ratio("#67e8f9","#131c30")>=4.5);
  assert.ok(ratio("#0e7490","#ffffff")>=4.5); assert.ok(ratio("#67e8f9","#080c19")>=4.5);
  // Status text amber-700/300, red-700/300, emerald-900 on emerald-50.
  assert.ok(ratio("#b45309","#ffffff")>=4.5); assert.ok(ratio("#fcd34d","#131c30")>=4.5);
  assert.ok(ratio("#b91c1c","#ffffff")>=4.5); assert.ok(ratio("#fca5a5","#131c30")>=4.5);
  assert.ok(ratio("#064e3b","#ecfdf5")>=4.5);
  // Muted + primary both themes.
  assert.ok(ratio("#58677e","#f8fafc")>=4.5); assert.ok(ratio("#a9b8ce","#131c30")>=4.5);
  assert.ok(ratio("#ffffff","#335cff")>=4.5); assert.ok(ratio("#080c19","#72e8f3")>=4.5);
  // Entry-field border (--input ~#64748b) vs card/bg both themes.
  for (const bg of ["#ffffff","#f8fafc","#131c30","#080c19"]) assert.ok(ratio("#64748b",bg)>=3,bg);
  // Stage outlines 1-6 both themes (boundaries >=3:1).
  for (const c of ["#1d4ed8","#c2410c","#047857","#6d28d9","#be185d","#0f766e"]) assert.ok(ratio(c,"#ffffff")>=3,c);
  for (const c of ["#93c5fd","#fdba74","#6ee7b7","#c4b5fd","#f9a8d4","#5eead4"]) assert.ok(ratio(c,"#131c30")>=3,c);
  // Folded-card focus outline: cyan-700 light / cyan-300 dark (>=3:1).
  assert.ok(ratio("#0e7490","#f8fafc")>=3); assert.ok(ratio("#67e8f9","#080c19")>=3);
  const css = read("src/styles/nav-stage.css");
  assert.ok(css.includes("outline: 3px solid #0e7490"));
  assert.ok(css.includes(".dark .ifund-stage-card > summary:focus-visible { outline-color: #67e8f9; }"));
});

test("settings children audit: contrast, 44px, entry-field border", () => {
  const ai = read("src/components/permissions/AIPermissionPreferences.jsx");
  assert.ok(ai.includes("text-amber-700 dark:text-amber-300"));
  assert.ok(ai.includes("text-emerald-700 dark:text-emerald-300"));
  assert.ok(ai.includes("What does this include?</summary>"));
  assert.ok(!ai.includes("text-amber-600") && !ai.includes("text-emerald-600"));
  const mk = read("src/pages/MarketingPreferences.jsx");
  assert.ok(mk.includes("text-red-700 dark:text-red-300"));
  assert.ok(mk.includes("bg-cyan-700"));
  assert.ok(!mk.includes("bg-cyan-600") && !mk.includes("text-red-600"));
  const css = read("src/styles/agent-team.css");
  assert.ok(css.includes("min-height:44px; padding:.55rem 1rem;"));
  assert.ok(css.includes("border:2px solid #64748b;"));
  assert.ok(ratio("#64748b","#081221")>=3);
  const agents = read("src/pages/AgentsTeam.jsx");
  assert.ok(!agents.includes('<Link className="text-primary underline" to="/login'));
});

test("stage-card summary is a 44px tap target", () => {
  const css = read("src/styles/nav-stage.css");
  assert.match(css, /\.ifund-stage-card > summary \{\n  display: flex;\n  align-items: center;\n  min-height: 44px;/);
});
