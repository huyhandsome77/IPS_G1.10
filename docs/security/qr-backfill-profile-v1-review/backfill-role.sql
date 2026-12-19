-- PENDING APPROVAL: least-privilege QR backfill only, not runtime cutover.
-- This changes only grants for ips_qr_backfill_v1 and its five policies.
-- No owner/schema/migration changes, PUBLIC revokes, passwords or QR insertion.
-- Execute only after reviewing the profile, explicit operation exceptions and target.
-- Target binding: a075194919f6909a41847d27bf48e1abe4afd597079d96bc909ec937b7e53491; profile SHA256: a0439521cca1ef1972ab50e5a19a43434cd482d00f9ee81b9e441d095a1709cf.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
DO $$ BEGIN
  IF current_database()<>'postgres' OR session_user<>'postgres'
    OR current_setting('ips.qr_backfill_profile_target',true) IS DISTINCT FROM 'a075194919f6909a41847d27bf48e1abe4afd597079d96bc909ec937b7e53491' THEN
    RAISE EXCEPTION 'Wrong backfill target/session binding';
  END IF;
  IF (SELECT count(*) FROM public._prisma_migrations)<>9
    OR EXISTS(SELECT 1 FROM public._prisma_migrations WHERE finished_at IS NULL OR rolled_back_at IS NOT NULL)
    OR EXISTS(SELECT migration_name,checksum FROM public._prisma_migrations EXCEPT SELECT * FROM (VALUES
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
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ips_qr_backfill_v1' AND NOT (rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolreplication OR rolinherit)) THEN
    RAISE EXCEPTION 'Dedicated backfill role missing or unsafe'; END IF;
  IF EXISTS(SELECT 1 FROM pg_auth_members m JOIN pg_roles parent ON parent.oid=m.roleid JOIN pg_roles member ON member.oid=m.member
    WHERE member.rolname='ips_qr_backfill_v1' OR (parent.rolname='ips_qr_backfill_v1' AND member.rolname<>'postgres')) THEN
    RAISE EXCEPTION 'Unexpected backfill role membership'; END IF;
  IF (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'
      AND c.relname IN ('assets','asset_qr_codes','_prisma_migrations') AND c.relrowsecurity AND NOT c.relforcerowsecurity)<>3 THEN
    RAISE EXCEPTION 'Expected existing RLS configuration on assets, QR and history'; END IF;
  IF EXISTS(SELECT 1 FROM pg_proc WHERE oid IN ('public.insert_asset_qr_code(bigint,uuid)'::regprocedure,'public.protect_asset_qr_code()'::regprocedure) AND prosecdef) THEN
    RAISE EXCEPTION 'Unexpected SECURITY DEFINER QR helper'; END IF;
END $$;
GRANT CONNECT ON DATABASE "postgres" TO "ips_qr_backfill_v1";
GRANT USAGE ON SCHEMA public TO "ips_qr_backfill_v1";
GRANT SELECT ON TABLE public._prisma_migrations,public.assets,public.asset_qr_codes TO "ips_qr_backfill_v1";
GRANT UPDATE (id) ON TABLE public.assets TO "ips_qr_backfill_v1";
GRANT INSERT ON TABLE public.asset_qr_codes TO "ips_qr_backfill_v1";
GRANT USAGE ON SEQUENCE public.asset_qr_codes_id_seq TO "ips_qr_backfill_v1";
GRANT EXECUTE ON FUNCTION public.insert_asset_qr_code(bigint,uuid) TO "ips_qr_backfill_v1";
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='assets' AND policyname='ips_v1_backfill_read') THEN
    IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='assets' AND policyname='ips_v1_backfill_read'
      AND permissive='PERMISSIVE' AND roles::text='{ips_qr_backfill_v1}' AND cmd='SELECT'
      AND qual IS NOT DISTINCT FROM 'true' AND with_check IS NOT DISTINCT FROM NULL) THEN
      RAISE EXCEPTION 'Existing backfill policy differs; review instead of replacing it'; END IF;
  ELSE
    CREATE POLICY "ips_v1_backfill_read" ON public."assets" FOR SELECT TO "ips_qr_backfill_v1" USING (true);
  END IF;
END $$;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='assets' AND policyname='ips_v1_backfill_lock') THEN
    IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='assets' AND policyname='ips_v1_backfill_lock'
      AND permissive='PERMISSIVE' AND roles::text='{ips_qr_backfill_v1}' AND cmd='UPDATE'
      AND qual IS NOT DISTINCT FROM 'true' AND with_check IS NOT DISTINCT FROM 'false') THEN
      RAISE EXCEPTION 'Existing backfill policy differs; review instead of replacing it'; END IF;
  ELSE
    CREATE POLICY "ips_v1_backfill_lock" ON public."assets" FOR UPDATE TO "ips_qr_backfill_v1" USING (true) WITH CHECK (false);
  END IF;
END $$;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='asset_qr_codes' AND policyname='ips_v1_backfill_read') THEN
    IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='asset_qr_codes' AND policyname='ips_v1_backfill_read'
      AND permissive='PERMISSIVE' AND roles::text='{ips_qr_backfill_v1}' AND cmd='SELECT'
      AND qual IS NOT DISTINCT FROM 'true' AND with_check IS NOT DISTINCT FROM NULL) THEN
      RAISE EXCEPTION 'Existing backfill policy differs; review instead of replacing it'; END IF;
  ELSE
    CREATE POLICY "ips_v1_backfill_read" ON public."asset_qr_codes" FOR SELECT TO "ips_qr_backfill_v1" USING (true);
  END IF;
END $$;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='asset_qr_codes' AND policyname='ips_v1_backfill_insert') THEN
    IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='asset_qr_codes' AND policyname='ips_v1_backfill_insert'
      AND permissive='PERMISSIVE' AND roles::text='{ips_qr_backfill_v1}' AND cmd='INSERT'
      AND qual IS NOT DISTINCT FROM NULL AND with_check IS NOT DISTINCT FROM 'true') THEN
      RAISE EXCEPTION 'Existing backfill policy differs; review instead of replacing it'; END IF;
  ELSE
    CREATE POLICY "ips_v1_backfill_insert" ON public."asset_qr_codes" FOR INSERT TO "ips_qr_backfill_v1" WITH CHECK (true);
  END IF;
END $$;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='_prisma_migrations' AND policyname='ips_v1_backfill_history_read') THEN
    IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='_prisma_migrations' AND policyname='ips_v1_backfill_history_read'
      AND permissive='PERMISSIVE' AND roles::text='{ips_qr_backfill_v1}' AND cmd='SELECT'
      AND qual IS NOT DISTINCT FROM 'true' AND with_check IS NOT DISTINCT FROM NULL) THEN
      RAISE EXCEPTION 'Existing backfill policy differs; review instead of replacing it'; END IF;
  ELSE
    CREATE POLICY "ips_v1_backfill_history_read" ON public."_prisma_migrations" FOR SELECT TO "ips_qr_backfill_v1" USING (true);
  END IF;
END $$;
-- Read-only verification as the dedicated role must pass before dry-run/apply.
COMMIT;
