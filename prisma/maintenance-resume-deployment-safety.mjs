// Stage12 read-only verification. Historical stage11 tooling is unchanged.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { MAINTENANCE_MIGRATIONS, MAINTENANCE_TABLES, maintenanceManifest, maintenanceExpectations,
  readMaintenanceExtraCatalog, hash, fail } from './maintenance-deployment-safety.mjs';
import { readQrCatalog, fingerprintQrCatalog } from './qr-catalog.mjs';
import { readSecurityProfile } from '../scripts/inspect-database-security-profile.mjs';
import { evaluateQrSecurityProfile } from './qr-runtime-profile.mjs';

export const RESUME_MIGRATION = '20261224080000_add_maintenance_resume_preparation';
export const RESUME_MIGRATIONS = Object.freeze([...MAINTENANCE_MIGRATIONS, RESUME_MIGRATION]);
export const RESUME_TABLE = 'maintenance_resume_operations';
export const RESUME_TABLES = Object.freeze([...MAINTENANCE_TABLES, RESUME_TABLE].sort());
export const resumeManifest = () => JSON.parse(readFileSync(new URL('./maintenance-resume-catalog-manifest-v1.json', import.meta.url), 'utf8'));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export function loadResumeMigrationPlan(root) {
  for (const ext of ['ts', 'js', 'mjs', 'cjs', 'mts', 'cts'])
    if (existsSync(join(root, `prisma.config.${ext}`)) || existsSync(join(root, '.config', `prisma.${ext}`))) fail('UNREVIEWED_PRISMA_CONFIG', 'Review additional Prisma configuration.');
  const dir = join(root, 'prisma/migrations');
  const names = readdirSync(dir, { withFileTypes: true }).filter(x => x.isDirectory()).map(x => x.name).sort();
  if (!same(names, RESUME_MIGRATIONS)) fail('RESUME_CHAIN_MISMATCH', 'Expected the exact ordered twelve-migration chain.');
  if (!/^\s*provider\s*=\s*"postgresql"\s*$/.test(readFileSync(join(dir, 'migration_lock.toml'), 'utf8'))) fail('PROVIDER_MISMATCH', 'Expected PostgreSQL.');
  const checksums = Object.fromEntries(names.map(n => [n, hash(readFileSync(join(dir, n, 'migration.sql')))]));
  if (Object.entries(maintenanceManifest().migrationChecksums).some(([n, h]) => checksums[n] !== h)
    || !same(checksums, resumeManifest().migrationChecksums)) fail('RESUME_SOURCE_DRIFT', 'Migration SQL differs from pinned source.');
  return { names, checksums };
}
export function resumeProfile() {
  const bytes = readFileSync(new URL('../docs/security/maintenance-resume-runtime-profile-v1.json', import.meta.url));
  const spec = JSON.parse(bytes);
  if (hash(bytes) !== resumeManifest().profileSha256 || spec.stage !== 12 || spec.sharedDeploymentApproved !== false
    || spec.owner !== 'ips_migration_owner_v1' || spec.runtime !== 'ips_app_runtime_v1'
    || spec.table !== RESUME_TABLE || spec.updateColumns.length !== 13) fail('RESUME_PROFILE_DRIFT', 'Expected pinned local-only Resume profile.');
  return spec;
}
export async function readResumeSnapshot(db) {
  const catalog = await readQrCatalog(db, RESUME_TABLES), extra = await readMaintenanceExtraCatalog(db);
  const security = await readSecurityProfile(db, RESUME_TABLES); delete security.session;
  return { catalog, fingerprint: fingerprintQrCatalog(catalog), extra, security };
}
export async function inspectResumeHistory(db, plan, { runtimeProfile = false, preProfile = false } = {}) {
  const rows = await db.$queryRaw`SELECT migration_name,checksum,finished_at,rolled_back_at FROM public._prisma_migrations ORDER BY migration_name`;
  if (!same(rows.map(x => x.migration_name), plan.names) || rows.length !== 12
    || rows.some(x => !x.finished_at || x.rolled_back_at || x.checksum !== plan.checksums[x.migration_name]))
    fail('HISTORY_CONFLICT', 'Expected exact completed checksum-matching stage12 history.');
  if (runtimeProfile && preProfile) fail('ARGUMENT_INVALID', 'Choose one exact catalog stage.');
  const manifest = resumeManifest(), expected = preProfile ? manifest.preProfileBaseline : runtimeProfile ? manifest.runtimeBaseline : manifest.baselines?.['12'];
  if (!expected || !manifest.extraCatalog || runtimeProfile && !manifest.runtimeSecurity) fail('CATALOG_BASELINE_MISSING', 'Independent native stage12 capture/review required.');
  const actual = await readResumeSnapshot(db);
  if (!same(actual.fingerprint, expected) || !same(actual.extra, manifest.extraCatalog)) fail('CATALOG_DRIFT', 'Exact stage12 catalog differs.');
  if (preProfile && (!manifest.preProfileSecurity || !same(actual.security, manifest.preProfileSecurity))) fail('RESUME_SECURITY_DRIFT', 'Exact pre-profile security differs.');
  if (runtimeProfile) {
    const spec = resumeProfile(), e = maintenanceExpectations();
    e.profile.readTables = [...RESUME_TABLES];
    e.tableGrants[spec.runtime].push(`${RESUME_TABLE}:SELECT`, `${RESUME_TABLE}:INSERT`);
    e.columnGrants[spec.runtime].push(...spec.updateColumns.map(c => `${RESUME_TABLE}:${c}:UPDATE`));
    e.sequences[spec.runtime].push(`${RESUME_TABLE}_id_seq:USAGE`);
    e.policies.push(...maintenanceManifest().runtimePolicies, ...manifest.runtimePolicies);
    const checked = evaluateQrSecurityProfile(await readSecurityProfile(db, RESUME_TABLES), actual.catalog, 12, e, expected);
    if (!checked.pass || !same(actual.security, manifest.runtimeSecurity)) fail('RESUME_SECURITY_DRIFT', 'Exact stage12 runtime security differs.');
  }
  return { stage: 12, pending: [], pass: true, sharedDeploymentApproved: false,
    counts: Object.fromEntries(Object.entries(actual.fingerprint).map(([k, v]) => [k, v.count])),
    sequences: actual.extra.sequences.length, policies: actual.security.policies.length };
}
