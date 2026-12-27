import '../allocation/register.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { NotificationService } = require('../../src/modules/notifications/notification.service.ts');
const { NotificationRepository } = require('../../src/modules/notifications/notification.repository.ts');
const { AuthoritativeNotificationRecipientPolicy } = require('../../src/modules/notifications/notification.policy.ts');
const { RbacAllocationPolicy } = require('../../src/modules/asset-allocation/allocation.policy.ts');
const { AppError } = require('../../src/lib/errors.ts');
const schema = require('../../src/modules/notifications/notification.schema.ts');
const events = require('../../src/modules/notifications/notification.events.ts');
const { notificationTemplate } = require('../../src/modules/notifications/notification.templates.ts');
const { mapNotification } = require('../../src/modules/notifications/notification.mapper.ts');
const { APPROVED_NOTIFICATION_EVENTS, MAINTENANCE_NOTIFICATION_EVENTS, NOTIFICATION_EVENT_TYPES } = require('../../src/modules/notifications/notification.types.ts');
const { fixture } = require('../allocation/fixture.cjs');
const now = new Date('2026-12-19T08:00:00.000Z');
const pending = { eventType: 'ALLOCATION_HANDOVER_PENDING', referenceType: 'ALLOCATION', headerId: 501n, actorId: 40n };
function reference(event = 'ALLOCATION_HANDOVER_PENDING') {
  const f = fixture(), row = { ...f.state.header, items: [{ ...f.state.item }] };
  if (event !== pending.eventType) Object.assign(row, { status: event === 'ALLOCATION_RECEIVED' ? 'COMPLETED' : 'CANCELLED',
    receiptResult: event === 'ALLOCATION_RECEIVED' ? 'RECEIVED' : 'NOT_RECEIVED', respondedBy: 15n, respondedAt: now,
    ...(event === 'ALLOCATION_RECEIVED' ? { receivedBy: 15n, receivedAt: now, completedBy: 15n, completedAt: now } : {}) });
  return row;
}
function emissionHarness(row = reference(), policyOverride) {
  const calls = [], tx = { $queryRaw: async () => [] };
  const repo = {
    lockAndFindBusinessReference: async (client, id) => { assert.equal(client, tx); assert.equal(id, 501n); return row; },
    insertIfAbsent: async (client, data) => { assert.equal(client, tx); calls.push(data); return { created: true, id: 9007199254740993n }; },
  };
  const policy = policyOverride ?? { evaluate: async (client, recipientId) => {
    assert.equal(client, tx); calls.push(['eligibility', recipientId]); return { status: 'ELIGIBLE', recipientId };
  } };
  const service = new NotificationService({ $transaction() { throw Error('Emission touched root client'); } }, repo, policy);
  return { service, repo, tx, calls };
}
const grant = (permission, scope = 'ALL', roleCode = 'NVQLTS', targets = {}) => ({ permission, scope, roleCode, ...targets });
function policyHarness(grants) {
  const f = fixture(), lookups = [];
  for (const user of f.state.users) user.authUserId = '11111111-1111-4111-8111-111111111111';
  f.state.item.fromDepartmentId = 3n; f.state.item.toDepartmentId = 3n;
  f.state.asset.transactionItems = [{ transaction: { ...f.state.header, items: [{ ...f.state.item }] } }];
  f.tx.$queryRaw = async (_parts, id) => f.state.users.filter(u => u.id === id);
  const source = { load: async (db, _id, permission) => {
    assert.equal(db, f.tx); lookups.push(permission); return grants.filter(g => g.permission === permission);
  }, loadAll() { throw Error('Display catalog must not be used'); } };
  return { ...f, lookups, policy: new AuthoritativeNotificationRecipientPolicy(new RbacAllocationPolicy(source)) };
}

test('IDs are canonical bounded BIGINT strings externally and bigint internally, never Number', () => {
  for (const id of ['1', '9007199254740993', '9223372036854775807']) assert.equal(schema.NotificationIdSchema.parse(id), id);
  for (const id of ['', '0', '-1', '+1', '01', '1e2', '1.0', ' 1', '1 ', '1\n', '1\r\n', '1\u2028', '9223372036854775808', 1, 1n])
    assert.equal(schema.NotificationIdSchema.safeParse(id).success, false);
  assert.equal(schema.InternalNotificationIdSchema.parse(9007199254740993n), 9007199254740993n);
  for (const id of [0n, -1n, 9223372036854775808n, 1, '1']) assert.equal(schema.InternalNotificationIdSchema.safeParse(id).success, false);
});
test('Query validation defaults and bounded decimal page/limit/status reject coercion, unknown fields and numeric inputs', () => {
  assert.deepEqual(schema.NotificationListQuerySchema.parse({}), { page: 1, limit: 20, status: 'ALL' });
  assert.deepEqual(schema.NotificationListQuerySchema.parse({ page: '100000', limit: '100', status: 'READ' }), { page: 100000, limit: 100, status: 'READ' });
  for (const query of [{ page: '1e2' }, { page: '' }, { page: '+1' }, { page: '1.5' }, { page: '0' }, { page: '100001' },
    { page: '1\n' }, { page: '1\r\n' }, { page: '1\u2028' }, { page: 1 }, { limit: '1\n' },
    { limit: '101' }, { limit: '01' }, { status: 'read' }, { recipientId: '1' }])
    assert.equal(schema.NotificationListQuerySchema.safeParse(query).success, false, JSON.stringify(query));
});
test('Event keys are deterministic, exact V1 and reject event/reference mismatch or untrusted context fields', () => {
  const input = { eventType: pending.eventType, referenceType: 'ALLOCATION', headerId: 25n };
  assert.equal(events.buildNotificationEventKey(input), 'ALLOCATION:25:ALLOCATION_HANDOVER_PENDING:V1');
  assert.equal(events.buildNotificationEventKey(input), events.buildNotificationEventKey({ ...input }));
  assert.throws(() => events.buildNotificationEventKey({ ...input, referenceType: 'TRANSFER' }));
  assert.throws(() => events.buildNotificationEventKey({ ...input, headerId: 25 }));
  assert.throws(() => schema.NotificationEmissionContextSchema.parse({ ...pending, recipientId: 123n }));
});
test('The nine N-10 events retain their emitters; Maintenance events use a separate emission path', () => {
  assert.equal(APPROVED_NOTIFICATION_EVENTS.length, 9); assert.equal(events.PENDING_NOTIFICATION_EVENTS.length, 0);
  assert.equal(MAINTENANCE_NOTIFICATION_EVENTS.length, 6);
  assert.deepEqual(NOTIFICATION_EVENT_TYPES, [...APPROVED_NOTIFICATION_EVENTS, ...MAINTENANCE_NOTIFICATION_EVENTS]);
  for (const event of APPROVED_NOTIFICATION_EVENTS) {
    assert.equal(events.approvedEventDefinition(event).approval, 'BUSINESS_APPROVED');
    assert.equal(typeof notificationTemplate(event).title, 'string');
  }
  for (const eventType of MAINTENANCE_NOTIFICATION_EVENTS) {
    assert.throws(() => events.approvedEventDefinition(eventType), { code: 'NOTIFICATION_EVENT_NOT_APPROVED' });
    assert.throws(() => schema.NotificationEmissionContextSchema.parse({ ...pending, eventType }));
  }
  for (const event of ['UNKNOWN', 'TRANSFER_RECONCILED', '__proto__']) {
    assert.throws(() => events.approvedEventDefinition(event), { code: 'NOTIFICATION_EVENT_NOT_APPROVED' });
    assert.throws(() => notificationTemplate(event), { code: 'NOTIFICATION_EVENT_NOT_APPROVED' });
  }
  assert.throws(() => { events.NOTIFICATION_EVENT_DEFINITIONS.TRANSFER_RECEIVED.approval = 'BUSINESS_APPROVED'; }, TypeError);
});
test('Generic templates are centralized, fixed, immutable and have no business content interpolation', () => {
  assert.deepEqual(notificationTemplate(pending.eventType), { title: 'Phiếu chờ tiếp nhận', message: 'Bạn có phiếu bàn giao chờ tiếp nhận.' });
  assert.equal(notificationTemplate('ALLOCATION_RECEIVED').title, 'Đã tiếp nhận tài sản');
  assert.equal(notificationTemplate('ALLOCATION_NOT_RECEIVED').message, 'Phiếu bàn giao được xác nhận chưa tiếp nhận.');
  assert.throws(() => { notificationTemplate(pending.eventType).title = 'Asset name'; }, TypeError);
});
test('DTO is JSON-safe with exact large IDs, UTC timestamps, null unread state and no internal fields', () => {
  const row = { id: 9007199254740993n, recipientId: 1n, actorId: 2n, eventKey: 'internal', eventType: pending.eventType,
    title: 'Title', message: 'Message', referenceType: 'ALLOCATION', referenceId: 9007199254740995n, readAt: null, createdAt: now };
  const dto = mapNotification(row);
  assert.equal(dto.id, '9007199254740993'); assert.equal(dto.referenceId, '9007199254740995');
  assert.equal(dto.createdAt, '2026-12-19T08:00:00.000Z'); assert.equal(dto.readAt, null);
  assert.deepEqual(Object.keys(dto).sort(), ['id', 'eventType', 'title', 'message', 'referenceType', 'referenceId', 'readAt', 'createdAt'].sort());
  assert.doesNotThrow(() => JSON.stringify(dto)); assert.equal(mapNotification({ ...row, readAt: now }).readAt, now.toISOString());
});
test('Pending emission reloads the persisted recipient and records the real caller rather than handoverBy', async () => {
  const f = emissionHarness(); const result = await f.service.emitForBusinessEvent(f.tx, pending);
  assert.deepEqual(result, { status: 'CREATED', notificationId: '9007199254740993' });
  assert.deepEqual(f.calls[0], ['eligibility', 15n]); assert.equal(f.calls[1].actorId, 40n); assert.equal(f.calls[1].recipientId, 15n);
  assert.equal(f.calls[1].eventKey, 'ALLOCATION:501:ALLOCATION_HANDOVER_PENDING:V1');
  assert.equal(f.calls[1].title, 'Phiếu chờ tiếp nhận');
});
for (const eventType of ['ALLOCATION_RECEIVED', 'ALLOCATION_NOT_RECEIVED']) test(`${eventType} sends only to persisted creator`, async () => {
  const f = emissionHarness(reference(eventType));
  await f.service.emitForBusinessEvent(f.tx, { ...pending, eventType, actorId: 15n });
  assert.deepEqual(f.calls[0], ['eligibility', 10n]); assert.equal(f.calls[1].recipientId, 10n);
});
test('Emission rejects drafts, wrong post-state, missing references, multiple items and wrong receipt actor without inserting', async () => {
  for (const mutate of [r => { r.status = 'DRAFT'; }, r => { r.receiptResult = 'RECEIVED'; }, r => { r.items = []; },
    r => { r.items.push({ ...r.items[0] }); }, r => { r.transactionType = 'TRANSFER'; }, r => { r.items[0].transactionId = 999n; }]) {
    const row = reference(); mutate(row); const f = emissionHarness(row);
    await assert.rejects(f.service.emitForBusinessEvent(f.tx, pending), { code: 'NOTIFICATION_EVENT_STATE_INVALID' }); assert.equal(f.calls.length, 0);
  }
  const missing = emissionHarness(null); await assert.rejects(missing.service.emitForBusinessEvent(missing.tx, pending), { code: 'NOTIFICATION_REFERENCE_NOT_FOUND' });
  const received = emissionHarness(reference('ALLOCATION_RECEIVED'));
  await assert.rejects(received.service.emitForBusinessEvent(received.tx, { ...pending, eventType: 'ALLOCATION_RECEIVED', actorId: 40n }), { code: 'NOTIFICATION_EVENT_STATE_INVALID' });
});
test('Core refuses unknown/mismatched events before reference lookup and rejects caller overrides and root client emission', async () => {
  const f = emissionHarness(); f.repo.lockAndFindBusinessReference = () => { throw Error('Unapproved event reached database'); };
  for (const eventType of ['TRANSFER_RECONCILED', 'RECOVERY_CANCELLED', 'UNKNOWN'])
    await assert.rejects(f.service.emitForBusinessEvent(f.tx, { ...pending, eventType }));
  await assert.rejects(f.service.emitForBusinessEvent(f.tx, { ...pending, eventType: 'TRANSFER_RECEIVED' }));
  for (const field of ['recipientId', 'title', 'message', 'eventKey'])
    await assert.rejects(f.service.emitForBusinessEvent(f.tx, { ...pending, [field]: 'override' }));
  await assert.rejects(f.service.emitForBusinessEvent({ $queryRaw() {}, $transaction() {} }, pending), { code: 'NOTIFICATION_TRANSACTION_REQUIRED' });
});
test('Duplicate and expected ineligibility have explicit results; technical errors propagate unchanged', async () => {
  const f = emissionHarness(); f.repo.insertIfAbsent = async () => ({ created: false });
  assert.deepEqual(await f.service.emitForBusinessEvent(f.tx, pending), { status: 'DUPLICATE' });
  const skipped = emissionHarness(reference(), { evaluate: async () => ({ status: 'SKIPPED_RECIPIENT_INELIGIBLE', reason: 'RECIPIENT_UNMAPPED' }) });
  assert.deepEqual(await skipped.service.emitForBusinessEvent(skipped.tx, pending), { status: 'SKIPPED', reason: 'RECIPIENT_UNMAPPED' });
  assert.equal(skipped.calls.length, 0);
  for (const point of ['policy', 'repository']) {
    const error = new Error('technical failure'); const bad = emissionHarness();
    if (point === 'policy') bad.service = new NotificationService({}, bad.repo, { evaluate: async () => { throw error; } });
    else bad.repo.insertIfAbsent = async () => { throw error; };
    await assert.rejects(bad.service.emitForBusinessEvent(bad.tx, pending), e => e === error);
  }
});
test('Actor equal to recipient is not suppressed', async () => {
  const f = emissionHarness(); await f.service.emitForBusinessEvent(f.tx, { ...pending, actorId: 15n });
  assert.equal(f.calls[1].recipientId, f.calls[1].actorId);
});
test('Malformed eligibility output or authorization of a different recipient fails closed before insert', async () => {
  for (const result of [{ status: 'ELIGIBLE', recipientId: 999n }, { status: 'unexpected' }]) {
    const f = emissionHarness(reference(), { evaluate: async () => result });
    await assert.rejects(f.service.emitForBusinessEvent(f.tx, pending), { code: 'NOTIFICATION_ELIGIBILITY_INVALID' });
    assert.equal(f.calls.length, 0);
  }
});
for (const [user, reason] of [[undefined, 'RECIPIENT_NOT_FOUND'], [{ id: 15n, isActive: false, authUserId: 'mapped' }, 'RECIPIENT_INACTIVE'],
  [{ id: 15n, isActive: true, authUserId: null }, 'RECIPIENT_UNMAPPED']]) test(`Eligibility skips ${reason} before grant lookup`, async () => {
  const tx = { $queryRaw: async () => user ? [user] : [] };
  const policy = new AuthoritativeNotificationRecipientPolicy({ authorize() { throw Error('Unexpected authorization'); } });
  assert.deepEqual(await policy.evaluate(tx, 15n, reference(), pending.eventType), { status: 'SKIPPED_RECIPIENT_INELIGIBLE', reason });
});
test('Pending requires both independent read and receive grants, never asset.read or display catalog', async () => {
  for (const missing of ['asset.handover.read', 'asset.handover.receive']) {
    const f = policyHarness(['asset.handover.read', 'asset.handover.receive'].filter(p => p !== missing).map(p => grant(p)));
    assert.equal((await f.policy.evaluate(f.tx, 15n, reference(), pending.eventType)).reason, 'RECIPIENT_PERMISSION_DENIED');
  }
  const f = policyHarness([grant('asset.handover.read', 'SELF', 'NPT'), grant('asset.handover.receive', 'SELF', 'NPT')]);
  assert.equal((await f.policy.evaluate(f.tx, 15n, reference(), pending.eventType)).status, 'ELIGIBLE');
  assert.deepEqual(f.lookups, ['asset.handover.read', 'asset.handover.receive']);
});
test('Result creator who changed role can use FULL ticket scope; createdBy alone never creates PERSONAL access', async () => {
  const f = policyHarness([grant('asset.allocation.read', 'DEPARTMENT', 'NVKT', { departmentId: 3n })]);
  assert.equal((await f.policy.evaluate(f.tx, 10n, reference('ALLOCATION_RECEIVED'), 'ALLOCATION_RECEIVED')).status, 'ELIGIBLE');
  f.state.header.handoverBy = 40n;
  const personal = policyHarness([grant('asset.allocation.read', 'SELF', 'NPT')]); personal.state.header.handoverBy = 40n;
  assert.equal((await personal.policy.evaluate(personal.tx, 10n, reference('ALLOCATION_RECEIVED'), 'ALLOCATION_RECEIVED')).reason, 'RECIPIENT_OUT_OF_SCOPE');
});
test('ADMIN cannot bypass role ceiling; invalid scope/config and technical authorization failures are not skips', async () => {
  const f = policyHarness([grant('asset.handover.read', 'ALL', 'ADMIN')]);
  assert.equal((await f.policy.evaluate(f.tx, 15n, reference(), pending.eventType)).reason, 'RECIPIENT_PERMISSION_DENIED');
  for (const error of [new AppError('Bad scope', 403, 'INVALID_SECURITY_GRANT'), new AppError('Unavailable', 503, 'AUTHORIZATION_UNAVAILABLE'),
    new AppError('Bad config', 403, 'AUTHORIZATION_NOT_CONFIGURED'), new Error('Database timeout')]) {
    const policy = new AuthoritativeNotificationRecipientPolicy({ authorize: async () => { throw error; } });
    await assert.rejects(policy.evaluate(f.tx, 15n, reference(), pending.eventType), e => e === error);
  }
});
test('Eligibility derives permissions from approved definitions and rejects unknown events or forged definitions', async () => {
  const policy = new AuthoritativeNotificationRecipientPolicy();
  const tx = { $queryRaw() { throw Error('Unapproved definition reached database'); } };
  for (const event of ['UNKNOWN', 'RECOVERY_CANCELLED', { permissions: [], approval: 'BUSINESS_APPROVED', referenceType: 'ALLOCATION' }])
    await assert.rejects(policy.evaluate(tx, 15n, reference(), event), { code: 'NOTIFICATION_EVENT_NOT_APPROVED' });
});
test('Repository insertion is parameterized and only an empty RETURNING result is a duplicate', async () => {
  const repo = new NotificationRepository(), data = { recipientId: 1n, actorId: 2n, referenceId: 25n,
    eventType: 'ALLOCATION_RECEIVED', referenceType: 'ALLOCATION', eventKey: 'ALLOCATION:25:ALLOCATION_RECEIVED:V1', title: 'Title', message: 'Message' };
  const calls = [], tx = { $queryRaw: async (parts, ...values) => { calls.push([parts.join('?'), values]); return []; } };
  assert.deepEqual(await repo.insertIfAbsent(tx, data), { created: false });
  assert.match(calls[0][0], /ON CONFLICT\(recipient_id,event_key\) DO NOTHING/); assert.ok(calls[0][1].includes(data.eventKey));
  const error = new Error('FK/CHECK/ACL/storage'); tx.$queryRaw = async () => { throw error; };
  await assert.rejects(repo.insertIfAbsent(tx, data), e => e === error);
});
test('List/count use identical recipient/status predicates and service requests a shared REPEATABLE READ snapshot', async () => {
  const calls = [], db = { notification: { findMany: async q => { calls.push(q); return []; }, count: async q => { calls.push(q); return 0; } } };
  const root = { $transaction: async (run, options) => { assert.equal(options.isolationLevel, 'RepeatableRead'); return run(db); } };
  const service = new NotificationService(root);
  const result = await service.list(9n, { status: 'UNREAD' });
  assert.deepEqual(calls[0].where, { recipientId: 9n, readAt: null }); assert.deepEqual(calls[0].where, calls[1].where);
  assert.deepEqual(calls[1].orderBy, [{ createdAt: 'desc' }, { id: 'desc' }]); assert.equal(result.pagination.totalPages, 0);
});
test('Mark-read fallback remains recipient-scoped; foreign and missing share not-found semantics', async () => {
  const repo = new NotificationRepository(), tx = { $queryRaw: async () => [], notification: { findFirst: async q => {
    assert.deepEqual(q.where, { id: 33n, recipientId: 9n }); return null;
  } } };
  await assert.rejects(repo.markRead(tx, 9n, 33n), { code: 'NOTIFICATION_NOT_FOUND' });
  tx.notification.findFirst = async () => ({ id: 33n, readAt: now });
  assert.deepEqual(await repo.markRead(tx, 9n, 33n), { id: 33n, readAt: now });
});
test('Read-all is one conditional UPDATE returning actual affected rows, never an item loop', async () => {
  const calls = [], repo = new NotificationRepository(), db = { $executeRaw: async (parts, ...args) => { calls.push([parts.join('?'), args]); return 7; } };
  assert.equal(await repo.markAllRead(db, 9n), 7); assert.equal(calls.length, 1);
  assert.match(calls[0][0], /WHERE recipient_id=\? AND read_at IS NULL/); assert.deepEqual(calls[0][1], [9n]);
});
