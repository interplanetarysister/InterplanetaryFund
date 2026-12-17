-- Orbital Dispatch daily publications carry an IFund-generated cover picture
-- or video. Additive only: nullable column, existing rows untouched.
alter table public.ifund_official_publications
  add column if not exists cover_image_url text;

comment on column public.ifund_official_publications.cover_image_url is
  'Optional https cover media (image or video) rendered inline on the publication article and card.';

-- Guard against credential-bearing or non-https media URLs. Added separately
-- so re-running after a partial apply stays idempotent.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'ifund_official_publications_cover_image_url_valid'
      and conrelid = 'public.ifund_official_publications'::regclass
  ) then
    alter table public.ifund_official_publications
      add constraint ifund_official_publications_cover_image_url_valid
      check (
        cover_image_url is null
        or (
          cover_image_url ~ '^https://[^/@\s]+(/[^@\s]*)?$'
          and char_length(cover_image_url) <= 2048
        )
      );
  end if;
end $$;

-- This table uses column-level SELECT grants for anon/authenticated, so the
-- new column needs its own grant or public reads fail with 42501.
grant select (cover_image_url) on public.ifund_official_publications to anon, authenticated;
