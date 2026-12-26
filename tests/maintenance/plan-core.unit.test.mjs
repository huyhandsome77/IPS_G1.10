import '../allocation/register.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { Prisma } = require('@prisma/client');
const types = require('../../src/modules/maintenance/maintenance-plan.types.ts');
const mapper = require('../../src/modules/maintenance/maintenance-plan.mapper.ts');
const { MaintenancePlanRepository, assertMaintenanceTransaction } = require('../../src/modules/maintenance/maintenance-plan.repository.ts');
const { MaintenanceAuthorization } = require('../../src/modules/maintenance/maintenance-authorization.ts');
const list = [{ key: 'inspect', label: 'Kiểm tra', required: true, measurementRequired: false }];
const create = { assetId: '1', name: 'Plan', intervalValue: 1, intervalUnit: 'DAY', anchorDate: '2027-01-01', checklist: list };
const code = expected => e => e.code === expected;

test('Strict business payloads reject actor/identity/state overrides and invalid checklist/interval/date values', () => {
  for (const extra of [{ createdBy: '1' }, { status: 'ACTIVE' }, { planCode: 'x' }, { intervalValue: 0 }, { intervalValue: '1' },
    { anchorDate: '2027-02-29' }, { assetId: '01' }, { assetId: '9223372036854775808' },
    { checklist: [...list, ...list] }, { checklist: [{ ...list[0], extra: true }] }, { checklist: [] }])
    assert.throws(() => types.parseInput(types.CreatePlanInput, { ...create, ...extra }), code('VALIDATION_ERROR'));
  assert.equal(types.parseInput(types.CreatePlanInput, { ...create, name: ' Plan ' }).name, 'Plan');
});
test('Update/version and pagination validate canonical values without mutation overrides', () => {
  const good = { name: 'New', reason: 'Fixture', expectedVersion: '1', expectedRevisionNo: 1 };
  for (const extra of [{ assetId: '2' }, { status: 'PAUSED' }, { expectedVersion: '01' }, { expectedVersion: 1 }, { expectedRevisionNo: 0 }])
    assert.throws(() => types.parseInput(types.UpdatePlanInput, { ...good, ...extra }), code('VALIDATION_ERROR'));
  assert.throws(() => types.parseInput(types.UpdatePlanInput, { reason: 'x', expectedVersion: '1', expectedRevisionNo: 1 }), code('VALIDATION_ERROR'));
  for (const query of [{ page: 0 }, { page: 100001 }, { limit: 101 }, { limit: '20' }, { unexpected: true }])
    assert.throws(() => types.parseInput(types.ListPlanInput, query), code('VALIDATION_ERROR'));
});
test('DATE mapping round-trips years 0001–0099, leap/end-month without timezone shift', () => {
  for (const date of ['0001-01-01', '0099-12-31', '2028-02-29', '2027-01-31']) assert.equal(mapper.sqlDate(mapper.dateValue(date)), date);
  assert.throws(() => mapper.dateValue('2027-02-29'));
  assert.throws(() => mapper.sqlDate(new Date('2027-01-01T07:00:00Z')));
});
test('Canonical audit JSON preserves bigint precision, stable keys and mutable snapshots without raw models', () => {
  assert.equal(JSON.stringify(mapper.canonicalJson({ z: 9007199254740993n, a: { d: 1, b: true } })), '{"a":{"b":true,"d":1},"z":"9007199254740993"}');
  assert.equal(mapper.sameJson({ b: 2, a: 1 }, { a: 1, b: 2 }), true);
  assert.throws(() => mapper.canonicalJson({ bad: undefined }));
});
test('Known partial unique is translated narrowly; unrelated SQL errors remain sanitized technical failures', () => {
  const dbError = message => new Prisma.PrismaClientKnownRequestError('Internal SQL details', { code: 'P2010', clientVersion: '6.19.3', meta: { code: '23505', message } });
  assert.throws(() => mapper.maintenanceFailure(dbError('duplicate key value violates unique constraint "maintenance_one_open_plan"')), code('ACTIVE_PLAN_EXISTS'));
  for (const message of ['maintenance_plans_plan_code_key', 'maintenance_periods_plan_id_sequence_no_key'])
    assert.throws(() => mapper.maintenanceFailure(dbError(message)), e => e.code === 'INTERNAL_SERVER_ERROR' && !e.message.includes(message) && !JSON.stringify(e).includes('Internal SQL details'));
});
test('Repository scope predicates are database filters and transaction helpers reject root-client fallback', () => {
  const repo = new MaintenancePlanRepository();
  const query = types.parseInput(types.ListPlanInput, { departmentId: '2', q: 'metadata' });
  const where = repo.where({ custodianId: 13n }, query);
  assert.deepEqual(where.asset.AND[0], { custodianId: 13n }); assert.deepEqual(where.asset.AND[1], { deletedAt: null });
  assert.equal(where.OR[0].name.contains, 'metadata'); assert.equal(JSON.stringify(where, (_, v) => typeof v === 'bigint' ? String(v) : v).includes('createdBy'), false);
  assert.throws(() => assertMaintenanceTransaction({ $queryRaw() {}, $transaction() {} }), code('INTERNAL_SERVER_ERROR'));
});
test('Complete-context loader uses bounded batch queries and rejects truncation instead of claiming metadata complete', async () => {
  const repo = new MaintenancePlanRepository(); let calls = 0;
  const model = { findMany: async q => { calls++; assert.equal(q.take, 5001); return []; } };
  const tx = { maintenancePlanRevision: model, maintenancePeriod: model, maintenancePause: model, maintenanceWork: model };
  const plans = Array.from({ length: 100 }, (_, i) => ({ id: BigInt(i + 1) }));
  assert.equal((await repo.loadComplete(tx, plans)).size, 100); assert.equal(calls, 4);
  tx.maintenancePlanRevision = { findMany: async () => Array.from({ length: 5001 }, () => ({})) };
  await assert.rejects(repo.loadComplete(tx, plans), code('VALIDATION_ERROR'));
});
test('Asset include redacts expected FORBIDDEN only; technical authorization failures propagate', async () => {
  const { AppError } = require('../../src/lib/errors.ts');
  const tx = { user: { findFirst: async () => ({ id: 1n }) } };
  let auth = new MaintenanceAuthorization({ authorize: async () => { throw new AppError('Denied', 403, 'FORBIDDEN'); } });
  assert.equal((await auth.readableAssets(tx, { id: 1n }, [1n], true)).size, 0);
  auth = new MaintenanceAuthorization({ authorize: async () => { throw new Error('Technical query failure'); } });
  await assert.rejects(auth.readableAssets(tx, { id: 1n }, [1n], true), /Technical query failure/);
});
