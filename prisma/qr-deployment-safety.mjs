import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { SPRINT4_MIGRATIONS, DeploymentSafetyError } from './deployment-safety.mjs';
import { assertQrCatalog } from './qr-catalog.mjs';

export const QR_MIGRATION = '20261216000000_add_asset_qr_codes';
export const QR_MIGRATIONS = Object.freeze([...SPRINT4_MIGRATIONS, QR_MIGRATION]);
export function loadQrMigrationPlan(root) {
  for (const ext of ['ts', 'js', 'mjs', 'cjs', 'mts', 'cts']) {
    if (existsSync(join(root, `prisma.config.${ext}`)) || existsSync(join(root, '.config', `prisma.${ext}`)))
      throw new DeploymentSafetyError('UNREVIEWED_PRISMA_CONFIG', 'Review additional Prisma configuration before QR deployment.');
  }
  const directory = join(root, 'prisma/migrations');
  const names = readdirSync(directory, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name).sort();
  if (JSON.stringify(names) === JSON.stringify([...QR_MIGRATIONS, '20261219080000_add_notifications']))
    throw new DeploymentSafetyError('QR_STAGE_UNSUPPORTED', 'This QR runner supports only stages #8/#9. Notification stage #10 requires its versioned tooling; no migration/backfill was started.');
  if (JSON.stringify(names) !== JSON.stringify(QR_MIGRATIONS))
    throw new DeploymentSafetyError('LOCAL_CHAIN_MISMATCH', 'Expected the exact nine-migration QR chain.');
  const checksums = Object.fromEntries(names.map(name => [name,
    createHash('sha256').update(readFileSync(join(directory, name, 'migration.sql'))).digest('hex')]));
  if (!/^\s*provider\s*=\s*"postgresql"\s*$/m.test(readFileSync(join(directory, 'migration_lock.toml'), 'utf8')))
    throw new DeploymentSafetyError('PROVIDER_MISMATCH', 'Expected PostgreSQL migration provider.');
  const files = ['prisma/schema.prisma', 'prisma/migrations/migration_lock.toml', 'package.json', 'package-lock.json', 'prisma/qr-catalog-manifest.json',
    'prisma/qr-runtime-profile.mjs', 'docs/security/qr-runtime-profile-v1.json', 'docs/security/qr-runtime-profile-v1.approval.json',
    'scripts/inspect-database-security-profile.mjs', 'prisma/qr-schema-only.mjs', 'docs/security/qr-migration9-schema-only-decision.json',
    'prisma/qr-backfill-profile.mjs', 'docs/security/qr-backfill-profile-v1.json'];
  const snapshots = Object.fromEntries(files.map(name => [name, createHash('sha256').update(readFileSync(join(root, name))).digest('hex')]));
  return { names, checksums, snapshots };
}

export async function inspectQrHistory(db, plan, requireComplete = false, inspectCatalog = assertQrCatalog) {
  const rows = await db.$queryRaw`SELECT migration_name, checksum, finished_at, rolled_back_at
    FROM public._prisma_migrations ORDER BY migration_name`;
  const names = rows.map(row => row.migration_name);
  const complete = JSON.stringify(names) === JSON.stringify(QR_MIGRATIONS);
  const baseline = JSON.stringify(names) === JSON.stringify(SPRINT4_MIGRATIONS);
  if (!(complete || (!requireComplete && baseline)) || rows.some(row =>
    !row.finished_at || row.rolled_back_at || row.checksum !== plan.checksums[row.migration_name]))
    throw new DeploymentSafetyError('HISTORY_CONFLICT', 'QR requires verified Migration #8 and matching completed migration checksums.');
  const [baselineShape] = await db.$queryRaw`SELECT
    (SELECT count(*)::int FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid
      JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND a.attnum>0 AND NOT a.attisdropped AND
      ((c.relname='locations' AND a.attname='department_id') OR
       (c.relname='permission_scope_grants' AND a.attname='location_id'))) AS columns,
    (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relrowsecurity AND c.relname IN
        ('roles','permissions','user_roles','role_permissions','permission_scope_grants')) AS rls`;
  if (baselineShape?.columns !== 2 || baselineShape?.rls !== 5)
    throw new DeploymentSafetyError('BASELINE_SCHEMA_CONFLICT', 'Migration #8 columns or RBAC RLS invariants are missing.');
  await inspectCatalog(db, complete ? 9 : 8);
  return { pending: complete ? [] : [QR_MIGRATION] };
}
