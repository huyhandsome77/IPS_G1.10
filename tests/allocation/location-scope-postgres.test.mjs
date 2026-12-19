import './register.mjs';
import { regressionRuntime } from '../notifications/legacy-regression-runtime.mjs';
import { createRequire } from 'node:module';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { provision } from '../../scripts/security-provision.mjs';
import { collectDatabaseInventory } from '../../scripts/authorization-inventory.mjs';

const require = createRequire(import.meta.url);
const { databaseGrantSource } = require('../../src/lib/security/database-grants.ts');
const { loadEffectivePermissionCatalog, ENABLED_RUNTIME_PERMISSIONS } = require('../../src/lib/security/grants.ts');
const { RbacAllocationPolicy } = require('../../src/modules/asset-allocation/allocation.policy.ts');
const { AllocationService } = require('../../src/modules/asset-allocation/allocation.service.ts');
const { AllocationQuerySchema, EligibleQuerySchema, CreateAllocationSchema } = require('../../src/modules/asset-allocation/allocation.schema.ts');
const { AssetService } = require('../../src/modules/assets/asset.service.ts');
const { AssetRepository } = require('../../src/modules/assets/asset.repository.ts');
const { requireAssetReadAuthorization } = require('../../src/modules/assets/asset-write-authorization.ts');

const url = process.env.SECURITY_TEST_DATABASE_URL || process.env.SPRINT3_TEST_DATABASE_URL;
const allowed =
  (process.env.SECURITY_ALLOW_DB_WRITES === 'true' || process.env.SPRINT3_ALLOW_DB_WRITES === 'isolated-local-test') &&
  Boolean(url);
const skip = allowed ? false : 'Requires explicitly approved isolated local PostgreSQL 17 test database';

let db;
let businessDb;
let policy;
let allocationSvc;
let assetSvc;
const marker = `LOCPG-${randomUUID().slice(0, 8)}`;

let deptA, deptB;
let locCampus, locWh1, locWh1Shelf, locRoomA, locInactiveWh, locInactiveChild, locWh2, locRoomB;
let category, model;
let uWh1Only, uCampusTree, uRoomAOnly, uWh1AndDeptA, uDualAdminWh1, uPermIso, uExpReceiver, uExpiredRevoked, uAdminStale;
let assetWh1, assetWh1Shelf, assetWh2, assetWh2Free, assetNullLoc, assetRoomA, assetInactiveChild;
let txWh1ToRoomA, txMultiItem, txExpectedRecv;
const roles = {};
const perms = {};

async function grantEdge(userId, roleCode, permCode, scopeType, { departmentId = null, locationId = null, ...extra } = {}) {
  const role = roles[roleCode];
  const perm = perms[permCode];
  const ur =
    (await db.userRole.findFirst({ where: { userId, roleId: role.id, revokedAt: null } })) ??
    (await db.userRole.create({ data: { userId, roleId: role.id } }));
  const rp =
    (await db.rolePermission.findFirst({ where: { roleId: role.id, permissionId: perm.id, revokedAt: null } })) ??
    (await db.rolePermission.create({ data: { roleId: role.id, permissionId: perm.id } }));
  const existing = await db.permissionScopeGrant.findFirst({
    where: { userRoleId: ur.id, rolePermissionId: rp.id, scopeType, departmentId, locationId, revokedAt: null },
  });
  if (existing) return existing;
  return db.permissionScopeGrant.create({
    data: { userRoleId: ur.id, rolePermissionId: rp.id, roleId: role.id, scopeType, departmentId, locationId, ...extra },
  });
}

before(async () => {
  if (!allowed) return;
  const parsed = new URL(url);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname), 'Isolated localhost DB required');
  db = new PrismaClient({ datasourceUrl: url, log: [] });
  businessDb = await regressionRuntime(db, url) ?? db;
  policy = new RbacAllocationPolicy(databaseGrantSource);
  allocationSvc = new AllocationService(businessDb, policy);
  assetSvc = new AssetService(new AssetRepository(businessDb));

  for (const [roleCode, roleName] of [
    ['NVQLTS', 'Nhan vien quan ly tai san'],
    ['NVKT', 'Nhan vien ky thuat'],
    ['NPT', 'Nguoi phu trach'],
    ['NQL', 'Nguoi quan ly'],
    ['ADMIN', 'Quan tri vien'],
  ]) {
    roles[roleCode] = await db.role.upsert({ where: { roleCode }, update: { isActive: true }, create: { roleCode, roleName } });
  }
  for (const permissionCode of ENABLED_RUNTIME_PERMISSIONS) {
    perms[permissionCode] = await db.permission.upsert({
      where: { permissionCode },
      update: { isActive: true },
      create: { permissionCode, permissionName: permissionCode },
    });
  }

  deptA = await db.department.create({ data: { departmentCode: `${marker}-DA`, departmentName: `${marker} Dept A` } });
  deptB = await db.department.create({ data: { departmentCode: `${marker}-DB`, departmentName: `${marker} Dept B` } });

  locCampus = await db.location.create({ data: { locationCode: `${marker}-CAMP`, locationName: 'Campus Root', locationType: 'AREA' } });
  locWh1 = await db.location.create({ data: { locationCode: `${marker}-WH1`, locationName: 'Warehouse 1', locationType: 'WAREHOUSE', parentId: locCampus.id, departmentId: null } });
  locWh1Shelf = await db.location.create({ data: { locationCode: `${marker}-WH1S`, locationName: 'WH1 Shelf A', locationType: 'AREA', parentId: locWh1.id, departmentId: null } });
  locRoomA = await db.location.create({ data: { locationCode: `${marker}-RMA`, locationName: 'Room A', locationType: 'ROOM', parentId: locCampus.id, departmentId: deptA.id } });
  locInactiveWh = await db.location.create({ data: { locationCode: `${marker}-INAW`, locationName: 'Inactive WH', locationType: 'WAREHOUSE', parentId: locCampus.id, isActive: false } });
  locInactiveChild = await db.location.create({ data: { locationCode: `${marker}-INAC`, locationName: 'Inactive Child', locationType: 'AREA', parentId: locInactiveWh.id, isActive: true } });
  locWh2 = await db.location.create({ data: { locationCode: `${marker}-WH2`, locationName: 'Warehouse 2', locationType: 'WAREHOUSE', departmentId: null } });
  locRoomB = await db.location.create({ data: { locationCode: `${marker}-RMB`, locationName: 'Room B', locationType: 'ROOM', departmentId: deptB.id } });

  category = await db.assetCategory.create({ data: { categoryCode: `${marker}-CAT`, categoryName: 'Cat' } });
  model = await db.assetModel.create({ data: { categoryId: category.id, modelCode: `${marker}-MOD`, modelName: 'Model' } });

  const makeUser = (tag, departmentId = null) => db.user.create({
    data: { username: `${marker}-${tag}`.toLowerCase(), email: `${marker}-${tag}@example.invalid`.toLowerCase(), fullName: `${marker} ${tag}`, departmentId, isActive: true },
  });
  uWh1Only = await makeUser('wh1', null);
  uCampusTree = await makeUser('campus', deptA.id);
  uRoomAOnly = await makeUser('rooma', deptA.id);
  uWh1AndDeptA = await makeUser('wh1-da', deptA.id);
  uDualAdminWh1 = await makeUser('dual-adm-wh1', null);
  uPermIso = await makeUser('perm-iso', null);
  uExpReceiver = await makeUser('exp-recv', deptA.id);
  uExpiredRevoked = await makeUser('exp-rev', null);
  uAdminStale = await makeUser('admin-stale', null);

  // Assets (including warehouse departmentId=NULL, IN_STOCK, and locationId=NULL)
  const makeAsset = (code, extra) => db.asset.create({
    data: { assetCode: `${marker}-${code}`, assetName: `${marker} ${code}`, modelId: model.id, createdBy: uCampusTree.id, lifecycleStatus: 'IN_STOCK', conditionStatus: 'GOOD', ...extra },
  });
  assetWh1 = await makeAsset('WH1', { departmentId: null, locationId: locWh1.id, custodianId: null });
  assetWh1Shelf = await makeAsset('WH1S', { departmentId: null, locationId: locWh1Shelf.id, custodianId: null });
  assetWh2 = await makeAsset('WH2', { departmentId: null, locationId: locWh2.id, custodianId: null });
  assetWh2Free = await makeAsset('WH2F', { departmentId: null, locationId: locWh2.id, custodianId: null });
  assetNullLoc = await makeAsset('NULL', { departmentId: null, locationId: null, custodianId: null });
  assetRoomA = await makeAsset('RMA', { departmentId: deptA.id, locationId: locRoomA.id, custodianId: uExpReceiver.id, lifecycleStatus: 'IN_USE' });
  assetInactiveChild = await makeAsset('INAC', { departmentId: null, locationId: locInactiveChild.id, custodianId: null });

  // Grants
  for (const p of ['asset.read', 'asset.allocation.read', 'asset.allocation.create', 'asset.handover.read', 'asset.handover.create', 'asset.handover.deliver']) {
    await grantEdge(uWh1Only.id, 'NVQLTS', p, 'LOCATION', { locationId: locWh1.id });
    await grantEdge(uCampusTree.id, 'NVQLTS', p, 'LOCATION_TREE', { locationId: locCampus.id });
    await grantEdge(uWh1AndDeptA.id, 'NVQLTS', p, 'LOCATION', { locationId: locWh1.id });
    await grantEdge(uWh1AndDeptA.id, 'NVQLTS', p, 'DEPARTMENT', { departmentId: deptA.id });
  }
  await grantEdge(uRoomAOnly.id, 'NVQLTS', 'asset.read', 'LOCATION', { locationId: locRoomA.id });
  await grantEdge(uRoomAOnly.id, 'NVQLTS', 'asset.allocation.read', 'LOCATION', { locationId: locRoomA.id });

  // Dual ADMIN(ALL) + NVQLTS(LOCATION WH1)
  await grantEdge(uDualAdminWh1.id, 'ADMIN', 'asset.read', 'ALL');
  await grantEdge(uDualAdminWh1.id, 'NVQLTS', 'asset.read', 'LOCATION', { locationId: locWh1.id });
  await grantEdge(uDualAdminWh1.id, 'NVQLTS', 'asset.allocation.create', 'LOCATION', { locationId: locWh1.id });

  // Permission-specific isolation: asset.read on WH1, asset.allocation.create on WH2
  await grantEdge(uPermIso.id, 'NVQLTS', 'asset.read', 'LOCATION', { locationId: locWh1.id });
  await grantEdge(uPermIso.id, 'NVQLTS', 'asset.allocation.create', 'LOCATION', { locationId: locWh2.id });

  // Expected receiver (NPT, SELF only)
  await grantEdge(uExpReceiver.id, 'NPT', 'asset.read', 'SELF');
  await grantEdge(uExpReceiver.id, 'NPT', 'asset.allocation.read', 'SELF');
  await grantEdge(uExpReceiver.id, 'NPT', 'asset.handover.read', 'SELF');
  await grantEdge(uExpReceiver.id, 'NPT', 'asset.handover.receive', 'SELF');
  await grantEdge(uExpReceiver.id, 'NPT', 'asset.allocation.represent', 'DEPARTMENT', { departmentId: deptA.id });

  // Expired + Revoked location grants
  const past = new Date(Date.now() - 60_000);
  const older = new Date(past.getTime() - 60_000);
  await grantEdge(uExpiredRevoked.id, 'NVQLTS', 'asset.read', 'LOCATION', { locationId: locWh1.id, createdAt: older, expiresAt: past });
  await grantEdge(uExpiredRevoked.id, 'NVQLTS', 'asset.allocation.read', 'LOCATION', { locationId: locWh1.id, createdAt: older, revokedAt: past });

  // Pure ADMIN with stale LOCATION & LOCATION_TREE grants
  await grantEdge(uAdminStale.id, 'ADMIN', 'asset.read', 'LOCATION', { locationId: locWh1.id });
  await grantEdge(uAdminStale.id, 'ADMIN', 'asset.read', 'LOCATION_TREE', { locationId: locCampus.id });

  // Tickets:
  // 1. Single-item WH1 (dept=null) -> Room A (dept=A)
  txWh1ToRoomA = await db.assetTransaction.create({
    data: {
      transactionCode: `PB-${marker}-W1A`, transactionType: 'ALLOCATION', status: 'DRAFT',
      allocationType: 'DEPARTMENT', reason: 'Warehouse to Dept A', createdBy: uCampusTree.id,
      items: { create: { assetId: assetWh1.id, fromDepartmentId: null, fromLocationId: locWh1.id, fromCustodianId: null, toDepartmentId: deptA.id, toLocationId: locRoomA.id, toCustodianId: uExpReceiver.id } },
    },
  });
  // 2. Multi-item ticket: item1 WH1 -> Room A, item2 WH2 -> Room A (WH2 is outside Campus & WH1!)
  txMultiItem = await db.assetTransaction.create({
    data: {
      transactionCode: `PB-${marker}-MULTI`, transactionType: 'ALLOCATION', status: 'DRAFT',
      allocationType: 'DEPARTMENT', reason: 'Multi-warehouse batch', createdBy: uCampusTree.id,
      items: {
        create: [
          { assetId: assetWh1.id, fromDepartmentId: null, fromLocationId: locWh1.id, fromCustodianId: null, toDepartmentId: deptA.id, toLocationId: locRoomA.id, toCustodianId: uExpReceiver.id },
          { assetId: assetWh2.id, fromDepartmentId: null, fromLocationId: locWh2.id, fromCustodianId: null, toDepartmentId: deptA.id, toLocationId: locRoomA.id, toCustodianId: uExpReceiver.id },
        ],
      },
    },
  });
  // 3. Handover where uExpReceiver is linked ONLY via expectedReceiverId (not toCustodianId/handoverBy/receivedBy)
  txExpectedRecv = await db.assetTransaction.create({
    data: {
      transactionCode: `PB-${marker}-EXPRECV`, transactionType: 'ALLOCATION', status: 'PENDING',
      allocationType: 'INDIVIDUAL', reason: 'Secret expected receiver note', createdBy: uCampusTree.id,
      handoverBy: uCampusTree.id, expectedReceiverId: uExpReceiver.id, expectedHandoverAt: new Date(),
      items: {
        create: {
          assetId: assetWh2.id, fromDepartmentId: null, fromLocationId: locWh2.id, fromCustodianId: null,
          toDepartmentId: null, toLocationId: locRoomB.id, toCustodianId: null, note: 'Secret line note',
        },
      },
    },
  });
});

after(async () => {
  await db?.$disconnect();
  if (businessDb !== db) await businessDb?.$disconnect();
});

test('LOC-PG-01: LOCATION, LOCATION_TREE, warehouse departmentId=NULL, IN_STOCK, and NULL locationId fail-closed in real PG17', { skip }, async () => {
  // LOCATION(WH1) reads ONLY assetWh1 (excludes WH1Shelf, WH2, NULL-location, RoomA)
  const wh1Scope = await requireAssetReadAuthorization(uWh1Only.id, businessDb, policy);
  const wh1Rows = await db.asset.findMany({ where: { AND: [wh1Scope.assets, { assetCode: { startsWith: marker } }] }, select: { id: true } });
  assert.deepEqual(wh1Rows.map((r) => r.id), [assetWh1.id]);

  // Direct ID lookup on WH2 & NULL-location asset returns 404 ASSET_NOT_FOUND
  await assert.rejects(assetSvc.getAssetById(assetWh2.id.toString(), wh1Scope), { code: 'ASSET_NOT_FOUND' });
  await assert.rejects(assetSvc.getAssetById(assetNullLoc.id.toString(), wh1Scope), { code: 'ASSET_NOT_FOUND' });

  // LOCATION_TREE(Campus) expands active descendants (WH1, WH1Shelf, RoomA) and excludes inactive subtree (locInactiveChild) & WH2 & NULL
  const treeScope = await requireAssetReadAuthorization(uCampusTree.id, businessDb, policy);
  const treeRows = await db.asset.findMany({ where: { AND: [treeScope.assets, { assetCode: { startsWith: marker } }] }, select: { id: true } });
  assert.deepEqual(new Set(treeRows.map((r) => r.id)), new Set([assetWh1.id, assetWh1Shelf.id, assetRoomA.id]));
  assert.ok(!treeRows.some((r) => r.id === assetInactiveChild.id));
  assert.ok(!treeRows.some((r) => r.id === assetWh2.id));
  assert.ok(!treeRows.some((r) => r.id === assetNullLoc.id));

  // Eligible-for-allocation on WH1 returns ONLY IN_STOCK WH1 asset (total=1, no ALL required)
  const eligible = await allocationSvc.eligible(uWh1Only.id, EligibleQuerySchema.parse({ search: marker }));
  assert.equal(eligible.pagination.total, 1);
  assert.deepEqual(eligible.data.map((a) => a.id), [assetWh1.id.toString()]);
});

test('LOC-PG-02: Source-only, dest-only, both source+dest, and multi-item SQL every() on real PG17', { skip }, async () => {
  // Source-only (uWh1Only): lacks destination RoomA -> 404 on txWh1ToRoomA (not FULL, not PERSONAL)
  await assert.rejects(allocationSvc.detail(uWh1Only.id, txWh1ToRoomA.id, false), { code: 'ALLOCATION_NOT_FOUND' });
  // Destination-only (uRoomAOnly): lacks source WH1 -> 404 on txWh1ToRoomA
  await assert.rejects(allocationSvc.detail(uRoomAOnly.id, txWh1ToRoomA.id, false), { code: 'ALLOCATION_NOT_FOUND' });

  // Both covered via LOCATION(WH1) + DEPARTMENT(DeptA) -> FULL (200)
  const fullByCombo = await allocationSvc.detail(uWh1AndDeptA.id, txWh1ToRoomA.id, false);
  assert.equal(fullByCombo.visibility, 'FULL');
  assert.equal(fullByCombo.from.locationId, locWh1.id.toString());
  assert.equal(fullByCombo.to.departmentId, deptA.id.toString());

  // Both covered via LOCATION_TREE(Campus) -> FULL (200)
  const fullByTree = await allocationSvc.detail(uCampusTree.id, txWh1ToRoomA.id, false);
  assert.equal(fullByTree.visibility, 'FULL');

  // Multi-item ticket (item1 WH1->RoomA, item2 WH2->RoomA): uWh1AndDeptA and uCampusTree lack WH2 -> 404 (SQL every() blocks!)
  await assert.rejects(allocationSvc.detail(uWh1AndDeptA.id, txMultiItem.id, false), { code: 'ALLOCATION_NOT_FOUND' });
  // uCampusTree is neither FULL (missing WH2) nor PERSONAL (createdBy is not PERSONAL) -> 404!
  await assert.rejects(allocationSvc.detail(uCampusTree.id, txMultiItem.id, false), { code: 'ALLOCATION_NOT_FOUND' });

  // Creating a real allocation from WH1 (dept=null) -> DeptA/RoomA succeeds for uWh1AndDeptA WITHOUT ALL!
  const created = await allocationSvc.create(
    uWh1AndDeptA.id,
    CreateAllocationSchema.parse({
      mode: 'DRAFT',
      assetId: assetWh1.id.toString(),
      allocationType: 'DEPARTMENT',
      departmentId: deptA.id.toString(),
      custodianId: uExpReceiver.id.toString(),
      locationId: locRoomA.id.toString(),
    })
  );
  assert.equal(created.visibility, 'FULL');
  assert.equal(created.status, 'DRAFT');

  // uWh1Only trying to create allocation WH1 -> DeptA/RoomA fails (lacks destination scope -> 404 rollback!)
  await assert.rejects(
    allocationSvc.create(
      uWh1Only.id,
      CreateAllocationSchema.parse({
        mode: 'DRAFT',
        assetId: assetWh1.id.toString(),
        allocationType: 'DEPARTMENT',
        departmentId: deptA.id.toString(),
        custodianId: uExpReceiver.id.toString(),
        locationId: locRoomA.id.toString(),
      })
    ),
    { code: 'ALLOCATION_NOT_FOUND' }
  );
});

test('LOC-PG-03: Multi-role, permission-specific isolation, expired/revoked grants, and pure ADMIN denied on real PG17', { skip }, async () => {
  // Dual ADMIN(ALL) + NVQLTS(LOCATION WH1) -> sees ONLY WH1, never WH2; /me omits ADMIN ALL
  const dualScope = await requireAssetReadAuthorization(uDualAdminWh1.id, businessDb, policy);
  const dualRows = await db.asset.findMany({ where: { AND: [dualScope.assets, { assetCode: { startsWith: marker } }] }, select: { id: true } });
  assert.deepEqual(dualRows.map((r) => r.id), [assetWh1.id]);
  const dualCatalog = await loadEffectivePermissionCatalog(db, databaseGrantSource, uDualAdminWh1.id, ['asset.read']);
  assert.deepEqual(dualCatalog, [{ permission: 'asset.read', scopes: [{ type: 'LOCATION', departmentId: null, locationId: locWh1.id.toString() }] }]);

  // Permission-specific isolation: asset.read=WH1, asset.allocation.create=WH2
  const isoRead = await requireAssetReadAuthorization(uPermIso.id, businessDb, policy);
  const isoReadRows = await db.asset.findMany({ where: { AND: [isoRead.assets, { assetCode: { startsWith: marker } }] }, select: { id: true } });
  assert.deepEqual(isoReadRows.map((r) => r.id), [assetWh1.id]);
  const isoElig = await allocationSvc.eligible(uPermIso.id, EligibleQuerySchema.parse({ search: marker }));
  assert.deepEqual(isoElig.data.map((a) => a.id), [assetWh2Free.id.toString()]);

  // Expired and revoked LOCATION grants -> 403 FORBIDDEN
  await assert.rejects(policy.authorize(businessDb, uExpiredRevoked.id, 'asset.read'), { statusCode: 403, code: 'FORBIDDEN' });
  await assert.rejects(policy.authorize(businessDb, uExpiredRevoked.id, 'asset.allocation.read'), { statusCode: 403, code: 'FORBIDDEN' });

  // Pure ADMIN with stale LOCATION & LOCATION_TREE grants -> 403 FORBIDDEN and catalog []
  await assert.rejects(policy.authorize(businessDb, uAdminStale.id, 'asset.read'), { statusCode: 403, code: 'FORBIDDEN' });
  assert.deepEqual(await loadEffectivePermissionCatalog(db, databaseGrantSource, uAdminStale.id, ['asset.read']), []);
});

test('LOC-PG-04: PERSONAL visibility via expectedReceiverId redacts nested data, blocks asset.read escalation & anti-inference count', { skip }, async () => {
  // uExpReceiver sees txExpectedRecv in PERSONAL view via expectedReceiverId
  const detail = await allocationSvc.detail(uExpReceiver.id, txExpectedRecv.id, true);
  assert.equal(detail.visibility, 'PERSONAL');
  assert.equal(detail.asset, null);
  assert.equal(detail.reason, null);
  assert.equal(detail.from.locationId, null);
  assert.equal(detail.to.departmentId, null);
  assert.equal(detail.designatedRecipient.id, uExpReceiver.id.toString());
  assert.equal(detail.items[0].asset, null);
  assert.equal(detail.items[0].note, null);

  // Underlying assetWh2 is STILL NOT readable via asset.read!
  const nptRead = await requireAssetReadAuthorization(uExpReceiver.id, businessDb, policy);
  await assert.rejects(assetSvc.getAssetById(assetWh2.id.toString(), nptRead), { code: 'ASSET_NOT_FOUND' });

  // Anti-inference: probing ?departmentId on list returns total=0
  const probed = await allocationSvc.list(uExpReceiver.id, AllocationQuerySchema.parse({ departmentId: deptB.id.toString(), search: txExpectedRecv.transactionCode }), true);
  assert.equal(probed.pagination.total, 0);
  assert.deepEqual(probed.data, []);
});

test('LOC-PG-05: Real PG17 provisioning & read-only inventory support LOCATION/LOCATION_TREE and enforce DB constraints', { skip }, async () => {
  // Provisioning rejects inactive location
  const sub = randomUUID();
  await db.$executeRaw`INSERT INTO auth.users (id) VALUES (${sub}::uuid) ON CONFLICT (id) DO NOTHING`;
  const provUser = await db.user.create({
    data: { authUserId: sub, username: `${marker}-prov`.toLowerCase(), email: `${marker}-prov@example.invalid`.toLowerCase(), fullName: 'Prov Test', isActive: true },
  });
  await assert.rejects(
    db.$transaction((tx) => provision(tx, {
      authUserId: sub, roleCode: 'NVQLTS', roleName: 'QLTS',
      grants: [{ permission: 'asset.read', scope: 'LOCATION', locationId: locInactiveWh.id.toString() }],
    })),
    /Location is inactive or missing/
  );
  // Provisioning succeeds for active LOCATION_TREE and is idempotent on replay
  await db.$transaction((tx) => provision(tx, {
    authUserId: sub, roleCode: 'NVQLTS', roleName: 'QLTS',
    grants: [{ permission: 'asset.read', scope: 'LOCATION_TREE', locationId: locCampus.id.toString() }],
  }));
  await db.$transaction((tx) => provision(tx, {
    authUserId: sub, roleCode: 'NVQLTS', roleName: 'QLTS',
    grants: [{ permission: 'asset.read', scope: 'LOCATION_TREE', locationId: locCampus.id.toString() }],
  }));
  const provAccess = await requireAssetReadAuthorization(provUser.id, businessDb, policy);
  const provRows = await db.asset.findMany({ where: { AND: [provAccess.assets, { assetCode: { startsWith: marker } }] }, select: { id: true } });
  assert.ok(provRows.some((r) => r.id === assetWh1.id));
  assert.ok(!provRows.some((r) => r.id === assetWh2.id));

  // Read-only inventory collects live LOCATION / LOCATION_TREE grants without error
  const report = await collectDatabaseInventory(url);
  assert.equal(report.guardrails.readOnly, true);
  assert.ok(report.grantsByRole.NVQLTS.effectiveGrants >= 1);
  assert.ok(report.findings.some((f) => f.code === 'ADMIN_BUSINESS_GRANT'));
});
