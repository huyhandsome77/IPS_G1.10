-- PENDING PROVIDER IMPACT REVIEW. Not covered by target-profile approval alone.
-- Proposed withdrawal of service_role access to the 17 application tables only.
-- No auth/storage schema changes, role attribute changes, data changes or backfill.
-- Review existing integrations and backup/recovery before approving execution.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
DO $$ BEGIN IF current_database()<>'postgres' OR session_user<>'postgres'
    OR current_setting('ips.qr_profile_target',true) IS DISTINCT FROM 'e2c1c9eacd39100fe5680dbecf8a097cf6daa4f14e20d2e7ce3e68b3421e07d5' THEN
    RAISE EXCEPTION 'Wrong reviewed target/session binding'; END IF;
    IF (SELECT count(*) FROM public._prisma_migrations)<>8 OR to_regclass('public.asset_qr_codes') IS NOT NULL
      OR EXISTS(SELECT 1 FROM public._prisma_migrations WHERE finished_at IS NULL OR rolled_back_at IS NOT NULL)
      OR EXISTS(SELECT migration_name,checksum FROM public._prisma_migrations EXCEPT SELECT * FROM (VALUES
        ('20261119050000_init_assets','a8efefde5c3d8679c45cbd8994a9f4a077b8da40f1b9555572107b00a31b339e'),
        ('20261119060000_add_asset_profile_fr01','cd820dacfac0cb988969a45655e8c55473a9419c43ab17ab4519602571d4624c'),
        ('20261120000000_refine_asset_profile_constraints','064402ab11997cc8d406a7117bfd86b6deb9d50848176276c5f28f6921641dae'),
        ('20261120010000_link_users_supabase_auth','4e84001852c915b1b33238945fa6670ef23a3a889245945787ece26e785dae63'),
        ('20261202000000_add_asset_allocation_handover','9656863363559cda4955d76fa25ff470d79c33851d3482cafebbf9833d73dbed'),
        ('20261204000000_add_rbac','9c0053e39d88645fa6adcd99e2a7824aceaf2f23aaa19987d4e063ee647f94c4'),
        ('20261208000000_add_asset_movement_sprint4','32bb73e2e7782b2ced61a75cccb5c33bccafb5740f6ce31c7c181bb008c539e5'),
        ('20261212000000_extend_movement_audit_and_location_scope','f9928bff55df5c2118ea53e4ff7abd580880b29b8959637da6420146e47cc9a6')
      ) AS expected(name,checksum)) THEN RAISE EXCEPTION 'Wrong maintenance stage/history'; END IF;
  END $$;
REVOKE ALL ON TABLE public."asset_categories" FROM service_role;
REVOKE ALL ON SEQUENCE public."asset_categories_id_seq" FROM service_role;
DO $$ DECLARE cols text; BEGIN SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute
      WHERE attrelid='public.asset_categories'::regclass AND attnum>0 AND NOT attisdropped;
      EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM service_role',cols,'asset_categories'); END $$;
REVOKE ALL ON TABLE public."asset_histories" FROM service_role;
REVOKE ALL ON SEQUENCE public."asset_histories_id_seq" FROM service_role;
DO $$ DECLARE cols text; BEGIN SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute
      WHERE attrelid='public.asset_histories'::regclass AND attnum>0 AND NOT attisdropped;
      EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM service_role',cols,'asset_histories'); END $$;
REVOKE ALL ON TABLE public."asset_models" FROM service_role;
REVOKE ALL ON SEQUENCE public."asset_models_id_seq" FROM service_role;
DO $$ DECLARE cols text; BEGIN SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute
      WHERE attrelid='public.asset_models'::regclass AND attnum>0 AND NOT attisdropped;
      EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM service_role',cols,'asset_models'); END $$;
REVOKE ALL ON TABLE public."asset_spec_definitions" FROM service_role;
REVOKE ALL ON SEQUENCE public."asset_spec_definitions_id_seq" FROM service_role;
DO $$ DECLARE cols text; BEGIN SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute
      WHERE attrelid='public.asset_spec_definitions'::regclass AND attnum>0 AND NOT attisdropped;
      EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM service_role',cols,'asset_spec_definitions'); END $$;
REVOKE ALL ON TABLE public."asset_specifications" FROM service_role;
REVOKE ALL ON SEQUENCE public."asset_specifications_id_seq" FROM service_role;
DO $$ DECLARE cols text; BEGIN SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute
      WHERE attrelid='public.asset_specifications'::regclass AND attnum>0 AND NOT attisdropped;
      EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM service_role',cols,'asset_specifications'); END $$;
REVOKE ALL ON TABLE public."asset_transaction_items" FROM service_role;
REVOKE ALL ON SEQUENCE public."asset_transaction_items_id_seq" FROM service_role;
DO $$ DECLARE cols text; BEGIN SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute
      WHERE attrelid='public.asset_transaction_items'::regclass AND attnum>0 AND NOT attisdropped;
      EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM service_role',cols,'asset_transaction_items'); END $$;
REVOKE ALL ON TABLE public."asset_transactions" FROM service_role;
REVOKE ALL ON SEQUENCE public."asset_transactions_id_seq" FROM service_role;
DO $$ DECLARE cols text; BEGIN SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute
      WHERE attrelid='public.asset_transactions'::regclass AND attnum>0 AND NOT attisdropped;
      EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM service_role',cols,'asset_transactions'); END $$;
REVOKE ALL ON TABLE public."assets" FROM service_role;
REVOKE ALL ON SEQUENCE public."assets_id_seq" FROM service_role;
DO $$ DECLARE cols text; BEGIN SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute
      WHERE attrelid='public.assets'::regclass AND attnum>0 AND NOT attisdropped;
      EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM service_role',cols,'assets'); END $$;
REVOKE ALL ON TABLE public."departments" FROM service_role;
REVOKE ALL ON SEQUENCE public."departments_id_seq" FROM service_role;
DO $$ DECLARE cols text; BEGIN SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute
      WHERE attrelid='public.departments'::regclass AND attnum>0 AND NOT attisdropped;
      EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM service_role',cols,'departments'); END $$;
REVOKE ALL ON TABLE public."locations" FROM service_role;
REVOKE ALL ON SEQUENCE public."locations_id_seq" FROM service_role;
DO $$ DECLARE cols text; BEGIN SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute
      WHERE attrelid='public.locations'::regclass AND attnum>0 AND NOT attisdropped;
      EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM service_role',cols,'locations'); END $$;
REVOKE ALL ON TABLE public."manufacturers" FROM service_role;
REVOKE ALL ON SEQUENCE public."manufacturers_id_seq" FROM service_role;
DO $$ DECLARE cols text; BEGIN SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute
      WHERE attrelid='public.manufacturers'::regclass AND attnum>0 AND NOT attisdropped;
      EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM service_role',cols,'manufacturers'); END $$;
REVOKE ALL ON TABLE public."permission_scope_grants" FROM service_role;
REVOKE ALL ON SEQUENCE public."permission_scope_grants_id_seq" FROM service_role;
DO $$ DECLARE cols text; BEGIN SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute
      WHERE attrelid='public.permission_scope_grants'::regclass AND attnum>0 AND NOT attisdropped;
      EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM service_role',cols,'permission_scope_grants'); END $$;
REVOKE ALL ON TABLE public."permissions" FROM service_role;
REVOKE ALL ON SEQUENCE public."permissions_id_seq" FROM service_role;
DO $$ DECLARE cols text; BEGIN SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute
      WHERE attrelid='public.permissions'::regclass AND attnum>0 AND NOT attisdropped;
      EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM service_role',cols,'permissions'); END $$;
REVOKE ALL ON TABLE public."role_permissions" FROM service_role;
REVOKE ALL ON SEQUENCE public."role_permissions_id_seq" FROM service_role;
DO $$ DECLARE cols text; BEGIN SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute
      WHERE attrelid='public.role_permissions'::regclass AND attnum>0 AND NOT attisdropped;
      EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM service_role',cols,'role_permissions'); END $$;
REVOKE ALL ON TABLE public."roles" FROM service_role;
REVOKE ALL ON SEQUENCE public."roles_id_seq" FROM service_role;
DO $$ DECLARE cols text; BEGIN SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute
      WHERE attrelid='public.roles'::regclass AND attnum>0 AND NOT attisdropped;
      EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM service_role',cols,'roles'); END $$;
REVOKE ALL ON TABLE public."user_roles" FROM service_role;
REVOKE ALL ON SEQUENCE public."user_roles_id_seq" FROM service_role;
DO $$ DECLARE cols text; BEGIN SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute
      WHERE attrelid='public.user_roles'::regclass AND attnum>0 AND NOT attisdropped;
      EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM service_role',cols,'user_roles'); END $$;
REVOKE ALL ON TABLE public."users" FROM service_role;
REVOKE ALL ON SEQUENCE public."users_id_seq" FROM service_role;
DO $$ DECLARE cols text; BEGIN SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute
      WHERE attrelid='public.users'::regclass AND attnum>0 AND NOT attisdropped;
      EXECUTE format('REVOKE ALL (%s) ON TABLE public.%I FROM service_role',cols,'users'); END $$;
REVOKE ALL ON FUNCTION public.check_asset_movement_pending_header(),public.check_asset_movement_pending_item() FROM service_role;
COMMIT;
