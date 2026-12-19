import './register.mjs';
import { createRequire } from 'node:module';
const load = createRequire(import.meta.url);
const { test } = load('node:test');
const assert = load('node:assert/strict');
const { fixture } = load('./fixture.cjs');
const { AllocationService } = load('../../src/modules/asset-allocation/allocation.service.ts');
const { CreateAllocationSchema, AllocationQuerySchema, EligibleQuerySchema, HistoryQuerySchema, AssetSearchSchema } = load('../../src/modules/asset-allocation/allocation.schema.ts');
const draft = { mode: 'DRAFT', assetId: '101', allocationType: 'INDIVIDUAL', custodianId: '15', locationId: '8' };
const submit = { ...draft, mode: 'SUBMIT', handoverBy: '10', expectedHandoverAt: '2026-12-07T02:00:00Z' };
const service = (f) => new AllocationService(f.db, f.policy, f.notifications);
const writes = (f) => f.calls.filter(([name]) => ['asset.update', 'history.create', 'header.create', 'header.update', 'item.update'].includes(name));

test('direct SUBMIT locks asset first, snapshots source, adds one item, leaves asset and history alone', async () => {
  const f = fixture(); const before = structuredClone(f.state.asset);
  const result = await service(f).create(10n, CreateAllocationSchema.parse(submit));
  assert.equal(result.status, 'PENDING'); assert.equal(result.createdBy, '10');
  assert.equal(result.from.locationId, '5'); assert.equal(result.to.departmentId, null);
  assert.deepEqual(f.state.asset, before); assert.equal(f.state.histories.length, 0);
  assert.match(f.calls[1][1], /public\.assets.*FOR UPDATE/);
  assert.equal(f.calls.filter(([n]) => n === 'header.create').length, 1);
  assert.match(result.transactionCode, /^PB-[\da-f-]{36}$/);
  assert.ok(f.calls.some(([n, client, actor, p]) => n === 'authorize' && client === 'tx' && actor === 10n && p === 'asset.handover.create'));
});
test('DRAFT creation does not reserve or mutate asset', async () => {
  const f = fixture(); const result = await service(f).create(10n, CreateAllocationSchema.parse(draft));
  assert.equal(result.status, 'DRAFT'); assert.equal(f.state.asset.custodianId, null);
  assert.deepEqual(writes(f).map(([n]) => n), ['header.create']);
});
test('SUBMIT requires handover permission in addition to allocation create', async () => {
  const f = fixture(); f.policy.authorize = async (_db, _actor, p) => {
    if (p === 'asset.handover.create') throw Object.assign(new Error('denied'), { code: 'FORBIDDEN' });
    return f.scope;
  };
  await assert.rejects(service(f).create(10n, CreateAllocationSchema.parse(submit)), { code: 'FORBIDDEN' });
  assert.equal(writes(f).length, 0);
});
test('SUBMIT must also satisfy the handover asset scope, not only the permission', async () => {
  const f = fixture();
  f.policy.authorize = async (_db, _actor, permission) => permission === 'asset.handover.create'
    ? { assets: { id: 999n }, transactions: f.scope.transactions } : f.scope;
  f.tx.asset.findFirst = async (q) => q.where.AND.some((v) => v.id === 999n) ? null : structuredClone(f.state.asset);
  await assert.rejects(service(f).create(10n, CreateAllocationSchema.parse(submit)), { code: 'ASSET_NOT_FOUND' });
  assert.equal(writes(f).length, 0);
});
test('create verifies transaction scope before returning a newly created allocation', async () => {
  const f = fixture(); f.tx.assetTransaction.findFirst = async () => null;
  await assert.rejects(service(f).create(10n, CreateAllocationSchema.parse(draft)), { code: 'ALLOCATION_NOT_FOUND' });
  assert.equal(f.calls.at(-1)[0], 'rejected');
});
test('pending conflict prevents a second submission', async () => {
  const f = fixture(); f.state.pending = true;
  await assert.rejects(service(f).create(10n, CreateAllocationSchema.parse(submit)), { code: 'ASSET_PENDING_TRANSACTION' });
  assert.equal(writes(f).length, 0);
});
test('handover reuses ID and code, refreshes source and follows header -> asset lock order', async () => {
  const f = fixture(); f.state.header.status = 'DRAFT'; f.state.asset.locationId = 6n;
  const result = await service(f).submit(10n, { allocationId: '501', handoverBy: '10', expectedHandoverAt: submit.expectedHandoverAt });
  assert.equal(result.id, '501'); assert.equal(result.transactionCode, 'PB-unit'); assert.equal(result.from.locationId, '6');
  const locks = f.calls.filter(([n]) => n === 'lock');
  assert.match(locks[0][1], /asset_transactions/); assert.match(locks[1][1], /public\.assets/);
  assert.ok(f.calls.findLastIndex(([n]) => n === 'header.findFirst') > f.calls.findIndex(([n]) => n === 'header.update'),
    'resulting handover scope is revalidated before commit');
  assert.ok(!writes(f).some(([n]) => n === 'header.create' || n === 'asset.update'));
});
test('handover duplicate is a conflict with no writes', async () => {
  const f = fixture();
  await assert.rejects(service(f).submit(10n, { allocationId: '501', handoverBy: '10', expectedHandoverAt: submit.expectedHandoverAt }), { code: 'HANDOVER_ALREADY_CREATED' });
  assert.equal(writes(f).length, 0);
});
test('patch merges before validation and never replaces asset or source', async () => {
  const f = fixture(); f.state.header.status = 'DRAFT'; f.state.pending = true;
  const result = await service(f).patch(10n, 501n, { reason: 'Updated' });
  assert.equal(result.reason, 'Updated'); assert.equal(result.assetId, '101'); assert.equal(result.from.locationId, '5');
  assert.equal(f.calls.filter(([n]) => n === 'pending').length, 0);
  assert.ok(!writes(f).some(([n]) => n === 'asset.update' || n === 'history.create'));
});
test('patch cannot turn department allocation into incomplete destination', async () => {
  const f = fixture(); f.state.header.status = 'DRAFT';
  await assert.rejects(service(f).patch(10n, 501n, { allocationType: 'DEPARTMENT' }), { name: 'ZodError' });
  assert.equal(writes(f).length, 0);
});
test('RECEIVED atomically records one allocation, preserves stored condition and uses one timestamp', async () => {
  const f = fixture(); const result = await service(f).receipt(15n, 501n, { result: 'RECEIVED', conditionAfter: 'BROKEN' });
  assert.equal(result.status, 'COMPLETED'); assert.equal(result.receiptResult, 'RECEIVED');
  assert.equal(f.state.asset.conditionStatus, 'GOOD'); assert.equal(f.state.item.conditionAfter, 'BROKEN');
  assert.equal(f.state.asset.lifecycleStatus, 'IN_USE'); assert.equal(f.state.asset.custodianId, 15n);
  assert.equal(f.state.asset.departmentId, null); assert.equal(f.state.asset.locationId, 8n);
  assert.equal(f.state.histories.length, 1); assert.equal(f.state.histories[0].referenceId, 501n);
  assert.deepEqual(JSON.parse(f.state.histories[0].oldValue), { departmentId: null, locationId: '5', custodianId: null, lifecycleStatus: 'IN_STOCK' });
  const t = f.state.header;
  assert.equal(t.respondedAt, t.receivedAt); assert.equal(t.receivedAt, t.completedAt);
  assert.equal(t.respondedBy, 15n); assert.equal(t.completedBy, 15n);
  await assert.rejects(service(f).receipt(15n, 501n, { result: 'RECEIVED', conditionAfter: 'GOOD' }), { code: 'RECEIPT_ALREADY_CONFIRMED' });
  assert.equal(f.state.histories.length, 1);
});
test('NOT_RECEIVED can reject a now ineligible asset without changing it or writing history', async () => {
  const f = fixture(); f.state.asset.conditionStatus = 'BROKEN'; f.state.asset.deletedAt = new Date();
  const before = structuredClone(f.state.asset);
  const result = await service(f).receipt(15n, 501n, { result: 'NOT_RECEIVED', note: '  Refused  ' });
  assert.equal(result.status, 'CANCELLED'); assert.equal(result.receiptNote, 'Refused');
  assert.equal(result.receivedAt, null); assert.equal(result.completedAt, null);
  assert.deepEqual(f.state.asset, before); assert.equal(f.state.histories.length, 0);
  assert.ok(!f.calls.some(([n]) => n === 'pending'));
});
test('invalid receipt is rejected before writes even when service is called directly', async () => {
  const f = fixture();
  await assert.rejects(service(f).receipt(15n, 501n, { result: 'NOT_RECEIVED', note: '   ' }), { name: 'ZodError' });
  assert.equal(f.calls.length, 0);
});
test('non-designated actor cannot respond, even if policy grants the receive permission', async () => {
  const f = fixture();
  await assert.rejects(service(f).receipt(10n, 501n, { result: 'RECEIVED', conditionAfter: 'GOOD' }), { code: 'RECEIPT_FORBIDDEN' });
  assert.equal(writes(f).length, 0);
});
test('stale source and eligibility are rechecked before receipt writes', async () => {
  const f = fixture(); f.state.asset.locationId = 7n;
  await assert.rejects(service(f).receipt(15n, 501n, { result: 'RECEIVED', conditionAfter: 'GOOD' }), { code: 'TRANSACTION_CONFLICT' });
  assert.equal(writes(f).length, 0);
});
test('receipt rejects malformed multi-item transactions before updating anything', async () => {
  const f = fixture(); f.tx.assetTransaction.findFirst = async () => {
    const entity = f.hydrate(); entity.items.push({ ...entity.items[0], id: 602n }); return entity;
  };
  await assert.rejects(service(f).receipt(15n, 501n, { result: 'RECEIVED', conditionAfter: 'GOOD' }), { code: 'TRANSACTION_CONFLICT' });
  assert.equal(writes(f).length, 0);
});
test('receipt excludes its own transaction in pending-conflict query', async () => {
  const f = fixture(); await service(f).receipt(15n, 501n, { result: 'RECEIVED', conditionAfter: 'GOOD' });
  assert.equal(f.calls.find(([n]) => n === 'pending')[1].where.transaction.id.not, 501n);
});
test('missing asset and missing scope fail closed', async () => {
  const f = fixture(); f.tx.asset.findFirst = async () => null;
  await assert.rejects(service(f).create(10n, CreateAllocationSchema.parse(draft)), { code: 'ASSET_NOT_FOUND' });
  f.policy.authorize = async () => ({ assets: {} });
  await assert.rejects(service(f).detail(10n, 501n), { code: 'AUTHORIZATION_NOT_CONFIGURED' });
});
test('inactive actor fails authorization', async () => {
  const f = fixture(); f.db.user.findFirst = async () => null;
  await assert.rejects(service(f).detail(10n, 501n), { code: 'AUTH_REQUIRED' });
});
test('invalid recipient, location, department and membership fail without writes', async () => {
  for (const kind of ['recipient', 'location', 'department', 'membership']) {
    const f = fixture(); let dto = draft;
    if (kind === 'recipient') f.tx.user.findFirst = async (q) => q.where.id === 15n ? null : { id: 10n };
    if (kind === 'location') f.tx.location.findFirst = async () => null;
    if (kind === 'department' || kind === 'membership') dto = { ...draft, allocationType: 'DEPARTMENT', departmentId: kind === 'membership' ? '4' : '3' };
    if (kind === 'department') f.tx.department.findFirst = async () => null;
    if (kind === 'membership') f.state.departments.push({ id: 4n, isActive: true });
    await assert.rejects(service(f).create(10n, CreateAllocationSchema.parse(dto)), { code: {
      recipient: 'INVALID_RECIPIENT', location: 'INVALID_LOCATION', department: 'INVALID_DEPARTMENT', membership: 'RECIPIENT_DEPARTMENT_MISMATCH',
    }[kind] });
    assert.equal(writes(f).length, 0);
  }
});
test('write failure escapes interactive transaction rather than committing partial business state (mock boundary only)', async () => {
  const f = fixture(); f.tx.assetHistory.create = async () => { throw new Error('injected failure'); };
  await assert.rejects(service(f).receipt(15n, 501n, { result: 'RECEIVED', conditionAfter: 'GOOD' }), /injected failure/);
  assert.equal(f.calls.at(-1)[0], 'rejected'); assert.ok(!f.calls.some(([n]) => n === 'commit'));
});
test('eligible list and count share asset.allocation.create scope and filters before pagination', async () => {
  const f = fixture(); const result = await service(f).eligible(10n, EligibleQuerySchema.parse({ page: '2', limit: '1', categoryId: '3', search: 'Laptop' }));
  const list = f.calls.find(([n]) => n === 'asset.findMany')[1];
  const count = f.calls.find(([n]) => n === 'asset.count')[1];
  assert.deepEqual(f.calls.filter(([n]) => n === 'authorize').map(([, , , p]) => p), ['asset.allocation.create']);
  assert.deepEqual(list.where, count.where); assert.deepEqual(list.where.AND[1], f.scope.assets);
  assert.equal(list.skip, 1); assert.equal(list.take, 1); assert.equal(list.where.AND[2].model.categoryId, 3n);
  assert.equal(result.pagination.page, 2); assert.equal(result.pagination.total, 1); assert.deepEqual(result.data, []);
});
test('transaction lists apply header AND asset scopes, half-open dates and stable ordering', async () => {
  const f = fixture(); await service(f).list(10n, AllocationQuerySchema.parse({ fromDate: '2026-12-01T00:00:00Z', toDate: '2026-12-05T00:00:00Z', departmentId: '3' }), true);
  const list = f.calls.find(([n]) => n === 'header.findMany')[1];
  const count = f.calls.find(([n]) => n === 'header.count')[1];
  assert.deepEqual(list.where, count.where); assert.deepEqual(list.where.AND[1], f.scope.transactions);
  assert.deepEqual(list.where.AND[2].items.every.asset, f.scope.assets);
  assert.equal(list.where.AND[0].createdAt.lt.toISOString(), '2026-12-05T00:00:00.000Z');
  assert.deepEqual(list.orderBy, [{ createdAt: 'desc' }, { id: 'desc' }]);
  assert.equal(list.where.AND[3].OR[1].status, 'CANCELLED');
});
test('history joins ALLOCATED events onto one transaction, retaining historical source', async () => {
  const f = fixture(); f.state.asset.locationId = 9n;
  Object.assign(f.state.header, { status: 'COMPLETED', receiptResult: 'RECEIVED', respondedBy: 15n, receivedBy: 15n,
    completedBy: 15n, respondedAt: new Date('2026-12-04T00:00:00Z'), receivedAt: new Date('2026-12-04T00:00:00Z'), completedAt: new Date('2026-12-04T00:00:00Z') });
  const result = await service(f).history(10n, 'TS101', HistoryQuerySchema.parse({}));
  assert.equal(result.data.history.length, 1); assert.equal(result.data.history[0].from.locationId, '5');
  assert.equal(result.data.history[0].allocationEvents.length, 1); assert.equal(result.data.namesAreCurrent, true);
  assert.equal(result.pagination.total, 1);
});
test('FR-09 search filters PostgreSQL query and preserves Sprint 2 DTO fields', async () => {
  const f = fixture(); const result = await service(f).searchAssets(10n, AssetSearchSchema.parse({ search: 'Laptop', allocationStatus: 'UNALLOCATED', locationId: '5' }));
  const q = f.calls.find(([n]) => n === 'asset.findMany')[1];
  assert.deepEqual(q.where.AND[0], { AND: [f.scope.assets, f.scope.assets] }); assert.equal(q.where.AND[3].locationId, 5n);
  assert.equal(q.where.AND[2].AND[1].custodianId, null);
  assert.equal(result.data[0].allocationStatus, 'UNALLOCATED'); assert.equal(result.data[0].id, '101');
  assert.ok(Array.isArray(result.data[0].specifications));
});
