-- Additive Sprint 4 extension. No data backfill; incompatible existing movement
-- rows/overlapping PENDING transactions abort the whole migration for review.
BEGIN;
SET LOCAL search_path = public, pg_catalog;
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '60s';

LOCK TABLE public.asset_transactions, public.asset_transaction_items,
  public.asset_histories IN SHARE ROW EXCLUSIVE MODE;

ALTER TABLE public.asset_transactions
  ADD COLUMN expected_receiver_id BIGINT,
  ADD CONSTRAINT asset_transactions_expected_receiver_id_fkey
    FOREIGN KEY (expected_receiver_id) REFERENCES public.users(id)
    ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX asset_transactions_expected_receiver_id_idx
  ON public.asset_transactions(expected_receiver_id);

ALTER TABLE public.asset_transactions
  DROP CONSTRAINT asset_transactions_transaction_type_check,
  ADD CONSTRAINT asset_transactions_transaction_type_check
    CHECK (transaction_type IN ('ALLOCATION', 'TRANSFER', 'RECOVERY', 'RETIREMENT', 'LOCATION_CHANGE'));
ALTER TABLE public.asset_histories
  DROP CONSTRAINT asset_histories_event_type_check,
  ADD CONSTRAINT asset_histories_event_type_check
    CHECK (event_type IN ('CREATED', 'ALLOCATED', 'TRANSFERRED', 'RECOVERED',
      'LOCATION_CHANGED', 'MAINTENANCE', 'REPAIRED', 'INVENTORIED', 'RETIRED', 'UPDATED'));

-- Keep Sprint 3 status/receipt vocabulary and every allocation-specific CHECK.
-- These constraints already have the required values; explicitly validate them.
ALTER TABLE public.asset_transactions VALIDATE CONSTRAINT asset_transactions_status_check;
ALTER TABLE public.asset_transactions VALIDATE CONSTRAINT asset_transactions_receipt_result_check;
ALTER TABLE public.asset_transactions VALIDATE CONSTRAINT asset_transactions_response_metadata_check;
ALTER TABLE public.asset_transactions VALIDATE CONSTRAINT asset_transactions_received_response_check;
ALTER TABLE public.asset_transactions VALIDATE CONSTRAINT asset_transactions_not_received_note_check;
ALTER TABLE public.asset_transaction_items VALIDATE CONSTRAINT asset_transaction_items_condition_after_check;

ALTER TABLE public.asset_transactions
  ADD CONSTRAINT asset_transactions_movement_handover_check CHECK (
    transaction_type NOT IN ('TRANSFER', 'RECOVERY') OR status NOT IN ('PENDING', 'COMPLETED')
    OR (handover_by IS NOT NULL AND expected_receiver_id IS NOT NULL AND expected_handover_at IS NOT NULL)
  ),
  ADD CONSTRAINT asset_transactions_movement_completed_check CHECK (
    transaction_type NOT IN ('TRANSFER', 'RECOVERY', 'LOCATION_CHANGE') OR status <> 'COMPLETED'
    OR (completed_by IS NOT NULL AND completed_at IS NOT NULL
      AND (transaction_type = 'LOCATION_CHANGE'
        OR (receipt_result IS NOT DISTINCT FROM 'RECEIVED'
          AND received_by IS NOT NULL AND received_at IS NOT NULL)))
  );

-- The existing response CHECKs require matching responder/actual receiver/time.
-- A substitute actual receiver may differ from expected_receiver_id.
-- LOCATION_CHANGE can complete directly without a handover/receipt.

DO $pending_guard$
BEGIN
  IF EXISTS (
    SELECT i.asset_id FROM public.asset_transaction_items i
    JOIN public.asset_transactions t ON t.id = i.transaction_id
    WHERE t.status = 'PENDING' GROUP BY i.asset_id HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Sprint 4 stopped: overlapping PENDING asset transactions exist; review without automatic data changes.';
  END IF;
END;
$pending_guard$;

-- No reservation table or denormalized status on items. A partial unique index
-- cannot depend on the parent status. Use the SAME assets row lock as Sprint 3.
-- Volatile PL/pgSQL statements see fresh committed rows at READ COMMITTED after
-- waiting for the lock. At stronger isolation use serializable/retry semantics.
-- Lock order: header(s), then asset(s) ascending; multi-asset callers must follow
-- the same order and retry deadlocks/serialization failures atomically.
CREATE FUNCTION public.check_asset_movement_pending_header() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $function$
BEGIN
  IF NEW.status = 'PENDING' THEN
    IF current_setting('transaction_isolation') = 'repeatable read' THEN
      RAISE EXCEPTION 'PENDING reservations require READ COMMITTED or SERIALIZABLE with retry'
        USING ERRCODE = '0A000';
    END IF;
    PERFORM a.id FROM public.assets a
      JOIN public.asset_transaction_items i ON i.asset_id = a.id
      WHERE i.transaction_id = NEW.id ORDER BY a.id FOR UPDATE OF a;
    IF EXISTS (
      SELECT 1 FROM public.asset_transaction_items own
      JOIN public.asset_transaction_items other ON other.asset_id = own.asset_id
        AND other.transaction_id <> NEW.id
      JOIN public.asset_transactions t ON t.id = other.transaction_id
      WHERE own.transaction_id = NEW.id AND t.status = 'PENDING'
    ) THEN
      RAISE EXCEPTION 'Asset already has a PENDING transaction'
        USING ERRCODE = '23505', CONSTRAINT = 'asset_movement_pending_asset_key';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE FUNCTION public.check_asset_movement_pending_item() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $function$
DECLARE
  old_header BIGINT;
  old_asset BIGINT;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    old_header := OLD.transaction_id;
    old_asset := OLD.asset_id;
  END IF;
  IF TG_OP = 'DELETE' THEN
    PERFORM id FROM public.asset_transactions WHERE id = old_header FOR UPDATE;
    PERFORM id FROM public.assets WHERE id = old_asset FOR UPDATE;
    RETURN OLD;
  END IF;
  -- Serialize item edits with parent status transitions, including drafts.
  PERFORM id FROM public.asset_transactions
    WHERE id IN (old_header, NEW.transaction_id) ORDER BY id FOR UPDATE;
  PERFORM id FROM public.assets
    WHERE id IN (old_asset, NEW.asset_id) ORDER BY id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.asset_transactions WHERE id = NEW.transaction_id AND status = 'PENDING')
  THEN
    IF current_setting('transaction_isolation') = 'repeatable read' THEN
      RAISE EXCEPTION 'PENDING reservations require READ COMMITTED or SERIALIZABLE with retry'
        USING ERRCODE = '0A000';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.asset_transaction_items i
      JOIN public.asset_transactions t ON t.id = i.transaction_id
      WHERE i.asset_id = NEW.asset_id AND i.transaction_id <> NEW.transaction_id
        AND (TG_OP = 'INSERT' OR i.id <> OLD.id) AND t.status = 'PENDING'
    ) THEN
    RAISE EXCEPTION 'Asset already has a PENDING transaction'
      USING ERRCODE = '23505', CONSTRAINT = 'asset_movement_pending_asset_key';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER asset_movement_pending_header
  AFTER UPDATE OF status ON public.asset_transactions
  FOR EACH ROW EXECUTE FUNCTION public.check_asset_movement_pending_header();
CREATE TRIGGER asset_movement_pending_item
  BEFORE INSERT OR UPDATE OR DELETE ON public.asset_transaction_items
  FOR EACH ROW EXECUTE FUNCTION public.check_asset_movement_pending_item();

-- Snapshot correctness, movement eligibility, unchanged management for a location
-- change, recovery-to-stock, authorization/substitution, and atomic asset/history
-- writes remain business validation, as in Sprint 3; no API implementation here.
COMMIT;
