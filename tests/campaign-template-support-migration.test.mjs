// Template + support columns on public.ifund_campaigns, applied to a real
// PostgreSQL engine. Skips cleanly when @electric-sql/pglite is absent, so
// a plain `npm ci` still runs the rest of the suite.
//
// The migration is additive and source-only: this proves the SQL applies,
// the defaults and CHECK constraints hold, anonymous visitors can read the
// new columns on an active campaign, and only the owner can write them.
import test from "node:test";
import assert from "node:assert/strict";
import {
  COMMITTED_MIGRATIONS,
  applyMigrations,
  freshDb,
  actAs,
  loadPGlite,
  readMigration,
} from "./helpers/pglite.js";

const TEMPLATE_MIGRATION =
  "supabase/migrations/20261202230000_ifund_campaign_template_and_support.sql";

const PGlite = await loadPGlite();
const SKIP = PGlite ? false : "@electric-sql/pglite is not installed";

const OWNER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const CAMPAIGN = "33333333-3333-4333-8333-333333333333";

async function seeded() {
  const db = await freshDb(PGlite);
  await applyMigrations(db, [...COMMITTED_MIGRATIONS, TEMPLATE_MIGRATION]);
  await db.exec(
    `insert into auth.users(id,email) values ('${OWNER}','owner@example.com'),('${OTHER}','other@example.com')`,
  );
  await db.exec(
    `insert into public.ifund_campaigns(id,owner_id,title,summary,story,category,goal_amount,status)
     values ('${CAMPAIGN}','${OWNER}','Help a family','Short','Full story','emergency',100,'active')`,
  );
  return db;
}

test("the migration adds the three columns with safe defaults", { skip: SKIP }, async () => {
  const db = await seeded();
  const columns = (
    await db.query(
      `select column_name, column_default, data_type from information_schema.columns
       where table_schema='public' and table_name='ifund_campaigns'
       and column_name in ('support_types','template_style','template_params')
       order by column_name`,
    )
  ).rows;
  assert.deepEqual(columns.map((row) => row.column_name), ["support_types", "template_params", "template_style"]);
  const byName = new Map(columns.map((row) => [row.column_name, row]));
  assert.equal(byName.get("support_types").data_type, "ARRAY");
  assert.match(byName.get("support_types").column_default, /'\{\}'/);
  assert.equal(byName.get("template_params").data_type, "jsonb");
  assert.match(byName.get("template_params").column_default, /'\{\}'/);
  assert.equal(byName.get("template_style").column_default, null);
  // The pre-existing row took the defaults: no support claimed, no look set.
  const row = (
    await db.query(`select support_types, template_style, template_params from public.ifund_campaigns where id='${CAMPAIGN}'`)
  ).rows[0];
  assert.deepEqual(row.support_types, []);
  assert.equal(row.template_style, null);
  assert.deepEqual(row.template_params, {});
});

test("the CHECK constraints reject more than three, unknown ids and bad values", { skip: SKIP }, async () => {
  const db = await seeded();
  await actAs(db, "authenticated", OWNER);
  const bad = [
    `update public.ifund_campaigns set support_types=array['money','crypto','vehicle','clothing'] where id='${CAMPAIGN}'`,
    `update public.ifund_campaigns set support_types=array['transport'] where id='${CAMPAIGN}'`,
    `update public.ifund_campaigns set template_style='neon' where id='${CAMPAIGN}'`,
    `update public.ifund_campaigns set template_params='["not","an","object"]'::jsonb where id='${CAMPAIGN}'`,
  ];
  for (const statement of bad) {
    let rejected = false;
    try { await db.exec(statement); } catch { rejected = true; }
    assert.equal(rejected, true, "must reject: " + statement);
  }
  // A valid owner write lands.
  await db.exec(
    `update public.ifund_campaigns set support_types=array['money','vehicle'], template_style='bold',
     template_params='{"urgency":"Today","immediate_need":"Rent"}'::jsonb where id='${CAMPAIGN}'`,
  );
  const row = (
    await db.query(`select support_types, template_style, template_params from public.ifund_campaigns where id='${CAMPAIGN}'`)
  ).rows[0];
  assert.deepEqual(row.support_types, ["money", "vehicle"]);
  assert.equal(row.template_style, "bold");
  assert.equal(row.template_params.urgency, "Today");
});

test("anonymous visitors read the new columns on an active campaign but cannot write them", { skip: SKIP }, async () => {
  const db = await seeded();
  await actAs(db, "authenticated", OWNER);
  await db.exec(
    `update public.ifund_campaigns set support_types=array['money','groceries'], template_style='bold',
     template_params='{"urgency":"Today","grocery_list":"Milk\\nBread"}'::jsonb where id='${CAMPAIGN}'`,
  );
  await actAs(db, "anon");
  const visible = (
    await db.query(`select support_types, template_style, template_params from public.ifund_campaigns where id='${CAMPAIGN}'`)
  ).rows[0];
  assert.deepEqual(visible.support_types, ["money", "groceries"]);
  assert.equal(visible.template_style, "bold");
  assert.equal(visible.template_params.grocery_list, "Milk\nBread");
  let rejected = false;
  try {
    await db.exec(`update public.ifund_campaigns set support_types=array['money'] where id='${CAMPAIGN}'`);
  } catch { rejected = true; }
  assert.equal(rejected, true, "anonymous writes must be rejected");
});

test("another signed-in member cannot write the owner's template or support", { skip: SKIP }, async () => {
  const db = await seeded();
  await actAs(db, "authenticated", OTHER);
  const updated = (
    await db.query(
      `update public.ifund_campaigns set support_types=array['money'] where id='${CAMPAIGN}' returning id`,
    )
  ).rows;
  assert.equal(updated.length, 0, "a non-owner update must match no row");
  await actAs(db, "postgres");
  const row = (
    await db.query(`select support_types from public.ifund_campaigns where id='${CAMPAIGN}'`)
  ).rows[0];
  assert.deepEqual(row.support_types, []);
});

test("the migration refuses to grant columns if campaign RLS has been disabled", { skip: SKIP }, async () => {
  const db = await freshDb(PGlite);
  await applyMigrations(db, COMMITTED_MIGRATIONS);
  await db.exec("alter table public.ifund_campaigns disable row level security");
  await assert.rejects(db.exec(readMigration(TEMPLATE_MIGRATION)), /RLS-protected campaign table/);
  await db.exec("rollback");
  // The refused migration must not have added the column at all.
  assert.equal(
    (
      await db.query(
        `select count(*)::int as n from information_schema.columns
         where table_schema='public' and table_name='ifund_campaigns'
         and column_name='support_types'`,
      )
    ).rows[0].n,
    0,
    "no new column may land without RLS",
  );
});

test("the migration is re-runnable: a second apply changes nothing and fails nothing", { skip: SKIP }, async () => {
  const db = await seeded();
  // The columns and constraints already exist; the guarded migration must
  // apply cleanly a second time instead of failing on duplicate constraints.
  await applyMigrations(db, [TEMPLATE_MIGRATION]);
  const columns = (
    await db.query(
      `select count(*) as n from information_schema.columns
       where table_schema='public' and table_name='ifund_campaigns'
       and column_name in ('support_types','template_style','template_params')`,
    )
  ).rows[0];
  assert.equal(Number(columns.n), 3);
  const constraints = (
    await db.query(
      `select count(*) as n from pg_constraint
       where conrelid='public.ifund_campaigns'::regclass
       and conname in ('ifund_campaigns_support_types_valid','ifund_campaigns_template_style_valid','ifund_campaigns_template_params_object')`,
    )
  ).rows[0];
  assert.equal(Number(constraints.n), 3);
});

const EXCLUSIVE_MIGRATION =
  "supabase/migrations/20261203000000_ifund_campaign_support_types_exclusive.sql";

test("the exclusivity CHECK rejects 'unspecified' alongside another support id", { skip: SKIP }, async () => {
  const db = await freshDb(PGlite);
  await applyMigrations(db, [...COMMITTED_MIGRATIONS, TEMPLATE_MIGRATION, EXCLUSIVE_MIGRATION]);
  await db.exec(
    `insert into auth.users(id,email) values ('${OWNER}','owner@example.com')`,
  );
  await db.exec(
    `insert into public.ifund_campaigns(id,owner_id,title,summary,story,category,goal_amount,status)
     values ('${CAMPAIGN}','${OWNER}','Help a family','Short','Full story','emergency',100,'active')`,
  );
  await actAs(db, "authenticated", OWNER);
  let rejected = false;
  try {
    await db.exec(
      `update public.ifund_campaigns set support_types=array['unspecified','money'] where id='${CAMPAIGN}'`,
    );
  } catch { rejected = true; }
  assert.equal(rejected, true, "'unspecified' must stay exclusive");
  // A lone "unspecified" and an ordinary list both still land.
  await db.exec(
    `update public.ifund_campaigns set support_types=array['unspecified'] where id='${CAMPAIGN}'`,
  );
  await db.exec(
    `update public.ifund_campaigns set support_types=array['money','groceries'] where id='${CAMPAIGN}'`,
  );
  const row = (
    await db.query(`select support_types from public.ifund_campaigns where id='${CAMPAIGN}'`)
  ).rows[0];
  assert.deepEqual(row.support_types, ["money", "groceries"]);
});
