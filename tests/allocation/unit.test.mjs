import './register.mjs';
import { createRequire } from 'node:module';
const load = createRequire(import.meta.url);
const { test } = load('node:test');
const assert = load('node:assert/strict');
const s = load('../../src/modules/asset-allocation/allocation.schema.ts');
const r = load('../../src/modules/asset-allocation/allocation.rules.ts');
const { mapTransaction, serializePublic, transactionInclude } = load('../../src/modules/asset-allocation/allocation.mapper.ts');
const { RbacAllocationPolicy } = load('../../src/modules/asset-allocation/allocation.policy.ts');
const allocationPolicy = new RbacAllocationPolicy();

const draft = { mode: 'DRAFT', assetId: '101', allocationType: 'INDIVIDUAL', custodianId: '15', locationId: '8' };
const asset = { deletedAt: null, lifecycleStatus: 'IN_STOCK', custodianId: null, conditionStatus: 'GOOD' };
for (const value of ['0', '-1', '01', '1.2', '1e3', ' 1', 'abc', '9223372036854775808', '9'.repeat(100), '', 1, null]) {
  test(`BIGINT rejects ${JSON.stringify(value)} without throwing during safeParse`, () => {
    assert.equal(s.IdSchema.safeParse(value).success, false);
  });
}
test('BIGINT preserves precision above Number.MAX_SAFE_INTEGER and at PostgreSQL maximum', () => {
  for (const id of ['9007199254740993', '9223372036854775807']) assert.equal(s.IdSchema.parse(id), id);
});
test('SUBMIT is default and requires handover metadata', () => {
  assert.equal(s.CreateAllocationSchema.safeParse({ ...draft, mode: undefined }).success, false);
  assert.equal(s.CreateAllocationSchema.parse({ ...draft, mode: undefined, handoverBy: '10', expectedHandoverAt: '2026-12-07T02:00:00Z' }).mode, 'SUBMIT');
});
test('DRAFT requires recipient/location but does not require handover metadata', () => {
  assert.equal(s.CreateAllocationSchema.safeParse(draft).success, true);
  for (const key of ['assetId', 'allocationType', 'custodianId', 'locationId'])
    assert.equal(s.CreateAllocationSchema.safeParse({ ...draft, [key]: undefined }).success, false);
});
test('DEPARTMENT requires explicit department, INDIVIDUAL does not infer it', () => {
  assert.equal(s.CreateAllocationSchema.safeParse({ ...draft, allocationType: 'DEPARTMENT' }).success, false);
  assert.equal(s.CreateAllocationSchema.parse({ ...draft, departmentId: null }).departmentId, null);
});
test('client cannot write actor, source, status or receipt timestamps', () => {
  for (const key of ['createdBy', 'status', 'fromLocationId', 'respondedAt'])
    assert.equal(s.CreateAllocationSchema.safeParse({ ...draft, [key]: '1' }).success, false);
  assert.equal(s.ReceiptSchema.safeParse({ result: 'RECEIVED', conditionAfter: 'GOOD', receivedAt: '2026-12-07T02:00:00Z' }).success, false);
});
test('draft PATCH rejects asset changes, empty patch and unknown fields', () => {
  for (const value of [{}, { assetId: '2' }, { status: 'PENDING' }, { transactionCode: 'X' }])
    assert.equal(s.PatchAllocationSchema.safeParse(value).success, false);
  assert.deepEqual(s.PatchAllocationSchema.parse({ reason: '  revised  ' }), { reason: 'revised' });
});
test('timestamps require a timezone and calendar validity', () => {
  for (const value of ['2026-12-07T09:00:00', '2026-02-30T02:00:00Z', 'bad'])
    assert.equal(s.TimestampSchema.safeParse(value).success, false);
  assert.equal(s.TimestampSchema.safeParse('2026-12-07T09:00:00+07:00').success, true);
});
test('receipt requires observed condition for RECEIVED, permits observed BROKEN', () => {
  assert.equal(s.ReceiptSchema.safeParse({ result: 'RECEIVED' }).success, false);
  assert.equal(s.ReceiptSchema.safeParse({ result: 'RECEIVED', conditionAfter: 'BROKEN' }).success, true);
});
test('NOT_RECEIVED requires trimmed reason and permits unobserved condition', () => {
  for (const note of [undefined, null, '', ' \t\n '])
    assert.equal(s.ReceiptSchema.safeParse({ result: 'NOT_RECEIVED', note }).success, false);
  assert.deepEqual(s.ReceiptSchema.parse({ result: 'NOT_RECEIVED', note: '  Refused  ' }), { result: 'NOT_RECEIVED', note: 'Refused' });
});
test('query defaults and pagination bounds', () => {
  assert.deepEqual(s.EligibleQuerySchema.parse({}), { page: 1, limit: 20 });
  for (const q of [{ page: '0' }, { limit: '101' }, { page: '1.5' }, { page: '' }, { unknown: 'x' }])
    assert.equal(s.EligibleQuerySchema.safeParse(q).success, false);
});
test('date range must be increasing', () => {
  assert.equal(s.HistoryQuerySchema.safeParse({ fromDate: '2026-12-02T00:00:00Z', toDate: '2026-12-01T00:00:00Z' }).success, false);
});
for (const [change, code] of [
  [{ deletedAt: new Date() }, 'ASSET_NOT_ELIGIBLE'], [{ lifecycleStatus: 'IN_USE' }, 'ASSET_NOT_ELIGIBLE'],
  [{ custodianId: 1n }, 'ASSET_ALREADY_ALLOCATED'], [{ conditionStatus: 'BROKEN' }, 'ASSET_CONDITION_BLOCKED'],
]) test(`eligibility rejects ${code}`, () => assert.throws(() => r.assertEligible({ ...asset, ...change }, false), { code }));
test('pending conflict includes allocation, transfer and recovery, excludes current transaction', () => {
  assert.throws(() => r.assertEligible(asset, true), { code: 'ASSET_PENDING_TRANSACTION' });
  assert.deepEqual(r.pendingConflict(99n), { status: 'PENDING', transactionType: { in: ['ALLOCATION', 'TRANSFER', 'RECOVERY'] }, id: { not: 99n } });
  assert.equal(r.eligibleWhere().transactionItems.none.transaction.status, 'PENDING');
});
test('GOOD, DEGRADED and UNKNOWN are eligible; warnings on latter two', () => {
  for (const conditionStatus of ['GOOD', 'DEGRADED', 'UNKNOWN']) r.assertEligible({ ...asset, conditionStatus }, false);
  assert.equal(r.warnings('GOOD').length, 0);
  assert.equal(r.warnings('DEGRADED').length, 1);
  assert.equal(r.warnings('UNKNOWN').length, 1);
});
test('state guards reject duplicate receipt and immutable terminal transactions', () => {
  assert.throws(() => r.assertDraft({ status: 'PENDING' }, true), { code: 'HANDOVER_ALREADY_CREATED' });
  assert.throws(() => r.assertDraft({ status: 'COMPLETED' }), { code: 'ALLOCATION_NOT_EDITABLE' });
  assert.throws(() => r.assertReceiptPending({ status: 'CANCELLED', receiptResult: 'NOT_RECEIVED' }), { code: 'RECEIPT_ALREADY_CONFIRMED' });
  assert.throws(() => r.assertReceiptPending({ status: 'DRAFT', receiptResult: null }), { code: 'INVALID_TRANSACTION_STATUS' });
});
test('source snapshot must match all three IDs', () => {
  const a = { departmentId: null, locationId: 5n, custodianId: null };
  const item = { fromDepartmentId: null, fromLocationId: 5n, fromCustodianId: null };
  r.assertSource(a, item);
  for (const key of ['departmentId', 'locationId', 'custodianId'])
    assert.throws(() => r.assertSource({ ...a, [key]: 10n }, item), { code: 'TRANSACTION_CONFLICT' });
});
test('allocation status precedence and SQL filter derivation', () => {
  assert.equal(r.allocationStatus(null, false), 'UNALLOCATED');
  assert.equal(r.allocationStatus(15n, false), 'ALLOCATED');
  assert.equal(r.allocationStatus(15n, true), 'PENDING_RECEIPT');
  assert.equal(r.allocationStatusWhere('PENDING_RECEIPT').transactionItems.some.transaction.receiptResult, null);
  assert.equal(r.allocationStatusWhere('UNALLOCATED').AND[1].custodianId, null);
});
test('mapper preserves historical IDs and serializes nested BIGINT/time without credential leaks', () => {
  const now = new Date('2026-12-07T09:00:00+07:00');
  const dto = mapTransaction({ id: 9007199254740993n, createdAt: now, creator: { id: 2n, fullName: 'Creator' },
    passwordHash: 'must-not-leak', items: [{ id: 3n, assetId: 4n,
      asset: { id: 4n, assetCode: 'ASSET', assetName: 'Laptop', conditionStatus: 'GOOD' },
      fromLocationId: 5n, toLocationId: 8n, fromDepartmentId: null, toDepartmentId: null,
      fromCustodianId: null, toCustodianId: 15n, conditionAfter: 'BROKEN', toCustodian: { id: 15n, fullName: 'Recipient' } }] });
  assert.equal(dto.id, '9007199254740993'); assert.equal(dto.createdAt, '2026-12-07T02:00:00.000Z');
  assert.equal(dto.from.locationId, '5'); assert.equal(dto.to.locationId, '8');
  assert.equal(dto.conditionAfter, 'BROKEN'); assert.ok(!JSON.stringify(dto).includes('must-not-leak'));
  assert.deepEqual(transactionInclude.creator.select, { id: true, fullName: true });
  assert.deepEqual(serializePublic({ a: [1n, null] }), { a: ['1', null] });
});
test('default policy denies every permission and destination/handover authority', async () => {
  await assert.rejects(allocationPolicy.authorize(), { statusCode: 403, code: 'AUTHORIZATION_NOT_CONFIGURED' });
  await assert.rejects(allocationPolicy.validateDestination(), { statusCode: 403 });
  await assert.rejects(allocationPolicy.validateHandover(), { statusCode: 403 });
});
