import '../allocation/register.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const yaml = require('js-yaml');
const { isRoleGrantAllowed } = require('../../src/lib/security/grants.ts');
const { RepairId, RequestKey, Create, Edit, List, Reset } = require('../../src/modules/repairs/repair.schema.ts');

test('Repair uses canonical identifiers, strict mutation payloads and coherent query filters', () => {
  for (const value of ['01', '0', '1\n', '9223372036854775808', '1e3']) assert.equal(RepairId.safeParse(value).success, false);
  assert.equal(RepairId.safeParse('9223372036854775807').success, true);
  for (const key of ['', 'leading space', 'retry\n', 'a'.repeat(129)]) assert.equal(RequestKey.safeParse(key).success, false);
  assert.equal(Create.safeParse({ assetId: '1', description: '  ', mode: 'WAIT' }).success, false);
  assert.equal(Create.safeParse({ assetId: '1', description: 'Mất tín hiệu', mode: 'START', assigneeId: '2' }).success, false);
  assert.equal(Create.safeParse({ assetId: '1', description: 'Mất tín hiệu', reporterName: 'QA', reporterUserId: '2' }).success, false);
  assert.equal(Edit.safeParse({ expectedVersion: '1', assetId: '2', reason: 'Không hợp lệ' }).success, false);
  assert.equal(Reset.safeParse({ expectedVersion: '1', reason: 'Thử', verificationEvidence: 'Thiếu xác nhận' }).success, false);
  assert.equal(List.safeParse({ mine: 'true', unassigned: 'true' }).success, false);
  assert.equal(List.safeParse({ detectedFrom: '2026-12-31', detectedTo: '2026-12-30' }).success, false);
});

test('Repair ceiling uses distinct operative roles and retains NPT SELF', () => {
  assert.equal(isRoleGrantAllowed('ADMIN', 'repair.read', 'ALL'), false);
  assert.equal(isRoleGrantAllowed('NPT', 'repair.read', 'SELF'), true);
  assert.equal(isRoleGrantAllowed('NPT', 'repair.read', 'ALL'), false);
  assert.equal(isRoleGrantAllowed('NPT', 'repair.execute', 'SELF'), false);
  assert.equal(isRoleGrantAllowed('NQL', 'repair.read', 'DEPARTMENT_TREE'), true);
  assert.equal(isRoleGrantAllowed('NQL', 'repair.read', 'LOCATION'), false);
  assert.equal(isRoleGrantAllowed('NVKT', 'repair.assign', 'ALL'), false);
  assert.equal(isRoleGrantAllowed('NVQLTS', 'repair.execute', 'ALL'), false);
  assert.equal(isRoleGrantAllowed('ASSET_MANAGER', 'repair.coordinate', 'LOCATION'), true);
});

test('Routes, OpenAPI and the shared Postman collection agree on exactly 14 operations', () => {
  const walk = (dir, pathname) => readdirSync(dir, { withFileTypes: true }).flatMap(file => {
    if (file.isDirectory()) return walk(join(dir, file.name), pathname + '/' + file.name.replace(/^\[(.+)\]$/, '{$1}'));
    if (file.name !== 'route.ts') return [];
    return [...readFileSync(join(dir, file.name), 'utf8').matchAll(/^export const (GET|POST|PATCH) /gm)]
      .map(match => match[1] + ' ' + pathname);
  });
  const actual = walk('src/app/api/repairs', '/api/repairs').sort();
  const spec = yaml.load(readFileSync('docs/api/openapi.yaml', 'utf8'));
  const documented = Object.entries(spec.paths).filter(([path]) => /^\/api\/repairs(?:\/|$)/.test(path))
    .flatMap(([path, methods]) => Object.entries(methods).map(([verb, op]) => {
      assert.ok(op.security.some(entry => 'SupabaseBearer' in entry));
      if (verb !== 'get') {
        assert.ok(op.parameters.some(param => param.in === 'header' && param.name === 'Idempotency-Key' && param.required));
        const ref = op.requestBody.content['application/json'].schema.$ref.split('/').at(-1);
        assert.ok(spec.components.schemas[ref]);
      }
      return verb.toUpperCase() + ' ' + path;
    })).sort();
  const data = JSON.parse(readFileSync('postman/Repair-API.postman_collection.json', 'utf8'));
  assert.equal(data.item.length, 16);
  const postman = [...new Set(data.item.map(({ request }) => request.method + ' ' + request.url.raw.split('?')[0]
    .replace('{{baseUrl}}','').replace('{{repairId}}','{id}').replace('{{repairObservationId}}','{oid}')))].sort();
  assert.equal(actual.length, 14);
  assert.deepEqual(documented, actual);
  assert.deepEqual(postman, actual);
});
