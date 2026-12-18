-- LOCAL ONLY emergency access withdrawal rehearsal. Keeps all data/UUIDs, ownership and RLS.
-- Does not reinstall the former BYPASSRLS connection or automatically restore old grants.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
DO $$ BEGIN
  IF current_database()<>'ips_sprint3_test' OR inet_server_addr() IS NULL
    OR inet_server_addr()<>'127.0.0.1'::inet OR inet_server_port()<>54324 THEN
    RAISE EXCEPTION 'Local rollback rehearsal only';
  END IF;
END $$;
ALTER ROLE ips_app_runtime_v1 NOLOGIN;
ALTER ROLE ips_security_provisioner_v1 NOLOGIN;
ALTER ROLE ips_qr_backfill_v1 NOLOGIN;
SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname=current_database()
  AND usename IN ('ips_app_runtime_v1','ips_security_provisioner_v1','ips_qr_backfill_v1') AND pid<>pg_backend_pid();
DO $$ DECLARE table_name text; role_name text; column_list text; policy_row record; BEGIN
  FOREACH table_name IN ARRAY ARRAY['asset_categories','asset_histories','asset_models','asset_qr_codes',
    'asset_spec_definitions','asset_specifications','asset_transaction_items','asset_transactions','assets','departments',
    'locations','manufacturers','permission_scope_grants','permissions','role_permissions','roles','user_roles','users'] LOOP
    SELECT string_agg(format('%I',attname),',') INTO column_list FROM pg_attribute
      WHERE attrelid=format('public.%I',table_name)::regclass AND attnum>0 AND NOT attisdropped;
    FOREACH role_name IN ARRAY ARRAY['ips_app_runtime_v1','ips_security_provisioner_v1','ips_qr_backfill_v1'] LOOP
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I',table_name,role_name);
      EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM %I',column_list,table_name,role_name);
      EXECUTE format('REVOKE ALL ON SEQUENCE public.%I FROM %I',table_name||'_id_seq',role_name);
    END LOOP;
    FOR policy_row IN SELECT policyname FROM pg_policies WHERE schemaname='public' AND tablename=table_name AND left(policyname,7)='ips_v1_' LOOP
      EXECUTE format('DROP POLICY %I ON public.%I',policy_row.policyname,table_name);
    END LOOP;
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.insert_asset_qr_code(bigint,uuid) FROM ips_app_runtime_v1, ips_qr_backfill_v1;
REVOKE ALL ON public._prisma_migrations FROM ips_qr_backfill_v1;
REVOKE CONNECT ON DATABASE ips_sprint3_test FROM ips_app_runtime_v1, ips_security_provisioner_v1, ips_qr_backfill_v1;
REVOKE USAGE ON SCHEMA public FROM ips_app_runtime_v1, ips_security_provisioner_v1, ips_qr_backfill_v1;
-- PUBLIC CONNECT may exist, so NOLOGIN + session termination + ACL withdrawal are all required.
COMMIT;
