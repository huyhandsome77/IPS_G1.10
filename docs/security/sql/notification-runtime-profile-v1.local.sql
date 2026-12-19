-- LOCAL ONLY. N-07 approval excludes Supabase/shared deployment.
-- Extends the already verified stage #9 runtime profile; touches only notifications.
-- No LOGIN/password, role membership, business data or managed/default ACL changes.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
DO $$ BEGIN
  IF current_database()<>'ips_notification_review' OR session_user<>'notification_local_admin'
    OR host(inet_server_addr()) NOT IN ('127.0.0.1','::1') OR inet_server_addr() IS NULL
    OR inet_server_port()<>54325 THEN RAISE EXCEPTION 'Local profile target mismatch'; END IF;
  IF (SELECT count(*) FROM public._prisma_migrations)<>10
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
      ('20261216000000_add_asset_qr_codes','fa20ce658f2728dabbab8d6b3fad189ef709d91f7933c17c1df40cd13f64dbdf'),
      ('20261219080000_add_notifications','15d7b0f716063ffd92f080c8f37a8de87b5827f500c17cea24668733e133b045')
    ) AS expected(name,checksum)) THEN RAISE EXCEPTION 'Migration history/checksum mismatch'; END IF;
  IF EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname IN ('notifications','notifications_id_seq')
      AND pg_get_userbyid(c.relowner) NOT IN ('notification_local_admin','ips_migration_owner_v1')) THEN
    RAISE EXCEPTION 'Unexpected Notification owner'; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid='public.notifications'::regclass
    AND relrowsecurity AND NOT relforcerowsecurity) THEN RAISE EXCEPTION 'Notification RLS mismatch'; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ips_app_runtime_v1'
    AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolreplication AND NOT rolinherit)
    OR pg_has_role('ips_app_runtime_v1','ips_migration_owner_v1','MEMBER') THEN
    RAISE EXCEPTION 'Dedicated runtime identity is not safe'; END IF;
  IF EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault(CASE WHEN c.relkind='S' THEN 'S'::"char" ELSE 'r'::"char" END,c.relowner))) a
    WHERE n.nspname='public' AND c.relname IN ('notifications','notifications_id_seq') AND a.grantee<>c.relowner
      AND (a.grantee<>'ips_app_runtime_v1'::regrole OR a.is_grantable OR
        (c.relkind='S' AND a.privilege_type<>'USAGE') OR (c.relkind<>'S' AND a.privilege_type NOT IN ('SELECT','INSERT'))))
    OR EXISTS(SELECT 1 FROM pg_attribute a CROSS JOIN LATERAL aclexplode(a.attacl) g
      WHERE a.attrelid='public.notifications'::regclass AND g.grantee<>'ips_migration_owner_v1'::regrole
        AND (g.grantee<>'ips_app_runtime_v1'::regrole OR g.privilege_type<>'UPDATE' OR a.attname<>'read_at' OR g.is_grantable)) THEN
    RAISE EXCEPTION 'Unexpected Notification ACL; stop for review, do not revoke managed privileges'; END IF;
  IF EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='notifications'
    AND policyname NOT IN ('ips_notification_v1_runtime_read','ips_notification_v1_runtime_insert','ips_notification_v1_runtime_update')) THEN
    RAISE EXCEPTION 'Unreviewed Notification policy'; END IF;
  IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='notifications') NOT IN (0,3)
    OR EXISTS(SELECT policyname,cmd,roles::text,qual,with_check,permissive FROM pg_policies
      WHERE schemaname='public' AND tablename='notifications' EXCEPT SELECT * FROM (VALUES
      ('ips_notification_v1_runtime_read','SELECT','{ips_app_runtime_v1}','true',NULL::text,'PERMISSIVE'),
      ('ips_notification_v1_runtime_insert','INSERT','{ips_app_runtime_v1}',NULL::text,'true','PERMISSIVE'),
      ('ips_notification_v1_runtime_update','UPDATE','{ips_app_runtime_v1}','true','true','PERMISSIVE')
    ) AS expected(name,cmd,roles,qual,with_check,permissive)) THEN RAISE EXCEPTION 'Notification policy definition drift'; END IF;
END $$;
ALTER TABLE public.notifications OWNER TO "ips_migration_owner_v1";
GRANT SELECT,INSERT ON public.notifications TO "ips_app_runtime_v1";
GRANT UPDATE(read_at) ON public.notifications TO "ips_app_runtime_v1";
GRANT USAGE ON SEQUENCE public.notifications_id_seq TO "ips_app_runtime_v1";
DROP POLICY IF EXISTS "ips_notification_v1_runtime_read" ON public.notifications;
CREATE POLICY "ips_notification_v1_runtime_read" ON public.notifications FOR SELECT TO "ips_app_runtime_v1" USING (true);
DROP POLICY IF EXISTS "ips_notification_v1_runtime_insert" ON public.notifications;
CREATE POLICY "ips_notification_v1_runtime_insert" ON public.notifications FOR INSERT TO "ips_app_runtime_v1" WITH CHECK (true);
DROP POLICY IF EXISTS "ips_notification_v1_runtime_update" ON public.notifications;
CREATE POLICY "ips_notification_v1_runtime_update" ON public.notifications FOR UPDATE TO "ips_app_runtime_v1" USING (true) WITH CHECK (true);
COMMIT;
