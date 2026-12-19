import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { permissionValidationHttpFixture } from './validation.fixture.mjs';
import { invalidTextIds, invalidJsonIds, validIds, maxId, grantInput } from './validation.cases.mjs';

test('Permission Admin validation over actual isolated HTTP/auth/database runtime', { timeout: 180000 }, async t => {
  const f = await permissionValidationHttpFixture(), evidence = { ...f.evidence, invalidRequests: 0 };
  const snapshot = async () => ({ permissions: await f.admin.permission.findMany({ orderBy: { id: 'asc' } }), edges: await f.admin.rolePermission.findMany({ orderBy: { id: 'asc' } }), grants: await f.admin.permissionScopeGrant.findMany({ orderBy: { id: 'asc' } }), memberships: await f.admin.userRole.findMany({ orderBy: { id: 'asc' } }) });
  const invalid = async (response, field) => { assert.equal(response.status, 400); assert.equal(response.json.success, false); assert.equal(response.json.error.code, 'VALIDATION_ERROR'); assert.equal(response.json.error.field, field); assert.equal(response.json.error.details, null); assert.equal(response.headers.get('cache-control'), 'no-store'); evidence.invalidRequests++; };
  try {
    const before = await snapshot();
    await t.test('Real native runtime is non-owner/NOSUPERUSER/NOBYPASSRLS and current ADMIN overview remains 200', async () => {
      assert.deepEqual(evidence.runtimeIdentity, { name: 'ips_app_runtime_v1', rolsuper: false, rolbypassrls: false, owner_member: false });
      const r = await f.api('?userId=' + f.administrator.id); assert.equal(r.status, 200); assert.equal(r.json.data.actorId, f.administrator.id.toString());
    });
    await t.test('Missing/invalid Bearer returns 401 before malformed ID/body validation', async () => {
      for (const token of [null, 'invalid']) for (const [path, method, body] of [['?userId=abc', 'GET'], ['', 'POST', grantInput('userRoleId', 'abc')], ['/abc', 'DELETE']]) { const r = await f.api(path, { method, body, token }); assert.equal(r.status, 401); }
    });
    await t.test('Real non-ADMIN membership is denied 403 before validation for all three routes', async () => {
      const token = f.auth.token(f.creator);
      for (const [path, method, body] of [['?userId=abc', 'GET'], ['', 'POST', grantInput('userRoleId', 'abc')], ['/abc', 'DELETE']]) { const r = await f.api(path, { method, body, token }); assert.equal(r.status, 403); assert.equal(r.json.error.code, 'ADMIN_REQUIRED'); }
    });
    await t.test('GET rejects encoded invalid query user IDs with original field mapping', async () => {
      for (const id of invalidTextIds) await invalid(await f.api('?userId=' + encodeURIComponent(id)), 'userId');
    });
    await t.test('POST rejects malformed text/type membership and scope target IDs before writing', async () => {
      for (const field of ['userRoleId', 'departmentId', 'locationId']) for (const id of [...invalidJsonIds, undefined]) await invalid(await f.api('', { method: 'POST', body: grantInput(field, id) }), field);
    });
    await t.test('DELETE rejects nonempty encoded invalid path IDs; empty route is handled separately by routing', async () => {
      for (const id of invalidTextIds.filter(id => id.length)) await invalid(await f.api('/' + encodeURIComponent(id), { method: 'DELETE' }), '');
    });
    await t.test('Canonical IDs including maximum BIGINT pass validation and reach unchanged service not-found behavior', async () => {
      for (const id of validIds.filter(id => BigInt(id) > 1000000n)) { const r = await f.api('?userId=' + id); assert.equal(r.status, 404); assert.equal(r.json.error.code, 'USER_NOT_FOUND'); }
      assert.equal(await f.admin.userRole.count({ where: { id: BigInt(maxId) } }), 0); assert.equal(await f.admin.permissionScopeGrant.count({ where: { id: BigInt(maxId) } }), 0);
      const post = await f.api('', { method: 'POST', body: { userRoleId: maxId, permission: 'asset.qr.read', scope: 'SELF' } }); assert.equal(post.status, 404); assert.equal(post.json.error.code, 'MEMBERSHIP_NOT_FOUND');
      const del = await f.api('/' + maxId, { method: 'DELETE' }); assert.equal(del.status, 404); assert.equal(del.json.error.code, 'GRANT_NOT_FOUND');
    });
    await t.test('All invalid/canonical-not-found requests preserve permission/membership/grant rows and exact local profile', async () => {
      assert.deepEqual(await snapshot(), before); assert.equal((await f.verify()).profile.pass, true); evidence.businessRowsUnchanged = true;
    });
  } finally {
    writeFileSync(join(process.env.NOTIFICATION_EVIDENCE_DIR, 'validation-http-runtime.json'), JSON.stringify(evidence, null, 2) + '\n');
    await f.close();
  }
});
