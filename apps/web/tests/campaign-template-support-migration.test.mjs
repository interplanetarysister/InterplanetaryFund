import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const MIGRATION = "../../../supabase/migrations/20261202230000_ifund_campaign_template_and_support.sql";
const sql = readFileSync(new URL(MIGRATION, import.meta.url), "utf8");

test("the template/support migration is additive only", () => {
  // Three new columns, each added only if missing, with safe defaults.
  assert.match(sql, /add column if not exists support_types text\[\] not null default '\{\}'/);
  assert.match(sql, /add column if not exists template_style text/);
  assert.match(sql, /add column if not exists template_params jsonb not null default '\{\}'/);
  // No existing column is altered, no row is rewritten, nothing is dropped.
  assert.doesNotMatch(sql, /^\s*drop\s/mi);
  assert.doesNotMatch(sql, /^\s*delete\s+from/mi);
  assert.doesNotMatch(sql, /^\s*update\s+public\./mi);
  assert.doesNotMatch(sql, /alter column/i);
  assert.doesNotMatch(sql, /truncate/i);
  // No category column is added or altered, and the ledger/payout columns
  // are untouched.
  assert.doesNotMatch(sql, /add column[^;]*\bcategory\b/i);
  assert.doesNotMatch(sql, /add column[^;]*\b(ledger|payout|raised_amount|donor_count)\b/i);
  assert.doesNotMatch(sql, /ifund_campaign_creation_state/);
});

test("the migration constrains the new columns to known, bounded values", () => {
  assert.match(sql, /cardinality\(support_types\) <= 3/);
  assert.match(sql, /'money', 'crypto', 'investment'/);
  assert.match(sql, /'vehicle'/);
  assert.match(sql, /template_style in \('clean', 'warm', 'cosmic', 'bold', 'editorial', 'community'\)/);
  assert.match(sql, /jsonb_typeof\(template_params\) = 'object'/);
});

test("the migration grants reads and owner-only writes — nothing broader", () => {
  assert.match(sql, /grant select \(support_types, template_style, template_params\)\s*\n?\s*on table public\.ifund_campaigns to anon, authenticated;/);
  // Column-scoped owner write grants, mirroring the Atlas write-grants
  // precedent: without them every campaign save is denied before RLS runs.
  assert.match(sql, /grant insert \(support_types, template_style, template_params\)\s*\n?\s*on table public\.ifund_campaigns to authenticated;/);
  assert.match(sql, /grant update \(support_types, template_style, template_params\)\s*\n?\s*on table public\.ifund_campaigns to authenticated;/);
  // No policy change, no DELETE grant, and no write grant to anonymous.
  assert.doesNotMatch(sql, /create policy/i);
  assert.doesNotMatch(sql, /grant\s+delete/i);
  assert.doesNotMatch(sql, /grant (insert|update)[^;]*to anon/i);
  // The file says so, so a reviewer does not have to infer it.
  assert.match(sql, /SOURCE ONLY/);
  assert.match(sql, /owner-only/);
});
