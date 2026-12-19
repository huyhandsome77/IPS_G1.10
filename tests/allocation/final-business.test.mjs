import './register.mjs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';
const load = createRequire(import.meta.url);
const { fixture } = load('./fixture.cjs');
const { AllocationService } = load('../../src/modules/asset-allocation/allocation.service.ts');
const { createAllocationController } = load('../../src/modules/asset-allocation/allocation.controller.ts');
const { NextRequest } = load('next/server');
import { responseContracts } from './contracts.mjs';
const { CreateAllocationSchema, AllocationQuerySchema, HistoryQuerySchema } = load('../../src/modules/asset-allocation/allocation.schema.ts');
const draft = { mode: 'DRAFT', assetId: '101', allocationType: 'INDIVIDUAL', custodianId: '15', locationId: '8' };
const submission = { ...draft, mode: 'SUBMIT', handoverBy: '10', expectedHandoverAt: '2026-12-07T02:00:00Z' };

test('FB-01: PATCH must revalidate the resulting transaction against its action scope', async () => {
  const f = fixture(); f.state.header.status = 'DRAFT';
  f.scope.transactions = { items: { every: { toCustodianId: 15n } } };
  await assert.rejects(new AllocationService(f.db, f.policy, f.notifications).patch(10n, 501n, { custodianId: '10' }), { code: 'ALLOCATION_NOT_FOUND' });
  // The fixture checks the rejection boundary; real PostgreSQL rollback is a separate guarded test.
  assert.equal(f.calls.at(-1)[0], 'rejected');
});

test('FB-01: sending a DRAFT cannot move the handover outside the create-handover scope', async () => {
  const f = fixture(); f.state.header.status = 'DRAFT';
  f.scope.transactions = { handoverBy: 10n };
  await assert.rejects(new AllocationService(f.db, f.policy, f.notifications).submit(10n,
    { allocationId: '501', handoverBy: '15', expectedHandoverAt: submission.expectedHandoverAt }), { code: 'HANDOVER_NOT_FOUND' });
  assert.equal(f.calls.at(-1)[0], 'rejected');
});

test('FB-01: direct SUBMIT must satisfy the resulting handover scope as well as allocation scope', async () => {
  const f = fixture(); const authorize = f.policy.authorize;
  f.policy.authorize = async (client, actor, permission) => ({ ...await authorize(client, actor, permission),
    transactions: permission === 'asset.handover.create' ? { handoverBy: 10n } : f.scope.transactions });
  await assert.rejects(new AllocationService(f.db, f.policy, f.notifications).create(10n,
    CreateAllocationSchema.parse({ ...submission, handoverBy: '15' })), { code: 'HANDOVER_NOT_FOUND' });
  assert.equal(f.calls.at(-1)[0], 'rejected');
});

for (const first of ['RECEIVED', 'NOT_RECEIVED']) for (const second of ['RECEIVED', 'NOT_RECEIVED'])
  test(`receipt ${first} followed by ${second} preserves the first result and metadata`, async () => {
    const f = fixture(); const service = new AllocationService(f.db, f.policy, f.notifications);
    const input = (result) => result === 'RECEIVED' ? { result, conditionAfter: 'GOOD' } : { result, note: 'Not accepted' };
    await service.receipt(15n, 501n, input(first));
    const before = structuredClone({ header: f.state.header, item: f.state.item, asset: f.state.asset, histories: f.state.histories });
    await assert.rejects(service.receipt(15n, 501n, input(second)), { code: 'RECEIPT_ALREADY_CONFIRMED' });
    assert.deepEqual({ header: f.state.header, item: f.state.item, asset: f.state.asset, histories: f.state.histories }, before);
  });

test('INDIVIDUAL never infers recipient department and keeps creator/deliverer distinct', async () => {
  const f = fixture(); const service = new AllocationService(f.db, f.policy, f.notifications);
  const result = await service.create(10n, CreateAllocationSchema.parse({ ...submission, handoverBy: '15' }));
  assert.equal(result.to.departmentId, null); assert.equal(result.createdBy, '10'); assert.equal(result.handoverBy, '15');
  assert.ok(f.calls.some(([name, actor, deliverer]) => name === 'handover' && actor === 10n && deliverer === 15n));
});

test('handover visibility excludes unsent DRAFT/CANCELLED and non-ALLOCATION headers', async () => {
  for (const [type, status, sent, expected] of [
    ['ALLOCATION', 'DRAFT', true, 0], ['ALLOCATION', 'CANCELLED', false, 0],
    ['ALLOCATION', 'CANCELLED', true, 1], ['ALLOCATION', 'PENDING', true, 1],
    ['TRANSFER', 'PENDING', true, 0],
  ]) {
    const f = fixture(); Object.assign(f.state.header, { transactionType: type, status,
      handoverBy: sent ? 10n : null, expectedHandoverAt: sent ? new Date(submission.expectedHandoverAt) : null });
    const result = await new AllocationService(f.db, f.policy, f.notifications).list(10n, AllocationQuerySchema.parse({}), true);
    assert.equal(result.pagination.total, expected);
  }
});

test('history keeps matching half-open date bounds and order in both list and count', async () => {
  const f = fixture(); const service = new AllocationService(f.db, f.policy, f.notifications);
  const at = f.state.header.createdAt.toISOString();
  const before = new Date(f.state.header.createdAt.getTime() - 1).toISOString();
  const after = new Date(f.state.header.createdAt.getTime() + 1).toISOString();
  assert.equal((await service.history(10n, 'TS101', HistoryQuerySchema.parse({ fromDate: at, toDate: after }))).pagination.total, 1);
  assert.equal((await service.history(10n, 'TS101', HistoryQuerySchema.parse({ fromDate: before, toDate: at }))).pagination.total, 0);
});

test('FB-02: trusted controller harness uses its injected DB for real service preauthorization and workflows', async () => {
  const f = fixture(); const authorize = f.policy.authorize;
  f.policy.authorize = async (client, ...args) => {
    assert.ok(client === f.db || client === f.tx, 'Never touch a runtime database from the injected harness');
    return authorize(client, ...args);
  };
  const service = new AllocationService(f.db, f.policy, f.notifications); let actor = 10n;
  const controller = createAllocationController(service, async () => actor, f.db);
  const ctx = { params: Promise.resolve({ id: '501' }) };
  const req = (value, query = '') => new NextRequest(`http://localhost/api/allocations${query}`, value ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value),
  } : {});
  const verify = async (name, response, expected = 200) => {
    assert.equal(response.status, expected); return responseContracts[name].parse(await response.json());
  };
  await verify('eligible', await controller.eligible(req()));
  await verify('create', await controller.create(req(draft)), 201);
  await verify('patch', await controller.patch(req({ reason: 'Reviewed' }), ctx));
  await verify('list', await controller.list(req()));
  await verify('detail', await controller.detail(req(), ctx));
  await verify('handoverCreate', await controller.handoverCreate(req({ allocationId: '501', handoverBy: '10', expectedHandoverAt: submission.expectedHandoverAt })));
  await verify('handoverList', await controller.handoverList(req()));
  await verify('handoverDetail', await controller.handoverDetail(req(), ctx));
  actor = 15n;
  await verify('receipt', await controller.receipt(req({ result: 'RECEIVED', conditionAfter: 'GOOD' }), ctx));
  await verify('history', await controller.history(req(), { params: Promise.resolve({ id: 'TS101' }) }));
  assert.equal(f.state.histories.length, 1);
});
