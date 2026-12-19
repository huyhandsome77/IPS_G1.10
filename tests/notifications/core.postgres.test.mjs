import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { coreFixture, NotificationService, NotificationRepository, AuthoritativeNotificationRecipientPolicy, deferred, waitForLock } from './core.fixture.mjs';

const state = code => error => error.code === 'P2010' && String(error.meta?.code) === code;
const rawReadAt = async (db, id) => (await db.$queryRaw`SELECT read_at::text AS stamp FROM public.notifications WHERE id=${id}`)[0]?.stamp;
test('Notification Core on real dedicated non-owner PostgreSQL runtime', {
  skip: !process.env.NOTIFICATION_TEST_CLUSTER_URL && 'Requires explicit isolated Notification PostgreSQL cluster', timeout: 300000
}, async t => {
  const f = await coreFixture();
  const emit = ref => f.runtime.$transaction(tx => f.service.emitForBusinessEvent(tx, ref.context));
  const rowsFor = id => f.admin.notification.findMany({ where: { referenceId: id } });
  let pending, inserted, a, b, first, second, third, foreign, runtimeIdentity;
  try {
    await t.test('Actual runtime is not owner/superuser/BYPASSRLS and lacks owner membership', async () => {
      const [row] = await f.runtime.$queryRaw`SELECT current_user AS name,rolsuper,rolbypassrls,
        pg_has_role(current_user,'ips_migration_owner_v1','MEMBER') AS owner_member,
        (SELECT pg_get_userbyid(relowner) FROM pg_class WHERE oid='public.notifications'::regclass) AS table_owner
        FROM pg_roles WHERE rolname=current_user`;
      assert.deepEqual(row, { name: 'ips_app_runtime_v1', rolsuper: false, rolbypassrls: false, owner_member: false, table_owner: 'ips_migration_owner_v1' });
      runtimeIdentity = row;
      assert.equal((await f.verify()).profile.pass, true);
    });
    await t.test('Pending event uses persisted designated recipient and PERSONAL read+receive without asset.read', async () => {
      pending = await f.reference();
      assert.equal(await f.admin.notification.count(), 0, 'Fixtures do not trigger business hooks');
      inserted = await emit(pending); assert.equal(inserted.status, 'CREATED');
      const [row] = await rowsFor(pending.header.id);
      assert.equal(row.recipientId, f.receiver.id); assert.equal(row.actorId, f.actor.id);
      assert.notEqual(row.actorId, f.handover.id);
      assert.equal(row.eventKey, `ALLOCATION:${pending.header.id}:ALLOCATION_HANDOVER_PENDING:V1`);
      assert.equal(row.message, 'Bạn có phiếu bàn giao chờ tiếp nhận.');
      assert.ok(!row.message.includes(pending.asset.assetName));
      const permissions = await f.admin.permissionScopeGrant.findMany({ where: { userRole: { userId: f.receiver.id } },
        include: { rolePermission: { include: { permission: true } } } });
      assert.ok(!permissions.some(g => g.rolePermission.permission.permissionCode === 'asset.read'));
    });
    await t.test('Repeated emission returns DUPLICATE and preserves original read_at/created_at/content', async () => {
      await f.service.markRead(f.receiver.id, BigInt(inserted.notificationId));
      const before = await rowsFor(pending.header.id);
      assert.deepEqual(await emit(pending), { status: 'DUPLICATE' });
      assert.deepEqual(await rowsFor(pending.header.id), before);
    });
    await t.test('Concurrent same-recipient/event emission creates one row', async () => {
      const ref = await f.reference();
      const results = await Promise.all(Array.from({ length: 6 }, () => emit(ref)));
      assert.equal(results.filter(r => r.status === 'CREATED').length, 1);
      assert.equal(results.filter(r => r.status === 'DUPLICATE').length, 5);
      assert.equal((await rowsFor(ref.header.id)).length, 1);
    });
    await t.test('Concurrent repository INSERTs without a business-header lock still deduplicate through the exact unique conflict target', async () => {
      const ref = await f.reference();
      const data = { recipientId: f.receiver.id, actorId: f.actor.id, referenceId: ref.header.id, referenceType: 'ALLOCATION',
        eventType: 'ALLOCATION_HANDOVER_PENDING', eventKey: `ALLOCATION:${ref.header.id}:ALLOCATION_HANDOVER_PENDING:V1`,
        title: 'Phiếu chờ tiếp nhận', message: 'Bạn có phiếu bàn giao chờ tiếp nhận.' };
      const rows = await Promise.all(Array.from({ length: 6 }, () => f.runtime.$transaction(tx => f.repository.insertIfAbsent(tx, data))));
      assert.equal(rows.filter(row => row.created).length, 1); assert.equal(rows.filter(row => !row.created).length, 5);
      assert.equal((await rowsFor(ref.header.id)).length, 1);
    });
    await t.test('Repository allows the same event key for different recipients without deciding business recipients', async () => {
      const other = await f.user('repo-other-recipient');
      const existing = (await rowsFor(pending.header.id))[0];
      const data = { ...existing, recipientId: other.id };
      assert.equal((await f.runtime.$transaction(tx => f.repository.insertIfAbsent(tx, data))).created, true);
      assert.equal((await rowsFor(pending.header.id)).length, 2);
    });
    for (const post of ['RECEIVED', 'NOT_RECEIVED']) await t.test(`${post} sends to the creator under FULL ticket scope with fixed generic content`, async () => {
      const ref = await f.reference({ post }); assert.equal((await emit(ref)).status, 'CREATED');
      const [row] = await rowsFor(ref.header.id);
      assert.equal(row.recipientId, f.creator.id); assert.equal(row.actorId, f.receiver.id);
      assert.ok(!row.message.includes('Private')); assert.ok(!row.message.includes(ref.header.receiptNote ?? 'not-used'));
    });
    await t.test('Changed creator role is accepted when its current NVKT read grant still covers the ticket', async () => {
      await f.admin.userRole.updateMany({ where: { userId: f.creator.id }, data: { isActive: false, revokedAt: new Date() } });
      await f.grant(f.creator, 'asset.allocation.read', 'ALL', {}, 'NVKT');
      const ref = await f.reference({ post: 'RECEIVED' }); assert.equal((await emit(ref)).status, 'CREATED');
      assert.equal((await rowsFor(ref.header.id))[0].recipientId, f.creator.id);
    });
    await t.test('Creator alone is not PERSONAL visibility and an outside department grant skips the result event', async () => {
      for (const scope of ['SELF', 'DEPARTMENT']) {
        const outside = await f.user('outside-' + scope.toLowerCase());
        await f.grant(outside, 'asset.allocation.read', scope, scope === 'DEPARTMENT' ? { departmentId: f.outside.id } : {}, scope === 'SELF' ? 'NPT' : 'NVKT');
        const ref = await f.reference({ post: 'RECEIVED', by: outside });
        assert.deepEqual(await emit(ref), { status: 'SKIPPED', reason: 'RECIPIENT_OUT_OF_SCOPE' });
        assert.equal((await rowsFor(ref.header.id)).length, 0);
      }
    });
    await t.test('Missing read or receive permission skips without substituting another recipient', async () => {
      for (const permission of ['asset.handover.read', 'asset.handover.receive']) {
        const receiver = await f.user('only-' + permission.split('.').at(-1));
        await f.grant(receiver, permission, 'SELF', {}, 'NPT');
        const ref = await f.reference({ to: receiver });
        assert.deepEqual(await emit(ref), { status: 'SKIPPED', reason: 'RECIPIENT_PERMISSION_DENIED' });
        assert.equal((await rowsFor(ref.header.id)).length, 0);
      }
    });
    await t.test('Inactive and unmapped recipients skip; a missing recipient is reported by policy without a network/provider call', async () => {
      for (const [tag, options, reason] of [['inactive', { active: false }, 'RECIPIENT_INACTIVE'], ['unmapped', { mapped: false }, 'RECIPIENT_UNMAPPED']]) {
        const receiver = await f.user(tag, options), ref = await f.reference({ to: receiver });
        assert.deepEqual(await emit(ref), { status: 'SKIPPED', reason });
      }
      const policy = new AuthoritativeNotificationRecipientPolicy();
      const reference = await f.runtime.$transaction(tx => f.repository.lockAndFindBusinessReference(tx, pending.header.id));
      const missing = await f.runtime.$transaction(tx => policy.evaluate(tx, 9223372036854775807n, reference, 'ALLOCATION_HANDOVER_PENDING'));
      assert.deepEqual(missing, { status: 'SKIPPED_RECIPIENT_INELIGIBLE', reason: 'RECIPIENT_NOT_FOUND' });
    });
    await t.test('ADMIN stale ALL grants are discarded by the role ceiling, without a business bypass', async () => {
      const adminUser = await f.user('business-admin');
      const role = await f.admin.role.create({ data: { roleCode: 'ADMIN', roleName: 'ADMIN' } });
      await f.admin.userRole.create({ data: { userId: adminUser.id, roleId: role.id } });
      // Deliberately stale grants seeded by fixture owner; the authoritative
      // adapter must discard them at the ADMIN role ceiling, never bypass.
      await f.grant(adminUser, 'asset.handover.read', 'ALL', {}, 'ADMIN');
      await f.grant(adminUser, 'asset.handover.receive', 'ALL', {}, 'ADMIN');
      const ref = await f.reference({ to: adminUser });
      assert.deepEqual(await emit(ref), { status: 'SKIPPED', reason: 'RECIPIENT_PERMISSION_DENIED' });
    });
    await t.test('Self-notification is retained when actor and eligible recipient are the same user', async () => {
      const ref = await f.reference(); ref.context.actorId = f.receiver.id;
      assert.equal((await emit(ref)).status, 'CREATED');
      const [row] = await rowsFor(ref.header.id); assert.equal(row.actorId, row.recipientId);
    });
    await t.test('Caller rollback removes both its business write and the notification; no global/autocommit emission', async () => {
      const ref = await f.reference();
      await assert.rejects(f.runtime.$transaction(async tx => {
        await tx.assetTransaction.update({ where: { id: ref.header.id }, data: { reason: 'Must roll back' } });
        assert.equal((await f.service.emitForBusinessEvent(tx, ref.context)).status, 'CREATED');
        throw Error('ROLLBACK_CALLER');
      }), /ROLLBACK_CALLER/);
      assert.equal((await rowsFor(ref.header.id)).length, 0);
      assert.equal((await f.admin.assetTransaction.findUnique({ where: { id: ref.header.id } })).reason, ref.header.reason);
    });
    await t.test('Expected recipient ineligibility commits a valid caller write without inserting a notification', async () => {
      const receiver = await f.user('no-grants'), ref = await f.reference({ to: receiver });
      await f.runtime.$transaction(async tx => {
        await tx.assetTransaction.update({ where: { id: ref.header.id }, data: { reason: 'Committed with skip' } });
        assert.deepEqual(await f.service.emitForBusinessEvent(tx, ref.context), { status: 'SKIPPED', reason: 'RECIPIENT_PERMISSION_DENIED' });
      });
      assert.equal((await f.admin.assetTransaction.findUnique({ where: { id: ref.header.id } })).reason, 'Committed with skip');
      assert.equal((await rowsFor(ref.header.id)).length, 0);
    });
    await t.test('Actual FK technical failure propagates and rolls back the caller business write', async () => {
      const ref = await f.reference();
      await assert.rejects(f.runtime.$transaction(async tx => {
        await tx.assetTransaction.update({ where: { id: ref.header.id }, data: { reason: 'Must roll back' } });
        await f.service.emitForBusinessEvent(tx, { ...ref.context, actorId: 9223372036854775807n });
      }), state('23503'));
      assert.equal((await f.admin.assetTransaction.findUnique({ where: { id: ref.header.id } })).reason, ref.header.reason);
      assert.equal((await rowsFor(ref.header.id)).length, 0);
    });
    await t.test('Repository CHECK and ACL/RLS failures are never returned as duplicate', async () => {
      const data = { recipientId: f.receiver.id, actorId: f.actor.id, eventType: 'ALLOCATION_RECEIVED', referenceType: 'TRANSFER', referenceId: pending.header.id,
        eventKey: 'invalid-check', title: 'Title', message: 'Message' };
      await assert.rejects(f.runtime.$transaction(tx => f.repository.insertIfAbsent(tx, data)), state('23514'));
      const valid = { ...data, referenceType: 'ALLOCATION', eventKey: `ALLOCATION:${pending.header.id}:ALLOCATION_RECEIVED:V1` };
      await assert.rejects(f.anon.$transaction(tx => f.repository.insertIfAbsent(tx, valid)), state('42501'));
      try {
        await f.admin.$executeRawUnsafe('GRANT SELECT,INSERT ON public.notifications TO anon');
        await f.admin.$executeRawUnsafe('GRANT USAGE ON SEQUENCE public.notifications_id_seq TO anon');
        await assert.rejects(f.anon.$transaction(tx => f.repository.insertIfAbsent(tx, valid)), error => state('42501')(error) && /row-level security/i.test(error.meta?.message));
      } finally {
        await f.admin.$executeRawUnsafe('REVOKE ALL ON public.notifications FROM anon');
        await f.admin.$executeRawUnsafe('REVOKE ALL ON SEQUENCE public.notifications_id_seq FROM anon');
      }
      assert.equal((await f.verify()).profile.pass, true);
    });
    await t.test('Invalid authoritative scope configuration throws rather than becoming an eligibility skip', async () => {
      const receiver = await f.user('invalid-scope');
      const department = await f.admin.department.create({ data: { departmentCode: 'INVALID-ROOT', departmentName: 'Inactive root', isActive: false } });
      await f.grant(receiver, 'asset.handover.read', 'DEPARTMENT', { departmentId: department.id });
      await f.grant(receiver, 'asset.handover.receive');
      const ref = await f.reference({ to: receiver });
      await assert.rejects(emit(ref), { code: 'INVALID_SECURITY_GRANT' }); assert.equal((await rowsFor(ref.header.id)).length, 0);
    });
    await t.test('Inbox list/count predicates isolate recipients and correctly filter READ/UNREAD with stable ID ordering', async () => {
      a = await f.user('inbox-a'); b = await f.user('inbox-b');
      await f.runtime.$transaction(async tx => { first = await f.inbox(a.id, { tx }); second = await f.inbox(a.id, { tx }); third = await f.inbox(a.id, { tx }); });
      foreign = await f.inbox(b.id); await f.inbox(b.id);
      await f.service.markRead(a.id, first.id);
      const all = await f.service.list(a.id);
      assert.deepEqual(all.data.map(row => row.id), [third.id, second.id, first.id].map(String));
      assert.equal(all.pagination.total, 3); assert.equal((await f.service.unreadCount(a.id)).unreadCount, 2);
      assert.equal((await f.service.list(a.id, { status: 'READ' })).pagination.total, 1);
      assert.equal((await f.service.list(a.id, { status: 'UNREAD' })).pagination.total, 2);
      assert.equal((await f.service.list(b.id)).pagination.total, 2);
      assert.ok(!Object.keys(all.data[0]).some(k => ['recipientId', 'actorId', 'eventKey'].includes(k)));
    });
    await t.test('Pagination, empty page and empty inbox preserve correct totals and JSON-safe DTOs', async () => {
      const page = await f.service.list(a.id, { page: 2, limit: 2 });
      assert.deepEqual(page.data.map(row => row.id), [first.id.toString()]);
      assert.deepEqual(page.pagination, { page: 2, limit: 2, total: 3, totalPages: 2 });
      assert.deepEqual((await f.service.list(a.id, { page: 100 })).data, []);
      const empty = await f.user('empty-inbox');
      assert.deepEqual(await f.service.list(empty.id), { data: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } });
      assert.doesNotThrow(() => JSON.stringify(page));
    });
    await t.test('List count and items use one actual REPEATABLE READ snapshot despite a concurrent insert', async () => {
      const counted = deferred(), release = deferred();
      class PausedCount extends NotificationRepository {
        async countByRecipient(...args) { const total = await super.countByRecipient(...args); counted.resolve(); await release.promise; return total; }
      }
      const listing = new NotificationService(f.runtime, new PausedCount()).list(a.id);
      try { await counted.promise; await f.inbox(a.id); } finally { release.resolve(); }
      const result = await listing;
      assert.equal(result.pagination.total, 3); assert.equal(result.data.length, 3);
      assert.equal((await f.service.list(a.id)).pagination.total, 4);
    });
    await t.test('Mark-read is recipient-scoped, preserves the first microsecond timestamp and handles future created_at', async () => {
      await f.admin.$executeRaw`UPDATE public.notifications SET created_at=statement_timestamp()+interval '1 day' WHERE id=${second.id}`;
      const firstRead = await f.service.markRead(a.id, second.id), stamp = await rawReadAt(f.admin, second.id);
      const row = await f.admin.notification.findUnique({ where: { id: second.id } });
      assert.equal(firstRead.readAt, row.createdAt.toISOString());
      assert.deepEqual(await f.service.markRead(a.id, second.id), firstRead); assert.equal(await rawReadAt(f.admin, second.id), stamp);
    });
    await t.test('Concurrent mark-read returns a single first-read value', async () => {
      const results = await Promise.all(Array.from({ length: 8 }, () => f.service.markRead(a.id, third.id)));
      assert.ok(results.every(row => row.readAt === results[0].readAt));
      const stamp = await rawReadAt(f.admin, third.id); await f.service.markRead(a.id, third.id);
      assert.equal(await rawReadAt(f.admin, third.id), stamp);
    });
    await t.test('Foreign, missing and ADMIN foreign-ID reads share NOTIFICATION_NOT_FOUND without mutation', async () => {
      const adminUser = await f.admin.user.findUnique({ where: { username: 'business-admin' } });
      const failures = [];
      for (const [user, id] of [[a.id, foreign.id], [a.id, 9223372036854775807n], [adminUser.id, foreign.id]])
        try { await f.service.markRead(user, id); assert.fail('Expected not found'); } catch (error) { failures.push([error.code, error.message]); }
      assert.deepEqual(failures, Array(3).fill(['NOTIFICATION_NOT_FOUND', 'Không tìm thấy thông báo.']));
      assert.equal((await f.admin.notification.findUnique({ where: { id: foreign.id } })).readAt, null);
      assert.deepEqual((await f.service.list(adminUser.id)).data, []);
    });
    await t.test('Read-all changes only current recipient unread rows, keeps prior timestamps and returns zero on retry', async () => {
      await f.inbox(a.id); await f.inbox(a.id);
      const oldRead = await f.admin.notification.findMany({ where: { recipientId: a.id, readAt: { not: null } } });
      const stamps = await Promise.all(oldRead.map(row => rawReadAt(f.admin, row.id)));
      const before = await f.service.unreadCount(a.id); assert.ok(before.unreadCount > 0);
      assert.deepEqual(await f.service.markAllRead(a.id), { updatedCount: before.unreadCount });
      assert.deepEqual(await f.service.markAllRead(a.id), { updatedCount: 0 });
      assert.deepEqual(await Promise.all(oldRead.map(row => rawReadAt(f.admin, row.id))), stamps);
      assert.equal((await f.service.unreadCount(b.id)).unreadCount, 2);
    });
    await t.test('Read-all waiting on an earlier mark-read does not overwrite its first timestamp', async () => {
      const row = await f.inbox(a.id), marked = deferred(), release = deferred(), waiting = deferred(); let saved;
      const marking = f.runtime.$transaction(async tx => { saved = await f.repository.markRead(tx, a.id, row.id); marked.resolve(); await release.promise; });
      let all;
      try {
        await marked.promise;
        all = f.runtime.$transaction(async tx => { const [backend] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid`; waiting.resolve(backend.pid); return f.repository.markAllRead(tx, a.id); });
        await waitForLock(f.admin, await waiting.promise);
      } finally { release.resolve(); }
      await marking; assert.equal(await all, 0);
      assert.equal((await f.service.markRead(a.id, row.id)).readAt, saved.readAt.toISOString());
    });
    await t.test('Notifications committed after the read-all UPDATE snapshot can remain unread', async () => {
      const old = await f.inbox(a.id), held = deferred(), release = deferred(), waiting = deferred(); let next, all;
      const locker = f.runtime.$transaction(async tx => { await tx.$queryRaw`SELECT id FROM public.notifications WHERE id=${old.id} FOR UPDATE`; held.resolve(); await release.promise; });
      try {
        await held.promise;
        all = f.runtime.$transaction(async tx => { const [backend] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid`; waiting.resolve(backend.pid); return f.repository.markAllRead(tx, a.id); });
        await waitForLock(f.admin, await waiting.promise); next = await f.inbox(a.id);
      } finally { release.resolve(); }
      await locker; assert.equal(await all, 1);
      assert.equal((await f.admin.notification.findUnique({ where: { id: next.id } })).readAt, null);
    });
    for (const mode of ['revoke', 'deactivate']) await t.test(`Recipient ${mode} waits for eligibility locks; a later emission skips after the change commits`, async () => {
      const receiver = await f.user('race-' + mode);
      await f.grant(receiver, 'asset.handover.read', 'SELF', {}, 'NPT');
      const receive = await f.grant(receiver, 'asset.handover.receive', 'SELF', {}, 'NPT');
      const ref = await f.reference({ to: receiver }), eligible = deferred(), release = deferred(), waiting = deferred();
      class PausedPolicy extends AuthoritativeNotificationRecipientPolicy {
        async evaluate(...args) { const result = await super.evaluate(...args); eligible.resolve(); await release.promise; return result; }
      }
      const service = new NotificationService(f.runtime, new NotificationRepository(), new PausedPolicy());
      const emission = f.runtime.$transaction(tx => service.emitForBusinessEvent(tx, ref.context)); let writer;
      try {
        await eligible.promise;
        writer = f.admin.$transaction(async tx => {
          const [backend] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid`; waiting.resolve(backend.pid);
          if (mode === 'revoke') await tx.permissionScopeGrant.update({ where: { id: receive.id }, data: { isActive: false, revokedAt: new Date() } });
          else await tx.user.update({ where: { id: receiver.id }, data: { isActive: false } });
        });
        await waitForLock(f.admin, await waiting.promise);
      } finally { release.resolve(); }
      assert.equal((await emission).status, 'CREATED'); await writer;
      const before = await rowsFor(ref.header.id);
      assert.deepEqual(await emit(ref), { status: 'SKIPPED', reason: mode === 'revoke' ? 'RECIPIENT_PERMISSION_DENIED' : 'RECIPIENT_INACTIVE' });
      assert.deepEqual(await rowsFor(ref.header.id), before);
      if (mode === 'revoke') assert.ok((await f.service.list(receiver.id)).data.some(row => row.id === before[0].id.toString()), 'Old personal notification remains after business grant revocation');
    });
    await t.test('Runtime still cannot update protected columns through direct SQL after Core operations', async () => {
      for (const column of ['id', 'recipient_id', 'actor_id', 'event_type', 'event_key', 'title', 'message', 'reference_type', 'reference_id', 'created_at'])
        await assert.rejects(f.runtime.$executeRawUnsafe(`UPDATE public.notifications SET ${column}=${column}`), state('42501'));
      const verified = await f.verify(); assert.equal(verified.profile.pass, true);
      if (process.env.NOTIFICATION_EVIDENCE_DIR) writeFileSync(join(process.env.NOTIFICATION_EVIDENCE_DIR, 'core-runtime.json'),
        JSON.stringify({ runtimeIdentity, localProfilePass: verified.profile.pass, policyCount: verified.profile.policyCount,
          sharedDeploymentApproved: false }, null, 2));
    });
  } finally { await f.close(); }
});
