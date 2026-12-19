import { PrismaClient } from '@prisma/client';
import { mkdtempSync, mkdirSync, cpSync, realpathSync, rmSync } from 'node:fs';
import { join, resolve, dirname, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { NOTIFICATION_MIGRATIONS } from '../../prisma/notification-deployment-safety.mjs';

const require = createRequire(import.meta.url);
export const root = realpathSync('.');
export function stageSource(count) {
  const directory = mkdtempSync(join(tmpdir(), 'ips-notification-stage-'));
  mkdirSync(join(directory, 'prisma/migrations'), { recursive: true });
  for (const name of ['package.json', 'package-lock.json', 'prisma/schema.prisma', 'prisma/migrations/migration_lock.toml'])
    cpSync(join(root, name), join(directory, name));
  for (const name of NOTIFICATION_MIGRATIONS.slice(0, count))
    cpSync(join(root, 'prisma/migrations', name), join(directory, 'prisma/migrations', name), { recursive: true });
  // Files snapshotted by historical QR tooling. No environment/credentials copied.
  for (const name of ['scripts', 'docs/security']) cpSync(join(root, name), join(directory, name), { recursive: true });
  for (const name of ['qr-catalog-manifest.json', 'qr-runtime-profile.mjs', 'qr-schema-only.mjs', 'qr-backfill-profile.mjs'])
    cpSync(join(root, 'prisma', name), join(directory, 'prisma', name));
  return { directory, close() {
    if (dirname(resolve(directory)) !== resolve(tmpdir()) || !basename(directory).startsWith('ips-notification-stage-'))
      throw Error('Unsafe isolated staging cleanup');
    rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  } };
}

export async function connectCluster(env = process.env) {
  if (env.NOTIFICATION_ALLOW_DB_WRITES !== 'isolated-local-test') throw Error('Explicit isolated-local-test acknowledgement required.');
  const url = new URL(env.NOTIFICATION_TEST_CLUSTER_URL);
  if (url.protocol !== 'postgresql:' || url.hostname !== '127.0.0.1' || url.pathname !== '/postgres'
    || !url.port || url.hash || url.search || url.username !== 'notification_local_admin' || url.password)
    throw Error('Only the dedicated loopback Notification cluster is supported.');
  const cluster = new PrismaClient({ datasourceUrl: url.toString(), log: [] });
  const [server] = await cluster.$queryRaw`SELECT current_setting('data_directory') AS directory,
    host(inet_server_addr()) AS host, inet_server_port() AS port, current_user AS role`;
  if (!env.NOTIFICATION_TEST_DATA_DIR || realpathSync(server.directory) !== realpathSync(env.NOTIFICATION_TEST_DATA_DIR)
    || server.host !== '127.0.0.1' || server.port !== Number(url.port) || server.role !== 'notification_local_admin') {
    await cluster.$disconnect(); throw Error('Isolated server fingerprint mismatch.');
  }
  for (const role of ['anon', 'authenticated', 'service_role'])
    await cluster.$executeRawUnsafe(`DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='${role}') THEN CREATE ROLE ${role} NOLOGIN; END IF; END $$`);
  return { cluster, url, bin: env.NOTIFICATION_TEST_PG_BIN };
}

export async function createDatabase(harness, suffix) {
  if (!/^[a-z0-9_]+$/.test(suffix)) throw Error('Invalid isolated database suffix');
  const name = 'ips_notification_' + suffix + '_' + Date.now();
  await harness.cluster.$executeRawUnsafe(`CREATE DATABASE ${name}`);
  const url = new URL(harness.url); url.pathname = '/' + name;
  const db = new PrismaClient({ datasourceUrl: url.toString(), log: [] });
  await db.$executeRawUnsafe('CREATE SCHEMA auth');
  await db.$executeRawUnsafe('CREATE TABLE auth.users(id UUID PRIMARY KEY)');
  return { name, url, db, async close() {
    await db.$disconnect();
    if (!/^ips_notification_[a-z0-9_]+$/.test(name)) throw Error('Unsafe database cleanup');
    await harness.cluster.$executeRawUnsafe(`DROP DATABASE ${name} WITH (FORCE)`);
  } };
}

export function migrate(target, count) {
  const staged = stageSource(count);
  try {
    const result = spawnSync(process.execPath, [require.resolve('prisma/build/index.js'), 'migrate', 'deploy', '--schema', join(staged.directory, 'prisma/schema.prisma')], {
      cwd: tmpdir(), env: { ...process.env, DATABASE_URL: target.url.toString(), DIRECT_URL: target.url.toString() },
      windowsHide: true, encoding: 'utf8', timeout: 90000
    });
    if (result.status !== 0) throw Error('Isolated Prisma migration failed: ' + result.stderr);
  } finally { staged.close(); }
}

export function executeProfile(harness, target, sql, extraEnv = {}) {
  const result = spawnSync(join(harness.bin, 'psql.exe'), ['--no-psqlrc', '--set', 'ON_ERROR_STOP=1', '--quiet'], {
    input: sql, windowsHide: true, timeout: 60000, encoding: 'utf8',
    env: { ...process.env, PGHOST: '127.0.0.1', PGPORT: harness.url.port, PGDATABASE: target.name,
      PGUSER: 'notification_local_admin', PGPASSWORD: '', PGOPTIONS: '', ...extraEnv }
  });
  if (result.status !== 0) throw Error('Local profile SQL failed: ' + result.stderr);
}
