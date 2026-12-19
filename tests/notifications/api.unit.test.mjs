import '../allocation/register.mjs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const { NextResponse } = require('next/server');
const { Prisma } = require('@prisma/client');
const { AppError, UnauthorizedError, NotFoundError } = require('../../src/lib/errors.ts');
const { createNotificationController, protectNotificationResponse } = require('../../src/modules/notifications/notification.controller.ts');
const recipient = 9007199254740993n;
const request = (path = '', options = {}) => ({ nextUrl: new URL('http://localhost/api/notifications' + path),
  headers: new Headers(options.headers), body: options.body ?? null, bodyUsed: false });
const context = id => ({ params: Promise.resolve({ id }) });
function fixture(authenticate = async () => recipient) {
  const calls = [];
  const service = Object.fromEntries(['list', 'unreadCount', 'markRead', 'markAllRead'].map(name => [name, async (...args) => {
    calls.push({ name, args });
    if (name === 'list') return { data: [], pagination: { ...args[1], status: undefined, total: 0, totalPages: 0 } };
    if (name === 'unreadCount') return { unreadCount: 0 };
    if (name === 'markRead') return { id: args[1].toString(), readAt: '2026-12-19T08:05:00.000Z' };
    return { updatedCount: 0 };
  }]));
  return { service, calls, controller: createNotificationController(service, authenticate) };
}
function headers(response) {
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(response.headers.get('pragma'), 'no-cache');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.ok(response.headers.get('vary').split(',').some(v => v.trim().toLowerCase() === 'authorization'));
  if (response.status === 401) assert.equal(response.headers.get('www-authenticate'), 'Bearer');
}
async function error(response, status, code) {
  headers(response); assert.equal(response.status, status);
  const body = await response.json(); assert.equal(body.success, false); assert.equal(body.error.code, code);
  return body;
}

test('API list parses defaults and keeps data array/root pagination through the existing helper', async () => {
  const f = fixture(), response = await f.controller.list(request()); headers(response);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body, { success: true, data: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } });
  assert.deepEqual(f.calls, [{ name: 'list', args: [recipient, { page: 1, limit: 20, status: 'ALL' }] }]);
});

test('API list accepts all statuses and pagination bounds without coercing identity IDs', async () => {
  for (const status of ['ALL', 'READ', 'UNREAD']) {
    const f = fixture(); assert.equal((await f.controller.list(request('?page=100000&limit=100&status=' + status))).status, 200);
    assert.deepEqual(f.calls[0].args, [recipient, { page: 100000, limit: 100, status }]);
  }
});

test('API list rejects invalid, decoded, duplicate and unknown query inputs before the service', async () => {
  for (const query of ['page=0', 'page=-1', 'page=100001', 'page=1.5', 'page=1e2', 'page=+1', 'page=%2B1', 'page=', 'page=01',
    'page=1%0A', 'page=%201', 'limit=101', 'limit=0', 'limit=1e2', 'limit=1.0', 'limit=01', 'status=read', 'status=INVALID',
    'page=1&page=2', 'page=1&%70age=1', 'status=ALL&status=READ', 'recipientId=123', 'userId=123', 'role=ADMIN',
    '__proto__=x', 'constructor=x', 'unknown=', '=value']) {
    const f = fixture(); await error(await f.controller.list(request('?' + query)), 400, 'VALIDATION_ERROR');
    assert.equal(f.calls.length, 0, query);
  }
});

test('API other endpoints reject every query including duplicate and recipient overrides', async () => {
  for (const method of ['unreadCount', 'markRead', 'markAllRead']) for (const query of ['?page=1', '?userId=1', '?recipientId=1', '?x=1&x=2']) {
    const f = fixture(); await error(await f.controller[method](request(query), context('1')), 400, 'VALIDATION_ERROR');
    assert.equal(f.calls.length, 0);
  }
});

test('API dynamic ID uses awaited params and rejects noncanonical or overflowing BIGINT', async () => {
  for (const id of ['0', '-1', '1.5', '1e3', '+1', '01', 'abc', '9223372036854775808', '1\n', '1 ', '']) {
    const f = fixture(); await error(await f.controller.markRead(request(), context(id)), 400, 'VALIDATION_ERROR');
    assert.equal(f.calls.length, 0);
  }
  for (const id of ['9007199254740993', '9223372036854775807']) {
    const f = fixture(), response = await f.controller.markRead(request(), context(id)); headers(response);
    assert.equal((await response.json()).data.id, id); assert.deepEqual(f.calls[0].args, [recipient, BigInt(id)]);
  }
});

test('API count/read/read-all preserve service result fields and canonical messages', async () => {
  for (const [method, data] of [['unreadCount', { unreadCount: 0 }], ['markRead', { id: '1', readAt: '2026-12-19T08:05:00.000Z' }], ['markAllRead', { updatedCount: 0 }]]) {
    const f = fixture(), response = await f.controller[method](request(), context('1')); headers(response);
    const body = await response.json(); assert.equal(body.success, true); assert.deepEqual(body.data, data); assert.equal(typeof body.message, 'string');
    assert.equal(f.calls[0].args[0], recipient);
  }
});

test('API authenticates before query/path/body validation and never calls the service on auth failure', async () => {
  for (const method of ['list', 'unreadCount', 'markRead', 'markAllRead']) {
    const f = fixture(async () => { throw new UnauthorizedError('Missing Bearer', 'AUTH_REQUIRED'); });
    await error(await f.controller[method](request('?recipientId=1', { headers: { 'content-length': '2' } }), context('bad')), 401, 'AUTH_REQUIRED');
    assert.equal(f.calls.length, 0);
  }
});

test('API only uses resolved identity; custom user, role, department headers cannot select an inbox', async () => {
  const f = fixture(); const response = await f.controller.list(request('', { headers: {
    'x-user-id': '1', 'x-recipient-id': '2', 'x-role': 'ADMIN', 'x-department-id': '3',
  } })); assert.equal(response.status, 200); assert.equal(f.calls[0].args[0], recipient);
});

test('API maps resolver failures without converting provider/database unavailability to authentication rejection', async () => {
  for (const [status, code] of [[401, 'AUTH_REQUIRED'], [401, 'AUTH_INVALID_TOKEN'], [503, 'AUTH_PROVIDER_UNAVAILABLE'], [503, 'AUTH_NOT_CONFIGURED']]) {
    const f = fixture(async () => { throw new AppError('Provider diagnostic must not escape for 5xx', status, code); });
    const body = await error(await f.controller.list(request()), status, code);
    if (status >= 500) assert.ok(!body.message.includes('diagnostic'));
  }
});

test('API keeps missing/foreign not-found code and never returns a foreign-specific 403', async () => {
  const f = fixture(); f.service.markRead = async () => { throw new NotFoundError('Không tìm thấy thông báo.', 'NOTIFICATION_NOT_FOUND'); };
  const body = await error(await f.controller.markRead(request(), context('1')), 404, 'NOTIFICATION_NOT_FOUND');
  assert.equal(body.message, 'Không tìm thấy thông báo.');
});

test('API uses existing Prisma unavailable mapper and sanitizes all unexpected errors', async () => {
  for (const [exception, status, code] of [
    [new Prisma.PrismaClientInitializationError('private SQL and connection diagnostic', 'test', 'P1001'), 503, 'DATABASE_UNAVAILABLE'],
    [new Prisma.PrismaClientInitializationError('private SQL and connection diagnostic', 'test', 'P1002'), 503, 'DATABASE_UNAVAILABLE'],
    [new Prisma.PrismaClientKnownRequestError('private SQL and connection diagnostic', { code: 'P2024', clientVersion: 'test' }), 503, 'DATABASE_UNAVAILABLE'],
    [new Prisma.PrismaClientKnownRequestError('private SQL and connection diagnostic', { code: 'P2010', clientVersion: 'test' }), 500, 'INTERNAL_SERVER_ERROR'],
    [new Error('private SQL and connection diagnostic'), 500, 'INTERNAL_SERVER_ERROR'],
    [new AppError('private SQL and connection diagnostic', 500), 500, 'INTERNAL_SERVER_ERROR'],
  ]) {
    const f = fixture(); f.service.unreadCount = async () => { throw exception; };
    const body = await error(await f.controller.unreadCount(request()), status, code);
    assert.doesNotMatch(JSON.stringify(body), /private|SQL|connection|stack|Prisma/);
    assert.deepEqual(Object.keys(body.error).sort(), ['code', 'details', 'field']);
  }
});

test('API merges Vary case-insensitively and preserves an existing authentication challenge', () => {
  const response = new NextResponse(null, { status: 401, headers: { Vary: 'Accept-Encoding, aUtHoRiZaTiOn', 'WWW-Authenticate': 'Bearer realm="existing"' } });
  protectNotificationResponse(response); protectNotificationResponse(response);
  assert.equal(response.headers.get('vary'), 'Accept-Encoding, aUtHoRiZaTiOn');
  assert.equal(response.headers.get('www-authenticate'), 'Bearer realm="existing"');
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
});

test('API rejects actual JSON/null/plain/whitespace bytes with no Content-Length or a false zero header on every endpoint', async () => {
  for (const method of ['list', 'unreadCount', 'markRead', 'markAllRead']) for (const body of ['{}', 'null', '{"recipientId":"123"}', 'plain text', ' \n\t']) for (const declared of [undefined, '0']) {
    let cancelled = false;
    const stream = new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode(body)); }, cancel() { cancelled = true; } });
    const f = fixture(); await error(await f.controller[method](request('', { body: stream, headers: declared === undefined ? {} : { 'content-length': declared } }), context('1')), 400, 'VALIDATION_ERROR');
    assert.equal(cancelled, true); assert.equal(f.calls.length, 0);
  }
});

test('API rejects nonzero/invalid body framing and chunked requests on all endpoints', async () => {
  for (const method of ['list', 'unreadCount', 'markRead', 'markAllRead']) for (const framing of [{ 'content-length': '2' }, { 'content-length': '-1' }, { 'content-length': 'bad' }, { 'transfer-encoding': 'chunked' }]) {
    const f = fixture(); await error(await f.controller[method](request('', { headers: framing }), context('1')), 400, 'VALIDATION_ERROR'); assert.equal(f.calls.length, 0);
  }
});

test('API accepts absent/zero-byte body and never reads the remainder of a forbidden payload', async () => {
  const f = fixture(); assert.equal((await f.controller.list(request('', { body: new ReadableStream({ start(c) { c.close(); } }), headers: { 'content-length': '0' } }))).status, 200);
  let pulls = 0, cancelled = false;
  const body = new ReadableStream({ pull(c) { pulls++; c.enqueue(new Uint8Array(1024 * 1024)); }, cancel() { cancelled = true; return new Promise(() => {}); } }, { highWaterMark: 0 });
  let timer; try {
    const response = await Promise.race([f.controller.markAllRead(request('', { body })), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Body cancellation blocked response')), 1000); })]);
    await error(response, 400, 'VALIDATION_ERROR'); assert.equal(pulls, 1); assert.equal(cancelled, true);
  } finally { clearTimeout(timer); }
});

test('API stream technical failures return a protected sanitized 500', async () => {
  const body = new ReadableStream({ pull() { throw new Error('private stream diagnostic'); } });
  const f = fixture(); const result = await error(await f.controller.list(request('', { body })), 500, 'INTERNAL_SERVER_ERROR');
  assert.doesNotMatch(JSON.stringify(result), /diagnostic/); assert.equal(f.calls.length, 0);
});

test('API actual route modules expose only approved operations and use the default Cache Components Node runtime', () => {
  for (const [path, verb] of [['route.ts', 'GET'], ['unread-count/route.ts', 'GET'], ['[id]/read/route.ts', 'PATCH'], ['read-all/route.ts', 'PATCH']]) {
    const route = require('../../src/app/api/notifications/' + path);
    assert.deepEqual(Object.keys(route), [verb]); assert.equal(typeof route[verb], 'function');
  }
});
