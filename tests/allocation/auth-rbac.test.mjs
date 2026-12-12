import './register.mjs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AuthClient, AuthApiError, AuthRetryableFetchError } from '@supabase/auth-js';
import { loadMigrationPlan, CURRENT_MIGRATIONS, MIGRATIONS, SECURITY_MIGRATION } from '../../prisma/deployment-safety.mjs';
import { validateSecurityHistory, deploySecurity } from '../../prisma/migrate-security.mjs';
import { deployMigrations } from '../../prisma/migrate.mjs';
import { validateProvision, CODES, provision } from '../../scripts/security-provision.mjs';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const require = createRequire(import.meta.url);
const { NextRequest } = require('next/server');
const { AuthService } = require('../../src/modules/auth/auth.service.ts');
const { createAuthController } = require('../../src/modules/auth/auth.controller.ts');
const { databaseGrantSource } = require('../../src/lib/security/database-grants.ts');
const { RbacAllocationPolicy } = require('../../src/modules/asset-allocation/allocation.policy.ts');
const { requireAssetProfileWriteAuthorization } = require('../../src/modules/assets/asset-write-authorization.ts');
const { AssetRepository } = require('../../src/modules/assets/asset.repository.ts');
const { Prisma } = require('@prisma/client');
const request = (path, body) => new NextRequest('http://localhost/api/auth/' + path, {
  method: body === undefined ? 'GET' : 'POST', headers: { authorization: 'Bearer offline.signed.token', 'Content-Type': 'application/json' },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
const session = { access_token: 'offline.signed.token', refresh_token: 'offline-refresh', expires_in: 3600, expires_at: 2000000000 };
function harness({ error = null, grants = [], user = true } = {}) {
  const calls = [];
  const db = { user: { findFirst: async () => user ? { id: 9007199254740993n, fullName: 'Test user', email: 'user@example.invalid', departmentId: null } : null } };
  const client = () => ({ signInWithPassword: async input => { calls.push(['login', input]); return { data: { session }, error }; },
    refreshSession: async input => { calls.push(['refresh', input]); return { data: { session }, error }; },
    admin: { signOut: async (...args) => { calls.push(['logout', ...args]); return { error }; } } });
  const service = new AuthService(db, async () => 9007199254740993n, client, { load: async (_db, _user, permission) => grants.filter(g => g.permission === permission) });
  return { service, controller: createAuthController(service), calls, db };
}
test('Auth login/refresh return only verified mapped identity and a noncached session', async () => {
  const h = harness();
  for (const [method, body] of [['login', { email: 'user@example.invalid', password: 'test-only-password' }], ['refresh', { refreshToken: 'test-only-refresh' }]]) {
    const response = await h.controller[method](request(method, body));
    assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'no-store');
    const data = (await response.json()).data;
    assert.equal(data.user.id, '9007199254740993'); assert.equal(data.user.departmentId, null);
    assert.equal(data.accessToken, session.access_token); assert.equal(data.refreshToken, session.refresh_token);
    assert.equal(data.user.passwordHash, undefined);
  }
  assert.deepEqual(h.calls[1], ['refresh', { refresh_token: 'test-only-refresh' }]);
});
test('Official SDK password/refresh wire requests use fresh session clients and camelCase response mapping', async () => {
  const calls = []; let clients = 0;
  const h = harness();
  const service = new AuthService(h.db, async () => 9007199254740993n, () => {
    clients++;
    return new AuthClient({ url: 'https://offline.invalid/auth/v1', headers: { apikey: 'offline-public-key' },
      persistSession: false, autoRefreshToken: false, detectSessionInUrl: false,
      fetch: async (input, init) => {
        assert.ok(String(input).startsWith('https://offline.invalid/auth/v1/token?grant_type='));
        calls.push({ url: String(input), body: JSON.parse(init.body) });
        return Response.json({ ...session, token_type: 'bearer', user: { id: '00000000-0000-4000-8000-000000000015', aud: 'authenticated',
          email: 'user@example.invalid', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' } });
      } });
  });
  assert.equal((await service.login({ email: 'user@example.invalid', password: 'offline-password' })).accessToken, session.access_token);
  assert.equal((await service.refresh({ refreshToken: 'offline-refresh' })).refreshToken, session.refresh_token);
  assert.equal(clients, 2);
  assert.ok(calls[0].url.endsWith('grant_type=password')); assert.equal(calls[0].body.password, 'offline-password');
  assert.ok(calls[1].url.endsWith('grant_type=refresh_token')); assert.equal(calls[1].body.refresh_token, 'offline-refresh');
});
test('Auth refuses unmapped/inactive internal users rather than leaking provider session', async () => {
  const h = harness({ user: false });
  const response = await h.controller.login(request('login', { email: 'user@example.invalid', password: 'test-password' }));
  assert.equal(response.status, 401); assert.equal(response.headers.get('www-authenticate'), 'Bearer');
  assert.ok(!(await response.text()).includes('offline-refresh'));
});
for (const [name, error, status, code] of [
  ['invalid credentials', new AuthApiError('provider email/password detail must not leak', 400, 'invalid_credentials'), 401, 'AUTH_INVALID_CREDENTIALS'],
  ['rate limited', new AuthApiError('provider detail', 429, 'over_request_rate_limit'), 429, 'AUTH_RATE_LIMITED'],
  ['provider unavailable', new AuthRetryableFetchError('network details', 503), 503, 'AUTH_PROVIDER_UNAVAILABLE'],
]) test('Auth maps ' + name + ' safely', async () => {
  const h = harness({ error });
  const response = await h.controller.login(request('login', { email: 'user@example.invalid', password: 'test-password' }));
  assert.equal(response.status, status); const body = await response.json(); assert.equal(body.error.code, code);
  assert.ok(!JSON.stringify(body).includes(error.message));
});
test('Auth strict validation, malformed JSON and oversized payload never reach provider', async () => {
  const h = harness();
  for (const body of [{ email: 'invalid', password: 'test' }, { email: 'user@example.invalid', password: 'test', role: 'ADMIN' }])
    assert.equal((await h.controller.login(request('login', body))).status, 400);
  assert.equal((await h.controller.login(new NextRequest('http://localhost/api/auth/login', { method: 'POST', body: '{' }))).status, 400);
  assert.equal((await h.controller.login(request('login', { password: 'x'.repeat(17000) }))).status, 413);
  assert.equal((await h.controller.login(request('login', { password: '漢'.repeat(7000) }))).status, 413);
  assert.equal(h.calls.length, 0);
});
test('Logout uses the current JWT and local scope; me returns permission-specific grants without ADMIN bypass', async () => {
  const h = harness({ grants: [{ permission: 'asset.read', scope: 'SELF' }] });
  const logout = await h.controller.logout(request('logout', {})); assert.equal(logout.status, 200);
  assert.deepEqual(h.calls[0], ['logout', 'offline.signed.token', 'local']);
  const me = await h.controller.me(request('me')); assert.equal(me.status, 200);
  assert.deepEqual((await me.json()).data.permissions, [{ permission: 'asset.read', scopes: [{ type: 'SELF', departmentId: null }] }]);
  assert.deepEqual((await (await harness().controller.me(request('me'))).json()).data.permissions, []);
});
test('Database grant adapter uses its supplied client, exact parameters, all effective edges and shared locks', async () => {
  let sql; let params;
  const tx = { $queryRaw: async (parts, ...values) => { sql = parts.join('?'); params = values; return [{ roleCode: 'NVQLTS', scope: 'DEPARTMENT', departmentId: 3n }]; } };
  const result = await databaseGrantSource.load(tx, 15n, 'asset.read');
  assert.deepEqual(params, [15n, 'asset.read']);
  assert.ok(sql.includes('r.role_code AS "roleCode"'));
  for (const table of ['user_roles', 'role_permissions', 'roles', 'permissions', 'users']) assert.ok(sql.includes('public.' + table));
  for (const alias of ['ur', 'rp', 'g']) {
    assert.ok(sql.includes(alias + '.revoked_at IS NULL'));
    assert.ok(sql.includes(alias + '.expires_at > statement_timestamp()'));
  }
  assert.match(sql, /FOR SHARE OF g, ur, rp, r, p, u/);
  assert.deepEqual(result, [{ permission: 'asset.read', scope: 'DEPARTMENT', roleCode: 'NVQLTS', departmentId: 3n }]);
  assert.deepEqual(await databaseGrantSource.load({ $queryRaw: async () => [] }, 15n, 'asset.read'), []);
});
test('Missing permission tables and connectivity failures deny without leaking SQL', async () => {
  const missing = new Prisma.PrismaClientKnownRequestError('private SQL text', { code: 'P2010', clientVersion: '6.19.3', meta: { code: '42P01' } });
  await assert.rejects(databaseGrantSource.load({ $queryRaw: async () => { throw missing; } }, 1n, 'asset.read'), { statusCode: 503, code: 'AUTHORIZATION_NOT_CONFIGURED' });
  await assert.rejects(databaseGrantSource.load({ $queryRaw: async () => { throw new Error('database password must not leak'); } }, 1n, 'asset.read'), { statusCode: 503, code: 'AUTHORIZATION_UNAVAILABLE' });
});
test('Persisted scope grants retain exact permission separation and SELF read restrictions', async () => {
  const db = { $queryRaw: async (_parts, _id, permission) => permission === 'asset.read' ? [{ roleCode: 'NPT', scope: 'SELF', departmentId: null }] : [],
    user: { findFirst: async () => ({ id: 15n }) } };
  const policy = new RbacAllocationPolicy(databaseGrantSource);
  const read = await policy.authorize(db, 15n, 'asset.read');
  assert.deepEqual(read.assets, { OR: [{ AND: [{ custodianId: { not: null } }, { custodianId: 15n }] }] });
  await assert.rejects(policy.authorize(db, 15n, 'asset.create'), { code: 'FORBIDDEN' });
});
test('Profile creation requires ALL and profile mutations revalidate action scope after the row lock', async () => {
  const policy = { authorize: async () => ({ assets: { OR: [{ departmentId: 3n }] } }) };
  await assert.rejects(requireAssetProfileWriteAuthorization(15n, 'asset.create', {}, policy), { code: 'FORBIDDEN' });
  const events = [];
  const authorization = await requireAssetProfileWriteAuthorization(15n, 'asset.update', {}, { authorize: async () => ({ assets: {} }) });
  const tx = { $queryRaw: async () => events.push('asset-lock'), asset: { findFirst: async () => { events.push('scope-check'); return null; } } };
  const repository = new AssetRepository({ $transaction: async run => run(tx) });
  await assert.rejects(repository.updateAssetWithSpecificationsAndHistory(101n, { reason: 'test' }, 15n, [], {}, authorization), { code: 'ASSET_NOT_FOUND' });
  assert.deepEqual(events, ['asset-lock', 'scope-check']);
});
test('Profile delete refuses pending transactions before changing the asset/history', async () => {
  const tx = { $queryRaw: async () => [], asset: { findFirst: async () => ({ id: 101n, lifecycleStatus: 'IN_STOCK', custodianId: null, departmentId: null }) },
    assetTransactionItem: { findFirst: async () => ({ id: 1n }) } };
  const authorization = await requireAssetProfileWriteAuthorization(15n, 'asset.delete', tx, { authorize: async () => ({ assets: {} }) });
  const repository = new AssetRepository({ $transaction: async run => run(tx) });
  await assert.rejects(repository.softDeleteAssetWithHistory(101n, 15n, authorization), { code: 'ASSET_IN_USE' });
});
test('Security deploy history requires all five baseline checksums and no conflicting RBAC tables', async () => {
  // Preserve verification of the historical RBAC chain. Its deployment wrappers
  // must refuse the new Sprint 4 chain until separately reviewed for deployment.
  const plan = { names: [...CURRENT_MIGRATIONS], checksums: Object.fromEntries(CURRENT_MIGRATIONS.map(name => [name,
    createHash('sha256').update(readFileSync(new URL(`../../prisma/migrations/${name}/migration.sql`, import.meta.url))).digest('hex')])) };
  assert.throws(() => loadMigrationPlan(fileURLToPath(new URL('../../', import.meta.url))), { code: 'LOCAL_CHAIN_MISMATCH' });
  const rows = MIGRATIONS.map(migration_name => ({ migration_name, checksum: plan.checksums[migration_name], finished: true, rolled_back: false }));
  assert.deepEqual(plan.names, [...CURRENT_MIGRATIONS]);
  assert.deepEqual(validateSecurityHistory(rows, [], plan), { pending: [SECURITY_MIGRATION] });
  assert.throws(() => validateSecurityHistory(rows.slice(1), [], plan), /history/);
  assert.throws(() => validateSecurityHistory(rows, [{ tablename: 'roles' }], plan), /disagree/);
  const env = { DB_MIGRATION_TARGET: 'development', DB_MIGRATION_ALLOWED_HOST: 'test.invalid', DB_MIGRATION_ALLOWED_PORT: '5432',
    DB_MIGRATION_ALLOWED_DB_NAME: 'test', DB_MIGRATION_ALLOWED_DB_USER: 'test', DIRECT_URL: 'postgresql://test:offline@test.invalid:5432/test' };
  let spawned = false;
  await assert.rejects(deploySecurity({ env, preflight: async () => { throw new Error('must not run preflight'); },
    spawn: () => { spawned = true; }, log() {} }), { code: 'LOCAL_CHAIN_MISMATCH' });
  assert.equal(spawned, false);
  await assert.rejects(deployMigrations({ env, preflight: async () => { throw new Error('must not run old preflight'); },
    spawn: () => { spawned = true; }, log() {} }), { code: 'LOCAL_CHAIN_MISMATCH' });
  assert.equal(spawned, false);
  await assert.rejects(deploySecurity({ env, apply: true, preflight: async () => ({ pending: [...CURRENT_MIGRATIONS] }), spawn: () => { spawned = true; }, log() {} }), { code: 'LOCAL_CHAIN_MISMATCH' });
  assert.equal(spawned, false);
});
test('Provisioning accepts only explicit valid scopes, enforces role contract and rejects blocked/ADMIN grants', async () => {
  const input = { authUserId: '00000000-0000-4000-8000-000000000001', roleCode: 'NPT', roleName: 'Nguoi phu trach', grants: [{ permission: 'asset.read', scope: 'SELF' }] };
  assert.equal(validateProvision(input), input);
  // ADMIN and unknown roles must never be provisioned with business permissions.
  for (const roleCode of ['ADMIN', 'UNKNOWN_ROLE']) {
    assert.throws(() => validateProvision({ ...input, roleCode }), /contract|business/);
  }
  // NPT cannot be provisioned with ALL/DEPARTMENT asset.read or allocation/transfer create or recovery receive; blocked/reserved actions are rejected even for NVQLTS.
  for (const grants of [[{ permission: 'asset.read', scope: 'ALL' }], [{ permission: 'asset.read', scope: 'DEPARTMENT', departmentId: '3' }],
    [{ permission: 'asset.allocation.create', scope: 'SELF' }], [{ permission: 'asset.transfer.create', scope: 'SELF' }],
    [{ permission: 'asset.recovery.receive', scope: 'SELF' }]]) {
    assert.throws(() => validateProvision({ ...input, grants }));
  }
  const manager = { ...input, roleCode: 'NVQLTS', roleName: 'Nhan vien QLTS' };
  for (const grants of [[{ permission: 'asset.allocation.cancel', scope: 'ALL' }], [{ permission: 'asset.update', scope: 'ALL' }],
    [{ permission: 'asset.delete', scope: 'ALL' }], [{ permission: 'category.create', scope: 'ALL' }], [{ permission: 'model.create', scope: 'ALL' }],
    [{ permission: 'asset.create', scope: 'SELF' }], [{ permission: 'asset.read', scope: 'DEPARTMENT' }],
    [{ permission: 'asset.read', scope: 'ALL', departmentId: '3' }], [{ permission: 'asset.retirement.create', scope: 'ALL' }]])
    assert.throws(() => validateProvision({ ...manager, grants }));
  await assert.rejects(provision({ user: { findUnique: async () => null } }, input), /mapping/);
  await assert.rejects(provision({ user: { findUnique: async () => ({ id: 15n, isActive: true, authUserId: 'different-identity' }) } }, { ...input, userId: '15' }), /overwritten/);
  const { ENABLED_RUNTIME_PERMISSIONS } = require('../../src/lib/security/grants.ts');
  assert.deepEqual([...CODES].sort(), [...ENABLED_RUNTIME_PERMISSIONS].sort());
});
