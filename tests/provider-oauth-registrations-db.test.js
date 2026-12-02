import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const migration = readFileSync(
  new URL(
    "../supabase/migrations/20261201104700_ifund_provider_oauth_registrations.sql",
    import.meta.url,
  ),
  "utf8",
);

async function freshDb() {
  const db = new PGlite();
  await db.exec(
    "create role anon; create role authenticated; create role service_role;",
  );
  await db.exec(migration);
  return db;
}

test("provider oauth registrations: table, seed rows and constraints", async () => {
  const db = await freshDb();
  try {
    const rows = (
      await db.query(
        "select provider, app_id, client_id, status, redirect_uris, scopes from public.ifund_provider_registrations order by provider",
      )
    ).rows;
    assert.equal(rows.length, 7);
    assert.deepEqual(
      rows.map((r) => r.provider),
      ["discord", "eventbrite", "github", "google", "linkedin", "slack", "youtube"],
    );
    const linkedin = rows.find((r) => r.provider === "linkedin");
    assert.equal(linkedin.app_id, "264602627");
    assert.equal(linkedin.client_id, "86eu3mn2z82sm1");
    assert.equal(linkedin.status, "bound");
    assert.deepEqual(linkedin.scopes, ["openid", "profile", "email"]);
    assert.deepEqual(linkedin.redirect_uris, [
      "https://interplanetaryfund.com/oauth/callback/linkedin",
      "https://www.interplanetaryfund.com/oauth/callback/linkedin",
    ]);
    const discord = rows.find((r) => r.provider === "discord");
    assert.equal(discord.status, "registered");
    assert.equal(discord.client_id, null);
    const eventbrite = rows.find((r) => r.provider === "eventbrite");
    assert.deepEqual(eventbrite.redirect_uris, [
      "https://interplanetaryfund.com/oauth/callback/eventbrite",
    ]);

    // No secret material is stored in the table definition.
    const cols = (
      await db.query(
        "select column_name from information_schema.columns where table_schema='public' and table_name='ifund_provider_registrations'",
      )
    ).rows.map((r) => r.column_name);
    assert.ok(!cols.some((c) => c.toLowerCase().includes("secret")));

    // RLS is on.
    const rls = (
      await db.query(
        "select relrowsecurity from pg_class where relname='ifund_provider_registrations'",
      )
    ).rows[0];
    assert.equal(rls.relrowsecurity, true);

    // Unknown provider and bad status are rejected.
    await assert.rejects(() =>
      db.query(
        "insert into public.ifund_provider_registrations(provider) values('not_a_provider')",
      ),
    );
    await assert.rejects(() =>
      db.query(
        "insert into public.ifund_provider_registrations(provider, status) values('x', 'nope')",
      ),
    );

    // Re-applying the migration keeps the same 7 rows (seed is idempotent).
    await db.exec(migration);
    const again = (
      await db.query("select count(*)::int as n from public.ifund_provider_registrations")
    ).rows[0];
    assert.equal(again.n, 7);
  } finally {
    await db.close();
  }
});
