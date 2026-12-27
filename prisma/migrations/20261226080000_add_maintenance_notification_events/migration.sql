-- Extend the shared inbox vocabulary for FR-06 NT-BT-04 through NT-BT-07.
BEGIN;
SET LOCAL search_path = pg_catalog, public;
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '60s';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public._prisma_migrations
    WHERE migration_name = '20261225080000_add_maintenance_work_results'
      AND finished_at IS NOT NULL AND rolled_back_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Apply and verify Migration #13 before Maintenance notification events';
  END IF;
END $$;

ALTER TABLE public.notifications
  DROP CONSTRAINT notifications_event_reference_check,
  ADD CONSTRAINT notifications_event_reference_check CHECK (
    (reference_type = 'ALLOCATION' AND event_type IN (
      'ALLOCATION_HANDOVER_PENDING', 'ALLOCATION_RECEIVED', 'ALLOCATION_NOT_RECEIVED'))
    OR (reference_type = 'TRANSFER' AND event_type IN (
      'TRANSFER_HANDOVER_PENDING', 'TRANSFER_RECEIVED', 'TRANSFER_NOT_RECEIVED'))
    OR (reference_type = 'RECOVERY' AND event_type IN (
      'RECOVERY_HANDOVER_PENDING', 'RECOVERY_RECEIVED', 'RECOVERY_NOT_RECEIVED'))
    OR (reference_type = 'MAINTENANCE_WORK' AND event_type IN (
      'MAINTENANCE_WORK_ASSIGNED', 'MAINTENANCE_WORK_REASSIGNED', 'MAINTENANCE_WORK_COMPLETED'))
    OR (reference_type = 'MAINTENANCE_RESULT' AND event_type = 'MAINTENANCE_RESULT_FOLLOW_UP')
  );

COMMIT;
