-- FR-06 source-only findings and NT-BT-08 phase 1. No Repair storage or grants.
BEGIN;
SET LOCAL search_path = pg_catalog, public;
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '60s';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public._prisma_migrations
    WHERE migration_name = '20261226080000_add_maintenance_notification_events'
      AND finished_at IS NOT NULL AND rolled_back_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Apply and verify Migration #14 before Maintenance repair findings';
  END IF;
END $$;

ALTER TABLE public.maintenance_results
  DROP CONSTRAINT maintenance_result_items_check,
  ADD CONSTRAINT maintenance_repair_finding_items_check CHECK (
    CASE WHEN jsonb_typeof(items) = 'array' THEN
      octet_length(items::text) <= 262144 AND (
        jsonb_array_length(items) BETWEEN 1 AND 100
        OR (jsonb_array_length(items) = 0 AND outcome = 'REPAIR_REQUIRED'
          AND condition_after = 'UNKNOWN' AND condition_evidence IS NULL)
      )
    ELSE false END
  );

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
    OR (reference_type = 'MAINTENANCE_RESULT' AND event_type IN (
      'MAINTENANCE_RESULT_FOLLOW_UP', 'MAINTENANCE_RESULT_DEFECT_FOUND'))
    OR (reference_type = 'MAINTENANCE_INSPECTION' AND event_type = 'MAINTENANCE_INSPECTION_DEFECT_FOUND')
  );

COMMIT;
