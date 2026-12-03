-- "Not sure yet" is exclusive: it must never share the support list with
-- another support id. The client enforces this (normalizeSupportTypes in
-- apps/web/src/lib/supportNeeds.mjs); this CHECK is the database backstop
-- so a raw write can never store ['unspecified', 'money'].
--
-- Additive only: one CHECK, no column added, no row rewritten. Verified
-- live before applying: zero rows violate it (every row still holds the
-- '{}' default). Guarded so the migration is re-runnable.
do $migration$
begin
  if not exists (select 1 from pg_constraint where conname = 'ifund_campaigns_support_types_exclusive') then
    alter table public.ifund_campaigns
      add constraint ifund_campaigns_support_types_exclusive
        check (not ('unspecified' = any(support_types) and cardinality(support_types) > 1));
  end if;
end
$migration$;
