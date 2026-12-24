// Review SQL renderer only: no DB connection, role creation, LOGIN or shared profile.
import { readFileSync, writeFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fail, loadMaintenanceMigrationPlan, maintenanceProfile, MAINTENANCE_NEW_TABLES } from '../prisma/maintenance-deployment-safety.mjs';

const ident = value => {
  if (!/^[a-z_][a-z0-9_]*$/.test(value)) fail('SQL_IDENTIFIER_INVALID', 'Invalid local SQL identifier.');
  return `"${value}"`;
};
const literal = value => `'${String(value).replaceAll("'", "''")}'`;

export function renderMaintenanceRuntimeProfile({ database, port, dataDirectory, adminRole, root = process.cwd() }) {
  if (!/^ips_maintenance_[a-z0-9_]+$/.test(database) || port !== 54329 || adminRole !== 'maintenance_local_admin' || !dataDirectory)
    fail('LOCAL_TARGET_REQUIRED', 'Only the exact isolated Maintenance localhost target is supported.');
  ident(database); ident(adminRole);
  const plan = loadMaintenanceMigrationPlan(root), spec = maintenanceProfile();
  const names = MAINTENANCE_NEW_TABLES.map(literal).join(',');
  const directory = realpathSync(dataDirectory).replaceAll('\\', '/').toLowerCase();
  const sql = [
    '-- LOCAL ONLY. STEP 02 approval excludes Supabase/shared deployment.',
    '-- First verify structural catalog and inherited #10 runtime profile using read-only inspectors.',
    '-- No credentials, role activation, business writes or old-table policy changes.',
    'BEGIN;', "SET LOCAL search_path=pg_catalog,public;", "SET LOCAL lock_timeout='5s';", "SET LOCAL statement_timeout='30s';",
    `DO $$ BEGIN
 IF current_database()<>${literal(database)} OR session_user<>${literal(adminRole)}
 OR host(inet_server_addr()) IS DISTINCT FROM '127.0.0.1' OR inet_server_port() IS DISTINCT FROM ${port}
 OR lower(replace(current_setting('data_directory'),chr(92),'/'))<>${literal(directory)} THEN
 RAISE EXCEPTION 'Isolated Maintenance target mismatch'; END IF;
 IF (SELECT count(*) FROM public._prisma_migrations)<>11
 OR EXISTS(SELECT 1 FROM public._prisma_migrations WHERE finished_at IS NULL OR rolled_back_at IS NOT NULL)
 OR EXISTS(SELECT migration_name,checksum FROM public._prisma_migrations EXCEPT SELECT * FROM (VALUES
 ${plan.names.map(n => `(${literal(n)},${literal(plan.checksums[n])})`).join(',\n')}
 ) AS expected(name,checksum)) THEN RAISE EXCEPTION 'Migration chain/checksum mismatch'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=${literal(spec.runtime)} AND NOT rolsuper AND NOT rolbypassrls
 AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolreplication AND NOT rolinherit)
 OR pg_has_role(${literal(spec.runtime)},${literal(spec.owner)},'MEMBER') THEN
 RAISE EXCEPTION 'Unsafe runtime identity'; END IF;
 IF (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='public' AND c.relname IN (${names}) AND c.relkind='r' AND c.relrowsecurity AND NOT c.relforcerowsecurity)<>7
 OR EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='public' AND c.relname IN (${names}) AND pg_get_userbyid(c.relowner)<>${literal(adminRole)})
 OR EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename IN (${names})) THEN
 RAISE EXCEPTION 'Unexpected Maintenance structure/owner/policies; review first'; END IF;
 IF EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault(CASE WHEN c.relkind='S' THEN 'S'::"char" ELSE 'r'::"char" END,c.relowner))) a
 WHERE n.nspname='public' AND (c.relname IN (${names}) OR c.relname IN (${MAINTENANCE_NEW_TABLES.map(t => literal(t + '_id_seq')).join(',')}))
 AND a.grantee<>c.relowner)
 OR EXISTS(SELECT 1 FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace
 CROSS JOIN LATERAL aclexplode(a.attacl) g WHERE n.nspname='public' AND c.relname IN (${names}))
 OR EXISTS(SELECT 1 FROM pg_default_acl d JOIN pg_namespace n ON n.oid=d.defaclnamespace
 CROSS JOIN LATERAL aclexplode(d.defaclacl) a WHERE n.nspname='public' AND a.grantee<>d.defaclrole) THEN
 RAISE EXCEPTION 'Unexpected/default Maintenance ACL; no automatic acceptance or revocation'; END IF;
END $$;`
  ];
  for (const [table, t] of Object.entries(spec.tables)) {
    sql.push(`ALTER TABLE public.${ident(table)} OWNER TO ${ident(spec.owner)};`);
    if (t.read) sql.push(`GRANT SELECT ON public.${ident(table)} TO ${ident(spec.runtime)};`,
      `CREATE POLICY ips_maintenance_v1_read ON public.${ident(table)} FOR SELECT TO ${ident(spec.runtime)} USING (true);`);
    if (t.insert !== null) sql.push(`GRANT INSERT ON public.${ident(table)} TO ${ident(spec.runtime)};`,
      `GRANT USAGE ON SEQUENCE public.${ident(table + '_id_seq')} TO ${ident(spec.runtime)};`,
      `CREATE POLICY ips_maintenance_v1_insert ON public.${ident(table)} FOR INSERT TO ${ident(spec.runtime)} WITH CHECK (${t.insert});`);
    if (t.updateColumns.length) sql.push(`GRANT UPDATE(${t.updateColumns.map(ident).join(',')}) ON public.${ident(table)} TO ${ident(spec.runtime)};`,
      `CREATE POLICY ips_maintenance_v1_update ON public.${ident(table)} FOR UPDATE TO ${ident(spec.runtime)} USING (${t.using}) WITH CHECK (${t.withCheck});`);
  }
  return [...sql, 'COMMIT;', ''].join('\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 4) fail('ARGUMENT_INVALID', 'Use explicit local-target.json new-review.sql; renders only.');
    writeFileSync(process.argv[3], renderMaintenanceRuntimeProfile(JSON.parse(readFileSync(process.argv[2], 'utf8'))), { flag: 'wx' });
  } catch (e) { console.error(`${e.code ?? 'PROFILE_RENDER_FAILED'}: Local SQL preparation stopped.`); process.exitCode = 1; }
}
