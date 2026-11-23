-- Follow-up to 20261119060000_add_asset_profile_fr01. Not applied/tested here.
-- Required CHECKs and the Model partial index already exist in that migration.
-- Preserve them instead of introducing duplicate constraints or indexes.
BEGIN;
SET LOCAL search_path = public, pg_catalog;
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '60s';

-- Stabilize the data during preflight. Failure/missing FR-01 tables aborts the transaction.
LOCK TABLE public.users, public.assets, public.asset_models,
  public.asset_spec_definitions, public.asset_histories IN SHARE ROW EXCLUSIVE MODE;

DO $fr01_data_guard$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.assets
    WHERE lifecycle_status IS NULL
       OR lifecycle_status NOT IN ('IN_STOCK', 'IN_USE', 'RETIRED', 'LOST')
       OR condition_status IS NULL
       OR condition_status NOT IN ('GOOD', 'DEGRADED', 'BROKEN', 'UNKNOWN')
       OR (lifecycle_status = 'IN_USE' AND location_id IS NULL)
  ) THEN
    RAISE EXCEPTION 'FR-01 refinement stopped: existing Asset status/location data violates the required rules. Review data without automatic corrections.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.users GROUP BY LOWER(email) HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'FR-01 refinement stopped: duplicate case-insensitive user emails exist. No email values have been changed.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.asset_models
    WHERE model_code IS NOT NULL AND manufacturer_id IS NOT NULL
    GROUP BY manufacturer_id, model_code HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'FR-01 refinement stopped: duplicate manufacturer/model codes exist. No model data has been changed.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.asset_spec_definitions
    WHERE data_type IS NULL OR data_type NOT IN ('STRING', 'NUMBER', 'BOOLEAN', 'DATE')
  ) THEN
    RAISE EXCEPTION 'FR-01 refinement stopped: invalid specification data_type exists.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.asset_histories
    WHERE event_type IS NULL OR event_type NOT IN (
      'CREATED', 'ALLOCATED', 'TRANSFERRED', 'RECOVERED', 'MAINTENANCE',
      'REPAIRED', 'INVENTORIED', 'RETIRED', 'UPDATED'
    )
  ) THEN
    RAISE EXCEPTION 'FR-01 refinement stopped: invalid history event_type exists.';
  END IF;
END;
$fr01_data_guard$;

-- An unexpected index definition is schema drift: stop instead of silently replacing it.
DO $fr01_index_guard$
BEGIN
  IF to_regclass('public.uq_users_email_lower') IS NOT NULL THEN
    RAISE EXCEPTION 'FR-01 refinement stopped: uq_users_email_lower already exists. Reconcile the index baseline before proceeding.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_index i
    WHERE i.indexrelid = to_regclass('public.users_email_lower_key')
      AND i.indrelid = 'public.users'::regclass
      AND i.indisunique AND i.indisvalid AND i.indnkeyatts = 1 AND i.indnatts = 1
      AND i.indpred IS NULL
      AND regexp_replace(pg_get_expr(i.indexprs, i.indrelid), '[[:space:]()]|::text', '', 'g') = 'loweremail'
  ) THEN
    RAISE EXCEPTION 'FR-01 refinement stopped: the existing unique LOWER(email) index is missing or differs from the expected baseline.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_index i
    WHERE i.indexrelid = to_regclass('public.asset_models_manufacturer_model_code_key')
      AND i.indrelid = 'public.asset_models'::regclass
      AND i.indisunique AND i.indisvalid AND i.indnkeyatts = 2 AND i.indnatts = 2
      AND pg_get_indexdef(i.indexrelid, 1, true) = 'manufacturer_id'
      AND pg_get_indexdef(i.indexrelid, 2, true) = 'model_code'
      AND regexp_replace(pg_get_expr(i.indpred, i.indrelid), '[[:space:]()]', '', 'g') = 'model_codeISNOTNULL'
  ) THEN
    RAISE EXCEPTION 'FR-01 refinement stopped: the required partial Model unique index is missing or differs from the expected baseline.';
  END IF;
END;
$fr01_index_guard$;

-- Preserve and validate the existing definitions; no duplicate CHECK is added.
ALTER TABLE public.assets VALIDATE CONSTRAINT assets_lifecycle_status_check;
ALTER TABLE public.assets VALIDATE CONSTRAINT assets_condition_status_check;
ALTER TABLE public.assets VALIDATE CONSTRAINT assets_in_use_location_check;
ALTER TABLE public.asset_spec_definitions VALIDATE CONSTRAINT asset_spec_definitions_data_type_check;
ALTER TABLE public.asset_histories VALIDATE CONSTRAINT asset_histories_event_type_check;

-- Same unique expression index, canonical requested name. No rebuild or duplicate index.
-- Equivalent definition: CREATE UNIQUE INDEX uq_users_email_lower ON users (LOWER(email)).
ALTER INDEX public.users_email_lower_key RENAME TO uq_users_email_lower;

-- Serial uniqueness remains: init_assets defines it, satisfying the explicit
-- migration-history exception in the review request. Do not drop it implicitly.
COMMIT;
