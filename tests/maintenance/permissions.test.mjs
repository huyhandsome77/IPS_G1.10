import '../allocation/register.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { CODES, validateProvision } from '../../scripts/security-provision.mjs';
const require = createRequire(import.meta.url);
const { PERMISSION_CONTRACT: c, PERMISSIONS, ENABLED_RUNTIME_PERMISSIONS, BLOCKED_RUNTIME_PERMISSIONS,
  isRoleGrantAllowed, resolveCanonicalRoleCode, compileScopes } = require('../../src/lib/security/grants.ts');
const { matches } = require('../allocation/where.cjs');
const added = ['maintenance.read', 'maintenance.plan.manage', 'maintenance.progress.read'];
const scopes = ['ALL', 'DEPARTMENT_TREE', 'DEPARTMENT', 'LOCATION_TREE', 'LOCATION', 'SELF'];

test('Contract 1.7.0 preserves the exact historical contracts after removing the approved additions', () => {
  assert.equal(c.version, '1.7.0');
  const resultKeys = ['repair.result.create', 'repair.assessment.update'];
  assert.equal(PERMISSIONS.filter(code => code.startsWith('repair.')).length, 12);
  assert.equal(Object.keys(c.permissions).length, 58);
  assert.equal(ENABLED_RUNTIME_PERMISSIONS.length, 53); assert.equal(BLOCKED_RUNTIME_PERMISSIONS.length, 5);
  assert.equal(PERMISSIONS.length, 58); assert.equal(new Set(PERMISSIONS).size, 58);
  assert.deepEqual([...CODES].sort(), [...ENABLED_RUNTIME_PERMISSIONS].sort());
  const prior = structuredClone(c); prior.version = '1.6.0';
  for (const key of resultKeys) {
    for (const role of Object.keys(c.roles)) for (const scope of scopes)
      assert.equal(isRoleGrantAllowed(role, key, scope), role === 'NVKT' && scope !== 'SELF');
    delete prior.permissions[key];
    for (const role of Object.values(prior.roles)) delete role.allowedPermissions[key];
  }
  assert.equal(createHash('sha256').update(JSON.stringify(prior)).digest('hex'), 'ccbd22934a2ec72001f7b3d22255cd900d2fee5c6e5b082cae807a6909a368e3');
  const repairKeys = Object.keys(prior.permissions).filter(code => code.startsWith('repair.'));
  assert.equal(repairKeys.length, 10);
  prior.version = '1.5.0';
  for (const key of repairKeys) { delete prior.permissions[key]; for (const role of Object.values(prior.roles)) delete role.allowedPermissions[key]; }
  assert.equal(createHash('sha256').update(JSON.stringify(prior)).digest('hex'), 'a180c5b992996d9619b91f5c2df9beb8ca1917b2793eca138c04d5b99c67aa19');
  prior.version = '1.4.0';
  const workKeys=['maintenance.work.read','maintenance.inspection.create','maintenance.work.create',
    'maintenance.work.assign','maintenance.work.cancel','maintenance.work.replace','maintenance.work.execute',
    'maintenance.result.create','maintenance.condition.update'];
  for(const key of workKeys) { delete prior.permissions[key]; for(const role of Object.values(prior.roles)) delete role.allowedPermissions[key]; }
  assert.equal(createHash('sha256').update(JSON.stringify(prior)).digest('hex'),'8243538bf9f94b6ba2e81476ed1eed9eaf27cd0925068abe6e735fb879f23610');
  assert.deepEqual(Object.keys(c.permissions).filter(code=>code.startsWith('maintenance.')).sort(),[...added,...workKeys].sort());
  prior.version = '1.3.0';
  for (const code of added) { delete prior.permissions[code]; for (const role of Object.values(prior.roles)) delete role.allowedPermissions[code]; }
  assert.equal(createHash('sha256').update(JSON.stringify(prior)).digest('hex'), '36ab3aad25e06f44f8e77a51622e479a1a3d4ceb7aeb89015da97fe6f9fc5132');
});

test('Every new permission/role/scope combination matches the approved ceiling; ADMIN/unknown never bypass', () => {
  for (const role of ['NVKT', 'NVQLTS', 'ASSET_MANAGER', 'NQL', 'NPT', 'ADMIN', 'UNKNOWN'])
    for (const permission of added) for (const scope of scopes) {
      const canonical = role === 'ASSET_MANAGER' ? 'NVQLTS' : role;
      const expected = canonical === 'NVKT' || (permission === 'maintenance.read' &&
        (['NVQLTS', 'NQL'].includes(canonical) || canonical === 'NPT' && scope === 'SELF')) ||
        permission === 'maintenance.progress.read' && ['NVQLTS', 'NQL'].includes(canonical);
      assert.equal(isRoleGrantAllowed(role, permission, scope), expected, `${role}:${permission}:${scope}`);
    }
  assert.equal(resolveCanonicalRoleCode('ASSET_MANAGER'), 'NVQLTS');
  assert.equal(isRoleGrantAllowed('NVKT', 'maintenance.read', 'UNKNOWN'), false);
});

test('Provisioning validates identical ceilings without writing grants or expanding SELF', () => {
  const input = (roleCode, permission, scope) => ({ authUserId: '11111111-1111-4111-8111-111111111111', roleCode,
    roleName: 'Contract fixture', grants: [{ permission, scope, ...(scope.startsWith('DEPARTMENT') ? { departmentId: '1' } : {}),
      ...(scope.startsWith('LOCATION') ? { locationId: '1' } : {}) }] });
  for (const role of ['NVKT', 'NVQLTS', 'ASSET_MANAGER', 'NQL', 'NPT', 'ADMIN', 'UNKNOWN'])
    for (const permission of added) for (const scope of scopes) {
      if (isRoleGrantAllowed(role, permission, scope)) assert.doesNotThrow(() => validateProvision(input(role, permission, scope)));
      else assert.throws(() => validateProvision(input(role, permission, scope)));
    }
  const expired = input('NVKT', added[0], 'ALL'); expired.grants[0].expiresAt = '2000-01-01T00:00:00Z';
  assert.throws(() => validateProvision(expired));
});

test('Existing asset-scope compiler SELF follows current custodian (not a Maintenance endpoint claim)', () => {
  const compiled = compileScopes(13n, { all: false, self: true, departments: [], locations: [] });
  assert.equal(matches({ custodianId: 13n }, compiled.assets), true);
  assert.equal(matches({ custodianId: 14n }, compiled.assets), false);
});
