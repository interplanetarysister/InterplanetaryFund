-- ZENITH rename (2026-12-20): the chief-of-staff agent's display name
-- changed from NEXUS to ZENITH. Internal identifiers stay 'nexus'
-- (agent ids, function/table names, canonical operation keys) so data,
-- APIs and credentials keep working. This migration only rewrites the
-- display string 'NEXUS' inside existing function bodies (brief titles,
-- editorial review text, error messages, report coordinator label) and
-- already-stored notification titles.
do $$
declare
  r record;
  v_def text;
begin
  for r in
    select p.oid
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'ifund_training')
      and p.prosrc like '%NEXUS%'
  loop
    v_def := pg_catalog.pg_get_functiondef(r.oid);
    v_def := pg_catalog.replace(v_def, 'NEXUS', 'ZENITH');
    execute v_def;
  end loop;
end $$;

update public.ifund_notifications
set title = 'ZENITH campaign mission brief'
where title = 'NEXUS campaign mission brief';
