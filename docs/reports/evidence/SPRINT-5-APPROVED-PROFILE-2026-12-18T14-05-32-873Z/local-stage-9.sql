-- Approved target profile v1; deployment/recovery readiness must be verified separately.
-- Review artifact only. No password, business data, QR backfill or permission provisioning.
-- Stage 9; target binding 34a7e0cfc0a9dd935ff342b0d65b4d5a9320891024b76fecacf4c8cc0b5e2804; approval source SHA256 a2b282e38b127b55a1bd152e41ecffe40c20eb4d3452eb124203e3857fff6506.
-- Execution requires a separately verified endpoint and the matching session setting ips.qr_profile_target.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
DO $$ BEGIN
  IF current_database()<>'ips_qr_profile_1797602733469' OR session_user<>'qr_admin'
    OR current_setting('ips.qr_profile_target',true) IS DISTINCT FROM '34a7e0cfc0a9dd935ff342b0d65b4d5a9320891024b76fecacf4c8cc0b5e2804' THEN
    RAISE EXCEPTION 'Wrong profile target/session binding';
  END IF;
  IF (SELECT count(*) FROM public._prisma_migrations)<>9
    OR EXISTS (SELECT 1 FROM public._prisma_migrations WHERE finished_at IS NULL OR rolled_back_at IS NOT NULL)
    OR EXISTS (SELECT migration_name,checksum FROM public._prisma_migrations EXCEPT SELECT * FROM (VALUES
      ('20261119050000_init_assets','a8efefde5c3d8679c45cbd8994a9f4a077b8da40f1b9555572107b00a31b339e'),
      ('20261119060000_add_asset_profile_fr01','cd820dacfac0cb988969a45655e8c55473a9419c43ab17ab4519602571d4624c'),
      ('20261120000000_refine_asset_profile_constraints','064402ab11997cc8d406a7117bfd86b6deb9d50848176276c5f28f6921641dae'),
      ('20261120010000_link_users_supabase_auth','4e84001852c915b1b33238945fa6670ef23a3a889245945787ece26e785dae63'),
      ('20261202000000_add_asset_allocation_handover','9656863363559cda4955d76fa25ff470d79c33851d3482cafebbf9833d73dbed'),
      ('20261204000000_add_rbac','9c0053e39d88645fa6adcd99e2a7824aceaf2f23aaa19987d4e063ee647f94c4'),
      ('20261208000000_add_asset_movement_sprint4','32bb73e2e7782b2ced61a75cccb5c33bccafb5740f6ce31c7c181bb008c539e5'),
      ('20261212000000_extend_movement_audit_and_location_scope','f9928bff55df5c2118ea53e4ff7abd580880b29b8959637da6420146e47cc9a6'),
      ('20261216000000_add_asset_qr_codes','fa20ce658f2728dabbab8d6b3fad189ef709d91f7933c17c1df40cd13f64dbdf')
    ) AS expected(name,checksum)) THEN RAISE EXCEPTION 'Migration history/checksum mismatch'; END IF;
  IF to_regclass('public.asset_qr_codes') IS NULL THEN
    RAISE EXCEPTION 'Wrong QR schema stage';
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ips_migration_owner_v1') THEN
    CREATE ROLE "ips_migration_owner_v1" NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT;
  END IF;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ips_migration_owner_v1' AND
    (rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolreplication OR rolinherit<>false OR rolcanlogin))
    THEN RAISE EXCEPTION 'Unexpected attributes on dedicated identity'; END IF;
  IF EXISTS(SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member JOIN pg_roles parent ON parent.oid=m.roleid
    WHERE r.rolname='ips_migration_owner_v1' AND NOT (r.rolname='ips_migration_login_v1' AND parent.rolname='ips_migration_owner_v1' AND NOT m.admin_option))
    THEN RAISE EXCEPTION 'Unexpected identity membership'; END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ips_app_runtime_v1') THEN
    CREATE ROLE "ips_app_runtime_v1" NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT;
  END IF;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ips_app_runtime_v1' AND
    (rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolreplication OR rolinherit<>false))
    THEN RAISE EXCEPTION 'Unexpected attributes on dedicated identity'; END IF;
  IF EXISTS(SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member JOIN pg_roles parent ON parent.oid=m.roleid
    WHERE r.rolname='ips_app_runtime_v1' AND NOT (r.rolname='ips_migration_login_v1' AND parent.rolname='ips_migration_owner_v1' AND NOT m.admin_option))
    THEN RAISE EXCEPTION 'Unexpected identity membership'; END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ips_security_provisioner_v1') THEN
    CREATE ROLE "ips_security_provisioner_v1" NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT;
  END IF;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ips_security_provisioner_v1' AND
    (rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolreplication OR rolinherit<>false))
    THEN RAISE EXCEPTION 'Unexpected attributes on dedicated identity'; END IF;
  IF EXISTS(SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member JOIN pg_roles parent ON parent.oid=m.roleid
    WHERE r.rolname='ips_security_provisioner_v1' AND NOT (r.rolname='ips_migration_login_v1' AND parent.rolname='ips_migration_owner_v1' AND NOT m.admin_option))
    THEN RAISE EXCEPTION 'Unexpected identity membership'; END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ips_qr_backfill_v1') THEN
    CREATE ROLE "ips_qr_backfill_v1" NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT;
  END IF;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ips_qr_backfill_v1' AND
    (rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolreplication OR rolinherit<>false))
    THEN RAISE EXCEPTION 'Unexpected attributes on dedicated identity'; END IF;
  IF EXISTS(SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member JOIN pg_roles parent ON parent.oid=m.roleid
    WHERE r.rolname='ips_qr_backfill_v1' AND NOT (r.rolname='ips_migration_login_v1' AND parent.rolname='ips_migration_owner_v1' AND NOT m.admin_option))
    THEN RAISE EXCEPTION 'Unexpected identity membership'; END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ips_migration_login_v1') THEN
    CREATE ROLE "ips_migration_login_v1" NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT;
  END IF;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ips_migration_login_v1' AND
    (rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolreplication OR rolinherit<>true))
    THEN RAISE EXCEPTION 'Unexpected attributes on dedicated identity'; END IF;
  IF EXISTS(SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member JOIN pg_roles parent ON parent.oid=m.roleid
    WHERE r.rolname='ips_migration_login_v1' AND NOT (r.rolname='ips_migration_login_v1' AND parent.rolname='ips_migration_owner_v1' AND NOT m.admin_option))
    THEN RAISE EXCEPTION 'Unexpected identity membership'; END IF;
END $$;
GRANT "ips_migration_owner_v1" TO "ips_migration_login_v1";
REVOKE CREATE,TEMPORARY ON DATABASE "ips_qr_profile_1797602733469" FROM PUBLIC;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE,CREATE ON SCHEMA public TO "ips_migration_owner_v1";
GRANT USAGE ON SCHEMA public TO "ips_app_runtime_v1","ips_security_provisioner_v1","ips_qr_backfill_v1";
GRANT CONNECT ON DATABASE "ips_qr_profile_1797602733469" TO "ips_app_runtime_v1","ips_security_provisioner_v1","ips_qr_backfill_v1","ips_migration_login_v1";
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_class WHERE oid='public.asset_categories'::regclass AND relforcerowsecurity) THEN
    RAISE EXCEPTION 'Unexpected FORCE RLS; stop before security changes'; END IF;
  IF EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='asset_categories' AND policyname NOT IN ('ips_v1_runtime_read')) THEN
    RAISE EXCEPTION 'Unexpected existing policy; review before replacement'; END IF;
END $$;
ALTER TABLE public."asset_categories" OWNER TO "ips_migration_owner_v1";
ALTER TABLE public."asset_categories" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."asset_categories" FROM PUBLIC;
REVOKE ALL ON SEQUENCE public."asset_categories_id_seq" FROM PUBLIC;
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_categories'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM PUBLIC',cols,'asset_categories');
END $$;
REVOKE ALL ON TABLE public."asset_categories" FROM "anon";
REVOKE ALL ON SEQUENCE public."asset_categories_id_seq" FROM "anon";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_categories'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "anon"',cols,'asset_categories');
END $$;
REVOKE ALL ON TABLE public."asset_categories" FROM "authenticated";
REVOKE ALL ON SEQUENCE public."asset_categories_id_seq" FROM "authenticated";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_categories'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "authenticated"',cols,'asset_categories');
END $$;
REVOKE ALL ON TABLE public."asset_categories" FROM "ips_app_runtime_v1";
REVOKE ALL ON SEQUENCE public."asset_categories_id_seq" FROM "ips_app_runtime_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_categories'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_app_runtime_v1"',cols,'asset_categories');
END $$;
REVOKE ALL ON TABLE public."asset_categories" FROM "ips_security_provisioner_v1";
REVOKE ALL ON SEQUENCE public."asset_categories_id_seq" FROM "ips_security_provisioner_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_categories'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_security_provisioner_v1"',cols,'asset_categories');
END $$;
REVOKE ALL ON TABLE public."asset_categories" FROM "ips_qr_backfill_v1";
REVOKE ALL ON SEQUENCE public."asset_categories_id_seq" FROM "ips_qr_backfill_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_categories'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_qr_backfill_v1"',cols,'asset_categories');
END $$;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_class WHERE oid='public.asset_histories'::regclass AND relforcerowsecurity) THEN
    RAISE EXCEPTION 'Unexpected FORCE RLS; stop before security changes'; END IF;
  IF EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='asset_histories' AND policyname NOT IN ('ips_v1_runtime_read','ips_v1_runtime_insert')) THEN
    RAISE EXCEPTION 'Unexpected existing policy; review before replacement'; END IF;
END $$;
ALTER TABLE public."asset_histories" OWNER TO "ips_migration_owner_v1";
ALTER TABLE public."asset_histories" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."asset_histories" FROM PUBLIC;
REVOKE ALL ON SEQUENCE public."asset_histories_id_seq" FROM PUBLIC;
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_histories'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM PUBLIC',cols,'asset_histories');
END $$;
REVOKE ALL ON TABLE public."asset_histories" FROM "anon";
REVOKE ALL ON SEQUENCE public."asset_histories_id_seq" FROM "anon";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_histories'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "anon"',cols,'asset_histories');
END $$;
REVOKE ALL ON TABLE public."asset_histories" FROM "authenticated";
REVOKE ALL ON SEQUENCE public."asset_histories_id_seq" FROM "authenticated";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_histories'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "authenticated"',cols,'asset_histories');
END $$;
REVOKE ALL ON TABLE public."asset_histories" FROM "ips_app_runtime_v1";
REVOKE ALL ON SEQUENCE public."asset_histories_id_seq" FROM "ips_app_runtime_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_histories'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_app_runtime_v1"',cols,'asset_histories');
END $$;
REVOKE ALL ON TABLE public."asset_histories" FROM "ips_security_provisioner_v1";
REVOKE ALL ON SEQUENCE public."asset_histories_id_seq" FROM "ips_security_provisioner_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_histories'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_security_provisioner_v1"',cols,'asset_histories');
END $$;
REVOKE ALL ON TABLE public."asset_histories" FROM "ips_qr_backfill_v1";
REVOKE ALL ON SEQUENCE public."asset_histories_id_seq" FROM "ips_qr_backfill_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_histories'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_qr_backfill_v1"',cols,'asset_histories');
END $$;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_class WHERE oid='public.asset_models'::regclass AND relforcerowsecurity) THEN
    RAISE EXCEPTION 'Unexpected FORCE RLS; stop before security changes'; END IF;
  IF EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='asset_models' AND policyname NOT IN ('ips_v1_runtime_read')) THEN
    RAISE EXCEPTION 'Unexpected existing policy; review before replacement'; END IF;
END $$;
ALTER TABLE public."asset_models" OWNER TO "ips_migration_owner_v1";
ALTER TABLE public."asset_models" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."asset_models" FROM PUBLIC;
REVOKE ALL ON SEQUENCE public."asset_models_id_seq" FROM PUBLIC;
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_models'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM PUBLIC',cols,'asset_models');
END $$;
REVOKE ALL ON TABLE public."asset_models" FROM "anon";
REVOKE ALL ON SEQUENCE public."asset_models_id_seq" FROM "anon";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_models'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "anon"',cols,'asset_models');
END $$;
REVOKE ALL ON TABLE public."asset_models" FROM "authenticated";
REVOKE ALL ON SEQUENCE public."asset_models_id_seq" FROM "authenticated";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_models'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "authenticated"',cols,'asset_models');
END $$;
REVOKE ALL ON TABLE public."asset_models" FROM "ips_app_runtime_v1";
REVOKE ALL ON SEQUENCE public."asset_models_id_seq" FROM "ips_app_runtime_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_models'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_app_runtime_v1"',cols,'asset_models');
END $$;
REVOKE ALL ON TABLE public."asset_models" FROM "ips_security_provisioner_v1";
REVOKE ALL ON SEQUENCE public."asset_models_id_seq" FROM "ips_security_provisioner_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_models'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_security_provisioner_v1"',cols,'asset_models');
END $$;
REVOKE ALL ON TABLE public."asset_models" FROM "ips_qr_backfill_v1";
REVOKE ALL ON SEQUENCE public."asset_models_id_seq" FROM "ips_qr_backfill_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_models'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_qr_backfill_v1"',cols,'asset_models');
END $$;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_class WHERE oid='public.asset_qr_codes'::regclass AND relforcerowsecurity) THEN
    RAISE EXCEPTION 'Unexpected FORCE RLS; stop before security changes'; END IF;
  IF EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='asset_qr_codes' AND policyname NOT IN ('ips_v1_runtime_read','ips_v1_runtime_insert','ips_v1_backfill_read','ips_v1_backfill_insert')) THEN
    RAISE EXCEPTION 'Unexpected existing policy; review before replacement'; END IF;
END $$;
ALTER TABLE public."asset_qr_codes" OWNER TO "ips_migration_owner_v1";
ALTER TABLE public."asset_qr_codes" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."asset_qr_codes" FROM PUBLIC;
REVOKE ALL ON SEQUENCE public."asset_qr_codes_id_seq" FROM PUBLIC;
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_qr_codes'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM PUBLIC',cols,'asset_qr_codes');
END $$;
REVOKE ALL ON TABLE public."asset_qr_codes" FROM "anon";
REVOKE ALL ON SEQUENCE public."asset_qr_codes_id_seq" FROM "anon";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_qr_codes'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "anon"',cols,'asset_qr_codes');
END $$;
REVOKE ALL ON TABLE public."asset_qr_codes" FROM "authenticated";
REVOKE ALL ON SEQUENCE public."asset_qr_codes_id_seq" FROM "authenticated";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_qr_codes'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "authenticated"',cols,'asset_qr_codes');
END $$;
REVOKE ALL ON TABLE public."asset_qr_codes" FROM "ips_app_runtime_v1";
REVOKE ALL ON SEQUENCE public."asset_qr_codes_id_seq" FROM "ips_app_runtime_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_qr_codes'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_app_runtime_v1"',cols,'asset_qr_codes');
END $$;
REVOKE ALL ON TABLE public."asset_qr_codes" FROM "ips_security_provisioner_v1";
REVOKE ALL ON SEQUENCE public."asset_qr_codes_id_seq" FROM "ips_security_provisioner_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_qr_codes'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_security_provisioner_v1"',cols,'asset_qr_codes');
END $$;
REVOKE ALL ON TABLE public."asset_qr_codes" FROM "ips_qr_backfill_v1";
REVOKE ALL ON SEQUENCE public."asset_qr_codes_id_seq" FROM "ips_qr_backfill_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_qr_codes'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_qr_backfill_v1"',cols,'asset_qr_codes');
END $$;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_class WHERE oid='public.asset_spec_definitions'::regclass AND relforcerowsecurity) THEN
    RAISE EXCEPTION 'Unexpected FORCE RLS; stop before security changes'; END IF;
  IF EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='asset_spec_definitions' AND policyname NOT IN ('ips_v1_runtime_read')) THEN
    RAISE EXCEPTION 'Unexpected existing policy; review before replacement'; END IF;
END $$;
ALTER TABLE public."asset_spec_definitions" OWNER TO "ips_migration_owner_v1";
ALTER TABLE public."asset_spec_definitions" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."asset_spec_definitions" FROM PUBLIC;
REVOKE ALL ON SEQUENCE public."asset_spec_definitions_id_seq" FROM PUBLIC;
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_spec_definitions'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM PUBLIC',cols,'asset_spec_definitions');
END $$;
REVOKE ALL ON TABLE public."asset_spec_definitions" FROM "anon";
REVOKE ALL ON SEQUENCE public."asset_spec_definitions_id_seq" FROM "anon";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_spec_definitions'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "anon"',cols,'asset_spec_definitions');
END $$;
REVOKE ALL ON TABLE public."asset_spec_definitions" FROM "authenticated";
REVOKE ALL ON SEQUENCE public."asset_spec_definitions_id_seq" FROM "authenticated";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_spec_definitions'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "authenticated"',cols,'asset_spec_definitions');
END $$;
REVOKE ALL ON TABLE public."asset_spec_definitions" FROM "ips_app_runtime_v1";
REVOKE ALL ON SEQUENCE public."asset_spec_definitions_id_seq" FROM "ips_app_runtime_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_spec_definitions'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_app_runtime_v1"',cols,'asset_spec_definitions');
END $$;
REVOKE ALL ON TABLE public."asset_spec_definitions" FROM "ips_security_provisioner_v1";
REVOKE ALL ON SEQUENCE public."asset_spec_definitions_id_seq" FROM "ips_security_provisioner_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_spec_definitions'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_security_provisioner_v1"',cols,'asset_spec_definitions');
END $$;
REVOKE ALL ON TABLE public."asset_spec_definitions" FROM "ips_qr_backfill_v1";
REVOKE ALL ON SEQUENCE public."asset_spec_definitions_id_seq" FROM "ips_qr_backfill_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_spec_definitions'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_qr_backfill_v1"',cols,'asset_spec_definitions');
END $$;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_class WHERE oid='public.asset_specifications'::regclass AND relforcerowsecurity) THEN
    RAISE EXCEPTION 'Unexpected FORCE RLS; stop before security changes'; END IF;
  IF EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='asset_specifications' AND policyname NOT IN ('ips_v1_runtime_read','ips_v1_runtime_insert','ips_v1_runtime_update')) THEN
    RAISE EXCEPTION 'Unexpected existing policy; review before replacement'; END IF;
END $$;
ALTER TABLE public."asset_specifications" OWNER TO "ips_migration_owner_v1";
ALTER TABLE public."asset_specifications" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."asset_specifications" FROM PUBLIC;
REVOKE ALL ON SEQUENCE public."asset_specifications_id_seq" FROM PUBLIC;
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_specifications'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM PUBLIC',cols,'asset_specifications');
END $$;
REVOKE ALL ON TABLE public."asset_specifications" FROM "anon";
REVOKE ALL ON SEQUENCE public."asset_specifications_id_seq" FROM "anon";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_specifications'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "anon"',cols,'asset_specifications');
END $$;
REVOKE ALL ON TABLE public."asset_specifications" FROM "authenticated";
REVOKE ALL ON SEQUENCE public."asset_specifications_id_seq" FROM "authenticated";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_specifications'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "authenticated"',cols,'asset_specifications');
END $$;
REVOKE ALL ON TABLE public."asset_specifications" FROM "ips_app_runtime_v1";
REVOKE ALL ON SEQUENCE public."asset_specifications_id_seq" FROM "ips_app_runtime_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_specifications'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_app_runtime_v1"',cols,'asset_specifications');
END $$;
REVOKE ALL ON TABLE public."asset_specifications" FROM "ips_security_provisioner_v1";
REVOKE ALL ON SEQUENCE public."asset_specifications_id_seq" FROM "ips_security_provisioner_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_specifications'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_security_provisioner_v1"',cols,'asset_specifications');
END $$;
REVOKE ALL ON TABLE public."asset_specifications" FROM "ips_qr_backfill_v1";
REVOKE ALL ON SEQUENCE public."asset_specifications_id_seq" FROM "ips_qr_backfill_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_specifications'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_qr_backfill_v1"',cols,'asset_specifications');
END $$;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_class WHERE oid='public.asset_transaction_items'::regclass AND relforcerowsecurity) THEN
    RAISE EXCEPTION 'Unexpected FORCE RLS; stop before security changes'; END IF;
  IF EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='asset_transaction_items' AND policyname NOT IN ('ips_v1_runtime_read','ips_v1_runtime_insert','ips_v1_runtime_update')) THEN
    RAISE EXCEPTION 'Unexpected existing policy; review before replacement'; END IF;
END $$;
ALTER TABLE public."asset_transaction_items" OWNER TO "ips_migration_owner_v1";
ALTER TABLE public."asset_transaction_items" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."asset_transaction_items" FROM PUBLIC;
REVOKE ALL ON SEQUENCE public."asset_transaction_items_id_seq" FROM PUBLIC;
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_transaction_items'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM PUBLIC',cols,'asset_transaction_items');
END $$;
REVOKE ALL ON TABLE public."asset_transaction_items" FROM "anon";
REVOKE ALL ON SEQUENCE public."asset_transaction_items_id_seq" FROM "anon";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_transaction_items'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "anon"',cols,'asset_transaction_items');
END $$;
REVOKE ALL ON TABLE public."asset_transaction_items" FROM "authenticated";
REVOKE ALL ON SEQUENCE public."asset_transaction_items_id_seq" FROM "authenticated";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_transaction_items'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "authenticated"',cols,'asset_transaction_items');
END $$;
REVOKE ALL ON TABLE public."asset_transaction_items" FROM "ips_app_runtime_v1";
REVOKE ALL ON SEQUENCE public."asset_transaction_items_id_seq" FROM "ips_app_runtime_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_transaction_items'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_app_runtime_v1"',cols,'asset_transaction_items');
END $$;
REVOKE ALL ON TABLE public."asset_transaction_items" FROM "ips_security_provisioner_v1";
REVOKE ALL ON SEQUENCE public."asset_transaction_items_id_seq" FROM "ips_security_provisioner_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_transaction_items'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_security_provisioner_v1"',cols,'asset_transaction_items');
END $$;
REVOKE ALL ON TABLE public."asset_transaction_items" FROM "ips_qr_backfill_v1";
REVOKE ALL ON SEQUENCE public."asset_transaction_items_id_seq" FROM "ips_qr_backfill_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_transaction_items'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_qr_backfill_v1"',cols,'asset_transaction_items');
END $$;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_class WHERE oid='public.asset_transactions'::regclass AND relforcerowsecurity) THEN
    RAISE EXCEPTION 'Unexpected FORCE RLS; stop before security changes'; END IF;
  IF EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='asset_transactions' AND policyname NOT IN ('ips_v1_runtime_read','ips_v1_runtime_insert','ips_v1_runtime_update')) THEN
    RAISE EXCEPTION 'Unexpected existing policy; review before replacement'; END IF;
END $$;
ALTER TABLE public."asset_transactions" OWNER TO "ips_migration_owner_v1";
ALTER TABLE public."asset_transactions" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."asset_transactions" FROM PUBLIC;
REVOKE ALL ON SEQUENCE public."asset_transactions_id_seq" FROM PUBLIC;
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_transactions'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM PUBLIC',cols,'asset_transactions');
END $$;
REVOKE ALL ON TABLE public."asset_transactions" FROM "anon";
REVOKE ALL ON SEQUENCE public."asset_transactions_id_seq" FROM "anon";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_transactions'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "anon"',cols,'asset_transactions');
END $$;
REVOKE ALL ON TABLE public."asset_transactions" FROM "authenticated";
REVOKE ALL ON SEQUENCE public."asset_transactions_id_seq" FROM "authenticated";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_transactions'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "authenticated"',cols,'asset_transactions');
END $$;
REVOKE ALL ON TABLE public."asset_transactions" FROM "ips_app_runtime_v1";
REVOKE ALL ON SEQUENCE public."asset_transactions_id_seq" FROM "ips_app_runtime_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_transactions'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_app_runtime_v1"',cols,'asset_transactions');
END $$;
REVOKE ALL ON TABLE public."asset_transactions" FROM "ips_security_provisioner_v1";
REVOKE ALL ON SEQUENCE public."asset_transactions_id_seq" FROM "ips_security_provisioner_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_transactions'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_security_provisioner_v1"',cols,'asset_transactions');
END $$;
REVOKE ALL ON TABLE public."asset_transactions" FROM "ips_qr_backfill_v1";
REVOKE ALL ON SEQUENCE public."asset_transactions_id_seq" FROM "ips_qr_backfill_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.asset_transactions'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_qr_backfill_v1"',cols,'asset_transactions');
END $$;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_class WHERE oid='public.assets'::regclass AND relforcerowsecurity) THEN
    RAISE EXCEPTION 'Unexpected FORCE RLS; stop before security changes'; END IF;
  IF EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='assets' AND policyname NOT IN ('ips_v1_runtime_read','ips_v1_runtime_insert','ips_v1_runtime_update','ips_v1_backfill_read','ips_v1_backfill_lock')) THEN
    RAISE EXCEPTION 'Unexpected existing policy; review before replacement'; END IF;
END $$;
ALTER TABLE public."assets" OWNER TO "ips_migration_owner_v1";
ALTER TABLE public."assets" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."assets" FROM PUBLIC;
REVOKE ALL ON SEQUENCE public."assets_id_seq" FROM PUBLIC;
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.assets'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM PUBLIC',cols,'assets');
END $$;
REVOKE ALL ON TABLE public."assets" FROM "anon";
REVOKE ALL ON SEQUENCE public."assets_id_seq" FROM "anon";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.assets'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "anon"',cols,'assets');
END $$;
REVOKE ALL ON TABLE public."assets" FROM "authenticated";
REVOKE ALL ON SEQUENCE public."assets_id_seq" FROM "authenticated";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.assets'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "authenticated"',cols,'assets');
END $$;
REVOKE ALL ON TABLE public."assets" FROM "ips_app_runtime_v1";
REVOKE ALL ON SEQUENCE public."assets_id_seq" FROM "ips_app_runtime_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.assets'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_app_runtime_v1"',cols,'assets');
END $$;
REVOKE ALL ON TABLE public."assets" FROM "ips_security_provisioner_v1";
REVOKE ALL ON SEQUENCE public."assets_id_seq" FROM "ips_security_provisioner_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.assets'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_security_provisioner_v1"',cols,'assets');
END $$;
REVOKE ALL ON TABLE public."assets" FROM "ips_qr_backfill_v1";
REVOKE ALL ON SEQUENCE public."assets_id_seq" FROM "ips_qr_backfill_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.assets'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_qr_backfill_v1"',cols,'assets');
END $$;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_class WHERE oid='public.departments'::regclass AND relforcerowsecurity) THEN
    RAISE EXCEPTION 'Unexpected FORCE RLS; stop before security changes'; END IF;
  IF EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='departments' AND policyname NOT IN ('ips_v1_runtime_read','ips_v1_provision_read')) THEN
    RAISE EXCEPTION 'Unexpected existing policy; review before replacement'; END IF;
END $$;
ALTER TABLE public."departments" OWNER TO "ips_migration_owner_v1";
ALTER TABLE public."departments" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."departments" FROM PUBLIC;
REVOKE ALL ON SEQUENCE public."departments_id_seq" FROM PUBLIC;
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.departments'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM PUBLIC',cols,'departments');
END $$;
REVOKE ALL ON TABLE public."departments" FROM "anon";
REVOKE ALL ON SEQUENCE public."departments_id_seq" FROM "anon";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.departments'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "anon"',cols,'departments');
END $$;
REVOKE ALL ON TABLE public."departments" FROM "authenticated";
REVOKE ALL ON SEQUENCE public."departments_id_seq" FROM "authenticated";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.departments'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "authenticated"',cols,'departments');
END $$;
REVOKE ALL ON TABLE public."departments" FROM "ips_app_runtime_v1";
REVOKE ALL ON SEQUENCE public."departments_id_seq" FROM "ips_app_runtime_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.departments'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_app_runtime_v1"',cols,'departments');
END $$;
REVOKE ALL ON TABLE public."departments" FROM "ips_security_provisioner_v1";
REVOKE ALL ON SEQUENCE public."departments_id_seq" FROM "ips_security_provisioner_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.departments'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_security_provisioner_v1"',cols,'departments');
END $$;
REVOKE ALL ON TABLE public."departments" FROM "ips_qr_backfill_v1";
REVOKE ALL ON SEQUENCE public."departments_id_seq" FROM "ips_qr_backfill_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.departments'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_qr_backfill_v1"',cols,'departments');
END $$;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_class WHERE oid='public.locations'::regclass AND relforcerowsecurity) THEN
    RAISE EXCEPTION 'Unexpected FORCE RLS; stop before security changes'; END IF;
  IF EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='locations' AND policyname NOT IN ('ips_v1_runtime_read','ips_v1_provision_read')) THEN
    RAISE EXCEPTION 'Unexpected existing policy; review before replacement'; END IF;
END $$;
ALTER TABLE public."locations" OWNER TO "ips_migration_owner_v1";
ALTER TABLE public."locations" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."locations" FROM PUBLIC;
REVOKE ALL ON SEQUENCE public."locations_id_seq" FROM PUBLIC;
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.locations'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM PUBLIC',cols,'locations');
END $$;
REVOKE ALL ON TABLE public."locations" FROM "anon";
REVOKE ALL ON SEQUENCE public."locations_id_seq" FROM "anon";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.locations'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "anon"',cols,'locations');
END $$;
REVOKE ALL ON TABLE public."locations" FROM "authenticated";
REVOKE ALL ON SEQUENCE public."locations_id_seq" FROM "authenticated";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.locations'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "authenticated"',cols,'locations');
END $$;
REVOKE ALL ON TABLE public."locations" FROM "ips_app_runtime_v1";
REVOKE ALL ON SEQUENCE public."locations_id_seq" FROM "ips_app_runtime_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.locations'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_app_runtime_v1"',cols,'locations');
END $$;
REVOKE ALL ON TABLE public."locations" FROM "ips_security_provisioner_v1";
REVOKE ALL ON SEQUENCE public."locations_id_seq" FROM "ips_security_provisioner_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.locations'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_security_provisioner_v1"',cols,'locations');
END $$;
REVOKE ALL ON TABLE public."locations" FROM "ips_qr_backfill_v1";
REVOKE ALL ON SEQUENCE public."locations_id_seq" FROM "ips_qr_backfill_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.locations'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_qr_backfill_v1"',cols,'locations');
END $$;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_class WHERE oid='public.manufacturers'::regclass AND relforcerowsecurity) THEN
    RAISE EXCEPTION 'Unexpected FORCE RLS; stop before security changes'; END IF;
  IF EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='manufacturers' AND policyname NOT IN ('ips_v1_runtime_read')) THEN
    RAISE EXCEPTION 'Unexpected existing policy; review before replacement'; END IF;
END $$;
ALTER TABLE public."manufacturers" OWNER TO "ips_migration_owner_v1";
ALTER TABLE public."manufacturers" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."manufacturers" FROM PUBLIC;
REVOKE ALL ON SEQUENCE public."manufacturers_id_seq" FROM PUBLIC;
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.manufacturers'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM PUBLIC',cols,'manufacturers');
END $$;
REVOKE ALL ON TABLE public."manufacturers" FROM "anon";
REVOKE ALL ON SEQUENCE public."manufacturers_id_seq" FROM "anon";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.manufacturers'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "anon"',cols,'manufacturers');
END $$;
REVOKE ALL ON TABLE public."manufacturers" FROM "authenticated";
REVOKE ALL ON SEQUENCE public."manufacturers_id_seq" FROM "authenticated";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.manufacturers'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "authenticated"',cols,'manufacturers');
END $$;
REVOKE ALL ON TABLE public."manufacturers" FROM "ips_app_runtime_v1";
REVOKE ALL ON SEQUENCE public."manufacturers_id_seq" FROM "ips_app_runtime_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.manufacturers'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_app_runtime_v1"',cols,'manufacturers');
END $$;
REVOKE ALL ON TABLE public."manufacturers" FROM "ips_security_provisioner_v1";
REVOKE ALL ON SEQUENCE public."manufacturers_id_seq" FROM "ips_security_provisioner_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.manufacturers'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_security_provisioner_v1"',cols,'manufacturers');
END $$;
REVOKE ALL ON TABLE public."manufacturers" FROM "ips_qr_backfill_v1";
REVOKE ALL ON SEQUENCE public."manufacturers_id_seq" FROM "ips_qr_backfill_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.manufacturers'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_qr_backfill_v1"',cols,'manufacturers');
END $$;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_class WHERE oid='public.permission_scope_grants'::regclass AND relforcerowsecurity) THEN
    RAISE EXCEPTION 'Unexpected FORCE RLS; stop before security changes'; END IF;
  IF EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='permission_scope_grants' AND policyname NOT IN ('ips_v1_runtime_read','ips_v1_runtime_lock','ips_v1_provision_read','ips_v1_provision_insert')) THEN
    RAISE EXCEPTION 'Unexpected existing policy; review before replacement'; END IF;
END $$;
ALTER TABLE public."permission_scope_grants" OWNER TO "ips_migration_owner_v1";
ALTER TABLE public."permission_scope_grants" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."permission_scope_grants" FROM PUBLIC;
REVOKE ALL ON SEQUENCE public."permission_scope_grants_id_seq" FROM PUBLIC;
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.permission_scope_grants'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM PUBLIC',cols,'permission_scope_grants');
END $$;
REVOKE ALL ON TABLE public."permission_scope_grants" FROM "anon";
REVOKE ALL ON SEQUENCE public."permission_scope_grants_id_seq" FROM "anon";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.permission_scope_grants'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "anon"',cols,'permission_scope_grants');
END $$;
REVOKE ALL ON TABLE public."permission_scope_grants" FROM "authenticated";
REVOKE ALL ON SEQUENCE public."permission_scope_grants_id_seq" FROM "authenticated";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.permission_scope_grants'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "authenticated"',cols,'permission_scope_grants');
END $$;
REVOKE ALL ON TABLE public."permission_scope_grants" FROM "ips_app_runtime_v1";
REVOKE ALL ON SEQUENCE public."permission_scope_grants_id_seq" FROM "ips_app_runtime_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.permission_scope_grants'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_app_runtime_v1"',cols,'permission_scope_grants');
END $$;
REVOKE ALL ON TABLE public."permission_scope_grants" FROM "ips_security_provisioner_v1";
REVOKE ALL ON SEQUENCE public."permission_scope_grants_id_seq" FROM "ips_security_provisioner_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.permission_scope_grants'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_security_provisioner_v1"',cols,'permission_scope_grants');
END $$;
REVOKE ALL ON TABLE public."permission_scope_grants" FROM "ips_qr_backfill_v1";
REVOKE ALL ON SEQUENCE public."permission_scope_grants_id_seq" FROM "ips_qr_backfill_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.permission_scope_grants'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_qr_backfill_v1"',cols,'permission_scope_grants');
END $$;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_class WHERE oid='public.permissions'::regclass AND relforcerowsecurity) THEN
    RAISE EXCEPTION 'Unexpected FORCE RLS; stop before security changes'; END IF;
  IF EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='permissions' AND policyname NOT IN ('ips_v1_runtime_read','ips_v1_runtime_lock','ips_v1_provision_read','ips_v1_provision_insert')) THEN
    RAISE EXCEPTION 'Unexpected existing policy; review before replacement'; END IF;
END $$;
ALTER TABLE public."permissions" OWNER TO "ips_migration_owner_v1";
ALTER TABLE public."permissions" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."permissions" FROM PUBLIC;
REVOKE ALL ON SEQUENCE public."permissions_id_seq" FROM PUBLIC;
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.permissions'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM PUBLIC',cols,'permissions');
END $$;
REVOKE ALL ON TABLE public."permissions" FROM "anon";
REVOKE ALL ON SEQUENCE public."permissions_id_seq" FROM "anon";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.permissions'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "anon"',cols,'permissions');
END $$;
REVOKE ALL ON TABLE public."permissions" FROM "authenticated";
REVOKE ALL ON SEQUENCE public."permissions_id_seq" FROM "authenticated";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.permissions'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "authenticated"',cols,'permissions');
END $$;
REVOKE ALL ON TABLE public."permissions" FROM "ips_app_runtime_v1";
REVOKE ALL ON SEQUENCE public."permissions_id_seq" FROM "ips_app_runtime_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.permissions'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_app_runtime_v1"',cols,'permissions');
END $$;
REVOKE ALL ON TABLE public."permissions" FROM "ips_security_provisioner_v1";
REVOKE ALL ON SEQUENCE public."permissions_id_seq" FROM "ips_security_provisioner_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.permissions'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_security_provisioner_v1"',cols,'permissions');
END $$;
REVOKE ALL ON TABLE public."permissions" FROM "ips_qr_backfill_v1";
REVOKE ALL ON SEQUENCE public."permissions_id_seq" FROM "ips_qr_backfill_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.permissions'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_qr_backfill_v1"',cols,'permissions');
END $$;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_class WHERE oid='public.role_permissions'::regclass AND relforcerowsecurity) THEN
    RAISE EXCEPTION 'Unexpected FORCE RLS; stop before security changes'; END IF;
  IF EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='role_permissions' AND policyname NOT IN ('ips_v1_runtime_read','ips_v1_runtime_lock','ips_v1_provision_read','ips_v1_provision_insert')) THEN
    RAISE EXCEPTION 'Unexpected existing policy; review before replacement'; END IF;
END $$;
ALTER TABLE public."role_permissions" OWNER TO "ips_migration_owner_v1";
ALTER TABLE public."role_permissions" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."role_permissions" FROM PUBLIC;
REVOKE ALL ON SEQUENCE public."role_permissions_id_seq" FROM PUBLIC;
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.role_permissions'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM PUBLIC',cols,'role_permissions');
END $$;
REVOKE ALL ON TABLE public."role_permissions" FROM "anon";
REVOKE ALL ON SEQUENCE public."role_permissions_id_seq" FROM "anon";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.role_permissions'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "anon"',cols,'role_permissions');
END $$;
REVOKE ALL ON TABLE public."role_permissions" FROM "authenticated";
REVOKE ALL ON SEQUENCE public."role_permissions_id_seq" FROM "authenticated";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.role_permissions'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "authenticated"',cols,'role_permissions');
END $$;
REVOKE ALL ON TABLE public."role_permissions" FROM "ips_app_runtime_v1";
REVOKE ALL ON SEQUENCE public."role_permissions_id_seq" FROM "ips_app_runtime_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.role_permissions'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_app_runtime_v1"',cols,'role_permissions');
END $$;
REVOKE ALL ON TABLE public."role_permissions" FROM "ips_security_provisioner_v1";
REVOKE ALL ON SEQUENCE public."role_permissions_id_seq" FROM "ips_security_provisioner_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.role_permissions'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_security_provisioner_v1"',cols,'role_permissions');
END $$;
REVOKE ALL ON TABLE public."role_permissions" FROM "ips_qr_backfill_v1";
REVOKE ALL ON SEQUENCE public."role_permissions_id_seq" FROM "ips_qr_backfill_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.role_permissions'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_qr_backfill_v1"',cols,'role_permissions');
END $$;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_class WHERE oid='public.roles'::regclass AND relforcerowsecurity) THEN
    RAISE EXCEPTION 'Unexpected FORCE RLS; stop before security changes'; END IF;
  IF EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='roles' AND policyname NOT IN ('ips_v1_runtime_read','ips_v1_runtime_lock','ips_v1_provision_read','ips_v1_provision_insert')) THEN
    RAISE EXCEPTION 'Unexpected existing policy; review before replacement'; END IF;
END $$;
ALTER TABLE public."roles" OWNER TO "ips_migration_owner_v1";
ALTER TABLE public."roles" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."roles" FROM PUBLIC;
REVOKE ALL ON SEQUENCE public."roles_id_seq" FROM PUBLIC;
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.roles'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM PUBLIC',cols,'roles');
END $$;
REVOKE ALL ON TABLE public."roles" FROM "anon";
REVOKE ALL ON SEQUENCE public."roles_id_seq" FROM "anon";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.roles'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "anon"',cols,'roles');
END $$;
REVOKE ALL ON TABLE public."roles" FROM "authenticated";
REVOKE ALL ON SEQUENCE public."roles_id_seq" FROM "authenticated";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.roles'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "authenticated"',cols,'roles');
END $$;
REVOKE ALL ON TABLE public."roles" FROM "ips_app_runtime_v1";
REVOKE ALL ON SEQUENCE public."roles_id_seq" FROM "ips_app_runtime_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.roles'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_app_runtime_v1"',cols,'roles');
END $$;
REVOKE ALL ON TABLE public."roles" FROM "ips_security_provisioner_v1";
REVOKE ALL ON SEQUENCE public."roles_id_seq" FROM "ips_security_provisioner_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.roles'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_security_provisioner_v1"',cols,'roles');
END $$;
REVOKE ALL ON TABLE public."roles" FROM "ips_qr_backfill_v1";
REVOKE ALL ON SEQUENCE public."roles_id_seq" FROM "ips_qr_backfill_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.roles'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_qr_backfill_v1"',cols,'roles');
END $$;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_class WHERE oid='public.user_roles'::regclass AND relforcerowsecurity) THEN
    RAISE EXCEPTION 'Unexpected FORCE RLS; stop before security changes'; END IF;
  IF EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='user_roles' AND policyname NOT IN ('ips_v1_runtime_read','ips_v1_runtime_lock','ips_v1_provision_read','ips_v1_provision_insert')) THEN
    RAISE EXCEPTION 'Unexpected existing policy; review before replacement'; END IF;
END $$;
ALTER TABLE public."user_roles" OWNER TO "ips_migration_owner_v1";
ALTER TABLE public."user_roles" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."user_roles" FROM PUBLIC;
REVOKE ALL ON SEQUENCE public."user_roles_id_seq" FROM PUBLIC;
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.user_roles'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM PUBLIC',cols,'user_roles');
END $$;
REVOKE ALL ON TABLE public."user_roles" FROM "anon";
REVOKE ALL ON SEQUENCE public."user_roles_id_seq" FROM "anon";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.user_roles'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "anon"',cols,'user_roles');
END $$;
REVOKE ALL ON TABLE public."user_roles" FROM "authenticated";
REVOKE ALL ON SEQUENCE public."user_roles_id_seq" FROM "authenticated";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.user_roles'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "authenticated"',cols,'user_roles');
END $$;
REVOKE ALL ON TABLE public."user_roles" FROM "ips_app_runtime_v1";
REVOKE ALL ON SEQUENCE public."user_roles_id_seq" FROM "ips_app_runtime_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.user_roles'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_app_runtime_v1"',cols,'user_roles');
END $$;
REVOKE ALL ON TABLE public."user_roles" FROM "ips_security_provisioner_v1";
REVOKE ALL ON SEQUENCE public."user_roles_id_seq" FROM "ips_security_provisioner_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.user_roles'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_security_provisioner_v1"',cols,'user_roles');
END $$;
REVOKE ALL ON TABLE public."user_roles" FROM "ips_qr_backfill_v1";
REVOKE ALL ON SEQUENCE public."user_roles_id_seq" FROM "ips_qr_backfill_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.user_roles'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_qr_backfill_v1"',cols,'user_roles');
END $$;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_class WHERE oid='public.users'::regclass AND relforcerowsecurity) THEN
    RAISE EXCEPTION 'Unexpected FORCE RLS; stop before security changes'; END IF;
  IF EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='users' AND policyname NOT IN ('ips_v1_runtime_read','ips_v1_runtime_lock','ips_v1_provision_read','ips_v1_provision_identity')) THEN
    RAISE EXCEPTION 'Unexpected existing policy; review before replacement'; END IF;
END $$;
ALTER TABLE public."users" OWNER TO "ips_migration_owner_v1";
ALTER TABLE public."users" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."users" FROM PUBLIC;
REVOKE ALL ON SEQUENCE public."users_id_seq" FROM PUBLIC;
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.users'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM PUBLIC',cols,'users');
END $$;
REVOKE ALL ON TABLE public."users" FROM "anon";
REVOKE ALL ON SEQUENCE public."users_id_seq" FROM "anon";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.users'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "anon"',cols,'users');
END $$;
REVOKE ALL ON TABLE public."users" FROM "authenticated";
REVOKE ALL ON SEQUENCE public."users_id_seq" FROM "authenticated";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.users'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "authenticated"',cols,'users');
END $$;
REVOKE ALL ON TABLE public."users" FROM "ips_app_runtime_v1";
REVOKE ALL ON SEQUENCE public."users_id_seq" FROM "ips_app_runtime_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.users'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_app_runtime_v1"',cols,'users');
END $$;
REVOKE ALL ON TABLE public."users" FROM "ips_security_provisioner_v1";
REVOKE ALL ON SEQUENCE public."users_id_seq" FROM "ips_security_provisioner_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.users'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_security_provisioner_v1"',cols,'users');
END $$;
REVOKE ALL ON TABLE public."users" FROM "ips_qr_backfill_v1";
REVOKE ALL ON SEQUENCE public."users_id_seq" FROM "ips_qr_backfill_v1";
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid='public.users'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM "ips_qr_backfill_v1"',cols,'users');
END $$;
GRANT SELECT ON TABLE public."asset_categories" TO "ips_app_runtime_v1";
GRANT SELECT ON TABLE public."asset_histories" TO "ips_app_runtime_v1";
GRANT SELECT ON TABLE public."asset_models" TO "ips_app_runtime_v1";
GRANT SELECT ON TABLE public."asset_qr_codes" TO "ips_app_runtime_v1";
GRANT SELECT ON TABLE public."asset_spec_definitions" TO "ips_app_runtime_v1";
GRANT SELECT ON TABLE public."asset_specifications" TO "ips_app_runtime_v1";
GRANT SELECT ON TABLE public."asset_transaction_items" TO "ips_app_runtime_v1";
GRANT SELECT ON TABLE public."asset_transactions" TO "ips_app_runtime_v1";
GRANT SELECT ON TABLE public."assets" TO "ips_app_runtime_v1";
GRANT SELECT ON TABLE public."departments" TO "ips_app_runtime_v1";
GRANT SELECT ON TABLE public."locations" TO "ips_app_runtime_v1";
GRANT SELECT ON TABLE public."manufacturers" TO "ips_app_runtime_v1";
GRANT SELECT ON TABLE public."permission_scope_grants" TO "ips_app_runtime_v1";
GRANT SELECT ON TABLE public."permissions" TO "ips_app_runtime_v1";
GRANT SELECT ON TABLE public."role_permissions" TO "ips_app_runtime_v1";
GRANT SELECT ON TABLE public."roles" TO "ips_app_runtime_v1";
GRANT SELECT ON TABLE public."user_roles" TO "ips_app_runtime_v1";
GRANT SELECT ON TABLE public."users" TO "ips_app_runtime_v1";
GRANT INSERT ON TABLE public."assets" TO "ips_app_runtime_v1";
GRANT INSERT ON TABLE public."asset_specifications" TO "ips_app_runtime_v1";
GRANT INSERT ON TABLE public."asset_histories" TO "ips_app_runtime_v1";
GRANT INSERT ON TABLE public."asset_transactions" TO "ips_app_runtime_v1";
GRANT INSERT ON TABLE public."asset_transaction_items" TO "ips_app_runtime_v1";
GRANT INSERT ON TABLE public."asset_qr_codes" TO "ips_app_runtime_v1";
GRANT SELECT ON TABLE public."users" TO "ips_security_provisioner_v1";
GRANT SELECT ON TABLE public."departments" TO "ips_security_provisioner_v1";
GRANT SELECT ON TABLE public."locations" TO "ips_security_provisioner_v1";
GRANT SELECT ON TABLE public."roles" TO "ips_security_provisioner_v1";
GRANT SELECT ON TABLE public."permissions" TO "ips_security_provisioner_v1";
GRANT SELECT ON TABLE public."user_roles" TO "ips_security_provisioner_v1";
GRANT SELECT ON TABLE public."role_permissions" TO "ips_security_provisioner_v1";
GRANT SELECT ON TABLE public."permission_scope_grants" TO "ips_security_provisioner_v1";
GRANT INSERT ON TABLE public."roles" TO "ips_security_provisioner_v1";
GRANT INSERT ON TABLE public."permissions" TO "ips_security_provisioner_v1";
GRANT INSERT ON TABLE public."user_roles" TO "ips_security_provisioner_v1";
GRANT INSERT ON TABLE public."role_permissions" TO "ips_security_provisioner_v1";
GRANT INSERT ON TABLE public."permission_scope_grants" TO "ips_security_provisioner_v1";
GRANT SELECT ON TABLE public."assets" TO "ips_qr_backfill_v1";
GRANT SELECT ON TABLE public."asset_qr_codes" TO "ips_qr_backfill_v1";
GRANT INSERT ON TABLE public."asset_qr_codes" TO "ips_qr_backfill_v1";
GRANT UPDATE ("asset_name") ON TABLE public."assets" TO "ips_app_runtime_v1";
GRANT UPDATE ("serial_number") ON TABLE public."assets" TO "ips_app_runtime_v1";
GRANT UPDATE ("description") ON TABLE public."assets" TO "ips_app_runtime_v1";
GRANT UPDATE ("received_date") ON TABLE public."assets" TO "ips_app_runtime_v1";
GRANT UPDATE ("warranty_expiry_date") ON TABLE public."assets" TO "ips_app_runtime_v1";
GRANT UPDATE ("condition_status") ON TABLE public."assets" TO "ips_app_runtime_v1";
GRANT UPDATE ("lifecycle_status") ON TABLE public."assets" TO "ips_app_runtime_v1";
GRANT UPDATE ("department_id") ON TABLE public."assets" TO "ips_app_runtime_v1";
GRANT UPDATE ("location_id") ON TABLE public."assets" TO "ips_app_runtime_v1";
GRANT UPDATE ("custodian_id") ON TABLE public."assets" TO "ips_app_runtime_v1";
GRANT UPDATE ("updated_at") ON TABLE public."assets" TO "ips_app_runtime_v1";
GRANT UPDATE ("deleted_at") ON TABLE public."assets" TO "ips_app_runtime_v1";
GRANT UPDATE ("value_text") ON TABLE public."asset_specifications" TO "ips_app_runtime_v1";
GRANT UPDATE ("updated_at") ON TABLE public."asset_specifications" TO "ips_app_runtime_v1";
GRANT UPDATE ("status") ON TABLE public."asset_transactions" TO "ips_app_runtime_v1";
GRANT UPDATE ("reason") ON TABLE public."asset_transactions" TO "ips_app_runtime_v1";
GRANT UPDATE ("updated_at") ON TABLE public."asset_transactions" TO "ips_app_runtime_v1";
GRANT UPDATE ("completed_by") ON TABLE public."asset_transactions" TO "ips_app_runtime_v1";
GRANT UPDATE ("completed_at") ON TABLE public."asset_transactions" TO "ips_app_runtime_v1";
GRANT UPDATE ("received_by") ON TABLE public."asset_transactions" TO "ips_app_runtime_v1";
GRANT UPDATE ("received_at") ON TABLE public."asset_transactions" TO "ips_app_runtime_v1";
GRANT UPDATE ("handover_by") ON TABLE public."asset_transactions" TO "ips_app_runtime_v1";
GRANT UPDATE ("expected_receiver_id") ON TABLE public."asset_transactions" TO "ips_app_runtime_v1";
GRANT UPDATE ("expected_handover_at") ON TABLE public."asset_transactions" TO "ips_app_runtime_v1";
GRANT UPDATE ("allocation_type") ON TABLE public."asset_transactions" TO "ips_app_runtime_v1";
GRANT UPDATE ("receipt_result") ON TABLE public."asset_transactions" TO "ips_app_runtime_v1";
GRANT UPDATE ("receipt_note") ON TABLE public."asset_transactions" TO "ips_app_runtime_v1";
GRANT UPDATE ("responded_by") ON TABLE public."asset_transactions" TO "ips_app_runtime_v1";
GRANT UPDATE ("responded_at") ON TABLE public."asset_transactions" TO "ips_app_runtime_v1";
GRANT UPDATE ("reconciled_by") ON TABLE public."asset_transactions" TO "ips_app_runtime_v1";
GRANT UPDATE ("reconciled_at") ON TABLE public."asset_transactions" TO "ips_app_runtime_v1";
GRANT UPDATE ("reconcile_note") ON TABLE public."asset_transactions" TO "ips_app_runtime_v1";
GRANT UPDATE ("cancelled_by") ON TABLE public."asset_transactions" TO "ips_app_runtime_v1";
GRANT UPDATE ("cancelled_at") ON TABLE public."asset_transactions" TO "ips_app_runtime_v1";
GRANT UPDATE ("cancel_reason") ON TABLE public."asset_transactions" TO "ips_app_runtime_v1";
GRANT UPDATE ("exception_category") ON TABLE public."asset_transactions" TO "ips_app_runtime_v1";
GRANT UPDATE ("from_department_id") ON TABLE public."asset_transaction_items" TO "ips_app_runtime_v1";
GRANT UPDATE ("to_department_id") ON TABLE public."asset_transaction_items" TO "ips_app_runtime_v1";
GRANT UPDATE ("from_location_id") ON TABLE public."asset_transaction_items" TO "ips_app_runtime_v1";
GRANT UPDATE ("to_location_id") ON TABLE public."asset_transaction_items" TO "ips_app_runtime_v1";
GRANT UPDATE ("from_custodian_id") ON TABLE public."asset_transaction_items" TO "ips_app_runtime_v1";
GRANT UPDATE ("to_custodian_id") ON TABLE public."asset_transaction_items" TO "ips_app_runtime_v1";
GRANT UPDATE ("note") ON TABLE public."asset_transaction_items" TO "ips_app_runtime_v1";
GRANT UPDATE ("condition_after") ON TABLE public."asset_transaction_items" TO "ips_app_runtime_v1";
GRANT UPDATE ("inspected_by") ON TABLE public."asset_transaction_items" TO "ips_app_runtime_v1";
GRANT UPDATE ("inspected_at") ON TABLE public."asset_transaction_items" TO "ips_app_runtime_v1";
GRANT UPDATE ("inspection_result") ON TABLE public."asset_transaction_items" TO "ips_app_runtime_v1";
GRANT UPDATE ("inspection_note") ON TABLE public."asset_transaction_items" TO "ips_app_runtime_v1";
GRANT UPDATE ("id") ON TABLE public."users" TO "ips_app_runtime_v1";
GRANT UPDATE ("id") ON TABLE public."roles" TO "ips_app_runtime_v1";
GRANT UPDATE ("id") ON TABLE public."permissions" TO "ips_app_runtime_v1";
GRANT UPDATE ("id") ON TABLE public."user_roles" TO "ips_app_runtime_v1";
GRANT UPDATE ("id") ON TABLE public."role_permissions" TO "ips_app_runtime_v1";
GRANT UPDATE ("id") ON TABLE public."permission_scope_grants" TO "ips_app_runtime_v1";
GRANT UPDATE ("auth_user_id") ON TABLE public."users" TO "ips_security_provisioner_v1";
GRANT UPDATE ("updated_at") ON TABLE public."users" TO "ips_security_provisioner_v1";
GRANT UPDATE ("id") ON TABLE public."assets" TO "ips_qr_backfill_v1";
GRANT USAGE ON SEQUENCE public."assets_id_seq" TO "ips_app_runtime_v1";
GRANT USAGE ON SEQUENCE public."asset_specifications_id_seq" TO "ips_app_runtime_v1";
GRANT USAGE ON SEQUENCE public."asset_histories_id_seq" TO "ips_app_runtime_v1";
GRANT USAGE ON SEQUENCE public."asset_transactions_id_seq" TO "ips_app_runtime_v1";
GRANT USAGE ON SEQUENCE public."asset_transaction_items_id_seq" TO "ips_app_runtime_v1";
GRANT USAGE ON SEQUENCE public."asset_qr_codes_id_seq" TO "ips_app_runtime_v1";
GRANT USAGE ON SEQUENCE public."roles_id_seq" TO "ips_security_provisioner_v1";
GRANT USAGE ON SEQUENCE public."permissions_id_seq" TO "ips_security_provisioner_v1";
GRANT USAGE ON SEQUENCE public."user_roles_id_seq" TO "ips_security_provisioner_v1";
GRANT USAGE ON SEQUENCE public."role_permissions_id_seq" TO "ips_security_provisioner_v1";
GRANT USAGE ON SEQUENCE public."permission_scope_grants_id_seq" TO "ips_security_provisioner_v1";
GRANT USAGE ON SEQUENCE public."asset_qr_codes_id_seq" TO "ips_qr_backfill_v1";
DROP POLICY IF EXISTS "ips_v1_runtime_read" ON public."asset_categories";
CREATE POLICY "ips_v1_runtime_read" ON public."asset_categories" FOR SELECT TO "ips_app_runtime_v1" USING (true);
DROP POLICY IF EXISTS "ips_v1_runtime_read" ON public."asset_histories";
CREATE POLICY "ips_v1_runtime_read" ON public."asset_histories" FOR SELECT TO "ips_app_runtime_v1" USING (true);
DROP POLICY IF EXISTS "ips_v1_runtime_read" ON public."asset_models";
CREATE POLICY "ips_v1_runtime_read" ON public."asset_models" FOR SELECT TO "ips_app_runtime_v1" USING (true);
DROP POLICY IF EXISTS "ips_v1_runtime_read" ON public."asset_qr_codes";
CREATE POLICY "ips_v1_runtime_read" ON public."asset_qr_codes" FOR SELECT TO "ips_app_runtime_v1" USING (true);
DROP POLICY IF EXISTS "ips_v1_runtime_read" ON public."asset_spec_definitions";
CREATE POLICY "ips_v1_runtime_read" ON public."asset_spec_definitions" FOR SELECT TO "ips_app_runtime_v1" USING (true);
DROP POLICY IF EXISTS "ips_v1_runtime_read" ON public."asset_specifications";
CREATE POLICY "ips_v1_runtime_read" ON public."asset_specifications" FOR SELECT TO "ips_app_runtime_v1" USING (true);
DROP POLICY IF EXISTS "ips_v1_runtime_read" ON public."asset_transaction_items";
CREATE POLICY "ips_v1_runtime_read" ON public."asset_transaction_items" FOR SELECT TO "ips_app_runtime_v1" USING (true);
DROP POLICY IF EXISTS "ips_v1_runtime_read" ON public."asset_transactions";
CREATE POLICY "ips_v1_runtime_read" ON public."asset_transactions" FOR SELECT TO "ips_app_runtime_v1" USING (true);
DROP POLICY IF EXISTS "ips_v1_runtime_read" ON public."assets";
CREATE POLICY "ips_v1_runtime_read" ON public."assets" FOR SELECT TO "ips_app_runtime_v1" USING (true);
DROP POLICY IF EXISTS "ips_v1_runtime_read" ON public."departments";
CREATE POLICY "ips_v1_runtime_read" ON public."departments" FOR SELECT TO "ips_app_runtime_v1" USING (true);
DROP POLICY IF EXISTS "ips_v1_runtime_read" ON public."locations";
CREATE POLICY "ips_v1_runtime_read" ON public."locations" FOR SELECT TO "ips_app_runtime_v1" USING (true);
DROP POLICY IF EXISTS "ips_v1_runtime_read" ON public."manufacturers";
CREATE POLICY "ips_v1_runtime_read" ON public."manufacturers" FOR SELECT TO "ips_app_runtime_v1" USING (true);
DROP POLICY IF EXISTS "ips_v1_runtime_read" ON public."permission_scope_grants";
CREATE POLICY "ips_v1_runtime_read" ON public."permission_scope_grants" FOR SELECT TO "ips_app_runtime_v1" USING (true);
DROP POLICY IF EXISTS "ips_v1_runtime_read" ON public."permissions";
CREATE POLICY "ips_v1_runtime_read" ON public."permissions" FOR SELECT TO "ips_app_runtime_v1" USING (true);
DROP POLICY IF EXISTS "ips_v1_runtime_read" ON public."role_permissions";
CREATE POLICY "ips_v1_runtime_read" ON public."role_permissions" FOR SELECT TO "ips_app_runtime_v1" USING (true);
DROP POLICY IF EXISTS "ips_v1_runtime_read" ON public."roles";
CREATE POLICY "ips_v1_runtime_read" ON public."roles" FOR SELECT TO "ips_app_runtime_v1" USING (true);
DROP POLICY IF EXISTS "ips_v1_runtime_read" ON public."user_roles";
CREATE POLICY "ips_v1_runtime_read" ON public."user_roles" FOR SELECT TO "ips_app_runtime_v1" USING (true);
DROP POLICY IF EXISTS "ips_v1_runtime_read" ON public."users";
CREATE POLICY "ips_v1_runtime_read" ON public."users" FOR SELECT TO "ips_app_runtime_v1" USING (true);
DROP POLICY IF EXISTS "ips_v1_runtime_insert" ON public."assets";
CREATE POLICY "ips_v1_runtime_insert" ON public."assets" FOR INSERT TO "ips_app_runtime_v1" WITH CHECK (true);
DROP POLICY IF EXISTS "ips_v1_runtime_insert" ON public."asset_specifications";
CREATE POLICY "ips_v1_runtime_insert" ON public."asset_specifications" FOR INSERT TO "ips_app_runtime_v1" WITH CHECK (true);
DROP POLICY IF EXISTS "ips_v1_runtime_insert" ON public."asset_histories";
CREATE POLICY "ips_v1_runtime_insert" ON public."asset_histories" FOR INSERT TO "ips_app_runtime_v1" WITH CHECK (true);
DROP POLICY IF EXISTS "ips_v1_runtime_insert" ON public."asset_transactions";
CREATE POLICY "ips_v1_runtime_insert" ON public."asset_transactions" FOR INSERT TO "ips_app_runtime_v1" WITH CHECK (true);
DROP POLICY IF EXISTS "ips_v1_runtime_insert" ON public."asset_transaction_items";
CREATE POLICY "ips_v1_runtime_insert" ON public."asset_transaction_items" FOR INSERT TO "ips_app_runtime_v1" WITH CHECK (true);
DROP POLICY IF EXISTS "ips_v1_runtime_insert" ON public."asset_qr_codes";
CREATE POLICY "ips_v1_runtime_insert" ON public."asset_qr_codes" FOR INSERT TO "ips_app_runtime_v1" WITH CHECK (true);
DROP POLICY IF EXISTS "ips_v1_runtime_update" ON public."assets";
CREATE POLICY "ips_v1_runtime_update" ON public."assets" FOR UPDATE TO "ips_app_runtime_v1" USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "ips_v1_runtime_update" ON public."asset_specifications";
CREATE POLICY "ips_v1_runtime_update" ON public."asset_specifications" FOR UPDATE TO "ips_app_runtime_v1" USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "ips_v1_runtime_update" ON public."asset_transactions";
CREATE POLICY "ips_v1_runtime_update" ON public."asset_transactions" FOR UPDATE TO "ips_app_runtime_v1" USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "ips_v1_runtime_update" ON public."asset_transaction_items";
CREATE POLICY "ips_v1_runtime_update" ON public."asset_transaction_items" FOR UPDATE TO "ips_app_runtime_v1" USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "ips_v1_runtime_lock" ON public."users";
CREATE POLICY "ips_v1_runtime_lock" ON public."users" FOR UPDATE TO "ips_app_runtime_v1" USING (true) WITH CHECK (false);
DROP POLICY IF EXISTS "ips_v1_runtime_lock" ON public."roles";
CREATE POLICY "ips_v1_runtime_lock" ON public."roles" FOR UPDATE TO "ips_app_runtime_v1" USING (true) WITH CHECK (false);
DROP POLICY IF EXISTS "ips_v1_runtime_lock" ON public."permissions";
CREATE POLICY "ips_v1_runtime_lock" ON public."permissions" FOR UPDATE TO "ips_app_runtime_v1" USING (true) WITH CHECK (false);
DROP POLICY IF EXISTS "ips_v1_runtime_lock" ON public."user_roles";
CREATE POLICY "ips_v1_runtime_lock" ON public."user_roles" FOR UPDATE TO "ips_app_runtime_v1" USING (true) WITH CHECK (false);
DROP POLICY IF EXISTS "ips_v1_runtime_lock" ON public."role_permissions";
CREATE POLICY "ips_v1_runtime_lock" ON public."role_permissions" FOR UPDATE TO "ips_app_runtime_v1" USING (true) WITH CHECK (false);
DROP POLICY IF EXISTS "ips_v1_runtime_lock" ON public."permission_scope_grants";
CREATE POLICY "ips_v1_runtime_lock" ON public."permission_scope_grants" FOR UPDATE TO "ips_app_runtime_v1" USING (true) WITH CHECK (false);
DROP POLICY IF EXISTS "ips_v1_provision_read" ON public."users";
CREATE POLICY "ips_v1_provision_read" ON public."users" FOR SELECT TO "ips_security_provisioner_v1" USING (true);
DROP POLICY IF EXISTS "ips_v1_provision_read" ON public."departments";
CREATE POLICY "ips_v1_provision_read" ON public."departments" FOR SELECT TO "ips_security_provisioner_v1" USING (true);
DROP POLICY IF EXISTS "ips_v1_provision_read" ON public."locations";
CREATE POLICY "ips_v1_provision_read" ON public."locations" FOR SELECT TO "ips_security_provisioner_v1" USING (true);
DROP POLICY IF EXISTS "ips_v1_provision_read" ON public."roles";
CREATE POLICY "ips_v1_provision_read" ON public."roles" FOR SELECT TO "ips_security_provisioner_v1" USING (true);
DROP POLICY IF EXISTS "ips_v1_provision_read" ON public."permissions";
CREATE POLICY "ips_v1_provision_read" ON public."permissions" FOR SELECT TO "ips_security_provisioner_v1" USING (true);
DROP POLICY IF EXISTS "ips_v1_provision_read" ON public."user_roles";
CREATE POLICY "ips_v1_provision_read" ON public."user_roles" FOR SELECT TO "ips_security_provisioner_v1" USING (true);
DROP POLICY IF EXISTS "ips_v1_provision_read" ON public."role_permissions";
CREATE POLICY "ips_v1_provision_read" ON public."role_permissions" FOR SELECT TO "ips_security_provisioner_v1" USING (true);
DROP POLICY IF EXISTS "ips_v1_provision_read" ON public."permission_scope_grants";
CREATE POLICY "ips_v1_provision_read" ON public."permission_scope_grants" FOR SELECT TO "ips_security_provisioner_v1" USING (true);
DROP POLICY IF EXISTS "ips_v1_provision_insert" ON public."roles";
CREATE POLICY "ips_v1_provision_insert" ON public."roles" FOR INSERT TO "ips_security_provisioner_v1" WITH CHECK (true);
DROP POLICY IF EXISTS "ips_v1_provision_insert" ON public."permissions";
CREATE POLICY "ips_v1_provision_insert" ON public."permissions" FOR INSERT TO "ips_security_provisioner_v1" WITH CHECK (true);
DROP POLICY IF EXISTS "ips_v1_provision_insert" ON public."user_roles";
CREATE POLICY "ips_v1_provision_insert" ON public."user_roles" FOR INSERT TO "ips_security_provisioner_v1" WITH CHECK (true);
DROP POLICY IF EXISTS "ips_v1_provision_insert" ON public."role_permissions";
CREATE POLICY "ips_v1_provision_insert" ON public."role_permissions" FOR INSERT TO "ips_security_provisioner_v1" WITH CHECK (true);
DROP POLICY IF EXISTS "ips_v1_provision_insert" ON public."permission_scope_grants";
CREATE POLICY "ips_v1_provision_insert" ON public."permission_scope_grants" FOR INSERT TO "ips_security_provisioner_v1" WITH CHECK (true);
DROP POLICY IF EXISTS "ips_v1_provision_identity" ON public."users";
CREATE POLICY "ips_v1_provision_identity" ON public."users" FOR UPDATE TO "ips_security_provisioner_v1" USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "ips_v1_backfill_read" ON public."assets";
CREATE POLICY "ips_v1_backfill_read" ON public."assets" FOR SELECT TO "ips_qr_backfill_v1" USING (true);
DROP POLICY IF EXISTS "ips_v1_backfill_read" ON public."asset_qr_codes";
CREATE POLICY "ips_v1_backfill_read" ON public."asset_qr_codes" FOR SELECT TO "ips_qr_backfill_v1" USING (true);
DROP POLICY IF EXISTS "ips_v1_backfill_lock" ON public."assets";
CREATE POLICY "ips_v1_backfill_lock" ON public."assets" FOR UPDATE TO "ips_qr_backfill_v1" USING (true) WITH CHECK (false);
DROP POLICY IF EXISTS "ips_v1_backfill_insert" ON public."asset_qr_codes";
CREATE POLICY "ips_v1_backfill_insert" ON public."asset_qr_codes" FOR INSERT TO "ips_qr_backfill_v1" WITH CHECK (true);
DO $$ BEGIN IF EXISTS(SELECT 1 FROM pg_proc WHERE oid='public.check_asset_movement_pending_header()'::regprocedure AND prosecdef) THEN RAISE EXCEPTION 'Unexpected SECURITY DEFINER'; END IF; END $$;
ALTER FUNCTION public.check_asset_movement_pending_header() OWNER TO "ips_migration_owner_v1";
REVOKE ALL ON FUNCTION public.check_asset_movement_pending_header() FROM PUBLIC,"anon","authenticated","ips_app_runtime_v1","ips_security_provisioner_v1","ips_qr_backfill_v1";
DO $$ BEGIN IF EXISTS(SELECT 1 FROM pg_proc WHERE oid='public.check_asset_movement_pending_item()'::regprocedure AND prosecdef) THEN RAISE EXCEPTION 'Unexpected SECURITY DEFINER'; END IF; END $$;
ALTER FUNCTION public.check_asset_movement_pending_item() OWNER TO "ips_migration_owner_v1";
REVOKE ALL ON FUNCTION public.check_asset_movement_pending_item() FROM PUBLIC,"anon","authenticated","ips_app_runtime_v1","ips_security_provisioner_v1","ips_qr_backfill_v1";
DO $$ BEGIN IF EXISTS(SELECT 1 FROM pg_proc WHERE oid='public.insert_asset_qr_code(bigint,uuid)'::regprocedure AND prosecdef) THEN RAISE EXCEPTION 'Unexpected SECURITY DEFINER'; END IF; END $$;
ALTER FUNCTION public.insert_asset_qr_code(bigint,uuid) OWNER TO "ips_migration_owner_v1";
REVOKE ALL ON FUNCTION public.insert_asset_qr_code(bigint,uuid) FROM PUBLIC,"anon","authenticated","ips_app_runtime_v1","ips_security_provisioner_v1","ips_qr_backfill_v1";
DO $$ BEGIN IF EXISTS(SELECT 1 FROM pg_proc WHERE oid='public.protect_asset_qr_code()'::regprocedure AND prosecdef) THEN RAISE EXCEPTION 'Unexpected SECURITY DEFINER'; END IF; END $$;
ALTER FUNCTION public.protect_asset_qr_code() OWNER TO "ips_migration_owner_v1";
REVOKE ALL ON FUNCTION public.protect_asset_qr_code() FROM PUBLIC,"anon","authenticated","ips_app_runtime_v1","ips_security_provisioner_v1","ips_qr_backfill_v1";
GRANT EXECUTE ON FUNCTION public.insert_asset_qr_code(bigint,uuid) TO "ips_app_runtime_v1","ips_qr_backfill_v1";
GRANT SELECT,INSERT,UPDATE,DELETE ON public._prisma_migrations TO "ips_migration_owner_v1";
GRANT SELECT ON public._prisma_migrations TO "ips_qr_backfill_v1";
ALTER DEFAULT PRIVILEGES FOR ROLE "ips_migration_owner_v1" REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE "ips_migration_login_v1" REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
-- Other existing principals/default ACLs are not silently removed. Exact profile verification must pass before migration/cutover.
-- Identities are not activated here: credentials/LOGIN and service cutover require the reviewed deployment procedure.
COMMIT;
