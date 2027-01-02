-- Separate stage #17 ACL delta. Run only on a verified target as the table owner.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $repair_results_acl$
DECLARE runtime_oid OID;
BEGIN
  SELECT oid INTO runtime_oid FROM pg_roles
  WHERE rolname='ips_app_runtime_v1' AND rolcanlogin AND NOT rolbypassrls
    AND NOT rolsuper AND NOT rolinherit AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication;
  IF runtime_oid IS NULL OR EXISTS (
    SELECT 1 FROM pg_class c
    WHERE c.relnamespace='public'::regnamespace AND c.relkind IN ('r','p')
      AND pg_has_role(runtime_oid,c.relowner,'MEMBER')
  ) THEN RAISE EXCEPTION 'Expected a dedicated non-owner Repair runtime'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public._prisma_migrations WHERE migration_name='20270101080000_add_repair_results'
      AND finished_at IS NOT NULL AND rolled_back_at IS NULL
  ) THEN RAISE EXCEPTION 'Expected completed add_repair_results migration'; END IF;
  IF NOT has_table_privilege(runtime_oid,'public.repairs'::regclass,'SELECT')
    OR NOT has_column_privilege(runtime_oid,'public.repairs'::regclass,'status','UPDATE')
    OR NOT has_table_privilege(runtime_oid,'public.repair_observations'::regclass,'SELECT')
    OR EXISTS (
      SELECT 1 FROM pg_class c
      WHERE c.relnamespace='public'::regnamespace
        AND c.relname IN ('repairs','repair_results','repair_result_revisions','repair_revision_observations')
        AND (c.relowner<>current_user::regrole OR NOT c.relrowsecurity)
    ) THEN RAISE EXCEPTION 'Expected the owner, RLS and Repair Core privileges'; END IF;
END $repair_results_acl$;

GRANT UPDATE (closed_at) ON TABLE public.repairs TO ips_app_runtime_v1;
GRANT SELECT, INSERT (repair_id, asset_id, content, notes, has_repair_activity, functional_check_passed,
  assessment_mode, condition_before, condition_after, assessment_evidence, assessed_at,
  asset_version_before, asset_version_after, confirmed_by, confirmed_at)
  ON TABLE public.repair_results TO ips_app_runtime_v1;
GRANT SELECT, INSERT (result_id, repair_id, revision_no, outcome, created_by, created_at)
  ON TABLE public.repair_result_revisions TO ips_app_runtime_v1;
GRANT SELECT, INSERT (revision_id, observation_id, repair_id, disposition, evidence)
  ON TABLE public.repair_revision_observations TO ips_app_runtime_v1;
GRANT USAGE ON SEQUENCE public.repair_results_id_seq, public.repair_result_revisions_id_seq TO ips_app_runtime_v1;

CREATE POLICY ips_repair17_select ON public.repair_results FOR SELECT TO ips_app_runtime_v1 USING (true);
CREATE POLICY ips_repair17_insert ON public.repair_results FOR INSERT TO ips_app_runtime_v1 WITH CHECK (true);
CREATE POLICY ips_repair17_select ON public.repair_result_revisions FOR SELECT TO ips_app_runtime_v1 USING (true);
CREATE POLICY ips_repair17_insert ON public.repair_result_revisions FOR INSERT TO ips_app_runtime_v1 WITH CHECK (true);
CREATE POLICY ips_repair17_select ON public.repair_revision_observations FOR SELECT TO ips_app_runtime_v1 USING (true);
CREATE POLICY ips_repair17_insert ON public.repair_revision_observations FOR INSERT TO ips_app_runtime_v1 WITH CHECK (true);

COMMIT;
