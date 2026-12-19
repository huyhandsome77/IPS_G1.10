import './register.mjs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateProvision } from '../../scripts/security-provision.mjs';
import { analyzeAuthorizationInventory } from '../../scripts/authorization-inventory.mjs';

const require = createRequire(import.meta.url);
const { NextRequest } = require('next/server');
const { fixture } = require('./fixture.cjs');
const { matches } = require('./where.cjs');
const {
  PERMISSIONS,
  isRoleGrantAllowed,
  loadScopes,
  loadEffectivePermissionCatalog,
  compileScopes,
  isTransactionCoveredByFullScope,
} = require('../../src/lib/security/grants.ts');
const { databaseGrantSource } = require('../../src/lib/security/database-grants.ts');
const { MOVEMENT_CONTRACT, MOVEMENT_ENABLED_PERMISSIONS, MOVEMENT_RESERVED_PERMISSIONS } = require('../../src/lib/security/movement-contract.ts');
const { RbacAllocationPolicy } = require('../../src/modules/asset-allocation/allocation.policy.ts');
const { AllocationService } = require('../../src/modules/asset-allocation/allocation.service.ts');
const { AllocationQuerySchema, EligibleQuerySchema } = require('../../src/modules/asset-allocation/allocation.schema.ts');
const { mapTransaction } = require('../../src/modules/asset-allocation/allocation.mapper.ts');
const { AuthService } = require('../../src/modules/auth/auth.service.ts');

const grant = (roleCode, permission, scope, target = {}) => ({
  roleCode,
  permission,
  scope,
  ...target,
});

function buildLocationFixture(grantsByActor) {
  const f = fixture();
  f.state.departments = [
    { id: 10n, parentId: null, isActive: true },
    { id: 20n, parentId: null, isActive: true },
  ];
  f.state.locations = [
    { id: 100n, parentId: null, departmentId: null, locationType: 'AREA', isActive: true },       // Campus Root
    { id: 101n, parentId: 100n, departmentId: null, locationType: 'WAREHOUSE', isActive: true },  // Warehouse 1 (dept=null)
    { id: 102n, parentId: 101n, departmentId: null, locationType: 'AREA', isActive: true },       // Warehouse 1 Shelf A
    { id: 103n, parentId: 100n, departmentId: 10n, locationType: 'ROOM', isActive: true },        // Room A (Dept A)
    { id: 104n, parentId: 100n, departmentId: null, locationType: 'WAREHOUSE', isActive: false }, // Inactive Warehouse
    { id: 105n, parentId: 104n, departmentId: null, locationType: 'AREA', isActive: true },       // Child of Inactive WH
    { id: 200n, parentId: null, departmentId: null, locationType: 'WAREHOUSE', isActive: true },  // Warehouse 2 (outside Campus)
    { id: 201n, parentId: 200n, departmentId: 20n, locationType: 'ROOM', isActive: true },        // Room B (Dept B)
  ];
  f.state.users = [
    { id: 10n, isActive: true, departmentId: 10n }, // NVQLTS
    { id: 15n, isActive: true, departmentId: 10n }, // NPT / expectedReceiver
    { id: 20n, isActive: true, departmentId: 20n }, // NVKT
    { id: 25n, isActive: true, departmentId: 10n }, // NQL
    { id: 30n, isActive: true, departmentId: 10n }, // Pure ADMIN
    { id: 35n, isActive: true, departmentId: 10n }, // Dual ADMIN + NVQLTS(WH1)
  ];
  const source = {
    load: async (_db, actorId, permission) => (grantsByActor(actorId) ?? []).filter((g) => g.permission === permission),
    loadAll: async (_db, actorId, permissions) => {
      const allowed = new Set(permissions);
      return (grantsByActor(actorId) ?? []).filter((g) => allowed.has(g.permission));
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

// 1. Contract ceilings & role limits for LOCATION / LOCATION_TREE
test('LOC-01: Contract allows LOCATION/LOCATION_TREE for NVQLTS/NVKT/NQL within ceiling; denies NPT, ADMIN, represent, and reserved FR-03', () => {
  for (const scope of ['LOCATION', 'LOCATION_TREE']) {
    assert.equal(isRoleGrantAllowed('NVQLTS', 'asset.read', scope), true);
    assert.equal(isRoleGrantAllowed('ASSET_MANAGER', 'asset.allocation.create', scope), true);
    assert.equal(isRoleGrantAllowed('NVKT', 'asset.read', scope), true);
    assert.equal(isRoleGrantAllowed('NQL', 'asset.handover.read', scope), true);

    // Never widen NPT beyond SELF
    assert.equal(isRoleGrantAllowed('NPT', 'asset.read', scope), false);
    assert.equal(isRoleGrantAllowed('NPT', 'asset.allocation.read', scope), false);
    assert.equal(isRoleGrantAllowed('NPT', 'asset.handover.receive', scope), false);

    // Never grant ADMIN any business permission
    for (const perm of PERMISSIONS) {
      assert.equal(isRoleGrantAllowed('ADMIN', perm, scope), false);
    }

    // Never widen global/department-only permissions
    assert.equal(isRoleGrantAllowed('NVQLTS', 'asset.create', scope), false);
    assert.equal(isRoleGrantAllowed('NVQLTS', 'category.read', scope), false);
    assert.equal(isRoleGrantAllowed('NVQLTS', 'model.read', scope), false);
    assert.equal(isRoleGrantAllowed('NVQLTS', 'asset.allocation.represent', scope), false);
  }
  // 15 implemented FR-03 permissions are ENABLED with LOCATION/LOCATION_TREE; asset.retirement.create stays RESERVED_NOT_ENABLED
  assert.equal(MOVEMENT_CONTRACT.status, 'PARTIALLY_ENABLED');
  assert.equal(MOVEMENT_ENABLED_PERMISSIONS.length, 15);
  assert.deepEqual([...MOVEMENT_RESERVED_PERMISSIONS], ['asset.retirement.create']);
  assert.ok(MOVEMENT_CONTRACT.permissions['asset.relocation.create'].allowedScopesByRole.NVQLTS.includes('LOCATION'));
  assert.ok(MOVEMENT_CONTRACT.permissions['asset.recovery.create'].allowedScopesByRole.NVQLTS.includes('LOCATION_TREE'));
  assert.deepEqual([...MOVEMENT_CONTRACT.permissions['asset.transfer.read'].allowedScopesByRole.NPT], ['SELF']);
});

// 2. Valid LOCATION vs out-of-scope LOCATION + warehouse departmentId NULL + IN_STOCK
test('LOC-02: LOCATION allows warehouse IN_STOCK asset (departmentId=null) in scope and denies out-of-scope or locationId=null', async () => {
  const f = buildLocationFixture(() => [
    grant('NVQLTS', 'asset.read', 'LOCATION', { locationId: 101n }),
    grant('NVQLTS', 'asset.allocation.create', 'LOCATION', { locationId: 101n }),
  ]);
  const readAccess = await f.policy.authorize(f.db, 10n, 'asset.read');
  // In-scope warehouse asset (departmentId=null, IN_STOCK) -> ALLOWED
  assert.equal(matches({ id: 1n, departmentId: null, locationId: 101n, custodianId: null, lifecycleStatus: 'IN_STOCK' }, readAccess.assets), true);
  // Out-of-scope warehouse -> DENIED
  assert.equal(matches({ id: 2n, departmentId: null, locationId: 200n, custodianId: null, lifecycleStatus: 'IN_STOCK' }, readAccess.assets), false);
  // NULL locationId & NULL departmentId -> DENIED (NULL is never wildcard)
  assert.equal(matches({ id: 3n, departmentId: null, locationId: null, custodianId: null, lifecycleStatus: 'IN_STOCK' }, readAccess.assets), false);

  // Eligible-for-allocation lists ONLY in-scope WH1 IN_STOCK asset (no ALL required, zero total count leak!)
  f.state.asset = { ...f.state.asset, id: 101n, assetCode: 'WH1-A', departmentId: null, locationId: 101n, custodianId: null, lifecycleStatus: 'IN_STOCK' };
  f.state.extraAssets = [
    { ...f.state.asset, id: 102n, assetCode: 'WH2-B', departmentId: null, locationId: 200n, custodianId: null, lifecycleStatus: 'IN_STOCK' },
  ];
  const eligible = await f.service.eligible(10n, EligibleQuerySchema.parse({}));
  assert.equal(eligible.pagination.total, 1);
  assert.deepEqual(eligible.data.map((a) => a.id), ['101']);

  // Probing out-of-scope locationId via filter returns total=0
  const probed = await f.service.eligible(10n, EligibleQuerySchema.parse({ locationId: '200' }));
  assert.equal(probed.pagination.total, 0);
  assert.deepEqual(probed.data, []);
});

// 3. LOCATION_TREE expansion, inactive child exclusion, inactive root & cycle fail-closed
test('LOC-03: LOCATION_TREE expands active descendants, skips inactive subtree, and fails closed on cycles or inactive root', async () => {
  const f = buildLocationFixture(() => [grant('NVQLTS', 'asset.read', 'LOCATION_TREE', { locationId: 100n })]);
  const scope = await loadScopes(f.db, f.source, 10n, 'asset.read');
  assert.deepEqual(new Set(scope.locations), new Set([100n, 101n, 102n, 103n]));
  assert.ok(!scope.locations.includes(104n), 'Inactive warehouse must be excluded');
  assert.ok(!scope.locations.includes(105n), 'Child of inactive warehouse must be excluded');
  assert.ok(!scope.locations.includes(200n), 'Sibling root outside tree must be excluded');

  // Inactive root location fails closed
  const inactiveRootF = buildLocationFixture(() => [grant('NVQLTS', 'asset.read', 'LOCATION_TREE', { locationId: 104n })]);
  await assert.rejects(loadScopes(inactiveRootF.db, inactiveRootF.source, 10n, 'asset.read'), { statusCode: 403, code: 'INVALID_SECURITY_GRANT' });

  // Multi-hop location cycle fails closed
  f.state.locations[0].parentId = 102n; // 100 -> 101 -> 102 -> 100
  await assert.rejects(loadScopes(f.db, f.source, 10n, 'asset.read'), { statusCode: 403, code: 'INVALID_SECURITY_GRANT' });
});

// 4. Source-only vs dest-only vs both source+dest (including multi-item & 0-item tickets)
test('LOC-04: Source-only or destination-only denies FULL; covering both source & destination allows FULL; multi-item & 0-item safe', async () => {
  const itemWh1ToRoomA = { fromDepartmentId: null, toDepartmentId: 10n, fromLocationId: 101n, toLocationId: 103n, fromCustodianId: null, toCustodianId: 15n };
  const itemWh2ToRoomA = { fromDepartmentId: null, toDepartmentId: 10n, fromLocationId: 200n, toLocationId: 103n, fromCustodianId: null, toCustodianId: 15n };
  const itemRoomAToWh1 = { fromDepartmentId: 10n, toDepartmentId: null, fromLocationId: 103n, toLocationId: 101n, fromCustodianId: 15n, toCustodianId: null };

  // Source only (LOCATION WH1): lacks destination RoomA/DeptA -> NOT FULL
  assert.equal(isTransactionCoveredByFullScope(10n, { all: false, self: false, departments: [], locations: [101n] }, [itemWh1ToRoomA]), false);
  // Destination only (LOCATION RoomA or DEPARTMENT DeptA): lacks source WH1 -> NOT FULL
  assert.equal(isTransactionCoveredByFullScope(10n, { all: false, self: false, departments: [10n], locations: [] }, [itemWh1ToRoomA]), false);
  assert.equal(isTransactionCoveredByFullScope(10n, { all: false, self: false, departments: [], locations: [103n] }, [itemWh1ToRoomA]), false);

  // Both covered via LOCATION(WH1) + DEPARTMENT(DeptA) -> FULL (without ALL!)
  assert.equal(isTransactionCoveredByFullScope(10n, { all: false, self: false, departments: [10n], locations: [101n] }, [itemWh1ToRoomA]), true);
  // Recovery DeptA/RoomA -> Warehouse WH1 (dept=null) covered by DEPARTMENT(DeptA) + LOCATION(WH1) -> FULL
  assert.equal(isTransactionCoveredByFullScope(10n, { all: false, self: false, departments: [10n], locations: [101n] }, [itemRoomAToWh1]), true);
  // Both covered via LOCATION(WH1) + LOCATION(RoomA) -> FULL
  assert.equal(isTransactionCoveredByFullScope(10n, { all: false, self: false, departments: [], locations: [101n, 103n] }, [itemWh1ToRoomA]), true);

  // Multi-item ticket: item1 covered, item2 from WH2 NOT covered -> NOT FULL!
  assert.equal(
    isTransactionCoveredByFullScope(10n, { all: false, self: false, departments: [10n], locations: [101n] }, [itemWh1ToRoomA, itemWh2ToRoomA]),
    false
  );
  // Empty items array -> NOT FULL (no vacuous truth!)
  assert.equal(isTransactionCoveredByFullScope(10n, { all: false, self: false, departments: [10n], locations: [101n] }, []), false);

  // Also verify compiled Prisma where-clause matches the exact same semantics
  const compiled = compileScopes(10n, { all: false, self: false, departments: [], locations: [101n, 103n] });
  assert.equal(matches({ items: [itemWh1ToRoomA] }, compiled.fullTransactions), true);
  assert.equal(matches({ items: [itemWh1ToRoomA, itemWh2ToRoomA] }, compiled.fullTransactions), false);
  assert.equal(matches({ items: [] }, compiled.fullTransactions), false);
  assert.equal(matches({ items: [{ ...itemWh1ToRoomA, fromLocationId: null }] }, compiled.fullTransactions), false);
});

// 5. Multi-role & permission-specific isolation & ADMIN denied
test('LOC-05: Multi-role strips ADMIN stale grants, isolates per-permission scopes, and exposes locationId cleanly in /api/auth/me', async () => {
  const f = buildLocationFixture((actorId) => {
    if (actorId === 30n) {
      return [
        grant('ADMIN', 'asset.read', 'LOCATION', { locationId: 101n }),
        grant('ADMIN', 'asset.read', 'ALL'),
      ];
    }
    if (actorId === 35n) {
      return [
        grant('ADMIN', 'asset.read', 'ALL'),
        grant('NVQLTS', 'asset.read', 'LOCATION', { locationId: 101n }),
        grant('NVQLTS', 'asset.read', 'LOCATION', { locationId: 104n }), // inactive location skipped in /me
        grant('NVQLTS', 'asset.allocation.create', 'LOCATION', { locationId: 200n }),
      ];
    }
    return [];
  });

  // Pure ADMIN denied everywhere
  await assert.rejects(f.policy.authorize(f.db, 30n, 'asset.read'), { statusCode: 403, code: 'FORBIDDEN' });
  const adminMe = await new AuthService(f.db, async () => 30n, undefined, f.source).me(
    new NextRequest('http://localhost/api/auth/me', { headers: { authorization: 'Bearer a.b.c' } })
  );
  assert.deepEqual(adminMe.permissions, []);

  // Dual ADMIN(ALL) + NVQLTS(LOCATION 101 read, LOCATION 200 create):
  // - /me omits ADMIN ALL and skips inactive location 104
  const catalog = await loadEffectivePermissionCatalog(f.db, f.source, 35n, ['asset.read', 'asset.allocation.create']);
  assert.deepEqual(catalog, [
    { permission: 'asset.read', scopes: [{ type: 'LOCATION', departmentId: null, locationId: '101' }] },
    { permission: 'asset.allocation.create', scopes: [{ type: 'LOCATION', departmentId: null, locationId: '200' }] },
  ]);

  // - Permission-specific isolation: create(WH2) does NOT widen read(WH1)
  const isolatedF = buildLocationFixture(() => [
    grant('NVQLTS', 'asset.read', 'LOCATION', { locationId: 101n }),
    grant('NVQLTS', 'asset.allocation.create', 'LOCATION', { locationId: 200n }),
  ]);
  const readA = await isolatedF.policy.authorize(isolatedF.db, 10n, 'asset.read');
  const createA = await isolatedF.policy.authorize(isolatedF.db, 10n, 'asset.allocation.create');
  assert.equal(matches({ locationId: 101n, departmentId: null }, readA.assets), true);
  assert.equal(matches({ locationId: 200n, departmentId: null }, readA.assets), false);
  assert.equal(matches({ locationId: 200n, departmentId: null }, createA.assets), true);
  assert.equal(matches({ locationId: 101n, departmentId: null }, createA.assets), false);
});

// 6. PERSONAL via expectedReceiverId (redacts nested asset, never grants asset.read, anti-inference ?departmentId)
test('LOC-06: expectedReceiverId grants PERSONAL ticket visibility with strict redaction and NEVER grants asset.read', async () => {
  const f = buildLocationFixture(() => [
    grant('NPT', 'asset.handover.read', 'SELF'),
    grant('NPT', 'asset.read', 'SELF'),
  ]);
  // Ticket where NPT (15n) is expectedReceiverId (e.g. transfer/recovery) but toCustodianId is null (recovery) and asset is WH1 (custodianId=null)
  f.state.asset = { ...f.state.asset, id: 101n, departmentId: null, locationId: 101n, custodianId: null };
  f.state.header = {
    ...f.state.header,
    id: 501n,
    status: 'PENDING',
    reason: 'Internal confidential reason',
    handoverBy: 10n,
    expectedReceiverId: 15n,
  };
  f.state.item = {
    ...f.state.item,
    fromDepartmentId: 10n,
    fromLocationId: 103n,
    fromCustodianId: 10n,
    toDepartmentId: null,
    toLocationId: 101n,
    toCustodianId: null,
    note: 'Secret item note',
  };
  linkTicketToAsset(f.state.asset, f.state.header, f.state.item);

  // 1. expectedReceiverId matches PERSONAL transaction predicate
  const handoverAccess = await f.policy.authorize(f.db, 15n, 'asset.handover.read');
  assert.equal(matches(f.hydrate(), handoverAccess.personalTransactions), true);
  assert.equal(matches(f.hydrate(), handoverAccess.fullTransactions), false);

  // 2. expectedReceiverId does NOT grant asset.read on the underlying warehouse asset!
  const assetReadAccess = await f.policy.authorize(f.db, 15n, 'asset.read');
  assert.equal(matches(f.state.asset, assetReadAccess.assets), false);

  // 3. PERSONAL view redacts nested asset, reason, item note, department, source
  const mapped = mapTransaction(f.hydrate(), { visibility: 'PERSONAL', actorId: 15n });
  assert.equal(mapped.visibility, 'PERSONAL');
  assert.equal(mapped.asset, null);
  assert.equal(mapped.reason, null);
  assert.equal(mapped.from.locationId, null);
  assert.equal(mapped.from.departmentId, null);
  assert.equal(mapped.to.departmentId, null);
  assert.equal(mapped.designatedRecipient.id, '15');
  assert.equal(mapped.items[0].asset, null);
  assert.equal(mapped.items[0].note, null);

  // 4. Anti-inference: ?departmentId filter on PERSONAL handover list returns total=0
  const probed = await f.service.list(15n, AllocationQuerySchema.parse({ departmentId: '10' }), true);
  assert.equal(probed.pagination.total, 0);
  assert.deepEqual(probed.data, []);
});

// 7. Malformed grants: invalid locationId, simultaneous departmentId+locationId, duplicate grants, provisioning & inventory
test('LOC-07: Rejects invalid locationId, combined departmentId+locationId, duplicate grants across runtime, provisioning & inventory', async () => {
  const f = buildLocationFixture(() => []);

  // Runtime structural validation rejects malformed grants
  const invalidGrants = [
    grant('NVQLTS', 'asset.read', 'LOCATION'), // missing locationId
    grant('NVQLTS', 'asset.read', 'LOCATION', { locationId: 0n }), // non-positive
    grant('NVQLTS', 'asset.read', 'LOCATION', { locationId: -5n }), // negative
    grant('NVQLTS', 'asset.read', 'LOCATION', { departmentId: 10n, locationId: 101n }), // combined!
    grant('NVQLTS', 'asset.read', 'DEPARTMENT', { departmentId: 10n, locationId: 101n }), // combined!
    grant('NVQLTS', 'asset.read', 'ALL', { locationId: 101n }), // ALL with locationId
    grant('NVQLTS', 'asset.read', 'SELF', { locationId: 101n }), // SELF with locationId
    grant('NVQLTS', 'asset.read', 'LOCATION', { locationId: 9999n }), // nonexistent location
    grant('NVQLTS', 'asset.read', 'LOCATION', { locationId: 104n }), // inactive location
  ];
  for (const bad of invalidGrants) {
    await assert.rejects(
      loadScopes(f.db, { load: async () => [bad] }, 10n, 'asset.read'),
      { statusCode: 403, code: 'INVALID_SECURITY_GRANT' }
    );
  }

  // databaseGrantSource maps location_id properly and omits it when null
  const tx = {
    $queryRaw: async () => [
      { roleCode: 'NVQLTS', scope: 'LOCATION', departmentId: null, locationId: 101n },
      { roleCode: 'ADMIN', scope: 'LOCATION', departmentId: null, locationId: 101n }, // stripped at role edge!
    ],
  };
  assert.deepEqual(await databaseGrantSource.load(tx, 10n, 'asset.read'), [
    { permission: 'asset.read', scope: 'LOCATION', roleCode: 'NVQLTS', locationId: 101n },
  ]);

  // Provisioning validator accepts valid LOCATION/LOCATION_TREE and rejects malformed/duplicate/NPT/ADMIN
  const base = { authUserId: '00000000-0000-4000-8000-000000000010', roleCode: 'NVQLTS', roleName: 'QLTS' };
  validateProvision({ ...base, grants: [{ permission: 'asset.read', scope: 'LOCATION', locationId: '101' }, { permission: 'asset.read', scope: 'LOCATION_TREE', locationId: '100' }] });
  for (const badGrants of [
    [{ permission: 'asset.read', scope: 'LOCATION' }],
    [{ permission: 'asset.read', scope: 'LOCATION', departmentId: '10', locationId: '101' }],
    [{ permission: 'asset.read', scope: 'DEPARTMENT', departmentId: '10', locationId: '101' }],
    [{ permission: 'asset.read', scope: 'ALL', locationId: '101' }],
    [{ permission: 'asset.read', scope: 'LOCATION', locationId: '0' }],
    [{ permission: 'asset.read', scope: 'LOCATION', locationId: '101' }, { permission: 'asset.read', scope: 'LOCATION', locationId: '101' }], // duplicate
    [{ permission: 'asset.allocation.represent', scope: 'LOCATION', locationId: '101' }], // exceeds represent ceiling
  ]) {
    assert.throws(() => validateProvision({ ...base, grants: badGrants }));
  }
  assert.throws(() => validateProvision({ ...base, roleCode: 'NPT', grants: [{ permission: 'asset.read', scope: 'LOCATION', locationId: '101' }] }));

  // Read-only authorization inventory flags inactive location and combined departmentId+locationId
  const inv = analyzeAuthorizationInventory({
    roles: [{ id: 1n, roleCode: 'NVQLTS', roleName: 'QLTS', isActive: true }],
    permissions: [{ id: 1n, permissionCode: 'asset.read', isActive: true }],
    grants: [
      { grantId: 1n, userId: 10n, userIsActive: true, roleCode: 'NVQLTS', roleIsActive: true, permissionCode: 'asset.read', permissionIsActive: true, userRoleIsActive: true, userRoleRevokedAt: null, userRoleExpiresAt: null, rolePermissionIsActive: true, rolePermissionRevokedAt: null, rolePermissionExpiresAt: null, scopeType: 'LOCATION', departmentId: null, departmentIsActive: null, locationId: 101n, locationIsActive: true, grantIsActive: true, grantRevokedAt: null, grantExpiresAt: null },
      { grantId: 2n, userId: 10n, userIsActive: true, roleCode: 'NVQLTS', roleIsActive: true, permissionCode: 'asset.read', permissionIsActive: true, userRoleIsActive: true, userRoleRevokedAt: null, userRoleExpiresAt: null, rolePermissionIsActive: true, rolePermissionRevokedAt: null, rolePermissionExpiresAt: null, scopeType: 'LOCATION', departmentId: null, departmentIsActive: null, locationId: 104n, locationIsActive: false, grantIsActive: true, grantRevokedAt: null, grantExpiresAt: null },
      { grantId: 3n, userId: 10n, userIsActive: true, roleCode: 'NVQLTS', roleIsActive: true, permissionCode: 'asset.read', permissionIsActive: true, userRoleIsActive: true, userRoleRevokedAt: null, userRoleExpiresAt: null, rolePermissionIsActive: true, rolePermissionRevokedAt: null, rolePermissionExpiresAt: null, scopeType: 'LOCATION', departmentId: 10n, departmentIsActive: true, locationId: 101n, locationIsActive: true, grantIsActive: true, grantRevokedAt: null, grantExpiresAt: null },
    ],
  });
  assert.equal(inv.grantsByRole.NVQLTS.effectiveGrants, 1);
  assert.ok(inv.findings.some((x) => x.code === 'STALE_GRANT' && x.reasons.includes('inactive_scope_location')));
  assert.ok(inv.findings.some((x) => x.code === 'MALFORMED_SCOPE_GRANT'));
});
