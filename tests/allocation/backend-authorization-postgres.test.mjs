import './register.mjs';
import { regressionRuntime } from '../notifications/legacy-regression-runtime.mjs';
import { createRequire } from 'node:module';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { collectDatabaseInventory } from '../../scripts/authorization-inventory.mjs';

const require = createRequire(import.meta.url);
const { databaseGrantSource } = require('../../src/lib/security/database-grants.ts');
const { loadEffectivePermissionCatalog, ENABLED_RUNTIME_PERMISSIONS } = require('../../src/lib/security/grants.ts');
const { RbacAllocationPolicy } = require('../../src/modules/asset-allocation/allocation.policy.ts');
const { AllocationService } = require('../../src/modules/asset-allocation/allocation.service.ts');
const {
  CreateAllocationSchema,
  AllocationQuerySchema,
  EligibleQuerySchema,
  HistoryQuerySchema,
} = require('../../src/modules/asset-allocation/allocation.schema.ts');
const { AssetService } = require('../../src/modules/assets/asset.service.ts');
const { AssetRepository } = require('../../src/modules/assets/asset.repository.ts');
const {
  requireAssetReadAuthorization,
  requireAssetProfileWriteAuthorization,
} = require('../../src/modules/assets/asset-write-authorization.ts');
const { requireCatalogAuthorization } = require('../../src/lib/security/catalog-authorization.ts');

const url = process.env.SECURITY_TEST_DATABASE_URL || process.env.SPRINT3_TEST_DATABASE_URL;
const allowed =
  (process.env.SECURITY_ALLOW_DB_WRITES === 'true' || process.env.SPRINT3_ALLOW_DB_WRITES === 'isolated-local-test') &&
  Boolean(url);
const skip = allowed ? false : 'Requires explicitly approved isolated local PostgreSQL test database';

let db;
let businessDb;
let policy;
let allocationSvc;
let assetSvc;
const marker = `BAZ-${randomUUID().slice(0, 8)}`;

// Test entities (created inside isolated test DB)
let deptA, deptAChild, deptB, deptInactive;
let locWh, locA, locB;
let category, model;
let uNvqltsA, uNvqltsAll, uNvktA, uNpt, uNqlA, uAdminOnly, uDualAdminNvqltsB, uDualNqlANvqltsB, uInactive;
let assetDeptA, assetDeptAChild, assetDeptB, assetWarehouse, assetAssignedNpt;
const roles = {};
const perms = {};

async function grantEdge(userId, roleCode, permCode, scopeType, departmentId = null, extra = {}) {
  const role = roles[roleCode];
  const perm = perms[permCode];
  assert.ok(role, `Missing role ${roleCode}`);
  assert.ok(perm, `Missing perm ${permCode}`);
  const ur =
    (await db.userRole.findFirst({ where: { userId, roleId: role.id, revokedAt: null } })) ??
    (await db.userRole.create({ data: { userId, roleId: role.id } }));
  const rp =
    (await db.rolePermission.findFirst({ where: { roleId: role.id, permissionId: perm.id, revokedAt: null } })) ??
    (await db.rolePermission.create({ data: { roleId: role.id, permissionId: perm.id } }));
  const existing = await db.permissionScopeGrant.findFirst({
    where: { userRoleId: ur.id, rolePermissionId: rp.id, scopeType, departmentId, revokedAt: null },
  });
  if (existing) return existing;
  return db.permissionScopeGrant.create({
    data: { userRoleId: ur.id, rolePermissionId: rp.id, roleId: role.id, scopeType, departmentId, ...extra },
  });
}

before(async () => {
  if (!allowed) return;
  const parsed = new URL(url);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname), 'Isolated localhost DB required');
  if (process.env.DATABASE_URL) {
    const tuple = (raw) => {
      const p = new URL(raw);
      return [p.hostname, p.port || '5432', p.pathname].join('|');
    };
    assert.notEqual(tuple(url), tuple(process.env.DATABASE_URL), 'Never write to runtime DATABASE_URL');
  }
  db = new PrismaClient({ datasourceUrl: url, log: [] });
  businessDb = await regressionRuntime(db, url) ?? db;
  policy = new RbacAllocationPolicy(databaseGrantSource);
  allocationSvc = new AllocationService(businessDb, policy);
  assetSvc = new AssetService(new AssetRepository(businessDb));

  // Upsert canonical roles + alias
  for (const [roleCode, roleName] of [
    ['NVQLTS', 'Nhan vien quan ly tai san'],
    ['ASSET_MANAGER', 'Asset Manager alias'],
    ['NVKT', 'Nhan vien ky thuat'],
    ['NPT', 'Nguoi phu trach'],
    ['NQL', 'Nguoi quan ly'],
    ['ADMIN', 'Quan tri vien'],
  ]) {
    roles[roleCode] = await db.role.upsert({
      where: { roleCode },
      update: { isActive: true },
      create: { roleCode, roleName },
    });
  }

  for (const permissionCode of [
    ...ENABLED_RUNTIME_PERMISSIONS,
    'asset.update',
    'asset.delete',
    'category.create',
    'model.create',
    'asset.allocation.cancel',
  ]) {
    perms[permissionCode] = await db.permission.upsert({
      where: { permissionCode },
      update: { isActive: true },
      create: { permissionCode, permissionName: permissionCode },
    });
  }

  // Departments (A -> AChild, B, Inactive)
  deptA = await db.department.create({ data: { departmentCode: `${marker}-DA`, departmentName: `${marker} Dept A` } });
  deptAChild = await db.department.create({
    data: { departmentCode: `${marker}-DA1`, departmentName: `${marker} Dept A Child`, parentId: deptA.id },
  });
  deptB = await db.department.create({ data: { departmentCode: `${marker}-DB`, departmentName: `${marker} Dept B` } });
  deptInactive = await db.department.create({
    data: { departmentCode: `${marker}-DI`, departmentName: `${marker} Dept Inactive`, isActive: false },
  });

  // Locations & catalog
  locWh = await db.location.create({ data: { locationCode: `${marker}-WH`, locationName: 'Warehouse' } });
  locA = await db.location.create({ data: { locationCode: `${marker}-LA`, locationName: 'Room A' } });
  locB = await db.location.create({ data: { locationCode: `${marker}-LB`, locationName: 'Room B' } });
  category = await db.assetCategory.create({ data: { categoryCode: `${marker}-CAT`, categoryName: `${marker} Cat` } });
  model = await db.assetModel.create({
    data: { categoryId: category.id, modelCode: `${marker}-MOD`, modelName: `${marker} Model` },
  });

  const makeUser = (tag, departmentId, isActive = true) =>
    db.user.create({
      data: {
        username: `${marker}-${tag}`.toLowerCase(),
        email: `${marker}-${tag}@example.invalid`.toLowerCase(),
        fullName: `${marker} ${tag}`,
        departmentId,
        isActive,
      },
    });

  uNvqltsA = await makeUser('nvqlts-a', deptA.id);
  uNvqltsAll = await makeUser('nvqlts-all', deptA.id);
  uNvktA = await makeUser('nvkt-a', deptA.id);
  uNpt = await makeUser('npt', deptA.id);
  uNqlA = await makeUser('nql-a', deptA.id);
  uAdminOnly = await makeUser('admin-only', deptA.id);
  uDualAdminNvqltsB = await makeUser('dual-admin-b', deptB.id);
  uDualNqlANvqltsB = await makeUser('dual-nql-a-nvqlts-b', deptB.id);
  uInactive = await makeUser('inactive', deptA.id, false);

  // Grants for uNvqltsA (DEPARTMENT_TREE Dept A -> covers A and AChild)
  for (const p of [
    'asset.read',
    'asset.allocation.read',
    'asset.allocation.create',
    'asset.allocation.update',
    'asset.handover.read',
    'asset.handover.create',
    'asset.handover.deliver',
    'asset.handover.receive',
    'asset.allocation.history.read',
  ]) {
    await grantEdge(uNvqltsA.id, 'NVQLTS', p, 'DEPARTMENT_TREE', deptA.id);
  }
  await grantEdge(uNvqltsA.id, 'NVQLTS', 'asset.allocation.represent', 'DEPARTMENT_TREE', deptA.id);
  await grantEdge(uNvqltsA.id, 'NVQLTS', 'category.read', 'ALL');
  await grantEdge(uNvqltsA.id, 'NVQLTS', 'model.read', 'ALL');
  // Deliberately plant blocked DB grants on NVQLTS to verify runtime still blocks them!
  for (const blocked of ['asset.update', 'asset.delete', 'category.create', 'model.create', 'asset.allocation.cancel']) {
    await grantEdge(uNvqltsA.id, 'NVQLTS', blocked, 'ALL');
  }

  // Grants for uNvqltsAll (ALL)
  for (const p of ENABLED_RUNTIME_PERMISSIONS) {
    await grantEdge(uNvqltsAll.id, 'NVQLTS', p, 'ALL');
  }

  // Grants for uNvktA
  for (const p of ['asset.read', 'asset.allocation.read', 'asset.handover.read', 'asset.allocation.history.read']) {
    await grantEdge(uNvktA.id, 'NVKT', p, 'DEPARTMENT_TREE', deptA.id);
  }
  await grantEdge(uNvktA.id, 'NVKT', 'asset.handover.receive', 'SELF');
  await grantEdge(uNvktA.id, 'NVKT', 'asset.allocation.represent', 'DEPARTMENT', deptA.id);
  await grantEdge(uNvktA.id, 'NVKT', 'category.read', 'ALL');
  await grantEdge(uNvktA.id, 'NVKT', 'model.read', 'ALL');

  // Grants for uNpt (SELF + deliberate misconfigured ALL grant to prove runtime strips broad NPT grants)
  for (const p of ['asset.read', 'asset.allocation.read', 'asset.handover.read', 'asset.handover.receive', 'asset.allocation.history.read']) {
    await grantEdge(uNpt.id, 'NPT', p, 'SELF');
  }
  await grantEdge(uNpt.id, 'NPT', 'asset.read', 'ALL'); // Misconfigured broad NPT grant -> must be stripped!
  await grantEdge(uNpt.id, 'NPT', 'asset.allocation.represent', 'DEPARTMENT', deptA.id);

  // Grants for uNqlA
  for (const p of ['asset.read', 'asset.allocation.read', 'asset.handover.read', 'asset.allocation.history.read']) {
    await grantEdge(uNqlA.id, 'NQL', p, 'DEPARTMENT_TREE', deptA.id);
  }
  await grantEdge(uNqlA.id, 'NQL', 'asset.handover.receive', 'SELF');
  await grantEdge(uNqlA.id, 'NQL', 'asset.allocation.represent', 'DEPARTMENT', deptA.id);

  // Grants for uAdminOnly (stale ALL grants on ADMIN -> must ALL be stripped!)
  for (const p of ENABLED_RUNTIME_PERMISSIONS) {
    await grantEdge(uAdminOnly.id, 'ADMIN', p, 'ALL');
  }

  // Dual role uDualAdminNvqltsB: stale ADMIN ALL + ASSET_MANAGER Dept B
  await grantEdge(uDualAdminNvqltsB.id, 'ADMIN', 'asset.read', 'ALL');
  await grantEdge(uDualAdminNvqltsB.id, 'ADMIN', 'asset.allocation.create', 'ALL');
  await grantEdge(uDualAdminNvqltsB.id, 'ASSET_MANAGER', 'asset.read', 'DEPARTMENT', deptB.id);
  await grantEdge(uDualAdminNvqltsB.id, 'ASSET_MANAGER', 'asset.allocation.create', 'DEPARTMENT', deptB.id);
  await grantEdge(uDualAdminNvqltsB.id, 'ASSET_MANAGER', 'asset.allocation.read', 'DEPARTMENT', deptB.id);

  // Dual role uDualNqlANvqltsB: NQL read Dept A + NVQLTS manage Dept B
  await grantEdge(uDualNqlANvqltsB.id, 'NQL', 'asset.read', 'DEPARTMENT', deptA.id);
  await grantEdge(uDualNqlANvqltsB.id, 'NVQLTS', 'asset.read', 'DEPARTMENT', deptB.id);
  await grantEdge(uDualNqlANvqltsB.id, 'NVQLTS', 'asset.allocation.create', 'DEPARTMENT', deptB.id);

  // Inactive user with valid NVQLTS ALL grant
  await grantEdge(uInactive.id, 'NVQLTS', 'asset.read', 'ALL');

  // Assets
  assetDeptA = await db.asset.create({
    data: { assetCode: `${marker}-A1`, assetName: `${marker} Asset A`, modelId: model.id, createdBy: uNvqltsAll.id, departmentId: deptA.id, locationId: locA.id, lifecycleStatus: 'IN_STOCK', conditionStatus: 'GOOD' },
  });
  assetDeptAChild = await db.asset.create({
    data: { assetCode: `${marker}-A2`, assetName: `${marker} Asset A Child`, modelId: model.id, createdBy: uNvqltsAll.id, departmentId: deptAChild.id, locationId: locA.id, lifecycleStatus: 'IN_STOCK', conditionStatus: 'GOOD' },
  });
  assetDeptB = await db.asset.create({
    data: { assetCode: `${marker}-B1`, assetName: `${marker} Asset B`, modelId: model.id, createdBy: uNvqltsAll.id, departmentId: deptB.id, locationId: locB.id, lifecycleStatus: 'IN_STOCK', conditionStatus: 'GOOD' },
  });
  assetWarehouse = await db.asset.create({
    data: { assetCode: `${marker}-WH1`, assetName: `${marker} Warehouse Asset`, modelId: model.id, createdBy: uNvqltsAll.id, departmentId: null, locationId: locWh.id, lifecycleStatus: 'IN_STOCK', conditionStatus: 'GOOD' },
  });
  assetAssignedNpt = await db.asset.create({
    data: { assetCode: `${marker}-NPT1`, assetName: `${marker} NPT Owned`, modelId: model.id, createdBy: uNvqltsAll.id, departmentId: deptA.id, locationId: locA.id, custodianId: uNpt.id, lifecycleStatus: 'IN_USE', conditionStatus: 'GOOD' },
  });
});

after(async () => {
  await db?.$disconnect();
  if (businessDb !== db) await businessDb?.$disconnect();
});

test('PG-AUTHZ-01: Pure ADMIN with stale ALL grants is denied on FR-01, catalogs, FR-02, and /me returns []', { skip }, async () => {
  for (const perm of ENABLED_RUNTIME_PERMISSIONS) {
    await assert.rejects(policy.authorize(businessDb, uAdminOnly.id, perm), { statusCode: 403, code: 'FORBIDDEN' });
  }
  const catalog = await loadEffectivePermissionCatalog(db, databaseGrantSource, uAdminOnly.id, ENABLED_RUNTIME_PERMISSIONS);
  assert.deepEqual(catalog, []);
});

test('PG-AUTHZ-02: Dual-role ADMIN(stale ALL) + ASSET_MANAGER(Dept B) keeps ONLY Dept B across asset.read and eligible-for-allocation', { skip }, async () => {
  const readAuth = await requireAssetReadAuthorization(uDualAdminNvqltsB.id, businessDb, policy);
  const assets = await assetSvc.getAssetsList(readAuth);
  const ids = assets.map((a) => a.id);
  assert.ok(ids.includes(assetDeptB.id.toString()));
  assert.ok(!ids.includes(assetDeptA.id.toString()));
  assert.ok(!ids.includes(assetWarehouse.id.toString()));

  // Direct ID lookup of Dept A asset returns 404
  await assert.rejects(assetSvc.getAssetById(assetDeptA.id.toString(), readAuth), { statusCode: 404, code: 'ASSET_NOT_FOUND' });

  // Eligible-for-allocation returns ONLY Dept B asset (never Dept A or Warehouse)
  const eligible = await allocationSvc.eligible(uDualAdminNvqltsB.id, EligibleQuerySchema.parse({ search: marker }));
  assert.deepEqual(eligible.data.map((a) => a.id), [assetDeptB.id.toString()]);
});

test('PG-AUTHZ-03: NQL broad read (Dept A) + NVQLTS manage (Dept B) preserves independent per-permission scopes', { skip }, async () => {
  const readAuth = await requireAssetReadAuthorization(uDualNqlANvqltsB.id, businessDb, policy);
  const aDetail = await assetSvc.getAssetById(assetDeptA.id.toString(), readAuth);
  assert.equal(aDetail.id, assetDeptA.id.toString());

  // Eligible allocation uses ONLY asset.allocation.create (Dept B), so Dept A asset MUST NOT appear
  const eligible = await allocationSvc.eligible(uDualNqlANvqltsB.id, EligibleQuerySchema.parse({ search: marker }));
  assert.deepEqual(eligible.data.map((a) => a.id), [assetDeptB.id.toString()]);
});

test('PG-AUTHZ-04: Eligible-for-allocation allows NVQLTS in scope and denies NVKT, NPT, NQL, ADMIN', { skip }, async () => {
  const nvqltsEligible = await allocationSvc.eligible(uNvqltsA.id, EligibleQuerySchema.parse({ search: marker }));
  const ids = nvqltsEligible.data.map((a) => a.id).sort();
  assert.deepEqual(ids, [assetDeptA.id.toString(), assetDeptAChild.id.toString()].sort());

  for (const deniedUser of [uNvktA, uNpt, uNqlA, uAdminOnly]) {
    await assert.rejects(
      allocationSvc.eligible(deniedUser.id, EligibleQuerySchema.parse({ search: marker })),
      { statusCode: 403, code: 'FORBIDDEN' },
    );
  }
});

test('PG-AUTHZ-05: Blocked permissions fail closed even with active PostgreSQL grants; inactive user denied', { skip }, async () => {
  for (const blocked of ['asset.update', 'asset.delete']) {
    await assert.rejects(requireAssetProfileWriteAuthorization(uNvqltsA.id, blocked, businessDb, policy), { statusCode: 403, code: 'FORBIDDEN' });
  }
  for (const blocked of ['category.create', 'model.create']) {
    await assert.rejects(requireCatalogAuthorization(businessDb, uNvqltsA.id, blocked, policy), { statusCode: 403, code: 'FORBIDDEN' });
  }
  await assert.rejects(policy.authorize(businessDb, uInactive.id, 'asset.read'), { statusCode: 403, code: 'FORBIDDEN' });

  // Inactive department grant must fail closed on loadScopes (INVALID_SECURITY_GRANT) and be excluded from /me
  const inactiveDeptGrant = await grantEdge(uNqlA.id, 'NQL', 'asset.read', 'DEPARTMENT', deptInactive.id);
  try {
    await assert.rejects(policy.authorize(businessDb, uNqlA.id, 'asset.read'), { statusCode: 403, code: 'INVALID_SECURITY_GRANT' });
    const meCatalog = await loadEffectivePermissionCatalog(db, databaseGrantSource, uNqlA.id, ['asset.read']);
    assert.deepEqual(meCatalog, [{ permission: 'asset.read', scopes: [{ type: 'DEPARTMENT_TREE', departmentId: deptA.id.toString() }] }]);
  } finally {
    await db.$executeRaw`UPDATE public.permission_scope_grants
      SET revoked_at = GREATEST(created_at, statement_timestamp()) WHERE id = ${inactiveDeptGrant.id}`;
  }
});

test('PG-AUTHZ-06: Misconfigured NPT broad grant is stripped; NPT reads ONLY own assigned asset', { skip }, async () => {
  const readAuth = await requireAssetReadAuthorization(uNpt.id, businessDb, policy);
  const list = await assetSvc.getAssetsList(readAuth);
  assert.deepEqual(list.map((a) => a.id), [assetAssignedNpt.id.toString()]);
  await assert.rejects(assetSvc.getAssetById(assetDeptA.id.toString(), readAuth), { statusCode: 404, code: 'ASSET_NOT_FOUND' });
  await assert.rejects(assetSvc.getAssetByCode(assetDeptA.assetCode, readAuth), { statusCode: 404, code: 'ASSET_NOT_FOUND' });
});

test('PG-AUTHZ-07: FULL vs PERSONAL visibility, anti-inference ?departmentId, and 4-role receipt on real PostgreSQL', { skip }, async () => {
  // Create a fresh warehouse asset and submit handover to NPT (Dept A) via uNvqltsAll
  const whAsset = await db.asset.create({
    data: { assetCode: `${marker}-WH-R1`, assetName: `${marker} Handover Asset`, modelId: model.id, createdBy: uNvqltsAll.id, departmentId: null, locationId: locWh.id, lifecycleStatus: 'IN_STOCK', conditionStatus: 'GOOD' },
  });
  const pending = await allocationSvc.create(uNvqltsAll.id, CreateAllocationSchema.parse({
    mode: 'SUBMIT',
    assetId: whAsset.id.toString(),
    allocationType: 'DEPARTMENT',
    departmentId: deptA.id.toString(),
    custodianId: uNpt.id.toString(),
    locationId: locA.id.toString(),
    handoverBy: uNvqltsAll.id.toString(),
    expectedHandoverAt: '2026-12-12T08:00:00Z',
    reason: 'Sensitive allocation note',
  }));
  assert.equal(pending.visibility, 'FULL');

  // 1. NPT sees ticket as PERSONAL with redacted source, department, nested asset, and reason
  const nptDetail = await allocationSvc.detail(uNpt.id, BigInt(pending.id), true);
  assert.equal(nptDetail.visibility, 'PERSONAL');
  assert.equal(nptDetail.asset, null);
  assert.equal(nptDetail.reason, null);
  assert.equal(nptDetail.from.locationId, null);
  assert.equal(nptDetail.to.departmentId, null);
  assert.equal(nptDetail.to.custodianId, uNpt.id.toString());

  // 2. Anti-inference: NPT probing ?departmentId=deptA on BOTH allocations & handovers gets total=0!
  for (const isHandover of [false, true]) {
    const probed = await allocationSvc.list(uNpt.id, AllocationQuerySchema.parse({ departmentId: deptA.id.toString(), search: pending.transactionCode }), isHandover);
    assert.equal(probed.pagination.total, 0);
    assert.deepEqual(probed.data, []);
  }

  // 3. Unrelated NQL in Dept A does NOT have source warehouse scope -> ticket is NOT FULL and NOT PERSONAL -> 404!
  await assert.rejects(allocationSvc.detail(uNqlA.id, BigInt(pending.id), true), { statusCode: 404, code: 'HANDOVER_NOT_FOUND' });

  // 4. Wrong recipient (NVQLTS ALL) attempting substitute receipt -> 403 RECEIPT_FORBIDDEN, zero history
  await assert.rejects(
    allocationSvc.receipt(uNvqltsAll.id, BigInt(pending.id), { result: 'RECEIVED', conditionAfter: 'GOOD' }),
    { statusCode: 403, code: 'RECEIPT_FORBIDDEN' },
  );
  assert.equal(await db.assetHistory.count({ where: { assetId: whAsset.id } }), 0);

  // 5. Designated NPT confirms receipt -> COMPLETED, asset becomes IN_USE owned by NPT, history=1
  const received = await allocationSvc.receipt(uNpt.id, BigInt(pending.id), { result: 'RECEIVED', conditionAfter: 'GOOD' });
  assert.equal(received.status, 'COMPLETED');
  assert.equal((await db.asset.findUniqueOrThrow({ where: { id: whAsset.id } })).custodianId, uNpt.id);
  assert.equal(await db.assetHistory.count({ where: { assetId: whAsset.id, eventType: 'ALLOCATED' } }), 1);

  // 6. NPT loses custody (asset reassigned to NVKT): NPT gets 404 on GET asset, but still sees PERSONAL history with allocationEvents=[]
  await db.asset.update({ where: { id: whAsset.id }, data: { custodianId: uNvktA.id } });
  const nptReadAuth = await requireAssetReadAuthorization(uNpt.id, businessDb, policy);
  await assert.rejects(assetSvc.getAssetById(whAsset.id.toString(), nptReadAuth), { statusCode: 404, code: 'ASSET_NOT_FOUND' });
  const nptHist = await allocationSvc.history(uNpt.id, whAsset.assetCode, HistoryQuerySchema.parse({}));
  assert.equal(nptHist.pagination.total, 1);
  assert.equal(nptHist.data.history[0].visibility, 'PERSONAL');
  assert.equal(nptHist.data.history[0].asset, null);
  assert.deepEqual(nptHist.data.history[0].allocationEvents, []);

  // 7. NVKT and NQL can also confirm receipt when designated without adding NPT role!
  for (const [label, recipientUser] of [['NVKT', uNvktA], ['NQL', uNqlA]]) {
    const a = await db.asset.create({
      data: { assetCode: `${marker}-${label}-R`, assetName: `${marker} ${label} Asset`, modelId: model.id, createdBy: uNvqltsAll.id, departmentId: deptA.id, locationId: locA.id, lifecycleStatus: 'IN_STOCK', conditionStatus: 'GOOD' },
    });
    const tx = await allocationSvc.create(uNvqltsA.id, CreateAllocationSchema.parse({
      mode: 'SUBMIT',
      assetId: a.id.toString(),
      allocationType: 'DEPARTMENT',
      departmentId: deptA.id.toString(),
      custodianId: recipientUser.id.toString(),
      locationId: locA.id.toString(),
      handoverBy: uNvqltsA.id.toString(),
      expectedHandoverAt: '2026-12-12T09:00:00Z',
    }));
    const confirmed = await allocationSvc.receipt(recipientUser.id, BigInt(tx.id), { result: 'RECEIVED', conditionAfter: 'GOOD' });
    assert.equal(confirmed.status, 'COMPLETED', `${label} must confirm receipt without NPT role`);
    // Verify role was NOT auto-mutated to NPT
    const nptRoleEdge = await db.userRole.findFirst({ where: { userId: recipientUser.id, roleId: roles.NPT.id, revokedAt: null } });
    assert.equal(nptRoleEdge, null, `${label} must not be auto-assigned NPT role`);
  }
});

test('PG-AUTHZ-08: Source+Destination scope & historical ticket write protection on real PostgreSQL', { skip }, async () => {
  // uNvqltsA has Dept A tree; create DRAFT inside Dept A, then move asset to Dept B -> patch/submit denied!
  const draftAsset = await db.asset.create({
    data: { assetCode: `${marker}-DR1`, assetName: `${marker} Draft Asset`, modelId: model.id, createdBy: uNvqltsA.id, departmentId: deptA.id, locationId: locA.id, lifecycleStatus: 'IN_STOCK', conditionStatus: 'GOOD' },
  });
  const draft = await allocationSvc.create(uNvqltsA.id, CreateAllocationSchema.parse({
    mode: 'DRAFT',
    assetId: draftAsset.id.toString(),
    allocationType: 'DEPARTMENT',
    departmentId: deptA.id.toString(),
    custodianId: uNpt.id.toString(),
    locationId: locA.id.toString(),
  }));
  assert.equal(draft.status, 'DRAFT');

  // Move asset out of Dept A to Dept B
  await db.asset.update({ where: { id: draftAsset.id }, data: { departmentId: deptB.id } });
  await assert.rejects(allocationSvc.patch(uNvqltsA.id, BigInt(draft.id), { reason: 'Should fail' }), { statusCode: 404 });
  await assert.rejects(
    allocationSvc.submit(uNvqltsA.id, { allocationId: draft.id, handoverBy: uNvqltsA.id.toString(), expectedHandoverAt: '2026-12-12T10:00:00Z' }),
    { statusCode: 404 },
  );
  // Header remained DRAFT
  assert.equal((await db.assetTransaction.findUniqueOrThrow({ where: { id: BigInt(draft.id) } })).status, 'DRAFT');
});

test('PG-AUTHZ-09: Read-only inventory script inspects live PostgreSQL and reports ADMIN, NPT broad, blocked & alias findings', { skip }, async () => {
  const report = await collectDatabaseInventory(url);
  assert.equal(report.mode, 'READ_ONLY_INVENTORY');
  assert.equal(report.guardrails.readOnly, true);
  const codes = new Set(report.findings.map((f) => f.code));
  assert.ok(codes.has('ADMIN_BUSINESS_GRANT'), 'Should detect ADMIN business grants');
  assert.ok(codes.has('DISALLOWED_ROLE_SCOPE'), 'Should detect NPT broad ALL grant');
  assert.ok(codes.has('BLOCKED_PERMISSION_GRANT'), 'Should detect blocked grants');
  assert.ok(codes.has('APPROVED_ROLE_ALIAS'), 'Should detect ASSET_MANAGER alias');
});
