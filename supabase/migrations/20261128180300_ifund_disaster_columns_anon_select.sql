-- Discover / Campaign Detail anonymous read of the disaster flag columns.
--
-- Migration 20261126190000 added disaster_relief + disaster_relief_since to
-- public.ifund_campaigns but granted EXECUTE only on the disaster RPCs, never
-- SELECT on the two new columns. Discover (listActiveCampaigns) and Campaign
-- Detail (getCampaignDetail) both select PUBLIC_COLUMNS
-- (apps/web/src/api/publicData.js), which includes both columns, so every
-- anonymous Discover load failed live with 42501
-- "permission denied for table ifund_campaigns" and the page never loaded.
--
-- Column-scoped grants only, following
-- 20261111160600_ifund_anon_public_atlas_column_grants.sql: never grant
-- whole-table SELECT to anon — the table holds private columns (owner_id,
-- private drafts). Authenticated gets the same two columns so signed-in
-- browsing of Discover / Campaign Detail reads them too.
begin;
grant select (disaster_relief, disaster_relief_since)
  on table public.ifund_campaigns to anon, authenticated;
commit;
