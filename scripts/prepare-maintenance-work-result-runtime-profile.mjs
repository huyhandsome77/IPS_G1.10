// Local-only reviewed profile candidate. No database connection or role activation.
import { readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { loadWorkResultMigrationPlan, workResultManifest, readWorkResultSnapshot } from '../prisma/maintenance-work-result-deployment-safety.mjs';
import { fail, hash } from '../prisma/maintenance-deployment-safety.mjs';
const lit=x=>`'${String(x).replaceAll("'","''")}'`;
export async function prepareWorkResultRuntimeProfile(db,input) {
  const sql=renderWorkResultRuntimeProfile(input),expected=workResultManifest().preProfile;
  if(!expected) fail('CATALOG_BASELINE_MISSING','Pinned pre-profile snapshot required.');
  await db.$transaction(async tx=>{
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    if(JSON.stringify(await readWorkResultSnapshot(tx))!==JSON.stringify(expected))
      fail('WORK_RESULT_PREPROFILE_DRIFT','Inherited catalog/security differs; no profile mutation started.');
  },{isolationLevel:'RepeatableRead',timeout:45000});
  return sql;
}
export function renderWorkResultRuntimeProfile({database,port,dataDirectory,adminRole,root=process.cwd()}) {
  if (!/^ips_maintenance_resume_work_result_[a-z0-9_]+$/.test(database) || port!==54329 || adminRole!=='maintenance_local_admin' || !dataDirectory)
    fail('LOCAL_TARGET_REQUIRED','Exact owned disposable Work/Result target required.');
  const directory=realpathSync(dataDirectory), marker=JSON.parse(readFileSync(join(directory,'work-result-owned.json'),'utf8'));
  if (marker.database!==database || marker.directory!==directory || marker.port!==port || !/^\d+$/.test(marker.systemIdentifier))
    fail('LOCAL_TARGET_REQUIRED','Owned resource marker differs.');
  const plan=loadWorkResultMigrationPlan(root);
  const bytes=readFileSync(new URL('../docs/security/maintenance-work-result-runtime-profile-v1.json',import.meta.url));
  if (hash(bytes)!==workResultManifest().profileSha256) fail('WORK_RESULT_PROFILE_DRIFT','Pinned local profile differs.');
  const spec=JSON.parse(bytes);
  const sql=[`BEGIN;
SET LOCAL search_path=pg_catalog,public;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
DO $$ BEGIN
 IF current_database()<>${lit(database)} OR session_user<>'maintenance_local_admin'
 OR host(inet_server_addr()) IS DISTINCT FROM '127.0.0.1' OR inet_server_port() IS DISTINCT FROM 54329
 OR lower(replace(current_setting('data_directory'),chr(92),'/'))<>${lit(directory.replaceAll('\\','/').toLowerCase())}
 OR (SELECT system_identifier::text FROM pg_control_system())<>${lit(marker.systemIdentifier)}
 THEN RAISE EXCEPTION 'Owned Work/Result target mismatch'; END IF;
 IF (SELECT count(*) FROM public._prisma_migrations)<>13
 OR EXISTS(SELECT 1 FROM public._prisma_migrations WHERE finished_at IS NULL OR rolled_back_at IS NOT NULL)
 OR EXISTS(SELECT migration_name,checksum FROM public._prisma_migrations EXCEPT SELECT * FROM (VALUES
 ${plan.names.map(n=>`(${lit(n)},${lit(plan.checksums[n])})`).join(',\n')}) expected(name,checksum))
 THEN RAISE EXCEPTION 'Exact migration history mismatch'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ips_app_runtime_v1' AND NOT rolsuper AND NOT rolbypassrls
 AND NOT rolinherit AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication)
 OR pg_has_role('ips_app_runtime_v1','ips_migration_owner_v1','MEMBER')
 THEN RAISE EXCEPTION 'Unsafe runtime identity'; END IF;
 IF EXISTS(SELECT 1 FROM pg_default_acl d CROSS JOIN LATERAL aclexplode(d.defaclacl) a
 LEFT JOIN pg_namespace n ON n.oid=d.defaclnamespace
 WHERE (n.nspname='public' OR d.defaclnamespace=0) AND a.grantee<>d.defaclrole)
 THEN RAISE EXCEPTION 'Unexpected default ACL'; END IF;
END $$;`];
  for(const name of ['maintenance_results','maintenance_result_resolutions']) sql.push(`DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid='public.${name}'::regclass AND relrowsecurity
 AND NOT relforcerowsecurity AND pg_get_userbyid(relowner)='maintenance_local_admin')
 OR EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='${name}')
 OR EXISTS(SELECT 1 FROM pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault(CASE WHEN c.relkind='S' THEN 'S'::"char" ELSE 'r'::"char" END,c.relowner))) a
 WHERE c.oid IN ('public.${name}'::regclass,'public.${name}_id_seq'::regclass) AND a.grantee<>c.relowner)
 OR EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.${name}'::regclass AND attacl IS NOT NULL)
 THEN RAISE EXCEPTION 'Unexpected new table security'; END IF; END $$;
ALTER TABLE public.${name} OWNER TO ips_migration_owner_v1;
GRANT SELECT,INSERT ON public.${name} TO ips_app_runtime_v1;
GRANT USAGE ON SEQUENCE public.${name}_id_seq TO ips_app_runtime_v1;
CREATE POLICY ips_work_result_read ON public.${name} FOR SELECT TO ips_app_runtime_v1 USING(true);
CREATE POLICY ips_work_result_insert ON public.${name} FOR INSERT TO ips_app_runtime_v1 WITH CHECK(true);`);
  for(const [table,s] of Object.entries(spec.changedTables)) {
    if(s.readAdded) sql.push(`GRANT SELECT ON public.${table} TO ips_app_runtime_v1; CREATE POLICY ips_work_result_read ON public.${table} FOR SELECT TO ips_app_runtime_v1 USING(true);`);
    if(s.insertAdded) sql.push(`GRANT INSERT ON public.${table} TO ips_app_runtime_v1; GRANT USAGE ON SEQUENCE public.${table}_id_seq TO ips_app_runtime_v1; CREATE POLICY ips_work_result_insert ON public.${table} FOR INSERT TO ips_app_runtime_v1 WITH CHECK(true);`);
    if(s.insertPolicy) sql.push(`ALTER POLICY ips_maintenance_v1_insert ON public.${table} WITH CHECK(${s.insertPolicy});`);
    if(s.updateColumns?.length) sql.push(`GRANT UPDATE(${s.updateColumns.join(',')}) ON public.${table} TO ips_app_runtime_v1; ALTER POLICY ips_maintenance_v1_update ON public.${table} USING(${s.using}) WITH CHECK(${s.withCheck});`);
  }
  sql.push('ALTER FUNCTION public.maintenance_work_write_guard() OWNER TO ips_migration_owner_v1;','COMMIT;');
  return sql.join('\n')+'\n';
}
