import '../allocation/register.mjs';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { Script, runInNewContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Prisma } from '@prisma/client';

const require = createRequire(import.meta.url);
const yaml = require('js-yaml');
const {
  CreateTransferSchema,
  PatchTransferSchema,
  DeliverTransferSchema,
  CreateRecoverySchema,
  PatchRecoverySchema,
  DeliverRecoverySchema,
  CancelMovementSchema,
  ReconcileMovementSchema,
  LocationChangeSchema,
  MovementListQuerySchema,
  UnifiedMovementHistoryQuerySchema,
  MovementOptionsQuerySchema,
} = require('../../src/modules/asset-movement/movement.schema.ts');
const {
  deriveBusinessState,
  businessStateWhere,
  assertTransferEligible,
  assertRecoveryEligible,
  assertLocationChangeEligible,
  assertTransferTargetChangesResponsibility,
  assertTransferExpectedReceiverMatchesCustodian,
  assertTransferInspectionBeforeDeliver,
  assertMovementReceiptPending,
  assertReconcilable,
  mapMovementPrismaError,
} = require('../../src/modules/asset-movement/movement.rules.ts');
const {
  mapMovementTransaction,
  mapMovementHistoryEntry,
} = require('../../src/modules/asset-movement/movement.mapper.ts');
const { RbacMovementPolicy } = require('../../src/modules/asset-movement/movement.policy.ts');
const { compileScopes } = require('../../src/lib/security/grants.ts');

test('MOV-UNIT-01: Strict Zod schemas reject forbidden fields, allocationType, assetId on PATCH, RETIREMENT, and excessive limits', () => {
  // Transfer create forbids allocationType / status / createdBy
  assert.equal(
    CreateTransferSchema.safeParse({
      assetId: '101',
      departmentId: '4',
      custodianId: '16',
      locationId: '9',
      reason: 'Move device',
    }).success,
    true
  );
  assert.equal(
    CreateTransferSchema.safeParse({
      assetId: '101',
      allocationType: 'DEPARTMENT',
      departmentId: '4',
      custodianId: '16',
      locationId: '9',
      reason: 'Move device',
    }).success,
    false
  );
  assert.equal(
    CreateTransferSchema.safeParse({
      assetId: '101',
      departmentId: '4',
      custodianId: '16',
      locationId: '9',
      reason: '   ',
    }).success,
    false
  );

  // PATCH rejects empty body and assetId changes
  assert.equal(PatchTransferSchema.safeParse({}).success, false);
  assert.equal(PatchTransferSchema.safeParse({ assetId: '202', reason: 'Change' }).success, false);
  assert.equal(PatchRecoverySchema.safeParse({ assetId: '202' }).success, false);
  assert.equal(PatchRecoverySchema.safeParse({ custodianId: '15' }).success, false);

  // Recovery create requires expectedHandoverAt & reason; forbids custodianId & allocationType
  assert.equal(
    CreateRecoverySchema.safeParse({
      assetId: '102',
      departmentId: null,
      locationId: '5',
      expectedReceiverId: '10',
      expectedHandoverAt: '2026-12-10T02:00:00Z',
      reason: 'Recover broken device',
    }).success,
    true
  );
  assert.equal(
    CreateRecoverySchema.safeParse({
      assetId: '102',
      departmentId: null,
      locationId: '5',
      expectedReceiverId: '10',
      reason: 'Missing handover date',
    }).success,
    false
  );

  // Deliver schemas
  assert.equal(
    DeliverTransferSchema.safeParse({
      handoverBy: '15',
      expectedHandoverAt: '2026-12-10T02:00:00Z',
      inspection: { result: 'ELIGIBLE_FOR_TRANSFER', note: 'Checked' },
    }).success,
    true
  );
  assert.equal(
    DeliverRecoverySchema.safeParse({
      handoverBy: '15',
      expectedHandoverAt: '2026-12-10T02:00:00Z',
    }).success,
    true
  );

  // Cancel & Reconcile schemas
  assert.equal(
    CancelMovementSchema.safeParse({
      reason: 'Locked receiver',
      exceptionCategory: 'RECEIVER_LOCKED',
      physicalVerification: { verifiedAtSource: true, observedCondition: 'GOOD', note: 'Verified at room 201' },
    }).success,
    true
  );
  assert.equal(
    CancelMovementSchema.safeParse({
      reason: 'Bad verify',
      exceptionCategory: 'RECEIVER_LOCKED',
      physicalVerification: { verifiedAtSource: false, observedCondition: 'GOOD', note: 'Not verified' },
    }).success,
    false
  );
  assert.equal(
    ReconcileMovementSchema.safeParse({
      verifiedAtSource: true,
      observedCondition: 'DEGRADED',
      note: 'Asset still at source',
    }).success,
    true
  );
  assert.equal(
    ReconcileMovementSchema.safeParse({
      verifiedAtSource: false,
      observedCondition: 'DEGRADED',
      note: 'Cannot unlock',
    }).success,
    false
  );

  // Location change, list, history & options
  assert.equal(LocationChangeSchema.safeParse({ locationId: '12', reason: 'Move shelf' }).success, true);
  assert.equal(LocationChangeSchema.safeParse({ locationId: '12', reason: '' }).success, false);
  assert.equal(
    MovementListQuerySchema.safeParse({ fromDate: '2026-12-10T00:00:00Z', toDate: '2026-12-09T00:00:00Z' }).success,
    false
  );
  assert.equal(UnifiedMovementHistoryQuerySchema.safeParse({ transactionType: 'RETIREMENT' }).success, false);
  assert.equal(UnifiedMovementHistoryQuerySchema.safeParse({ transactionType: 'ALLOCATION' }).success, true);
  assert.equal(MovementOptionsQuerySchema.safeParse({ operation: 'RECOVERY', target: 'warehouses', limit: '51' }).success, false);
  assert.equal(MovementOptionsQuerySchema.safeParse({ operation: 'RECOVERY', target: 'warehouses', limit: '50' }).success, true);
});

test('MOV-UNIT-02: 5-state machine businessState derivation and SQL filter mapping', () => {
  assert.equal(deriveBusinessState('DRAFT', null), 'AWAITING_HANDOVER');
  assert.equal(deriveBusinessState('PENDING', null), 'AWAITING_RECEIPT');
  assert.equal(deriveBusinessState('PENDING', 'NOT_RECEIVED'), 'AWAITING_RECONCILIATION');
  assert.equal(deriveBusinessState('COMPLETED', 'RECEIVED'), 'COMPLETED');
  assert.equal(deriveBusinessState('CANCELLED', null), 'CANCELLED');
  assert.equal(deriveBusinessState('CANCELLED', 'NOT_RECEIVED'), 'CANCELLED');

  assert.deepEqual(businessStateWhere('AWAITING_HANDOVER'), { status: 'DRAFT', receiptResult: null });
  assert.deepEqual(businessStateWhere('AWAITING_RECEIPT'), { status: 'PENDING', receiptResult: null });
  assert.deepEqual(businessStateWhere('AWAITING_RECONCILIATION'), { status: 'PENDING', receiptResult: 'NOT_RECEIVED' });
  assert.deepEqual(businessStateWhere('COMPLETED'), { status: 'COMPLETED' });
  assert.deepEqual(businessStateWhere('CANCELLED'), { status: 'CANCELLED' });
});

test('MOV-UNIT-03: Eligibility, inspection, target change, and receipt/reconcile guards enforce DEC-BA-01..06', () => {
  // Transfer blocks BROKEN, IN_STOCK, missing custodian, pending
  assert.throws(
    () => assertTransferEligible({ deletedAt: null, lifecycleStatus: 'IN_USE', custodianId: 15n, conditionStatus: 'BROKEN' }, false),
    { statusCode: 422, code: 'ASSET_CONDITION_BLOCKED' }
  );
  assert.throws(
    () => assertTransferEligible({ deletedAt: null, lifecycleStatus: 'IN_STOCK', custodianId: null, conditionStatus: 'GOOD' }, false),
    { statusCode: 422, code: 'ASSET_NOT_ELIGIBLE' }
  );
  assert.throws(
    () => assertTransferEligible({ deletedAt: null, lifecycleStatus: 'IN_USE', custodianId: 15n, conditionStatus: 'GOOD' }, true),
    { statusCode: 409, code: 'ASSET_PENDING_TRANSACTION' }
  );

  // Recovery ALLOWS BROKEN, blocks IN_STOCK / pending
  assert.doesNotThrow(() =>
    assertRecoveryEligible({ deletedAt: null, lifecycleStatus: 'IN_USE', custodianId: 15n }, false)
  );
  assert.throws(
    () => assertRecoveryEligible({ deletedAt: null, lifecycleStatus: 'IN_STOCK', custodianId: null }, false),
    { statusCode: 422, code: 'ASSET_NOT_ELIGIBLE' }
  );

  // Location change allows IN_STOCK & IN_USE, blocks RETIRED & pending
  assert.doesNotThrow(() => assertLocationChangeEligible({ deletedAt: null, lifecycleStatus: 'IN_STOCK' }, false));
  assert.doesNotThrow(() => assertLocationChangeEligible({ deletedAt: null, lifecycleStatus: 'IN_USE' }, false));
  assert.throws(
    () => assertLocationChangeEligible({ deletedAt: null, lifecycleStatus: 'RETIRED' }, false),
    { statusCode: 422, code: 'ASSET_NOT_ELIGIBLE' }
  );
  assert.throws(
    () => assertLocationChangeEligible({ deletedAt: null, lifecycleStatus: 'IN_STOCK' }, true),
    { statusCode: 409, code: 'ASSET_PENDING_TRANSACTION' }
  );

  // Location-only transfer rejected
  assert.throws(
    () => assertTransferTargetChangesResponsibility({ departmentId: 3n, custodianId: 15n }, 3n, 15n),
    { statusCode: 422, code: 'INVALID_MOVEMENT_TARGET' }
  );
  assert.doesNotThrow(() => assertTransferTargetChangesResponsibility({ departmentId: 3n, custodianId: 15n }, 3n, 16n));
  assert.doesNotThrow(() => assertTransferTargetChangesResponsibility({ departmentId: 3n, custodianId: 15n }, 4n, 15n));

  // expectedReceiverId === custodianId
  assert.throws(() => assertTransferExpectedReceiverMatchesCustodian(16n, 17n), { statusCode: 422, code: 'INVALID_MOVEMENT_TARGET' });
  assert.doesNotThrow(() => assertTransferExpectedReceiverMatchesCustodian(16n, 16n));

  // DEGRADED / UNKNOWN inspection guard
  assert.doesNotThrow(() => assertTransferInspectionBeforeDeliver('GOOD', null));
  assert.throws(() => assertTransferInspectionBeforeDeliver('DEGRADED', null), { statusCode: 422, code: 'INSPECTION_REQUIRED' });
  assert.throws(() => assertTransferInspectionBeforeDeliver('UNKNOWN', undefined), { statusCode: 422, code: 'INSPECTION_REQUIRED' });
  assert.throws(
    () => assertTransferInspectionBeforeDeliver('DEGRADED', { result: 'NOT_ELIGIBLE', note: 'Damaged' }),
    { statusCode: 422, code: 'INSPECTION_REQUIRED' }
  );
  assert.throws(
    () => assertTransferInspectionBeforeDeliver('GOOD', { result: 'NOT_ELIGIBLE' }),
    { statusCode: 422, code: 'INSPECTION_REQUIRED' }
  );
  assert.doesNotThrow(() =>
    assertTransferInspectionBeforeDeliver('DEGRADED', { result: 'ELIGIBLE_FOR_TRANSFER', note: 'OK' })
  );

  // Receipt & reconcile guards
  assert.throws(() => assertMovementReceiptPending({ status: 'PENDING', receiptResult: 'NOT_RECEIVED' }), {
    statusCode: 409,
    code: 'RECEIPT_ALREADY_CONFIRMED',
  });
  assert.throws(() => assertMovementReceiptPending({ status: 'DRAFT', receiptResult: null }), {
    statusCode: 409,
    code: 'INVALID_TRANSACTION_STATUS',
  });
  assert.doesNotThrow(() => assertReconcilable({ transactionType: 'TRANSFER', status: 'PENDING', receiptResult: 'NOT_RECEIVED' }));
  assert.throws(() => assertReconcilable({ transactionType: 'TRANSFER', status: 'PENDING', receiptResult: null }), {
    statusCode: 409,
    code: 'INVALID_TRANSACTION_STATUS',
  });
  assert.throws(() => assertReconcilable({ transactionType: 'ALLOCATION', status: 'PENDING', receiptResult: 'NOT_RECEIVED' }), {
    statusCode: 409,
    code: 'INVALID_TRANSACTION_STATUS',
  });
});

test('MOV-UNIT-04: mapMovementPrismaError distinguishes pending overlap trigger from transaction_code and other unique constraints', () => {
  const itemTriggerP2002 = new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: '6.19.3',
    meta: { modelName: 'AssetTransactionItem', target: null },
  });
  assert.equal(mapMovementPrismaError(itemTriggerP2002)?.code, 'ASSET_PENDING_TRANSACTION');
  assert.equal(mapMovementPrismaError(itemTriggerP2002)?.statusCode, 409);

  const headerTriggerP2002 = new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: '6.19.3',
    meta: { modelName: 'AssetTransaction', target: undefined },
  });
  assert.equal(mapMovementPrismaError(headerTriggerP2002)?.code, 'ASSET_PENDING_TRANSACTION');
  assert.equal(mapMovementPrismaError(headerTriggerP2002)?.statusCode, 409);

  const dupTxCodeP2002 = new Prisma.PrismaClientKnownRequestError('Unique constraint failed on transaction_code', {
    code: 'P2002',
    clientVersion: '6.19.3',
    meta: { modelName: 'AssetTransaction', target: ['transaction_code'] },
  });
  assert.equal(mapMovementPrismaError(dupTxCodeP2002)?.code, 'TRANSACTION_CONFLICT');

  for (const [modelName, target, message, expected] of [
    ['AssetTransaction', null, 'Unique constraint failed: asset_transactions_transaction_code_key', 'TRANSACTION_CONFLICT'],
    ['AssetTransactionItem', null, 'Unique constraint failed: asset_transaction_items_transaction_id_asset_id_key', 'TRANSACTION_CONFLICT'],
    ['AssetTransactionItem', ['transaction_id', 'asset_id'], 'Unique constraint failed', 'TRANSACTION_CONFLICT'],
    ['AssetTransactionItem', 'asset_movement_pending_asset_key', 'Unique constraint failed', 'ASSET_PENDING_TRANSACTION'],
    ['AssetTransaction', ['id'], 'Unique constraint failed', 'TRANSACTION_CONFLICT'],
  ]) {
    const error = new Prisma.PrismaClientKnownRequestError(message, {
      code: 'P2002', clientVersion: '6.19.3', meta: { modelName, target },
    });
    assert.equal(mapMovementPrismaError(error)?.code, expected);
  }

  const otherModelP2002 = new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: '6.19.3',
    meta: { modelName: 'PermissionScopeGrant', target: null },
  });
  assert.equal(mapMovementPrismaError(otherModelP2002)?.code, 'TRANSACTION_CONFLICT');

  const rawTrigger23505 = new Prisma.PrismaClientKnownRequestError('Raw query failed: Asset already has a PENDING transaction', {
    code: 'P2010',
    clientVersion: '6.19.3',
    meta: { code: '23505', message: 'ERROR: Asset already has a PENDING transaction (asset_movement_pending_asset_key)' },
  });
  assert.equal(mapMovementPrismaError(rawTrigger23505)?.code, 'ASSET_PENDING_TRANSACTION');

  const rawOther23505 = new Prisma.PrismaClientKnownRequestError('Raw query failed: duplicate key', {
    code: 'P2010',
    clientVersion: '6.19.3',
    meta: { code: '23505', message: 'duplicate key value violates unique constraint "asset_transactions_transaction_code_key"' },
  });
  assert.equal(mapMovementPrismaError(rawOther23505)?.code, 'TRANSACTION_CONFLICT');
  for (const message of ['duplicate key: permission_scope_grants', 'duplicate key', '']) {
    assert.equal(mapMovementPrismaError(new Prisma.PrismaClientKnownRequestError('Raw query failed', {
      code: 'P2010', clientVersion: '6.19.3', meta: { code: '23505', message },
    }))?.code, 'TRANSACTION_CONFLICT');
  }

  const deadlock = new Prisma.PrismaClientKnownRequestError('Deadlock detected', {
    code: 'P2010',
    clientVersion: '6.19.3',
    meta: { code: '40P01' },
  });
  assert.equal(mapMovementPrismaError(deadlock)?.code, 'TRANSACTION_CONFLICT');
  assert.equal(mapMovementPrismaError(deadlock)?.statusCode, 409);

  const isoError = new Prisma.PrismaClientKnownRequestError('Isolation error', {
    code: 'P2010',
    clientVersion: '6.19.3',
    meta: { code: '0A000' },
  });
  assert.equal(mapMovementPrismaError(isoError)?.code, 'INTERNAL_SERVER_ERROR');
  assert.equal(mapMovementPrismaError(isoError)?.statusCode, 500);
});

test('MOV-UNIT-05: Strict FULL vs PERSONAL redaction hides sensitive fields, audit metadata, and history events', () => {
  const now = new Date('2026-12-10T02:00:00Z');
  const entity = {
    id: 501n,
    transactionCode: 'DC-test-1',
    transactionType: 'TRANSFER',
    status: 'PENDING',
    allocationType: null,
    reason: 'Confidential internal reorganization',
    createdBy: 10n,
    creator: { id: 10n, fullName: 'Manager' },
    handoverBy: 11n,
    handover: { id: 11n, fullName: 'Deliverer' },
    expectedReceiverId: 16n,
    expectedReceiver: { id: 16n, fullName: 'Receiver B' },
    respondedBy: 16n,
    responder: { id: 16n, fullName: 'Receiver B' },
    receivedBy: null,
    receiver: null,
    completedBy: null,
    completer: null,
    reconciledBy: null,
    reconciler: null,
    reconciledAt: null,
    reconcileNote: null,
    cancelledBy: null,
    canceller: null,
    cancelledAt: null,
    cancelReason: null,
    exceptionCategory: null,
    receiptResult: 'NOT_RECEIVED',
    receiptNote: 'Missing power adapter',
    expectedHandoverAt: now,
    respondedAt: now,
    receivedAt: null,
    completedAt: null,
    createdAt: now,
    updatedAt: now,
    items: [
      {
        id: 701n,
        assetId: 101n,
        asset: {
          id: 101n,
          assetCode: 'TS000101',
          assetName: 'Camera IP',
          serialNumber: 'SN-101',
          lifecycleStatus: 'IN_USE',
          conditionStatus: 'DEGRADED',
          model: { id: 12n, modelName: 'DS-2CD', category: { id: 2n, categoryName: 'Camera' } },
        },
        fromDepartmentId: 3n,
        fromDepartment: { id: 3n, departmentName: 'Dept A' },
        toDepartmentId: 4n,
        toDepartment: { id: 4n, departmentName: 'Dept B' },
        fromLocationId: 8n,
        fromLocation: { id: 8n, locationName: 'Room A' },
        toLocationId: 9n,
        toLocation: { id: 9n, locationName: 'Room B' },
        fromCustodianId: 15n,
        fromCustodian: { id: 15n, fullName: 'Custodian A' },
        toCustodianId: 16n,
        toCustodian: { id: 16n, fullName: 'Receiver B' },
        conditionAfter: 'DEGRADED',
        inspectedBy: 10n,
        inspector: { id: 10n, fullName: 'Manager' },
        inspectedAt: now,
        inspectionResult: 'ELIGIBLE_FOR_TRANSFER',
        inspectionNote: 'Checked OK',
        note: 'Internal item note',
      },
    ],
  };

  // FULL without asset.read hides nested asset & warnings, keeps full ticket & inspection
  const fullNoAssetRead = mapMovementTransaction(entity, { visibility: 'FULL', actorId: 10n, readableAssetIds: new Set() });
  assert.equal(fullNoAssetRead.visibility, 'FULL');
  assert.equal(fullNoAssetRead.businessState, 'AWAITING_RECONCILIATION');
  assert.equal(fullNoAssetRead.reason, 'Confidential internal reorganization');
  assert.equal(fullNoAssetRead.asset, null);
  assert.deepEqual(fullNoAssetRead.items[0].warnings, []);
  assert.equal(fullNoAssetRead.inspection.result, 'ELIGIBLE_FOR_TRANSFER');

  // PERSONAL as source custodian (15n): sees own from.location/custodian ONLY; to.*, department*, reason, inspection, receiptNote redacted!
  const personalSource = mapMovementTransaction(entity, { visibility: 'PERSONAL', actorId: 15n });
  assert.equal(personalSource.visibility, 'PERSONAL');
  assert.equal(personalSource.reason, null);
  assert.equal(personalSource.inspection, null);
  assert.equal(personalSource.receiptNote, null);
  assert.equal(personalSource.expectedReceiverId, null);
  assert.equal(personalSource.from.departmentId, null);
  assert.equal(personalSource.from.locationId, '8');
  assert.equal(personalSource.from.custodianId, '15');
  assert.equal(personalSource.to.departmentId, null);
  assert.equal(personalSource.to.locationId, null);
  assert.equal(personalSource.to.custodianId, null);
  assert.equal(personalSource.designatedRecipient, null);

  // PERSONAL as designated recipient (16n): sees to.location/custodian, designatedRecipient, receiptNote; from.* & department* redacted!
  const personalRecipient = mapMovementHistoryEntry(
    entity,
    { visibility: 'PERSONAL', actorId: 16n },
    [{ id: 1n, referenceId: 501n, eventType: 'TRANSFERRED', oldValue: '{}', newValue: '{}', changedBy: 16n, actor: { id: 16n, fullName: 'Receiver B' }, createdAt: now }]
  );
  assert.equal(personalRecipient.to.locationId, '9');
  assert.equal(personalRecipient.to.departmentId, null);
  assert.equal(personalRecipient.from.locationId, null);
  assert.equal(personalRecipient.from.custodianId, null);
  assert.equal(personalRecipient.receiptNote, 'Missing power adapter');
  assert.deepEqual(personalRecipient.events, []);
});

test('MOV-UNIT-06: Policy enforces LOCATION scope for null-department/IN_STOCK relocation and source+destination coverage', () => {
  const policy = new RbacMovementPolicy();
  const deptOnlyAccess = compileScopes(10n, { all: false, self: false, departments: [3n], locations: [] });
  const locAccess = compileScopes(10n, { all: false, self: false, departments: [], locations: [100n, 101n] });

  // IN_STOCK asset (dept=null) at loc 100 -> loc 101 (dept=null): DEPARTMENT-only DENIED; LOCATION(100,101) ALLOWED
  assert.throws(
    () =>
      policy.assertLocationChangeAuthorized(
        deptOnlyAccess,
        10n,
        { departmentId: null, locationId: 100n, custodianId: null },
        { id: 101n, departmentId: null }
      ),
    { statusCode: 403, code: 'FORBIDDEN' }
  );
  assert.doesNotThrow(() =>
    policy.assertLocationChangeAuthorized(
      locAccess,
      10n,
      { departmentId: null, locationId: 100n, custodianId: null },
      { id: 101n, departmentId: null }
    )
  );
  // Missing destination location 102 -> DENIED
  assert.throws(
    () =>
      policy.assertLocationChangeAuthorized(
        locAccess,
        10n,
        { departmentId: null, locationId: 100n, custodianId: null },
        { id: 102n, departmentId: null }
      ),
    { statusCode: 403, code: 'FORBIDDEN' }
  );
  // Recovery to null-department warehouse: DEPARTMENT-only DENIED; DEPARTMENT + LOCATION(warehouse) ALLOWED
  assert.throws(
    () =>
      policy.assertSourceAndDestinationCovered(
        deptOnlyAccess,
        10n,
        { departmentId: 3n, locationId: 8n, custodianId: 15n },
        { departmentId: null, locationId: 100n, custodianId: null }
      ),
    { statusCode: 403, code: 'FORBIDDEN' }
  );
  const deptAndWhAccess = compileScopes(10n, { all: false, self: false, departments: [3n], locations: [100n] });
  assert.doesNotThrow(() =>
    policy.assertSourceAndDestinationCovered(
      deptAndWhAccess,
      10n,
      { departmentId: 3n, locationId: 8n, custodianId: 15n },
      { departmentId: null, locationId: 100n, custodianId: null }
    )
  );
});

test('MOV-UNIT-07: Sprint 4 OpenAPI (22 operations) and Postman collection/environment pass security, script, and secret checks', () => {
  const spec = yaml.load(readFileSync(new URL('../../docs/api/openapi.yaml', import.meta.url), 'utf8'));
  const expectedOps = [
    ['get', '/api/assets/eligible-for-transfer'],
    ['post', '/api/transfers'],
    ['get', '/api/transfers'],
    ['get', '/api/transfers/{id}'],
    ['patch', '/api/transfers/{id}'],
    ['post', '/api/transfers/{id}/deliver'],
    ['post', '/api/transfers/{id}/cancel'],
    ['post', '/api/transfers/{id}/receipt'],
    ['get', '/api/assets/eligible-for-recovery'],
    ['post', '/api/recoveries'],
    ['get', '/api/recoveries'],
    ['get', '/api/recoveries/{id}'],
    ['patch', '/api/recoveries/{id}'],
    ['post', '/api/recoveries/{id}/deliver'],
    ['post', '/api/recoveries/{id}/cancel'],
    ['post', '/api/recoveries/{id}/receipt'],
    ['post', '/api/assets/{assetCode}/location-change'],
    ['get', '/api/assets/{assetCode}/transfer-history'],
    ['get', '/api/assets/{assetCode}/recovery-history'],
    ['get', '/api/assets/{assetCode}/movement-history'],
    ['post', '/api/movements/{id}/reconcile'],
    ['get', '/api/movements/options'],
  ];
  assert.equal(expectedOps.length, 22);
  for (const [m, p] of expectedOps) {
    const op = spec.paths[p]?.[m];
    assert.ok(op, `Missing OpenAPI operation ${m.toUpperCase()} ${p}`);
    assert.equal(op['x-implementation-status'], 'IMPLEMENTED');
    assert.ok(Array.isArray(op['x-required-permissions']) && op['x-required-permissions'].length >= 1);
  }

  const col = JSON.parse(readFileSync(new URL('../../postman/Asset-Movement-Sprint4-API.postman_collection.json', import.meta.url), 'utf8'));
  const env = JSON.parse(readFileSync(new URL('../../postman/IPS-Shared.template.json', import.meta.url), 'utf8'));
  const envMap = Object.fromEntries(env.values.map((v) => [v.key, v]));

  assert.equal(envMap.allowWriteTests.value, 'false');
  assert.equal(envMap.databaseIsolatedConfirmed.value, 'false');
  for (const v of env.values.filter((x) => /Token$/.test(x.key))) {
    assert.equal(v.value, '', `Token ${v.key} must be empty`);
    assert.equal(v.type, 'secret', `Token ${v.key} must be secret`);
  }

  const guardSrc = col.event[0].script.exec.join('\n');
  new Script(guardSrc);

  const items = col.item.flatMap((f) => f.item);
  assert.ok(items.length >= 22);
  const coveredSigs = new Set();
  for (const item of items) {
    for (const ev of item.event ?? []) new Script(ev.script.exec.join('\n'), { filename: item.name });
    assert.ok(!(item.request.header ?? []).some((h) => h.key.toLowerCase() === 'x-user-id'));
    for (const [, key] of JSON.stringify(item).matchAll(/\{\{(\w+)\}\}/g)) {
      assert.ok(envMap[key], `Undeclared Postman variable {{${key}}} in ${item.name}`);
    }
    const parts = item.request.url.path;
    const match = expectedOps.find(([m, p]) => {
      if (m !== item.request.method.toLowerCase()) return false;
      const segs = p.slice(1).split('/');
      return segs.length === parts.length && segs.every((s, i) => /^\{.+\}$/.test(s) || s === parts[i]);
    });
    assert.ok(match, `Postman item ${item.name} must map to one of the 22 Sprint 4 endpoints`);
    coveredSigs.add(`${match[0]} ${match[1]}`);
  }
  assert.equal(coveredSigs.size, 22, 'Sprint 4 Postman collection must cover all 22 endpoints');

  // Verify fail-closed write guard blocks writes by default
  const skippedErr = new Error('SKIPPED');
  const writeItem = items.find((i) => i.request.method === 'POST');
  const store = new Map(env.values.map((v) => [v.key, v.value]));
  store.set('nvqltsToken', 'offline.jwt.token');
  assert.throws(
    () =>
      runInNewContext(guardSrc, {
        pm: {
          variables: { get: (k) => store.get(k), unset() {} },
          request: { method: writeItem.request.method, auth: writeItem.request.auth, url: { toString: () => writeItem.request.url.raw } },
          execution: { skipRequest() { throw skippedErr; } },
        },
        console: { warn() {} },
        URL,
      }),
    (e) => e === skippedErr
  );
});
