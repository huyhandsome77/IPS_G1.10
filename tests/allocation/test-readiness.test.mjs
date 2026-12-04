import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { inspectLocalTestReadiness, localTestTarget } from '../../scripts/allocation-test-readiness.mjs';
import { MIGRATIONS } from '../../prisma/deployment-safety.mjs';
const env = { SPRINT3_TEST_DATABASE_URL: 'postgresql://test:offline@localhost/ips_sprint3_test?schema=public',
  SPRINT3_ALLOW_DB_WRITES: 'isolated-local-test' };

test('readiness never uses application DATABASE_URL or opens a client without both guards', async () => {
  for (const configuration of [{ DATABASE_URL: env.SPRINT3_TEST_DATABASE_URL },
    { SPRINT3_TEST_DATABASE_URL: env.SPRINT3_TEST_DATABASE_URL },
    { ...env, SPRINT3_ALLOW_DB_WRITES: 'true' }])
    await assert.rejects(inspectLocalTestReadiness(configuration, () => { throw new Error('Client must not be opened'); }),
      (error) => ['TEST_DATABASE_NOT_CONFIGURED', 'WRITE_AUTHORIZATION_REQUIRED'].includes(error.code));
});

test('readiness rejects shared targets, wrong database and connection overrides before SQL', () => {
  for (const url of ['postgresql://test:offline@shared.invalid/ips_sprint3_test',
    'postgresql://test:offline@localhost/postgres', 'postgresql://test:offline@localhost/ips_sprint3_test?host=shared.invalid',
    'postgresql://test:offline@localhost/ips_sprint3_test?schema=public&schema=public',
    'postgresql://test:offline@localhost/ips_sprint3_test#override', 'https://localhost/ips_sprint3_test'])
    assert.throws(() => localTestTarget({ ...env, SPRINT3_TEST_DATABASE_URL: url }), { code: 'INVALID_TEST_TARGET' });
});

function database(changes = {}) {
  let sequence = 0; const calls = []; let disconnected = 0;
  const factory = () => {
    const pid = ++sequence;
    return { $disconnect: async () => { disconnected++; }, $transaction: async (run) => run({
      $executeRaw: async (parts) => { const sql = parts.join('?'); assert.match(sql, /^SET (TRANSACTION READ ONLY|LOCAL statement_timeout)/); calls.push(sql); },
      $queryRaw: async (parts) => {
        const sql = parts.join('?'); assert.match(sql, /^SELECT /); calls.push(sql);
        if (sql.includes('pg_backend_pid')) return [{ pid, database_name: 'ips_sprint3_test', version: 170011, read_only: 'on', ...changes.session }];
        if (sql.includes('_prisma_migrations')) return changes.history ?? MIGRATIONS.map((name) => ({ migration_name: name,
          checksum: createHash('sha256').update(readFileSync(new URL(`../../prisma/migrations/${name}/migration.sql`, import.meta.url))).digest('hex'), finished: true, rolled_back: false }));
        if (sql.includes('pg_class')) return ['users', 'departments', 'locations', 'asset_categories', 'manufacturers', 'asset_models', 'assets',
          'asset_spec_definitions', 'asset_specifications', 'asset_histories', 'asset_transactions', 'asset_transaction_items'].map((name) => ({ name }));
        if (sql.includes('pg_constraint')) return [{ auth_pk_uuid: true, mapping_fk: true, ...changes.auth }];
        throw new Error('Unexpected SQL');
      },
    }) };
  };
  return { factory, calls, disconnected: () => disconnected };
}

test('readiness metadata harness uses READ ONLY on three clients and all five checksums', async () => {
  const f = database(); const result = await inspectLocalTestReadiness(env, f.factory);
  assert.equal(result.status, 'READY_READ_ONLY'); assert.equal(result.independentConnections, 3);
  assert.equal(f.calls.filter((sql) => sql === 'SET TRANSACTION READ ONLY').length, 3);
  assert.equal(f.disconnected(), 3);
});

for (const [name, change, code] of [
  ['wrong version', { session: { version: 160000 } }, 'POSTGRESQL_17_REQUIRED'],
  ['read write transaction', { session: { read_only: 'off' } }, 'READ_ONLY_TARGET_MISMATCH'],
  ['missing chain', { history: [] }, 'MIGRATION_CHAIN_NOT_READY'],
  ['missing auth FK', { auth: { mapping_fk: false } }, 'AUTH_UUID_PREREQUISITE_MISSING'],
  ['reused connection PID', { session: { pid: 1 } }, 'THREE_INDEPENDENT_CONNECTIONS_REQUIRED'],
]) test(`readiness ${name} fails closed without mutations`, async () => {
  const f = database(change); await assert.rejects(inspectLocalTestReadiness(env, f.factory), { code });
  assert.equal(f.disconnected(), 3);
});
