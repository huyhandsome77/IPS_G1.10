import assert from 'node:assert/strict';
import { realpathSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { inspectNotificationHistory, loadNotificationMigrationPlan } from '../../prisma/notification-deployment-safety.mjs';

// Explicit adapter for historical test fixtures: their client still seeds and
// diagnoses; business services receive a separate verified runtime credential.
// No DATABASE_URL fallback, database creation, privilege change or guard bypass.
export async function regressionRuntime(admin, adminUrl) {
  const raw = process.env.NOTIFICATION_REGRESSION_RUNTIME_URL;
  if (!raw) return undefined; // Preserve the historical runner outside this opt-in.
  assert.equal(process.env.NOTIFICATION_ALLOW_DB_WRITES, 'isolated-local-test');
  const url = new URL(raw), setup = new URL(adminUrl), cluster = new URL(process.env.NOTIFICATION_TEST_CLUSTER_URL);
  assert.equal(url.hostname, '127.0.0.1'); assert.equal(setup.hostname, '127.0.0.1');
  assert.equal(url.username, 'ips_app_runtime_v1'); assert.equal(setup.username, 'notification_local_admin');
  assert.equal(url.password, ''); assert.equal(setup.password, '');
  assert.equal(url.port, cluster.port); assert.equal(setup.port, cluster.port);
  assert.equal(url.pathname, setup.pathname); assert.match(url.pathname, /^\/ips_notification_[a-z0-9_]+$/);
  for (const value of [url, setup]) {
    assert.equal(value.hash, '');
    assert.ok([...value.searchParams].every(([key, content]) => key === 'schema' && content === 'public'));
    assert.ok(value.searchParams.getAll('schema').length <= 1);
  }
  const [server] = await admin.$queryRaw`SELECT current_setting('data_directory') AS directory,
    host(inet_server_addr()) AS host,inet_server_port() AS port,current_user AS role`;
  assert.equal(server.host, '127.0.0.1'); assert.equal(server.port, Number(cluster.port));
  assert.equal(server.role, 'notification_local_admin');
  assert.equal(realpathSync(server.directory), realpathSync(process.env.NOTIFICATION_TEST_DATA_DIR));
  assert.equal((await inspectNotificationHistory(admin, loadNotificationMigrationPlan(process.cwd()), { runtimeProfile: true })).profile.pass, true);
  const runtime = new PrismaClient({ datasourceUrl: raw, log: [] });
  try {
    const [identity] = await runtime.$queryRaw`SELECT current_user AS name,rolsuper,rolbypassrls,
      pg_has_role(current_user,'ips_migration_owner_v1','MEMBER') AS owner_member FROM pg_roles WHERE rolname=current_user`;
    assert.deepEqual(identity, { name: 'ips_app_runtime_v1', rolsuper: false, rolbypassrls: false, owner_member: false });
    return runtime;
  } catch (error) { await runtime.$disconnect(); throw error; }
}
