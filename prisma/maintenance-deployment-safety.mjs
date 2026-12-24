// Read-only stage #8-#11 verification. No deployment, role activation or backfill.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { DeploymentSafetyError } from './deployment-safety.mjs';
import { NOTIFICATION_MIGRATIONS, NOTIFICATION_TABLES, inspectNotificationHistory,
  notificationProfileExpectations } from './notification-deployment-safety.mjs';
import { readQrCatalog, fingerprintQrCatalog } from './qr-catalog.mjs';
import { evaluateQrSecurityProfile } from './qr-runtime-profile.mjs';
import { readSecurityProfile } from '../scripts/inspect-database-security-profile.mjs';

export const MAINTENANCE_MIGRATION = '20261222173120_add_maintenance_foundation';
export const MAINTENANCE_MIGRATIONS = Object.freeze([...NOTIFICATION_MIGRATIONS, MAINTENANCE_MIGRATION]);
export const MAINTENANCE_NEW_TABLES = Object.freeze(['maintenance_plans', 'maintenance_plan_revisions',
  'maintenance_periods', 'maintenance_pauses', 'maintenance_works', 'maintenance_audit_logs', 'maintenance_inspections'].sort());
export const MAINTENANCE_TABLES = Object.freeze([...NOTIFICATION_TABLES, ...MAINTENANCE_NEW_TABLES].sort());
export const fail = (code, message) => { throw new DeploymentSafetyError(code, message); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export const maintenanceManifest = () => JSON.parse(readFileSync(new URL('./maintenance-catalog-manifest-v1.json', import.meta.url), 'utf8'));

export function loadMaintenanceMigrationPlan(root) {
  for (const ext of ['ts', 'js', 'mjs', 'cjs', 'mts', 'cts'])
    if (existsSync(join(root, `prisma.config.${ext}`)) || existsSync(join(root, '.config', `prisma.${ext}`)))
      fail('UNREVIEWED_PRISMA_CONFIG', 'Review additional Prisma configuration first.');
  const directory = join(root, 'prisma/migrations');
  const names = readdirSync(directory, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name).sort();
  if (!same(names, MAINTENANCE_MIGRATIONS)) fail('LOCAL_CHAIN_MISMATCH', 'Expected the exact eleven-migration Maintenance chain.');
  if (!/^\s*provider\s*=\s*"postgresql"\s*$/.test(readFileSync(join(directory, 'migration_lock.toml'), 'utf8')))
    fail('PROVIDER_MISMATCH', 'Expected PostgreSQL.');
  const checksums = Object.fromEntries(names.map(n => [n, hash(readFileSync(join(directory, n, 'migration.sql')))]));
  const historical = JSON.parse(readFileSync(new URL('./notification-catalog-manifest-v1.json', import.meta.url), 'utf8'));
  if (Object.entries(historical.migrationChecksums).some(([n, h]) => checksums[n] !== h)
    || !same(checksums, maintenanceManifest().migrationChecksums))
    fail('LOCAL_MIGRATION_DRIFT', 'Migration SQL differs from pinned historical/Maintenance checksums.');
  return { names, checksums };
}

export function maintenanceProfile() {
  const bytes = readFileSync(new URL('../docs/security/maintenance-runtime-profile-v1.json', import.meta.url));
  const spec = JSON.parse(bytes);
  if (hash(bytes) !== maintenanceManifest().profileSha256 || spec.stage !== 11
    || spec.sharedDeploymentApproved !== false || spec.status !== 'APPROVED_LOCAL_IMPLEMENTATION_ONLY'
    || !same(Object.keys(spec.tables).sort(), MAINTENANCE_NEW_TABLES))
    fail('MAINTENANCE_PROFILE_DRIFT', 'Expected the pinned local-only Maintenance profile.');
  return spec;
}

// Additional catalog facts not present in the historical structural inspector.
export async function readMaintenanceExtraCatalog(db) {
  const sequences = await db.$queryRaw`SELECT c.relname, format_type(s.seqtypid,NULL) AS type,
    s.seqstart::text,s.seqincrement::text,s.seqmin::text,s.seqmax::text,s.seqcache::text,s.seqcycle,
    t.relname AS table_name,a.attname,d.deptype::text
    FROM pg_sequence s JOIN pg_class c ON c.oid=s.seqrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    LEFT JOIN pg_depend d ON d.classid='pg_class'::regclass AND d.objid=c.oid AND d.deptype IN ('a','i')
    LEFT JOIN pg_class t ON t.oid=d.refobjid LEFT JOIN pg_attribute a ON a.attrelid=t.oid AND a.attnum=d.refobjsubid
    WHERE n.nspname='public' ORDER BY c.relname`;
  const relations = await db.$queryRaw`SELECT c.relname,c.relkind::text FROM pg_class c
    JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'
    AND c.relkind IN ('r','p','v','m','f','S') ORDER BY c.relname`;
  const functions = await db.$queryRaw`SELECT p.proname,pg_get_function_identity_arguments(p.oid) AS arguments
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'
    AND NOT EXISTS(SELECT 1 FROM pg_depend d WHERE d.classid='pg_proc'::regclass AND d.objid=p.oid AND d.deptype='e')
    ORDER BY p.proname,arguments`;
  return { sequences, relations, functions };
}

export function maintenanceExpectations() {
  const spec = maintenanceProfile(), { expectations: e } = notificationProfileExpectations();
  const role = spec.runtime;
  for (const [table, t] of Object.entries(spec.tables)) {
    if (t.read) e.tableGrants[role].push(`${table}:SELECT`);
    if (t.insert !== null) {
      e.tableGrants[role].push(`${table}:INSERT`);
      e.sequences[role].push(`${table}_id_seq:USAGE`);
    }
    e.columnGrants[role].push(...t.updateColumns.map(c => `${table}:${c}:UPDATE`));
  }
  // The inherited evaluator calls this catalog scope "readTables". Inspection is
  // included ONLY for catalog/ownership checks; the ACL above grants it nothing.
  e.profile.readTables = [...MAINTENANCE_TABLES];
  return e;
}

export async function inspectMaintenanceHistory(db, plan, { runtimeProfile = false } = {}) {
  const rows = await db.$queryRaw`SELECT migration_name,checksum,finished_at,rolled_back_at
    FROM public._prisma_migrations ORDER BY migration_name`;
  const stage = rows.length;
  if (![8, 9, 10, 11].includes(stage) || !same(rows.map(r => r.migration_name), plan.names.slice(0, stage))
    || rows.some(r => !r.finished_at || r.rolled_back_at || r.checksum !== plan.checksums[r.migration_name]))
    fail('HISTORY_CONFLICT', 'Expected exact completed, checksum-matching history at stage #8, #9, #10 or #11.');
  if (stage < 11) {
    const historical = await inspectNotificationHistory(db, plan, { runtimeProfile });
    return { ...historical, pending: plan.names.slice(stage), sharedDeploymentApproved: false };
  }
  const manifest = maintenanceManifest();
  if (!manifest.baselines?.['11'] || !manifest.extraCatalog || !manifest.runtimePolicies)
    fail('CATALOG_BASELINE_MISSING', 'Stage #11 requires independently reviewed isolated catalog/profile evidence.');
  const catalog = await readQrCatalog(db, MAINTENANCE_TABLES), fingerprint = fingerprintQrCatalog(catalog);
  const kinds = runtimeProfile ? ['columns', 'constraints', 'indexes', 'triggers', 'functions'] : Object.keys(fingerprint);
  const changed = kinds.filter(k => !same(fingerprint[k], manifest.baselines['11'][k]));
  const extra = await readMaintenanceExtraCatalog(db);
  if (!same(extra, manifest.extraCatalog)) changed.push('sequences/relations/functions');
  if (changed.length) fail('CATALOG_DRIFT', `Maintenance catalog differs: ${changed.join(', ')}.`);
  if (runtimeProfile) {
    const expectations = maintenanceExpectations();
    expectations.policies.push(...manifest.runtimePolicies);
    const actual = await readSecurityProfile(db, MAINTENANCE_TABLES);
    const result = evaluateQrSecurityProfile(actual, catalog, 11, expectations, manifest.baselines['11']);
    // Pin all local role/default-ACL/schema/database ownership details as well.
    const security = { ...actual }; delete security.session;
    if (!same(security, manifest.runtimeSecurity)) result.errors.push('exact-security-profile');
    if (result.errors.length) fail('MAINTENANCE_SECURITY_DRIFT', `Local profile differs: ${result.errors.join(', ')}.`);
    return { stage, pending: [], pass: true, sharedDeploymentApproved: false, policies: actual.policies.length };
  }
  return { stage, pending: [], pass: true, sharedDeploymentApproved: false };
}

export async function verifyHistoricalRuntime(db) {
  const manifest = JSON.parse(readFileSync(new URL('./notification-catalog-manifest-v1.json', import.meta.url), 'utf8'));
  const { expectations } = notificationProfileExpectations();
  const result = evaluateQrSecurityProfile(await readSecurityProfile(db, NOTIFICATION_TABLES),
    await readQrCatalog(db, NOTIFICATION_TABLES), 10, expectations, manifest.baselines['10']);
  if (!result.pass) fail('HISTORICAL_SECURITY_DRIFT', 'Stage #10 runtime must be verified before extending Maintenance.');
}
