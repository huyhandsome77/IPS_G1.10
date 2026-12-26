import '../allocation/register.mjs';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CODES, validateProvision } from '../../scripts/security-provision.mjs';
import { analyzeAuthorizationInventory } from '../../scripts/authorization-inventory.mjs';
const require = createRequire(import.meta.url);
const { NextRequest } = require('next/server');
const { matches } = require('../allocation/where.cjs');
const { fixture } = require('../allocation/fixture.cjs');
const { PERMISSION_CONTRACT, isRoleGrantAllowed, loadScopes } = require('../../src/lib/security/grants.ts');
const { RbacAllocationPolicy } = require('../../src/modules/asset-allocation/allocation.policy.ts');
const { requireQrReadAuthorization, assertQrReadAuthorization } = require('../../src/modules/asset-qr/qr.policy.ts');
const { requireAssetReadAuthorization } = require('../../src/modules/assets/asset-write-authorization.ts');
const { createQrController } = require('../../src/modules/asset-qr/qr.controller.ts');
const { QrService } = require('../../src/modules/asset-qr/qr.service.ts');
const before = JSON.parse(readFileSync(new URL('../../docs/reports/evidence/SPRINT-5-QR-AUTHORIZATION/permission-contract-before.json', import.meta.url)));
const grant = (permission, scope, targets = {}, roleCode = 'NVQLTS') => ({ permission, scope, ...targets, roleCode });
function setup(entries) {
  const f = fixture();
  f.state.departments = [{ id: 1n, isActive: true, parentId: null }, { id: 2n, isActive: true, parentId: null }, { id: 3n, isActive: true, parentId: 1n }];
  f.state.locations = [{ id: 100n, isActive: true, parentId: null }, { id: 101n, isActive: true, parentId: 100n }, { id: 200n, isActive: true, parentId: null }];
  const calls = [];
  const source = { load: async (_db, _actor, permission) => { calls.push(permission); return entries.filter(g => g.permission === permission); } };
  return { ...f, calls, source, policy: new RbacAllocationPolicy(source) };
}

test('QR authorization contract adds only one enabled permission and one role ceiling without changing FR-01/02/03', () => {
  assert.equal(PERMISSION_CONTRACT.version, '1.4.0');
  const withoutQr = structuredClone(PERMISSION_CONTRACT);
  // The independent Maintenance extension has its own exact 1.3.0 preservation
  // assertion. Keep this historical QR assertion against the original snapshot.
  for (const code of ['maintenance.read', 'maintenance.plan.manage', 'maintenance.progress.read']) {
    delete withoutQr.permissions[code];
    for (const role of Object.values(withoutQr.roles)) delete role.allowedPermissions[code];
  }
  delete withoutQr.permissions['asset.qr.read']; delete withoutQr.roles.NVQLTS.allowedPermissions['asset.qr.read'];
  delete withoutQr.sourceSupplements; withoutQr.version = before.version;
  assert.deepEqual(withoutQr, before);
  assert.ok(CODES.includes('asset.qr.read'));
  for (const scope of ['ALL', 'DEPARTMENT', 'DEPARTMENT_TREE', 'LOCATION', 'LOCATION_TREE', 'SELF']) {
    assert.equal(isRoleGrantAllowed('NVQLTS', 'asset.qr.read', scope), true);
    assert.equal(isRoleGrantAllowed('ASSET_MANAGER', 'asset.qr.read', scope), true);
    for (const role of ['NVKT', 'NPT', 'NQL', 'ADMIN', 'UNKNOWN']) assert.equal(isRoleGrantAllowed(role, 'asset.qr.read', scope), false);
  }
  assert.equal(isRoleGrantAllowed('NVQLTS', 'asset.qr.print', 'ALL'), false);
});

test('metadata policy checks the two independent permissions and applies intersection of compiled scopes', async () => {
  const f = setup([grant('asset.read', 'DEPARTMENT', { departmentId: 1n }), grant('asset.read', 'DEPARTMENT', { departmentId: 2n }),
    grant('asset.qr.read', 'DEPARTMENT', { departmentId: 1n })]);
  const auth = await requireQrReadAuthorization(10n, f.db, f.policy);
  assert.deepEqual(f.calls, ['asset.read', 'asset.qr.read']);
  assertQrReadAuthorization(auth, 10n);
  assert.equal(matches({ departmentId: 1n }, auth.assets), true);
  assert.equal(matches({ departmentId: 2n }, auth.assets), false);
  assert.equal(matches({ departmentId: null }, auth.assets), false);
  assert.throws(() => assertQrReadAuthorization(auth, 15n), { code: 'AUTHORIZATION_NOT_CONFIGURED' });
  assert.ok(Object.isFrozen(auth.assets.AND));
});

test('different permission scope dimensions and trees intersect on the current asset', async () => {
  const f = setup([grant('asset.read', 'DEPARTMENT_TREE', { departmentId: 1n }),
    grant('asset.qr.read', 'LOCATION_TREE', { locationId: 100n })]);
  const auth = await requireQrReadAuthorization(10n, f.db, f.policy);
  assert.equal(matches({ departmentId: 3n, locationId: 101n }, auth.assets), true);
  assert.equal(matches({ departmentId: 2n, locationId: 101n }, auth.assets), false);
  assert.equal(matches({ departmentId: 3n, locationId: 200n }, auth.assets), false);
});

test('missing, disallowed role, invalid target and unresolved grants fail closed without scope fallback', async () => {
  for (const entries of [[], [grant('asset.read', 'ALL')], [grant('asset.qr.read', 'ALL')],
    [grant('asset.read', 'ALL'), grant('asset.qr.read', 'ALL', {}, 'NPT')],
    [grant('asset.read', 'ALL'), grant('asset.qr.read', 'DEPARTMENT', { departmentId: 999n })]]) {
    const f = setup(entries);
    await assert.rejects(requireQrReadAuthorization(10n, f.db, f.policy), e => e.statusCode === 403);
  }
  const f = setup([grant('asset.read', 'ALL')]);
  await assert.rejects(loadScopes(f.db, { load: async () => [{ permission: 'asset.qr.read', scope: 'LOCATION', locationId: 100n, departmentId: 1n, roleCode: 'NVQLTS' }] }, 10n, 'asset.qr.read'), { code: 'INVALID_SECURITY_GRANT' });
  const read = await requireAssetReadAuthorization(10n, f.db, f.policy);
  assert.throws(() => assertQrReadAuthorization(read), { code: 'AUTHORIZATION_NOT_CONFIGURED' });
});

test('dual ADMIN plus valid NVQLTS grants never incorporates stale ADMIN ALL', async () => {
  const f = setup([grant('asset.read', 'DEPARTMENT', { departmentId: 1n }), grant('asset.qr.read', 'LOCATION', { locationId: 100n }),
    grant('asset.read', 'ALL', {}, 'ADMIN'), grant('asset.qr.read', 'ALL', {}, 'ADMIN')]);
  const auth = await requireQrReadAuthorization(10n, f.db, f.policy);
  assert.equal(matches({ departmentId: 1n, locationId: 100n }, auth.assets), true);
  assert.equal(matches({ departmentId: 2n, locationId: 200n }, auth.assets), false);
});

test('resolve remains asset.read-only while rejected label access never invokes metadata/image service', async () => {
  const f = setup([grant('asset.read', 'ALL')]); let invoked = 0;
  const service = new QrService({ findByToken: async () => ({ id: 101n, assetCode: 'TS101' }) });
  const read = await requireAssetReadAuthorization(10n, f.db, f.policy);
  assert.deepEqual(await service.resolve('00000000-0000-4000-8000-000000000001', read), { assetId: '101', assetCode: 'TS101' });
  const controller = createQrController({ metadata: async () => { invoked++; }, image: async () => { invoked++; } }, f.policy, f.db, async () => 10n);
  const req = new NextRequest('http://localhost/api/assets/101/qr'); const context = { params: Promise.resolve({ id: '101' }) };
  for (const action of ['metadata', 'image']) assert.equal((await controller[action](req, context)).status, 403);
  assert.equal(invoked, 0);
});

test('provisioning and inventory share the new ceiling and never infer an actual grant from declaration', () => {
  const plan = { authUserId: '00000000-0000-4000-8000-000000000001', roleCode: 'NVQLTS', roleName: 'Manager',
    grants: [{ permission: 'asset.qr.read', scope: 'LOCATION', locationId: '100' }] };
  assert.doesNotThrow(() => validateProvision(structuredClone(plan)));
  for (const roleCode of ['NVKT', 'NPT', 'NQL', 'ADMIN']) assert.throws(() => validateProvision({ ...structuredClone(plan), roleCode }));
  const inventory = analyzeAuthorizationInventory({ roles: [], permissions: [], grants: [] });
  assert.equal(inventory.contractVersion, '1.4.0');
  const snapshot = { roles: [], permissions: [{ id: 1n, permissionCode: 'asset.qr.read', isActive: true }], grants: [] };
  assert.equal(analyzeAuthorizationInventory(snapshot).permissions[0].classification, 'ENABLED');
  assert.deepEqual(snapshot.grants, []);
});
