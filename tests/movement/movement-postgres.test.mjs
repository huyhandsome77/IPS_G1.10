import '../allocation/register.mjs';
import { regressionRuntime } from '../notifications/legacy-regression-runtime.mjs';
import { createRequire } from 'node:module';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const require = createRequire(import.meta.url);
const { databaseGrantSource } = require('../../src/lib/security/database-grants.ts');
const { ENABLED_RUNTIME_PERMISSIONS } = require('../../src/lib/security/grants.ts');
const { RbacMovementPolicy } = require('../../src/modules/asset-movement/movement.policy.ts');
const { MovementService } = require('../../src/modules/asset-movement/movement.service.ts');
const { MovementRepository } = require('../../src/modules/asset-movement/movement.repository.ts');
const { mapMovementPrismaError } = require('../../src/modules/asset-movement/movement.rules.ts');
const { RbacAllocationPolicy } = require('../../src/modules/asset-allocation/allocation.policy.ts');
const { AllocationService } = require('../../src/modules/asset-allocation/allocation.service.ts');
const { AssetSearchSchema } = require('../../src/modules/asset-allocation/allocation.schema.ts');

const url = process.env.SECURITY_TEST_DATABASE_URL || process.env.SPRINT3_TEST_DATABASE_URL;
const allowed =
  (process.env.SECURITY_ALLOW_DB_WRITES === 'true' || process.env.SPRINT3_ALLOW_DB_WRITES === 'isolated-local-test') &&
  Boolean(url);
const skip = allowed ? false : 'Requires explicitly approved isolated local PostgreSQL 17 test database';

let db;
let businessDb;
let policy;
let svc;
let allocSvc;
const marker = `MOVPG-${randomUUID().slice(0, 8)}`;

let deptA, deptB;
let locCampus, locWh1, locWh2, locRoomA, locRoomA2, locRoomB, locAreaShared;
let category, model;
let uMgrAll, uMgrDeptAOnly, uMgrDeptAWh1, uMgrLocWh1Wh2;
let uCustA, uRecvB, uRecvNvkt, uRecvNql, uAdminOnly, uUnrelated;
let uRecvLocked, uRecvRevoked, uRecvMoved;
const roles = {};
const perms = {};

async function grantEdge(userId, roleCode, permCode, scopeType, { departmentId = null, locationId = null } = {}) {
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
    data: { userRoleId: ur.id, rolePermissionId: rp.id, roleId: role.id, scopeType, departmentId, locationId },
  });
}

async function grantManagerAllFr03(userId, roleCode, scopeType, target = {}) {
  for (const code of [
    'asset.read',
    'asset.allocation.read',
    'asset.allocation.history.read',
    'asset.transfer.read', 'asset.transfer.create', 'asset.transfer.update', 'asset.transfer.cancel', 'asset.transfer.deliver', 'asset.transfer.receive',
    'asset.recovery.read', 'asset.recovery.create', 'asset.recovery.update', 'asset.recovery.cancel', 'asset.recovery.deliver', 'asset.recovery.receive',
    'asset.relocation.create', 'asset.movement.history.read', 'asset.movement.reconcile',
  ]) {
    await grantEdge(userId, roleCode, code, scopeType, target);
  }
}

async function createTestAsset(tag, overrides = {}) {
  return db.asset.create({
    data: {
      assetCode: `${marker}-${tag}`,
      assetName: `Asset ${tag}`,
      serialNumber: `SN-${marker}-${tag}`,
      modelId: model.id,
      createdBy: uMgrAll.id,
      lifecycleStatus: 'IN_USE',
      conditionStatus: 'GOOD',
      departmentId: deptA.id,
      locationId: locRoomA.id,
      custodianId: uCustA.id,
      ...overrides,
    },
  });
}

before(async () => {
  if (!allowed) return;
  const parsed = new URL(url);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname), 'Isolated localhost DB required');
  db = new PrismaClient({ datasourceUrl: url, log: [] });
  businessDb = await regressionRuntime(db, url) ?? db;
  policy = new RbacMovementPolicy(databaseGrantSource);
  svc = new MovementService(businessDb, policy, new MovementRepository());
  allocSvc = new AllocationService(businessDb, new RbacAllocationPolicy(databaseGrantSource));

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

  locCampus = await db.location.create({ data: { locationCode: `${marker}-CAMP`, locationName: 'Campus', locationType: 'AREA' } });
  locWh1 = await db.location.create({ data: { locationCode: `${marker}-WH1`, locationName: 'Warehouse 1', locationType: 'WAREHOUSE', parentId: locCampus.id, departmentId: null } });
  locWh2 = await db.location.create({ data: { locationCode: `${marker}-WH2`, locationName: 'Warehouse 2', locationType: 'WAREHOUSE', parentId: locCampus.id, departmentId: null } });
  locRoomA = await db.location.create({ data: { locationCode: `${marker}-RMA1`, locationName: 'Room A1', locationType: 'ROOM', parentId: locCampus.id, departmentId: deptA.id } });
  locRoomA2 = await db.location.create({ data: { locationCode: `${marker}-RMA2`, locationName: 'Room A2', locationType: 'ROOM', parentId: locCampus.id, departmentId: deptA.id } });
  locRoomB = await db.location.create({ data: { locationCode: `${marker}-RMB1`, locationName: 'Room B1', locationType: 'ROOM', parentId: locCampus.id, departmentId: deptB.id } });
  locAreaShared = await db.location.create({ data: { locationCode: `${marker}-AREA`, locationName: 'Shared Lobby', locationType: 'AREA', departmentId: null } });

  category = await db.assetCategory.create({ data: { categoryCode: `${marker}-CAT`, categoryName: 'Security Cam' } });
  model = await db.assetModel.create({ data: { categoryId: category.id, modelCode: `${marker}-MOD`, modelName: 'Cam Pro' } });

  const makeUser = async (tag, departmentId = null) => {
    const authUserId = randomUUID();
    await db.$executeRaw`INSERT INTO auth.users (id) VALUES (${authUserId}::uuid) ON CONFLICT (id) DO NOTHING`;
    return db.user.create({
      data: {
        authUserId,
        username: `${marker}_${tag}`.toLowerCase(),
        email: `${marker}_${tag}@example.test`.toLowerCase(),
        passwordHash: 'not-used-supabase-auth',
        fullName: `User ${tag}`,
        departmentId,
        isActive: true,
      },
    });
  };

  uMgrAll = await makeUser('mgr_all', deptA.id);
  uMgrDeptAOnly = await makeUser('mgr_da', deptA.id);
  uMgrDeptAWh1 = await makeUser('mgr_da_wh1', deptA.id);
  uMgrLocWh1Wh2 = await makeUser('mgr_loc', null);
  uCustA = await makeUser('cust_a', deptA.id);
  uRecvB = await makeUser('recv_b', deptB.id);
  uRecvNvkt = await makeUser('recv_nvkt', deptB.id);
  uRecvNql = await makeUser('recv_nql', deptB.id);
  uAdminOnly = await makeUser('admin_only', deptA.id);
  uUnrelated = await makeUser('unrelated', deptB.id);
  uRecvLocked = await makeUser('recv_locked', deptB.id);
  uRecvRevoked = await makeUser('recv_revoked', deptB.id);
  uRecvMoved = await makeUser('recv_moved', deptB.id);

  await grantManagerAllFr03(uMgrAll.id, 'NVQLTS', 'ALL');
  await grantManagerAllFr03(uMgrDeptAOnly.id, 'NVQLTS', 'DEPARTMENT', { departmentId: deptA.id });
  await grantManagerAllFr03(uMgrDeptAWh1.id, 'NVQLTS', 'DEPARTMENT', { departmentId: deptA.id });
  await grantManagerAllFr03(uMgrDeptAWh1.id, 'NVQLTS', 'LOCATION', { locationId: locWh1.id });
  await grantManagerAllFr03(uMgrLocWh1Wh2.id, 'NVQLTS', 'LOCATION', { locationId: locWh1.id });
  await grantManagerAllFr03(uMgrLocWh1Wh2.id, 'NVQLTS', 'LOCATION', { locationId: locWh2.id });

  // NPT custodian & receivers
  for (const u of [uCustA, uRecvB, uRecvLocked, uRecvRevoked, uRecvMoved]) {
    for (const p of ['asset.read', 'asset.transfer.read', 'asset.transfer.receive', 'asset.recovery.read', 'asset.movement.history.read']) {
      await grantEdge(u.id, 'NPT', p, 'SELF');
    }
  }
  // NVKT & NQL receivers (no asset.recovery.receive!)
  for (const p of ['asset.read', 'asset.transfer.read', 'asset.transfer.receive', 'asset.recovery.read', 'asset.movement.history.read']) {
    await grantEdge(uRecvNvkt.id, 'NVKT', p, 'DEPARTMENT', { departmentId: deptB.id });
    await grantEdge(uRecvNql.id, 'NQL', p, 'DEPARTMENT', { departmentId: deptB.id });
  }
  // ADMIN stale grant (must be stripped at runtime!)
  await grantEdge(uAdminOnly.id, 'ADMIN', 'asset.transfer.create', 'ALL');
  await grantEdge(uAdminOnly.id, 'ADMIN', 'asset.recovery.receive', 'ALL');
  await grantEdge(uAdminOnly.id, 'ADMIN', 'asset.movement.history.read', 'ALL');
});

after(async () => {
  if (businessDb !== db) await businessDb?.$disconnect();
  if (!db) return;
  try {
    const assets = await db.asset.findMany({ where: { assetCode: { startsWith: marker } }, select: { id: true } });
    const assetIds = assets.map((a) => a.id);
    const items = assetIds.length
      ? await db.assetTransactionItem.findMany({ where: { assetId: { in: assetIds } }, select: { transactionId: true } })
      : [];
    const txIds = [...new Set(items.map((i) => i.transactionId))];
    if (assetIds.length) await db.assetHistory.deleteMany({ where: { assetId: { in: assetIds } } });
    if (txIds.length) {
      await db.assetTransactionItem.deleteMany({ where: { transactionId: { in: txIds } } });
      await db.assetTransaction.deleteMany({ where: { id: { in: txIds } } });
    }
    if (assetIds.length) await db.asset.deleteMany({ where: { id: { in: assetIds } } });
    const users = await db.user.findMany({ where: { username: { startsWith: marker.toLowerCase() } }, select: { id: true } });
    const userIds = users.map((u) => u.id);
    if (userIds.length) {
      // Isolated fixture cleanup only: notifications reference these test users
      // with RESTRICT, so remove this run's inbox rows before its identities.
      await db.notification.deleteMany({ where: { OR: [{ recipientId: { in: userIds } }, { actorId: { in: userIds } }] } });
      const urs = await db.userRole.findMany({ where: { userId: { in: userIds } }, select: { id: true } });
      const urIds = urs.map((r) => r.id);
      if (urIds.length) await db.permissionScopeGrant.deleteMany({ where: { userRoleId: { in: urIds } } });
      await db.userRole.deleteMany({ where: { userId: { in: userIds } } });
      await db.user.deleteMany({ where: { id: { in: userIds } } });
    }
    if (model) await db.assetModel.deleteMany({ where: { id: model.id } });
    if (category) await db.assetCategory.deleteMany({ where: { id: category.id } });
    await db.location.deleteMany({ where: { locationCode: { startsWith: marker } } });
    await db.department.deleteMany({ where: { departmentCode: { startsWith: marker } } });
  } finally {
    await db.$disconnect();
  }
});

test('MOV-PG-11: real Prisma unique errors distinguish pending triggers, duplicate codes and duplicate items', { skip }, async () => {
  const asset = await createTestAsset('ERROR-MAP');
  const dto = { assetId: asset.id.toString(), departmentId: deptB.id.toString(),
    custodianId: uRecvB.id.toString(), locationId: locRoomB.id.toString(), reason: 'Error mapping regression' };
  const first = await svc.createTransfer(uMgrAll.id, dto);
  const second = await svc.createTransfer(uMgrAll.id, dto);
  await svc.deliverTransfer(uMgrAll.id, BigInt(first.id), {
    handoverBy: uCustA.id.toString(), expectedHandoverAt: '2026-12-16T08:00:00Z',
  });
  const expectMapped = async (run, prismaCode, publicCode) => assert.rejects(run, (error) => {
    assert.equal(error.code, prismaCode);
    assert.equal(mapMovementPrismaError(error)?.code, publicCode, JSON.stringify(error.meta));
    return true;
  });
  await expectMapped(() => db.assetTransaction.update({ where: { id: BigInt(second.id) }, data: {
    status: 'PENDING', handoverBy: uCustA.id, expectedHandoverAt: new Date(),
  } }), 'P2002', 'ASSET_PENDING_TRANSACTION');
  // Prisma 6.19.3 strips the trigger constraint/message from executeRaw:
  // { code: '23505', message: 'Unique constraint failed: ' }. With no discriminator,
  // the safe result is generic conflict, never a guessed pending-asset conflict.
  await expectMapped(() => db.$executeRaw`UPDATE public.asset_transactions
    SET status='PENDING', handover_by=${uCustA.id}, expected_handover_at=now()
    WHERE id=${BigInt(second.id)}`, 'P2010', 'TRANSACTION_CONFLICT');
  await expectMapped(() => db.assetTransaction.create({ data: {
    transactionCode: first.transactionCode, transactionType: 'TRANSFER', status: 'DRAFT', createdBy: uMgrAll.id,
  } }), 'P2002', 'TRANSACTION_CONFLICT');
  await expectMapped(() => db.$executeRaw`INSERT INTO public.asset_transactions
    (transaction_code,transaction_type,status,created_by)
    VALUES (${first.transactionCode},'TRANSFER','DRAFT',${uMgrAll.id})`, 'P2010', 'TRANSACTION_CONFLICT');
  await expectMapped(() => db.assetTransactionItem.create({ data: {
    transactionId: BigInt(first.id), assetId: asset.id,
  } }), 'P2002', 'TRANSACTION_CONFLICT');
});

test('MOV-PG-12: exceptional cancellation locks receiver evidence against concurrent reactivation', { skip }, async () => {
  const receiver = await db.user.findUniqueOrThrow({ where: { id: uRecvLocked.id } });
  await db.user.update({ where: { id: receiver.id }, data: { isActive: false } });
  const writer = new PrismaClient({ datasourceUrl: url, log: [] });
  try {
    await businessDb.$transaction(async (tx) => {
      await policy.verifyExceptionCancelCondition(tx, 'TRANSFER', receiver.id, 'RECEIVER_LOCKED', deptB.id, locRoomB.id);
      await assert.rejects(writer.$transaction(async (other) => {
        await other.$executeRaw`SET LOCAL lock_timeout = '150ms'`;
        await other.$executeRaw`UPDATE public.users SET is_active=true WHERE id=${receiver.id}`;
      }), (error) => error.code === 'P2010' && error.meta?.code === '55P03');
      assert.equal((await tx.user.findUniqueOrThrow({ where: { id: receiver.id } })).isActive, false);
    });
  } finally {
    await writer.$disconnect();
    await db.user.update({ where: { id: receiver.id }, data: { isActive: receiver.isActive } });
  }
});

test('MOV-PG-01: Eligible lists exclude BROKEN from transfer, allow BROKEN for recovery, and enforce scope', { skip }, async () => {
  const aGood = await createTestAsset('ELIG-GOOD', { conditionStatus: 'GOOD' });
  const aDeg = await createTestAsset('ELIG-DEG', { conditionStatus: 'DEGRADED' });
  const aBroken = await createTestAsset('ELIG-BRK', { conditionStatus: 'BROKEN' });
  const aStock = await createTestAsset('ELIG-STK', { lifecycleStatus: 'IN_STOCK', departmentId: null, custodianId: null, locationId: locWh1.id });

  const tr = await svc.eligibleForTransfer(uMgrAll.id, { page: 1, limit: 50, search: `${marker}-ELIG` });
  const trIds = tr.data.map((x) => x.id);
  assert.ok(trIds.includes(aGood.id.toString()));
  assert.ok(trIds.includes(aDeg.id.toString()));
  assert.ok(!trIds.includes(aBroken.id.toString()), 'BROKEN must be excluded from eligible-for-transfer');
  assert.ok(!trIds.includes(aStock.id.toString()), 'IN_STOCK must be excluded from eligible-for-transfer');
  assert.equal(tr.data.find((x) => x.id === aDeg.id.toString()).warnings[0].code, 'ASSET_CONDITION_DEGRADED');

  const rec = await svc.eligibleForRecovery(uMgrAll.id, { page: 1, limit: 50, search: `${marker}-ELIG` });
  const recIds = rec.data.map((x) => x.id);
  assert.ok(recIds.includes(aBroken.id.toString()), 'BROKEN must be eligible for recovery');
  assert.ok(!recIds.includes(aStock.id.toString()));

  // ADMIN is denied even with stale DB grant
  await assert.rejects(() => svc.eligibleForTransfer(uAdminOnly.id, { page: 1, limit: 20 }), { statusCode: 403, code: 'FORBIDDEN' });
});

test('MOV-PG-02: Full 5-state Transfer lifecycle with DEGRADED inspection, NOT_RECEIVED lock, reconcile unlock, and RECEIVED completion', { skip }, async () => {
  const asset = await createTestAsset('LIFE-TR', { conditionStatus: 'DEGRADED' });

  // 1) Create DRAFT transfer (Dept A -> Dept B)
  const draft = await svc.createTransfer(uMgrAll.id, {
    assetId: asset.id.toString(),
    departmentId: deptB.id.toString(),
    custodianId: uRecvB.id.toString(),
    locationId: locRoomB.id.toString(),
    reason: 'Reassign camera to security team',
  });
  assert.equal(draft.status, 'DRAFT');
  assert.equal(draft.businessState, 'AWAITING_HANDOVER');
  assert.equal(draft.allocationType, null);
  assert.equal(draft.expectedReceiverId, uRecvB.id.toString());

  // 2) PATCH DRAFT (edit reason & expectedHandoverAt)
  const patched = await svc.patchTransfer(uMgrAll.id, BigInt(draft.id), {
    reason: 'Updated transfer reason',
    expectedHandoverAt: '2026-12-15T08:00:00Z',
  });
  assert.equal(patched.reason, 'Updated transfer reason');

  // 3) Deliver without inspection for DEGRADED -> 422 INSPECTION_REQUIRED
  await assert.rejects(
    () => svc.deliverTransfer(uMgrAll.id, BigInt(draft.id), { handoverBy: uCustA.id.toString(), expectedHandoverAt: '2026-12-15T08:00:00Z' }),
    { statusCode: 422, code: 'INSPECTION_REQUIRED' }
  );
  // Deliver with unauthorized unrelated handoverBy -> 403 AUTHORITY_FORBIDDEN
  await assert.rejects(
    () =>
      svc.deliverTransfer(uMgrAll.id, BigInt(draft.id), {
        handoverBy: uUnrelated.id.toString(),
        expectedHandoverAt: '2026-12-15T08:00:00Z',
        inspection: { result: 'ELIGIBLE_FOR_TRANSFER', note: 'Checked' },
      }),
    { statusCode: 403, code: 'AUTHORITY_FORBIDDEN' }
  );

  // 4) Deliver with valid inspection -> PENDING (AWAITING_RECEIPT)
  const pending = await svc.deliverTransfer(uMgrAll.id, BigInt(draft.id), {
    handoverBy: uCustA.id.toString(),
    expectedHandoverAt: '2026-12-15T08:00:00Z',
    inspection: { result: 'ELIGIBLE_FOR_TRANSFER', note: 'Tested OK at source' },
  });
  assert.equal(pending.status, 'PENDING');
  assert.equal(pending.businessState, 'AWAITING_RECEIPT');
  assert.equal(pending.inspection.result, 'ELIGIBLE_FOR_TRANSFER');
  assert.equal(pending.items[0].inspection.note, 'Tested OK at source');

  // Cannot PATCH PENDING
  await assert.rejects(() => svc.patchTransfer(uMgrAll.id, BigInt(draft.id), { reason: 'Late edit' }), {
    statusCode: 409,
    code: 'TRANSACTION_NOT_EDITABLE',
  });

  // 5) Substitute receipt denied (manager & source custodian cannot confirm for uRecvB)
  await assert.rejects(
    () => svc.receiptTransfer(uMgrAll.id, BigInt(draft.id), { result: 'RECEIVED', conditionAfter: 'DEGRADED' }),
    { statusCode: 403, code: 'RECEIPT_FORBIDDEN' }
  );

  // 6) Designated receiver refuses (NOT_RECEIVED) -> stays (PENDING, NOT_RECEIVED) = AWAITING_RECONCILIATION
  const refused = await svc.receiptTransfer(uRecvB.id, BigInt(draft.id), {
    result: 'NOT_RECEIVED',
    conditionAfter: 'DEGRADED',
    note: 'Missing bracket',
  });
  assert.equal(refused.status, 'PENDING');
  assert.equal(refused.receiptResult, 'NOT_RECEIVED');
  assert.equal(refused.businessState, 'AWAITING_RECONCILIATION');
  assert.equal(refused.visibility, 'PERSONAL');

  // Asset must remain unchanged and LOCKED against new transfer/recovery/location-change
  const afterRefuseAsset = await db.asset.findUnique({ where: { id: asset.id } });
  assert.equal(afterRefuseAsset.custodianId, uCustA.id);
  assert.equal(afterRefuseAsset.departmentId, deptA.id);

  await assert.rejects(
    () =>
      svc.createTransfer(uMgrAll.id, {
        assetId: asset.id.toString(),
        departmentId: deptB.id.toString(),
        custodianId: uRecvNvkt.id.toString(),
        locationId: locRoomB.id.toString(),
        reason: 'Blocked while awaiting reconciliation',
      }),
    { statusCode: 409, code: 'ASSET_PENDING_TRANSACTION' }
  );

  // Cancel on (PENDING, NOT_RECEIVED) -> 409 RECONCILIATION_REQUIRED
  await assert.rejects(
    () => svc.cancelTransfer(uMgrAll.id, BigInt(draft.id), { reason: 'Try cancel instead of reconcile' }),
    { statusCode: 409, code: 'RECONCILIATION_REQUIRED' }
  );
  // Second receipt attempt -> 409 RECEIPT_ALREADY_CONFIRMED
  await assert.rejects(
    () => svc.receiptTransfer(uRecvB.id, BigInt(draft.id), { result: 'RECEIVED', conditionAfter: 'DEGRADED' }),
    { statusCode: 409, code: 'RECEIPT_ALREADY_CONFIRMED' }
  );

  // 7) API-21 Reconcile unlocks asset, closes to (CANCELLED, NOT_RECEIVED), preserves receiptNote, writes RECONCILED
  await assert.rejects(() => svc.reconcile(uMgrAll.id, BigInt(draft.id), {
    verifiedAtSource: false, observedCondition: 'DEGRADED', note: 'Asset has not returned',
  }), { name: 'ZodError' });
  assert.equal((await db.assetTransaction.findUniqueOrThrow({ where: { id: BigInt(draft.id) } })).status, 'PENDING');
  const reconciled = await svc.reconcile(uMgrAll.id, BigInt(draft.id), {
    verifiedAtSource: true,
    observedCondition: 'DEGRADED',
    note: 'Confirmed asset is still in Room A1; bracket replaced',
  });
  assert.equal(reconciled.status, 'CANCELLED');
  assert.equal(reconciled.receiptResult, 'NOT_RECEIVED');
  assert.equal(reconciled.receiptNote, 'Missing bracket');
  assert.equal(reconciled.reconciliation.note, 'Confirmed asset is still in Room A1; bracket replaced');

  // 8) New transfer succeeds end-to-end with NVKT receiver -> COMPLETED, asset updated, conditionStatus preserved
  const draft2 = await svc.createTransfer(uMgrAll.id, {
    assetId: asset.id.toString(),
    departmentId: deptB.id.toString(),
    custodianId: uRecvNvkt.id.toString(),
    locationId: locRoomB.id.toString(),
    reason: 'Second transfer after reconciliation',
  });
  await svc.deliverTransfer(uMgrAll.id, BigInt(draft2.id), {
    handoverBy: uMgrAll.id.toString(),
    expectedHandoverAt: '2026-12-16T08:00:00Z',
    inspection: { result: 'ELIGIBLE_FOR_TRANSFER', note: 'Bracket verified' },
  });
  const completed = await svc.receiptTransfer(uRecvNvkt.id, BigInt(draft2.id), {
    result: 'RECEIVED',
    conditionAfter: 'GOOD',
    note: 'Received complete unit',
  });
  assert.equal(completed.status, 'COMPLETED');
  assert.equal(completed.businessState, 'COMPLETED');

  const finalAsset = await db.asset.findUnique({ where: { id: asset.id } });
  assert.equal(finalAsset.departmentId, deptB.id);
  assert.equal(finalAsset.locationId, locRoomB.id);
  assert.equal(finalAsset.custodianId, uRecvNvkt.id);
  assert.equal(finalAsset.lifecycleStatus, 'IN_USE');
  assert.equal(finalAsset.conditionStatus, 'DEGRADED', 'Receipt must never overwrite assets.conditionStatus');
});

test('MOV-PG-03: Normal DRAFT cancel & controlled PENDING exceptional cancel (3 verified DB categories)', { skip }, async () => {
  const a1 = await createTestAsset('CAN-1');
  const d1 = await svc.createTransfer(uMgrAll.id, {
    assetId: a1.id.toString(),
    departmentId: deptB.id.toString(),
    custodianId: uRecvB.id.toString(),
    locationId: locRoomB.id.toString(),
    reason: 'Will cancel draft',
  });
  // DRAFT rejects exceptionCategory
  await assert.rejects(
    () =>
      svc.cancelTransfer(uMgrAll.id, BigInt(d1.id), {
        reason: 'Wrong',
        exceptionCategory: 'RECEIVER_LOCKED',
        physicalVerification: { verifiedAtSource: true, observedCondition: 'GOOD', note: 'N/A' },
      }),
    { statusCode: 400, code: 'VALIDATION_ERROR' }
  );
  const cDraft = await svc.cancelTransfer(uMgrAll.id, BigInt(d1.id), { reason: 'Plan changed' });
  assert.equal(cDraft.isExceptional, false);
  assert.equal(cDraft.transaction.status, 'CANCELLED');
  assert.equal(cDraft.transaction.cancellation.cancelType, 'NORMAL');

  // Healthy receiver -> PENDING exceptional cancel MUST fail with 409 EXCEPTION_CONDITION_NOT_MET
  const dHealthy = await svc.createTransfer(uMgrAll.id, {
    assetId: a1.id.toString(),
    departmentId: deptB.id.toString(),
    custodianId: uRecvLocked.id.toString(),
    locationId: locRoomB.id.toString(),
    reason: 'Test exception cancel',
  });
  await svc.deliverTransfer(uMgrAll.id, BigInt(dHealthy.id), {
    handoverBy: uCustA.id.toString(),
    expectedHandoverAt: '2026-12-16T08:00:00Z',
  });
  await assert.rejects(
    () =>
      svc.cancelTransfer(uMgrAll.id, BigInt(dHealthy.id), {
        reason: 'Fake locked claim',
        exceptionCategory: 'RECEIVER_LOCKED',
        physicalVerification: { verifiedAtSource: true, observedCondition: 'GOOD', note: 'Checked' },
      }),
    { statusCode: 409, code: 'EXCEPTION_CONDITION_NOT_MET' }
  );

  // Actually lock receiver -> RECEIVER_LOCKED succeeds!
  await db.user.update({ where: { id: uRecvLocked.id }, data: { isActive: false } });
  await assert.rejects(() => svc.cancelTransfer(uMgrAll.id, BigInt(dHealthy.id), {
    reason: 'Asset has not returned', exceptionCategory: 'RECEIVER_LOCKED',
    physicalVerification: { verifiedAtSource: false, observedCondition: 'GOOD', note: 'Still at destination' },
  }), { name: 'ZodError' });
  assert.equal((await db.assetTransaction.findUniqueOrThrow({ where: { id: BigInt(dHealthy.id) } })).status, 'PENDING');
  const cLocked = await svc.cancelTransfer(uMgrAll.id, BigInt(dHealthy.id), {
    reason: 'Receiver account locked in DB',
    exceptionCategory: 'RECEIVER_LOCKED',
    physicalVerification: { verifiedAtSource: true, observedCondition: 'GOOD', note: 'Verified at Room A1' },
  });
  assert.equal(cLocked.isExceptional, true);
  assert.equal(cLocked.transaction.cancellation.cancelType, 'EXCEPTIONAL');
  assert.equal(cLocked.transaction.cancellation.exceptionCategory, 'RECEIVER_LOCKED');

  // RECEIVER_PERMISSION_REVOKED
  const dRevoked = await svc.createTransfer(uMgrAll.id, {
    assetId: a1.id.toString(),
    departmentId: deptB.id.toString(),
    custodianId: uRecvRevoked.id.toString(),
    locationId: locRoomB.id.toString(),
    reason: 'Test revoke cancel',
  });
  await svc.deliverTransfer(uMgrAll.id, BigInt(dRevoked.id), {
    handoverBy: uCustA.id.toString(),
    expectedHandoverAt: '2026-12-16T08:00:00Z',
  });
  await db.permissionScopeGrant.updateMany({
    where: { userRole: { userId: uRecvRevoked.id }, rolePermission: { permission: { permissionCode: 'asset.transfer.receive' } } },
    data: { revokedAt: new Date() },
  });
  const cRev = await svc.cancelTransfer(uMgrAll.id, BigInt(dRevoked.id), {
    reason: 'Receiver lost transfer receive grant',
    exceptionCategory: 'RECEIVER_PERMISSION_REVOKED',
    physicalVerification: { verifiedAtSource: true, observedCondition: 'GOOD', note: 'Verified at Room A1' },
  });
  assert.equal(cRev.transaction.cancellation.exceptionCategory, 'RECEIVER_PERMISSION_REVOKED');

  // RECEIVER_INELIGIBLE (moved to deptA while ticket destination is deptB)
  const dMoved = await svc.createTransfer(uMgrAll.id, {
    assetId: a1.id.toString(),
    departmentId: deptB.id.toString(),
    custodianId: uRecvMoved.id.toString(),
    locationId: locRoomB.id.toString(),
    reason: 'Test dept moved cancel',
  });
  await svc.deliverTransfer(uMgrAll.id, BigInt(dMoved.id), {
    handoverBy: uCustA.id.toString(),
    expectedHandoverAt: '2026-12-16T08:00:00Z',
  });
  await db.user.update({ where: { id: uRecvMoved.id }, data: { departmentId: deptA.id } });
  const cMoved = await svc.cancelTransfer(uMgrAll.id, BigInt(dMoved.id), {
    reason: 'Receiver moved out of destination department',
    exceptionCategory: 'RECEIVER_INELIGIBLE',
    physicalVerification: { verifiedAtSource: true, observedCondition: 'GOOD', note: 'Verified at Room A1' },
  });
  assert.equal(cMoved.transaction.cancellation.exceptionCategory, 'RECEIVER_INELIGIBLE');
});

test('MOV-PG-04: BROKEN recovery to null-department WAREHOUSE via LOCATION scope; non-NVQLTS & ROOM rejected', { skip }, async () => {
  const aBroken = await createTestAsset('REC-BRK', { conditionStatus: 'BROKEN' });

  // ROOM rejected with 422 INVALID_WAREHOUSE_LOCATION
  await assert.rejects(
    () =>
      svc.createRecovery(uMgrAll.id, {
        assetId: aBroken.id.toString(),
        departmentId: deptA.id.toString(),
        locationId: locRoomA2.id.toString(),
        expectedReceiverId: uMgrAll.id.toString(),
        expectedHandoverAt: '2026-12-16T08:00:00Z',
        reason: 'Try recovering to a room',
      }),
    { statusCode: 422, code: 'INVALID_WAREHOUSE_LOCATION' }
  );

  // Non-NVQLTS receiver (NVKT / NPT / NQL / ADMIN) rejected with 403 AUTHORITY_FORBIDDEN
  for (const badRecv of [uRecvNvkt, uRecvB, uRecvNql, uAdminOnly]) {
    await assert.rejects(
      () =>
        svc.createRecovery(uMgrAll.id, {
          assetId: aBroken.id.toString(),
          departmentId: null,
          locationId: locWh1.id.toString(),
          expectedReceiverId: badRecv.id.toString(),
          expectedHandoverAt: '2026-12-16T08:00:00Z',
          reason: 'Invalid non-NVQLTS receiver',
        }),
      { statusCode: 403, code: 'AUTHORITY_FORBIDDEN' }
    );
  }

  // DEPARTMENT-only NVQLTS cannot recover to departmentId=null warehouse (DEC-BA-07)
  await assert.rejects(
    () =>
      svc.createRecovery(uMgrDeptAOnly.id, {
        assetId: aBroken.id.toString(),
        departmentId: null,
        locationId: locWh1.id.toString(),
        expectedReceiverId: uMgrDeptAWh1.id.toString(),
        expectedHandoverAt: '2026-12-16T08:00:00Z',
        reason: 'Missing LOCATION scope for warehouse',
      }),
    { statusCode: 403, code: 'FORBIDDEN' }
  );

  // DEPARTMENT(Dept A) + LOCATION(WH1) NVQLTS succeeds end-to-end!
  const recDraft = await svc.createRecovery(uMgrDeptAWh1.id, {
    assetId: aBroken.id.toString(),
    departmentId: null,
    locationId: locWh1.id.toString(),
    expectedReceiverId: uMgrDeptAWh1.id.toString(),
    expectedHandoverAt: '2026-12-16T08:00:00Z',
    reason: 'Recover broken unit to shared warehouse WH1',
  });
  assert.equal(recDraft.status, 'DRAFT');
  assert.equal(recDraft.to.departmentId, null);
  assert.equal(recDraft.to.custodianId, null);

  await svc.patchRecovery(uMgrDeptAWh1.id, BigInt(recDraft.id), { reason: 'Updated broken recovery reason' });
  const recPending = await svc.deliverRecovery(uMgrDeptAWh1.id, BigInt(recDraft.id), {
    handoverBy: uCustA.id.toString(),
    expectedHandoverAt: '2026-12-16T09:00:00Z',
  });
  assert.equal(recPending.status, 'PENDING');

  // uCustA sees ticket via PERSONAL visibility with redaction
  const personalRec = await svc.detailRecovery(uCustA.id, BigInt(recDraft.id));
  assert.equal(personalRec.visibility, 'PERSONAL');
  assert.equal(personalRec.reason, null);
  assert.equal(personalRec.from.custodianId, uCustA.id.toString());

  // NVQLTS designated receiver confirms -> IN_STOCK, custodianId=null, conditionStatus STILL BROKEN (never RETIRED)
  const recDone = await svc.receiptRecovery(uMgrDeptAWh1.id, BigInt(recDraft.id), {
    result: 'RECEIVED',
    conditionAfter: 'BROKEN',
    note: 'Stored in WH1 quarantine',
  });
  assert.equal(recDone.status, 'COMPLETED');
  const recoveredAsset = await db.asset.findUnique({ where: { id: aBroken.id } });
  assert.equal(recoveredAsset.lifecycleStatus, 'IN_STOCK');
  assert.equal(recoveredAsset.custodianId, null);
  assert.equal(recoveredAsset.departmentId, null);
  assert.equal(recoveredAsset.locationId, locWh1.id);
  assert.equal(recoveredAsset.conditionStatus, 'BROKEN');
});

test('MOV-PG-05: API-11 LOCATION_CHANGE updates ONLY location_id, enforces LOCATION scope & DEC-BA-06, and preserves assignmentStartedAt', { skip }, async () => {
  // 1) IN_STOCK asset (dept=null) relocation via LOCATION(WH1, WH2)
  const aStock = await createTestAsset('LOC-STK', {
    lifecycleStatus: 'IN_STOCK',
    departmentId: null,
    custodianId: null,
    locationId: locWh1.id,
  });
  await assert.rejects(
    () => svc.changeLocation(uMgrDeptAOnly.id, aStock.assetCode, { locationId: locWh2.id.toString(), reason: 'No loc scope' }),
    { statusCode: 404, code: 'ASSET_NOT_FOUND' }
  );
  const relocStock = await svc.changeLocation(uMgrLocWh1Wh2.id, aStock.assetCode, {
    locationId: locWh2.id.toString(),
    reason: 'Transfer between warehouses',
  });
  assert.equal(relocStock.transactionType, 'LOCATION_CHANGE');
  assert.equal(relocStock.status, 'COMPLETED');
  const afterStock = await db.asset.findUnique({ where: { id: aStock.id } });
  assert.equal(afterStock.locationId, locWh2.id);
  assert.equal(afterStock.lifecycleStatus, 'IN_STOCK');
  assert.equal(afterStock.custodianId, null);

  // Same location -> 409 LOCATION_UNCHANGED
  await assert.rejects(
    () => svc.changeLocation(uMgrLocWh1Wh2.id, aStock.assetCode, { locationId: locWh2.id.toString(), reason: 'Same' }),
    { statusCode: 409, code: 'LOCATION_UNCHANGED' }
  );

  // 2) IN_USE asset: cross-department location rejected; same-department relocation preserves assignmentStartedAt!
  const aInUse = await createTestAsset('LOC-USE', { conditionStatus: 'DEGRADED' });
  // Seed a COMPLETED TRANSFER receipt so assignmentStartedAt is populated
  const assignTime = new Date('2026-12-05T10:00:00Z');
  await db.assetTransaction.create({
    data: {
      transactionCode: `DC-${randomUUID()}`,
      transactionType: 'TRANSFER',
      status: 'COMPLETED',
      createdBy: uMgrAll.id,
      handoverBy: uMgrAll.id,
      expectedReceiverId: uCustA.id,
      respondedBy: uCustA.id,
      receivedBy: uCustA.id,
      completedBy: uCustA.id,
      receiptResult: 'RECEIVED',
      expectedHandoverAt: assignTime,
      respondedAt: assignTime,
      receivedAt: assignTime,
      completedAt: assignTime,
      items: {
        create: {
          assetId: aInUse.id,
          fromDepartmentId: deptB.id,
          fromLocationId: locRoomB.id,
          fromCustodianId: uRecvB.id,
          toDepartmentId: deptA.id,
          toLocationId: locRoomA.id,
          toCustodianId: uCustA.id,
          conditionAfter: 'DEGRADED',
        },
      },
    },
  });

  // Cross-department Room B -> 422 INVALID_MOVEMENT_TARGET
  await assert.rejects(
    () => svc.changeLocation(uMgrAll.id, aInUse.assetCode, { locationId: locRoomB.id.toString(), reason: 'Cross dept' }),
    { statusCode: 422, code: 'INVALID_MOVEMENT_TARGET' }
  );
  // Shared area (departmentId=null) with DEPARTMENT-only manager -> 403 FORBIDDEN
  await assert.rejects(
    () => svc.changeLocation(uMgrDeptAOnly.id, aInUse.assetCode, { locationId: locAreaShared.id.toString(), reason: 'Shared area' }),
    { statusCode: 403, code: 'FORBIDDEN' }
  );
  // Same department Room A1 -> Room A2 succeeds
  await svc.changeLocation(uMgrDeptAOnly.id, aInUse.assetCode, {
    locationId: locRoomA2.id.toString(),
    reason: 'Move to Room A2',
  });
  const afterInUse = await db.asset.findUnique({ where: { id: aInUse.id } });
  assert.equal(afterInUse.locationId, locRoomA2.id);
  assert.equal(afterInUse.departmentId, deptA.id);
  assert.equal(afterInUse.custodianId, uCustA.id);
  assert.equal(afterInUse.lifecycleStatus, 'IN_USE');
  assert.equal(afterInUse.conditionStatus, 'DEGRADED');

  // Verify GET /api/assets Mode B preserves assignmentStartedAt after LOCATION_CHANGE!
  const searchRes = await allocSvc.searchAssets(
    uMgrAll.id,
    AssetSearchSchema.parse({ assetCode: aInUse.assetCode })
  );
  assert.equal(searchRes.data[0].assignmentStartedAt, assignTime.toISOString());
});

test('MOV-PG-06: API-12..14 Histories enforce independent asset.allocation.history.read & anti-inference', { skip }, async () => {
  const asset = await createTestAsset('HIST-1');
  const t1 = new Date('2026-12-01T00:00:00Z');
  await db.assetTransaction.create({
    data: {
      transactionCode: `PB-${randomUUID()}`,
      transactionType: 'ALLOCATION',
      status: 'COMPLETED',
      allocationType: 'DEPARTMENT',
      createdBy: uMgrAll.id,
      handoverBy: uMgrAll.id,
      respondedBy: uCustA.id,
      receivedBy: uCustA.id,
      completedBy: uCustA.id,
      receiptResult: 'RECEIVED',
      expectedHandoverAt: t1,
      respondedAt: t1,
      receivedAt: t1,
      completedAt: t1,
      createdAt: t1,
      items: {
        create: {
          assetId: asset.id,
          fromDepartmentId: null,
          fromLocationId: locWh1.id,
          fromCustodianId: null,
          toDepartmentId: deptA.id,
          toLocationId: locRoomA.id,
          toCustodianId: uCustA.id,
          conditionAfter: 'GOOD',
        },
      },
    },
  });
  await svc.changeLocation(uMgrAll.id, asset.assetCode, { locationId: locRoomA2.id.toString(), reason: 'Relocate for history' });

  // uCustA has asset.movement.history.read (SELF) but NOT asset.allocation.history.read!
  await assert.rejects(
    () => svc.movementHistory(uCustA.id, asset.assetCode, { page: 1, limit: 20, sortOrder: 'desc', transactionType: 'ALLOCATION' }),
    { statusCode: 403, code: 'FORBIDDEN' }
  );
  const noAllocHist = await svc.movementHistory(uCustA.id, asset.assetCode, { page: 1, limit: 20, sortOrder: 'desc' });
  assert.equal(noAllocHist.data.history.every((h) => h.transactionType !== 'ALLOCATION'), true);
  assert.equal(noAllocHist.data.history.every((h) => h.visibility === 'PERSONAL' && h.events.length === 0), true);

  // uMgrAll has BOTH asset.movement.history.read AND asset.allocation.history.read -> sees BOTH!
  const fullHist = await svc.movementHistory(uMgrAll.id, asset.assetCode, { page: 1, limit: 20, sortOrder: 'desc' });
  const types = new Set(fullHist.data.history.map((h) => h.transactionType));
  assert.ok(types.has('ALLOCATION'));
  assert.ok(types.has('LOCATION_CHANGE'));
  assert.equal(fullHist.data.namesAreCurrent, true);
  assert.ok(fullHist.data.history.find((h) => h.transactionType === 'LOCATION_CHANGE').events.length >= 1);

  // Anti-inference: uCustA filtering ?departmentId on listTransfers gets total=0
  const probe = await svc.listTransfers(uCustA.id, { page: 1, limit: 20, departmentId: deptA.id.toString() });
  assert.equal(probe.pagination.total, 0);
});

test('MOV-PG-07: API-22 Scoped Options returns minimal fields without PII and strictly respects operation/scope', { skip }, async () => {
  const warehouses = await svc.options(uMgrDeptAWh1.id, { operation: 'RECOVERY', target: 'warehouses', page: 1, limit: 20 });
  const whIds = warehouses.data.map((w) => w.id);
  assert.ok(whIds.includes(locWh1.id.toString()));
  assert.ok(!whIds.includes(locWh2.id.toString()), 'Out-of-scope WH2 must not appear');
  assert.ok(warehouses.data.every((w) => w.locationType === 'WAREHOUSE'));
  for (const row of warehouses.data) {
    assert.deepEqual(Object.keys(row).sort(), ['id', 'locationCode', 'locationName', 'locationType'].sort());
  }
  // A location-only grant must not reveal its owning department or an uncovered parent.
  await grantEdge(uMgrLocWh1Wh2.id, 'NVQLTS', 'asset.transfer.create', 'LOCATION', { locationId: locRoomB.id });
  const locationOptions = await svc.options(uMgrLocWh1Wh2.id, {
    operation: 'TRANSFER', target: 'locations', page: 1, limit: 50,
  });
  const roomOption = locationOptions.data.find((row) => row.id === locRoomB.id.toString());
  assert.ok(roomOption);
  assert.equal('departmentId' in roomOption, false);
  assert.equal(roomOption.parentId, null, 'Campus outside location grant must be redacted');

  const recReceivers = await svc.options(uMgrAll.id, { operation: 'RECOVERY', target: 'receivers', page: 1, limit: 50 });
  const recIds = recReceivers.data.map((u) => u.id);
  assert.ok(recIds.includes(uMgrAll.id.toString()));
  assert.ok(!recIds.includes(uRecvNvkt.id.toString()), 'NVKT must never appear as recovery receiver');
  assert.ok(!recIds.includes(uAdminOnly.id.toString()), 'ADMIN must never appear as recovery receiver');
  for (const row of recReceivers.data) {
    assert.equal('email' in row, false);
    assert.equal('phone' in row, false);
    assert.equal('username' in row, false);
    assert.equal('authUserId' in row, false);
  }

  // Non-managers (NPT, ADMIN) denied 403
  await assert.rejects(() => svc.options(uCustA.id, { operation: 'TRANSFER', target: 'departments', page: 1, limit: 20 }), {
    statusCode: 403,
    code: 'FORBIDDEN',
  });
  await assert.rejects(() => svc.options(uAdminOnly.id, { operation: 'TRANSFER', target: 'departments', page: 1, limit: 20 }), {
    statusCode: 403,
    code: 'FORBIDDEN',
  });
});

test('MOV-PG-08: Concurrency (parallel deliver & parallel receipt) and atomic rollback preserve DB consistency', { skip }, async () => {
  const asset = await createTestAsset('CONC-1');
  const d1 = await svc.createTransfer(uMgrAll.id, {
    assetId: asset.id.toString(),
    departmentId: deptB.id.toString(),
    custodianId: uRecvB.id.toString(),
    locationId: locRoomB.id.toString(),
    reason: 'Parallel draft 1',
  });
  const d2 = await svc.createTransfer(uMgrAll.id, {
    assetId: asset.id.toString(),
    departmentId: deptB.id.toString(),
    custodianId: uRecvNvkt.id.toString(),
    locationId: locRoomB.id.toString(),
    reason: 'Parallel draft 2',
  });

  // Race two deliverTransfer calls on the SAME asset -> exactly 1 succeeds, 1 fails with 409 ASSET_PENDING_TRANSACTION
  const [r1, r2] = await Promise.allSettled([
    svc.deliverTransfer(uMgrAll.id, BigInt(d1.id), { handoverBy: uCustA.id.toString(), expectedHandoverAt: '2026-12-16T08:00:00Z' }),
    svc.deliverTransfer(uMgrAll.id, BigInt(d2.id), { handoverBy: uCustA.id.toString(), expectedHandoverAt: '2026-12-16T08:00:00Z' }),
  ]);
  const wins = [r1, r2].filter((x) => x.status === 'fulfilled');
  const fails = [r1, r2].filter((x) => x.status === 'rejected');
  assert.equal(wins.length, 1);
  assert.equal(fails.length, 1);
  assert.equal(fails[0].reason.code, 'ASSET_PENDING_TRANSACTION');

  // Race duplicate receipt calls on the winning PENDING ticket -> exactly 1 succeeds, 1 fails with 409 RECEIPT_ALREADY_CONFIRMED
  const winnerId = BigInt(wins[0].value.id);
  const receiverId = BigInt(wins[0].value.expectedReceiverId);
  const [rc1, rc2] = await Promise.allSettled([
    svc.receiptTransfer(receiverId, winnerId, { result: 'RECEIVED', conditionAfter: 'GOOD', note: 'Race 1' }),
    svc.receiptTransfer(receiverId, winnerId, { result: 'RECEIVED', conditionAfter: 'GOOD', note: 'Race 2' }),
  ]);
  assert.equal([rc1, rc2].filter((x) => x.status === 'fulfilled').length, 1);
  assert.equal([rc1, rc2].filter((x) => x.status === 'rejected').length, 1);
  assert.equal([rc1, rc2].find((x) => x.status === 'rejected').reason.code, 'RECEIPT_ALREADY_CONFIRMED');

  // Atomic rollback: if post-update validation/policy throws inside transaction, assets & histories roll back completely
  const aRoll = await createTestAsset('ROLL-1');
  const beforeAsset = await db.asset.findUnique({ where: { id: aRoll.id } });
  const failingPolicy = {
    ...policy,
    authorize: policy.authorize.bind(policy),
    assertLocationChangeAuthorized: policy.assertLocationChangeAuthorized.bind(policy),
    tryAuthorize: async () => {
      throw new Error('Injected rollback failure after asset update');
    },
  };
  const failingSvc = new MovementService(businessDb, failingPolicy, new MovementRepository());
  await assert.rejects(
    () => failingSvc.changeLocation(uMgrAll.id, aRoll.assetCode, { locationId: locRoomA2.id.toString(), reason: 'Must rollback' }),
    /Injected rollback failure/
  );
  const afterAsset = await db.asset.findUnique({ where: { id: aRoll.id } });
  assert.equal(afterAsset.locationId, beforeAsset.locationId, 'assets.location_id must roll back');
  const histCount = await db.assetHistory.count({ where: { assetId: aRoll.id } });
  assert.equal(histCount, 0, 'asset_histories must roll back atomically');
});

test('MOV-PG-09: assignmentStartedAt matrix across ALLOCATION, multi-LOCATION_CHANGE, multi-TRANSFER, RECOVERY, and re-ALLOCATION', { skip }, async () => {
  const asset = await createTestAsset('ASGN-MX', {
    lifecycleStatus: 'IN_USE',
    departmentId: deptA.id,
    locationId: locRoomA2.id,
    custodianId: uCustA.id,
  });

  const t1Alloc = new Date('2026-12-01T01:00:00Z');
  const t2Loc = new Date('2026-12-02T01:00:00Z');
  const t3Tr1 = new Date('2026-12-03T01:00:00Z');
  const t4Tr2 = new Date('2026-12-04T01:00:00Z');
  const t5Rec = new Date('2026-12-05T01:00:00Z');
  const t6NewAlloc = new Date('2026-12-06T01:00:00Z');

  // 1) Initial ALLOCATION at Room A2 (t1Alloc)
  await db.assetTransaction.create({
    data: {
      transactionCode: `PB-${randomUUID()}`, transactionType: 'ALLOCATION', status: 'COMPLETED', allocationType: 'DEPARTMENT',
      createdBy: uMgrAll.id, handoverBy: uMgrAll.id, respondedBy: uCustA.id, receivedBy: uCustA.id, completedBy: uCustA.id,
      receiptResult: 'RECEIVED', expectedHandoverAt: t1Alloc, respondedAt: t1Alloc, receivedAt: t1Alloc, completedAt: t1Alloc, createdAt: t1Alloc,
      items: {
        create: {
          assetId: asset.id, fromDepartmentId: null, fromLocationId: locWh1.id, fromCustodianId: null,
          toDepartmentId: deptA.id, toLocationId: locRoomA2.id, toCustodianId: uCustA.id, conditionAfter: 'GOOD',
        },
      },
    },
  });
  let res = await allocSvc.searchAssets(uMgrAll.id, AssetSearchSchema.parse({ assetCode: asset.assetCode }));
  assert.equal(res.data[0].assignmentStartedAt, t1Alloc.toISOString());

  // 2) Two consecutive LOCATION_CHANGEs (Room A2 -> Room A1 -> Room A2): assignmentStartedAt stays t1Alloc!
  await svc.changeLocation(uMgrAll.id, asset.assetCode, { locationId: locRoomA.id.toString(), reason: 'Move 1' });
  res = await allocSvc.searchAssets(uMgrAll.id, AssetSearchSchema.parse({ assetCode: asset.assetCode }));
  assert.equal(res.data[0].assignmentStartedAt, t1Alloc.toISOString());
  await svc.changeLocation(uMgrAll.id, asset.assetCode, { locationId: locRoomA2.id.toString(), reason: 'Move 2' });
  res = await allocSvc.searchAssets(uMgrAll.id, AssetSearchSchema.parse({ assetCode: asset.assetCode }));
  assert.equal(res.data[0].assignmentStartedAt, t1Alloc.toISOString());

  // 3) TRANSFER #1 -> (Dept B, Room B1, uRecvB) at t3Tr1, then TRANSFER #2 -> (Dept B, Room B1, uRecvNvkt) at t4Tr2
  await db.assetTransaction.create({
    data: {
      transactionCode: `DC-${randomUUID()}`, transactionType: 'TRANSFER', status: 'COMPLETED',
      createdBy: uMgrAll.id, handoverBy: uCustA.id, expectedReceiverId: uRecvB.id, respondedBy: uRecvB.id, receivedBy: uRecvB.id, completedBy: uRecvB.id,
      receiptResult: 'RECEIVED', expectedHandoverAt: t3Tr1, respondedAt: t3Tr1, receivedAt: t3Tr1, completedAt: t3Tr1, createdAt: t3Tr1,
      items: {
        create: {
          assetId: asset.id, fromDepartmentId: deptA.id, fromLocationId: locRoomA2.id, fromCustodianId: uCustA.id,
          toDepartmentId: deptB.id, toLocationId: locRoomB.id, toCustodianId: uRecvB.id, conditionAfter: 'GOOD',
        },
      },
    },
  });
  await db.asset.update({ where: { id: asset.id }, data: { departmentId: deptB.id, locationId: locRoomB.id, custodianId: uRecvB.id } });
  res = await allocSvc.searchAssets(uMgrAll.id, AssetSearchSchema.parse({ assetCode: asset.assetCode }));
  assert.equal(res.data[0].assignmentStartedAt, t3Tr1.toISOString());

  await db.assetTransaction.create({
    data: {
      transactionCode: `DC-${randomUUID()}`, transactionType: 'TRANSFER', status: 'COMPLETED',
      createdBy: uMgrAll.id, handoverBy: uRecvB.id, expectedReceiverId: uRecvNvkt.id, respondedBy: uRecvNvkt.id, receivedBy: uRecvNvkt.id, completedBy: uRecvNvkt.id,
      receiptResult: 'RECEIVED', expectedHandoverAt: t4Tr2, respondedAt: t4Tr2, receivedAt: t4Tr2, completedAt: t4Tr2, createdAt: t4Tr2,
      items: {
        create: {
          assetId: asset.id, fromDepartmentId: deptB.id, fromLocationId: locRoomB.id, fromCustodianId: uRecvB.id,
          toDepartmentId: deptB.id, toLocationId: locRoomB.id, toCustodianId: uRecvNvkt.id, conditionAfter: 'GOOD',
        },
      },
    },
  });
  await db.asset.update({ where: { id: asset.id }, data: { custodianId: uRecvNvkt.id } });
  res = await allocSvc.searchAssets(uMgrAll.id, AssetSearchSchema.parse({ assetCode: asset.assetCode }));
  assert.equal(res.data[0].assignmentStartedAt, t4Tr2.toISOString());

  // 4) RECOVERY -> IN_STOCK (custodianId = null): assignmentStartedAt becomes null!
  await db.assetTransaction.create({
    data: {
      transactionCode: `TH-${randomUUID()}`, transactionType: 'RECOVERY', status: 'COMPLETED',
      createdBy: uMgrAll.id, handoverBy: uRecvNvkt.id, expectedReceiverId: uMgrAll.id, respondedBy: uMgrAll.id, receivedBy: uMgrAll.id, completedBy: uMgrAll.id,
      receiptResult: 'RECEIVED', expectedHandoverAt: t5Rec, respondedAt: t5Rec, receivedAt: t5Rec, completedAt: t5Rec, createdAt: t5Rec,
      items: {
        create: {
          assetId: asset.id, fromDepartmentId: deptB.id, fromLocationId: locRoomB.id, fromCustodianId: uRecvNvkt.id,
          toDepartmentId: null, toLocationId: locWh1.id, toCustodianId: null, conditionAfter: 'GOOD',
        },
      },
    },
  });
  await db.asset.update({ where: { id: asset.id }, data: { lifecycleStatus: 'IN_STOCK', departmentId: null, locationId: locWh1.id, custodianId: null } });
  res = await allocSvc.searchAssets(uMgrAll.id, AssetSearchSchema.parse({ assetCode: asset.assetCode }));
  assert.equal(res.data[0].assignmentStartedAt, null);

  // 5) NEW ALLOCATION back to (Dept A, Room A1, uCustA) at t6NewAlloc, then LOCATION_CHANGE -> Room A2 (where old t1Alloc lived!):
  //    MUST return t6NewAlloc (NOT stale pre-recovery t1Alloc at Room A2!)
  await db.assetTransaction.create({
    data: {
      transactionCode: `PB-${randomUUID()}`, transactionType: 'ALLOCATION', status: 'COMPLETED', allocationType: 'DEPARTMENT',
      createdBy: uMgrAll.id, handoverBy: uMgrAll.id, respondedBy: uCustA.id, receivedBy: uCustA.id, completedBy: uCustA.id,
      receiptResult: 'RECEIVED', expectedHandoverAt: t6NewAlloc, respondedAt: t6NewAlloc, receivedAt: t6NewAlloc, completedAt: t6NewAlloc, createdAt: t6NewAlloc,
      items: {
        create: {
          assetId: asset.id, fromDepartmentId: null, fromLocationId: locWh1.id, fromCustodianId: null,
          toDepartmentId: deptA.id, toLocationId: locRoomA.id, toCustodianId: uCustA.id, conditionAfter: 'GOOD',
        },
      },
    },
  });
  await db.asset.update({ where: { id: asset.id }, data: { lifecycleStatus: 'IN_USE', departmentId: deptA.id, locationId: locRoomA.id, custodianId: uCustA.id } });
  await svc.changeLocation(uMgrAll.id, asset.assetCode, { locationId: locRoomA2.id.toString(), reason: 'Move back to Room A2 after re-allocation' });
  res = await allocSvc.searchAssets(uMgrAll.id, AssetSearchSchema.parse({ assetCode: asset.assetCode }));
  assert.equal(res.data[0].assignmentStartedAt, t6NewAlloc.toISOString(), 'Must return post-recovery t6NewAlloc instead of stale pre-recovery t1Alloc');
  void t2Loc;
});

test('MOV-PG-10: Source/dest-only scope, location reparenting, permission-specific isolation, and recovery reconcile + exceptional cancel', { skip }, async () => {
  // 1) Source-only (uMgrDeptAOnly) cannot transfer Dept A -> Dept B (403 FORBIDDEN); Dest-only cannot access Dept A asset (404)
  const aScope = await createTestAsset('SCOPE-SD');
  await assert.rejects(
    () =>
      svc.createTransfer(uMgrDeptAOnly.id, {
        assetId: aScope.id.toString(),
        departmentId: deptB.id.toString(),
        custodianId: uRecvB.id.toString(),
        locationId: locRoomB.id.toString(),
        reason: 'Source-only attempt',
      }),
    { statusCode: 403, code: 'FORBIDDEN' }
  );

  // 2) Permission-specific isolation: grant uMgrDeptAOnly asset.transfer.read=ALL -> STILL cannot createTransfer for Dept B!
  await grantEdge(uMgrDeptAOnly.id, 'NVQLTS', 'asset.transfer.read', 'ALL');
  await assert.rejects(
    () =>
      svc.createTransfer(uMgrDeptAOnly.id, {
        assetId: aScope.id.toString(),
        departmentId: deptB.id.toString(),
        custodianId: uRecvB.id.toString(),
        locationId: locRoomB.id.toString(),
        reason: 'Read ALL must not widen create scope',
      }),
    { statusCode: 403, code: 'FORBIDDEN' }
  );

  // 3) Dynamic reparenting for LOCATION_TREE (no cross-request cache)
  const locDynamic = await db.location.create({
    data: { locationCode: `${marker}-DYN`, locationName: 'Dynamic Room', locationType: 'WAREHOUSE', parentId: locWh1.id, departmentId: null },
  });
  const uTreeSub = randomUUID();
  await db.$executeRaw`INSERT INTO auth.users (id) VALUES (${uTreeSub}::uuid) ON CONFLICT (id) DO NOTHING`;
  const uTree = await db.user.create({
    data: {
      authUserId: uTreeSub,
      username: `${marker}_tree_mgr`.toLowerCase(),
      email: `${marker}_tree_mgr@example.test`.toLowerCase(),
      passwordHash: 'not-used',
      fullName: 'Tree Manager',
      isActive: true,
    },
  });
  await grantEdge(uTree.id, 'NVQLTS', 'asset.relocation.create', 'LOCATION_TREE', { locationId: locWh1.id });
  const aDyn = await createTestAsset('DYN-STK', {
    lifecycleStatus: 'IN_STOCK',
    departmentId: null,
    custodianId: null,
    locationId: locDynamic.id,
  });
  // Under locWh1 tree -> ALLOWED to relocate to locWh1
  await svc.changeLocation(uTree.id, aDyn.assetCode, { locationId: locWh1.id.toString(), reason: 'Inside tree' });
  // Reparent locDynamic under locWh2 (OUTSIDE locWh1 tree!) -> immediately DENIED on next request!
  await db.location.update({ where: { id: locDynamic.id }, data: { parentId: locWh2.id } });
  await assert.rejects(
    () => svc.changeLocation(uTree.id, aDyn.assetCode, { locationId: locDynamic.id.toString(), reason: 'Moved outside tree' }),
    { statusCode: 403, code: 'FORBIDDEN' }
  );

  // 4) RECOVERY NOT_RECEIVED -> API-20 cancel rejected 409 RECONCILIATION_REQUIRED -> API-21 reconcile unlocks -> PENDING exceptional cancel!
  const aRec = await createTestAsset('REC-RECON', { conditionStatus: 'BROKEN' });
  const r1 = await svc.createRecovery(uMgrAll.id, {
    assetId: aRec.id.toString(),
    departmentId: null,
    locationId: locWh1.id.toString(),
    expectedReceiverId: uMgrDeptAWh1.id.toString(),
    expectedHandoverAt: '2026-12-18T08:00:00Z',
    reason: 'Recovery reconcile flow',
  });
  await svc.deliverRecovery(uMgrAll.id, BigInt(r1.id), { handoverBy: uCustA.id.toString(), expectedHandoverAt: '2026-12-18T09:00:00Z' });
  const rRefuse = await svc.receiptRecovery(uMgrDeptAWh1.id, BigInt(r1.id), {
    result: 'NOT_RECEIVED',
    note: 'Device not delivered to WH1',
  });
  assert.equal(rRefuse.status, 'PENDING');
  assert.equal(rRefuse.businessState, 'AWAITING_RECONCILIATION');

  await assert.rejects(
    () => svc.cancelRecovery(uMgrAll.id, BigInt(r1.id), { reason: 'Cannot cancel refused recovery' }),
    { statusCode: 409, code: 'RECONCILIATION_REQUIRED' }
  );
  const rRecon = await svc.reconcile(uMgrAll.id, BigInt(r1.id), {
    verifiedAtSource: true,
    observedCondition: 'BROKEN',
    note: 'Verified broken device still in Room A1',
  });
  assert.equal(rRecon.status, 'CANCELLED');
  assert.equal(rRecon.receiptResult, 'NOT_RECEIVED');
  assert.equal(rRecon.receiptNote, 'Device not delivered to WH1');
  assert.equal(rRecon.reconciliation.note, 'Verified broken device still in Room A1');

  // Reconcile repeat -> 409 INVALID_TRANSACTION_STATUS
  await assert.rejects(
    () => svc.reconcile(uMgrAll.id, BigInt(r1.id), { verifiedAtSource: true, observedCondition: 'BROKEN', note: 'Duplicate' }),
    { statusCode: 409, code: 'INVALID_TRANSACTION_STATUS' }
  );

  // Recovery PENDING exceptional cancel when designated NVQLTS receiver is locked
  const uRecLockedSub = randomUUID();
  await db.$executeRaw`INSERT INTO auth.users (id) VALUES (${uRecLockedSub}::uuid) ON CONFLICT (id) DO NOTHING`;
  const uRecLocked = await db.user.create({
    data: {
      authUserId: uRecLockedSub,
      username: `${marker}_rec_locked`.toLowerCase(),
      email: `${marker}_rec_locked@example.test`.toLowerCase(),
      passwordHash: 'not-used',
      fullName: 'Locked Recovery NVQLTS',
      isActive: true,
    },
  });
  await grantEdge(uRecLocked.id, 'NVQLTS', 'asset.recovery.receive', 'LOCATION', { locationId: locWh1.id });
  const r2 = await svc.createRecovery(uMgrAll.id, {
    assetId: aRec.id.toString(),
    departmentId: null,
    locationId: locWh1.id.toString(),
    expectedReceiverId: uRecLocked.id.toString(),
    expectedHandoverAt: '2026-12-19T08:00:00Z',
    reason: 'Recovery exception cancel flow',
  });
  await svc.deliverRecovery(uMgrAll.id, BigInt(r2.id), { handoverBy: uCustA.id.toString(), expectedHandoverAt: '2026-12-19T09:00:00Z' });
  await db.user.update({ where: { id: uRecLocked.id }, data: { isActive: false } });
  const rExCancel = await svc.cancelRecovery(uMgrAll.id, BigInt(r2.id), {
    reason: 'Recovery receiver locked',
    exceptionCategory: 'RECEIVER_LOCKED',
    physicalVerification: { verifiedAtSource: true, observedCondition: 'BROKEN', note: 'Verified at Room A1' },
  });
  assert.equal(rExCancel.isExceptional, true);
  assert.equal(rExCancel.transaction.cancellation.exceptionCategory, 'RECEIVER_LOCKED');
});

test('MOV-PG-13: options include managers whose tree grant covers the source, without widening the actor scope', { skip }, async () => {
  const asset = await createTestAsset('OPTION-TREE');
  await grantEdge(uMgrLocWh1Wh2.id, 'NVQLTS', 'asset.transfer.deliver', 'LOCATION_TREE', { locationId: locCampus.id });
  const options = await svc.options(uMgrDeptAOnly.id, {
    operation: 'TRANSFER', target: 'deliverers', assetId: asset.id.toString(), page: 1, limit: 50,
  });
  assert.ok(options.data.some((row) => row.id === uMgrLocWh1Wh2.id.toString()), 'Tree-scoped deliverer covers source Room A1');
  // A caller cannot probe a source outside its own create scope, even if a candidate has broad authority.
  const outside = await createTestAsset('OPTION-OUT', { departmentId: deptB.id, locationId: locRoomB.id, custodianId: uRecvB.id });
  await assert.rejects(() => svc.options(uMgrDeptAOnly.id, {
    operation: 'TRANSFER', target: 'deliverers', assetId: outside.id.toString(), page: 1, limit: 50,
  }), { statusCode: 404, code: 'ASSET_NOT_FOUND' });
  // Reparenting takes effect on the next options request; no root-only approximation or cache.
  await db.location.update({ where: { id: locRoomA.id }, data: { parentId: null } });
  try {
    const after = await svc.options(uMgrDeptAOnly.id, {
      operation: 'TRANSFER', target: 'deliverers', assetId: asset.id.toString(), page: 1, limit: 50,
    });
    assert.ok(!after.data.some((row) => row.id === uMgrLocWh1Wh2.id.toString()));
  } finally {
    await db.location.update({ where: { id: locRoomA.id }, data: { parentId: locCampus.id } });
  }
});
