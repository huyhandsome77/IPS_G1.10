import { randomUUID } from "node:crypto";
import { Prisma, type Asset, type PrismaClient } from "@prisma/client";
import { prisma } from "../../app/api/_lib/prisma";
import {
  AppError,
  BadRequestError,
  ConflictError,
  NotFoundError,
  UnprocessableEntityError,
} from "../../lib/errors";
import {
  isTransactionCoveredByFullScope,
  type Permission,
  type SecurityDb,
} from "../../lib/security/grants";
import { assertMovementReceiptActorMatchesExpected } from "../../lib/security/movement-contract";
import { serializePublic, type TicketVisibility } from "../asset-allocation/allocation.mapper";
import { ReceiptSchema, type Receipt } from "../asset-allocation/allocation.schema";
import { CancelMovementSchema, ReconcileMovementSchema } from "./movement.schema";
import {
  mapEligibleAsset,
  mapMovementHistoryEntry,
  mapMovementTransaction,
  movementInclude,
} from "./movement.mapper";
import { movementPolicy } from "./movement.policy";
import { movementRepository, type MovementRepository } from "./movement.repository";
import { NotificationService } from "../notifications/notification.service";
import type { ApprovedNotificationEvent } from "../notifications/notification.types";
import {
  assertDeliverableDraft,
  assertDraftEditable,
  assertLocationChangeEligible,
  assertMovementReceiptPending,
  assertReconcilable,
  assertRecoveryEligible,
  assertSourceSnapshotMatches,
  assertTransferEligible,
  assertTransferExpectedReceiverMatchesCustodian,
  assertTransferInspectionBeforeDeliver,
  assertTransferTargetChangesResponsibility,
  businessStateWhere,
  eligibleForRecoveryWhere,
  eligibleForTransferWhere,
  formatAssetSnapshot,
} from "./movement.rules";
import type {
  CancelMovementInput,
  CreateRecoveryInput,
  CreateTransferInput,
  DeliverRecoveryInput,
  DeliverTransferInput,
  LocationChangeInput,
  MovementEligibleQuery,
  MovementHistoryQuery,
  MovementListQuery,
  MovementOptionsQuery,
  PatchRecoveryInput,
  PatchTransferInput,
  ReconcileMovementInput,
  UnifiedMovementHistoryQuery,
} from "./movement.schema";
import type {
  ManagedMovementType,
  MovementAccess,
  MovementEntity,
  MovementPolicy,
} from "./movement.types";

const pagination = (q: { page: number; limit: number }, total: number) => ({
  page: q.page,
  limit: q.limit,
  total,
  totalPages: Math.ceil(total / q.limit),
});

const sourceFromAsset = (a: Asset) => ({
  fromDepartmentId: a.departmentId,
  fromLocationId: a.locationId,
  fromCustodianId: a.custodianId,
});

const HISTORY_EVENTS = ["ALLOCATED", "TRANSFERRED", "RECOVERED", "LOCATION_CHANGED", "RECONCILED"];

export class MovementService {
  constructor(
    private readonly db: PrismaClient = prisma,
    private readonly policy: MovementPolicy = movementPolicy,
    private readonly repo: MovementRepository = movementRepository,
    private readonly notifications: Pick<NotificationService, "emitForBusinessEvent"> = new NotificationService(db)
  ) {}

  private async notifyMovement(tx: Prisma.TransactionClient, actorId: bigint, headerId: bigint,
    type: ManagedMovementType, eventType: ApprovedNotificationEvent) {
    const result = await this.notifications.emitForBusinessEvent(tx, { eventType, referenceType: type, headerId, actorId });
    if (result.status === "SKIPPED") console.info("[notification]", { eventType, reason: result.reason });
  }

  async authorize(db: SecurityDb, actorId: bigint, permission: Permission): Promise<MovementAccess> {
    const access = await this.policy.authorize(db, actorId, permission);
    if (!access?.assets || !access?.transactions) {
      throw new AppError("Data scope is required.", 403, "AUTHORIZATION_NOT_CONFIGURED");
    }
    return access;
  }

  private transaction<T>(run: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.db.$transaction(run, {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      maxWait: 15000,
      timeout: 60000,
    });
  }

  private singleItem(t: MovementEntity) {
    if (t.items.length !== 1) {
      throw new ConflictError("Movement transaction must contain exactly one asset item.", "TRANSACTION_CONFLICT");
    }
    return t.items[0];
  }

  private classifyVisibility(actorId: bigint, access: MovementAccess, t: MovementEntity): TicketVisibility {
    if (!access.resolvedScope) return "FULL";
    return isTransactionCoveredByFullScope(actorId, access.resolvedScope, t.items) ? "FULL" : "PERSONAL";
  }

  private async resolveReadableAssetIds(
    db: SecurityDb,
    actorId: bigint,
    rows: ReadonlyArray<MovementEntity>
  ): Promise<ReadonlySet<bigint>> {
    const assetIds = [...new Set(rows.flatMap((row) => row.items.map((item) => item.assetId)))];
    if (!assetIds.length) return new Set<bigint>();
    const readAccess = await this.policy.tryAuthorize(db, actorId, "asset.read");
    if (!readAccess) return new Set<bigint>();
    const readable = await db.asset.findMany({
      where: { AND: [{ id: { in: assetIds } }, { deletedAt: null }, readAccess.assets] },
      select: { id: true },
    });
    return new Set(readable.map((a) => a.id));
  }

  private async mapTransactionsWithVisibility(
    db: SecurityDb,
    actorId: bigint,
    access: MovementAccess,
    rows: MovementEntity[]
  ) {
    const visibilities = rows.map((row) => this.classifyVisibility(actorId, access, row));
    const fullRows = rows.filter((_, index) => visibilities[index] === "FULL");
    const readableAssetIds = fullRows.length
      ? await this.resolveReadableAssetIds(db, actorId, fullRows)
      : new Set<bigint>();
    return rows.map((row, index) =>
      mapMovementTransaction(row, {
        visibility: visibilities[index],
        actorId,
        readableAssetIds,
      })
    );
  }

  private async getTransactionWithAccess(
    db: SecurityDb,
    actorId: bigint,
    permission: Permission,
    id: bigint,
    type: ManagedMovementType | null,
    options: { requireFull: boolean; notFoundCode: string }
  ): Promise<{ transaction: MovementEntity; access: MovementAccess }> {
    const access = await this.authorize(db, actorId, permission);
    const txScope = options.requireFull ? (access.fullTransactions ?? access.transactions) : access.transactions;
    const itemAssetScope = options.requireFull ? access.assets : (access.transactionAssets ?? access.assets);
    const typeFilter: Prisma.AssetTransactionWhereInput =
      type !== null ? { transactionType: type } : { transactionType: { in: ["TRANSFER", "RECOVERY"] } };

    const t = await this.repo.findTransactionById(db, {
      AND: [
        { id },
        typeFilter,
        txScope,
        { items: { every: { asset: itemAssetScope }, some: {} } },
      ],
    });
    if (!t) {
      throw new NotFoundError("Movement transaction not found in your scope.", options.notFoundCode);
    }
    return { transaction: t, access };
  }

  private async scopedAsset(
    tx: SecurityDb,
    actorId: bigint,
    permission: Permission,
    assetId: bigint,
    transactionId?: bigint
  ): Promise<{ asset: Asset; access: MovementAccess }> {
    const access = await this.authorize(tx, actorId, permission);
    const scope =
      transactionId !== undefined && access.transactionAssets
        ? {
            AND: [
              access.transactionAssets,
              { transactionItems: { some: { transactionId, transaction: access.transactions } } },
            ],
          }
        : access.assets;
    const asset = await this.repo.findScopedAssetById(tx, assetId, scope);
    if (!asset) {
      throw new NotFoundError("Asset not found in your scope.", "ASSET_NOT_FOUND");
    }
    return { asset, access };
  }

  private async validateTransferTargets(
    tx: Prisma.TransactionClient,
    asset: Asset,
    departmentId: bigint | null,
    custodianId: bigint,
    locationId: bigint
  ) {
    assertTransferTargetChangesResponsibility(asset, departmentId, custodianId);

    const recipient = await tx.user.findFirst({
      where: { id: custodianId, isActive: true },
      select: { id: true, departmentId: true },
    });
    if (!recipient) {
      throw new UnprocessableEntityError("Transfer recipient is invalid or inactive.", "INVALID_RECIPIENT");
    }

    if (departmentId !== null) {
      const department = await tx.department.findFirst({
        where: { id: departmentId, isActive: true },
        select: { id: true },
      });
      if (!department) {
        throw new UnprocessableEntityError("Destination department is invalid or inactive.", "INVALID_DEPARTMENT");
      }
      if (recipient.departmentId !== departmentId) {
        throw new UnprocessableEntityError(
          "Recipient does not belong to the destination department.",
          "RECIPIENT_DEPARTMENT_MISMATCH"
        );
      }
    }

    const location = await tx.location.findFirst({
      where: { id: locationId, isActive: true },
      select: { id: true, departmentId: true, locationType: true },
    });
    if (!location) {
      throw new UnprocessableEntityError("Destination location is invalid or inactive.", "INVALID_LOCATION");
    }
    if (location.departmentId !== null && departmentId !== null && location.departmentId !== departmentId) {
      throw new UnprocessableEntityError(
        "Destination location belongs to a different department.",
        "INVALID_MOVEMENT_TARGET"
      );
    }

    await this.policy.assertReceiverAuthorized(tx, custodianId, "TRANSFER", {
      departmentId,
      locationId: location.id,
    });
  }

  private async validateRecoveryTargets(
    tx: Prisma.TransactionClient,
    departmentId: bigint | null,
    locationId: bigint,
    expectedReceiverId: bigint
  ) {
    if (departmentId !== null) {
      const department = await tx.department.findFirst({
        where: { id: departmentId, isActive: true },
        select: { id: true },
      });
      if (!department) {
        throw new UnprocessableEntityError("Destination department is invalid or inactive.", "INVALID_DEPARTMENT");
      }
    }

    const location = await tx.location.findFirst({
      where: { id: locationId, isActive: true },
      select: { id: true, departmentId: true, locationType: true },
    });
    if (!location) {
      throw new UnprocessableEntityError("Destination location is invalid or inactive.", "INVALID_LOCATION");
    }
    if (location.locationType !== "WAREHOUSE") {
      throw new UnprocessableEntityError(
        "Recovery destination location must be an active WAREHOUSE.",
        "INVALID_WAREHOUSE_LOCATION"
      );
    }
    if (location.departmentId !== null && departmentId !== null && location.departmentId !== departmentId) {
      throw new UnprocessableEntityError(
        "Destination warehouse belongs to a different department.",
        "INVALID_MOVEMENT_TARGET"
      );
    }

    await this.policy.assertReceiverAuthorized(tx, expectedReceiverId, "RECOVERY", {
      departmentId,
      locationId: location.id,
    });
  }

  // ==================== API-01 & API-06: ELIGIBLE LISTS ====================

  private async eligibleList(
    actorId: bigint,
    permission: "asset.transfer.create" | "asset.recovery.create",
    baseWhere: Prisma.AssetWhereInput,
    q: MovementEligibleQuery
  ) {
    const access = await this.authorize(this.db, actorId, permission);
    const where: Prisma.AssetWhereInput = {
      AND: [
        baseWhere,
        access.assets,
        {
          ...(q.categoryId ? { model: { categoryId: BigInt(q.categoryId) } } : {}),
          ...(q.modelId ? { modelId: BigInt(q.modelId) } : {}),
          ...(q.departmentId ? { departmentId: BigInt(q.departmentId) } : {}),
          ...(q.locationId ? { locationId: BigInt(q.locationId) } : {}),
          ...(q.custodianId ? { custodianId: BigInt(q.custodianId) } : {}),
          ...(q.conditionStatus ? { conditionStatus: q.conditionStatus } : {}),
          ...(q.search
            ? {
                OR: [
                  { assetCode: { contains: q.search, mode: "insensitive" as const } },
                  { assetName: { contains: q.search, mode: "insensitive" as const } },
                  { serialNumber: { contains: q.search, mode: "insensitive" as const } },
                ],
              }
            : {}),
        },
      ],
    };

    const [rows, total] = await this.repo.findEligibleAssetsPaginated(
      this.db,
      where,
      (q.page - 1) * q.limit,
      q.limit
    );
    return {
      data: rows.map(mapEligibleAsset),
      pagination: pagination(q, total),
    };
  }

  async eligibleForTransfer(actorId: bigint, q: MovementEligibleQuery) {
    return this.eligibleList(actorId, "asset.transfer.create", eligibleForTransferWhere(), q);
  }

  async eligibleForRecovery(actorId: bigint, q: MovementEligibleQuery) {
    return this.eligibleList(actorId, "asset.recovery.create", eligibleForRecoveryWhere(), q);
  }

  // ==================== API-02: POST /api/transfers (DRAFT) ====================

  async createTransfer(actorId: bigint, dto: CreateTransferInput) {
    const assetId = BigInt(dto.assetId);
    const departmentId = dto.departmentId !== null ? BigInt(dto.departmentId) : null;
    const custodianId = BigInt(dto.custodianId);
    const locationId = BigInt(dto.locationId);
    assertTransferExpectedReceiverMatchesCustodian(
      custodianId,
      dto.expectedReceiverId !== undefined ? BigInt(dto.expectedReceiverId) : undefined
    );

    return this.transaction(async (tx) => {
      await this.repo.lockAsset(tx, assetId);
      const { asset, access } = await this.scopedAsset(tx, actorId, "asset.transfer.create", assetId);
      const hasPending = await this.repo.hasGlobalPendingConflict(tx, asset.id);
      assertTransferEligible(asset, hasPending);

      await this.validateTransferTargets(tx, asset, departmentId, custodianId, locationId);

      // Verify FULL source + destination scope BEFORE persisting.
      this.policy.assertSourceAndDestinationCovered(
        access,
        actorId,
        { departmentId: asset.departmentId, locationId: asset.locationId, custodianId: asset.custodianId },
        { departmentId, locationId, custodianId }
      );

      const created = await tx.assetTransaction.create({
        data: {
          transactionCode: `DC-${randomUUID()}`,
          transactionType: "TRANSFER",
          status: "DRAFT",
          allocationType: null,
          reason: dto.reason,
          createdBy: actorId,
          expectedReceiverId: custodianId,
          expectedHandoverAt: dto.expectedHandoverAt ? new Date(dto.expectedHandoverAt) : null,
          items: {
            create: {
              assetId: asset.id,
              ...sourceFromAsset(asset),
              toDepartmentId: departmentId,
              toLocationId: locationId,
              toCustodianId: custodianId,
              note: dto.note ?? null,
            },
          },
        },
        include: movementInclude,
      });

      const { transaction, access: postAccess } = await this.getTransactionWithAccess(
        tx,
        actorId,
        "asset.transfer.create",
        created.id,
        "TRANSFER",
        { requireFull: true, notFoundCode: "TRANSFER_NOT_FOUND" }
      );
      const [mapped] = await this.mapTransactionsWithVisibility(tx, actorId, postAccess, [transaction]);
      return mapped;
    });
  }

  // ==================== API-07: POST /api/recoveries (DRAFT) ====================

  async createRecovery(actorId: bigint, dto: CreateRecoveryInput) {
    const assetId = BigInt(dto.assetId);
    const departmentId = dto.departmentId !== null ? BigInt(dto.departmentId) : null;
    const locationId = BigInt(dto.locationId);
    const expectedReceiverId = BigInt(dto.expectedReceiverId);

    return this.transaction(async (tx) => {
      await this.repo.lockAsset(tx, assetId);
      const { asset, access } = await this.scopedAsset(tx, actorId, "asset.recovery.create", assetId);
      const hasPending = await this.repo.hasGlobalPendingConflict(tx, asset.id);
      assertRecoveryEligible(asset, hasPending);

      await this.validateRecoveryTargets(tx, departmentId, locationId, expectedReceiverId);

      // Verify FULL source + destination scope (for departmentId=null warehouse, requires LOCATION/LOCATION_TREE or ALL).
      this.policy.assertSourceAndDestinationCovered(
        access,
        actorId,
        { departmentId: asset.departmentId, locationId: asset.locationId, custodianId: asset.custodianId },
        { departmentId, locationId, custodianId: null }
      );

      const created = await tx.assetTransaction.create({
        data: {
          transactionCode: `TH-${randomUUID()}`,
          transactionType: "RECOVERY",
          status: "DRAFT",
          allocationType: null,
          reason: dto.reason,
          createdBy: actorId,
          expectedReceiverId,
          expectedHandoverAt: new Date(dto.expectedHandoverAt),
          items: {
            create: {
              assetId: asset.id,
              ...sourceFromAsset(asset),
              toDepartmentId: departmentId,
              toLocationId: locationId,
              toCustodianId: null,
              note: dto.note ?? null,
            },
          },
        },
        include: movementInclude,
      });

      const { transaction, access: postAccess } = await this.getTransactionWithAccess(
        tx,
        actorId,
        "asset.recovery.create",
        created.id,
        "RECOVERY",
        { requireFull: true, notFoundCode: "RECOVERY_NOT_FOUND" }
      );
      const [mapped] = await this.mapTransactionsWithVisibility(tx, actorId, postAccess, [transaction]);
      return mapped;
    });
  }

  // ==================== API-03, API-04, API-08, API-09: LIST & DETAIL ====================

  private async listMovements(
    actorId: bigint,
    type: ManagedMovementType,
    permission: "asset.transfer.read" | "asset.recovery.read",
    q: MovementListQuery
  ) {
    const access = await this.authorize(this.db, actorId, permission);
    const fullScope = access.fullTransactions ?? access.transactions;

    const itemFilter: Prisma.AssetTransactionItemWhereInput = {
      ...(q.assetId ? { assetId: BigInt(q.assetId) } : {}),
      ...(q.assetCode ? { asset: { assetCode: { equals: q.assetCode, mode: "insensitive" } } } : {}),
    };

    // DEC-FE-03 Anti-inference: departmentId filter ONLY matches FULL tickets.
    const departmentFilter: Prisma.AssetTransactionWhereInput[] = q.departmentId
      ? [
          {
            AND: [
              fullScope,
              {
                items: {
                  some: {
                    OR: [
                      { fromDepartmentId: BigInt(q.departmentId) },
                      { toDepartmentId: BigInt(q.departmentId) },
                    ],
                  },
                },
              },
            ],
          },
        ]
      : [];

    // DEC-FE-03 Anti-inference: custodianId for another user ONLY matches FULL tickets
    // (or destination toCustodianId where caller is the designated handoverBy).
    const custodianFilter: Prisma.AssetTransactionWhereInput[] = q.custodianId
      ? (() => {
          const targetId = BigInt(q.custodianId);
          if (targetId === actorId) {
            return [
              {
                OR: [
                  { expectedReceiverId: targetId },
                  { items: { some: { OR: [{ fromCustodianId: targetId }, { toCustodianId: targetId }] } } },
                ],
              },
            ];
          }
          return [
            {
              OR: [
                {
                  AND: [
                    fullScope,
                    {
                      OR: [
                        { expectedReceiverId: targetId },
                        { items: { some: { OR: [{ fromCustodianId: targetId }, { toCustodianId: targetId }] } } },
                      ],
                    },
                  ],
                },
                {
                  AND: [
                    { handoverBy: actorId },
                    { OR: [{ expectedReceiverId: targetId }, { items: { some: { toCustodianId: targetId } } }] },
                  ],
                },
              ],
            },
          ];
        })()
      : [];

    const where: Prisma.AssetTransactionWhereInput = {
      AND: [
        {
          transactionType: type,
          ...(q.status ? { status: q.status } : {}),
          ...(q.receiptResult ? { receiptResult: q.receiptResult } : {}),
          ...(q.businessState ? businessStateWhere(q.businessState) : {}),
          createdAt: {
            ...(q.fromDate ? { gte: new Date(q.fromDate) } : {}),
            ...(q.toDate ? { lt: new Date(q.toDate) } : {}),
          },
        },
        access.transactions,
        { items: { some: itemFilter, every: { asset: access.transactionAssets ?? access.assets } } },
        ...departmentFilter,
        ...custodianFilter,
        ...(q.search
          ? [
              {
                OR: [
                  { transactionCode: { contains: q.search, mode: "insensitive" as const } },
                  {
                    items: {
                      some: {
                        asset: {
                          OR: [
                            { assetCode: { contains: q.search, mode: "insensitive" as const } },
                            { assetName: { contains: q.search, mode: "insensitive" as const } },
                          ],
                        },
                      },
                    },
                  },
                ],
              },
            ]
          : []),
      ],
    };

    const [rows, total] = await this.repo.findTransactionsPaginated(
      this.db,
      where,
      [{ createdAt: "desc" }, { id: "desc" }],
      (q.page - 1) * q.limit,
      q.limit
    );
    const data = await this.mapTransactionsWithVisibility(this.db, actorId, access, rows);
    return { data, pagination: pagination(q, total) };
  }

  async listTransfers(actorId: bigint, q: MovementListQuery) {
    return this.listMovements(actorId, "TRANSFER", "asset.transfer.read", q);
  }

  async listRecoveries(actorId: bigint, q: MovementListQuery) {
    return this.listMovements(actorId, "RECOVERY", "asset.recovery.read", q);
  }

  async detailTransfer(actorId: bigint, id: bigint) {
    const { transaction, access } = await this.getTransactionWithAccess(
      this.db,
      actorId,
      "asset.transfer.read",
      id,
      "TRANSFER",
      { requireFull: false, notFoundCode: "TRANSFER_NOT_FOUND" }
    );
    const [mapped] = await this.mapTransactionsWithVisibility(this.db, actorId, access, [transaction]);
    return mapped;
  }

  async detailRecovery(actorId: bigint, id: bigint) {
    const { transaction, access } = await this.getTransactionWithAccess(
      this.db,
      actorId,
      "asset.recovery.read",
      id,
      "RECOVERY",
      { requireFull: false, notFoundCode: "RECOVERY_NOT_FOUND" }
    );
    const [mapped] = await this.mapTransactionsWithVisibility(this.db, actorId, access, [transaction]);
    return mapped;
  }

  // ==================== API-15: PATCH /api/transfers/{id} ====================

  async patchTransfer(actorId: bigint, id: bigint, dto: PatchTransferInput) {
    return this.transaction(async (tx) => {
      await this.repo.lockHeader(tx, id);
      const pre = await this.getTransactionWithAccess(
        tx,
        actorId,
        "asset.transfer.update",
        id,
        "TRANSFER",
        { requireFull: true, notFoundCode: "TRANSFER_NOT_FOUND" }
      );
      await this.repo.lockAsset(tx, this.singleItem(pre.transaction).assetId);

      const { transaction: t, access } = await this.getTransactionWithAccess(
        tx,
        actorId,
        "asset.transfer.update",
        id,
        "TRANSFER",
        { requireFull: true, notFoundCode: "TRANSFER_NOT_FOUND" }
      );
      assertDraftEditable(t);
      const item = this.singleItem(t);
      const { asset } = await this.scopedAsset(tx, actorId, "asset.transfer.update", item.assetId);

      const nextDepartmentId =
        dto.departmentId !== undefined
          ? dto.departmentId !== null
            ? BigInt(dto.departmentId)
            : null
          : item.toDepartmentId;
      const nextCustodianId = dto.custodianId !== undefined ? BigInt(dto.custodianId) : item.toCustodianId;
      const nextLocationId = dto.locationId !== undefined ? BigInt(dto.locationId) : item.toLocationId;

      if (nextCustodianId === null || nextLocationId === null) {
        throw new ConflictError("Transfer destination is incomplete.", "TRANSACTION_CONFLICT");
      }

      assertTransferExpectedReceiverMatchesCustodian(
        nextCustodianId,
        dto.expectedReceiverId !== undefined ? BigInt(dto.expectedReceiverId) : undefined
      );

      await this.validateTransferTargets(tx, asset, nextDepartmentId, nextCustodianId, nextLocationId);

      // Verify FULL source + NEW destination scope BEFORE updating.
      this.policy.assertSourceAndDestinationCovered(
        access,
        actorId,
        { departmentId: item.fromDepartmentId, locationId: item.fromLocationId, custodianId: item.fromCustodianId },
        { departmentId: nextDepartmentId, locationId: nextLocationId, custodianId: nextCustodianId }
      );

      await tx.assetTransactionItem.update({
        where: { id: item.id },
        data: {
          toDepartmentId: nextDepartmentId,
          toLocationId: nextLocationId,
          toCustodianId: nextCustodianId,
          ...(dto.note !== undefined ? { note: dto.note } : {}),
        },
      });
      await tx.assetTransaction.update({
        where: { id },
        data: {
          expectedReceiverId: nextCustodianId,
          ...(dto.expectedHandoverAt !== undefined
            ? { expectedHandoverAt: dto.expectedHandoverAt ? new Date(dto.expectedHandoverAt) : null }
            : {}),
          ...(dto.reason !== undefined ? { reason: dto.reason } : {}),
        },
      });

      const { transaction: updated, access: postAccess } = await this.getTransactionWithAccess(
        tx,
        actorId,
        "asset.transfer.update",
        id,
        "TRANSFER",
        { requireFull: true, notFoundCode: "TRANSFER_NOT_FOUND" }
      );
      const [mapped] = await this.mapTransactionsWithVisibility(tx, actorId, postAccess, [updated]);
      return mapped;
    });
  }

  // ==================== API-18: PATCH /api/recoveries/{id} ====================

  async patchRecovery(actorId: bigint, id: bigint, dto: PatchRecoveryInput) {
    return this.transaction(async (tx) => {
      await this.repo.lockHeader(tx, id);
      const pre = await this.getTransactionWithAccess(
        tx,
        actorId,
        "asset.recovery.update",
        id,
        "RECOVERY",
        { requireFull: true, notFoundCode: "RECOVERY_NOT_FOUND" }
      );
      await this.repo.lockAsset(tx, this.singleItem(pre.transaction).assetId);

      const { transaction: t, access } = await this.getTransactionWithAccess(
        tx,
        actorId,
        "asset.recovery.update",
        id,
        "RECOVERY",
        { requireFull: true, notFoundCode: "RECOVERY_NOT_FOUND" }
      );
      assertDraftEditable(t);
      const item = this.singleItem(t);
      await this.scopedAsset(tx, actorId, "asset.recovery.update", item.assetId);

      const nextDepartmentId =
        dto.departmentId !== undefined
          ? dto.departmentId !== null
            ? BigInt(dto.departmentId)
            : null
          : item.toDepartmentId;
      const nextLocationId = dto.locationId !== undefined ? BigInt(dto.locationId) : item.toLocationId;
      const nextReceiverId =
        dto.expectedReceiverId !== undefined ? BigInt(dto.expectedReceiverId) : t.expectedReceiverId;

      if (nextLocationId === null || nextReceiverId === null) {
        throw new ConflictError("Recovery destination or expected receiver is incomplete.", "TRANSACTION_CONFLICT");
      }

      await this.validateRecoveryTargets(tx, nextDepartmentId, nextLocationId, nextReceiverId);

      this.policy.assertSourceAndDestinationCovered(
        access,
        actorId,
        { departmentId: item.fromDepartmentId, locationId: item.fromLocationId, custodianId: item.fromCustodianId },
        { departmentId: nextDepartmentId, locationId: nextLocationId, custodianId: null }
      );

      await tx.assetTransactionItem.update({
        where: { id: item.id },
        data: {
          toDepartmentId: nextDepartmentId,
          toLocationId: nextLocationId,
          toCustodianId: null,
          ...(dto.note !== undefined ? { note: dto.note } : {}),
        },
      });
      await tx.assetTransaction.update({
        where: { id },
        data: {
          expectedReceiverId: nextReceiverId,
          ...(dto.expectedHandoverAt !== undefined ? { expectedHandoverAt: new Date(dto.expectedHandoverAt) } : {}),
          ...(dto.reason !== undefined ? { reason: dto.reason } : {}),
        },
      });

      const { transaction: updated, access: postAccess } = await this.getTransactionWithAccess(
        tx,
        actorId,
        "asset.recovery.update",
        id,
        "RECOVERY",
        { requireFull: true, notFoundCode: "RECOVERY_NOT_FOUND" }
      );
      const [mapped] = await this.mapTransactionsWithVisibility(tx, actorId, postAccess, [updated]);
      return mapped;
    });
  }

  // ==================== API-16: POST /api/transfers/{id}/deliver ====================

  async deliverTransfer(actorId: bigint, id: bigint, dto: DeliverTransferInput) {
    const handoverBy = BigInt(dto.handoverBy);
    const expectedHandoverAt = new Date(dto.expectedHandoverAt);

    return this.transaction(async (tx) => {
      await this.repo.lockHeader(tx, id);
      const pre = await this.getTransactionWithAccess(
        tx,
        actorId,
        "asset.transfer.deliver",
        id,
        "TRANSFER",
        { requireFull: true, notFoundCode: "TRANSFER_NOT_FOUND" }
      );
      await this.repo.lockAsset(tx, this.singleItem(pre.transaction).assetId);

      const { transaction: t, access } = await this.getTransactionWithAccess(
        tx,
        actorId,
        "asset.transfer.deliver",
        id,
        "TRANSFER",
        { requireFull: true, notFoundCode: "TRANSFER_NOT_FOUND" }
      );
      assertDeliverableDraft(t);
      const item = this.singleItem(t);
      const { asset } = await this.scopedAsset(tx, actorId, "asset.transfer.deliver", item.assetId);

      const hasPending = await this.repo.hasGlobalPendingConflict(tx, asset.id, id);
      assertTransferEligible(asset, hasPending);
      assertTransferInspectionBeforeDeliver(asset.conditionStatus, dto.inspection);

      if (item.toLocationId === null || item.toCustodianId === null || t.expectedReceiverId === null) {
        throw new ConflictError("Transfer destination or receiver is incomplete.", "TRANSACTION_CONFLICT");
      }
      assertTransferExpectedReceiverMatchesCustodian(item.toCustodianId, t.expectedReceiverId);

      await this.validateTransferTargets(tx, asset, item.toDepartmentId, item.toCustodianId, item.toLocationId);
      await this.policy.assertDelivererAuthorized(tx, handoverBy, "TRANSFER", asset);

      // Re-verify FULL scope using refreshed CURRENT source snapshot and target.
      this.policy.assertSourceAndDestinationCovered(
        access,
        actorId,
        { departmentId: asset.departmentId, locationId: asset.locationId, custodianId: asset.custodianId },
        { departmentId: item.toDepartmentId, locationId: item.toLocationId, custodianId: item.toCustodianId }
      );

      const now = new Date();
      await tx.assetTransactionItem.update({
        where: { id: item.id },
        data: {
          ...sourceFromAsset(asset),
          ...(dto.inspection
            ? {
                inspectedBy: actorId,
                inspectedAt: now,
                inspectionResult: dto.inspection.result,
                inspectionNote: dto.inspection.note ?? null,
              }
            : {}),
        },
      });
      await tx.assetTransaction.update({
        where: { id },
        data: {
          status: "PENDING",
          handoverBy,
          expectedHandoverAt,
          updatedAt: now,
        },
      });

      const { transaction: delivered, access: postAccess } = await this.getTransactionWithAccess(
        tx,
        actorId,
        "asset.transfer.deliver",
        id,
        "TRANSFER",
        { requireFull: true, notFoundCode: "TRANSFER_NOT_FOUND" }
      );
      await this.notifyMovement(tx, actorId, delivered.id, "TRANSFER", "TRANSFER_HANDOVER_PENDING");
      const [mapped] = await this.mapTransactionsWithVisibility(tx, actorId, postAccess, [delivered]);
      return mapped;
    });
  }

  // ==================== API-19: POST /api/recoveries/{id}/deliver ====================

  async deliverRecovery(actorId: bigint, id: bigint, dto: DeliverRecoveryInput) {
    const handoverBy = BigInt(dto.handoverBy);
    const expectedHandoverAt = new Date(dto.expectedHandoverAt);

    return this.transaction(async (tx) => {
      await this.repo.lockHeader(tx, id);
      const pre = await this.getTransactionWithAccess(
        tx,
        actorId,
        "asset.recovery.deliver",
        id,
        "RECOVERY",
        { requireFull: true, notFoundCode: "RECOVERY_NOT_FOUND" }
      );
      await this.repo.lockAsset(tx, this.singleItem(pre.transaction).assetId);

      const { transaction: t, access } = await this.getTransactionWithAccess(
        tx,
        actorId,
        "asset.recovery.deliver",
        id,
        "RECOVERY",
        { requireFull: true, notFoundCode: "RECOVERY_NOT_FOUND" }
      );
      assertDeliverableDraft(t);
      const item = this.singleItem(t);
      const { asset } = await this.scopedAsset(tx, actorId, "asset.recovery.deliver", item.assetId);

      const hasPending = await this.repo.hasGlobalPendingConflict(tx, asset.id, id);
      assertRecoveryEligible(asset, hasPending);

      if (item.toLocationId === null || t.expectedReceiverId === null) {
        throw new ConflictError("Recovery destination or expected receiver is incomplete.", "TRANSACTION_CONFLICT");
      }

      await this.validateRecoveryTargets(tx, item.toDepartmentId, item.toLocationId, t.expectedReceiverId);
      await this.policy.assertDelivererAuthorized(tx, handoverBy, "RECOVERY", asset);

      this.policy.assertSourceAndDestinationCovered(
        access,
        actorId,
        { departmentId: asset.departmentId, locationId: asset.locationId, custodianId: asset.custodianId },
        { departmentId: item.toDepartmentId, locationId: item.toLocationId, custodianId: null }
      );

      const now = new Date();
      await tx.assetTransactionItem.update({
        where: { id: item.id },
        data: { ...sourceFromAsset(asset) },
      });
      await tx.assetTransaction.update({
        where: { id },
        data: {
          status: "PENDING",
          handoverBy,
          expectedHandoverAt,
          updatedAt: now,
        },
      });

      const { transaction: delivered, access: postAccess } = await this.getTransactionWithAccess(
        tx,
        actorId,
        "asset.recovery.deliver",
        id,
        "RECOVERY",
        { requireFull: true, notFoundCode: "RECOVERY_NOT_FOUND" }
      );
      await this.notifyMovement(tx, actorId, delivered.id, "RECOVERY", "RECOVERY_HANDOVER_PENDING");
      const [mapped] = await this.mapTransactionsWithVisibility(tx, actorId, postAccess, [delivered]);
      return mapped;
    });
  }

  // ==================== API-05 & API-10: RECEIPT ====================

  private async confirmReceipt(
    actorId: bigint,
    id: bigint,
    dto: Receipt,
    type: ManagedMovementType,
    permission: "asset.transfer.receive" | "asset.recovery.receive",
    notFoundCode: string
  ) {
    dto = ReceiptSchema.parse(dto);
    return this.transaction(async (tx) => {
      await this.repo.lockHeader(tx, id);
      let { transaction: t, access } = await this.getTransactionWithAccess(
        tx,
        actorId,
        permission,
        id,
        type,
        { requireFull: false, notFoundCode }
      );
      await this.repo.lockAsset(tx, this.singleItem(t).assetId);

      ({ transaction: t, access } = await this.getTransactionWithAccess(
        tx,
        actorId,
        permission,
        id,
        type,
        { requireFull: false, notFoundCode }
      ));
      const item = this.singleItem(t);

      // Mandatory no-substitute receipt check (DEC-BA-01 / PERMISSION-MATRIX).
      assertMovementReceiptActorMatchesExpected(actorId, t.expectedReceiverId);
      assertMovementReceiptPending(t);

      const { asset } = await this.scopedAsset(tx, actorId, permission, item.assetId, id);
      assertSourceSnapshotMatches(asset, item);

      const now = new Date();
      if (dto.result === "RECEIVED") {
        const hasPending = await this.repo.hasGlobalPendingConflict(tx, asset.id, id);
        if (type === "TRANSFER") {
          assertTransferEligible(asset, hasPending);
          if (item.toLocationId === null || item.toCustodianId === null) {
            throw new ConflictError("Transfer destination is incomplete.", "TRANSACTION_CONFLICT");
          }
          assertTransferExpectedReceiverMatchesCustodian(item.toCustodianId, t.expectedReceiverId ?? undefined);
          await this.validateTransferTargets(tx, asset, item.toDepartmentId, item.toCustodianId, item.toLocationId);

          const updatedAsset = await tx.asset.update({
            where: { id: asset.id },
            data: {
              departmentId: item.toDepartmentId,
              locationId: item.toLocationId,
              custodianId: item.toCustodianId,
              lifecycleStatus: "IN_USE",
              updatedAt: now,
            },
          });
          await tx.assetHistory.create({
            data: {
              assetId: asset.id,
              changedBy: actorId,
              eventType: "TRANSFERRED",
              oldValue: formatAssetSnapshot(asset),
              newValue: formatAssetSnapshot(updatedAsset),
              referenceType: "ASSET_TRANSACTION",
              referenceId: id,
              createdAt: now,
            },
          });
        } else {
          assertRecoveryEligible(asset, hasPending);
          if (item.toLocationId === null) {
            throw new ConflictError("Recovery warehouse destination is incomplete.", "TRANSACTION_CONFLICT");
          }
          await this.validateRecoveryTargets(tx, item.toDepartmentId, item.toLocationId, actorId);

          // DEC-BA-06: Recovery returns asset to IN_STOCK with custodianId = null;
          // NEVER transition to RETIRED and NEVER overwrite conditionStatus.
          const updatedAsset = await tx.asset.update({
            where: { id: asset.id },
            data: {
              departmentId: item.toDepartmentId,
              locationId: item.toLocationId,
              custodianId: null,
              lifecycleStatus: "IN_STOCK",
              updatedAt: now,
            },
          });
          await tx.assetHistory.create({
            data: {
              assetId: asset.id,
              changedBy: actorId,
              eventType: "RECOVERED",
              oldValue: formatAssetSnapshot(asset),
              newValue: formatAssetSnapshot(updatedAsset),
              referenceType: "ASSET_TRANSACTION",
              referenceId: id,
              createdAt: now,
            },
          });
        }
      }

      await tx.assetTransactionItem.update({
        where: { id: item.id },
        data: { conditionAfter: dto.conditionAfter ?? null },
      });

      // DEC-BA-01: NOT_RECEIVED keeps status = PENDING so PostgreSQL overlap trigger
      // continues locking the asset until NVQLTS completes reconciliation via API-21.
      const updated = await tx.assetTransaction.update({
        where: { id },
        data:
          dto.result === "RECEIVED"
            ? {
                status: "COMPLETED",
                receiptResult: "RECEIVED",
                receiptNote: dto.note ?? null,
                respondedBy: actorId,
                respondedAt: now,
                receivedBy: actorId,
                receivedAt: now,
                completedBy: actorId,
                completedAt: now,
                updatedAt: now,
              }
            : {
                status: "PENDING",
                receiptResult: "NOT_RECEIVED",
                receiptNote: dto.note ?? null,
                respondedBy: actorId,
                respondedAt: now,
                receivedBy: null,
                receivedAt: null,
                completedBy: null,
                completedAt: null,
                updatedAt: now,
              },
        include: movementInclude,
      });

      await this.notifyMovement(tx, actorId, updated.id, type,
        type === "TRANSFER"
          ? (dto.result === "RECEIVED" ? "TRANSFER_RECEIVED" : "TRANSFER_NOT_RECEIVED")
          : (dto.result === "RECEIVED" ? "RECOVERY_RECEIVED" : "RECOVERY_NOT_RECEIVED"));
      const [mapped] = await this.mapTransactionsWithVisibility(tx, actorId, access, [updated]);
      return mapped;
    });
  }

  async receiptTransfer(actorId: bigint, id: bigint, dto: Receipt) {
    return this.confirmReceipt(actorId, id, dto, "TRANSFER", "asset.transfer.receive", "TRANSFER_NOT_FOUND");
  }

  async receiptRecovery(actorId: bigint, id: bigint, dto: Receipt) {
    return this.confirmReceipt(actorId, id, dto, "RECOVERY", "asset.recovery.receive", "RECOVERY_NOT_FOUND");
  }

  // ==================== API-17 & API-20: CANCEL (NORMAL + EXCEPTIONAL) ====================

  private async cancelMovement(
    actorId: bigint,
    id: bigint,
    dto: CancelMovementInput,
    type: ManagedMovementType,
    permission: "asset.transfer.cancel" | "asset.recovery.cancel",
    notFoundCode: string
  ) {
    dto = CancelMovementSchema.parse(dto);
    return this.transaction(async (tx) => {
      await this.repo.lockHeader(tx, id);
      const pre = await this.getTransactionWithAccess(
        tx,
        actorId,
        permission,
        id,
        type,
        { requireFull: true, notFoundCode }
      );
      await this.repo.lockAsset(tx, this.singleItem(pre.transaction).assetId);

      const { transaction: t, access } = await this.getTransactionWithAccess(
        tx,
        actorId,
        permission,
        id,
        type,
        { requireFull: true, notFoundCode }
      );

      if (t.status === "PENDING" && t.receiptResult === "NOT_RECEIVED") {
        throw new ConflictError(
          "Transactions refused at receipt must be resolved via reconciliation (POST /api/movements/{id}/reconcile).",
          "RECONCILIATION_REQUIRED"
        );
      }
      if (t.status !== "DRAFT" && t.status !== "PENDING") {
        throw new ConflictError("Only DRAFT or awaiting-receipt PENDING transactions can be cancelled.", "INVALID_TRANSACTION_STATUS");
      }

      const item = this.singleItem(t);
      const { asset } = await this.scopedAsset(tx, actorId, permission, item.assetId);
      const now = new Date();

      if (t.status === "DRAFT") {
        if (dto.exceptionCategory !== undefined || dto.physicalVerification !== undefined) {
          throw new BadRequestError(
            "exceptionCategory and physicalVerification are only allowed when cancelling a PENDING transaction.",
            "VALIDATION_ERROR"
          );
        }

        const cancelled = await tx.assetTransaction.update({
          where: { id },
          data: {
            status: "CANCELLED",
            cancelledBy: actorId,
            cancelledAt: now,
            cancelReason: dto.reason,
            exceptionCategory: null,
            updatedAt: now,
          },
          include: movementInclude,
        });
        const [mapped] = await this.mapTransactionsWithVisibility(tx, actorId, access, [cancelled]);
        return { transaction: mapped, isExceptional: false };
      }

      // DEC-BA-05: Controlled exceptional cancellation for PENDING (receiptResult === null).
      if (!dto.exceptionCategory || !dto.physicalVerification) {
        throw new BadRequestError(
          "Cancelling a PENDING transaction requires both exceptionCategory and physicalVerification.",
          "VALIDATION_ERROR"
        );
      }

      assertSourceSnapshotMatches(asset, item);

      await this.policy.verifyExceptionCancelCondition(
        tx,
        type,
        t.expectedReceiverId,
        dto.exceptionCategory,
        item.toDepartmentId,
        item.toLocationId
      );

      const cancelled = await tx.assetTransaction.update({
        where: { id },
        data: {
          status: "CANCELLED",
          cancelledBy: actorId,
          cancelledAt: now,
          cancelReason: dto.reason,
          exceptionCategory: dto.exceptionCategory,
          updatedAt: now,
        },
        include: movementInclude,
      });

      await tx.assetHistory.create({
        data: {
          assetId: asset.id,
          changedBy: actorId,
          eventType: "RECONCILED",
          oldValue: formatAssetSnapshot(asset),
          newValue: JSON.stringify({
            action: "EXCEPTIONAL_CANCEL",
            exceptionCategory: dto.exceptionCategory,
            verifiedAtSource: dto.physicalVerification.verifiedAtSource,
            observedCondition: dto.physicalVerification.observedCondition,
            note: dto.physicalVerification.note,
            cancelReason: dto.reason,
          }),
          referenceType: "ASSET_TRANSACTION",
          referenceId: id,
          createdAt: now,
        },
      });

      const [mapped] = await this.mapTransactionsWithVisibility(tx, actorId, access, [cancelled]);
      return { transaction: mapped, isExceptional: true };
    });
  }

  async cancelTransfer(actorId: bigint, id: bigint, dto: CancelMovementInput) {
    return this.cancelMovement(actorId, id, dto, "TRANSFER", "asset.transfer.cancel", "TRANSFER_NOT_FOUND");
  }

  async cancelRecovery(actorId: bigint, id: bigint, dto: CancelMovementInput) {
    return this.cancelMovement(actorId, id, dto, "RECOVERY", "asset.recovery.cancel", "RECOVERY_NOT_FOUND");
  }

  // ==================== API-21: POST /api/movements/{id}/reconcile ====================

  async reconcile(actorId: bigint, id: bigint, dto: ReconcileMovementInput) {
    dto = ReconcileMovementSchema.parse(dto);
    return this.transaction(async (tx) => {
      await this.repo.lockHeader(tx, id);
      const pre = await this.getTransactionWithAccess(
        tx,
        actorId,
        "asset.movement.reconcile",
        id,
        null,
        { requireFull: true, notFoundCode: "TRANSACTION_NOT_FOUND" }
      );
      await this.repo.lockAsset(tx, this.singleItem(pre.transaction).assetId);

      const { transaction: t, access } = await this.getTransactionWithAccess(
        tx,
        actorId,
        "asset.movement.reconcile",
        id,
        null,
        { requireFull: true, notFoundCode: "TRANSACTION_NOT_FOUND" }
      );
      assertReconcilable(t);

      const item = this.singleItem(t);
      const { asset } = await this.scopedAsset(tx, actorId, "asset.movement.reconcile", item.assetId);
      assertSourceSnapshotMatches(asset, item);

      const now = new Date();
      // Preserve receipt_result='NOT_RECEIVED', receipt_note, responded_by/at verbatim.
      const reconciled = await tx.assetTransaction.update({
        where: { id },
        data: {
          status: "CANCELLED",
          reconciledBy: actorId,
          reconciledAt: now,
          reconcileNote: dto.note,
          updatedAt: now,
        },
        include: movementInclude,
      });

      await tx.assetHistory.create({
        data: {
          assetId: asset.id,
          changedBy: actorId,
          eventType: "RECONCILED",
          oldValue: formatAssetSnapshot(asset),
          newValue: JSON.stringify({
            verifiedAtSource: dto.verifiedAtSource,
            observedCondition: dto.observedCondition,
            reconcileNote: dto.note,
          }),
          referenceType: "ASSET_TRANSACTION",
          referenceId: id,
          createdAt: now,
        },
      });

      const [mapped] = await this.mapTransactionsWithVisibility(tx, actorId, access, [reconciled]);
      return mapped;
    });
  }

  // ==================== API-11: POST /api/assets/{assetCode}/location-change ====================

  async changeLocation(actorId: bigint, assetCode: string, dto: LocationChangeInput) {
    const toLocationId = BigInt(dto.locationId);

    return this.transaction(async (tx) => {
      const preAccess = await this.authorize(tx, actorId, "asset.relocation.create");
      const found = await this.repo.findScopedAssetByCode(tx, assetCode, preAccess.assets);
      if (!found) {
        throw new NotFoundError("Asset not found in your scope.", "ASSET_NOT_FOUND");
      }

      await this.repo.lockAsset(tx, found.id);
      const access = await this.authorize(tx, actorId, "asset.relocation.create");
      const asset = await this.repo.findScopedAssetById(tx, found.id, {
        AND: [{ deletedAt: null }, access.assets],
      });
      if (!asset) {
        throw new NotFoundError("Asset not found in your scope.", "ASSET_NOT_FOUND");
      }

      const toLocation = await tx.location.findFirst({
        where: { id: toLocationId, isActive: true },
        select: { id: true, departmentId: true, locationType: true },
      });
      if (!toLocation) {
        throw new UnprocessableEntityError("Destination location is invalid or inactive.", "INVALID_LOCATION");
      }

      // Enforce source + destination scope BEFORE revealing cross-department details.
      this.policy.assertLocationChangeAuthorized(access, actorId, asset, toLocation);

      const hasPending = await this.repo.hasGlobalPendingConflict(tx, asset.id);
      assertLocationChangeEligible(asset, hasPending);

      if (asset.locationId === toLocation.id) {
        throw new ConflictError("Asset is already at the target location.", "LOCATION_UNCHANGED");
      }

      // DEC-BA-06: Do not implicitly transfer department responsibility during location-change.
      if (asset.departmentId !== null && toLocation.departmentId !== null && toLocation.departmentId !== asset.departmentId) {
        throw new UnprocessableEntityError(
          "Destination location belongs to a different department; use a TRANSFER transaction to change department responsibility.",
          "INVALID_MOVEMENT_TARGET"
        );
      }

      const now = new Date();
      // Update ONLY assets.location_id (preserve departmentId, custodianId, lifecycleStatus, conditionStatus).
      const updatedAsset = await tx.asset.update({
        where: { id: asset.id },
        data: {
          locationId: toLocation.id,
          updatedAt: now,
        },
      });

      const created = await tx.assetTransaction.create({
        data: {
          transactionCode: `VT-${randomUUID()}`,
          transactionType: "LOCATION_CHANGE",
          status: "COMPLETED",
          allocationType: null,
          reason: dto.reason,
          createdBy: actorId,
          completedBy: actorId,
          completedAt: now,
          createdAt: now,
          updatedAt: now,
          items: {
            create: {
              assetId: asset.id,
              fromDepartmentId: asset.departmentId,
              fromLocationId: asset.locationId,
              fromCustodianId: asset.custodianId,
              toDepartmentId: asset.departmentId,
              toLocationId: toLocation.id,
              toCustodianId: asset.custodianId,
            },
          },
        },
        include: movementInclude,
      });

      await tx.assetHistory.create({
        data: {
          assetId: asset.id,
          changedBy: actorId,
          eventType: "LOCATION_CHANGED",
          oldValue: formatAssetSnapshot(asset),
          newValue: formatAssetSnapshot(updatedAsset),
          referenceType: "ASSET_TRANSACTION",
          referenceId: created.id,
          createdAt: now,
        },
      });

      const readableAssetIds = await this.resolveReadableAssetIds(tx, actorId, [created]);
      return mapMovementTransaction(created, {
        visibility: "FULL",
        actorId,
        readableAssetIds,
      });
    });
  }

  // ==================== API-12, API-13, API-14: HISTORIES ====================

  private async queryHistory(
    actorId: bigint,
    assetCode: string,
    q: MovementHistoryQuery & { transactionType?: "ALLOCATION" | "TRANSFER" | "RECOVERY" | "LOCATION_CHANGE" },
    fixedType?: "TRANSFER" | "RECOVERY"
  ) {
    const movementAccess = await this.authorize(this.db, actorId, "asset.movement.history.read");

    let allocationAccess: MovementAccess | null = null;
    if (!fixedType) {
      if (q.transactionType === "ALLOCATION") {
        // DEC-BA-08: Explicit ALLOCATION filter requires independent asset.allocation.history.read permission.
        allocationAccess = await this.authorize(this.db, actorId, "asset.allocation.history.read");
      } else if (q.transactionType === undefined) {
        // Unified history includes ALLOCATION ONLY when caller independently holds asset.allocation.history.read.
        allocationAccess = await this.policy.tryAuthorize(this.db, actorId, "asset.allocation.history.read");
      }
    }

    const visibleAssetOr: Prisma.AssetWhereInput[] = [];
    if (q.transactionType !== "ALLOCATION") {
      visibleAssetOr.push(movementAccess.assets);
      if (movementAccess.transactionAssets) visibleAssetOr.push(movementAccess.transactionAssets);
    }
    if (allocationAccess) {
      visibleAssetOr.push(allocationAccess.assets);
      if (allocationAccess.transactionAssets) visibleAssetOr.push(allocationAccess.transactionAssets);
    }

    const asset = await this.repo.findHistoryVisibleAssetByCode(this.db, assetCode, { OR: visibleAssetOr });
    if (!asset) {
      throw new NotFoundError("Asset not found in your scope.", "ASSET_NOT_FOUND");
    }

    const branches: Prisma.AssetTransactionWhereInput[] = [];
    if (fixedType) {
      branches.push({
        AND: [
          { transactionType: fixedType },
          movementAccess.transactions,
          { items: { some: { assetId: asset.id }, every: { asset: movementAccess.transactionAssets ?? movementAccess.assets } } },
        ],
      });
    } else if (q.transactionType === "ALLOCATION") {
      branches.push({
        AND: [
          { transactionType: "ALLOCATION" },
          allocationAccess!.transactions,
          { items: { some: { assetId: asset.id }, every: { asset: allocationAccess!.transactionAssets ?? allocationAccess!.assets } } },
        ],
      });
    } else if (q.transactionType !== undefined) {
      branches.push({
        AND: [
          { transactionType: q.transactionType },
          movementAccess.transactions,
          { items: { some: { assetId: asset.id }, every: { asset: movementAccess.transactionAssets ?? movementAccess.assets } } },
        ],
      });
    } else {
      branches.push({
        AND: [
          { transactionType: { in: ["TRANSFER", "RECOVERY", "LOCATION_CHANGE"] } },
          movementAccess.transactions,
          { items: { some: { assetId: asset.id }, every: { asset: movementAccess.transactionAssets ?? movementAccess.assets } } },
        ],
      });
      if (allocationAccess) {
        branches.push({
          AND: [
            { transactionType: "ALLOCATION" },
            allocationAccess.transactions,
            { items: { some: { assetId: asset.id }, every: { asset: allocationAccess.transactionAssets ?? allocationAccess.assets } } },
          ],
        });
      }
    }

    const where: Prisma.AssetTransactionWhereInput = {
      AND: [
        { OR: branches },
        {
          ...(q.status ? { status: q.status } : {}),
          createdAt: {
            ...(q.fromDate ? { gte: new Date(q.fromDate) } : {}),
            ...(q.toDate ? { lt: new Date(q.toDate) } : {}),
          },
        },
      ],
    };

    const [rows, total] = await this.repo.findTransactionsPaginated(
      this.db,
      where,
      [{ createdAt: q.sortOrder }, { id: q.sortOrder }],
      (q.page - 1) * q.limit,
      q.limit
    );

    const visibilities = rows.map((row) => {
      const rowAccess = row.transactionType === "ALLOCATION" && allocationAccess ? allocationAccess : movementAccess;
      return this.classifyVisibility(actorId, rowAccess, row);
    });

    const fullRows = rows.filter((_, index) => visibilities[index] === "FULL");
    const fullIds = fullRows.map((row) => row.id);

    const [events, readableAssetIds] = await Promise.all([
      fullIds.length ? this.repo.findHistoryEvents(this.db, asset.id, fullIds, HISTORY_EVENTS) : Promise.resolve([]),
      fullRows.length ? this.resolveReadableAssetIds(this.db, actorId, fullRows) : Promise.resolve(new Set<bigint>()),
    ]);

    return {
      data: {
        assetCode: asset.assetCode,
        namesAreCurrent: true,
        history: rows.map((row, index) =>
          mapMovementHistoryEntry(
            row,
            {
              visibility: visibilities[index],
              actorId,
              readableAssetIds,
            },
            events
          )
        ),
      },
      pagination: pagination(q, total),
    };
  }

  async transferHistory(actorId: bigint, assetCode: string, q: MovementHistoryQuery) {
    return this.queryHistory(actorId, assetCode, q, "TRANSFER");
  }

  async recoveryHistory(actorId: bigint, assetCode: string, q: MovementHistoryQuery) {
    return this.queryHistory(actorId, assetCode, q, "RECOVERY");
  }

  async movementHistory(actorId: bigint, assetCode: string, q: UnifiedMovementHistoryQuery) {
    return this.queryHistory(actorId, assetCode, q);
  }

  // ==================== API-22: GET /api/movements/options ====================

  private async authorizeOptionOperation(
    actorId: bigint,
    operation: MovementOptionsQuery["operation"]
  ): Promise<MovementAccess> {
    if (operation === "LOCATION_CHANGE") {
      return this.authorize(this.db, actorId, "asset.relocation.create");
    }
    const candidates: Permission[] =
      operation === "TRANSFER"
        ? ["asset.transfer.create", "asset.transfer.update", "asset.transfer.deliver"]
        : ["asset.recovery.create", "asset.recovery.update", "asset.recovery.deliver"];

    for (const permission of candidates) {
      const access = await this.policy.tryAuthorize(this.db, actorId, permission);
      if (access) return access;
    }
    throw new AppError("Permission is not granted for this movement operation.", 403, "FORBIDDEN");
  }

  async options(actorId: bigint, q: MovementOptionsQuery) {
    const access = await this.authorizeOptionOperation(actorId, q.operation);
    const scope = access.resolvedScope;
    if (!scope) {
      throw new AppError("Data scope is required.", 403, "AUTHORIZATION_NOT_CONFIGURED");
    }

    const skip = (q.page - 1) * q.limit;
    const deptFilter = q.departmentId ? BigInt(q.departmentId) : undefined;

    if (q.target === "departments") {
      const [rows, total] = await this.repo.findScopedDepartments(this.db, scope, q.search, skip, q.limit);
      return { data: serializePublic(rows), pagination: pagination(q, total) };
    }

    if (q.target === "locations" || q.target === "warehouses") {
      const [rows, total] = await this.repo.findScopedLocations(
        this.db,
        scope,
        {
          warehousesOnly: q.target === "warehouses",
          departmentId: deptFilter,
          search: q.search,
        },
        skip,
        q.limit
      );
      return { data: serializePublic(rows), pagination: pagination(q, total) };
    }

    if (q.operation === "LOCATION_CHANGE") {
      throw new BadRequestError(
        `Target '${q.target}' is not applicable to LOCATION_CHANGE.`,
        "VALIDATION_ERROR"
      );
    }

    if (q.target === "receivers") {
      const receivePermission: Permission =
        q.operation === "TRANSFER" ? "asset.transfer.receive" : "asset.recovery.receive";
      const allUsers = await this.repo.findActiveUserIdsWithPermission(this.db, receivePermission, {
        scope,
        departmentId: deptFilter,
        search: q.search,
        allowAllScopeGrant: q.operation === "RECOVERY",
      });
      const sliced = allUsers.slice(skip, skip + q.limit);
      return { data: serializePublic(sliced), pagination: pagination(q, allUsers.length) };
    }

    // target === "deliverers"
    const deliverPermission: Permission =
      q.operation === "TRANSFER" ? "asset.transfer.deliver" : "asset.recovery.deliver";

    const candidates = new Map<bigint, { id: bigint; fullName: string; departmentId: bigint | null }>();
    const searchLower = q.search?.trim().toLowerCase() ?? "";
    let sourceAsset: { departmentId: bigint | null; locationId: bigint | null } | undefined;

    if (q.assetId) {
      const asset = await this.repo.findScopedAssetById(this.db, BigInt(q.assetId), {
        AND: [{ deletedAt: null }, access.assets],
      });
      if (!asset) {
        throw new NotFoundError("Asset not found in your scope.", "ASSET_NOT_FOUND");
      }
      sourceAsset = { departmentId: asset.departmentId, locationId: asset.locationId };
      if (asset.custodianId !== null) {
        const custodian = await this.db.user.findFirst({
          where: { id: asset.custodianId, isActive: true },
          select: { id: true, fullName: true, departmentId: true },
        });
        if (
          custodian &&
          (deptFilter === undefined || custodian.departmentId === deptFilter) &&
          (!searchLower || custodian.fullName.toLowerCase().includes(searchLower))
        ) {
          const safeDeptId =
            !scope.all && custodian.departmentId !== null && !scope.departments.includes(custodian.departmentId)
              ? null
              : custodian.departmentId;
          candidates.set(custodian.id, { id: custodian.id, fullName: custodian.fullName, departmentId: safeDeptId });
        }
      }
    }

    const managers = await this.repo.findActiveUserIdsWithPermission(this.db, deliverPermission, {
      scope,
      departmentId: deptFilter,
      search: q.search,
      allowAllScopeGrant: false,
      sourceAsset,
    });
    for (const m of managers) {
      if (!candidates.has(m.id)) candidates.set(m.id, m);
    }

    const sorted = [...candidates.values()].sort((a, b) => {
      const cmp = a.fullName.localeCompare(b.fullName);
      return cmp !== 0 ? cmp : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
    const sliced = sorted.slice(skip, skip + q.limit);
    return { data: serializePublic(sliced), pagination: pagination(q, sorted.length) };
  }
}

export const movementService = new MovementService();
