-- Per-category template design + types of support on the public campaign record.
--
-- SOURCE ONLY: reviewed and applied through the normal release path, before
-- the deploy that reads these columns. Do NOT apply by hand to production
-- outside that path.
--
-- Additive only: three new columns on public.ifund_campaigns, no existing
-- column altered, no row rewritten, no ledger / payout / category column
-- touched. The category set is unchanged. Existing rows take the defaults
-- (no support types, no explicit look, no parameters) and render exactly
-- as before.
--
-- Writes stay owner-only under the existing ifund_campaigns_update policy
-- (authenticated, owner_id = auth.uid()); this migration adds no policy
-- and no DELETE grant. It does add the column-scoped INSERT and UPDATE
-- grants for the three new columns, because the canonical client includes
-- them in every campaign payload — without these grants even a private
-- draft save is denied before owner RLS can evaluate the request (the same
-- gap the 20261116115043 Atlas write-grants migration closed for its four
-- columns). Anonymous and signed-in reads get the three columns, following
-- the 20261128180300 disaster-columns precedent (column-scoped SELECT
-- grants for the public campaign selects).
begin;

-- The grants below are meaningless without row level security.
do $migration$
begin
  if not exists (
    select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relname='ifund_campaigns'
      and c.relkind='r' and c.relrowsecurity
  ) then
    raise exception 'Campaign column grants require the existing RLS-protected campaign table';
  end if;
end
$migration$;

alter table public.ifund_campaigns
  add column if not exists support_types text[] not null default '{}',
  add column if not exists template_style text,
  add column if not exists template_params jsonb not null default '{}';

-- At most three support ids, all from the known option set (see
-- apps/web/src/lib/supportNeeds.mjs). The legacy "transport" id was already
-- mapped to "vehicle" by the client before this column existed.
-- Guarded so the migration is re-runnable: a second apply must not fail on
-- a duplicate constraint.
do $migration$
begin
  if not exists (select 1 from pg_constraint where conname = 'ifund_campaigns_support_types_valid') then
    alter table public.ifund_campaigns
      add constraint ifund_campaigns_support_types_valid
        check (
          cardinality(support_types) <= 3
          and support_types <@ array[
            'money', 'crypto', 'investment', 'financial_help',
            'encouragement', 'social_outreach', 'networking', 'professional_resources',
            'people', 'skills', 'vehicle', 'toiletries', 'furniture', 'groceries',
            'clothing', 'equipment', 'essentials', 'home', 'care', 'learning',
            'community', 'other', 'unspecified'
          ]::text[]
        );
  end if;
end
$migration$;

-- A stored look is one of the six generic styles, or null (the category
-- signature renders instead).
do $migration$
begin
  if not exists (select 1 from pg_constraint where conname = 'ifund_campaigns_template_style_valid') then
    alter table public.ifund_campaigns
      add constraint ifund_campaigns_template_style_valid
        check (
          template_style is null
          or template_style in ('clean', 'warm', 'cosmic', 'bold', 'editorial', 'community')
        );
  end if;
end
$migration$;

-- Parameters are a flat object of owner-entered values only.
do $migration$
begin
  if not exists (select 1 from pg_constraint where conname = 'ifund_campaigns_template_params_object') then
    alter table public.ifund_campaigns
      add constraint ifund_campaigns_template_params_object
        check (jsonb_typeof(template_params) = 'object');
  end if;
end
$migration$;

-- Owner-only column-scoped write grants for the three new columns (see the
-- header note). No DELETE grant, no anonymous write grant.
grant insert (support_types, template_style, template_params)
  on table public.ifund_campaigns to authenticated;
grant update (support_types, template_style, template_params)
  on table public.ifund_campaigns to authenticated;

-- Column-scoped read grants for the public campaign selects (PUBLIC_COLUMNS
-- in apps/web/src/api/publicData.js).
grant select (support_types, template_style, template_params)
  on table public.ifund_campaigns to anon, authenticated;

commit;
