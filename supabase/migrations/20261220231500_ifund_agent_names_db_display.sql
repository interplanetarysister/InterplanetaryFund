-- Agent display-name rename (2026-12-20): NEXUS->ZENITH, REACH->BEACON,
-- STORY->SAGA, POLARIS->MERIDIAN, ORBIT->PERIGEE, ECHO->RESONANCE,
-- PULSE->AURORA, FORGE->CRUCIBLE, LINK->TETHER, DISCOVER->ASTROLABE.
-- Internal identifiers stay unchanged (lowercase agent ids, function and
-- table names, canonical operation keys) so data, APIs and credentials
-- keep working. This additive migration only rewrites uppercase
-- agent-name display strings inside existing function bodies (editorial
-- review text, disaster check-in proposals, comments) and any stored
-- notification titles, using word boundaries so ordinary English and
-- substrings are untouched. No money tables or payout logic are changed.
do $$
declare
  r record;
  v_def text;
  v_old text;
  v_new text;
  v_pairs text[][] := array[
    ['NEXUS', 'ZENITH'],
    ['REACH', 'BEACON'],
    ['STORY', 'SAGA'],
    ['POLARIS', 'MERIDIAN'],
    ['ORBIT', 'PERIGEE'],
    ['ECHO', 'RESONANCE'],
    ['PULSE', 'AURORA'],
    ['FORGE', 'CRUCIBLE'],
    ['LINK', 'TETHER'],
    ['DISCOVER', 'ASTROLABE']
  ];
  i integer;
begin
  for r in
    select p.oid
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'ifund_training')
      and p.prosrc ~ '\m(NEXUS|REACH|STORY|POLARIS|ORBIT|ECHO|PULSE|FORGE|LINK|DISCOVER)\M'
  loop
    v_def := pg_catalog.pg_get_functiondef(r.oid);
    for i in 1 .. array_length(v_pairs, 1) loop
      v_old := v_pairs[i][1];
      v_new := v_pairs[i][2];
      v_def := pg_catalog.regexp_replace(
        v_def, '\m' || v_old || '\M', v_new, 'g'
      );
    end loop;
    execute v_def;
  end loop;

  for i in 1 .. array_length(v_pairs, 1) loop
    v_old := v_pairs[i][1];
    v_new := v_pairs[i][2];
    update public.ifund_notifications
    set title = pg_catalog.regexp_replace(
      title, '\m' || v_old || '\M', v_new, 'g'
    )
    where title ~ ('\m' || v_old || '\M');
  end loop;
end $$;
