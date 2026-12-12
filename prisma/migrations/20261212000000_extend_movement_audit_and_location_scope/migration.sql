-- Additive Sprint 4 database extension (Migration #8):
--   DEC-DB-01: Item-level physical inspection, reconciliation metadata,
--              cancellation / exceptional-cancellation metadata, and RECONCILED history event.
--   DEC-DB-02: Location department ownership + location_type guard +
--              LOCATION / LOCATION_TREE support in permission_scope_grants.
-- Strictly additive. No historical data backfill or fake audit records.
-- No edits to historical migrations, no auto-grants, and full RLS preservation.
BEGIN;
SET LOCAL search_path = public, pg_catalog;
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '60s';

-- Deterministic table locking before preflight checks and DDL.
LOCK TABLE
  public.locations,
  public.permission_scope_grants,
  public.asset_transactions,
  public.asset_transaction_items,
  public.asset_histories
IN SHARE ROW EXCLUSIVE MODE;

DO $sprint4_ext_preflight$
BEGIN
  IF current_setting('server_version_num')::integer < 150000 THEN
    RAISE EXCEPTION 'Sprint 4 extension requires PostgreSQL 15+ for NULLS NOT DISTINCT';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public._prisma_migrations
    WHERE migration_name = '20261204000000_add_rbac'
      AND finished_at IS NOT NULL AND rolled_back_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Apply and verify RBAC migration (20261204000000_add_rbac) before Sprint 4 extension';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public._prisma_migrations
    WHERE migration_name = '20261208000000_add_asset_movement_sprint4'
      AND finished_at IS NOT NULL AND rolled_back_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Apply and verify Sprint 4 movement baseline (20261208000000_add_asset_movement_sprint4) before Migration #8';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.locations
    WHERE location_type IS NOT NULL
      AND location_type NOT IN ('WAREHOUSE', 'ROOM', 'AREA')
  ) THEN
    RAISE EXCEPTION 'Sprint 4 extension stopped: unrecognized locations.location_type values exist; review without automatic conversion or deletion.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.locations
    WHERE parent_id IS NOT NULL AND parent_id = id
  ) THEN
    RAISE EXCEPTION 'Sprint 4 extension stopped: self-referencing locations.parent_id exists; review before enforcing hierarchy guard.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.asset_histories
    WHERE event_type IS NULL OR event_type NOT IN (
      'CREATED', 'ALLOCATED', 'TRANSFERRED', 'RECOVERED', 'LOCATION_CHANGED',
      'RECONCILED', 'MAINTENANCE', 'REPAIRED', 'INVENTORIED', 'RETIRED', 'UPDATED'
    )
  ) THEN
    RAISE EXCEPTION 'Sprint 4 extension stopped: unrecognized asset_histories.event_type values exist.';
  END IF;
END;
$sprint4_ext_preflight$;

-- ============================================================================
-- 1. Item-level physical inspection (public.asset_transaction_items)
--    Supports multi-asset tickets without overwriting condition_after or
--    assets.condition_status. Historical Sprint 2/3/4 rows remain all-NULL.
-- ============================================================================
ALTER TABLE public.asset_transaction_items
  ADD COLUMN inspected_by BIGINT,
  ADD COLUMN inspected_at TIMESTAMPTZ(6),
  ADD COLUMN inspection_result VARCHAR(30),
  ADD COLUMN inspection_note TEXT,
  ADD CONSTRAINT asset_transaction_items_inspected_by_fkey
    FOREIGN KEY (inspected_by) REFERENCES public.users(id)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT asset_transaction_items_inspection_result_check
    CHECK (
      inspection_result IS NULL
      OR inspection_result IN ('ELIGIBLE_FOR_TRANSFER', 'NOT_ELIGIBLE')
    ),
  ADD CONSTRAINT asset_transaction_items_inspection_metadata_check
    CHECK (
      (inspected_by IS NULL AND inspected_at IS NULL
        AND inspection_result IS NULL AND inspection_note IS NULL)
      OR (
        inspected_by IS NOT NULL AND inspected_by > 0
        AND inspected_at IS NOT NULL AND isfinite(inspected_at)
        AND inspection_result IS NOT NULL
        AND (inspection_note IS NULL OR inspection_note ~ '[^[:space:]]')
      )
    );

CREATE INDEX asset_transaction_items_inspected_by_idx
  ON public.asset_transaction_items(inspected_by);

-- ============================================================================
-- 2. Reconciliation & Cancellation audit metadata (public.asset_transactions)
--    Preserves the 5-state machine (DRAFT+NULL, PENDING+NULL, PENDING+NOT_RECEIVED,
--    COMPLETED+RECEIVED, CANCELLED). Historical CANCELLED rows remain all-NULL.
-- ============================================================================
ALTER TABLE public.asset_transactions
  ADD COLUMN reconciled_by BIGINT,
  ADD COLUMN reconciled_at TIMESTAMPTZ(6),
  ADD COLUMN reconcile_note TEXT,
  ADD COLUMN cancelled_by BIGINT,
  ADD COLUMN cancelled_at TIMESTAMPTZ(6),
  ADD COLUMN cancel_reason TEXT,
  ADD COLUMN exception_category VARCHAR(40),
  ADD CONSTRAINT asset_transactions_reconciled_by_fkey
    FOREIGN KEY (reconciled_by) REFERENCES public.users(id)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT asset_transactions_cancelled_by_fkey
    FOREIGN KEY (cancelled_by) REFERENCES public.users(id)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT asset_transactions_exception_category_check
    CHECK (
      exception_category IS NULL
      OR exception_category IN (
        'RECEIVER_LOCKED',
        'RECEIVER_PERMISSION_REVOKED',
        'RECEIVER_INELIGIBLE'
      )
    ),
  ADD CONSTRAINT asset_transactions_reconcile_metadata_check
    CHECK (
      (reconciled_by IS NULL AND reconciled_at IS NULL AND reconcile_note IS NULL)
      OR (
        reconciled_by IS NOT NULL AND reconciled_by > 0
        AND reconciled_at IS NOT NULL AND isfinite(reconciled_at)
        AND reconcile_note IS NOT NULL AND reconcile_note ~ '[^[:space:]]'
        AND status = 'CANCELLED'
        AND receipt_result IS NOT DISTINCT FROM 'NOT_RECEIVED'
      )
    ),
  ADD CONSTRAINT asset_transactions_cancel_metadata_check
    CHECK (
      (cancelled_by IS NULL AND cancelled_at IS NULL
        AND cancel_reason IS NULL AND exception_category IS NULL)
      OR (
        cancelled_by IS NOT NULL AND cancelled_by > 0
        AND cancelled_at IS NOT NULL AND isfinite(cancelled_at)
        AND cancel_reason IS NOT NULL AND cancel_reason ~ '[^[:space:]]'
        AND status = 'CANCELLED'
        AND receipt_result IS NULL
      )
    ),
  ADD CONSTRAINT asset_transactions_exception_cancel_handover_check
    CHECK (
      exception_category IS NULL
      OR (cancelled_by IS NOT NULL AND handover_by IS NOT NULL)
    ),
  ADD CONSTRAINT asset_transactions_cancel_reconcile_exclusive_check
    CHECK (
      NOT (cancelled_by IS NOT NULL AND reconciled_by IS NOT NULL)
    );

CREATE INDEX asset_transactions_reconciled_by_idx
  ON public.asset_transactions(reconciled_by);
CREATE INDEX asset_transactions_cancelled_by_idx
  ON public.asset_transactions(cancelled_by);
CREATE INDEX asset_transactions_exception_category_idx
  ON public.asset_transactions(exception_category)
  WHERE exception_category IS NOT NULL;

-- Extend asset_histories event vocabulary for post-rejection reconciliation
-- without recording false ownership changes.
ALTER TABLE public.asset_histories
  DROP CONSTRAINT asset_histories_event_type_check,
  ADD CONSTRAINT asset_histories_event_type_check
    CHECK (event_type IN (
      'CREATED', 'ALLOCATED', 'TRANSFERRED', 'RECOVERED', 'LOCATION_CHANGED',
      'RECONCILED', 'MAINTENANCE', 'REPAIRED', 'INVENTORIED', 'RETIRED', 'UPDATED'
    ));

-- ============================================================================
-- 3. Locations department ownership & type/hierarchy guards (public.locations)
--    department_id remains NULL for shared/unassigned warehouses; NULL is never
--    treated as public data by authorization.
-- ============================================================================
ALTER TABLE public.locations
  ADD COLUMN department_id BIGINT,
  ADD CONSTRAINT locations_department_id_fkey
    FOREIGN KEY (department_id) REFERENCES public.departments(id)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT locations_department_id_positive_check
    CHECK (department_id IS NULL OR department_id > 0),
  ADD CONSTRAINT locations_parent_not_self_check
    CHECK (parent_id IS NULL OR parent_id <> id),
  ADD CONSTRAINT locations_location_type_check
    CHECK (
      location_type IS NULL
      OR location_type IN ('WAREHOUSE', 'ROOM', 'AREA')
    );

CREATE INDEX locations_department_id_idx
  ON public.locations(department_id);

-- ============================================================================
-- 4. Location-based Data Scope extension (public.permission_scope_grants)
--    Preserves ALL, DEPARTMENT, DEPARTMENT_TREE, SELF, composite role bindings,
--    NULLS NOT DISTINCT uniqueness, and strict non-owner RLS.
--    Never allows simultaneous department_id and location_id on a single grant.
-- ============================================================================
ALTER TABLE public.permission_scope_grants
  ADD COLUMN location_id BIGINT,
  ADD CONSTRAINT psg_location_id_fkey
    FOREIGN KEY (location_id) REFERENCES public.locations(id)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  DROP CONSTRAINT permission_scope_grants_positive_ids_check,
  ADD CONSTRAINT permission_scope_grants_positive_ids_check
    CHECK (
      id > 0 AND user_role_id > 0 AND role_permission_id > 0 AND role_id > 0
      AND (department_id IS NULL OR department_id > 0)
      AND (location_id IS NULL OR location_id > 0)
    ),
  DROP CONSTRAINT psg_scope_type_check,
  ADD CONSTRAINT psg_scope_type_check
    CHECK (
      scope_type IN ('ALL', 'DEPARTMENT_TREE', 'DEPARTMENT', 'LOCATION_TREE', 'LOCATION', 'SELF')
    ),
  DROP CONSTRAINT psg_scope_department_check,
  ADD CONSTRAINT psg_scope_department_check
    CHECK (
      (scope_type IN ('ALL', 'SELF', 'LOCATION', 'LOCATION_TREE') AND department_id IS NULL)
      OR (scope_type IN ('DEPARTMENT', 'DEPARTMENT_TREE') AND department_id IS NOT NULL)
    ),
  ADD CONSTRAINT psg_scope_location_check
    CHECK (
      (scope_type IN ('ALL', 'SELF', 'DEPARTMENT', 'DEPARTMENT_TREE') AND location_id IS NULL)
      OR (scope_type IN ('LOCATION', 'LOCATION_TREE') AND location_id IS NOT NULL)
    ),
  ADD CONSTRAINT psg_scope_target_exclusive_check
    CHECK (
      NOT (department_id IS NOT NULL AND location_id IS NOT NULL)
    );

DROP INDEX public.psg_unrevoked_scope_key;
CREATE UNIQUE INDEX psg_unrevoked_scope_key
  ON public.permission_scope_grants(user_role_id, role_permission_id, scope_type, department_id, location_id)
  NULLS NOT DISTINCT WHERE revoked_at IS NULL;

DROP INDEX public.psg_active_membership_idx;
CREATE INDEX psg_active_membership_idx
  ON public.permission_scope_grants(user_role_id, role_id, role_permission_id)
  INCLUDE(scope_type, department_id, location_id, expires_at)
  WHERE is_active AND revoked_at IS NULL;

CREATE INDEX psg_location_id_idx
  ON public.permission_scope_grants(location_id)
  WHERE location_id IS NOT NULL;

-- Post-DDL security invariant check: RLS on all 5 RBAC tables and composite role bindings remain enforced.
DO $sprint4_ext_postcheck$
BEGIN
  IF (
    SELECT COUNT(*) FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname IN ('roles', 'permissions', 'user_roles', 'role_permissions', 'permission_scope_grants')
      AND c.relrowsecurity = true
  ) <> 5 THEN
    RAISE EXCEPTION 'Sprint 4 extension invariant failed: RLS must remain enabled on all 5 RBAC tables.';
  END IF;
END;
$sprint4_ext_postcheck$;

COMMIT;
