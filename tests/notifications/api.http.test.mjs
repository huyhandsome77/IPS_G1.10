import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { notificationHttpFixture, rawHttp } from './api.fixture.mjs';
import { freePort } from '../asset-qr/local-auth.mjs';
import { deferred } from './core.fixture.mjs';

function protectedReply(reply) {
  assert.equal(reply.headers.get('cache-control'), 'private, no-store');
  assert.equal(reply.headers.get('pragma'), 'no-cache');
  assert.equal(reply.headers.get('x-content-type-options'), 'nosniff');
  assert.ok(reply.headers.get('vary').toLowerCase().split(',').some(v => v.trim() === 'authorization'));
  if (reply.status === 401) assert.equal(reply.headers.get('www-authenticate'), 'Bearer');
}
function failed(reply, status, code) {
  assert.equal(reply.status, status, reply.text); protectedReply(reply);
  assert.equal(reply.json.success, false); assert.equal(reply.json.error.code, code);
  return reply.json;
}

test('Notification HTTP: actual Next Route Handlers, production resolver/Core and dedicated PostgreSQL runtime', {
  skip: !process.env.NOTIFICATION_TEST_CLUSTER_URL && 'Requires explicit isolated Notification PostgreSQL cluster', timeout: 360000,
}, async t => {
  const f = await notificationHttpFixture(); const observations = [];
  const createdAt = new Date('2026-12-01T00:00:00.000Z'), oldRead = new Date('2026-12-01T00:01:00.000Z');
  async function seed(id, user = f.creator, readAt = null, eventType = 'ALLOCATION_RECEIVED', referenceId = id) {
    return f.admin.notification.create({ data: { id: BigInt(id), recipientId: user.id, actorId: f.actor.id, eventType,
      eventKey: `ALLOCATION:${referenceId}:${eventType}:V1`, title: 'Thông báo kiểm thử', message: 'Bạn có cập nhật nghiệp vụ.',
      referenceType: 'ALLOCATION', referenceId: BigInt(referenceId), createdAt, readAt } });
  }
  try {
    await seed(201, f.creator, oldRead); await seed(202, f.creator, null, 'ALLOCATION_HANDOVER_PENDING');
    await seed(203, f.creator, null, 'ALLOCATION_NOT_RECEIVED'); await seed('9007199254740993', f.creator, null, 'ALLOCATION_RECEIVED', '9007199254740995');
    await seed(301, f.receiver); await seed(401, f.administrator); await seed(402, f.administrator, oldRead);

    await t.test('real non-owner/NOBYPASSRLS runtime and verified stage #10 profile', async () => {
      assert.equal(f.evidence.runtimeIdentity.name, 'ips_app_runtime_v1');
      assert.equal(f.evidence.runtimeIdentity.rolsuper, false); assert.equal(f.evidence.runtimeIdentity.rolbypassrls, false);
      assert.equal(f.evidence.runtimeIdentity.owner_member, false);
      const verified = await f.verify(); assert.equal(verified.profile.pass, true); assert.equal(verified.profile.policyCount, 55);
    });
    await t.test('missing, malformed, invalid and expired Bearer are rejected by the real resolver', async () => {
      failed(await f.api('', { token: null }), 401, 'AUTH_REQUIRED');
      failed(await f.api('', { token: null, headers: { Authorization: 'Basic not-a-bearer' } }), 401, 'AUTH_REQUIRED');
      failed(await f.api('', { token: 'invalid.jwt.signature' }), 401, 'AUTH_INVALID_TOKEN');
      failed(await f.api('', { token: f.auth.token(f.creator, { exp: Math.floor(Date.now() / 1000) - 60 }) }), 401, 'AUTH_INVALID_TOKEN');
    });
    await t.test('inactive/unmapped internal accounts and authoritative provider ban are rejected', async () => {
      failed(await f.api('', { actor: f.inactive }), 401, 'AUTH_REQUIRED');
      failed(await f.api('', { actor: f.unmapped }), 401, 'AUTH_REQUIRED');
      f.auth.banned.add(f.creator.authUserId);
      try { failed(await f.api(), 401, 'AUTH_INVALID_TOKEN'); } finally { f.auth.banned.delete(f.creator.authUserId); }
    });
    await t.test('authoritative provider outage remains a protected 503, not 401', async () => {
      f.auth.setUnavailable(true);
      try { failed(await f.api(), 503, 'AUTH_PROVIDER_UNAVAILABLE'); } finally { f.auth.setUnavailable(false); }
    });
    await t.test('default root pagination, stable tie ordering, exact DTO and large decimal IDs', async () => {
      const reply = await f.api(); assert.equal(reply.status, 200, reply.text); protectedReply(reply);
      assert.deepEqual(Object.keys(reply.json).sort(), ['data', 'pagination', 'success']);
      assert.deepEqual(reply.json.pagination, { page: 1, limit: 20, total: 4, totalPages: 1 });
      assert.deepEqual(reply.json.data.map(n => n.id), ['9007199254740993', '203', '202', '201']);
      assert.equal(reply.json.data[0].referenceId, '9007199254740995');
      for (const row of reply.json.data) {
        assert.deepEqual(Object.keys(row).sort(), ['createdAt', 'eventType', 'id', 'message', 'readAt', 'referenceId', 'referenceType', 'title']);
        assert.equal(row.createdAt, createdAt.toISOString()); assert.equal(typeof row.id, 'string');
      }
    });
    await t.test('ALL/READ/UNREAD count before pagination, valid upper bounds and empty pages', async () => {
      for (const [status, total] of [['ALL', 4], ['UNREAD', 3], ['READ', 1]]) {
        const reply = await f.api('?page=1&limit=2&status=' + status); assert.equal(reply.status, 200);
        assert.equal(reply.json.pagination.total, total); assert.equal(reply.json.data.length, Math.min(total, 2));
      }
      const second = await f.api('?page=2&limit=2'); assert.deepEqual(second.json.data.map(n => n.id), ['202', '201']);
      const far = await f.api('?page=100000&limit=100'); assert.equal(far.status, 200); assert.deepEqual(far.json.data, []);
      assert.deepEqual(far.json.pagination, { page: 100000, limit: 100, total: 4, totalPages: 1 });
      const empty = await f.api('', { actor: f.empty }); assert.equal(empty.status, 200);
      assert.deepEqual(empty.json, { success: true, data: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } });
    });
    await t.test('unread counts and ADMIN list/count remain personal, custom identity headers have no effect', async () => {
      assert.equal((await f.api('/unread-count')).json.data.unreadCount, 3);
      assert.equal((await f.api('/unread-count', { actor: f.receiver })).json.data.unreadCount, 1);
      assert.equal((await f.api('/unread-count', { actor: f.empty })).json.data.unreadCount, 0);
      const admin = await f.api('', { actor: f.administrator }); assert.deepEqual(admin.json.data.map(n => n.id), ['402', '401']);
      assert.equal((await f.api('/unread-count', { actor: f.administrator })).json.data.unreadCount, 1);
      const overridden = await f.api('', { headers: { 'x-user-id': f.receiver.id.toString(), 'x-recipient-id': f.receiver.id.toString(), 'x-role': 'ADMIN' } });
      assert.equal(overridden.json.pagination.total, 4); assert.ok(overridden.json.data.every(n => n.id !== '301'));
    });
    await t.test('query validation rejects decoded noncanonical values, unknown and duplicate parameters', async () => {
      for (const q of ['page=0', 'page=-1', 'page=100001', 'page=1.5', 'page=1e2', 'page=+1', 'page=%2B1', 'page=', 'page=01', 'page=1%0A',
        'page=1&page=2', 'page=1&%70age=1', 'limit=101', 'limit=0', 'status=read', 'status=INVALID', 'recipientId=123', 'userId=123', 'unknown=1'])
        failed(await f.api('?' + q), 400, 'VALIDATION_ERROR');
      for (const [path, method] of [['/unread-count', 'GET'], ['/202/read', 'PATCH'], ['/read-all', 'PATCH']])
        failed(await f.api(path + '?userId=123', { method }), 400, 'VALIDATION_ERROR');
    });
    await t.test('path validation uses decoded canonical BIGINT and never Number', async () => {
      for (const id of ['0', '-1', '1.5', '1e3', '%2B1', '01', 'abc', '9223372036854775808', '1%0A'])
        failed(await f.api('/' + id + '/read', { method: 'PATCH' }), 400, 'VALIDATION_ERROR');
      const large = await f.api('/9007199254740993/read', { method: 'PATCH' }); assert.equal(large.status, 200);
      assert.equal(large.json.data.id, '9007199254740993'); assert.equal((await f.admin.notification.findUnique({ where: { id: 9007199254740993n } })).readAt.toISOString(), large.json.data.readAt);
    });
    await t.test('owner mark-read/retry and simultaneous HTTP readers retain the first timestamp', async () => {
      const first = await f.api('/202/read', { method: 'PATCH' }); assert.equal(first.status, 200); protectedReply(first);
      const retry = await f.api('/202/read', { method: 'PATCH' }); assert.deepEqual(retry.json.data, first.json.data);
      await seed(501);
      const concurrent = await Promise.all(Array.from({ length: 4 }, () => f.api('/501/read', { method: 'PATCH' })));
      assert.ok(concurrent.every(r => r.status === 200)); assert.equal(new Set(concurrent.map(r => r.json.data.readAt)).size, 1);
    });
    await t.test('missing/foreign/ADMIN-foreign return the same protected 404 and never update another inbox', async () => {
      const a = failed(await f.api('/999999/read', { method: 'PATCH' }), 404, 'NOTIFICATION_NOT_FOUND');
      const b = failed(await f.api('/301/read', { method: 'PATCH' }), 404, 'NOTIFICATION_NOT_FOUND');
      const c = failed(await f.api('/301/read', { method: 'PATCH', actor: f.administrator }), 404, 'NOTIFICATION_NOT_FOUND');
      assert.deepEqual(a, b); assert.deepEqual(b, c);
      assert.equal((await f.admin.notification.findUnique({ where: { id: 301n } })).readAt, null);
    });
    await t.test('read-all returns exact update count, retains old timestamps/foreign rows and retry is zero', async () => {
      await seed(502); await seed(503);
      const before = await f.admin.notification.findMany({ where: { recipientId: f.creator.id } });
      const all = await f.api('/read-all', { method: 'PATCH' }); assert.equal(all.status, 200); protectedReply(all);
      assert.equal(all.json.data.updatedCount, before.filter(r => r.readAt === null).length);
      const after = await f.admin.notification.findMany({ where: { recipientId: f.creator.id } });
      assert.ok(after.every(r => r.readAt !== null));
      for (const row of before.filter(r => r.readAt !== null)) assert.equal(after.find(r => r.id === row.id).readAt.toISOString(), row.readAt.toISOString());
      assert.equal((await f.api('/read-all', { method: 'PATCH' })).json.data.updatedCount, 0);
      assert.equal((await f.admin.notification.findUnique({ where: { id: 301n } })).readAt, null);
      const adminAll = await f.api('/read-all', { method: 'PATCH', actor: f.administrator }); assert.equal(adminAll.json.data.updatedCount, 1);
      assert.equal((await f.admin.notification.findUnique({ where: { id: 402n } })).readAt.toISOString(), oldRead.toISOString());
      assert.equal((await f.admin.notification.findUnique({ where: { id: 301n } })).readAt, null);
    });
    await t.test('HTTP mark-read/read-all really contend on the same row without overwriting first-read', async () => {
      await seed(601); const locked = deferred(), release = deferred();
      const blocker = f.admin.$transaction(async tx => { await tx.$queryRaw`SELECT id FROM notifications WHERE id=601 FOR UPDATE`; locked.resolve(); await release.promise; }, { timeout: 20000 });
      await locked.promise;
      const one = f.api('/601/read', { method: 'PATCH' }); const all = f.api('/read-all', { method: 'PATCH' });
      try {
        const until = Date.now() + 10000; let waiting = 0;
        while (Date.now() < until) {
          const [row] = await f.admin.$queryRaw`SELECT count(*)::int AS total FROM pg_stat_activity WHERE datname=current_database() AND usename='ips_app_runtime_v1' AND wait_event_type='Lock'`;
          waiting = row.total; if (waiting >= 2) break; await new Promise(done => setTimeout(done, 20));
        }
        assert.ok(waiting >= 2, 'Both actual HTTP database writers must be waiting on the held row');
      } finally { release.resolve(); await blocker; }
      const [a, b] = await Promise.all([one, all]); assert.equal(a.status, 200); assert.equal(b.status, 200);
      assert.equal((await f.admin.notification.findUnique({ where: { id: 601n } })).readAt.toISOString(), a.json.data.readAt);
      assert.equal((await f.api('/601/read', { method: 'PATCH' })).json.data.readAt, a.json.data.readAt);
    });
    await t.test('old generic inbox remains accessible after all current business grants are revoked', async () => {
      await f.admin.permissionScopeGrant.updateMany({ where: { userRole: { userId: f.creator.id } }, data: { revokedAt: new Date() } });
      const reply = await f.api(); assert.equal(reply.status, 200); assert.ok(reply.json.pagination.total >= 4);
      assert.equal(typeof (await f.api('/unread-count')).json.data.unreadCount, 'number');
    });
    await t.test('no-body contract rejects JSON/null/plain/whitespace and chunked streams over actual HTTP', async () => {
      for (const path of ['/202/read', '/read-all']) for (const body of ['{}', 'null', '{"recipientId":"123"}', 'plain text', ' \n\t'])
        failed(await f.api(path, { method: 'PATCH', body, headers: { 'Content-Type': body.startsWith('{') ? 'application/json' : 'text/plain' } }), 400, 'VALIDATION_ERROR');
      const token = f.auth.token(f.creator);
      for (const [path, method] of [['', 'GET'], ['/unread-count', 'GET'], ['/202/read', 'PATCH'], ['/read-all', 'PATCH']]) {
        const fixed = await rawHttp(f.app.base, path, { method, token, chunks: ['{}'], headers: { 'Content-Length': '2' } });
        failed(fixed, 400, 'VALIDATION_ERROR');
        const chunked = await rawHttp(f.app.base, path, { method, token, chunks: [' ', '{}'], headers: { 'Transfer-Encoding': 'chunked' } });
        failed(chunked, 400, 'VALIDATION_ERROR');
      }
      observations.push({ noBody: 'All four actual HTTP endpoints reject positive Content-Length and chunked framing with controller VALIDATION_ERROR; PATCH also rejects JSON/null/plain/whitespace bodies' });
    });
    await t.test('malformed HTTP Content-Length is rejected by transport, distinguished from controller validation', async () => {
      const reply = await rawHttp(f.app.base, '', { token: f.auth.token(f.creator), headers: { 'Content-Length': 'invalid' } });
      assert.equal(reply.status, 400); assert.equal(reply.json, null);
      observations.push({ malformedContentLength: { status: reply.status, layer: 'Node HTTP transport before Route Handler', controllerEnvelope: false } });
    });
    await t.test('real storage ACL failure is a sanitized protected 500 and is restored before profile verification', async () => {
      await f.admin.$executeRawUnsafe('REVOKE SELECT ON public.notifications FROM ips_app_runtime_v1');
      try {
        const reply = await f.api(); failed(reply, 500, 'INTERNAL_SERVER_ERROR');
        assert.doesNotMatch(reply.text, /Prisma|SELECT|password|postgresql|stack|permission denied/i);
      } finally { await f.admin.$executeRawUnsafe('GRANT SELECT ON public.notifications TO ips_app_runtime_v1'); }
      assert.equal((await f.verify()).profile.pass, true);
    });
    await t.test('real unreachable local database returns protected DATABASE_UNAVAILABLE 503', async () => {
      const badUrl = new URL(f.runtimeUrl); badUrl.port = String(await freePort());
      const server = await f.startApp(badUrl.toString()); const reply = await f.api('', { server });
      failed(reply, 503, 'DATABASE_UNAVAILABLE'); assert.doesNotMatch(reply.text, /Prisma|SELECT|postgresql|stack|127\.0\.0\.1/i);
    });
    await t.test('no create/delete/admin-inbox API exists', async () => {
      assert.equal((await f.api('', { method: 'POST' })).status, 405);
      assert.equal((await f.api('/202/read', { method: 'DELETE' })).status, 405);
      const reply = await fetch(f.app.base + '/api/admin/notifications', { headers: { Authorization: 'Bearer ' + f.auth.token(f.administrator) } });
      assert.equal(reply.status, 404);
    });
    if (process.env.NOTIFICATION_EVIDENCE_DIR) writeFileSync(join(process.env.NOTIFICATION_EVIDENCE_DIR, 'http-runtime.json'), JSON.stringify({
      ...f.evidence, finalProfilePass: (await f.verify()).profile.pass, observations, sharedDeploymentApproved: false,
    }, null, 2) + '\n');
  } finally { await f.close(); }
});
