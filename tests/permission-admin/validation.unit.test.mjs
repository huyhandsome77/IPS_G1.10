import '../allocation/register.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import Module, { createRequire } from 'node:module';
import path from 'node:path';
import { invalidTextIds, invalidJsonIds, validIds, grantInput, maxId } from './validation.cases.mjs';
const original = Module._resolveFilename;
Module._resolveFilename = function (request, ...args) { return original.call(this, request.startsWith('@/') ? path.resolve('src', request.slice(2)) : request, ...args); };
const require = createRequire(import.meta.url);
const { NextRequest } = require('next/server');
const { z } = require('zod');
const { AppError, UnauthorizedError } = require('../../src/lib/errors.ts');
const { AdminIdSchema, AdminPermissionQuerySchema, CreateGrantSchema } = require('../../src/modules/permission-admin/permission-admin.schema.ts');
const { createPermissionAdminController } = require('../../src/modules/permission-admin/permission-admin.controller.ts');
const label = value => typeof value === 'bigint' ? value + 'n' : JSON.stringify(value);

test('AdminIdSchema rejects every noncanonical text/type without throwing SyntaxError or normalizing input', () => {
  for (const value of [...invalidJsonIds, undefined, 1n, NaN, Infinity]) {
    let result;
    assert.doesNotThrow(() => { result = AdminIdSchema.safeParse(value); }, label(value));
    assert.equal(result.success, false, label(value));
    assert.ok(result.error instanceof z.ZodError);
  }
});
test('AdminIdSchema preserves canonical decimal strings including values above MAX_SAFE_INTEGER and maximum BIGINT', () => {
  for (const value of validIds) assert.equal(AdminIdSchema.parse(value), value);
});
test('GET userId and POST membership/scope IDs share the same rejection and field mapping', () => {
  for (const value of invalidJsonIds) {
    const query = AdminPermissionQuerySchema.safeParse({ userId: value });
    assert.equal(query.success, false, label(value)); assert.equal(query.error.issues[0].path[0], 'userId');
    for (const field of ['userRoleId', 'departmentId', 'locationId']) {
      const input = grantInput(field, value), parsed = CreateGrantSchema.safeParse(input);
      assert.equal(parsed.success, false, field + ':' + label(value));
      assert.equal(parsed.error.issues[0].path[0], field);
      assert.equal(input[field], value);
    }
  }
});
test('Optional GET ID omission and valid maximum POST targets retain their original contract', () => {
  assert.deepEqual(AdminPermissionQuerySchema.parse({}), { search: '', userPage: 1, grantPage: 1 });
  for (const value of validIds) {
    assert.equal(AdminPermissionQuerySchema.parse({ userId: value }).userId, value);
    for (const field of ['userRoleId', 'departmentId', 'locationId']) assert.equal(CreateGrantSchema.parse(grantInput(field, value))[field], value);
  }
  for (const field of ['userRoleId', 'departmentId', 'locationId']) assert.equal(CreateGrantSchema.safeParse(grantInput(field, undefined)).success, false);
  const base = grantInput('userRoleId', '1');
  assert.equal(CreateGrantSchema.safeParse({ ...base, actorId: '17' }).success, false);
  assert.equal(CreateGrantSchema.safeParse({ ...base, departmentId: '1' }).success, false);
});

function harness(mode = 'ADMIN') {
  const events = [], calls = { overview: [], grant: [], revoke: [] };
  const service = { async authorize(actor) { events.push('authorize'); assert.equal(actor, 17n); if (mode === 'NON_ADMIN') throw new AppError('ADMIN required', 403, 'ADMIN_REQUIRED'); },
    async overview(actor, input) { events.push('overview'); calls.overview.push({ actor, input }); return { actorId: actor.toString() }; },
    async grant(actor, input) { events.push('grant'); calls.grant.push({ actor, input }); if (mode === 'TECHNICAL_SYNTAX') throw new SyntaxError('Technical fixture failure'); return { id: '20', userId: '13', created: true }; },
    async revoke(actor, id) { events.push('revoke'); calls.revoke.push({ actor, id }); return { id: id.toString(), userId: '13', revoked: true }; } };
  const controller = createPermissionAdminController(service, async () => { events.push('authenticate'); if (mode === 'NO_AUTH') throw new UnauthorizedError('Bearer required', 'AUTH_REQUIRED'); return 17n; });
  return { controller, events, calls };
}
const request = (method, body, query = '') => new NextRequest('http://local/api/admin/permission-grants' + query, {
  method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
});
async function expectInvalid(response, field) {
  assert.equal(response.status, 400); const body = await response.json();
  assert.equal(body.success, false); assert.equal(body.error.code, 'VALIDATION_ERROR'); assert.equal(body.error.field, field); assert.equal(body.error.details, null);
  assert.equal(body.message, 'Thông tin phân quyền chưa hợp lệ. Kiểm tra các trường đã nhập.');
  assert.equal(response.headers.get('cache-control'), 'no-store'); assert.match(response.headers.get('vary'), /Authorization/);
}
test('Controller GET invalid ID is 400/userId after authentication/admin check and before overview service', async () => {
  for (const id of invalidTextIds) { const h = harness(); await expectInvalid(await h.controller.overview(request('GET', undefined, '?userId=' + encodeURIComponent(id))), 'userId'); assert.deepEqual(h.events, ['authenticate', 'authorize']); assert.equal(h.calls.overview.length, 0); }
});
test('Controller POST invalid membership/department/location IDs are 400 with no grant service call', async () => {
  for (const field of ['userRoleId', 'departmentId', 'locationId']) for (const id of [...invalidJsonIds, undefined]) {
    const h = harness(); await expectInvalid(await h.controller.grant(request('POST', grantInput(field, id))), field);
    assert.deepEqual(h.events, ['authenticate', 'authorize']); assert.equal(h.calls.grant.length, 0);
  }
});
test('Controller DELETE invalid/empty path params retain root field mapping and never call revoke service', async () => {
  for (const id of [...invalidJsonIds, undefined]) { const h = harness(); await expectInvalid(await h.controller.revoke(request('DELETE'), { params: Promise.resolve({ id }) }), ''); assert.deepEqual(h.events, ['authenticate', 'authorize']); assert.equal(h.calls.revoke.length, 0); }
});
test('Controller accepts canonical maximum query/body/path IDs without Number conversion', async () => {
  const h = harness(); assert.equal((await h.controller.overview(request('GET', undefined, '?userId=' + maxId))).status, 200); assert.equal(h.calls.overview[0].input.userId, maxId);
  for (const field of ['userRoleId', 'departmentId', 'locationId']) { assert.equal((await h.controller.grant(request('POST', grantInput(field, maxId)))).status, 201); assert.equal(h.calls.grant.at(-1).input[field], maxId); }
  assert.equal((await h.controller.revoke(request('DELETE'), { params: Promise.resolve({ id: maxId }) })).status, 200); assert.equal(h.calls.revoke[0].id, BigInt(maxId));
});
test('Authentication and non-ADMIN denial precede validation on every endpoint, including malformed IDs', async () => {
  for (const mode of ['NO_AUTH', 'NON_ADMIN']) for (const endpoint of ['overview', 'grant', 'revoke']) {
    const h = harness(mode), req = request(endpoint === 'overview' ? 'GET' : endpoint === 'grant' ? 'POST' : 'DELETE', endpoint === 'grant' ? grantInput('userRoleId', 'abc') : undefined, '?userId=abc');
    const response = await h.controller[endpoint](req, { params: Promise.resolve({ id: 'abc' }) });
    assert.equal(response.status, mode === 'NO_AUTH' ? 401 : 403);
    assert.equal((await response.json()).error.code, mode === 'NO_AUTH' ? 'AUTH_REQUIRED' : 'ADMIN_REQUIRED');
    assert.deepEqual(h.events, mode === 'NO_AUTH' ? ['authenticate'] : ['authenticate', 'authorize']);
    assert.equal(h.calls.overview.length + h.calls.grant.length + h.calls.revoke.length, 0);
  }
});
test('A technical SyntaxError from a valid service call remains sanitized 500 rather than being broadly mapped to validation', async () => {
  const h = harness('TECHNICAL_SYNTAX'), response = await h.controller.grant(request('POST', grantInput('userRoleId', '1')));
  assert.equal(response.status, 500); const json = await response.json(); assert.equal(json.error.code, 'INTERNAL_SERVER_ERROR'); assert.equal(json.error.field, null); assert.ok(!JSON.stringify(json).includes('Technical fixture failure'));
  assert.deepEqual(h.events, ['authenticate', 'authorize', 'grant']); assert.equal(h.calls.grant.length, 1);
});
