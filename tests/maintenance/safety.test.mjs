import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { stageSource, root } from '../notifications/helpers.mjs';
import { loadMaintenanceMigrationPlan, MAINTENANCE_MIGRATION } from '../../prisma/maintenance-deployment-safety.mjs';
import { loadNotificationMigrationPlan } from '../../prisma/notification-deployment-safety.mjs';
import { loadQrMigrationPlan } from '../../prisma/qr-deployment-safety.mjs';
import { cpSync } from 'node:fs';
import { renderMaintenanceRuntimeProfile } from '../../scripts/prepare-maintenance-runtime-profile.mjs';
import { resolveMaintenanceLocalTarget, verifyMaintenanceLocal } from '../../scripts/verify-maintenance-local.mjs';

test('Exact Maintenance chain rejects missing/extra/checksum/provider drift; historical runners reject #11 source', () => {
  assert.equal(loadMaintenanceMigrationPlan(root).names.length, 11);
  for (const mutation of [
    d => appendFileSync(join(d, 'prisma/migrations', MAINTENANCE_MIGRATION, 'migration.sql'), '\n-- drift'),
    d => mkdirSync(join(d, 'prisma/migrations/20261224000000_unknown')),
    d => appendFileSync(join(d, 'prisma/migrations/migration_lock.toml'), '\nprovider="mysql"')
  ]) {
    const staged = stageSource(10);
    try { cpSync(join(root, 'prisma/migrations', MAINTENANCE_MIGRATION), join(staged.directory, 'prisma/migrations', MAINTENANCE_MIGRATION), { recursive: true });
      mutation(staged.directory); assert.throws(() => loadMaintenanceMigrationPlan(staged.directory)); }
    finally { staged.close(); }
  }
  const missing = stageSource(10);
  try { assert.throws(() => loadMaintenanceMigrationPlan(missing.directory), { code: 'LOCAL_CHAIN_MISMATCH' });
    assert.equal(loadNotificationMigrationPlan(missing.directory).names.length, 10); }
  finally { missing.close(); }
  assert.throws(() => loadNotificationMigrationPlan(root), { code: 'LOCAL_CHAIN_MISMATCH' });
  assert.throws(() => loadQrMigrationPlan(root), { code: 'LOCAL_CHAIN_MISMATCH' });
});

test('Local verifier rejects shared/owner/default target, missing exact fingerprints and all write flags', async () => {
  const valid = { MAINTENANCE_REVIEW_DATABASE_URL: 'postgresql://maintenance_local_admin@127.0.0.1:54329/ips_maintenance_review', MAINTENANCE_REVIEW_DATA_DIR: root };
  assert.equal(resolveMaintenanceLocalTarget(valid).url.port, '54329');
  for (const value of [undefined, 'postgresql://maintenance_local_admin@db.supabase.co:54329/ips_maintenance_review',
    'postgresql://postgres@127.0.0.1:54329/ips_maintenance_review', 'postgresql://maintenance_local_admin@127.0.0.1:5432/ips_maintenance_review',
    'postgresql://maintenance_local_admin@127.0.0.1:54329/postgres'])
    assert.throws(() => resolveMaintenanceLocalTarget({ ...valid, MAINTENANCE_REVIEW_DATABASE_URL: value }), { code: 'LOCAL_TARGET_REQUIRED' });
  assert.throws(() => resolveMaintenanceLocalTarget({ DATABASE_URL: valid.MAINTENANCE_REVIEW_DATABASE_URL }), { code: 'LOCAL_TARGET_REQUIRED' });
  await assert.rejects(verifyMaintenanceLocal({ env: valid, args: ['--apply'] }), { code: 'ARGUMENT_INVALID' });
});

test('Review SQL is local-only, exact-history/fingerprint bound and changes only new objects', () => {
  const target = { database: 'ips_maintenance_review', port: 54329, dataDirectory: root, adminRole: 'maintenance_local_admin' };
  const sql = renderMaintenanceRuntimeProfile(target);
  assert.match(sql, /inet_server_port\(\) IS DISTINCT FROM 54329/);
  assert.match(sql, /data_directory/); assert.match(sql, /checksum/);
  assert.doesNotMatch(sql, /PASSWORD|CREATE ROLE|ALTER ROLE|SECURITY DEFINER|ALTER DEFAULT PRIVILEGES|DISABLE ROW LEVEL SECURITY/);
  assert.doesNotMatch(sql, /(?:UPDATE|INSERT INTO|DELETE FROM) public\./);
  assert.doesNotMatch(sql, /GRANT .* TO (?:anon|authenticated|service_role|PUBLIC)/);
  assert.equal((sql.match(/CREATE POLICY /g) ?? []).length, 16);
  assert.throws(() => renderMaintenanceRuntimeProfile({ ...target, database: 'postgres' }), { code: 'LOCAL_TARGET_REQUIRED' });
});
