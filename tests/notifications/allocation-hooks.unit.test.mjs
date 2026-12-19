import '../allocation/register.mjs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const { fixture } = require('../allocation/fixture.cjs');
const { AllocationService } = require('../../src/modules/asset-allocation/allocation.service.ts');
const { CreateAllocationSchema } = require('../../src/modules/asset-allocation/allocation.schema.ts');
const draft = { assetId: '101', allocationType: 'INDIVIDUAL', custodianId: '15', locationId: '8', mode: 'DRAFT' };
const submitted = { ...draft, mode: 'SUBMIT', handoverBy: '10', expectedHandoverAt: '2026-12-21T02:00:00Z' };
const service = f => new AllocationService(f.db, f.policy, f.notifications);

test('Hooks: SUBMIT/default, DRAFT and patch use only the intended emitter boundary and preserve business DTO', async () => {
  for (const mode of ['SUBMIT', undefined, 'DRAFT']) {
    const f = fixture(); const result = await service(f).create(10n, CreateAllocationSchema.parse({ ...submitted, mode }));
    assert.equal(f.notificationCalls.length, mode === 'DRAFT' ? 0 : 1);
    if (mode !== 'DRAFT') assert.deepEqual(f.notificationCalls[0], { tx: f.tx, context: {
      eventType: 'ALLOCATION_HANDOVER_PENDING', referenceType: 'ALLOCATION', headerId: 501n, actorId: 10n,
    } });
    for (const key of ['notificationId', 'notificationStatus', 'notification']) assert.equal(Object.hasOwn(result, key), false);
  }
  const f = fixture(); f.state.header.status = 'DRAFT'; await service(f).patch(10n, 501n, { reason: 'Draft edit' });
  assert.equal(f.notificationCalls.length, 0);
});

test('Hooks: draft submit and both receipt outcomes pass the same caller transaction and actual actor', async () => {
  const f = fixture(); f.state.header.status = 'DRAFT';
  await service(f).submit(10n, { allocationId: '501', handoverBy: '10', expectedHandoverAt: submitted.expectedHandoverAt });
  assert.equal(f.notificationCalls[0].tx, f.tx); assert.equal(f.notificationCalls[0].context.eventType, 'ALLOCATION_HANDOVER_PENDING');
  for (const result of ['RECEIVED', 'NOT_RECEIVED']) {
    const r = fixture(); await service(r).receipt(15n, 501n, { result, conditionAfter: 'GOOD', note: 'Private refusal note' });
    assert.deepEqual(r.notificationCalls[0], { tx: r.tx, context: { eventType: 'ALLOCATION_' + result,
      referenceType: 'ALLOCATION', headerId: 501n, actorId: 15n } });
    assert.equal(r.calls.filter(([name]) => name === 'begin').length, 1);
  }
});

test('Hooks: failed validation/authorization/state transition never invokes emission', async () => {
  const f = fixture(); f.state.pending = true;
  await assert.rejects(service(f).create(10n, CreateAllocationSchema.parse(submitted)), { code: 'ASSET_PENDING_TRANSACTION' });
  assert.equal(f.notificationCalls.length, 0);
  const r = fixture(); await assert.rejects(service(r).receipt(10n, 501n, { result: 'RECEIVED', conditionAfter: 'GOOD' }), { code: 'RECEIPT_FORBIDDEN' });
  assert.equal(r.notificationCalls.length, 0);
});

test('Hooks: expected skip records only safe enums and leaves business success unchanged', async () => {
  const f = fixture(), logs = [], original = console.info;
  f.notifications.emitForBusinessEvent = async () => ({ status: 'SKIPPED', reason: 'RECIPIENT_PERMISSION_DENIED' });
  console.info = (...values) => logs.push(values);
  try { assert.equal((await service(f).create(10n, CreateAllocationSchema.parse(submitted))).status, 'PENDING'); }
  finally { console.info = original; }
  assert.deepEqual(logs, [['[notification]', { eventType: 'ALLOCATION_HANDOVER_PENDING', reason: 'RECIPIENT_PERMISSION_DENIED' }]]);
});

test('Hooks: emitter failure and required mapper failure propagate; no nested transaction or success fallback', async () => {
  const failure = new Error('Technical fixture failure'), f = fixture();
  f.notifications.emitForBusinessEvent = async () => { throw failure; };
  await assert.rejects(service(f).create(10n, CreateAllocationSchema.parse(submitted)), error => error === failure);
  assert.equal(f.calls.at(-1)[0], 'rejected');
  const mapped = fixture(), original = mapped.policy.authorize;
  mapped.policy.authorize = async (tx, actor, permission) => { if (permission === 'asset.read') throw failure; return original(tx, actor, permission); };
  await assert.rejects(service(mapped).create(10n, CreateAllocationSchema.parse(submitted)), error => error === failure);
  assert.equal(mapped.notificationCalls.length, 1); assert.equal(mapped.calls.at(-1)[0], 'rejected');
});
