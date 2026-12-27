// Read-only exact stage13 verification. Does not deploy, provision, or backfill.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { RESUME_MIGRATIONS, RESUME_TABLES, resumeManifest } from './maintenance-resume-deployment-safety.mjs';
import { hash, fail, readMaintenanceExtraCatalog } from './maintenance-deployment-safety.mjs';
import { readQrCatalog, fingerprintQrCatalog } from './qr-catalog.mjs';
import { readSecurityProfile } from '../scripts/inspect-database-security-profile.mjs';

export const WORK_RESULT_MIGRATION = '20261225080000_add_maintenance_work_results';
export const WORK_RESULT_MIGRATIONS = Object.freeze([...RESUME_MIGRATIONS, WORK_RESULT_MIGRATION]);
export const WORK_RESULT_NOTIFICATION_MIGRATION = '20261226080000_add_maintenance_notification_events';
const notificationChecksum = 'fec5dd0cb085599610e400a44aa1566537a99a843d601d5bb125585ab82c5a91';
export const WORK_RESULT_REPAIR_FINDING_MIGRATION = '20261226090000_add_maintenance_repair_findings';
const repairFindingChecksum = '8ce49c81ea88900a08dc58fde0f10086f9c8bef4042ae111747b429669e6170b';
export const WORK_RESULT_TABLES = Object.freeze([...RESUME_TABLES, 'maintenance_results', 'maintenance_result_resolutions'].sort());
const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
export const workResultManifest = () => JSON.parse(readFileSync(new URL('./maintenance-work-result-catalog-manifest-v1.json', import.meta.url), 'utf8'));
export function loadWorkResultMigrationPlan(root) {
  for (const ext of ['ts','js','mjs','cjs','mts','cts'])
    if (existsSync(join(root,`prisma.config.${ext}`)) || existsSync(join(root,'.config',`prisma.${ext}`)))
      fail('UNREVIEWED_PRISMA_CONFIG','Review additional Prisma configuration.');
  const dir=join(root,'prisma/migrations');
  const namesOnDisk=readdirSync(dir,{withFileTypes:true}).filter(x=>x.isDirectory()).map(x=>x.name).sort();
  const stage14=[...WORK_RESULT_MIGRATIONS,WORK_RESULT_NOTIFICATION_MIGRATION];
  const withRepairFindings=same(namesOnDisk,[...stage14,WORK_RESULT_REPAIR_FINDING_MIGRATION]);
  const withNotifications=same(namesOnDisk,stage14)||withRepairFindings;
  if (!same(namesOnDisk,WORK_RESULT_MIGRATIONS) && !withNotifications)
    fail('WORK_RESULT_CHAIN_MISMATCH','Expected the stage13 chain or a pinned local candidate.');
  if (withNotifications && hash(readFileSync(join(dir,WORK_RESULT_NOTIFICATION_MIGRATION,'migration.sql')))!==notificationChecksum)
    fail('WORK_RESULT_SOURCE_DRIFT','Pinned Maintenance notification migration differs.');
  if (withRepairFindings && hash(readFileSync(join(dir,WORK_RESULT_REPAIR_FINDING_MIGRATION,'migration.sql')))!==repairFindingChecksum)
    fail('WORK_RESULT_SOURCE_DRIFT','Pinned Maintenance repair finding migration differs.');
  // This verifier still attests an exact stage13 database.
  const names=WORK_RESULT_MIGRATIONS;
  if (!/^\s*provider\s*=\s*"postgresql"\s*$/.test(readFileSync(join(dir,'migration_lock.toml'),'utf8')))
    fail('PROVIDER_MISMATCH','Expected PostgreSQL.');
  const checksums=Object.fromEntries(names.map(n=>[n,hash(readFileSync(join(dir,n,'migration.sql')))]));
  if (Object.entries(resumeManifest().migrationChecksums).some(([n,h])=>checksums[n]!==h)
    || !same(checksums,workResultManifest().migrationChecksums))
    fail('WORK_RESULT_SOURCE_DRIFT','Pinned historical or Work/Result migration differs.');
  return {names,checksums};
}
export async function readWorkResultSnapshot(db) {
  const catalog=await readQrCatalog(db,WORK_RESULT_TABLES);
  const extra=await readMaintenanceExtraCatalog(db);
  const security=await readSecurityProfile(db,WORK_RESULT_TABLES);delete security.session;
  // The generic inspector includes current_user as a diagnostic. Pin the same
  // application role inventory for owner capture and dedicated runtime checks.
  security.roles=security.roles.filter(r=>['anon','authenticated','service_role'].includes(r.rolname) || /^ips.*v1$/.test(r.rolname));
  return {fingerprint:fingerprintQrCatalog(catalog),extra,security};
}
export async function inspectWorkResultHistory(db,plan,{runtimeProfile=false}={}) {
  const rows=await db.$queryRaw`SELECT migration_name,checksum,finished_at,rolled_back_at FROM public._prisma_migrations ORDER BY migration_name`;
  if (rows.length!==13 || !same(rows.map(r=>r.migration_name),plan.names)
    || rows.some(r=>!r.finished_at || r.rolled_back_at || r.checksum!==plan.checksums[r.migration_name]))
    fail('HISTORY_CONFLICT','Expected exact completed checksum-matching stage13 history.');
  const m=workResultManifest(),expected=runtimeProfile?m.runtime:m.fresh;
  if (!expected) fail('CATALOG_BASELINE_MISSING','Independent local native capture/review is required.');
  const actual=await readWorkResultSnapshot(db);
  if (!same(actual.fingerprint,expected.fingerprint) || !same(actual.extra,expected.extra))
    fail('CATALOG_DRIFT','Exact stage13 catalog differs.');
  if (runtimeProfile && !same(actual.security,expected.security)) fail('WORK_RESULT_SECURITY_DRIFT','Exact local stage13 runtime security differs.');
  return {stage:13,pending:[],pass:true,sharedDeploymentApproved:false};
}

// Business credentials deliberately cannot read _prisma_migrations. Verify their
// identity separately from the read-only administrative catalog/history probe.
export async function assertWorkResultRuntime(db) {
  const [role]=await db.$queryRaw`SELECT current_user AS name,r.rolsuper,r.rolbypassrls,r.rolinherit,
    r.rolcreaterole,r.rolcreatedb,r.rolreplication,pg_has_role(current_user,'ips_migration_owner_v1','MEMBER') AS owner_member,
    EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'
      AND c.relkind IN ('r','p') AND pg_has_role(current_user,c.relowner,'MEMBER')) AS owns_application_table
    FROM pg_roles r WHERE r.rolname=current_user`;
  if (!role || role.name!=='ips_app_runtime_v1' || Object.entries(role).some(([k,v])=>k!=='name' && v!==false))
    fail('UNSAFE_RUNTIME_IDENTITY','Dedicated non-owner/NOBYPASSRLS runtime required.');
  return role;
}
