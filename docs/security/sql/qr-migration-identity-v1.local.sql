-- LOCAL ONLY migration-identity bootstrap proposal. No passwords or LOGIN enabled.
-- Run before #9 for upgrade; before #1 on a freshly DBA-created test database.
BEGIN;
DO $$ BEGIN
  IF inet_server_addr() IS NULL OR inet_server_addr()<>'127.0.0.1'::inet OR inet_server_port()<>54324
    OR NOT (current_database()='ips_sprint3_test' OR current_database() ~ '^ips_qr_readiness_(fresh|upgrade)_[0-9]+$') THEN
    RAISE EXCEPTION 'Local migration identity rehearsal only';
  END IF;
  IF to_regclass('auth.users') IS NULL THEN RAISE EXCEPTION 'Auth schema must be prepared by DBA/provider'; END IF;
END $$;
DO $$ DECLARE role_name text; BEGIN
  FOREACH role_name IN ARRAY ARRAY['ips_migration_owner_v1','ips_migration_login_v1'] LOOP
    IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=role_name) THEN
      EXECUTE format('CREATE ROLE %I NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT',role_name);
    END IF;
    IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=role_name AND (rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolreplication)) THEN
      RAISE EXCEPTION 'Unexpected migration identity attributes';
    END IF;
  END LOOP;
END $$;
ALTER ROLE ips_migration_login_v1 INHERIT;
GRANT ips_migration_owner_v1 TO ips_migration_login_v1;
GRANT USAGE,CREATE ON SCHEMA public TO ips_migration_owner_v1;
DO $$ DECLARE table_name text; migration_count int; BEGIN
  IF to_regclass('public._prisma_migrations') IS NULL THEN
    -- Exact migration #1 executes CREATE SCHEMA IF NOT EXISTS and requires DB CREATE.
    -- DBA revokes this bootstrap-only privilege immediately after successful fresh deployment.
    EXECUTE format('GRANT CREATE ON DATABASE %I TO ips_migration_owner_v1',current_database());
    GRANT USAGE ON SCHEMA auth TO ips_migration_owner_v1;
    GRANT REFERENCES(id) ON auth.users TO ips_migration_owner_v1;
  ELSE
    SELECT count(*) INTO migration_count FROM public._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL;
    IF migration_count<>8 THEN RAISE EXCEPTION 'Expected completed #8 before migration identity handoff'; END IF;
    FOREACH table_name IN ARRAY ARRAY['asset_categories','asset_histories','asset_models','asset_spec_definitions',
      'asset_specifications','asset_transaction_items','asset_transactions','assets','departments','locations',
      'manufacturers','permission_scope_grants','permissions','role_permissions','roles','user_roles','users'] LOOP
      EXECUTE format('ALTER TABLE public.%I OWNER TO ips_migration_owner_v1',table_name);
    END LOOP;
    GRANT SELECT,INSERT,UPDATE,DELETE ON public._prisma_migrations TO ips_migration_owner_v1;
  END IF;
END $$;
-- New objects are owned by current_user (login role), even with inherited owner privileges.
-- Normalize ownership after #9 using qr-runtime-profile-v1.local.sql before application access.
-- New private owner identities must not inherit Supabase's broad client defaults.
ALTER DEFAULT PRIVILEGES FOR ROLE ips_migration_owner_v1 REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE ips_migration_login_v1 REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
COMMIT;
