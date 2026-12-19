import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { transactionContract } from '../allocation/contracts.mjs';
import { notificationHttpFixture } from './api.fixture.mjs';
import { allocationFixture } from './allocation.fixture.mjs';

function success(reply, status) {
  assert.equal(reply.status, status, reply.text); assert.equal(reply.json.success, true);
  return reply.json.data;
}
function businessContract(dto) {
  assert.equal(transactionContract.safeParse(dto).success, true);
  for (const key of ['notificationId', 'notificationStatus', 'notification']) assert.equal(Object.hasOwn(dto, key), false);
}

test('Allocation -> Notification HTTP E2E: actual business routes, authoritative grants and PostgreSQL non-owner runtime', {
  skip: !process.env.NOTIFICATION_TEST_CLUSTER_URL && 'Requires explicit isolated Notification PostgreSQL cluster', timeout: 300000,
}, async t => {
  const http = await notificationHttpFixture({ allocationRoutes: true }); let f; const workflows = [];
  try {
    f = await allocationFixture(http);
    async function api(path, { actor = f.creator, method = 'GET', body } = {}) {
      const response = await fetch(f.app.base + path, { method, headers: { Authorization: 'Bearer ' + f.auth.token(actor),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30000) });
      const text = await response.text(); return { status: response.status, text, json: JSON.parse(text), headers: response.headers };
    }
    await t.test('A: direct/default SUBMIT -> recipient inbox/count -> handover detail -> RECEIVED -> creator inbox/detail', async () => {
      const a = await f.asset(); const beforeUnread = success(await f.api('/unread-count', { actor: f.receiver }), 200).unreadCount;
      const input = f.input(a); delete input.mode; // Exercise the actual HTTP schema's default SUBMIT.
      const created = success(await api('/api/allocations', { method: 'POST', body: input }), 201); businessContract(created);
      const inbox = success(await f.api('', { actor: f.receiver }), 200);
      const pending = inbox.find(n => n.eventType === 'ALLOCATION_HANDOVER_PENDING' && n.referenceId === created.id); assert.ok(pending);
      assert.equal(success(await f.api('/unread-count', { actor: f.receiver }), 200).unreadCount, beforeUnread + 1);
      const ticket = success(await api('/api/handovers/' + pending.referenceId, { actor: f.receiver }), 200); assert.equal(ticket.id, created.id);
      assert.equal(ticket.visibility, 'PERSONAL'); assert.equal(ticket.asset, null);
      const receipt = success(await api('/api/handovers/' + created.id + '/receipt', { actor: f.receiver, method: 'POST', body: { result: 'RECEIVED', conditionAfter: 'GOOD' } }), 200);
      businessContract(receipt); assert.equal(receipt.status, 'COMPLETED');
      const result = success(await f.api(), 200).find(n => n.eventType === 'ALLOCATION_RECEIVED' && n.referenceId === created.id); assert.ok(result);
      const detail = success(await api('/api/allocations/' + result.referenceId), 200); assert.equal(detail.id, created.id);
      const state = await f.snapshot(a, created.id); assert.equal(state.history.length, 1); assert.equal(state.asset.custodianId, f.receiver.id);
      workflows.push({ flow: 'A', createStatus: 201, handoverDetailStatus: 200, receiptStatus: 200, creatorDetailStatus: 200,
        pendingEvents: 1, resultEvents: 1, businessStatus: state.header.status, defaultMode: 'SUBMIT', assetHistoryCount: state.history.length });
    });
    await t.test('B: DRAFT create/edit with no notification -> submit -> NOT_RECEIVED -> creator generic inbox, unchanged asset/history', async () => {
      const a = await f.asset(), draft = success(await api('/api/allocations', { method: 'POST', body: f.input(a, { mode: 'DRAFT' }) }), 201);
      assert.equal((await f.rows(draft.id)).length, 0);
      success(await api('/api/allocations/' + draft.id, { method: 'PATCH', body: { reason: 'Private draft note' } }), 200);
      assert.equal((await f.rows(draft.id)).length, 0);
      success(await api('/api/handovers', { method: 'POST', body: f.submit(draft.id) }), 200);
      const pending = success(await f.api('', { actor: f.receiver }), 200).find(n => n.referenceId === draft.id); assert.equal(pending.eventType, 'ALLOCATION_HANDOVER_PENDING');
      const note = 'Private refusal: never embed in notification';
      const result = success(await api('/api/handovers/' + draft.id + '/receipt', { actor: f.receiver, method: 'POST', body: { result: 'NOT_RECEIVED', note } }), 200);
      businessContract(result); assert.equal(result.status, 'CANCELLED');
      const notification = success(await f.api(), 200).find(n => n.referenceId === draft.id && n.eventType === 'ALLOCATION_NOT_RECEIVED'); assert.ok(notification);
      assert.ok(!(notification.title + notification.message).includes(note));
      const state = await f.snapshot(a, draft.id); assert.deepEqual(state.asset, a); assert.equal(state.history.length, 0); assert.equal(state.assignmentStartedAt, null);
      workflows.push({ flow: 'B', draftNotifications: 0, pendingEvents: 1, resultEvents: 1, businessStatus: state.header.status,
        receiptResult: state.header.receiptResult, assetUnchanged: true, historyCount: 0 });
    });
    await t.test('C: business-created notification is isolated from other user/ADMIN and read-all affects only the current inbox', async () => {
      const a = await f.asset(), created = success(await api('/api/allocations', { method: 'POST', body: f.input(a) }), 201);
      const row = (await f.rows(created.id))[0];
      assert.equal(success(await f.api('', { actor: f.empty }), 200).some(n => n.id === row.id.toString()), false);
      const foreign = await f.api('/' + row.id + '/read', { actor: f.empty, method: 'PATCH' });
      const missing = await f.api('/9223372036854775807/read', { actor: f.empty, method: 'PATCH' });
      const admin = await f.api('/' + row.id + '/read', { actor: f.administrator, method: 'PATCH' });
      assert.equal(foreign.status, 404); assert.equal(missing.status, 404); assert.equal(admin.status, 404);
      assert.deepEqual(foreign.json, missing.json); assert.deepEqual(missing.json, admin.json);
      assert.equal(success(await f.api('/read-all', { actor: f.empty, method: 'PATCH' }), 200).updatedCount, 0);
      assert.equal(success(await f.api('/read-all', { actor: f.administrator, method: 'PATCH' }), 200).updatedCount, 0);
      assert.equal((await f.admin.notification.findUniqueOrThrow({ where: { id: row.id } })).readAt, null);
      const creatorBefore = await f.admin.notification.findMany({ where: { recipientId: f.creator.id }, orderBy: { id: 'asc' } });
      const expected = await f.admin.notification.count({ where: { recipientId: f.receiver.id, readAt: null } });
      assert.equal(success(await f.api('/read-all', { actor: f.receiver, method: 'PATCH' }), 200).updatedCount, expected);
      assert.deepEqual(await f.admin.notification.findMany({ where: { recipientId: f.creator.id }, orderBy: { id: 'asc' } }), creatorBefore);
      workflows.push({ flow: 'C', foreignStatus: 404, missingStatus: 404, adminForeignStatus: 404, recipientOverride: false, readAllOnlyCurrentInbox: true });
    });
    await t.test('D: old inbox persists after business grant revoke; opening the target API is denied and notification grants no capability', async () => {
      const a = await f.asset(), created = success(await api('/api/allocations', { method: 'POST', body: f.input(a) }), 201), row = (await f.rows(created.id))[0];
      const grants = await f.admin.permissionScopeGrant.findMany({ where: { userRole: { userId: f.receiver.id }, rolePermission: { permission: { permissionCode: 'asset.handover.read' } } } });
      await f.revoke(f.receiver, 'asset.handover.read');
      try {
        assert.ok(success(await f.api('', { actor: f.receiver }), 200).some(n => n.id === row.id.toString()));
        const target = await api('/api/handovers/' + created.id, { actor: f.receiver }); assert.equal(target.status, 403); assert.equal(target.json.error.code, 'FORBIDDEN');
        success(await f.api('/' + row.id + '/read', { actor: f.receiver, method: 'PATCH' }), 200);
        workflows.push({ flow: 'D', historicalInboxStatus: 200, targetApiStatus: 403, targetError: 'FORBIDDEN', markOwnNotificationStatus: 200 });
      } finally { for (const grant of grants) await f.admin.permissionScopeGrant.update({ where: { id: grant.id }, data: { revokedAt: grant.revokedAt } }); }
    });
    await t.test('HTTP notification-write technical failure returns 500 and rolls back complete RECEIVED state', async () => {
      const a = await f.asset(), created = success(await api('/api/allocations', { method: 'POST', body: f.input(a) }), 201), before = await f.snapshot(a, created.id);
      await f.admin.$executeRawUnsafe('REVOKE INSERT ON public.notifications FROM ips_app_runtime_v1');
      try {
        const reply = await api('/api/handovers/' + created.id + '/receipt', { actor: f.receiver, method: 'POST', body: { result: 'RECEIVED', conditionAfter: 'GOOD' } });
        assert.equal(reply.status, 500); assert.equal(reply.json.success, false); assert.equal(reply.json.error.code, 'INTERNAL_SERVER_ERROR');
        assert.doesNotMatch(reply.text, /Prisma|INSERT|postgresql|stack|permission denied/i);
      } finally { await f.admin.$executeRawUnsafe('GRANT INSERT ON public.notifications TO ips_app_runtime_v1'); }
      assert.deepEqual(await f.snapshot(a, created.id), before);
      workflows.push({ flow: 'HTTP technical rollback', status: 500, fullReceivedStateUnchanged: true });
    });
    await t.test('invalid/unauthorized business calls never create events or disclose internal emission results', async () => {
      const count = await f.admin.notification.count(), a = await f.asset();
      const denied = await api('/api/allocations', { actor: f.administrator, method: 'POST', body: f.input(a) }); assert.equal(denied.status, 403);
      const invalid = await api('/api/allocations', { method: 'POST', body: { ...f.input(a), recipientId: f.receiver.id.toString() } }); assert.equal(invalid.status, 400);
      assert.equal(await f.admin.notification.count(), count);
    });
    if (process.env.NOTIFICATION_EVIDENCE_DIR) writeFileSync(join(process.env.NOTIFICATION_EVIDENCE_DIR, 'allocation-http-runtime.json'), JSON.stringify({
      ...http.evidence, workflows, finalProfilePass: (await f.verify()).profile.pass,
      mockedBusinessService: false, mockedNotificationRepository: false, externalSupabaseUsed: false, sharedDeploymentApproved: false,
    }, null, 2) + '\n');
  } finally { if (f) await f.close(); await http.close(); }
});
