// Render-only local review SQL. No connection, role activation or business DML.
import { readFileSync, writeFileSync, realpathSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { fail } from '../prisma/maintenance-deployment-safety.mjs';
import { loadResumeMigrationPlan, resumeProfile, inspectResumeHistory } from '../prisma/maintenance-resume-deployment-safety.mjs';
import { resolveResumeLocalTarget, assertResumeLocalConnection, assertResumeRuntime } from './verify-maintenance-resume-local.mjs';
const literal = v => `'${String(v).replaceAll("'", "''")}'`;
export function renderResumeRuntimeProfile({ database, port, dataDirectory, adminRole, root = process.cwd() }) {
  if (!/^ips_maintenance_resume_[a-z0-9_]+$/.test(database) || port !== 54329 || adminRole !== 'maintenance_local_admin' || !dataDirectory)
    fail('LOCAL_TARGET_REQUIRED', 'Exact disposable Resume target required.');
  const directory = realpathSync(dataDirectory);
  let marker;
  try { marker = JSON.parse(readFileSync(join(directory, 'resume-review-owned.json'), 'utf8')); }
  catch { fail('LOCAL_TARGET_REQUIRED', 'Owned resource marker required.'); }
  if (marker.database !== database || marker.directory !== directory || marker.port !== port || !/^\d+$/.test(marker.systemIdentifier))
    fail('LOCAL_TARGET_REQUIRED', 'Owned resource binding differs.');
  const plan = loadResumeMigrationPlan(root), spec = resumeProfile();
  // Before applying, independently verify the inherited stage11 security and
  // reviewed structural stage12 delta. This SQL never changes old privileges.
  return `-- LOCAL ONLY. Verify inherited stage11/profile and exact structural delta first.
BEGIN;
SET LOCAL search_path=pg_catalog,public;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
DO $$ BEGIN
 IF current_database()<>${literal(database)} OR session_user<>'maintenance_local_admin'
 OR host(inet_server_addr()) IS DISTINCT FROM '127.0.0.1' OR inet_server_port() IS DISTINCT FROM 54329
 OR lower(replace(current_setting('data_directory'),chr(92),'/'))<>${literal(directory.replaceAll('\\','/').toLowerCase())}
 OR (SELECT system_identifier::text FROM pg_control_system())<>${literal(marker.systemIdentifier)}
 THEN RAISE EXCEPTION 'Owned disposable Resume target mismatch'; END IF;
 IF (SELECT count(*) FROM public._prisma_migrations)<>12 OR (SELECT count(DISTINCT migration_name) FROM public._prisma_migrations)<>12
 OR EXISTS(SELECT 1 FROM public._prisma_migrations WHERE finished_at IS NULL OR rolled_back_at IS NOT NULL)
 OR EXISTS(SELECT migration_name,checksum FROM public._prisma_migrations EXCEPT SELECT * FROM (VALUES
 ${plan.names.map(n => `(${literal(n)},${literal(plan.checksums[n])})`).join(',\n')}) expected(name,checksum))
 THEN RAISE EXCEPTION 'Exact migration history mismatch'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ips_app_runtime_v1' AND NOT rolsuper AND NOT rolbypassrls
 AND NOT rolinherit AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication)
 OR pg_has_role('ips_app_runtime_v1','ips_migration_owner_v1','MEMBER')
 THEN RAISE EXCEPTION 'Unsafe runtime identity'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid='public.maintenance_resume_operations'::regclass
 AND relkind='r' AND relrowsecurity AND NOT relforcerowsecurity AND pg_get_userbyid(relowner)='maintenance_local_admin')
 OR EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='maintenance_resume_operations')
 THEN RAISE EXCEPTION 'Unexpected new table owner/RLS/policies'; END IF;
 IF EXISTS(SELECT 1 FROM pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault(CASE WHEN c.relkind='S' THEN 'S'::"char" ELSE 'r'::"char" END,c.relowner))) a
 WHERE c.oid IN ('public.maintenance_resume_operations'::regclass,'public.maintenance_resume_operations_id_seq'::regclass) AND a.grantee<>c.relowner)
 OR EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.maintenance_resume_operations'::regclass AND attacl IS NOT NULL)
 OR EXISTS(SELECT 1 FROM pg_default_acl d LEFT JOIN pg_namespace n ON n.oid=d.defaclnamespace CROSS JOIN LATERAL aclexplode(d.defaclacl) a
 WHERE (n.nspname='public' OR d.defaclnamespace=0) AND a.grantee<>d.defaclrole)
 THEN RAISE EXCEPTION 'Unexpected new/default ACL'; END IF;
END $$;
ALTER TABLE public.maintenance_resume_operations OWNER TO ips_migration_owner_v1;
GRANT SELECT,INSERT ON public.maintenance_resume_operations TO ips_app_runtime_v1;
GRANT UPDATE(${spec.updateColumns.join(',')}) ON public.maintenance_resume_operations TO ips_app_runtime_v1;
GRANT USAGE ON SEQUENCE public.maintenance_resume_operations_id_seq TO ips_app_runtime_v1;
CREATE POLICY ips_resume_v1_read ON public.maintenance_resume_operations FOR SELECT TO ips_app_runtime_v1 USING (true);
CREATE POLICY ips_resume_v1_insert ON public.maintenance_resume_operations FOR INSERT TO ips_app_runtime_v1 WITH CHECK (${spec.insert});
CREATE POLICY ips_resume_v1_update ON public.maintenance_resume_operations FOR UPDATE TO ips_app_runtime_v1 USING (${spec.using}) WITH CHECK (${spec.withCheck});
COMMIT;
`;
}
export async function prepareResumeRuntimeProfile(input) {
  // Both URLs are constructed from the fixed passwordless owned local identity;
  // neither DATABASE_URL nor an arbitrary caller-supplied URL is consulted.
  const sql = renderResumeRuntimeProfile(input);
  const target = resolveResumeLocalTarget({
    MAINTENANCE_RESUME_REVIEW_DATABASE_URL: `postgresql://maintenance_local_admin@127.0.0.1:54329/${input.database}`,
    MAINTENANCE_RESUME_REVIEW_RUNTIME_URL: `postgresql://ips_app_runtime_v1@127.0.0.1:54329/${input.database}`,
    MAINTENANCE_RESUME_REVIEW_DATA_DIR: input.dataDirectory
  });
  const owner = new PrismaClient({ datasourceUrl: target.url.toString(), log: [] });
  const runtime = new PrismaClient({ datasourceUrl: target.runtime.toString(), log: [] });
  try {
    await assertResumeLocalConnection(owner, target); await assertResumeRuntime(runtime, target);
    await owner.$transaction(async tx => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      await inspectResumeHistory(tx, loadResumeMigrationPlan(input.root ?? process.cwd()), { preProfile: true });
    }, { isolationLevel: 'RepeatableRead', timeout: 45000 });
    return sql;
  } finally { await Promise.allSettled([owner.$disconnect(), runtime.$disconnect()]); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  (async () => {
    if (process.argv.length !== 4) fail('ARGUMENT_INVALID', 'Use explicit owned-target.json new-review.sql; renders only.');
    writeFileSync(process.argv[3], await prepareResumeRuntimeProfile(JSON.parse(readFileSync(process.argv[2], 'utf8'))), { flag: 'wx' });
  })().catch(e => { console.error(`${e.code ?? 'RESUME_PROFILE_RENDER_FAILED'}: Local SQL preparation stopped.`); process.exitCode = 1; });
}
