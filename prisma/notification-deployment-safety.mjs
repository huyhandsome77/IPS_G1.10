// Read-only, exact versioned stages. No migration/backfill execution.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { QR_MIGRATIONS } from './qr-deployment-safety.mjs';
import { DeploymentSafetyError } from './deployment-safety.mjs';
import { readQrCatalog, fingerprintQrCatalog, assertQrCatalog } from './qr-catalog.mjs';
import { APPLICATION_TABLES, readSecurityProfile } from '../scripts/inspect-database-security-profile.mjs';
import { qrProfileExpectations, evaluateQrSecurityProfile, verifyApprovedQrProfile } from './qr-runtime-profile.mjs';

export const NOTIFICATION_MIGRATION = '20261219080000_add_notifications';
export const NOTIFICATION_MIGRATIONS = Object.freeze([...QR_MIGRATIONS, NOTIFICATION_MIGRATION]);
export const NOTIFICATION_TABLES = Object.freeze([...APPLICATION_TABLES, 'notifications'].sort());
const fail = (code, message) => { throw new DeploymentSafetyError(code, message); };
const manifest = () => {
  const value = JSON.parse(readFileSync(new URL('./notification-catalog-manifest-v1.json', import.meta.url), 'utf8'));
  const kinds = ['columns', 'constraints', 'functions', 'indexes', 'tables', 'triggers'];
  if (value.version !== 1 || !value.baselines || Object.keys(value.baselines).join(',') !== '10'
    || JSON.stringify(Object.keys(value.baselines['10']).sort()) !== JSON.stringify(kinds)
    || kinds.some(kind => !Number.isInteger(value.baselines['10'][kind].count) || value.baselines['10'][kind].count < 1
      || !/^[a-f0-9]{64}$/.test(value.baselines['10'][kind].sha256)))
    fail('CATALOG_BASELINE_MISSING', 'Expected the complete versioned stage #10 manifest.');
  return value;
};
const profileBytes = () => readFileSync(new URL('../docs/security/notification-runtime-profile-v1.json', import.meta.url));
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function loadNotificationMigrationPlan(root) {
  for (const ext of ['ts', 'js', 'mjs', 'cjs', 'mts', 'cts'])
    if (existsSync(join(root, `prisma.config.${ext}`)) || existsSync(join(root, '.config', `prisma.${ext}`)))
      fail('UNREVIEWED_PRISMA_CONFIG', 'Review additional Prisma configuration first.');
  const directory = join(root, 'prisma/migrations');
  const names = readdirSync(directory, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name).sort();
  if (!equal(names, NOTIFICATION_MIGRATIONS)) fail('LOCAL_CHAIN_MISMATCH', 'Expected the exact reviewed ten-migration chain.');
  if (!/^\s*provider\s*=\s*"postgresql"\s*$/.test(readFileSync(join(directory, 'migration_lock.toml'), 'utf8')))
    fail('PROVIDER_MISMATCH', 'Expected PostgreSQL.');
  const checksums = Object.fromEntries(names.map(name => [name,
    createHash('sha256').update(readFileSync(join(directory, name, 'migration.sql'))).digest('hex')]));
  if (!equal(checksums, manifest().migrationChecksums)) fail('LOCAL_MIGRATION_DRIFT', 'Migration SQL differs from the reviewed stage manifest.');
  return { names, checksums };
}

export async function readNotificationCatalog(db) {
  return readQrCatalog(db, NOTIFICATION_TABLES);
}

async function assertKnownTables(db, stage) {
  const rows = await db.$queryRaw`SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f') ORDER BY c.relname`;
  const expected = [...APPLICATION_TABLES.filter(t => stage >= 9 || t !== 'asset_qr_codes'),
    ...(stage === 10 ? ['notifications'] : []), '_prisma_migrations'].sort();
  if (!equal(rows.map(r => r.relname), expected)) fail('CATALOG_DRIFT', 'Unexpected or missing public relations at the reviewed stage.');
  const sequences = await db.$queryRaw`SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind='S' ORDER BY c.relname`;
  if (!equal(sequences.map(r => r.relname), expected.filter(t => t !== '_prisma_migrations').map(t => t + '_id_seq').sort()))
    fail('CATALOG_DRIFT', 'Unexpected or missing application identity sequences.');
  const functions = await db.$queryRaw`SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND NOT EXISTS(SELECT 1 FROM pg_depend d WHERE d.classid='pg_proc'::regclass
      AND d.objid=p.oid AND d.deptype='e') ORDER BY p.proname`;
  const expectedFunctions = ['check_asset_movement_pending_header', 'check_asset_movement_pending_item',
    ...(stage >= 9 ? ['insert_asset_qr_code', 'protect_asset_qr_code'] : [])].sort();
  if (!equal(functions.map(f => f.proname), expectedFunctions)) fail('CATALOG_DRIFT', 'Unexpected public functions.');
}

export function notificationProfileExpectations() {
  const spec = JSON.parse(profileBytes());
  const pinned = manifest();
  if (createHash('sha256').update(profileBytes()).digest('hex') !== pinned.profileSha256)
    fail('NOTIFICATION_PROFILE_DRIFT', 'Local profile differs from the reviewed manifest.');
  const e = structuredClone(qrProfileExpectations(9)), p = e.profile, role = p.roles.runtime;
  if (spec.stage !== 10 || spec.status !== 'APPROVED_LOCAL_IMPLEMENTATION_ONLY' || spec.sharedDeploymentApproved !== false
    || spec.runtime !== role || spec.owner !== p.owner || spec.table !== 'notifications')
    fail('NOTIFICATION_PROFILE_INVALID', 'Expected the approved local-only Notification profile.');
  e.count = 10;
  p.readTables.push(spec.table); p.readTables.sort(); p.insertTables.push(spec.table);
  p.updateColumns[spec.table] = spec.updateColumns;
  p.runtimeSequenceUsage.push(spec.sequence);
  e.tableGrants[role].push(...spec.tablePrivileges.map(privilege => `${spec.table}:${privilege}`));
  e.columnGrants[role].push(...spec.updateColumns.map(column => `${spec.table}:${column}:UPDATE`));
  e.sequences[role].push(...spec.sequencePrivileges.map(privilege => `${spec.sequence}:${privilege}`));
  e.policies.push(...spec.policies.map(policy => ({ tablename: spec.table, policyname: policy.name,
    permissive: 'PERMISSIVE', roles: `{${role}}`, cmd: policy.command, qual: policy.using, with_check: policy.withCheck })));
  return { spec, expectations: e };
}

export async function inspectNotificationHistory(db, plan, { runtimeProfile = false } = {}) {
  const rows = await db.$queryRaw`SELECT migration_name, checksum, finished_at, rolled_back_at
    FROM public._prisma_migrations ORDER BY migration_name`;
  const stage = rows.length;
  if (![8, 9, 10].includes(stage) || !equal(rows.map(r => r.migration_name), plan.names.slice(0, stage))
    || rows.some(r => !r.finished_at || r.rolled_back_at || r.checksum !== plan.checksums[r.migration_name]))
    fail('HISTORY_CONFLICT', 'Expected matching completed migration history at exactly stage #8, #9 or #10.');
  await assertKnownTables(db, stage);
  if (runtimeProfile && stage < 10) {
    const result = await verifyApprovedQrProfile(db, stage);
    if (!result.pass) fail('NOTIFICATION_SECURITY_DRIFT', `Historical runtime profile differs: ${result.errors.join(', ')}.`);
    return { stage, profile: result, pending: plan.names.slice(stage) };
  }
  if (stage < 10) {
    await assertQrCatalog(db, stage);
    return { stage, pending: plan.names.slice(stage) };
  }
  const catalog = await readNotificationCatalog(db), expected = manifest().baselines['10'];
  if (!expected) fail('CATALOG_BASELINE_MISSING', 'Missing stage #10 structural manifest.');
  if (runtimeProfile) {
    const { spec, expectations } = notificationProfileExpectations();
    const result = evaluateQrSecurityProfile(await readSecurityProfile(db, NOTIFICATION_TABLES), catalog, 10, expectations, expected);
    if (!result.pass) fail('NOTIFICATION_SECURITY_DRIFT', `Local runtime profile differs: ${result.errors.join(', ')}.`);
    return { stage, pending: [], profile: { ...result, version: spec.version, targetApproved: false,
      localImplementationApproved: true, sharedDeploymentApproved: false,
      note: 'Local-only profile verification; Backend implements recipient isolation. Deployment blockers remain open.' } };
  }
  const actual = fingerprintQrCatalog(catalog);
  const changed = Object.keys(expected).filter(kind => !equal(expected[kind], actual[kind]));
  if (changed.length) fail('CATALOG_DRIFT', `Notification structural catalog differs: ${changed.join(', ')}.`);
  return { stage, pending: [] };
}
