-- PROPOSAL ONLY. Review before any deployment. This file deliberately refuses shared databases.
-- No password, LOGIN, user permission, scope ALL grant, migration or backfill is performed here.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
DO $$ BEGIN
  IF current_database() <> 'ips_sprint3_test' OR inet_server_addr() IS NULL
    OR inet_server_addr() <> '127.0.0.1'::inet OR inet_server_port() <> 54324 THEN
    RAISE EXCEPTION 'Local review database only; shared deployment requires separately approved SQL';
  END IF;
  IF to_regclass('public.asset_qr_codes') IS NULL THEN RAISE EXCEPTION 'Apply exact migrations 1-9 first'; END IF;
END $$;

DO $$ DECLARE role_name text; BEGIN
  FOREACH role_name IN ARRAY ARRAY['ips_migration_owner_v1','ips_migration_login_v1','ips_app_runtime_v1',
    'ips_security_provisioner_v1','ips_qr_backfill_v1'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname=role_name) THEN
      EXECUTE format('CREATE ROLE %I NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT',role_name);
    END IF;
    -- Existing roles are never silently sanitized; unexpected attributes or memberships stop review.
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=role_name AND
      (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)) THEN
      RAISE EXCEPTION 'Unexpected privileged role: %',role_name;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member JOIN pg_roles p ON p.oid=m.roleid
      WHERE r.rolname=role_name AND NOT (role_name='ips_migration_login_v1' AND p.rolname='ips_migration_owner_v1')) THEN
      RAISE EXCEPTION 'Unexpected inherited role: %',role_name;
    END IF;
  END LOOP;
END $$;
ALTER ROLE ips_migration_login_v1 INHERIT;
GRANT ips_migration_owner_v1 TO ips_migration_login_v1;

-- Database-wide PUBLIC grants affect other applications. This is intentionally LOCAL ONLY.
REVOKE CREATE, TEMPORARY ON DATABASE ips_sprint3_test FROM PUBLIC;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO ips_migration_owner_v1;
GRANT USAGE ON SCHEMA public TO ips_app_runtime_v1, ips_security_provisioner_v1, ips_qr_backfill_v1;
GRANT CONNECT ON DATABASE ips_sprint3_test TO ips_app_runtime_v1, ips_security_provisioner_v1,
  ips_qr_backfill_v1, ips_migration_login_v1;

DO $$ DECLARE table_name text; client_role text; column_list text; BEGIN
  FOREACH table_name IN ARRAY ARRAY['asset_categories','asset_histories','asset_models','asset_qr_codes',
    'asset_spec_definitions','asset_specifications','asset_transaction_items','asset_transactions','assets','departments',
    'locations','manufacturers','permission_scope_grants','permissions','role_permissions','roles','user_roles','users'] LOOP
    EXECUTE format('ALTER TABLE public.%I OWNER TO ips_migration_owner_v1',table_name);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',table_name);
    -- Do not downgrade FORCE RLS on an existing profile.
    IF EXISTS (SELECT 1 FROM pg_class WHERE oid=format('public.%I',table_name)::regclass AND relforcerowsecurity) THEN
      RAISE EXCEPTION 'Unexpected FORCE RLS; review before applying profile';
    END IF;
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC',table_name);
    EXECUTE format('REVOKE ALL ON SEQUENCE public.%I FROM PUBLIC',table_name||'_id_seq');
    SELECT string_agg(format('%I',attname),',') INTO column_list FROM pg_attribute
      WHERE attrelid=format('public.%I',table_name)::regclass AND attnum>0 AND NOT attisdropped;
    EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM PUBLIC',column_list,table_name);
    FOREACH client_role IN ARRAY ARRAY['anon','authenticated'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=client_role) THEN
        EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I',table_name,client_role);
        EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM %I',column_list,table_name,client_role);
        EXECUTE format('REVOKE ALL ON SEQUENCE public.%I FROM %I',table_name||'_id_seq',client_role);
      END IF;
    END LOOP;
    -- A fresh profile cannot inherit unrelated policies. Reapply only our own names.
    IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=table_name AND left(policyname,7)<>'ips_v1_') THEN
      RAISE EXCEPTION 'Unreviewed existing policy on %',table_name;
    END IF;
    EXECUTE format('DROP POLICY IF EXISTS ips_v1_runtime_read ON public.%I',table_name);
    EXECUTE format('CREATE POLICY ips_v1_runtime_read ON public.%I FOR SELECT TO ips_app_runtime_v1 USING (true)',table_name);
  END LOOP;
END $$;

GRANT SELECT ON public.asset_categories, public.asset_histories, public.asset_models, public.asset_qr_codes,
  public.asset_spec_definitions, public.asset_specifications, public.asset_transaction_items, public.asset_transactions,
  public.assets, public.departments, public.locations, public.manufacturers, public.permission_scope_grants,
  public.permissions, public.role_permissions, public.roles, public.user_roles, public.users TO ips_app_runtime_v1;
GRANT INSERT ON public.assets, public.asset_specifications, public.asset_histories, public.asset_transactions,
  public.asset_transaction_items, public.asset_qr_codes TO ips_app_runtime_v1;
GRANT UPDATE (asset_name,serial_number,description,received_date,warranty_expiry_date,condition_status,lifecycle_status,
  department_id,location_id,custodian_id,updated_at,deleted_at) ON public.assets TO ips_app_runtime_v1;
GRANT UPDATE (value_text,updated_at) ON public.asset_specifications TO ips_app_runtime_v1;
GRANT UPDATE (status,reason,updated_at,completed_by,completed_at,received_by,received_at,handover_by,expected_receiver_id,
  expected_handover_at,allocation_type,receipt_result,receipt_note,responded_by,responded_at,reconciled_by,reconciled_at,
  reconcile_note,cancelled_by,cancelled_at,cancel_reason,exception_category) ON public.asset_transactions TO ips_app_runtime_v1;
GRANT UPDATE (from_department_id,to_department_id,from_location_id,to_location_id,from_custodian_id,to_custodian_id,
  note,condition_after,inspected_by,inspected_at,inspection_result,inspection_note) ON public.asset_transaction_items TO ips_app_runtime_v1;
GRANT USAGE ON SEQUENCE public.assets_id_seq, public.asset_specifications_id_seq, public.asset_histories_id_seq,
  public.asset_transactions_id_seq, public.asset_transaction_items_id_seq, public.asset_qr_codes_id_seq TO ips_app_runtime_v1;

DO $$ DECLARE table_name text; BEGIN
  FOREACH table_name IN ARRAY ARRAY['assets','asset_specifications','asset_histories','asset_transactions','asset_transaction_items','asset_qr_codes'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS ips_v1_runtime_insert ON public.%I',table_name);
    EXECUTE format('CREATE POLICY ips_v1_runtime_insert ON public.%I FOR INSERT TO ips_app_runtime_v1 WITH CHECK (true)',table_name);
  END LOOP;
  FOREACH table_name IN ARRAY ARRAY['assets','asset_specifications','asset_transactions','asset_transaction_items'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS ips_v1_runtime_update ON public.%I',table_name);
    EXECUTE format('CREATE POLICY ips_v1_runtime_update ON public.%I FOR UPDATE TO ips_app_runtime_v1 USING (true) WITH CHECK (true)',table_name);
  END LOOP;
  -- PostgreSQL requires UPDATE privilege on >=1 column for SELECT FOR SHARE/UPDATE.
  -- Only id is grantable here; WITH CHECK(false) also rejects UPDATE id=id.
  FOREACH table_name IN ARRAY ARRAY['users','roles','permissions','user_roles','role_permissions','permission_scope_grants'] LOOP
    EXECUTE format('GRANT UPDATE (id) ON public.%I TO ips_app_runtime_v1',table_name);
    EXECUTE format('DROP POLICY IF EXISTS ips_v1_runtime_lock ON public.%I',table_name);
    EXECUTE format('CREATE POLICY ips_v1_runtime_lock ON public.%I FOR UPDATE TO ips_app_runtime_v1 USING (true) WITH CHECK (false)',table_name);
  END LOOP;
END $$;

-- Security provisioner: explicit plan only; no business asset writes or RBAC deletes.
GRANT SELECT ON public.users, public.departments, public.locations, public.roles, public.permissions,
  public.user_roles, public.role_permissions, public.permission_scope_grants TO ips_security_provisioner_v1;
GRANT UPDATE (auth_user_id,updated_at) ON public.users TO ips_security_provisioner_v1;
GRANT SELECT, INSERT ON public.roles, public.permissions, public.user_roles, public.role_permissions,
  public.permission_scope_grants TO ips_security_provisioner_v1;
-- Upserts in the current tool use update:{}; SELECT/INSERT suffices. Row lock needs UPDATE(id).
DO $$ DECLARE table_name text; BEGIN
  FOREACH table_name IN ARRAY ARRAY['users','departments','locations','roles','permissions','user_roles','role_permissions','permission_scope_grants'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS ips_v1_provision_read ON public.%I',table_name);
    EXECUTE format('CREATE POLICY ips_v1_provision_read ON public.%I FOR SELECT TO ips_security_provisioner_v1 USING (true)',table_name);
  END LOOP;
  FOREACH table_name IN ARRAY ARRAY['roles','permissions','user_roles','role_permissions','permission_scope_grants'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS ips_v1_provision_insert ON public.%I',table_name);
    EXECUTE format('CREATE POLICY ips_v1_provision_insert ON public.%I FOR INSERT TO ips_security_provisioner_v1 WITH CHECK (true)',table_name);
  END LOOP;
END $$;
DROP POLICY IF EXISTS ips_v1_provision_identity ON public.users;
CREATE POLICY ips_v1_provision_identity ON public.users FOR UPDATE TO ips_security_provisioner_v1 USING (true) WITH CHECK (true);
GRANT USAGE ON SEQUENCE public.roles_id_seq, public.permissions_id_seq, public.user_roles_id_seq,
  public.role_permissions_id_seq, public.permission_scope_grants_id_seq TO ips_security_provisioner_v1;

-- Backfill: no asset writes, UPDATE(id) only permits row locking; WITH CHECK(false) rejects writes.
GRANT SELECT ON public.assets, public.asset_qr_codes TO ips_qr_backfill_v1;
GRANT UPDATE (id) ON public.assets TO ips_qr_backfill_v1;
GRANT INSERT ON public.asset_qr_codes TO ips_qr_backfill_v1;
GRANT USAGE ON SEQUENCE public.asset_qr_codes_id_seq TO ips_qr_backfill_v1;
DROP POLICY IF EXISTS ips_v1_backfill_read ON public.assets;
CREATE POLICY ips_v1_backfill_read ON public.assets FOR SELECT TO ips_qr_backfill_v1 USING (true);
DROP POLICY IF EXISTS ips_v1_backfill_lock ON public.assets;
CREATE POLICY ips_v1_backfill_lock ON public.assets FOR UPDATE TO ips_qr_backfill_v1 USING (true) WITH CHECK (false);
DROP POLICY IF EXISTS ips_v1_backfill_read ON public.asset_qr_codes;
CREATE POLICY ips_v1_backfill_read ON public.asset_qr_codes FOR SELECT TO ips_qr_backfill_v1 USING (true);
DROP POLICY IF EXISTS ips_v1_backfill_insert ON public.asset_qr_codes;
CREATE POLICY ips_v1_backfill_insert ON public.asset_qr_codes FOR INSERT TO ips_qr_backfill_v1 WITH CHECK (true);

ALTER FUNCTION public.insert_asset_qr_code(bigint,uuid) OWNER TO ips_migration_owner_v1;
ALTER FUNCTION public.protect_asset_qr_code() OWNER TO ips_migration_owner_v1;
ALTER FUNCTION public.check_asset_movement_pending_header() OWNER TO ips_migration_owner_v1;
ALTER FUNCTION public.check_asset_movement_pending_item() OWNER TO ips_migration_owner_v1;
REVOKE ALL ON FUNCTION public.insert_asset_qr_code(bigint,uuid), public.protect_asset_qr_code(),
  public.check_asset_movement_pending_header(), public.check_asset_movement_pending_item() FROM PUBLIC;
DO $$ DECLARE role_name text; BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=role_name) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION public.insert_asset_qr_code(bigint,uuid), public.protect_asset_qr_code(), public.check_asset_movement_pending_header(), public.check_asset_movement_pending_item() FROM %I',role_name);
    END IF;
  END LOOP;
END $$;
GRANT EXECUTE ON FUNCTION public.insert_asset_qr_code(bigint,uuid) TO ips_app_runtime_v1, ips_qr_backfill_v1;
GRANT SELECT ON public._prisma_migrations TO ips_qr_backfill_v1;
GRANT SELECT, INSERT, UPDATE, DELETE ON public._prisma_migrations TO ips_migration_owner_v1;
ALTER DEFAULT PRIVILEGES FOR ROLE ips_migration_owner_v1 REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE ips_migration_login_v1 REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
-- No default privileges over all future tables/functions. Review a new manifest for schema additions.
COMMIT;
