import './register.mjs';
import { createRequire } from 'node:module';
import { generateKeyPairSync, sign } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AuthClient } from '@supabase/auth-js';
const load = createRequire(import.meta.url);
const { NextRequest } = load('next/server');
const { createSupabaseIdentityProvider, supabaseConfig } = load('../../src/lib/security/supabase.ts');
const { createAuthenticatedUserResolver, resolveAuthenticatedUserId } = load('../../src/lib/auth.ts');
const { RbacAllocationPolicy } = load('../../src/modules/asset-allocation/allocation.policy.ts');
const { compileScopes, loadScopes } = load('../../src/lib/security/grants.ts');
const { createAssetReadController } = load('../../src/modules/assets/asset-read.controller.ts');
const { AssetService } = load('../../src/modules/assets/asset.service.ts');
const { AssetRepository } = load('../../src/modules/assets/asset.repository.ts');
const { AllocationService } = load('../../src/modules/asset-allocation/allocation.service.ts');
const { AssetSearchSchema } = load('../../src/modules/asset-allocation/allocation.schema.ts');
const { fixture } = load('./fixture.cjs');
const { matches } = load('./where.cjs');
const uid = '00000000-0000-4000-8000-000000000015';
const origin = 'https://security-tests.supabase.co';
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
function token(changes = {}) {
  const claims = { sub: uid, iss: `${origin}/auth/v1`, aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + 300, ...changes };
  const content = [Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'offline-test' })).toString('base64url'), Buffer.from(JSON.stringify(claims)).toString('base64url')].join('.');
  return `${content}.${sign('RSA-SHA256', Buffer.from(content), privateKey).toString('base64url')}`;
}
function identity(accountChanges = {}, accountStatus = 200) {
  const requests = [];
  const provider = createSupabaseIdentityProvider(() => ({ url: origin, key: 'offline-publishable-key' }), (config) => new AuthClient({
    url: `${config.url}/auth/v1`, headers: { apikey: config.key }, persistSession: false, autoRefreshToken: false, detectSessionInUrl: false,
    fetch: async (input) => {
      const url = String(input); requests.push(url);
      if (url.endsWith('/.well-known/jwks.json')) return Response.json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'offline-test', alg: 'RS256', use: 'sig' }] });
      assert.ok(url.endsWith('/user'), 'Offline SDK tests never access an unrecognized URL');
      if (accountStatus !== 200) return Response.json({ msg: 'Test account unavailable' }, { status: accountStatus });
      return Response.json({ id: uid, aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z', ...accountChanges });
    },
  }));
  return { provider, requests };
}
test('official SDK validates a locally signed JWT against test JWKS, then checks current user', async () => {
  const f = identity(); assert.deepEqual(await f.provider.verify(token()), { subject: uid });
  assert.ok(f.requests.some((u) => u.endsWith('/user')));
});
for (const [name, changes] of [['expired', { exp: 1 }], ['issuer', { iss: 'https://wrong.invalid/auth/v1' }], ['audience', { aud: 'anon' }], ['future nbf', { nbf: Math.floor(Date.now() / 1000) + 600 }]])
  test(`verified JWT with invalid ${name} is rejected`, async () => {
    await assert.rejects(identity().provider.verify(token(changes)), { statusCode: 401, code: 'AUTH_INVALID_TOKEN' });
  });
test('official SDK rejects invalid signature, not just a decoded payload', async () => {
  const parts = token().split('.'); parts[1] = Buffer.from(JSON.stringify({ sub: uid, iss: `${origin}/auth/v1`, aud: 'authenticated', exp: 9999999999 })).toString('base64url');
  const f = identity(); await assert.rejects(f.provider.verify(parts.join('.')), { statusCode: 401 });
  assert.ok(!f.requests.some((u) => u.endsWith('/user')));
});
test('mismatched or currently banned Auth user rejected after JWT verification', async () => {
  for (const change of [{ id: '00000000-0000-4000-8000-000000000099' }, { banned_until: '2999-01-01T00:00:00Z' }])
    await assert.rejects(identity(change).provider.verify(token()), { statusCode: 401 });
});
test('official SDK account lookup rejects deleted user and classifies provider outage', async () => {
  await assert.rejects(identity({}, 401).provider.verify(token()), { statusCode: 401, code: 'AUTH_INVALID_TOKEN' });
  await assert.rejects(identity({}, 503).provider.verify(token()), { statusCode: 503, code: 'AUTH_PROVIDER_UNAVAILABLE' });
});
test('missing Supabase configuration fails closed without a network call', () => {
  assert.throws(() => supabaseConfig({}), { statusCode: 503, code: 'AUTH_NOT_CONFIGURED' });
  assert.throws(() => supabaseConfig({ SUPABASE_URL: 'http://remote.invalid', SUPABASE_ANON_KEY: 'test' }), { code: 'AUTH_NOT_CONFIGURED' });
});
test('internal user mapping uses verified sub, ignores x-user-id and never creates a user', async () => {
  let lookup;
  const resolver = createAuthenticatedUserResolver({ user: { findUnique: async (q) => { lookup = q; return { id: 15n, isActive: true }; } } }, identity().provider);
  const result = await resolver(new NextRequest('http://localhost/api/assets', { headers: { authorization: `Bearer ${token()}`, 'x-user-id': '10' } }));
  assert.equal(result, 15n); assert.deepEqual(lookup.where, { authUserId: uid });
});
for (const user of [null, { id: 15n, isActive: false }]) test(`verified user mapping ${user ? 'inactive' : 'missing'} denied`, async () => {
  const resolver = createAuthenticatedUserResolver({ user: { findUnique: async () => user } }, identity().provider);
  await assert.rejects(resolver(new NextRequest('http://localhost/api/assets', { headers: { authorization: `Bearer ${token()}` } })), { code: 'AUTH_REQUIRED', statusCode: 401 });
});
test('no runtime identity header bypass in production OR development', async () => {
  const previous = process.env.NODE_ENV;
  try {
    for (const env of ['production', 'development', 'test']) {
      process.env.NODE_ENV = env;
      await assert.rejects(resolveAuthenticatedUserId(new NextRequest('http://localhost/api/assets', { headers: { 'x-user-id': '15' } })), { statusCode: 401, code: 'AUTH_REQUIRED' });
    }
  } finally { if (previous === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previous; }
});
function securityFixture(grants) {
  const f = fixture();
  const source = { load: async (_db, actor, permission) => grants(actor, permission) };
  return { ...f, source, policy: new RbacAllocationPolicy(source) };
}
const grant = (permission, scope, departmentId) => ({ permission, scope, ...(departmentId !== undefined ? { departmentId } : {}) });
for (const scope of ['ALL', 'DEPARTMENT', 'SELF']) test(`scope ${scope} compiles per-permission predicates`, async () => {
  const f = securityFixture((_actor, p) => [grant(p, scope, scope === 'DEPARTMENT' ? 3n : undefined)]);
  const access = await f.policy.authorize(f.db, 15n, 'asset.read');
  assert.equal(matches({ id: 1n, departmentId: 3n, custodianId: 15n }, access.assets), true);
  assert.equal(matches({ id: 2n, departmentId: 9n, custodianId: 99n }, access.assets), scope === 'ALL');
});
test('department tree expands active descendants; cycles and invalid grants fail closed', async () => {
  const f = securityFixture((_actor, p) => [grant(p, 'DEPARTMENT_TREE', 3n)]);
  f.state.departments = [{ id: 3n, parentId: null, isActive: true }, { id: 4n, parentId: 3n, isActive: true }, { id: 5n, parentId: 4n, isActive: true }];
  const access = await f.policy.authorize(f.db, 15n, 'asset.read');
  assert.equal(matches({ departmentId: 5n }, access.assets), true);
  assert.equal(matches({ departmentId: 9n }, access.assets), false);
  f.state.departments[0].parentId = 5n;
  await assert.rejects(f.policy.authorize(f.db, 15n, 'asset.read'), { code: 'INVALID_SECURITY_GRANT' });
});
test('union grants stay attached to the requested permission; missing permission/scope never means ALL', async () => {
  const f = securityFixture((_actor, p) => p === 'asset.read' ? [grant(p, 'DEPARTMENT', 3n), grant(p, 'SELF')] : []);
  const access = await f.policy.authorize(f.db, 15n, 'asset.read');
  assert.equal(matches({ departmentId: 3n, custodianId: null }, access.assets), true);
  assert.equal(matches({ departmentId: 9n, custodianId: 15n }, access.assets), true);
  await assert.rejects(f.policy.authorize(f.db, 15n, 'asset.allocation.create'), { code: 'FORBIDDEN' });
  for (const bad of [{ permission: 'asset.read' }, grant('asset.read', 'DEPARTMENT'), grant('asset.allocation.create', 'ALL')])
    await assert.rejects(loadScopes(f.db, { load: async () => [bad] }, 15n, 'asset.read'), { statusCode: 403 });
  assert.equal(matches({ id: 1n }, compileScopes(15n, { all: false, self: false, departments: [] }).assets), false);
});
test('Mode B intersects asset.read AND allocation.read scope before list/count', async () => {
  const f = securityFixture((_actor, p) => [grant(p, p === 'asset.read' ? 'ALL' : 'SELF')]);
  f.state.asset.custodianId = 15n; f.state.extraAssets.push({ ...structuredClone(f.state.asset), id: 102n, custodianId: 99n });
  const result = await new AllocationService(f.db, f.policy, f.notifications).searchAssets(15n, AssetSearchSchema.parse({}));
  assert.equal(result.pagination.total, 1); assert.deepEqual(result.data.map((a) => a.id), ['101']);
});
function linkedPending(f) {
  const snapshot = { ...f.state.asset, transactionItems: [] };
  f.state.asset.transactionItems = [{ ...f.state.item, transaction: { ...f.state.header, items: [{ ...f.state.item, asset: snapshot }] } }];
}
test('SELF recipient can see and receive the designated PENDING warehouse asset without warehouse listing', async () => {
  const f = securityFixture((_actor, p) => [grant(p, 'SELF')]); linkedPending(f);
  const svc = new AllocationService(f.db, f.policy, f.notifications);
  assert.equal((await svc.detail(15n, 501n, true)).id, '501');
  assert.equal((await svc.list(15n, { page: 1, limit: 20 }, true)).pagination.total, 1);
  assert.deepEqual((await svc.searchAssets(15n, AssetSearchSchema.parse({}))).data, []);
  assert.equal((await svc.receipt(15n, 501n, { result: 'RECEIVED', conditionAfter: 'GOOD' })).status, 'COMPLETED');
});
test('deliverer/ADMIN label never permits substitute receipt', async () => {
  const f = securityFixture((_actor, p) => [grant(p, 'ALL')]); linkedPending(f);
  f.state.users[0].role = 'ADMIN';
  await assert.rejects(new AllocationService(f.db, f.policy, f.notifications).receipt(10n, 501n, { result: 'RECEIVED', conditionAfter: 'GOOD' }), { code: 'RECEIPT_FORBIDDEN' });
});
test('representative needs explicit represent AND receive grants, membership alone is insufficient', async () => {
  let represent = false;
  const f = securityFixture((_actor, p) => p === 'asset.handover.receive' ? [grant(p, 'SELF')] : represent ? [grant(p, 'DEPARTMENT', 3n)] : []);
  const context = { assetId: 101n, departmentId: 3n, custodianId: 15n, locationId: 8n };
  await assert.rejects(f.policy.validateDestination(f.db, 10n, 15n, 3n, 8n, 'DEPARTMENT', context), { code: 'FORBIDDEN' });
  represent = true; await f.policy.validateDestination(f.db, 10n, 15n, 3n, 8n, 'DEPARTMENT', context);
  f.state.users[1].departmentId = 4n;
  await assert.rejects(f.policy.validateDestination(f.db, 10n, 15n, 3n, 8n, 'DEPARTMENT', context), { code: 'AUTHORITY_FORBIDDEN' });
});
test('different designated deliverer requires deliver permission and transaction scope', async () => {
  let deliver = false;
  const f = securityFixture((_actor, p) => deliver ? [grant(p, 'DEPARTMENT', 3n)] : []);
  const context = { assetId: 101n, departmentId: 3n, custodianId: 15n, locationId: 8n };
  await assert.rejects(f.policy.validateHandover(f.db, 15n, 10n, context), { code: 'FORBIDDEN' });
  deliver = true; await f.policy.validateHandover(f.db, 15n, 10n, context);
  await assert.rejects(f.policy.validateHandover(f.db, 15n, 10n, { ...context, departmentId: 9n }), { code: 'AUTHORITY_FORBIDDEN' });
});
test('all real legacy GET modes deny anonymous/x-user-id requests before data access', async () => {
  const collection = load('../../src/app/api/assets/route.ts'); const detail = load('../../src/app/api/assets/[id]/route.ts');
  for (const suffix of ['', '?assetCode=PRIVATE', '?assetCode=PRIVATE&page=1', '?locationId=8'])
    assert.equal((await collection.GET(new NextRequest(`http://localhost/api/assets${suffix}`, { headers: { 'x-user-id': '10' } }))).status, 401);
  assert.equal((await detail.GET(new NextRequest('http://localhost/api/assets/101'), { params: Promise.resolve({ id: '101' }) })).status, 401);
});
test('legacy authorized list/code/numeric ID preserve shapes and cannot escape SELF scope', async () => {
  const f = securityFixture((_actor, p) => [grant(p, 'SELF')]);
  f.state.asset.custodianId = 15n;
  f.state.extraAssets.push({ ...structuredClone(f.state.asset), id: 102n, assetCode: 'PRIVATE', custodianId: 99n });
  const reads = createAssetReadController(new AssetService(new AssetRepository(f.db)), f.policy, f.db, async () => 15n);
  const list = await reads.collection(new NextRequest('http://localhost/api/assets')); const json = await list.json();
  assert.deepEqual(json.data.map((a) => a.id), ['101']); assert.equal(json.pagination, undefined);
  const single = await reads.collection(new NextRequest('http://localhost/api/assets?assetCode=TS101')); assert.equal((await single.json()).data.id, '101');
  assert.equal((await reads.collection(new NextRequest('http://localhost/api/assets?assetCode=PRIVATE'))).status, 404);
  assert.equal((await reads.detail(new NextRequest('http://localhost/api/assets/102'), { params: Promise.resolve({ id: '102' }) })).status, 404);
});

test('legacy profile writes stay denied until their own permission mapping is approved', async () => {
  const { requireAssetProfileWriteAuthorization } = load('../../src/modules/assets/asset-write-authorization.ts');
  await assert.rejects(requireAssetProfileWriteAuthorization(), { statusCode: 403, code: 'AUTHORIZATION_NOT_CONFIGURED' });
});

test('real policy rejects create outside asset scope and revoked grant on write without mutations', async () => {
  const f = securityFixture((_actor, p) => [grant(p, 'DEPARTMENT', 3n)]);
  const dto = { mode: 'DRAFT', assetId: '101', allocationType: 'INDIVIDUAL', custodianId: '15', locationId: '8' };
  await assert.rejects(new AllocationService(f.db, f.policy, f.notifications).create(10n, dto), { code: 'ASSET_NOT_FOUND' });
  assert.ok(!f.calls.some((c) => ['header.create', 'asset.update', 'history.create'].includes(c[0])));
  const denied = securityFixture(() => []);
  await assert.rejects(new AllocationService(denied.db, denied.policy, denied.notifications).receipt(15n, 501n, { result: 'RECEIVED', conditionAfter: 'GOOD' }), { code: 'FORBIDDEN' });
  assert.ok(!denied.calls.some((c) => ['header.update', 'asset.update', 'history.create'].includes(c[0])));
});

test('target department and designated deliverer can see PENDING without gaining warehouse asset scope', async () => {
  for (const [actor, scope] of [[15n, 'DEPARTMENT'], [10n, 'SELF']]) {
    const f = securityFixture((_actor, p) => [grant(p, scope, scope === 'DEPARTMENT' ? 3n : undefined)]);
    f.state.item.toDepartmentId = 3n; linkedPending(f);
    const svc = new AllocationService(f.db, f.policy, f.notifications);
    assert.equal((await svc.detail(actor, 501n, true)).id, '501');
    assert.equal((await svc.list(actor, { page: 1, limit: 20 }, true)).pagination.total, 1);
    assert.equal((await svc.history(actor, 'TS101', { page: 1, limit: 20, sortOrder: 'desc' })).pagination.total, 1);
    assert.equal((await svc.searchAssets(actor, AssetSearchSchema.parse({}))).pagination.total, 0);
  }
});
