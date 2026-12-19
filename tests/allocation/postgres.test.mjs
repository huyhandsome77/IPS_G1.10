import './register.mjs';
import { createRequire } from 'node:module';
import { proveContention } from './contention.mjs';
import { regressionRuntime } from '../notifications/legacy-regression-runtime.mjs';
const load = createRequire(import.meta.url);
const { test, before, after } = load('node:test');
const assert = load('node:assert/strict');
const { randomUUID } = load('node:crypto');
const { PrismaClient } = load('@prisma/client');
const { AllocationService } = load('../../src/modules/asset-allocation/allocation.service.ts');
const { AssetRepository } = load('../../src/modules/assets/asset.repository.ts');
const { requireAssetProfileWriteAuthorization } = load('../../src/modules/assets/asset-write-authorization.ts');
const { AppError } = load('../../src/lib/errors.ts');
const { CreateAllocationSchema, EligibleQuerySchema, HistoryQuerySchema, AssetSearchSchema } = load('../../src/modules/asset-allocation/allocation.schema.ts');

// Fail closed: NEVER fall back to DATABASE_URL, reset, migrate, seed, or delete rows.
// The operator must provision the existing migration chain separately.
const url = process.env.SPRINT3_TEST_DATABASE_URL;
const flag = process.env.SPRINT3_ALLOW_DB_WRITES;
const configured = Boolean(url || flag);
const skip = configured ? false : 'BLOCKED: no explicitly authorized isolated PostgreSQL test database';
const prefix = `S3T-${randomUUID().slice(0, 12)}`;
let db, businessDb, db2, observer, svc, creator, recipient, outsider, department, location, warehouse, model, sequence = 0;

before(async () => {
  if (!configured) return;
  let target;
  try { target = new URL(url); } catch { throw new Error('Invalid isolated test database configuration (details suppressed).'); }
  assert.equal(flag, 'isolated-local-test', 'Explicit write authorization is required.');
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(target.hostname), 'Only a local isolated PostgreSQL server is accepted.');
  if (process.env.NOTIFICATION_REGRESSION_RUNTIME_URL) {
    assert.equal(target.pathname, new URL(process.env.NOTIFICATION_REGRESSION_RUNTIME_URL).pathname);
    assert.match(target.pathname, /^\/ips_notification_[a-z0-9_]+$/);
  } else assert.equal(target.pathname, '/ips_sprint3_test', 'Dedicated database ips_sprint3_test is required.');
  assert.ok(['postgres:', 'postgresql:'].includes(target.protocol));
  assert.ok([...target.searchParams].every(([key, value]) => key === 'schema' && value === 'public')
    && target.searchParams.getAll('schema').length <= 1,
  'Only optional schema=public is allowed; connection overrides are forbidden.');
  db = new PrismaClient({ datasourceUrl: url, log: [] });
  businessDb = await regressionRuntime(db, url) ?? db;
  db2 = await regressionRuntime(db, url) ?? new PrismaClient({ datasourceUrl: url, log: [] });
  observer = new PrismaClient({ datasourceUrl: url, log: [] });
  await db.assetTransaction.count(); // Missing schema fails; never deploy automatically.
  department = await db.department.create({ data: { departmentCode: prefix, departmentName: prefix } });
  warehouse = await db.location.create({ data: { locationCode: `${prefix}-WH`, locationName: 'Isolated test warehouse' } });
  location = await db.location.create({ data: { locationCode: `${prefix}-TO`, locationName: 'Isolated test destination' } });
  async function user(label) {
    return db.user.create({ data: { fullName: `${prefix} ${label}`, username: `${prefix}-${label}`,
      email: `${prefix}-${label}@example.invalid`, departmentId: department.id } });
  }
  creator = await user('creator'); recipient = await user('recipient'); outsider = await user('outsider');
  const category = await db.assetCategory.create({ data: { categoryCode: prefix, categoryName: prefix } });
  model = await db.assetModel.create({ data: { categoryId: category.id, modelCode: prefix, modelName: prefix } });
  const policy = {
    // Test-only explicit grants. This policy is never imported by application code.
    authorize: async (_tx, actor) => {
      assert.ok([creator.id, recipient.id, outsider.id].includes(actor));
      return { assets: { assetCode: { startsWith: prefix } }, transactions: { createdBy: creator.id } };
    },
    validateDestination: async (_tx, _actor, id, departmentId, locationId) => {
      assert.equal(id, recipient.id); assert.ok(departmentId === null || departmentId === department.id);
      assert.equal(locationId, location.id);
    },
    validateHandover: async (_tx, _actor, id) => { assert.equal(id, creator.id); },
  };
  svc = new AllocationService(businessDb, policy);
});
after(async () => {
  await Promise.all([db?.$disconnect(), businessDb !== db ? businessDb?.$disconnect() : undefined, db2?.$disconnect(), observer?.$disconnect()]);
  // Keep this run's isolated fixtures for inspection. No business-data cleanup.
});
async function asset() {
  return db.asset.create({ data: { assetCode: `${prefix}-${++sequence}`, assetName: 'Isolated Sprint 3 test asset',
    modelId: model.id, createdBy: creator.id, locationId: warehouse.id, lifecycleStatus: 'IN_STOCK', conditionStatus: 'GOOD' } });
}
function input(a, mode = 'SUBMIT') {
  return CreateAllocationSchema.parse({ mode, assetId: a.id.toString(), allocationType: 'INDIVIDUAL',
    custodianId: recipient.id.toString(), locationId: location.id.toString(),
    ...(mode === 'SUBMIT' ? { handoverBy: creator.id.toString(), expectedHandoverAt: '2026-12-07T02:00:00Z' } : {}) });
}
async function pending(a) { return svc.create(creator.id, input(a)); }
async function snapshot(a, t) {
  return { asset: await db.asset.findUniqueOrThrow({ where: { id: a.id } }),
    header: await db.assetTransaction.findUniqueOrThrow({ where: { id: BigInt(t.id) }, include: { items: true } }),
    history: await db.assetHistory.findMany({ where: { assetId: a.id } }) };
}
async function oneWinner(first, second, table, expectedLoser) {
  const results = await proveContention(businessDb, db2, observer, table,
    (client) => first(new AllocationService(client, svc.policy)), (client) => second(new AllocationService(client, svc.policy)));
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  const loser = results.find((r) => r.status === 'rejected');
  assert.equal(loser.reason.code, expectedLoser);
  return results.find((r) => r.status === 'fulfilled').value;
}
async function assertPending(a, t) {
  const s = await snapshot(a, t); assert.deepEqual(s.asset, a); assert.equal(s.header.status, 'PENDING');
  assert.equal(s.header.receiptResult, null); assert.equal(s.header.items[0].conditionAfter, null);
  assert.equal(s.header.createdBy, creator.id); assert.equal(s.header.handoverBy, creator.id);
  assert.equal(s.header.expectedHandoverAt.toISOString(), '2026-12-07T02:00:00.000Z');
  for (const key of ['respondedBy', 'respondedAt', 'receivedBy', 'receivedAt', 'completedBy', 'completedAt']) assert.equal(s.header[key], null);
  assert.equal(s.history.filter((h) => h.eventType === 'ALLOCATED').length, 0);
  assert.equal(await db.assetTransaction.count({ where: { status: 'PENDING', items: { some: { assetId: a.id } } } }), 1);
}
async function assertReceived(a, t, condition = 'GOOD') {
  const s = await snapshot(a, t); assert.equal(s.header.status, 'COMPLETED'); assert.equal(s.header.receiptResult, 'RECEIVED');
  assert.equal(s.asset.lifecycleStatus, 'IN_USE'); assert.equal(s.asset.locationId, location.id);
  assert.equal(s.asset.departmentId, s.header.items[0].toDepartmentId); assert.equal(s.asset.custodianId, recipient.id);
  assert.equal(s.asset.conditionStatus, a.conditionStatus);
  assert.equal(s.header.createdBy, creator.id); assert.equal(s.header.handoverBy, creator.id);
  assert.equal(s.header.items[0].conditionAfter, condition);
  assert.equal(s.history.filter((h) => h.eventType === 'ALLOCATED').length, 1);
  for (const key of ['respondedBy', 'receivedBy', 'completedBy']) assert.equal(s.header[key], recipient.id);
  assert.equal(+s.header.respondedAt, +s.header.receivedAt); assert.equal(+s.header.receivedAt, +s.header.completedAt);
  assert.equal(await db.assetTransaction.count({ where: { status: 'PENDING', items: { some: { assetId: a.id } } } }), 0);
}
test('PostgreSQL: SUBMIT creates one PENDING item and leaves asset unchanged', { skip }, async () => {
  const a = await asset(); const t = await pending(a); const state = await snapshot(a, t);
  assert.equal(state.header.status, 'PENDING'); assert.equal(state.header.items.length, 1);
  assert.deepEqual(state.asset, a); assert.equal(state.history.length, 0);
});
test('PostgreSQL: multiple DRAFTs do not reserve asset; submit reuses header/code', { skip }, async () => {
  const a = await asset(); const first = await svc.create(creator.id, input(a, 'DRAFT'));
  const second = await svc.create(creator.id, input(a, 'DRAFT'));
  assert.notEqual(first.id, second.id);
  const eligible = await svc.eligible(creator.id, EligibleQuerySchema.parse({ search: a.assetCode }));
  assert.equal(eligible.pagination.total, 1);
  const sent = await svc.submit(creator.id, { allocationId: first.id, handoverBy: creator.id.toString(), expectedHandoverAt: '2026-12-07T02:00:00Z' });
  assert.equal(sent.id, first.id); assert.equal(sent.transactionCode, first.transactionCode);
  assert.equal(await db.assetTransaction.count({ where: { items: { some: { assetId: a.id } } } }), 2);
  assert.deepEqual(await db.asset.findUnique({ where: { id: a.id } }), a);
});
test('PostgreSQL: RECEIVED updates usage, preserves condition and writes exactly one history', { skip }, async () => {
  const a = await asset(); const t = await pending(a);
  await svc.receipt(recipient.id, BigInt(t.id), { result: 'RECEIVED', conditionAfter: 'BROKEN' });
  const state = await snapshot(a, t);
  assert.equal(state.asset.lifecycleStatus, 'IN_USE'); assert.equal(state.asset.custodianId, recipient.id);
  assert.equal(state.asset.locationId, location.id); assert.equal(state.asset.departmentId, null);
  assert.equal(state.asset.conditionStatus, 'GOOD'); assert.equal(state.header.items[0].conditionAfter, 'BROKEN');
  assert.equal(state.history.length, 1); assert.equal(state.history[0].eventType, 'ALLOCATED');
  assert.equal(state.header.respondedAt.getTime(), state.header.receivedAt.getTime());
  assert.equal(state.header.receivedAt.getTime(), state.header.completedAt.getTime());
});
test('PostgreSQL: NOT_RECEIVED stores reason, releases reservation, allows a new allocation', { skip }, async () => {
  const a = await asset(); const t = await pending(a);
  await svc.receipt(recipient.id, BigInt(t.id), { result: 'NOT_RECEIVED', note: ' Declined ' });
  const state = await snapshot(a, t);
  assert.deepEqual(state.asset, a); assert.equal(state.history.length, 0);
  assert.equal(state.header.status, 'CANCELLED'); assert.equal(state.header.receiptNote, 'Declined');
  for (const key of ['receivedBy', 'receivedAt', 'completedBy', 'completedAt']) assert.equal(state.header[key], null);
  const next = await pending(a); assert.notEqual(next.id, t.id);
});
test('PostgreSQL: outsider cannot confirm; repeat receipt cannot duplicate history', { skip }, async () => {
  const a = await asset(); const t = await pending(a);
  await assert.rejects(svc.receipt(outsider.id, BigInt(t.id), { result: 'RECEIVED', conditionAfter: 'GOOD' }), { code: 'RECEIPT_FORBIDDEN' });
  await svc.receipt(recipient.id, BigInt(t.id), { result: 'RECEIVED', conditionAfter: 'GOOD' });
  await assert.rejects(svc.receipt(recipient.id, BigInt(t.id), { result: 'RECEIVED', conditionAfter: 'GOOD' }), { code: 'RECEIPT_ALREADY_CONFIRMED' });
  assert.equal((await snapshot(a, t)).history.length, 1);
});
test('PostgreSQL: history uses historical source and attaches events without duplicate rows', { skip }, async () => {
  const a = await asset(); const t = await pending(a);
  await svc.receipt(recipient.id, BigInt(t.id), { result: 'RECEIVED', conditionAfter: 'GOOD' });
  const history = await svc.history(creator.id, a.assetCode, HistoryQuerySchema.parse({}));
  assert.equal(history.pagination.total, 1); assert.equal(history.data.history.length, 1);
  assert.equal(history.data.history[0].from.locationId, warehouse.id.toString());
  assert.equal(history.data.history[0].to.locationId, location.id.toString());
  assert.equal(history.data.history[0].allocationEvents.length, 1);
});
test('PostgreSQL concurrency: two independent clients SUBMIT same asset', { skip }, async () => {
  const a = await asset(); const t = await oneWinner((s) => s.create(creator.id, input(a)), (s) => s.create(creator.id, input(a)), 'assets', 'ASSET_PENDING_TRANSACTION');
  await assertPending(a, t);
});
test('PostgreSQL concurrency: two drafts become PENDING simultaneously', { skip }, async () => {
  const a = await asset(); const first = await svc.create(creator.id, input(a, 'DRAFT'));
  const second = await svc.create(creator.id, input(a, 'DRAFT'));
  const args = { handoverBy: creator.id.toString(), expectedHandoverAt: '2026-12-07T02:00:00Z' };
  const t = await oneWinner((s) => s.submit(creator.id, { ...args, allocationId: first.id }), (s) => s.submit(creator.id, { ...args, allocationId: second.id }), 'assets', 'ASSET_PENDING_TRANSACTION');
  await assertPending(a, t);
  assert.equal((await snapshot(a, second)).header.status, 'DRAFT');
});
test('PostgreSQL concurrency: duplicate RECEIVED yields one completion and one ALLOCATED', { skip }, async () => {
  const a = await asset(); const t = await pending(a); const body = { result: 'RECEIVED', conditionAfter: 'GOOD' };
  await oneWinner((s) => s.receipt(recipient.id, BigInt(t.id), body), (s) => s.receipt(recipient.id, BigInt(t.id), body), 'asset_transactions', 'RECEIPT_ALREADY_CONFIRMED');
  await assertReceived(a, t);
});
test('PostgreSQL concurrency: RECEIVED races NOT_RECEIVED; only one result persists', { skip }, async () => {
  const a = await asset(); const t = await pending(a);
  await oneWinner((s) => s.receipt(recipient.id, BigInt(t.id), { result: 'RECEIVED', conditionAfter: 'GOOD' }),
    (s) => s.receipt(recipient.id, BigInt(t.id), { result: 'NOT_RECEIVED', note: 'Declined' }), 'asset_transactions', 'RECEIPT_ALREADY_CONFIRMED');
  await assertReceived(a, t);
});
function faultClient(table, operation, mutate) {
  return new Proxy(businessDb, { get(target, key) {
    if (key === '$transaction') return (run, options) => target.$transaction((tx) => run(new Proxy(tx, { get(inner, prop) {
      const value = inner[prop];
      if (prop === table) return new Proxy(value, { get(delegate, method) {
        if (method === operation) return async (args) => {
          if (mutate) return delegate[method]({ ...args, data: mutate(args.data) });
          throw new Error(`Injected ${table}.${operation} failure`);
        };
        return typeof delegate[method] === 'function' ? delegate[method].bind(delegate) : delegate[method];
      } });
      return typeof value === 'function' ? value.bind(inner) : value;
    } })), options);
    return typeof target[key] === 'function' ? target[key].bind(target) : target[key];
  } });
}
for (const [table, operation] of [['asset', 'update'], ['assetHistory', 'create'], ['assetTransactionItem', 'update'], ['assetTransaction', 'update']]) {
  test(`PostgreSQL rollback: ${table}.${operation} failure leaves all four tables unchanged`, { skip }, async () => {
    const a = await asset(); const t = await pending(a); const initial = await snapshot(a, t);
    // Inject a service write failure inside a REAL PostgreSQL transaction, then
    // inspect persisted state through a fresh query. Not a mock rollback claim.
    const faulty = new AllocationService(faultClient(table, operation), svc.policy);
    await assert.rejects(faulty.receipt(recipient.id, BigInt(t.id), { result: 'RECEIVED', conditionAfter: 'GOOD' }), /Injected/);
    assert.deepEqual(await snapshot(a, t), initial);
  });
}
test('PostgreSQL: DEPARTMENT allocation requires valid representative and persists department', { skip }, async () => {
  const a = await asset();
  const t = await svc.create(creator.id, { ...input(a), allocationType: 'DEPARTMENT', departmentId: department.id.toString() });
  await svc.receipt(recipient.id, BigInt(t.id), { result: 'RECEIVED', conditionAfter: 'GOOD' });
  await assertReceived(a, t); assert.equal((await snapshot(a, t)).asset.departmentId, department.id);
});
test('PostgreSQL: invalid representative and denied permission leave database unchanged', { skip }, async () => {
  for (const kind of ['representative', 'permission', 'handover']) {
    const a = await asset(); const policy = { ...svc.policy,
      [kind === 'permission' ? 'authorize' : kind === 'handover' ? 'validateHandover' : 'validateDestination']:
        async () => { throw new AppError('Test policy denied.', 403, 'FORBIDDEN'); } };
    if (kind === 'permission') {
      policy.authorize = async (client, actor, permission) => {
        if (permission === 'asset.allocation.create') throw new AppError('Test policy denied.', 403, 'FORBIDDEN');
        return svc.policy.authorize(client, actor, permission);
      };
      await new AllocationService(businessDb, policy).list(creator.id, { page: 1, limit: 20 });
    }
    await assert.rejects(new AllocationService(businessDb, policy).create(creator.id, input(a)), { code: 'FORBIDDEN' });
    assert.deepEqual(await db.asset.findUnique({ where: { id: a.id } }), a);
    assert.equal(await db.assetTransactionItem.count({ where: { assetId: a.id } }), 0);
  }
});
test('PostgreSQL: inactive recipient, handover user, department and location rejected', { skip }, async () => {
  const key = `${prefix}-inactive`;
  const user = await db.user.create({ data: { fullName: key, username: key, email: `${key}@example.invalid`, isActive: false } });
  const dept = await db.department.create({ data: { departmentCode: key, departmentName: key, isActive: false } });
  const loc = await db.location.create({ data: { locationCode: key, locationName: key, isActive: false } });
  for (const [change, code] of [[{ custodianId: user.id.toString() }, 'INVALID_RECIPIENT'], [{ handoverBy: user.id.toString() }, 'INVALID_HANDOVER_USER'],
    [{ allocationType: 'DEPARTMENT', departmentId: dept.id.toString() }, 'INVALID_DEPARTMENT'], [{ locationId: loc.id.toString() }, 'INVALID_LOCATION']]) {
    const a = await asset(); await assert.rejects(svc.create(creator.id, { ...input(a), ...change }), { code });
    assert.equal(await db.assetTransactionItem.count({ where: { assetId: a.id } }), 0);
  }
});
for (const type of ['TRANSFER', 'RECOVERY']) test(`PostgreSQL: pending ${type} conflicts with allocation`, { skip }, async () => {
  const a = await asset(); await db.assetTransaction.create({ data: { transactionCode: `${prefix}-${type}`, transactionType: type,
    status: 'PENDING', createdBy: creator.id, handoverBy: creator.id, expectedReceiverId: recipient.id,
    expectedHandoverAt: new Date('2026-12-07T02:00:00Z'), items: { create: { assetId: a.id } } } });
  await assert.rejects(svc.create(creator.id, input(a)), { code: 'ASSET_PENDING_TRANSACTION' });
  assert.deepEqual(await db.asset.findUnique({ where: { id: a.id } }), a);
});
test('PostgreSQL: stale source and malformed multi-item receipt rejected without partial writes', { skip }, async () => {
  const a = await asset(); const t = await pending(a);
  await db.asset.update({ where: { id: a.id }, data: { locationId: location.id } });
  const initial = await snapshot(a, t);
  await assert.rejects(svc.receipt(recipient.id, BigInt(t.id), { result: 'RECEIVED', conditionAfter: 'GOOD' }), { code: 'TRANSACTION_CONFLICT' });
  assert.deepEqual(await snapshot(a, t), initial);
  const other = await asset(); await db.assetTransactionItem.create({ data: { transactionId: BigInt(t.id), assetId: other.id } });
  const multi = await snapshot(a, t);
  await assert.rejects(svc.receipt(recipient.id, BigInt(t.id), { result: 'RECEIVED', conditionAfter: 'GOOD' }), { code: 'TRANSACTION_CONFLICT' });
  assert.deepEqual(await snapshot(a, t), multi);
});
test('PostgreSQL: assignmentStartedAt selects scoped matching effective history', { skip }, async () => {
  const a = await asset(); const t = await pending(a);
  await svc.receipt(recipient.id, BigInt(t.id), { result: 'RECEIVED', conditionAfter: 'GOOD' });
  for (const [year, custodian] of [[2030, recipient.id], [2031, recipient.id], [2032, outsider.id]]) {
    const date = new Date(`${year}-01-01T00:00:00Z`);
    await db.assetTransaction.create({ data: { transactionCode: `${prefix}-history-${year}`, transactionType: 'ALLOCATION', status: 'COMPLETED',
      allocationType: 'INDIVIDUAL', createdBy: creator.id, handoverBy: creator.id, expectedHandoverAt: date,
      receiptResult: 'RECEIVED', respondedBy: custodian, receivedBy: custodian, completedBy: custodian,
      respondedAt: date, receivedAt: date, completedAt: date,
      items: { create: { assetId: a.id, toCustodianId: custodian, toLocationId: location.id } } } });
  }
  const result = await svc.searchAssets(creator.id, AssetSearchSchema.parse({ assetCode: a.assetCode, page: '1' }));
  assert.equal(result.data[0].assignmentStartedAt, '2031-01-01T00:00:00.000Z');
  const restricted = new AllocationService(businessDb, { ...svc.policy, authorize: async () => ({
    assets: { id: a.id }, transactions: { id: BigInt(t.id) } }) });
  assert.equal((await restricted.searchAssets(creator.id, AssetSearchSchema.parse({ assetCode: a.assetCode }))).data[0].assignmentStartedAt,
    (await snapshot(a, t)).header.receivedAt.toISOString());
});
test('PostgreSQL: scoped list/count/detail/write exclude private asset and transaction', { skip }, async () => {
  const a = await asset(); const allowed = await pending(a); const privateAsset = await asset(); const hidden = await pending(privateAsset);
  const restricted = new AllocationService(businessDb, { ...svc.policy, authorize: async () => ({ assets: { id: a.id }, transactions: { id: BigInt(allowed.id) } }) });
  const list = await restricted.list(creator.id, { page: 1, limit: 20 });
  assert.equal(list.pagination.total, 1); assert.equal(list.data[0].id, allowed.id);
  assert.equal((await restricted.searchAssets(creator.id, AssetSearchSchema.parse({}))).pagination.total, 1);
  assert.equal((await restricted.detail(creator.id, BigInt(allowed.id))).id, allowed.id);
  await assert.rejects(restricted.detail(creator.id, BigInt(hidden.id)), { code: 'ALLOCATION_NOT_FOUND' });
  await assert.rejects(restricted.create(creator.id, input(privateAsset)), { code: 'ASSET_NOT_FOUND' });
  const before = await snapshot(privateAsset, hidden);
  await assert.rejects(restricted.receipt(recipient.id, BigInt(hidden.id), { result: 'RECEIVED', conditionAfter: 'GOOD' }), { code: 'HANDOVER_NOT_FOUND' });
  assert.deepEqual(await snapshot(privateAsset, hidden), before);

  // FB-01: a target-dependent policy must also cover the resulting write.
  const editableAsset = await asset();
  const editable = await svc.create(creator.id, input(editableAsset, 'DRAFT'));
  const editableBefore = await snapshot(editableAsset, editable);
  const targetPolicy = { ...svc.policy, validateDestination: async () => {},
    authorize: async () => ({ assets: { id: editableAsset.id }, transactions: { items: { every: { toCustodianId: recipient.id } } } }) };
  await assert.rejects(new AllocationService(businessDb, targetPolicy).patch(creator.id, BigInt(editable.id),
    { custodianId: outsider.id.toString() }), { code: 'ALLOCATION_NOT_FOUND' });
  assert.deepEqual(await snapshot(editableAsset, editable), editableBefore, 'post-write scope rejection rolls back header and item');

  const delivererPolicy = { ...svc.policy, validateHandover: async () => {},
    authorize: async () => ({ assets: { id: editableAsset.id }, transactions: { handoverBy: creator.id } }) };
  await svc.patch(creator.id, BigInt(editable.id), { handoverBy: creator.id.toString() });
  const beforeSend = await snapshot(editableAsset, editable);
  await assert.rejects(new AllocationService(businessDb, delivererPolicy).submit(creator.id,
    { allocationId: editable.id, handoverBy: recipient.id.toString(), expectedHandoverAt: '2026-12-07T02:00:00Z' }), { code: 'HANDOVER_NOT_FOUND' });
  assert.deepEqual(await snapshot(editableAsset, editable), beforeSend, 'failed send restores DRAFT and source snapshot');

  const directAsset = await asset();
  const headersBeforeDirect = await db.assetTransaction.count();
  const directPolicy = { ...svc.policy, validateHandover: async () => {},
    authorize: async (_tx, _actor, permission) => ({ assets: { id: directAsset.id },
      transactions: permission === 'asset.handover.create' ? { handoverBy: creator.id } : { createdBy: creator.id } }) };
  await assert.rejects(new AllocationService(businessDb, directPolicy).create(creator.id,
    { ...input(directAsset), handoverBy: recipient.id.toString() }), { code: 'HANDOVER_NOT_FOUND' });
  assert.equal(await db.assetTransactionItem.count({ where: { assetId: directAsset.id } }), 0, 'failed direct SUBMIT leaves no header/item');
  assert.equal(await db.assetTransaction.count(), headersBeforeDirect, 'failed direct SUBMIT leaves no orphan header');
  assert.deepEqual(await db.asset.findUniqueOrThrow({ where: { id: directAsset.id } }), directAsset);
  assert.equal(await db.assetHistory.count({ where: { assetId: directAsset.id } }), 0);
});
test('PostgreSQL rollback: real history CHECK violation rolls back all four tables', { skip }, async () => {
  const a = await asset(); const t = await pending(a); const before = await snapshot(a, t);
  const bad = new AllocationService(faultClient('assetHistory', 'create', (data) => ({ ...data, eventType: 'INVALID_S3_EVENT' })), svc.policy);
  await assert.rejects(bad.receipt(recipient.id, BigInt(t.id), { result: 'RECEIVED', conditionAfter: 'GOOD' }),
    (error) => String(error.message).includes('asset_histories_event_type_check'));
  assert.deepEqual(await snapshot(a, t), before);
});
test('PostgreSQL concurrency: NOT_RECEIVED wins against RECEIVED with no usage/history change', { skip }, async () => {
  const a = await asset(); const t = await pending(a);
  await oneWinner((s) => s.receipt(recipient.id, BigInt(t.id), { result: 'NOT_RECEIVED', note: 'Declined' }),
    (s) => s.receipt(recipient.id, BigInt(t.id), { result: 'RECEIVED', conditionAfter: 'GOOD' }), 'asset_transactions', 'RECEIPT_ALREADY_CONFIRMED');
  const state = await snapshot(a, t); assert.deepEqual(state.asset, a); assert.equal(state.history.length, 0);
  assert.equal(state.header.status, 'CANCELLED'); assert.equal(state.header.receiptResult, 'NOT_RECEIVED');
  assert.equal(state.header.respondedBy, recipient.id); assert.ok(state.header.respondedAt);
  for (const key of ['receivedAt', 'receivedBy', 'completedAt', 'completedBy']) assert.equal(state.header[key], null);
  assert.equal(state.header.items[0].conditionAfter, null);
  assert.equal(await db.assetTransaction.count({ where: { status: 'PENDING', items: { some: { assetId: a.id } } } }), 0);
});
for (const operation of ['PATCH', 'DELETE']) test(`PostgreSQL concurrency: Sprint 2 ${operation} locks before RECEIVED`, { skip }, async () => {
  const a = await asset(); const t = await pending(a);
  const auth = await requireAssetProfileWriteAuthorization(creator.id, operation === 'PATCH' ? 'asset.update' : 'asset.delete', businessDb, svc.policy);
  const results = await proveContention(businessDb, db2, observer, 'assets',
    (client) => operation === 'PATCH' ? new AssetRepository(client).updateAssetWithSpecificationsAndHistory(a.id, { conditionStatus: 'BROKEN' }, creator.id, undefined, undefined, auth)
      : new AssetRepository(client).softDeleteAssetWithHistory(a.id, creator.id, auth),
    (client) => new AllocationService(client, svc.policy).receipt(recipient.id, BigInt(t.id), { result: 'RECEIVED', conditionAfter: 'GOOD' }));
  if (operation === 'DELETE') {
    // Current Sprint 3 repository already refuses deletion while PENDING.
    // Taking the asset lock first must not bypass that existing business guard.
    assert.equal(results[0].status, 'rejected'); assert.equal(results[0].reason.code, 'ASSET_IN_USE');
    assert.equal(results[1].status, 'fulfilled'); await assertReceived(a, t);
    assert.equal((await snapshot(a, t)).asset.deletedAt, null);
    return;
  }
  assert.equal(results[0].status, 'fulfilled'); assert.equal(results[1].status, 'rejected');
  assert.equal(results[1].reason.code, operation === 'PATCH' ? 'ASSET_CONDITION_BLOCKED' : 'ASSET_NOT_ELIGIBLE');
  const state = await snapshot(a, t); assert.equal(state.header.status, 'PENDING'); assert.equal(state.header.receiptResult, null);
  for (const key of ['respondedBy', 'respondedAt', 'receivedBy', 'receivedAt', 'completedBy', 'completedAt']) assert.equal(state.header[key], null);
  assert.equal(state.asset.custodianId, null); assert.equal(state.asset.departmentId, null); assert.equal(state.asset.locationId, warehouse.id);
  assert.equal(state.asset.lifecycleStatus, 'IN_STOCK'); assert.equal(state.header.items[0].conditionAfter, null);
  assert.equal(state.history.filter((h) => h.eventType === 'ALLOCATED').length, 0);
  if (operation === 'PATCH') assert.equal(state.asset.conditionStatus, 'BROKEN'); else assert.ok(state.asset.deletedAt);
});
test('PostgreSQL concurrency: RECEIVED wins before Sprint 2 DELETE', { skip }, async () => {
  const a = await asset(); const t = await pending(a);
  const auth = await requireAssetProfileWriteAuthorization(creator.id, 'asset.delete', businessDb, svc.policy);
  const results = await proveContention(businessDb, db2, observer, 'assets',
    (client) => new AllocationService(client, svc.policy).receipt(recipient.id, BigInt(t.id), { result: 'RECEIVED', conditionAfter: 'GOOD' }),
    (client) => new AssetRepository(client).softDeleteAssetWithHistory(a.id, creator.id, auth));
  assert.equal(results[0].status, 'fulfilled'); assert.equal(results[1].status, 'rejected'); assert.equal(results[1].reason.code, 'ASSET_IN_USE');
  await assertReceived(a, t);
});

test('PostgreSQL concurrency: CANCEL vs RECEIVED', { skip: 'BLOCKED: API-11 disabled until cancellation permission and audit exist' }, () => {});
