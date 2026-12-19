import './register.mjs';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { Script, runInNewContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateProvision, CODES } from '../../scripts/security-provision.mjs';
import { analyzeAuthorizationInventory } from '../../scripts/authorization-inventory.mjs';

const require = createRequire(import.meta.url);
const { NextRequest } = require('next/server');
const { fixture } = require('./fixture.cjs');
const { matches } = require('./where.cjs');
const {
  PERMISSIONS,
  ENABLED_RUNTIME_PERMISSIONS,
  BLOCKED_RUNTIME_PERMISSIONS,
  isPermissionEnabled,
  isRoleGrantAllowed,
  resolveCanonicalRoleCode,
  loadScopes,
} = require('../../src/lib/security/grants.ts');
const { databaseGrantSource } = require('../../src/lib/security/database-grants.ts');
const {
  MOVEMENT_PERMISSION_STATUS,
  MOVEMENT_ENABLED_PERMISSIONS,
  MOVEMENT_RESERVED_PERMISSIONS,
  MOVEMENT_CONTRACT,
  isEnabledMovementPermission,
  isReservedMovementPermission,
  assertMovementReceiptActorMatchesExpected,
} = require('../../src/lib/security/movement-contract.ts');
const { RbacAllocationPolicy } = require('../../src/modules/asset-allocation/allocation.policy.ts');
const { AllocationService } = require('../../src/modules/asset-allocation/allocation.service.ts');
const { createAllocationController } = require('../../src/modules/asset-allocation/allocation.controller.ts');
const {
  AllocationQuerySchema,
  HistoryQuerySchema,
  CreateAllocationSchema,
} = require('../../src/modules/asset-allocation/allocation.schema.ts');
const { createAssetReadController } = require('../../src/modules/assets/asset-read.controller.ts');
const { AssetService } = require('../../src/modules/assets/asset.service.ts');
const { AssetRepository } = require('../../src/modules/assets/asset.repository.ts');
const { requireAssetProfileWriteAuthorization } = require('../../src/modules/assets/asset-write-authorization.ts');
const { requireCatalogAuthorization } = require('../../src/lib/security/catalog-authorization.ts');
const { AuthService } = require('../../src/modules/auth/auth.service.ts');
const { GET: optionsGET } = require('../../src/app/api/allocations/options/route.ts');

const roleGrant = (roleCode, permission, scope, departmentId) => ({
  roleCode,
  permission,
  scope,
  ...(departmentId !== undefined ? { departmentId } : {}),
});

function buildRoleFixture(grantsByActor) {
  const f = fixture();
  f.state.departments = [
    { id: 10n, parentId: null, isActive: true },   // Dept A
    { id: 11n, parentId: 10n, isActive: true },    // Dept A child
    { id: 20n, parentId: null, isActive: true },   // Dept B
    { id: 30n, parentId: null, isActive: false },  // Inactive dept
  ];
  f.state.users = [
    { id: 10n, isActive: true, departmentId: 10n }, // NVQLTS / Creator
    { id: 15n, isActive: true, departmentId: 10n }, // NPT / Recipient
    { id: 20n, isActive: true, departmentId: 20n }, // NVKT
    { id: 25n, isActive: true, departmentId: 10n }, // NQL
    { id: 30n, isActive: true, departmentId: 10n }, // Pure ADMIN
    { id: 35n, isActive: true, departmentId: 20n }, // Dual ADMIN + NVQLTS(Dept B)
    { id: 40n, isActive: false, departmentId: 10n }, // Inactive user
  ];
  const source = {
    load: async (_db, actorId, permission) => {
      const list = grantsByActor(actorId) ?? [];
      return list.filter((g) => g.permission === permission);
    },
    loadAll: async (_db, actorId, permissions) => {
      const allowed = new Set(permissions);
      const list = grantsByActor(actorId) ?? [];
      return list.filter((g) => allowed.has(g.permission));
    },
  };
  const policy = new RbacAllocationPolicy(source);
  return { ...f, source, policy, service: new AllocationService(f.db, policy, f.notifications) };
}

function linkTicketToAsset(asset, header, item) {
  const snapshot = { ...asset, transactionItems: [] };
  asset.transactionItems = [
    { ...item, transaction: { ...header, items: [{ ...item, asset: snapshot }] } },
  ];
}

// ============================================================================
// 1. Permission Contract & Role Ceiling Enforcement
// ============================================================================

test('G1GO72-01: Permission contract resolves canonical roles + ASSET_MANAGER alias and denies ADMIN/unknown roles', () => {
  assert.equal(resolveCanonicalRoleCode('NVQLTS'), 'NVQLTS');
  assert.equal(resolveCanonicalRoleCode('ASSET_MANAGER'), 'NVQLTS');
  assert.equal(resolveCanonicalRoleCode('NVKT'), 'NVKT');
  assert.equal(resolveCanonicalRoleCode('NPT'), 'NPT');
  assert.equal(resolveCanonicalRoleCode('NQL'), 'NQL');
  assert.equal(resolveCanonicalRoleCode('ADMIN'), 'ADMIN');
  assert.equal(resolveCanonicalRoleCode('SUPERADMIN'), null);
  assert.equal(resolveCanonicalRoleCode(''), null);

  // ADMIN has zero business permissions
  for (const perm of PERMISSIONS) {
    for (const scope of ['ALL', 'DEPARTMENT_TREE', 'DEPARTMENT', 'SELF']) {
      assert.equal(isRoleGrantAllowed('ADMIN', perm, scope), false, `ADMIN must not hold ${perm} ${scope}`);
    }
  }
  // Blocked actions are disabled for all roles including NVQLTS
  for (const blocked of ['asset.update', 'asset.delete', 'category.create', 'model.create', 'asset.allocation.cancel']) {
    assert.equal(isPermissionEnabled(blocked), false);
    assert.ok(BLOCKED_RUNTIME_PERMISSIONS.includes(blocked));
    assert.equal(isRoleGrantAllowed('NVQLTS', blocked, 'ALL'), false);
    assert.equal(isRoleGrantAllowed('ASSET_MANAGER', blocked, 'ALL'), false);
  }
  // NPT is strictly limited to SELF for asset/ticket read and handover.receive
  assert.equal(isRoleGrantAllowed('NPT', 'asset.read', 'SELF'), true);
  for (const broad of ['ALL', 'DEPARTMENT', 'DEPARTMENT_TREE']) {
    assert.equal(isRoleGrantAllowed('NPT', 'asset.read', broad), false);
    assert.equal(isRoleGrantAllowed('NPT', 'asset.allocation.read', broad), false);
    assert.equal(isRoleGrantAllowed('NPT', 'asset.handover.read', broad), false);
    assert.equal(isRoleGrantAllowed('NPT', 'asset.handover.receive', broad), false);
    assert.equal(isRoleGrantAllowed('NPT', 'asset.allocation.history.read', broad), false);
  }
});

test('G1GO72-02: Pure ADMIN with stale ALL grants is denied everywhere and /api/auth/me returns permissions=[]', async () => {
  const f = buildRoleFixture((actor) => {
    if (actor === 30n) {
      return PERMISSIONS.map((p) => roleGrant('ADMIN', p, 'ALL'));
    }
    return [];
  });
  for (const perm of PERMISSIONS) {
    await assert.rejects(f.policy.authorize(f.db, 30n, perm), { statusCode: 403, code: 'FORBIDDEN' });
  }
  const authSvc = new AuthService(f.db, async () => 30n, undefined, f.source);
  const me = await authSvc.me(new NextRequest('http://localhost/api/auth/me', { headers: { authorization: 'Bearer a.b.c' } }));
  assert.deepEqual(me.permissions, []);
});

test('G1GO72-03: Dual-role ADMIN(stale ALL) + NVQLTS(Dept B) strips ADMIN stale grant and keeps only Dept B', async () => {
  const f = buildRoleFixture((actor) => {
    if (actor === 35n) {
      return [
        roleGrant('ADMIN', 'asset.read', 'ALL'),
        roleGrant('ADMIN', 'asset.allocation.create', 'ALL'),
        roleGrant('NVQLTS', 'asset.read', 'DEPARTMENT', 20n),
        roleGrant('NVQLTS', 'asset.allocation.create', 'DEPARTMENT', 20n),
      ];
    }
    return [];
  });

  const readScope = await loadScopes(f.db, f.source, 35n, 'asset.read');
  assert.deepEqual(readScope, { all: false, self: false, departments: [20n] });

  const createScope = await loadScopes(f.db, f.source, 35n, 'asset.allocation.create');
  assert.deepEqual(createScope, { all: false, self: false, departments: [20n] });

  // /api/auth/me must NEVER advertise ALL from stale ADMIN grant
  const authSvc = new AuthService(f.db, async () => 35n, undefined, f.source);
  const me = await authSvc.me(new NextRequest('http://localhost/api/auth/me', { headers: { authorization: 'Bearer a.b.c' } }));
  assert.deepEqual(me.permissions, [
    { permission: 'asset.read', scopes: [{ type: 'DEPARTMENT', departmentId: '20' }] },
    { permission: 'asset.allocation.create', scopes: [{ type: 'DEPARTMENT', departmentId: '20' }] },
  ]);
});

test('G1GO72-04: Dual-role NQL(read Dept A) + NVQLTS(manage Dept B) keeps per-permission scopes strictly independent', async () => {
  const f = buildRoleFixture(() => [
    roleGrant('NQL', 'asset.read', 'DEPARTMENT', 10n),
    roleGrant('NVQLTS', 'asset.read', 'DEPARTMENT', 20n),
    roleGrant('NVQLTS', 'asset.allocation.create', 'DEPARTMENT', 20n),
  ]);
  const readAccess = await f.policy.authorize(f.db, 10n, 'asset.read');
  assert.equal(matches({ departmentId: 10n }, readAccess.assets), true);
  assert.equal(matches({ departmentId: 20n }, readAccess.assets), true);

  const createAccess = await f.policy.authorize(f.db, 10n, 'asset.allocation.create');
  assert.equal(matches({ departmentId: 10n }, createAccess.assets), false, 'Broad NQL read scope must NEVER expand NVQLTS write scope');
  assert.equal(matches({ departmentId: 20n }, createAccess.assets), true);
});

test('G1GO72-05: Misconfigured broad grant on NPT is dropped while valid SELF grant survives', async () => {
  const f = buildRoleFixture(() => [
    roleGrant('NPT', 'asset.read', 'ALL'),
    roleGrant('NPT', 'asset.read', 'DEPARTMENT', 10n),
    roleGrant('NPT', 'asset.read', 'SELF'),
  ]);
  const scope = await loadScopes(f.db, f.source, 15n, 'asset.read');
  assert.deepEqual(scope, { all: false, self: true, departments: [] });

  // NPT with ONLY misconfigured ALL grant fails closed with 403
  const broadOnly = buildRoleFixture(() => [roleGrant('NPT', 'asset.read', 'ALL')]);
  await assert.rejects(broadOnly.policy.authorize(broadOnly.db, 15n, 'asset.read'), { statusCode: 403, code: 'FORBIDDEN' });
});

test('G1GO72-06: databaseGrantSource drops ADMIN/unknown/blocked rows directly at SQL adapter layer', async () => {
  const db = {
    $queryRaw: async () => [
      { roleCode: 'ADMIN', scope: 'ALL', departmentId: null },
      { roleCode: 'UNKNOWN_ROLE', scope: 'ALL', departmentId: null },
      { roleCode: 'NPT', scope: 'ALL', departmentId: null },
      { roleCode: 'ASSET_MANAGER', scope: 'DEPARTMENT', departmentId: 20n },
    ],
  };
  const rows = await databaseGrantSource.load(db, 35n, 'asset.read');
  assert.deepEqual(rows, [{ permission: 'asset.read', scope: 'DEPARTMENT', roleCode: 'ASSET_MANAGER', departmentId: 20n }]);
  // Blocked permission returns [] without even querying DB
  let queried = false;
  assert.deepEqual(await databaseGrantSource.load({ $queryRaw: async () => { queried = true; return []; } }, 35n, 'asset.update'), []);
  assert.equal(queried, false);
});

// ============================================================================
// 2. Blocked Endpoints & Actions Fail-Closed (FR-01, Catalogs, Options)
// ============================================================================

test('G1GO72-07: Blocked FR-01 and catalog writes deny even when policy source has stale ALL grants', async () => {
  const f = buildRoleFixture(() => PERMISSIONS.map((p) => roleGrant('NVQLTS', p, 'ALL')));
  for (const blocked of ['asset.update', 'asset.delete']) {
    await assert.rejects(requireAssetProfileWriteAuthorization(10n, blocked, f.db, f.policy), { statusCode: 403, code: 'FORBIDDEN' });
  }
  for (const blocked of ['category.create', 'model.create']) {
    await assert.rejects(requireCatalogAuthorization(f.db, 10n, blocked, f.policy), { statusCode: 403, code: 'FORBIDDEN' });
  }
  // Catalog reads work for 4 business roles with explicit ALL, fail for ADMIN or non-ALL
  const catAuth = await requireCatalogAuthorization(f.db, 10n, 'category.read', f.policy);
  assert.equal(catAuth.permission, 'category.read');
  const adminF = buildRoleFixture(() => [roleGrant('ADMIN', 'category.read', 'ALL')]);
  await assert.rejects(requireCatalogAuthorization(adminF.db, 30n, 'category.read', adminF.policy), { statusCode: 403, code: 'FORBIDDEN' });
  const deptOnlyF = buildRoleFixture(() => [roleGrant('NVQLTS', 'category.read', 'DEPARTMENT', 10n)]);
  await assert.rejects(requireCatalogAuthorization(deptOnlyF.db, 10n, 'category.read', deptOnlyF.policy), { statusCode: 403, code: 'FORBIDDEN' });
});

test('G1GO72-08: GET /api/allocations/options fails closed with 401 unauthenticated and 403 without leaking directory', async () => {
  const unauth = await optionsGET(new NextRequest('http://localhost/api/allocations/options'));
  assert.equal(unauth.status, 401);
  assert.equal(unauth.headers.get('www-authenticate'), 'Bearer');
  assert.equal(unauth.headers.get('cache-control'), 'no-store');
  const body = await unauth.json();
  assert.equal(body.error.code, 'AUTH_REQUIRED');
  // Verify options route source no longer queries prisma.user / department / location
  const source = readFileSync(new URL('../../src/app/api/allocations/options/route.ts', import.meta.url), 'utf8');
  assert.ok(!source.includes('prisma.user') && !source.includes('prisma.department') && !source.includes('prisma.location'));
  assert.ok(source.includes('AUTHORIZATION_NOT_CONFIGURED'));
});

// ============================================================================
// 3. Eligible-for-Allocation (Section 12.1: NVQLTS + asset.allocation.create ONLY)
// ============================================================================

test('G1GO72-09: GET /api/assets/eligible-for-allocation enforces NVQLTS + asset.allocation.create across all 5 roles & dual-role', async () => {
  const f = buildRoleFixture((actor) => {
    if (actor === 10n) return [roleGrant('NVQLTS', 'asset.allocation.create', 'DEPARTMENT', 10n)];
    if (actor === 15n) return [roleGrant('NPT', 'asset.read', 'SELF'), roleGrant('NPT', 'asset.allocation.read', 'SELF'), roleGrant('NPT', 'asset.allocation.create', 'SELF')];
    if (actor === 20n) return [roleGrant('NVKT', 'asset.read', 'ALL'), roleGrant('NVKT', 'asset.allocation.read', 'ALL'), roleGrant('NVKT', 'asset.allocation.create', 'ALL')];
    if (actor === 25n) return [roleGrant('NQL', 'asset.read', 'ALL'), roleGrant('NQL', 'asset.allocation.read', 'ALL'), roleGrant('NQL', 'asset.allocation.create', 'ALL')];
    if (actor === 30n) return [roleGrant('ADMIN', 'asset.allocation.create', 'ALL')];
    if (actor === 35n) return [
      roleGrant('ADMIN', 'asset.allocation.create', 'ALL'),
      roleGrant('ASSET_MANAGER', 'asset.allocation.create', 'DEPARTMENT', 20n),
    ];
    return [];
  });
  f.state.asset.departmentId = 10n;
  f.state.extraAssets.push({
    ...structuredClone(f.state.asset),
    id: 102n,
    assetCode: 'TS102',
    departmentId: 20n,
  });

  // Controller must gate on asset.allocation.create, NOT asset.allocation.read
  const makeCtrl = (actorId) => createAllocationController(f.service, async () => actorId, f.db);

  // NVQLTS (Dept A) -> 200, only Dept A asset 101
  const nvqltsRes = await makeCtrl(10n).eligible(new NextRequest('http://localhost/api/assets/eligible-for-allocation'));
  assert.equal(nvqltsRes.status, 200);
  assert.deepEqual((await nvqltsRes.json()).data.map((a) => a.id), ['101']);

  // Dual-role ADMIN(stale ALL) + ASSET_MANAGER(Dept B) -> 200, ONLY Dept B asset 102
  const dualRes = await makeCtrl(35n).eligible(new NextRequest('http://localhost/api/assets/eligible-for-allocation'));
  assert.equal(dualRes.status, 200);
  assert.deepEqual((await dualRes.json()).data.map((a) => a.id), ['102']);

  // NVKT, NPT, NQL, ADMIN -> all 403 FORBIDDEN even with asset.read + asset.allocation.read or stale grants
  for (const [label, actorId] of [['NPT', 15n], ['NVKT', 20n], ['NQL', 25n], ['ADMIN', 30n]]) {
    const res = await makeCtrl(actorId).eligible(new NextRequest('http://localhost/api/assets/eligible-for-allocation'));
    assert.equal(res.status, 403, `${label} must be denied on eligible-for-allocation`);
    assert.equal((await res.json()).error.code, 'FORBIDDEN');
  }

  // NVQLTS with ONLY asset.read + asset.allocation.read (no asset.allocation.create) -> 403 FORBIDDEN
  const readOnlyMgr = buildRoleFixture(() => [
    roleGrant('NVQLTS', 'asset.read', 'ALL'),
    roleGrant('NVQLTS', 'asset.allocation.read', 'ALL'),
  ]);
  const resReadOnly = await createAllocationController(readOnlyMgr.service, async () => 10n, readOnlyMgr.db)
    .eligible(new NextRequest('http://localhost/api/assets/eligible-for-allocation'));
  assert.equal(resReadOnly.status, 403);
});

// ============================================================================
// 4. Data Scope: Source + Destination & Historical Ticket Write Protection
// ============================================================================

test('G1GO72-10: Management writes require BOTH source and destination scope AND current asset scope after lock', async () => {
  // Actor 10 (NVQLTS) has Dept A (10n) ONLY, NOT Dept B (20n).
  const f = buildRoleFixture((actor) => {
    if (actor === 10n) {
      return [
        roleGrant('NVQLTS', 'asset.allocation.create', 'DEPARTMENT', 10n),
        roleGrant('NVQLTS', 'asset.allocation.update', 'DEPARTMENT', 10n),
        roleGrant('NVQLTS', 'asset.handover.create', 'DEPARTMENT', 10n),
        roleGrant('NVQLTS', 'asset.handover.deliver', 'DEPARTMENT', 10n),
        roleGrant('NVQLTS', 'asset.read', 'DEPARTMENT', 10n),
      ];
    }
    if (actor === 15n) {
      return [
        roleGrant('NPT', 'asset.handover.receive', 'SELF'),
        roleGrant('NPT', 'asset.allocation.represent', 'DEPARTMENT', 10n),
      ];
    }
    if (actor === 20n) {
      return [
        roleGrant('NVKT', 'asset.handover.receive', 'SELF'),
        roleGrant('NVKT', 'asset.allocation.represent', 'DEPARTMENT', 20n),
      ];
    }
    return [];
  });
  f.state.asset.departmentId = 10n;
  f.state.item.fromDepartmentId = 10n;
  f.state.item.toDepartmentId = 10n;
  f.state.header.status = 'DRAFT';

  // 1. Source Dept A -> Dest Dept B must fail (source-only scope insufficient!)
  await assert.rejects(
    f.service.create(10n, CreateAllocationSchema.parse({
      mode: 'DRAFT', assetId: '101', allocationType: 'DEPARTMENT',
      departmentId: '20', custodianId: '20', locationId: '8',
    })),
    { statusCode: 404, code: 'ALLOCATION_NOT_FOUND' },
  );

  // 2. Source Dept A -> Dest Dept A succeeds
  const created = await f.service.create(10n, CreateAllocationSchema.parse({
    mode: 'DRAFT', assetId: '101', allocationType: 'DEPARTMENT',
    departmentId: '10', custodianId: '15', locationId: '8',
  }));
  assert.equal(created.visibility, 'FULL');
  assert.equal(created.to.departmentId, '10');

  // 3. Asset moves to Dept B after DRAFT creation: historical ticket MUST NOT allow patch or submit!
  f.state.asset.departmentId = 20n;
  linkTicketToAsset(f.state.asset, f.state.header, f.state.item);
  await assert.rejects(f.service.patch(10n, 501n, { reason: 'Stale write attempt' }), { statusCode: 404 });
  await assert.rejects(
    f.service.submit(10n, { allocationId: '501', handoverBy: '10', expectedHandoverAt: '2026-12-07T02:00:00Z' }),
    { statusCode: 404 },
  );
});

test('G1GO72-11: DEPARTMENT_TREE covering parent 10 and child 11 allows cross-subtree FULL and denies outside Dept 20', async () => {
  const f = buildRoleFixture(() => [
    roleGrant('NQL', 'asset.allocation.read', 'DEPARTMENT_TREE', 10n),
    roleGrant('NQL', 'asset.read', 'DEPARTMENT_TREE', 10n),
  ]);
  f.state.asset.departmentId = 11n;
  f.state.item.fromDepartmentId = 10n;
  f.state.item.toDepartmentId = 11n;
  f.state.item.toCustodianId = 15n;
  linkTicketToAsset(f.state.asset, f.state.header, f.state.item);

  const detail = await f.service.detail(25n, 501n);
  assert.equal(detail.visibility, 'FULL');
  assert.equal(detail.asset.id, '101');
  assert.equal(detail.from.departmentId, '10');
  assert.equal(detail.to.departmentId, '11');

  // Change destination to Dept 20 (outside tree) -> unrelated NQL 25 gets 404 (not FULL, not PERSONAL)
  f.state.item.toDepartmentId = 20n;
  linkTicketToAsset(f.state.asset, f.state.header, f.state.item);
  await assert.rejects(f.service.detail(25n, 501n), { statusCode: 404, code: 'ALLOCATION_NOT_FOUND' });
});

// ============================================================================
// 5. FULL vs PERSONAL Visibility, Nested Profile Masking & Anti-Inference
// ============================================================================

test('G1GO72-12: PERSONAL view redacts source/dest/dept/nested asset/notes/events and blocks ?departmentId inference on allocations AND handovers', async () => {
  const f = buildRoleFixture((actor) => {
    if (actor === 15n) {
      return [
        roleGrant('NPT', 'asset.read', 'SELF'),
        roleGrant('NPT', 'asset.allocation.read', 'SELF'),
        roleGrant('NPT', 'asset.handover.read', 'SELF'),
        roleGrant('NPT', 'asset.allocation.history.read', 'SELF'),
      ];
    }
    return [];
  });
  f.state.header.reason = 'Confidential internal reason';
  f.state.header.receiptNote = 'Recipient note';
  f.state.header.respondedBy = 15n;
  f.state.item.note = 'Secret item note';
  f.state.item.fromDepartmentId = 10n;
  f.state.item.toDepartmentId = 20n;
  f.state.item.toCustodianId = 15n;
  f.state.asset.departmentId = 10n;
  f.state.asset.custodianId = null; // Not yet received -> NPT cannot read current asset profile
  linkTicketToAsset(f.state.asset, f.state.header, f.state.item);

  // 1. Detail view is PERSONAL with full redaction at both header and items
  const allocDetail = await f.service.detail(15n, 501n);
  assert.equal(allocDetail.visibility, 'PERSONAL');
  assert.equal(allocDetail.asset, null);
  assert.equal(allocDetail.reason, null);
  assert.deepEqual(allocDetail.from, { departmentId: null, department: null, locationId: null, location: null, custodianId: null, custodian: null });
  assert.equal(allocDetail.to.departmentId, null);
  assert.equal(allocDetail.to.department, null);
  assert.equal(allocDetail.to.custodianId, '15');
  assert.equal(allocDetail.to.locationId, '8');
  assert.equal(allocDetail.items[0].asset, null);
  assert.equal(allocDetail.items[0].note, null);
  assert.deepEqual(allocDetail.items[0].warnings, []);
  assert.deepEqual(allocDetail.items[0].from, allocDetail.from);
  assert.deepEqual(allocDetail.items[0].to, allocDetail.to);

  // 2. Anti-inference: ?departmentId=20 on BOTH /api/allocations AND /api/handovers returns total=0!
  for (const isHandover of [false, true]) {
    const unfiltered = await f.service.list(15n, AllocationQuerySchema.parse({}), isHandover);
    assert.equal(unfiltered.pagination.total, 1);
    assert.equal(unfiltered.data[0].visibility, 'PERSONAL');

    const probed = await f.service.list(15n, AllocationQuerySchema.parse({ departmentId: '20' }), isHandover);
    assert.equal(probed.pagination.total, 0, `departmentId filter must not reveal redacted department (handover=${isHandover})`);
    assert.deepEqual(probed.data, []);
  }

  // 3. History returns PERSONAL with allocationEvents: []
  const hist = await f.service.history(15n, 'TS101', HistoryQuerySchema.parse({}));
  assert.equal(hist.pagination.total, 1);
  assert.equal(hist.data.history[0].visibility, 'PERSONAL');
  assert.equal(hist.data.history[0].asset, null);
  assert.deepEqual(hist.data.history[0].allocationEvents, []);

  // 4. Former custodian loses current asset read (404), keeps only PERSONAL ticket view with destination masked
  f.state.asset.custodianId = 20n; // Now owned by someone else
  f.state.item.fromCustodianId = 15n;
  f.state.item.toCustodianId = 20n;
  f.state.header.respondedBy = 20n;
  linkTicketToAsset(f.state.asset, f.state.header, f.state.item);

  const assetReads = createAssetReadController(new AssetService(new AssetRepository(f.db)), f.policy, f.db, async () => 15n);
  const directAsset = await assetReads.detail(new NextRequest('http://localhost/api/assets/101'), { params: Promise.resolve({ id: '101' }) });
  assert.equal(directAsset.status, 404);

  const formerTicket = await f.service.detail(15n, 501n);
  assert.equal(formerTicket.visibility, 'PERSONAL');
  assert.equal(formerTicket.from.custodianId, '15');
  assert.equal(formerTicket.from.departmentId, null);
  assert.deepEqual(formerTicket.to, { departmentId: null, department: null, locationId: null, location: null, custodianId: null, custodian: null });
  assert.equal(formerTicket.designatedRecipient, null);
  assert.equal(formerTicket.receiptNote, null);
  // Anti-inference: former custodian probing ?custodianId=20 gets total=0
  const custodianProbe = await f.service.list(15n, AllocationQuerySchema.parse({ custodianId: '20' }), false);
  assert.equal(custodianProbe.pagination.total, 0);
});

test('G1GO72-13: FULL ticket omits nested current asset profile when caller lacks asset.read covering the asset (batch check, no N+1)', async () => {
  const f = buildRoleFixture(() => [
    // Has FULL allocation.read on Dept A -> Dept A, but NO asset.read!
    roleGrant('NQL', 'asset.allocation.read', 'DEPARTMENT', 10n),
  ]);
  f.state.asset.departmentId = 10n;
  f.state.item.fromDepartmentId = 10n;
  f.state.item.toDepartmentId = 10n;
  linkTicketToAsset(f.state.asset, f.state.header, f.state.item);

  const detail = await f.service.detail(25n, 501n);
  assert.equal(detail.visibility, 'FULL');
  assert.equal(detail.from.departmentId, '10');
  assert.equal(detail.to.departmentId, '10');
  assert.equal(detail.asset, null, 'FULL ticket must not infer asset.read');
  assert.equal(detail.items[0].asset, null);
  assert.deepEqual(detail.items[0].warnings, []);

  // With asset.read on Dept A, batch check runs once and populates asset
  const withRead = buildRoleFixture(() => [
    roleGrant('NQL', 'asset.allocation.read', 'DEPARTMENT', 10n),
    roleGrant('NQL', 'asset.read', 'DEPARTMENT', 10n),
  ]);
  withRead.state.asset.departmentId = 10n;
  withRead.state.item.fromDepartmentId = 10n;
  withRead.state.item.toDepartmentId = 10n;
  linkTicketToAsset(withRead.state.asset, withRead.state.header, withRead.state.item);
  const res = await withRead.service.list(25n, AllocationQuerySchema.parse({}));
  assert.equal(res.data[0].visibility, 'FULL');
  assert.equal(res.data[0].asset.id, '101');
  assert.equal(withRead.calls.filter(([n]) => n === 'asset.findMany').length, 1);
});

// ============================================================================
// 6. Receipt Authorization Across Four Business Roles & No Substitute Receipt
// ============================================================================

test('G1GO72-14: All 4 business roles confirm receipt when designated recipient; ADMIN & wrong recipient denied', async () => {
  for (const [roleCode, actorId] of [['NVQLTS', 10n], ['NPT', 15n], ['NVKT', 20n], ['NQL', 25n]]) {
    const f = buildRoleFixture(() => [roleGrant(roleCode, 'asset.handover.receive', 'SELF')]);
    f.state.item.toCustodianId = actorId;
    linkTicketToAsset(f.state.asset, f.state.header, f.state.item);

    const res = await f.service.receipt(actorId, 501n, { result: 'RECEIVED', conditionAfter: 'GOOD' });
    assert.equal(res.status, 'COMPLETED', `${roleCode} must be able to confirm designated receipt`);
    assert.equal(f.state.asset.custodianId, actorId);
    assert.equal(f.state.histories.length, 1);
  }

  // Pure ADMIN (even if designated or with stale ALL grant) is denied 403 FORBIDDEN with 0 history
  const adminF = buildRoleFixture(() => [roleGrant('ADMIN', 'asset.handover.receive', 'ALL')]);
  adminF.state.item.toCustodianId = 30n;
  linkTicketToAsset(adminF.state.asset, adminF.state.header, adminF.state.item);
  await assert.rejects(adminF.service.receipt(30n, 501n, { result: 'RECEIVED', conditionAfter: 'GOOD' }), { statusCode: 403, code: 'FORBIDDEN' });
  assert.equal(adminF.state.histories.length, 0);
  assert.equal(adminF.state.asset.custodianId, null);

  // Wrong recipient (NVQLTS with ALL receive grant trying to substitute-receive for NPT 15n) -> 403 RECEIPT_FORBIDDEN
  const subF = buildRoleFixture(() => [roleGrant('NVQLTS', 'asset.handover.receive', 'ALL')]);
  subF.state.item.toCustodianId = 15n;
  linkTicketToAsset(subF.state.asset, subF.state.header, subF.state.item);
  await assert.rejects(subF.service.receipt(10n, 501n, { result: 'RECEIVED', conditionAfter: 'GOOD' }), { statusCode: 403, code: 'RECEIPT_FORBIDDEN' });
  assert.equal(subF.state.histories.length, 0);
  assert.equal(subF.state.asset.custodianId, null);
});

// ============================================================================
// 7. FR-03 Movement Static Contract (RESERVED_NOT_ENABLED, noSubstituteReceipt)
// ============================================================================

test('G1GO72-15: 15 implemented FR-03 movement permissions are ENABLED with strict ceilings while asset.retirement.create stays RESERVED_NOT_ENABLED', () => {
  assert.equal(MOVEMENT_PERMISSION_STATUS, 'RESERVED_NOT_ENABLED');
  assert.equal(MOVEMENT_CONTRACT.noSubstituteReceipt, true);
  assert.equal(MOVEMENT_CONTRACT.receiptActorCondition, 'actorId === expectedReceiverId');
  assert.equal(MOVEMENT_CONTRACT.adminEligible, false);
  assert.equal(MOVEMENT_ENABLED_PERMISSIONS.length, 15);
  assert.deepEqual([...MOVEMENT_RESERVED_PERMISSIONS], ['asset.retirement.create']);

  for (const code of MOVEMENT_ENABLED_PERMISSIONS) {
    assert.equal(isEnabledMovementPermission(code), true);
    assert.equal(isReservedMovementPermission(code), false);
    assert.ok(PERMISSIONS.includes(code), `${code} must be in runtime PERMISSIONS`);
    assert.ok(ENABLED_RUNTIME_PERMISSIONS.includes(code), `${code} must be enabled at runtime`);
    assert.ok(CODES.includes(code), `${code} must be provisionable`);
    const spec = MOVEMENT_CONTRACT.permissions[code];
    assert.equal(spec.status, 'ENABLED');
    assert.equal(spec.noSubstituteReceipt, true);
    assert.ok(!spec.eligibleRoles.includes('ADMIN'));
  }

  for (const code of MOVEMENT_RESERVED_PERMISSIONS) {
    assert.equal(isReservedMovementPermission(code), true);
    assert.ok(!PERMISSIONS.includes(code), `${code} must not be in runtime PERMISSIONS`);
    assert.ok(!ENABLED_RUNTIME_PERMISSIONS.includes(code), `${code} must not be enabled at runtime`);
    assert.ok(!CODES.includes(code), `${code} must not be provisionable`);
    const spec = MOVEMENT_CONTRACT.permissions[code];
    assert.equal(spec.status, 'RESERVED_NOT_ENABLED');
    assert.equal(spec.noSubstituteReceipt, true);
    assert.ok(!spec.eligibleRoles.includes('ADMIN'));
  }

  // Transfer receipt allows 4 business roles; recovery receipt allows ONLY NVQLTS
  assert.deepEqual([...MOVEMENT_CONTRACT.permissions['asset.transfer.receive'].eligibleRoles], ['NVQLTS', 'NVKT', 'NPT', 'NQL']);
  assert.deepEqual([...MOVEMENT_CONTRACT.permissions['asset.recovery.receive'].eligibleRoles], ['NVQLTS']);
  assert.equal(MOVEMENT_CONTRACT.permissions['asset.relocation.create'].requiresLocationBeforeAfterCheck, true);

  // Static guard: actorId === expectedReceiverId
  assertMovementReceiptActorMatchesExpected(15n, 15n);
  assert.throws(() => assertMovementReceiptActorMatchesExpected(10n, 15n), { statusCode: 403, code: 'RECEIPT_FORBIDDEN' });
  assert.throws(() => assertMovementReceiptActorMatchesExpected(15n, null), { statusCode: 403, code: 'RECEIPT_FORBIDDEN' });
});

// ============================================================================
// 8. Read-Only Authorization Inventory & Postman Authorization Collection
// ============================================================================

test('G1GO72-16: Read-only authorization inventory detects stale, ADMIN, blocked, reserved, broad NPT, and alias findings', () => {
  const now = new Date('2026-12-10T00:00:00Z');
  const past = new Date('2026-12-01T00:00:00Z');
  const report = analyzeAuthorizationInventory({
    roles: [
      { id: 1n, roleCode: 'NVQLTS', roleName: 'QLTS', isActive: true },
      { id: 2n, roleCode: 'ASSET_MANAGER', roleName: 'Alias', isActive: true },
      { id: 3n, roleCode: 'ADMIN', roleName: 'Admin', isActive: true },
      { id: 4n, roleCode: 'NPT', roleName: 'NPT', isActive: true },
      { id: 5n, roleCode: 'LEGACY_STAFF', roleName: 'Unknown', isActive: true },
    ],
    permissions: [
      { id: 1n, permissionCode: 'asset.read', isActive: true },
      { id: 2n, permissionCode: 'asset.update', isActive: true },
      { id: 3n, permissionCode: 'asset.retirement.create', isActive: true },
      { id: 4n, permissionCode: 'custom.unknown', isActive: true },
    ],
    grants: [
      // Valid NVQLTS grant
      { grantId: 1n, userId: 10n, userIsActive: true, roleCode: 'NVQLTS', roleIsActive: true, permissionCode: 'asset.read', permissionIsActive: true, userRoleIsActive: true, userRoleRevokedAt: null, userRoleExpiresAt: null, rolePermissionIsActive: true, rolePermissionRevokedAt: null, rolePermissionExpiresAt: null, scopeType: 'DEPARTMENT', departmentId: 10n, departmentIsActive: true, grantIsActive: true, grantRevokedAt: null, grantExpiresAt: null },
      // ADMIN holding business grant (CRITICAL)
      { grantId: 2n, userId: 30n, userIsActive: true, roleCode: 'ADMIN', roleIsActive: true, permissionCode: 'asset.read', permissionIsActive: true, userRoleIsActive: true, userRoleRevokedAt: null, userRoleExpiresAt: null, rolePermissionIsActive: true, rolePermissionRevokedAt: null, rolePermissionExpiresAt: null, scopeType: 'ALL', departmentId: null, departmentIsActive: null, grantIsActive: true, grantRevokedAt: null, grantExpiresAt: null },
      // NPT broad ALL grant (DISALLOWED_ROLE_SCOPE)
      { grantId: 3n, userId: 15n, userIsActive: true, roleCode: 'NPT', roleIsActive: true, permissionCode: 'asset.read', permissionIsActive: true, userRoleIsActive: true, userRoleRevokedAt: null, userRoleExpiresAt: null, rolePermissionIsActive: true, rolePermissionRevokedAt: null, rolePermissionExpiresAt: null, scopeType: 'ALL', departmentId: null, departmentIsActive: null, grantIsActive: true, grantRevokedAt: null, grantExpiresAt: null },
      // Blocked permission grant
      { grantId: 4n, userId: 10n, userIsActive: true, roleCode: 'NVQLTS', roleIsActive: true, permissionCode: 'asset.update', permissionIsActive: true, userRoleIsActive: true, userRoleRevokedAt: null, userRoleExpiresAt: null, rolePermissionIsActive: true, rolePermissionRevokedAt: null, rolePermissionExpiresAt: null, scopeType: 'ALL', departmentId: null, departmentIsActive: null, grantIsActive: true, grantRevokedAt: null, grantExpiresAt: null },
      // Reserved FR-03 permission grant (asset.retirement.create stays RESERVED_NOT_ENABLED)
      { grantId: 5n, userId: 10n, userIsActive: true, roleCode: 'NVQLTS', roleIsActive: true, permissionCode: 'asset.retirement.create', permissionIsActive: true, userRoleIsActive: true, userRoleRevokedAt: null, userRoleExpiresAt: null, rolePermissionIsActive: true, rolePermissionRevokedAt: null, rolePermissionExpiresAt: null, scopeType: 'ALL', departmentId: null, departmentIsActive: null, grantIsActive: true, grantRevokedAt: null, grantExpiresAt: null },
      // Expired stale grant
      { grantId: 6n, userId: 10n, userIsActive: true, roleCode: 'NVQLTS', roleIsActive: true, permissionCode: 'asset.read', permissionIsActive: true, userRoleIsActive: true, userRoleRevokedAt: null, userRoleExpiresAt: null, rolePermissionIsActive: true, rolePermissionRevokedAt: null, rolePermissionExpiresAt: null, scopeType: 'SELF', departmentId: null, departmentIsActive: null, grantIsActive: true, grantRevokedAt: null, grantExpiresAt: past },
    ],
  }, undefined, now);

  assert.equal(report.guardrails.readOnly, true);
  assert.equal(report.guardrails.autoGrantAll, false);
  const codes = new Set(report.findings.map((x) => x.code));
  for (const expected of [
    'APPROVED_ROLE_ALIAS', 'UNCONFIRMED_ROLE_CODE', 'UNKNOWN_PERMISSION_CODE',
    'ADMIN_BUSINESS_GRANT', 'DISALLOWED_ROLE_SCOPE', 'BLOCKED_PERMISSION_GRANT',
    'RESERVED_PERMISSION_GRANT', 'STALE_GRANT',
  ]) {
    assert.ok(codes.has(expected), `Expected inventory finding ${expected}`);
  }
  assert.equal(report.grantsByRole.NVQLTS.effectiveGrants, 1);
  assert.equal(report.grantsByRole.ADMIN.effectiveGrants, 0);
});

test('G1GO72-17: Backend-Authorization Postman collection validates scripts, empty secrets and fail-closed write guard', () => {
  const pm = JSON.parse(readFileSync(new URL('../../postman/Backend-Authorization.postman_collection.json', import.meta.url), 'utf8'));
  // Shared templates are the committed source; never read the credential-bearing local environment.
  const environment = JSON.parse(readFileSync(new URL('../../postman/IPS-Shared.template.json', import.meta.url), 'utf8'));
  const profiles = JSON.parse(readFileSync(new URL('../../postman/auth-profiles.json', import.meta.url), 'utf8'));
  assert.equal(pm.variable, undefined, 'Shared configuration must not be shadowed by collection-local variables');
  assert.equal(environment._postman_variable_scope, 'environment');
  assert.ok(Array.isArray(environment.values));
  const variables = new Map(environment.values.map((v) => [v.key, v]));
  assert.equal(variables.size, environment.values.length, 'Shared variable names must be unique');
  const requireVariable = (key) => {
    assert.ok(variables.has(key), `Missing shared variable ${key}`);
    assert.equal(variables.get(key).enabled, true, `Shared variable ${key} must be enabled`);
  };
  const vars = Object.fromEntries(environment.values.map((v) => [v.key, v.value]));
  for (const key of ['baseUrl', 'isolatedTestBaseUrl', 'testTarget', 'allowWriteTests', 'databaseIsolatedConfirmed', 'autoLogin']) requireVariable(key);
  assert.equal(vars.allowWriteTests, 'false');
  assert.equal(vars.databaseIsolatedConfirmed, 'false');
  assert.equal(vars.testTarget, 'unverified');
  assert.equal(vars.isolatedTestBaseUrl, '');
  assert.equal(vars.autoLogin, 'true');
  assert.ok(Array.isArray(profiles) && profiles.length > 0);
  const tokenProfiles = new Map();
  for (const profile of profiles) {
    assert.ok(Array.isArray(profile.tokens) && profile.tokens.length > 0);
    for (const key of [profile.email, profile.password, ...profile.tokens, profile.tokens[0] + 'AuthContext', profile.tokens[0] + 'ExpiresAt']) requireVariable(key);
    for (const key of profile.tokens) {
      assert.equal(tokenProfiles.has(key), false, `Token ${key} must identify exactly one auth profile`);
      tokenProfiles.set(key, profile);
    }
    if (['admin', 'outsideScope'].includes(profile.id)) assert.equal(profile.defaultCredentials, undefined, 'Negative profiles must not borrow default credentials');
  }
  requireVariable('refreshToken');
  for (const key of Object.keys(vars).filter((k) => /token|password|email/i.test(k))) {
    assert.equal(vars[key], '', `Credential/cache variable ${key} must be empty`);
    assert.equal(variables.get(key).type, 'secret', `Credential/cache variable ${key} must use secret type`);
  }
  assert.equal(pm.auth.type, 'bearer');
  assert.equal(pm.auth.bearer.find((entry) => entry.key === 'token').value, '{{accessToken}}');
  for (const match of JSON.stringify(pm).matchAll(/\{\{(\w+)\}\}/g)) requireVariable(match[1]);
  const guard = pm.event.find((event) => event.listen === 'prerequest').script.exec.join('\n');
  new Script(guard);
  for (const event of pm.event) new Script(event.script.exec.join('\n'));
  const allItems = pm.item.flatMap((folder) => folder.item);
  assert.ok(allItems.length >= 18);
  for (const item of allItems) {
    for (const ev of item.event ?? []) new Script(ev.script.exec.join('\n'), { filename: item.name });
    if (item.request.auth?.type === 'bearer') {
      const token = item.request.auth.bearer.find((entry) => entry.key === 'token').value;
      const match = token.match(/^\{\{(\w+)\}\}$/);
      if (match) assert.ok(tokenProfiles.has(match[1]), `Unknown auth profile for ${item.name}`);
      else assert.equal(token, 'invalid.jwt.signature', 'Only the intentional invalid-token case may use a literal');
    }
  }
  // Exercise the current shared script, including its local variable API, before any login/network call.
  const writeItems = allItems.filter((item) => ['POST', 'PATCH', 'DELETE'].includes(item.request.method));
  assert.ok(writeItems.length >= 4);
  const confirmed = { allowWriteTests: 'true', databaseIsolatedConfirmed: 'true', testTarget: 'isolated-test', isolatedTestBaseUrl: vars.baseUrl };
  const blockedCases = [
    { name: 'defaults', overrides: {} },
    ...['allowWriteTests', 'databaseIsolatedConfirmed', 'testTarget', 'isolatedTestBaseUrl'].map((key) => ({ name: `missing ${key}`, overrides: { ...confirmed, [key]: undefined } })),
    { name: 'writes disabled', overrides: { ...confirmed, allowWriteTests: 'false' } },
    { name: 'database unconfirmed', overrides: { ...confirmed, databaseIsolatedConfirmed: 'false' } },
    { name: 'target unverified', overrides: { ...confirmed, testTarget: 'unverified' } },
    { name: 'different origin', overrides: { ...confirmed, isolatedTestBaseUrl: 'http://localhost:3005' } },
    { name: 'shared host', overrides: { ...confirmed, baseUrl: 'https://shared.example.invalid', isolatedTestBaseUrl: 'https://shared.example.invalid' } },
  ];
  for (const item of writeItems) {
    for (const scenario of [...blockedCases, { name: 'confirmed local target', overrides: confirmed, allowed: true }]) {
      const skipped = new Error('SKIPPED');
      const store = new Map(Object.entries({ ...vars, autoLogin: 'false', ...scenario.overrides }));
      for (const key of tokenProfiles.keys()) store.set(key, 'offline.test.signature');
      for (const match of item.request.url.raw.matchAll(/\{\{(\w+)\}\}/g)) {
        if (match[1] !== 'baseUrl') store.set(match[1], '101');
      }
      const local = new Map();
      const warnings = [];
      const ctx = {
        pm: {
          environment: { get: (k) => store.get(k), set: (k, v) => store.set(k, v), unset: (k) => store.delete(k) },
          variables: { get: (k) => local.has(k) ? local.get(k) : store.get(k), set: (k, v) => local.set(k, v), unset: (k) => local.delete(k), replaceIn: () => 'offline-run' },
          request: { method: item.request.method, auth: item.request.auth, url: { toString: () => item.request.url.raw } },
          execution: { skipRequest() { throw skipped; } },
          sendRequest() { assert.fail('Write-guard verification must not send a login/network request'); },
        },
        console: { warn(message) { warnings.push(message); } },
        URL,
      };
      const label = `${item.name}: ${scenario.name}`;
      if (scenario.allowed) {
        assert.doesNotThrow(() => runInNewContext(guard, ctx), label);
        assert.equal(warnings.length, 0, label);
      } else {
        assert.throws(() => runInNewContext(guard, ctx), (err) => err === skipped, label);
        assert.equal(warnings.length, 1, label);
        assert.match(warnings[0], /Thao tác ghi chỉ chạy/, `${label} must stop at the write gate, not at an unrelated missing-variable/auth check`);
      }
    }
  }
});

test('G1GO72-18: validateProvision enforces contract ceilings for all 5 roles and ASSET_MANAGER alias', () => {
  const base = { authUserId: '00000000-0000-4000-8000-000000000042', roleName: 'Role' };
  // NVQLTS + alias ASSET_MANAGER allowed eligible-for-allocation / allocation create
  validateProvision({ ...base, roleCode: 'NVQLTS', grants: [{ permission: 'asset.allocation.create', scope: 'DEPARTMENT', departmentId: '10' }] });
  validateProvision({ ...base, roleCode: 'ASSET_MANAGER', grants: [{ permission: 'asset.create', scope: 'ALL' }] });
  // NVKT / NQL allowed read + receive, rejected on create
  validateProvision({ ...base, roleCode: 'NVKT', grants: [{ permission: 'asset.read', scope: 'DEPARTMENT_TREE', departmentId: '10' }, { permission: 'asset.handover.receive', scope: 'SELF' }] });
  validateProvision({ ...base, roleCode: 'NQL', grants: [{ permission: 'asset.allocation.read', scope: 'DEPARTMENT', departmentId: '10' }] });
  assert.throws(() => validateProvision({ ...base, roleCode: 'NVKT', grants: [{ permission: 'asset.allocation.create', scope: 'ALL' }] }));
  assert.throws(() => validateProvision({ ...base, roleCode: 'NQL', grants: [{ permission: 'asset.create', scope: 'ALL' }] }));
  // NPT allowed SELF + catalog read ALL, rejected on DEPARTMENT/ALL asset.read
  validateProvision({ ...base, roleCode: 'NPT', grants: [{ permission: 'asset.read', scope: 'SELF' }, { permission: 'category.read', scope: 'ALL' }] });
  assert.throws(() => validateProvision({ ...base, roleCode: 'NPT', grants: [{ permission: 'asset.read', scope: 'DEPARTMENT', departmentId: '10' }] }));
});
