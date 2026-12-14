import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const app = read("../src/App.jsx");
const api = read("../src/lib/blogs.js");
const migration = read("../supabase/migrations/20261030175218_ifund_blog_migration_foundation_20261030.sql");
const ownerMigration = read("../supabase/migrations/20261214085600_ifund_reporter_admin_publisher_blog.sql");
const grantMigration = read("../supabase/migrations/20261214090200_grant_reporter_author_entitlement_execute.sql");
const dropLegacyMigration = read("../supabase/migrations/20261214220000_ifund_blog_drop_legacy_owner_policies.sql");

test("Reporter pages are routed by the active website entry point", () => {
  assert.match(app, /import Blogs from "\.\/pages\/Blogs"/);
  assert.match(app, /path="\/blogs" element={<Blogs \/>}/);
  assert.match(app, /path="\/blogs\/:id" element={<BlogArticle \/>}/);
  assert.match(app, /path="\/my-blog" element=\{user \? <MyBlog user=\{user\} \/>/);
  assert.match(app, /Sign in to manage your publication/);
});

test("public Reporter queries expose published entries only", () => {
  assert.match(api, /from\("ifund_blog_entries"\)/);
  assert.match(api, /eq\("status", "published"\)/);
  assert.match(api, /eq\("id", String\(id\)\)/);
  const publicBlogQuery = api.match(/export async function getReporterBlog\(\) \{([\s\S]*?)\n\}/)?.[1] || "";
  assert.doesNotMatch(publicBlogQuery, /owner_auth_user_id/);
  assert.doesNotMatch(api, /service_role|SUPABASE_SERVICE_ROLE_KEY/);
});

test("Reporter schema preserves legacy IDs and uses owner-scoped RLS", () => {
  assert.match(migration, /legacy_owner_user_id text not null/);
  assert.match(migration, /legacy_created_by_id text/);
  assert.match(migration, /alter table public\.ifund_blogs enable row level security/);
  assert.match(migration, /alter table public\.ifund_blog_entries enable row level security/);
  assert.match(migration, /owner_auth_user_id = \(select auth\.uid\(\)\)/);
  assert.match(migration, /status = 'published' or owner_auth_user_id/);
});

test("verified mapped IFund admin may publish without paid entitlement", () => {
  assert.match(ownerMigration, /p_owner_id = auth\.uid\(\)[\s\S]*ifund_current_user_is_verified_admin/);
  assert.match(ownerMigration, /CREATE POLICY ifund_blog_entries_verified_owner_insert/);
  assert.match(ownerMigration, /CREATE POLICY ifund_blog_entries_verified_owner_update/);
  assert.match(ownerMigration, /CREATE POLICY ifund_blog_entries_verified_owner_delete/);
  assert.match(ownerMigration, /GRANT INSERT, UPDATE, DELETE ON public\.ifund_blog_entries TO authenticated/);
  assert.match(grantMigration, /GRANT EXECUTE ON FUNCTION public\.ifund_blog_author_entitled\(uuid\) TO authenticated/);
});

test("editing an imported Reporter entry preserves its original author attribution and metadata", () => {
  assert.match(api, /select\("id,type,featured,published_at,created_at,legacy_owner_user_id,legacy_created_by_id"\)/);
  assert.match(api, /legacy_created_by_id: previous\?\.legacy_created_by_id \?\? blog\.legacy_owner_user_id/);
  assert.match(api, /type: previous\?\.type \|\| "article"/);
  assert.match(api, /featured: previous\?\.featured \?\? false/);
});

test("legacy permissive blog write policies are dropped so verified-owner checks cannot be bypassed", () => {
  for (const policy of [
    "ifund_blog_entries_owner_insert",
    "ifund_blog_entries_owner_update",
    "ifund_blog_entries_owner_delete",
    "ifund_blogs_owner_manage",
    "ifund_blogs_owner_update",
    "ifund_blogs_owner_delete",
  ]) {
    assert.match(dropLegacyMigration, new RegExp(`DROP POLICY IF EXISTS ${policy} ON public\\.ifund_blog`));
  }
  assert.doesNotMatch(dropLegacyMigration, /DROP POLICY IF EXISTS ifund_blog\w*_verified_owner/);
  assert.match(dropLegacyMigration, /REVOKE ALL ON FUNCTION public\.ifund_blog_author_entitled\(uuid\) FROM PUBLIC, anon/);
});
