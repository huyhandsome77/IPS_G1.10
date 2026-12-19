import './register.mjs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { responseContracts, transactionContract, searchContract } from './contracts.mjs';
const load = createRequire(import.meta.url);
const { fixture } = load('./fixture.cjs');
const { AllocationService } = load('../../src/modules/asset-allocation/allocation.service.ts');
const { createAllocationController } = load('../../src/modules/asset-allocation/allocation.controller.ts');
const { AssetSearchSchema, isFilteredAssetSearch, CreateAllocationSchema } = load('../../src/modules/asset-allocation/allocation.schema.ts');
const { mapTransaction, mapAssetSearch } = load('../../src/modules/asset-allocation/allocation.mapper.ts');
const { createAuthenticatedUserResolver } = load('../../src/lib/auth.ts');
const { AppError } = load('../../src/lib/errors.ts');
const { Prisma } = load('@prisma/client');
const { NextRequest } = load('next/server');
const query = (s) => AssetSearchSchema.parse(s);
const service = (f) => new AllocationService(f.db, f.policy, f.notifications);
const draft = CreateAllocationSchema.parse({ mode: 'DRAFT', assetId: '101', allocationType: 'INDIVIDUAL', custodianId: '15', locationId: '8' });
function assigned() {
  const f = fixture(); Object.assign(f.state.asset, { custodianId: 15n, departmentId: 3n, locationId: 8n, lifecycleStatus: 'IN_USE' });
  return f;
}
function receipt(f, id, date, changes = {}, header = {}) {
  return { id: BigInt(id), transactionId: BigInt(id), assetId: f.state.asset.id,
    toCustodianId: f.state.asset.custodianId, toDepartmentId: f.state.asset.departmentId, toLocationId: f.state.asset.locationId,
    asset: f.state.asset, ...changes,
    transaction: { ...f.state.header, id: BigInt(id), status: 'COMPLETED', receiptResult: 'RECEIVED',
      receivedAt: new Date(date), items: [{ asset: f.state.asset }], ...header } };
}
for (const [params, expected] of [['', false], ['assetCode=TS101', false], ['page=1&assetCode=TS101', true],
  ['assetCode=TS101&page=1', true], ['limit=20', true], ['unknown=x', true], ['assetCode=A&assetCode=B', true]]) {
  test(`deterministic legacy/search dispatch: ${params || '(empty)'}`, () => assert.equal(isFilteredAssetSearch(new URLSearchParams(params)), expected));
}
for (const filters of [{ departmentId: '3' }, { locationId: '8' }, { custodianId: '15' }, { allocationStatus: 'ALLOCATED' },
  { page: '1', limit: '20' }, { departmentId: '3', locationId: '8', custodianId: '15', allocationStatus: 'ALLOCATED', search: 'lap' }]) {
  test(`exact assetCode AND filters: ${JSON.stringify(filters)}`, async () => {
    const f = assigned(); const result = await service(f).searchAssets(10n, query({ assetCode: 'ts101', ...filters }));
    assert.equal(result.data.length, 1); assert.equal(result.pagination.total, 1); assert.equal(result.data[0].assetCode, 'TS101');
    responseContracts.assetSearch.parse({ success: true, ...result });
    const list = f.calls.find(([n]) => n === 'asset.findMany')[1];
    assert.deepEqual(list.where, f.calls.find(([n]) => n === 'asset.count')[1].where);
  });
}
test('filtered assetCode is exact, no matches returns empty paginated data', async () => {
  const f = assigned();
  for (const q of [{ assetCode: 'TS10' }, { assetCode: 'TS101', locationId: '99' }, { assetCode: 'TS101', departmentId: '4' }]) {
    const result = await service(f).searchAssets(10n, query(q)); assert.deepEqual(result.data, []); assert.equal(result.pagination.total, 0);
  }
});
test('scope filters list/count before pagination; denied asset never appears', async () => {
  const f = assigned(); f.state.extraAssets.push({ ...structuredClone(f.state.asset), id: 102n, assetCode: 'PRIVATE' });
  const result = await service(f).searchAssets(10n, query({ page: '1', limit: '1' }));
  assert.deepEqual(result.data.map((a) => a.id), ['101']); assert.equal(result.pagination.total, 1);
  const second = await service(f).searchAssets(10n, query({ page: '2', limit: '1' })); assert.deepEqual(second.data, []);
  assert.equal((await service(f).searchAssets(10n, query({ assetCode: 'PRIVATE' }))).pagination.total, 0);
});
test('filtered search API accepts code plus filters and rejects invalid/duplicate query strictly', async () => {
  const f = assigned(); const svc = service(f);
  // This injection isolates controller tests from the application's global DB client.
  const controller = createAllocationController({ authorize: async () => {}, searchAssets: svc.searchAssets.bind(svc) }, async () => 10n);
  const good = await controller.assetSearch(new NextRequest('http://localhost/api/assets?assetCode=TS101&locationId=8&page=1&limit=20'));
  assert.equal(good.status, 200); responseContracts.assetSearch.parse(await good.json());
  for (const qs of ['page=0', 'limit=101', 'assetCode=', 'scope=ALL', 'page=1&page=2'])
    assert.equal((await controller.assetSearch(new NextRequest(`http://localhost/api/assets?${qs}`))).status, 400);
});
test('assignmentStartedAt chooses latest matching completed received receipt, stable date/id order', async () => {
  const f = assigned();
  f.state.receipts.push(receipt(f, 1, '2026-12-01T00:00:00Z'), receipt(f, 2, '2026-12-02T00:00:00Z'),
    receipt(f, 3, '2026-12-03T00:00:00Z', {}, { status: 'CANCELLED', receiptResult: 'NOT_RECEIVED' }),
    receipt(f, 4, '2026-12-04T00:00:00Z', {}, { status: 'PENDING' }),
    receipt(f, 5, '2026-12-04T00:00:00Z', {}, { status: 'DRAFT' }));
  const result = await service(f).searchAssets(10n, query({}));
  assert.equal(result.data[0].assignmentStartedAt, '2026-12-02T00:00:00.000Z');
  const q = f.calls.find(([n]) => n === 'receipts')[1];
  assert.deepEqual(q.orderBy, [{ transaction: { receivedAt: 'desc' } }, { transactionId: 'desc' }, { id: 'desc' }]);
});
test('API filtered search returns the effective receipt timestamp and a full paginated DTO', async () => {
  const f = assigned(); f.state.receipts.push(receipt(f, 1, '2026-12-02T00:00:00Z'));
  const svc = service(f);
  const c = createAllocationController({ authorize: async () => {}, searchAssets: svc.searchAssets.bind(svc) }, async () => 10n);
  const response = await c.assetSearch(new NextRequest('http://localhost/api/assets?assetCode=TS101&allocationStatus=ALLOCATED'));
  const json = await response.json(); responseContracts.assetSearch.parse(json);
  assert.equal(json.data[0].assignmentStartedAt, '2026-12-02T00:00:00.000Z');
});
for (const change of [{ toCustodianId: 99n }, { toDepartmentId: 4n }, { toLocationId: 9n }]) {
  test(`assignmentStartedAt ignores former responsibility ${JSON.stringify(change, (_, v) => typeof v === 'bigint' ? String(v) : v)}`, async () => {
    const f = assigned(); f.state.receipts.push(receipt(f, 1, '2026-12-01T00:00:00Z'), receipt(f, 2, '2026-12-02T00:00:00Z', change));
    assert.equal((await service(f).searchAssets(10n, query({}))).data[0].assignmentStartedAt, '2026-12-01T00:00:00.000Z');
  });
}
test('unassigned/missing/hidden history returns null and cannot leak transaction timestamp', async () => {
  const f = fixture(); let result = await service(f).searchAssets(10n, query({}));
  assert.equal(result.data[0].assignmentStartedAt, null); assert.equal(f.calls.filter(([n]) => n === 'receipts').length, 0);
  f.state.asset.custodianId = 15n;
  assert.equal((await service(f).searchAssets(10n, query({}))).data[0].assignmentStartedAt, null);
  f.state.receipts.push(receipt(f, 1, '2026-12-01T00:00:00Z', {}, { createdBy: 999n }));
  assert.equal((await service(f).searchAssets(10n, query({}))).data[0].assignmentStartedAt, null);
});
test('assignment timestamp is loaded once for a whole page, not once per asset', async () => {
  const f = assigned(); f.scope.assets = {};
  f.state.extraAssets.push({ ...structuredClone(f.state.asset), id: 102n, assetCode: 'TS102' });
  await service(f).searchAssets(10n, query({})); assert.equal(f.calls.filter(([n]) => n === 'receipts').length, 1);
  assert.equal(f.calls.find(([n]) => n === 'receipts')[1].where.OR.length, 2);
});
test('response contracts fail on wrong history shape, missing field, numeric bigint or invalid timestamps', () => {
  const f = fixture(); const dto = mapTransaction(f.hydrate());
  const bad = [{ ...dto, status: undefined }, { ...dto, id: 501 }, { ...dto, receivedAt: 'yesterday' }, { ...dto, from: undefined }];
  for (const value of bad) assert.equal(transactionContract.safeParse(value).success, false);
  assert.equal(responseContracts.history.safeParse({ success: true, data: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } }).success, false);
  const asset = mapAssetSearch(f.state.asset, false, null);
  assert.equal(searchContract.safeParse({ ...asset, assignmentStartedAt: undefined }).success, false);
});
test('predicate-aware fixture denies transaction detail/list/count and asset writes outside scope', async () => {
  const f = fixture(); f.scope.transactions = { createdBy: 999n };
  await assert.rejects(service(f).detail(10n, 501n), { code: 'ALLOCATION_NOT_FOUND' });
  assert.equal((await service(f).list(10n, { page: 1, limit: 20 })).pagination.total, 0);
  await assert.rejects(service(f).patch(10n, 501n, { reason: 'No access' }), { code: 'ALLOCATION_NOT_FOUND' });
  await assert.rejects(service(f).receipt(15n, 501n, { result: 'RECEIVED', conditionAfter: 'GOOD' }), { code: 'HANDOVER_NOT_FOUND' });
  f.scope.assets = { id: 999n };
  await assert.rejects(service(f).create(10n, draft), { code: 'ASSET_NOT_FOUND' });
  assert.ok(!f.calls.some(([n]) => n === 'header.create'));
});
test('policy denies permission/representative/handover authority before writes', async () => {
  for (const kind of ['permission', 'representative', 'handover']) {
    const f = fixture(); const code = { permission: 'FORBIDDEN', representative: 'INVALID_RECIPIENT', handover: 'INVALID_HANDOVER_USER' }[kind];
    const method = { permission: 'authorize', representative: 'validateDestination', handover: 'validateHandover' }[kind];
    f.policy[method] = async () => { throw new AppError('Denied.', 403, code); };
    await assert.rejects(service(f).create(10n, { ...draft, handoverBy: '10',
      ...(kind === 'representative' ? { allocationType: 'DEPARTMENT', departmentId: '3' } : {}) }), { code });
    assert.ok(!f.calls.some(([n]) => n === 'header.create'));
  }
});
const connectionErrors = [
  ['P1001', () => new Prisma.PrismaClientInitializationError('SECRET SQL connection string', '6.19.3', 'P1001'), 503],
  ['P1002', () => new Prisma.PrismaClientInitializationError('SECRET SQL connection string', '6.19.3', 'P1002'), 503],
  ['P2024', () => new Prisma.PrismaClientKnownRequestError('SECRET SQL', { code: 'P2024', clientVersion: '6.19.3' }), 503],
  ['unknown', () => new Error('SECRET stack SQL'), 500],
  ['unknown initialization', () => new Prisma.PrismaClientInitializationError('SECRET', '6.19.3', 'P9999'), 500],
];
for (const [name, makeError, status] of connectionErrors) {
  test(`Prisma ${name} uses correct class/code and sanitized HTTP status in controller and auth wrapper`, async () => {
    const previous = process.env.NODE_ENV; process.env.NODE_ENV = 'test';
    try {
      const c = createAllocationController({ authorize: async () => {}, list: async () => { throw makeError(); } }, async () => 10n);
      const response = await c.list(new NextRequest('http://localhost/api/allocations'));
      assert.equal(response.status, status); const text = await response.text(); assert.ok(!text.includes('SECRET'));
      assert.equal(JSON.parse(text).error.code, status === 503 ? 'DATABASE_UNAVAILABLE' : 'INTERNAL_SERVER_ERROR');
      const resolver = createAuthenticatedUserResolver({ user: { findUnique: async () => { throw makeError(); } } },
        { verify: async () => ({ subject: '00000000-0000-4000-8000-000000000010' }) });
      await assert.rejects(resolver(new NextRequest('http://localhost/api/assets', { headers: { authorization: 'Bearer a.b.c' } })),
        { statusCode: status, code: status === 503 ? 'DATABASE_UNAVAILABLE' : 'INTERNAL_SERVER_ERROR' });
    } finally { if (previous === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previous; }
  });
}
test('Bearer auth rejects missing mapping, inactive mapping and malformed identity transport', async () => {
  const previous = process.env.NODE_ENV; process.env.NODE_ENV = 'test';
  try {
    for (const [authorization, user] of [['Bearer a.b.c', null], ['Bearer a.b.c', { id: 10n, isActive: false }], ['bad', null]]) {
      const resolver = createAuthenticatedUserResolver({ user: { findUnique: async () => user } },
        { verify: async () => ({ subject: '00000000-0000-4000-8000-000000000010' }) });
      await assert.rejects(resolver(new NextRequest('http://localhost/api/assets', { headers: { authorization } })), { code: 'AUTH_REQUIRED', statusCode: 401 });
    }
  } finally { if (previous === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previous; }
});
