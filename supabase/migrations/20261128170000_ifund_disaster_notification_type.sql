-- Allow the disaster check-in notification type on ifund_notifications.
--
-- The disaster-watch edge function inserts type='disaster_checkin' for each
-- matched campaign owner. The live ifund_notifications table's type check
-- constraint only allows the six legacy types (donation, update, thank_you,
-- announcement, milestone, system), so the insert was rejected (23514) and
-- no check-in could ever land — the watch matched, stored alerts, then
-- recorded the failure in checkin_errors and moved on. The edge function's
-- error handling contained the failure (no orphan, no 500), but the
-- feature was dead until this constraint admits the new type.
--
-- Guarded (table may not exist in PGlite, where ifund_notifications has no
-- repo DDL) and idempotent: drop the constraint if present, re-add it with
-- the same six types plus 'disaster_checkin'. No other constraint on the
-- table is touched.
do $$
begin
  if exists(select 1 from information_schema.tables where table_schema = 'public' and table_name = 'ifund_notifications') then
    alter table public.ifund_notifications
      drop constraint if exists ifund_notifications_type_check,
      add constraint ifund_notifications_type_check
        check (type = any (array['donation','update','thank_you','announcement','milestone','system','disaster_checkin']::text[]));
  end if;
end $$;
