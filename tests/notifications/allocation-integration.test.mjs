import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { transactionContract } from '../allocation/contracts.mjs';
import { notificationTemplate } from './core.fixture.mjs';
import { allocationFixture, AllocationService, instrumentRuntime, AppError } from './allocation.fixture.mjs';

const received = { result: 'RECEIVED', conditionAfter: 'GOOD' };
const refused = { result: 'NOT_RECEIVED', note: 'private-refusal-not-for-notification', conditionAfter: 'DEGRADED' };
function publicContract(dto) {
  assert.equal(transactionContract.safeParse(dto).success, true);
  for (const key of ['notification', 'notificationId', 'notificationStatus', 'eventKey']) assert.equal(Object.hasOwn(dto, key), false);
}

test('Allocation notifications: real workflows, recipient parity and complete transaction rollback on a non-owner runtime', {
  skip: !process.env.NOTIFICATION_TEST_CLUSTER_URL && 'Requires explicit isolated Notification PostgreSQL cluster', timeout: 300000,
}, async t => {
  const f = await allocationFixture(), outcomes = [];
  async function changeGrant(user, permission, data, run) {
    const where = { userRole: { userId: user.id }, rolePermission: { permission: { permissionCode: permission } } };
    const rows = await f.admin.permissionScopeGrant.findMany({ where });
    await f.admin.permissionScopeGrant.updateMany({ where, data });
    try { return await run(); } finally {
      for (const row of rows) await f.admin.permissionScopeGrant.update({ where: { id: row.id }, data: { isActive: row.isActive, revokedAt: row.revokedAt, expiresAt: row.expiresAt, createdAt: row.createdAt } });
    }
  }
  function capture() {
    const results = [];
    const service = new AllocationService(f.runtime, undefined, { async emitForBusinessEvent(tx, context) {
      const result = await f.notifications.emitForBusinessEvent(tx, context); results.push(result); return result;
    } });
    return { service, results };
  }
  async function pending() { const a = await f.asset(); return { a, dto: await f.business.create(f.creator.id, f.input(a)) }; }
  async function assertEvent(id, eventType, recipientId, actorId) {
    const row = (await f.rows(id)).find(n => n.eventType === eventType); assert.ok(row);
    assert.equal(row.referenceId, BigInt(id)); assert.equal(row.referenceType, 'ALLOCATION');
    assert.equal(row.recipientId, recipientId); assert.equal(row.actorId, actorId);
    assert.equal(row.eventKey, `ALLOCATION:${id}:${eventType}:V1`);
    assert.equal(row.title, notificationTemplate(eventType).title); assert.equal(row.message, notificationTemplate(eventType).message);
    return row;
  }
  try {
    await t.test('verified fresh migration #1-#10 and non-owner/NOBYPASSRLS runtime', async () => {
      assert.deepEqual(f.runtimeIdentity, { name: 'ips_app_runtime_v1', rolsuper: false, rolbypassrls: false, owner_member: false });
      assert.equal((await f.verify()).profile.pass, true);
    });
    await t.test('SUBMIT and parsed default mode emit exactly one pending event with actual actor, not physical deliverer', async () => {
      for (const extra of [{ mode: 'SUBMIT' }, {}]) {
        const a = await f.asset(), before = await f.snapshot(a);
        const dto = await f.business.create(f.creator.id, f.input(a, extra)); publicContract(dto); assert.equal(dto.status, 'PENDING');
        const after = await f.snapshot(a, dto.id); assert.deepEqual(after.asset, before.asset); assert.equal(after.history.length, 0);
        assert.equal(after.notifications.length, 1);
        await assertEvent(dto.id, 'ALLOCATION_HANDOVER_PENDING', f.receiver.id, f.creator.id);
        assert.notEqual(f.creator.id, f.handover.id);
      }
    });
    await t.test('DRAFT create/edit/detail never emit; submit transitions the same header and emits once', async () => {
      const a = await f.asset(), draft = await f.business.create(f.creator.id, f.input(a, { mode: 'DRAFT' }));
      assert.equal((await f.rows(draft.id)).length, 0);
      await f.business.patch(f.creator.id, BigInt(draft.id), { reason: 'Draft note' });
      await f.business.detail(f.creator.id, BigInt(draft.id)); assert.equal((await f.rows(draft.id)).length, 0);
      const dto = await f.business.submit(f.creator.id, f.submit(draft.id)); publicContract(dto);
      assert.equal(dto.id, draft.id); assert.equal(dto.transactionCode, draft.transactionCode); assert.equal(dto.status, 'PENDING');
      assert.equal((await f.rows(dto.id)).length, 1);
      await assertEvent(dto.id, 'ALLOCATION_HANDOVER_PENDING', f.receiver.id, f.creator.id);
      await assert.rejects(f.business.submit(f.creator.id, f.submit(dto.id)), { code: 'HANDOVER_ALREADY_CREATED' });
      assert.equal((await f.rows(dto.id)).length, 1);
    });
    await t.test('RECEIVED updates assignment/header/item/history and emits the creator result; retry remains conflict', async () => {
      const { a, dto } = await pending(); const result = await f.business.receipt(f.receiver.id, BigInt(dto.id), received); publicContract(result);
      const s = await f.snapshot(a, dto.id); assert.equal(s.header.status, 'COMPLETED'); assert.equal(s.header.receiptResult, 'RECEIVED');
      assert.equal(s.asset.lifecycleStatus, 'IN_USE'); assert.equal(s.asset.custodianId, f.receiver.id); assert.equal(s.asset.locationId, f.room.id);
      assert.equal(s.header.items[0].conditionAfter, 'GOOD'); assert.equal(s.history.filter(h => h.eventType === 'ALLOCATED').length, 1);
      assert.equal(s.assignmentStartedAt.toISOString(), s.history[0].createdAt.toISOString());
      assert.equal(s.notifications.length, 2); await assertEvent(dto.id, 'ALLOCATION_RECEIVED', f.creator.id, f.receiver.id);
      await assert.rejects(f.business.receipt(f.receiver.id, BigInt(dto.id), received), { code: 'RECEIPT_ALREADY_CONFIRMED' });
      assert.deepEqual(await f.snapshot(a, dto.id), s);
    });
    await t.test('NOT_RECEIVED cancels only header/item, preserves asset/history and emits no sensitive refusal data', async () => {
      const { a, dto } = await pending(), before = await f.snapshot(a, dto.id);
      const result = await f.business.receipt(f.receiver.id, BigInt(dto.id), refused); publicContract(result);
      const after = await f.snapshot(a, dto.id); assert.equal(after.header.status, 'CANCELLED'); assert.equal(after.header.receiptResult, 'NOT_RECEIVED');
      assert.deepEqual(after.asset, before.asset); assert.deepEqual(after.history, before.history); assert.equal(after.assignmentStartedAt, null);
      const row = await assertEvent(dto.id, 'ALLOCATION_NOT_RECEIVED', f.creator.id, f.receiver.id);
      assert.ok(!(row.title + row.message).includes(refused.note)); assert.equal(after.notifications.length, 2);
    });
    await t.test('legitimate self-recipient workflow retains self-notification without changing business rules', async () => {
      await f.grant(f.creator, 'asset.handover.receive', 'SELF');
      const a = await f.asset(), dto = await f.business.create(f.creator.id, f.input(a, { custodianId: f.creator.id.toString() }));
      await assertEvent(dto.id, 'ALLOCATION_HANDOVER_PENDING', f.creator.id, f.creator.id);
      await f.business.receipt(f.creator.id, BigInt(dto.id), refused);
      await assertEvent(dto.id, 'ALLOCATION_NOT_RECEIVED', f.creator.id, f.creator.id);
    });
    await t.test('missing/inactive receiver and missing receive permission remain business rejections, not forced skips', async () => {
      const start = await f.admin.notification.count();
      const a = await f.asset(); await assert.rejects(f.business.create(f.creator.id, f.input(a, { custodianId: '9223372036854775807' })), { code: 'INVALID_RECIPIENT' });
      await f.admin.user.update({ where: { id: f.receiver.id }, data: { isActive: false } });
      try { await assert.rejects(f.business.create(f.creator.id, f.input(a)), { code: 'INVALID_RECIPIENT' }); }
      finally { await f.admin.user.update({ where: { id: f.receiver.id }, data: { isActive: true } }); }
      await changeGrant(f.receiver, 'asset.handover.receive', { revokedAt: new Date() }, async () => {
        await assert.rejects(f.business.create(f.creator.id, f.input(a)), { code: 'FORBIDDEN' });
      });
      assert.equal(await f.admin.notification.count(), start);
      assert.equal(await f.admin.assetTransaction.count({ where: { items: { some: { assetId: a.id } } } }), 0);
    });
    await t.test('missing/revoked/expired read permission skips pending emission while a valid business operation commits', async () => {
      for (const data of [{ isActive: false }, { revokedAt: new Date() }, { createdAt: new Date(Date.now() - 60000), expiresAt: new Date(Date.now() - 1000) }]) {
        await changeGrant(f.receiver, 'asset.handover.read', data, async () => {
          const a = await f.asset(), c = capture(), dto = await c.service.create(f.creator.id, f.input(a));
          assert.equal(dto.status, 'PENDING'); assert.equal((await f.rows(dto.id)).length, 0);
          assert.deepEqual(c.results, [{ status: 'SKIPPED', reason: 'RECIPIENT_PERMISSION_DENIED' }]);
          await assert.rejects(f.business.detail(f.receiver.id, BigInt(dto.id), true), { code: 'FORBIDDEN' });
        });
      }
    });
    await t.test('unmapped receiver is a real expected notification skip; business does not require provider mapping', async () => {
      await f.admin.user.update({ where: { id: f.receiver.id }, data: { authUserId: null } });
      try {
        const a = await f.asset(), c = capture(), dto = await c.service.create(f.creator.id, f.input(a));
        assert.equal(dto.status, 'PENDING'); assert.deepEqual(c.results, [{ status: 'SKIPPED', reason: 'RECIPIENT_UNMAPPED' }]);
        assert.equal((await f.rows(dto.id)).length, 0);
      } finally { await f.admin.user.update({ where: { id: f.receiver.id }, data: { authUserId: f.receiver.authUserId } }); }
    });
    await t.test('result creator missing read/inactive/unmapped skips without undoing a valid receipt', async () => {
      await changeGrant(f.creator, 'asset.allocation.read', { revokedAt: new Date() }, async () => {
        const { dto } = await pending(), c = capture(); await c.service.receipt(f.receiver.id, BigInt(dto.id), received);
        assert.deepEqual(c.results, [{ status: 'SKIPPED', reason: 'RECIPIENT_PERMISSION_DENIED' }]); assert.equal((await f.rows(dto.id)).length, 1);
      });
      for (const [data, reason] of [[{ isActive: false }, 'RECIPIENT_INACTIVE'], [{ authUserId: null }, 'RECIPIENT_UNMAPPED']]) {
        const { dto } = await pending(), c = capture(); await f.admin.user.update({ where: { id: f.creator.id }, data });
        try { await c.service.receipt(f.receiver.id, BigInt(dto.id), refused); assert.deepEqual(c.results, [{ status: 'SKIPPED', reason }]); }
        finally { await f.admin.user.update({ where: { id: f.creator.id }, data: { isActive: true, authUserId: f.creator.authUserId } }); }
        assert.equal((await f.rows(dto.id)).length, 1);
      }
    });
    await t.test('PERSONAL pending eligibility matches actual handover read/receipt access and does not require asset.read', async () => {
      const { dto } = await pending(); const read = await f.business.detail(f.receiver.id, BigInt(dto.id), true);
      assert.equal(read.visibility, 'PERSONAL'); assert.equal(read.asset, null);
      await f.runtime.$transaction(async tx => {
        const reference = await f.repository.lockAndFindBusinessReference(tx, BigInt(dto.id));
        assert.deepEqual(await f.eligibility.evaluate(tx, f.receiver.id, reference, 'ALLOCATION_HANDOVER_PENDING'), { status: 'ELIGIBLE', recipientId: f.receiver.id });
      });
      assert.equal((await f.business.receipt(f.receiver.id, BigInt(dto.id), refused)).status, 'CANCELLED');
    });
    await t.test('creator changes to NVKT with valid DEPARTMENT_TREE read: FULL parity and result delivery survive role change', async () => {
      await f.admin.user.update({ where: { id: f.receiver.id }, data: { departmentId: f.destination.id } });
      const a = await f.asset({ departmentId: f.source.id }), dto = await f.business.create(f.creator.id, f.input(a, { departmentId: f.destination.id.toString() }));
      const old = await f.admin.userRole.findMany({ where: { userId: f.creator.id, role: { roleCode: 'NVQLTS' } } });
      await f.admin.userRole.updateMany({ where: { id: { in: old.map(r => r.id) } }, data: { isActive: false } });
      const grant = await f.grant(f.creator, 'asset.allocation.read', 'DEPARTMENT_TREE', { departmentId: f.department.id }, 'NVKT');
      try {
        assert.equal((await f.business.detail(f.creator.id, BigInt(dto.id))).visibility, 'FULL');
        await f.business.receipt(f.receiver.id, BigInt(dto.id), received);
        await assertEvent(dto.id, 'ALLOCATION_RECEIVED', f.creator.id, f.receiver.id);
      } finally {
        await f.admin.userRole.update({ where: { id: grant.userRoleId }, data: { isActive: false, revokedAt: new Date() } });
        for (const row of old) await f.admin.userRole.update({ where: { id: row.id }, data: { isActive: row.isActive } });
      }
    });
    await t.test('createdBy alone does not grant PERSONAL; one out-of-scope creator read predicate skips the result', async () => {
      const { dto } = await pending();
      await changeGrant(f.creator, 'asset.allocation.read', { revokedAt: new Date() }, async () => {
        const grant = await f.grant(f.creator, 'asset.allocation.read', 'DEPARTMENT', { departmentId: f.outside.id });
        try {
          await assert.rejects(f.business.detail(f.creator.id, BigInt(dto.id)), { code: 'ALLOCATION_NOT_FOUND' });
          const c = capture(); await c.service.receipt(f.receiver.id, BigInt(dto.id), refused);
          assert.deepEqual(c.results, [{ status: 'SKIPPED', reason: 'RECIPIENT_OUT_OF_SCOPE' }]); assert.equal((await f.rows(dto.id)).length, 1);
        } finally { await f.admin.permissionScopeGrant.update({ where: { id: grant.id }, data: { revokedAt: new Date() } }); }
      });
    });
    await t.test('LOCATION_TREE FULL visibility matches the target business API and permits result delivery', async () => {
      const campus = await f.admin.location.create({ data: { locationCode: 'AN-CAMPUS', locationName: 'Fixture campus', locationType: 'AREA' } });
      await f.admin.location.updateMany({ where: { id: { in: [f.warehouse.id, f.room.id] } }, data: { parentId: campus.id } });
      const { dto } = await pending();
      await changeGrant(f.creator, 'asset.allocation.read', { revokedAt: new Date() }, async () => {
        const grant = await f.grant(f.creator, 'asset.allocation.read', 'LOCATION_TREE', { locationId: campus.id });
        try {
          assert.equal((await f.business.detail(f.creator.id, BigInt(dto.id))).visibility, 'FULL');
          await f.business.receipt(f.receiver.id, BigInt(dto.id), refused);
          await assertEvent(dto.id, 'ALLOCATION_NOT_RECEIVED', f.creator.id, f.receiver.id);
        } finally { await f.admin.permissionScopeGrant.update({ where: { id: grant.id }, data: { revokedAt: new Date() } }); }
      });
    });
    await t.test('read does not imply receive: real policy/API parity probe rejects an out-of-scope, non-designated candidate', async () => {
      await f.grant(f.actor, 'asset.handover.read'); await f.grant(f.actor, 'asset.handover.receive', 'SELF');
      const { dto } = await pending();
      assert.equal((await f.business.detail(f.actor.id, BigInt(dto.id), true)).visibility, 'FULL');
      await assert.rejects(f.business.receipt(f.actor.id, BigInt(dto.id), received), { code: 'HANDOVER_NOT_FOUND' });
      await f.runtime.$transaction(async tx => {
        const reference = await f.repository.lockAndFindBusinessReference(tx, BigInt(dto.id));
        assert.deepEqual(await f.eligibility.evaluate(tx, f.actor.id, reference, 'ALLOCATION_HANDOVER_PENDING'),
          { status: 'SKIPPED_RECIPIENT_INELIGIBLE', reason: 'RECIPIENT_OUT_OF_SCOPE' });
      });
      const rows = await f.rows(dto.id); assert.equal(rows.length, 1); assert.equal(rows[0].recipientId, f.receiver.id);
      outcomes.push({ parity: 'read ALL + receive SELF outside ticket for a non-designated policy candidate',
        businessRead: 'FULL', businessReceive: 'HANDOVER_NOT_FOUND', candidateEligibility: 'OUT_OF_SCOPE',
        actualEmittedRecipient: 'persisted designated receiver only', notAValidAlternateBusinessRecipient: true });
    });
    await t.test('adapter parity rejects every-item scope failures, empty items, wrong header type and missing header on real PostgreSQL', async () => {
      const { dto } = await pending();
      await f.business.receipt(f.receiver.id, BigInt(dto.id), received);
      const id = BigInt(dto.id), original = await f.admin.assetTransactionItem.findFirstOrThrow({ where: { transactionId: id } });
      const outside = await f.admin.location.create({ data: { locationCode: 'AN-PARITY-OUT', locationName: 'Outside fixture', locationType: 'ROOM', departmentId: f.outside.id } });
      const otherAsset = await f.asset({ departmentId: f.outside.id, locationId: outside.id });
      const campus = await f.admin.location.findUniqueOrThrow({ where: { locationCode: 'AN-CAMPUS' } });
      await changeGrant(f.creator, 'asset.allocation.read', { revokedAt: new Date() }, async () => {
        const grant = await f.grant(f.creator, 'asset.allocation.read', 'LOCATION_TREE', { locationId: campus.id });
        let extra;
        async function policyResult() {
          return f.runtime.$transaction(async tx => f.eligibility.evaluate(tx, f.creator.id,
            await f.repository.lockAndFindBusinessReference(tx, id), 'ALLOCATION_RECEIVED'));
        }
        try {
          assert.equal((await f.business.detail(f.creator.id, id)).visibility, 'FULL');
          assert.equal((await policyResult()).status, 'ELIGIBLE');
          // Deliberately malformed multi-item fixture, never a valid business
          // workflow: one in-scope item cannot authorize another outside item.
          extra = await f.admin.assetTransactionItem.create({ data: { transactionId: id, assetId: otherAsset.id,
            fromDepartmentId: f.outside.id, toDepartmentId: f.outside.id, fromLocationId: outside.id,
            toLocationId: outside.id, toCustodianId: f.receiver.id } });
          await assert.rejects(f.business.detail(f.creator.id, id), { code: 'ALLOCATION_NOT_FOUND' });
          assert.equal((await policyResult()).reason, 'RECIPIENT_OUT_OF_SCOPE');
          await f.admin.assetTransactionItem.delete({ where: { id: extra.id } }); extra = undefined;
          await f.admin.assetTransactionItem.delete({ where: { id: original.id } });
          // The some-item guard must reject vacuous every-item truth.
          await assert.rejects(f.business.detail(f.creator.id, id), { code: 'ALLOCATION_NOT_FOUND' });
          assert.equal((await policyResult()).reason, 'RECIPIENT_OUT_OF_SCOPE');
        } finally {
          if (extra) await f.admin.assetTransactionItem.delete({ where: { id: extra.id } });
          if (!await f.admin.assetTransactionItem.findUnique({ where: { id: original.id } }))
            await f.admin.assetTransactionItem.create({ data: original });
          await f.admin.permissionScopeGrant.update({ where: { id: grant.id }, data: { revokedAt: new Date() } });
        }
      });
      const other = await f.admin.assetTransaction.create({ data: { transactionCode: 'AN-PARITY-TYPE', transactionType: 'TRANSFER', status: 'DRAFT', createdBy: f.creator.id } });
      for (const [headerId, code] of [[other.id, 'NOTIFICATION_EVENT_STATE_INVALID'], [9223372036854775807n, 'NOTIFICATION_REFERENCE_NOT_FOUND']]) {
        await assert.rejects(f.business.detail(f.creator.id, headerId), { code: 'ALLOCATION_NOT_FOUND' });
        await assert.rejects(f.runtime.$transaction(tx => f.notifications.emitForBusinessEvent(tx, {
          eventType: 'ALLOCATION_RECEIVED', referenceType: 'ALLOCATION', headerId, actorId: f.receiver.id })), { code });
      }
      assert.equal((await f.rows(id)).length, 2);
      outcomes.push({ parity: 'every-item scope + some-item guard + exact header ID/type',
        malformedFixturesAreNotValidBusinessWorkflows: true, unapprovedEmission: false });
    });
    await t.test('recipient hierarchy/configuration failure after RECEIVED writes is technical and rolls back, not expected skip', async () => {
      const { a, dto } = await pending(), before = await f.snapshot(a, dto.id);
      const allRead = await f.admin.permissionScopeGrant.findMany({ where: { userRole: { userId: f.creator.id },
        rolePermission: { permission: { permissionCode: 'asset.allocation.read' } }, scopeType: 'ALL', revokedAt: null } });
      await f.admin.permissionScopeGrant.updateMany({ where: { id: { in: allRead.map(g => g.id) } }, data: { revokedAt: new Date() } });
      await f.admin.department.update({ where: { id: f.department.id }, data: { isActive: false } });
      try { await assert.rejects(f.business.receipt(f.receiver.id, BigInt(dto.id), received), { code: 'INVALID_SECURITY_GRANT' }); }
      finally {
        await f.admin.department.update({ where: { id: f.department.id }, data: { isActive: true } });
        for (const row of allRead) await f.admin.permissionScopeGrant.update({ where: { id: row.id }, data: { revokedAt: row.revokedAt } });
      }
      assert.deepEqual(await f.snapshot(a, dto.id), before);
    });
    await t.test('ADMIN membership is not business authority and no event is fanned out or auto-granted', async () => {
      const admin = await f.user('allocation-admin'), role = await f.admin.role.create({ data: { roleCode: 'ADMIN', roleName: 'ADMIN' } });
      await f.admin.userRole.create({ data: { userId: admin.id, roleId: role.id } });
      const a = await f.asset(), beforeGrants = await f.admin.permissionScopeGrant.count();
      await assert.rejects(f.business.create(admin.id, f.input(a)), { code: 'FORBIDDEN' });
      const dto = await f.business.create(f.creator.id, f.input(a)); assert.equal((await f.rows(dto.id)).length, 1);
      assert.equal(await f.admin.notification.count({ where: { recipientId: admin.id } }), 0); assert.equal(await f.admin.permissionScopeGrant.count(), beforeGrants);
    });
    await t.test('notification duplicate retry preserves readAt/content/createdAt and never makes business receipt retry successful', async () => {
      const { dto } = await pending(), row = (await f.rows(dto.id))[0];
      await f.notifications.markRead(f.receiver.id, row.id); const before = await f.admin.notification.findUniqueOrThrow({ where: { id: row.id } });
      const result = await f.runtime.$transaction(tx => f.notifications.emitForBusinessEvent(tx, { eventType: 'ALLOCATION_HANDOVER_PENDING', referenceType: 'ALLOCATION', headerId: BigInt(dto.id), actorId: f.creator.id }));
      assert.deepEqual(result, { status: 'DUPLICATE' }); assert.deepEqual(await f.admin.notification.findUniqueOrThrow({ where: { id: row.id } }), before);
    });
    await t.test('business authorization/validation/state failures and asset-history write failure produce no result event', async () => {
      const { a, dto } = await pending(), before = await f.snapshot(a, dto.id);
      await assert.rejects(f.business.receipt(f.handover.id, BigInt(dto.id), received));
      assert.deepEqual(await f.snapshot(a, dto.id), before);
      const client = instrumentRuntime(f.runtime, tx => new Proxy(tx, { get(target, key) {
        if (key === 'assetHistory') return new Proxy(target.assetHistory, { get(delegate, op) {
          if (op === 'create') return () => target.$queryRaw`SELECT 1/0`;
          return typeof delegate[op] === 'function' ? delegate[op].bind(delegate) : delegate[op];
        } }); return typeof target[key] === 'function' ? target[key].bind(target) : target[key];
      } }));
      await assert.rejects(new AllocationService(client).receipt(f.receiver.id, BigInt(dto.id), received));
      assert.deepEqual(await f.snapshot(a, dto.id), before);
    });
    await t.test('real notification INSERT ACL denial rolls back the complete RECEIVED business state', async () => {
      const { a, dto } = await pending(), before = await f.snapshot(a, dto.id);
      await f.admin.$executeRawUnsafe('REVOKE INSERT ON public.notifications FROM ips_app_runtime_v1');
      try { await assert.rejects(f.business.receipt(f.receiver.id, BigInt(dto.id), received)); }
      finally { await f.admin.$executeRawUnsafe('GRANT INSERT ON public.notifications TO ips_app_runtime_v1'); }
      assert.deepEqual(await f.snapshot(a, dto.id), before); assert.equal((await f.verify()).profile.pass, true);
      outcomes.push({ failure: 'notification INSERT ACL', rollback: 'header/item/all asset columns/assignment timestamps/history/notifications unchanged' });
    });
    await t.test('real notification FK and CHECK violations are technical failures, never duplicate or skip', async () => {
      for (const state of ['23503', '23514']) {
        const { a, dto } = await pending(), before = await f.snapshot(a, dto.id);
        const client = instrumentRuntime(f.runtime, tx => new Proxy(tx, { get(target, key) {
          if (key !== '$queryRaw') return typeof target[key] === 'function' ? target[key].bind(target) : target[key];
          return (parts, ...values) => {
            if (parts.join(' ').includes('INSERT INTO public.notifications')) { values = [...values]; values[state === '23503' ? 1 : 2] = state === '23503' ? 9223372036854775807n : 'INVALID_EVENT'; }
            return target.$queryRaw(parts, ...values);
          };
        } }));
        await assert.rejects(new AllocationService(client).receipt(f.receiver.id, BigInt(dto.id), received), e => e.code === 'P2010' && String(e.meta?.code) === state);
        assert.deepEqual(await f.snapshot(a, dto.id), before);
      }
    });
    await t.test('grant source technical failure after business writes propagates and rolls back every state field', async () => {
      const { a, dto } = await pending(), before = await f.snapshot(a, dto.id); let triggered = false;
      const client = instrumentRuntime(f.runtime, tx => new Proxy(tx, { get(target, key) {
        if (key !== '$queryRaw') return typeof target[key] === 'function' ? target[key].bind(target) : target[key];
        return (parts, ...values) => {
          if (parts.join(' ').includes('FROM public.permission_scope_grants') && values[0] === f.creator.id) { triggered = true; return target.$queryRaw`SELECT 1/0`; }
          return target.$queryRaw(parts, ...values);
        };
      } }));
      await assert.rejects(new AllocationService(client).receipt(f.receiver.id, BigInt(dto.id), received), { code: 'AUTHORIZATION_UNAVAILABLE' });
      assert.equal(triggered, true); assert.deepEqual(await f.snapshot(a, dto.id), before);
    });
    await t.test('required mapper failure after successful emission rolls back the inserted notification and new business header', async () => {
      const a = await f.asset(), before = await f.snapshot(a); let inserted = false, mapperFailed = false;
      const client = instrumentRuntime(f.runtime, tx => new Proxy(tx, { get(target, key) {
        if (key === '$queryRaw') return async (parts, ...values) => { const rows = await target.$queryRaw(parts, ...values);
          if (parts.join(' ').includes('INSERT INTO public.notifications')) inserted = rows.length === 1; return rows; };
        if (key === 'asset') return new Proxy(target.asset, { get(delegate, op) {
          if (op === 'findMany') return () => { mapperFailed = true; throw new AppError('Required mapper fixture failed.', 500); };
          return typeof delegate[op] === 'function' ? delegate[op].bind(delegate) : delegate[op];
        } }); return typeof target[key] === 'function' ? target[key].bind(target) : target[key];
      } }));
      await assert.rejects(new AllocationService(client).create(f.creator.id, f.input(a)));
      assert.equal(inserted, true); assert.equal(mapperFailed, true); assert.deepEqual(await f.snapshot(a), before);
      assert.equal(await f.admin.assetTransaction.count({ where: { items: { some: { assetId: a.id } } } }), 0);
    });
    if (process.env.NOTIFICATION_EVIDENCE_DIR) writeFileSync(join(process.env.NOTIFICATION_EVIDENCE_DIR, 'allocation-runtime.json'), JSON.stringify({
      runtimeIdentity: f.runtimeIdentity, stage10ProfilePass: (await f.verify()).profile.pass, outcomes,
      integration: 'Actual AllocationService + NotificationService on one non-owner caller transaction; owner seed/diagnostic only',
      providerBanCheckedAtEmission: false, movementEmissionImplemented: false, sharedDeploymentApproved: false,
    }, null, 2) + '\n');
  } finally { await f.close(); }
});
