import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=path=>readFileSync(new URL(path,import.meta.url),"utf8");
// 2026-11-27: migration 20261122151000 removed the rolling seven-day paid
// image cap that 20261121081500 had enforced (it computed the weekly count
// and then discarded it, and stopped writing ai_image_paid_attempts, so the
// access RPC's paid_weekly_remaining drained to a permanent 50). Migration
// 20261127170000 redefined the access RPC to report the monthly ledger
// instead (ai_creations_remaining) and dropped the dead weekly fields. The
// paid allowance is the verified 50-unit monthly content ledger
// (20261122150000); image generation itself is bound only by eligibility,
// the shared provider budget, and 10-second pacing. The studio and creator
// must not state or display a rolling-week allowance that no longer exists.
test("paid image generation has no rolling seven-day cap in the current consume path",()=>{
 const current=read("../../../supabase/migrations/20261122151000_ifund_premium_agent_unlimited_and_image_budget.sql");
 assert.match(current,/No separate seven-day paid-user accounting/);
 assert.doesNotMatch(current,/v_paid_used>=50/);
 assert.doesNotMatch(current,/insert into ifund_ops\.ai_image_paid_attempts/);
 // The shared provider budget and pacing still bind every image request.
 assert.match(current,/v_total>=50/);
 assert.match(current,/interval '10 seconds'/);
 const ledger=read("../../../supabase/migrations/20261122150000_ifund_paid_monthly_50_content_credits.sql");
 assert.match(ledger,/ifund_paid_ai_generations/);
 assert.match(ledger,/monthly_limit/);
 assert.match(ledger,/'image','image_edit'/);
 // The access status RPC now reports the same monthly ledger, not the dead
 // rolling-week fields: it reads the paid ledger directly so opening the
 // studio still cannot start or extend a trial.
 const status=read("../../../supabase/migrations/20261127170000_ifund_image_access_status_monthly.sql");
 assert.match(status,/create or replace function public\.ifund_ai_image_access_status\(\)/);
 // Scope the field assertions to the function body: the header comment
 // legitimately names the dead fields it replaces.
 const statusBody=status.slice(status.indexOf("create or replace function public.ifund_ai_image_access_status()"));
 assert.doesNotMatch(statusBody,/paid_weekly/);
 assert.doesNotMatch(statusBody,/ai_image_paid_attempts/);
 assert.doesNotMatch(statusBody,/ifund_agent_referral_status\(\)/);
 assert.match(statusBody,/ai_creations_limit/);
 assert.match(statusBody,/ai_creations_remaining/);
 assert.match(statusBody,/ifund_premium_ai_paid_payment_id\(\)/);
});
test("studio and creator state no rolling-week allowance and show no dead weekly count",()=>{
 const studio=read("../src/pages/AIImageStudio.jsx");
 const creator=read("../src/components/campaigns/CampaignImageChoices.jsx");
 assert.doesNotMatch(studio,/rolling seven days/);
 assert.doesNotMatch(studio,/rolling week/);
 assert.doesNotMatch(studio,/paid_weekly_remaining/);
 assert.doesNotMatch(creator,/rolling seven days/);
 assert.match(studio,/shared provider budget/);
 assert.match(creator,/Shared provider capacity and fair-use pacing still apply/);
});
