import './register.mjs';
import { createRequire } from 'node:module';
import { responseContracts } from './contracts.mjs';
const load = createRequire(import.meta.url);
const { test } = load('node:test');
const assert = load('node:assert/strict');
const { NextRequest } = load('next/server');
const { createAllocationController } = load('../../src/modules/asset-allocation/allocation.controller.ts');
const { AppError } = load('../../src/lib/errors.ts');
const { fixture: businessFixture } = load('./fixture.cjs');
const { mapTransaction, mapAssetSearch, serializePublic } = load('../../src/modules/asset-allocation/allocation.mapper.ts');
const methods = ['eligible', 'create', 'list', 'detail', 'patch', 'handoverCreate', 'handoverList', 'handoverDetail', 'receipt', 'history', 'assetSearch'];
const ctx = { params: Promise.resolve({ id: '501' }) };
function request(body, query = '') {
  return new NextRequest(`http://localhost/api/allocations${query}`, body === undefined ? {} : {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}
function fixture() {
  const calls = [];
  const f = businessFixture();
  const dto = mapTransaction(f.hydrate());
  const page = { page: 1, limit: 20, total: 1, totalPages: 1 };
  const service = {
    authorize: async (...args) => { calls.push(['authorize', args[2]]); },
  };
  for (const name of ['eligible', 'create', 'list', 'detail', 'patch', 'submit', 'receipt', 'history', 'searchAssets'])
    service[name] = async (...args) => {
      calls.push([name, ...args]);
      if (name === 'history') return { data: { assetCode: 'TS101', namesAreCurrent: true, history: [{ ...dto, transactionId: dto.id, allocationEvents: [] }] }, pagination: page };
      if (name === 'searchAssets') return { data: [mapAssetSearch(f.state.asset, false, null)], pagination: page };
      if (name === 'eligible') return { data: [serializePublic({ ...f.state.asset, category: f.state.asset.model.category, warnings: [] })], pagination: page };
      if (name === 'list') return { data: [dto], pagination: page };
      if (name === 'create' || name === 'patch') return { ...dto, status: 'DRAFT' };
      if (name === 'receipt') {
        const now = new Date('2026-12-07T02:00:00Z');
        Object.assign(f.state.header, { status: 'COMPLETED', receiptResult: 'RECEIVED', respondedBy: 15n, receivedBy: 15n,
          completedBy: 15n, respondedAt: now, receivedAt: now, completedAt: now });
        f.state.item.conditionAfter = args[2].conditionAfter;
        f.state.asset.lifecycleStatus = 'IN_USE'; f.state.asset.custodianId = 15n; f.state.asset.locationId = 8n;
        return mapTransaction(f.hydrate());
      }
      return dto;
    };
  return { calls, service, controller: createAllocationController(service, async () => 15n) };
}
for (const name of methods) {
  test(`${name}: missing authentication returns 401 before service/validation`, async () => {
    const f = fixture(); const c = createAllocationController(f.service, async () => { throw new AppError('Authentication required.', 401, 'AUTH_REQUIRED'); });
    const response = await c[name](request('{'), ctx);
    assert.equal(response.status, 401); assert.equal((await response.json()).error.code, 'AUTH_REQUIRED'); assert.equal(f.calls.length, 0);
  });
  test(`${name}: unauthorized returns 403 before parsing client fields`, async () => {
    const f = fixture(); f.service.authorize = async () => { throw new AppError('Denied.', 403, 'FORBIDDEN'); };
    const response = await f.controller[name](request('{'), ctx);
    assert.equal(response.status, 403); assert.equal((await response.json()).error.code, 'FORBIDDEN'); assert.equal(f.calls.length, 0);
  });
}
const cases = [
  ['eligible', undefined, 200, 'eligible'], ['list', undefined, 200, 'list'], ['detail', undefined, 200, 'detail'],
  ['create', { assetId: '101', allocationType: 'INDIVIDUAL', custodianId: '15', locationId: '8', mode: 'DRAFT' }, 201, 'create'],
  ['patch', { reason: 'Updated' }, 200, 'patch'],
  ['handoverCreate', { allocationId: '501', handoverBy: '10', expectedHandoverAt: '2026-12-07T02:00:00Z' }, 200, 'submit'],
  ['handoverList', undefined, 200, 'list'], ['handoverDetail', undefined, 200, 'detail'],
  ['receipt', { result: 'RECEIVED', conditionAfter: 'BROKEN' }, 200, 'receipt'],
  ['history', undefined, 200, 'history'], ['assetSearch', undefined, 200, 'searchAssets'],
];
for (const [name, input, status, target] of cases) {
  test(`${name}: success envelope and service dispatch`, async () => {
    const f = fixture(); const response = await f.controller[name](request(input), ctx);
    const data = await response.json(); assert.equal(response.status, status); assert.equal(data.success, true);
    responseContracts[name].parse(data);
    if (name === 'create' || name === 'patch') assert.equal(data.data.status, 'DRAFT');
    if (name === 'receipt') { assert.equal(data.data.status, 'COMPLETED'); assert.equal(data.data.receiptResult, 'RECEIVED'); }
    const call = f.calls.find(([n]) => n === target); assert.equal(call[1], 15n);
    if (['eligible', 'list', 'handoverList', 'history'].includes(name)) assert.equal(data.pagination.limit, 20);
    if (name === 'history') assert.equal(call[2], '501'); // segment is a code, not parsed as BIGINT
    if (['handoverList', 'handoverDetail'].includes(name)) assert.equal(call.at(-1), true);
  });
}
test('malformed JSON and immutable client fields return 400', async () => {
  const f = fixture();
  let response = await f.controller.create(request('{'), ctx);
  assert.equal(response.status, 400); assert.equal((await response.json()).error.code, 'MALFORMED_JSON');
  response = await f.controller.patch(request({ assetId: '1' }), ctx);
  assert.equal(response.status, 400); assert.equal((await response.json()).error.code, 'VALIDATION_ERROR');
});
test('invalid path IDs and duplicate/unknown query parameters return 400', async () => {
  const f = fixture();
  for (const id of ['NaN', '0', '9223372036854775808'])
    assert.equal((await f.controller.detail(request(), { params: Promise.resolve({ id }) })).status, 400);
  for (const query of ['?page=1&page=2', '?limit=101', '?scope=ALL', '?page=0'])
    assert.equal((await f.controller.list(request(undefined, query), ctx)).status, 400);
});
test('history segment accepts a nonnumeric asset code without changing the public endpoint', async () => {
  const f = fixture();
  const response = await f.controller.history(request(), { params: Promise.resolve({ id: 'TS-LAPTOP-01' }) });
  assert.equal(response.status, 200);
  assert.equal(f.calls.find(([n]) => n === 'history')[2], 'TS-LAPTOP-01');
});
test('missing refusal note has its documented business code', async () => {
  const f = fixture(); const response = await f.controller.receipt(request({ result: 'NOT_RECEIVED', note: '  ' }), ctx);
  assert.equal(response.status, 400); assert.equal((await response.json()).error.code, 'RECEIPT_NOTE_REQUIRED');
});
test('scoped not found and duplicate receipt retain HTTP status and code', async () => {
  const f = fixture();
  f.service.detail = async () => { throw new AppError('Not found.', 404, 'ALLOCATION_NOT_FOUND'); };
  assert.equal((await f.controller.detail(request(), ctx)).status, 404);
  f.service.receipt = async () => { throw new AppError('Already responded.', 409, 'RECEIPT_ALREADY_CONFIRMED'); };
  const response = await f.controller.receipt(request({ result: 'RECEIVED', conditionAfter: 'GOOD' }), ctx);
  assert.equal(response.status, 409); assert.equal((await response.json()).error.code, 'RECEIPT_ALREADY_CONFIRMED');
});
test('unexpected database failures never expose SQL, secrets or stack traces', async () => {
  const f = fixture(); f.service.list = async () => { throw new Error('SELECT secret FROM users; postgresql://private'); };
  const response = await f.controller.list(request(), ctx); const text = await response.text();
  assert.equal(response.status, 500); assert.ok(!text.includes('SELECT')); assert.ok(!text.includes('postgresql')); assert.ok(!text.includes('stack'));
});
test('every real Sprint 3 route rejects the dev identity header in production', async () => {
  const previous = process.env.NODE_ENV; process.env.NODE_ENV = 'production';
  try {
    const routes = [
      ['assets/eligible-for-allocation', ['GET']], ['allocations', ['GET', 'POST']],
      ['allocations/[id]', ['GET', 'PATCH']], ['handovers', ['GET', 'POST']],
      ['handovers/[id]', ['GET']], ['handovers/[id]/receipt', ['POST']], ['assets/[id]/allocation-history', ['GET']],
    ];
    for (const [path, verbs] of routes) {
      const route = load(`../../src/app/api/${path}/route.ts`);
      for (const method of verbs) {
        const req = new NextRequest('http://localhost/api/test', { method, headers: { 'x-user-id': '15' } });
        const response = await route[method](req, ctx);
        assert.equal(response.status, 401, `${method} ${path}`);
        assert.equal((await response.json()).error.code, 'AUTH_REQUIRED');
      }
    }
  } finally { if (previous === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previous; }
});
