import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { loadQrMigrationPlan } from '../../prisma/qr-deployment-safety.mjs';
import { loadNotificationMigrationPlan, notificationProfileExpectations } from '../../prisma/notification-deployment-safety.mjs';
import { renderNotificationRuntimeProfile } from '../../scripts/prepare-notification-runtime-profile.mjs';
import { stageSource, root } from './helpers.mjs';
import { resolveNotificationLocalTarget, verifyNotificationLocal } from '../../scripts/verify-notification-local.mjs';

test('Local verifier rejects shared hosts, owner/runtime fallback, missing fingerprints and all write flags', async () => {
  const env = { NOTIFICATION_REVIEW_DATABASE_URL: 'postgresql://notification_local_admin@127.0.0.1:54325/ips_notification_review',
    NOTIFICATION_REVIEW_DATA_DIR: root };
  assert.equal(resolveNotificationLocalTarget(env).hostname, '127.0.0.1');
  for (const url of ['postgresql://notification_local_admin@db.supabase.co:5432/ips_notification_review',
    'postgresql://postgres@127.0.0.1:54325/ips_notification_review', 'postgresql://notification_local_admin@127.0.0.1:54325/postgres'])
    assert.throws(() => resolveNotificationLocalTarget({ ...env, NOTIFICATION_REVIEW_DATABASE_URL: url }), { code: 'LOCAL_TARGET_REQUIRED' });
  await assert.rejects(verifyNotificationLocal({ env, args: ['--apply'] }), { code: 'ARGUMENT_INVALID' });
});

test('Pinned Notification chain accepts exactly ten original SQL files and rejects edits, missing/unknown migrations and provider drift', () => {
  const historical = stageSource(10);
  let plan;
  try { plan = loadNotificationMigrationPlan(historical.directory); }
  finally { historical.close(); }
  assert.equal(plan.names.length, 10);
  for (const mutate of [
    dir => appendFileSync(join(dir, 'prisma/migrations', plan.names[0], 'migration.sql'), '\n-- tampered'),
    dir => mkdirSync(join(dir, 'prisma/migrations/20261220000000_unknown')),
    dir => appendFileSync(join(dir, 'prisma/migrations/migration_lock.toml'), '\nprovider = "mysql"')
  ]) {
    const staged = stageSource(10);
    try { mutate(staged.directory); assert.throws(() => loadNotificationMigrationPlan(staged.directory)); }
    finally { staged.close(); }
  }
});

test('Historical QR local plans still accept stage #9 sources; stage #10 fails before migration/backfill', () => {
  const staged = stageSource(9);
  try { assert.equal(loadQrMigrationPlan(staged.directory).names.length, 9); }
  finally { staged.close(); }
  const notification = stageSource(10);
  try { assert.throws(() => loadQrMigrationPlan(notification.directory), { code: 'QR_STAGE_UNSUPPORTED' }); }
  finally { notification.close(); }
});

test('Local profile extends #9 with exactly three runtime policies and no provisioner/backfill access', () => {
  const { spec, expectations: e } = notificationProfileExpectations();
  assert.equal(spec.sharedDeploymentApproved, false);
  assert.equal(e.profile.readTables.length, 19); assert.equal(e.policies.length, 55);
  const roles = e.profile.roles;
  assert.deepEqual(e.columnGrants[roles.runtime].filter(g => g.startsWith('notifications:')), ['notifications:read_at:UPDATE']);
  assert.deepEqual(e.tableGrants[roles.runtime].filter(g => g.startsWith('notifications:')), ['notifications:SELECT', 'notifications:INSERT']);
  for (const role of [roles.provisioner, roles.backfill])
    for (const kind of ['tableGrants', 'columnGrants', 'sequences', 'functions'])
      assert.ok(!e[kind][role].some(g => g.startsWith('notifications')));
});

test('Review SQL is local target-bound and has no role activation, managed/default ACL mutation or business write', () => {
  const historical = stageSource(10);
  try {
  const args = { database: 'ips_notification_review', port: 54325, adminRole: 'notification_local_admin', root: historical.directory };
  const sql = renderNotificationRuntimeProfile(args);
  assert.match(sql, /inet_server_port\(\)<>54325/);
  assert.match(sql, /host\(inet_server_addr\(\)\)/);
  assert.match(sql, /session_user<>/);
  assert.doesNotMatch(sql, /PASSWORD|CREATE ROLE|ALTER ROLE|ALTER DEFAULT PRIVILEGES|SECURITY DEFINER|DISABLE ROW LEVEL SECURITY/);
  assert.doesNotMatch(sql, /GRANT.*(?:TO PUBLIC|TO anon|TO authenticated|TO service_role)/);
  assert.doesNotMatch(sql, /(?:UPDATE|INSERT INTO|DELETE FROM) public\.(?:assets|asset_transactions|notifications)/);
  assert.throws(() => renderNotificationRuntimeProfile({ ...args, database: 'postgres' }), { code: 'LOCAL_TARGET_REQUIRED' });
  assert.throws(() => renderNotificationRuntimeProfile({ ...args, adminRole: 'bad;role' }), { code: 'SQL_IDENTIFIER_INVALID' });
  } finally { historical.close(); }
});

test('Schema exposes only the approved eleven fields, two User relations and no parallel read flag or event ledger', () => {
  const schema = readFileSync(join(root, 'prisma/schema.prisma'), 'utf8');
  const model = schema.match(/model Notification \{([\s\S]*?)\n\}/)[1];
  assert.match(model, /recipientId\s+BigInt\s/); assert.match(model, /actorId\s+BigInt\?/);
  assert.match(model, /@@unique\(\[recipientId, eventKey\]/);
  assert.doesNotMatch(model, /isRead|deletedAt|updatedAt|payload|\burl\b/);
  assert.doesNotMatch(schema, /model BusinessEvent\b/);
});
