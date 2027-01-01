import '../allocation/register.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const yaml = require('js-yaml');
const { isRoleGrantAllowed } = require('../../src/lib/security/grants.ts');
const { RepairId, RequestKey, Create, Edit, List, Reset, ConfirmResult, AssetHistory } = require('../../src/modules/repairs/repair.schema.ts');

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

test('Routes, OpenAPI and Postman preserve the 14 Core operations and add only result and asset history', () => {
  const walk = (dir, pathname) => readdirSync(dir, { withFileTypes: true }).flatMap(file => {
    if (file.isDirectory()) return walk(join(dir, file.name), pathname + '/' + file.name.replace(/^\[(.+)\]$/, '{$1}'));
    if (file.name !== 'route.ts') return [];
    return [...readFileSync(join(dir, file.name), 'utf8').matchAll(/^export const (GET|POST|PATCH) /gm)]
      .map(match => match[1] + ' ' + pathname);
  });
  const actual = [...walk('src/app/api/repairs', '/api/repairs'),
    ...walk('src/app/api/assets/[id]/repairs', '/api/assets/{id}/repairs')].sort();
  const spec = yaml.load(readFileSync('docs/api/openapi.yaml', 'utf8'));
  const documented = Object.entries(spec.paths).filter(([path]) => /^\/api\/repairs(?:\/|$)/.test(path) || path === '/api/assets/{id}/repairs')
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
  assert.equal(data.item.length, 19);
  const postman = [...new Set(data.item.map(({ request }) => request.method + ' ' + request.url.raw.split('?')[0]
    .replace('{{baseUrl}}','').replace('{{repairId}}','{id}').replace('{{repairClaimAssetId}}','{id}').replace('{{repairObservationId}}','{oid}')))].sort();
  assert.equal(actual.length, 16);
  assert.equal(actual.filter(op => !['POST /api/repairs/{id}/results','GET /api/assets/{id}/repairs'].includes(op)).length, 14);
  assert.deepEqual(documented, actual);
  assert.deepEqual(postman, actual);
});

test('Result payload, assessment branches and history filters reject invalid shapes', () => {
  const body = { expectedVersion: '1', expectedAssetVersion: '1', content: 'Kiểm tra', outcome: 'UNRESOLVED',
    hasRepairActivity: false, functionalCheckPassed: false, observationDispositions: [], assessment: { mode: 'KEEP', reason: 'Chưa đủ căn cứ' } };
  assert.equal(ConfirmResult.safeParse(body).success, true);
  for (const invalid of [{ ...body, expectedAssetVersion: 1 }, { ...body, notes: 'abc\0' },
    { ...body, assessment: { ...body.assessment, assessedAt: '2027-01-01T00:00:00Z' } },
    { ...body, assessment: { mode: 'NEW', conditionAfter: 'GOOD', evidence: 'Observed', assessedAt: '2027-01-01T00:00:00' } }])
    assert.equal(ConfirmResult.safeParse(invalid).success, false);
  assert.equal(List.safeParse({ outcome: 'REPAIRED', status: 'WAITING' }).success, false);
  assert.equal(AssetHistory.safeParse({ outcome: 'NO_FAULT_FOUND', status: 'CLOSED' }).success, true);
  assert.equal(AssetHistory.safeParse({ assetId: '1' }).success, false);
});

test('Result timestamps preserve microseconds, normalize offsets, and reject unsupported precision', () => {
  const schema = yaml.load(readFileSync('docs/api/openapi.yaml', 'utf8')).components.schemas.RepairConfirmResult;
  const pattern = new RegExp(schema.properties.assessment.oneOf[0].properties.assessedAt.pattern);
  const payload = assessedAt => ({ expectedVersion: '1', expectedAssetVersion: '1', content: 'Checked', outcome: 'REPAIRED',
    hasRepairActivity: true, functionalCheckPassed: true, observationDispositions: [],
    assessment: { mode: 'NEW', conditionAfter: 'GOOD', evidence: 'Observed', assessedAt } });
  const accepted = [
    ['2025-04-15T09:30:00.123001+07:00', '2025-04-15T02:30:00.123001Z'],
    ['2025-04-15T02:30:00.123999Z', '2025-04-15T02:30:00.123999Z'],
    ['2024-03-01T00:30:00.12+01:00', '2024-02-29T23:30:00.120000Z'],
    ['2027-01-01T02:30:00Z', '2027-01-01T02:30:00.000000Z'],
  ];
  for (const [value, normalized] of accepted) {
    assert.equal(pattern.test(value), true);
    assert.equal(ConfirmResult.parse(payload(value)).assessment.assessedAt, normalized);
  }
  for (const value of ['2027-01-01T02:30:00.1234567Z', '2027-01-01T02:30:00.1234560+00:00', '2027-01-01T02:30:00']) {
    assert.equal(pattern.test(value), false);
    assert.equal(ConfirmResult.safeParse(payload(value)).success, false);
  }
  for (const value of ['0001-01-01T00:30:00+01:00', '9999-12-31T23:30:00-01:00', '2027-01-01T02:30:00+24:00'])
    assert.equal(ConfirmResult.safeParse(payload(value)).success, false);
});
