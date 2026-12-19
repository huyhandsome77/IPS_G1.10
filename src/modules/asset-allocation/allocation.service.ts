import { randomUUID } from "node:crypto";
import type { z } from "zod";
import { Prisma, PrismaClient, type Asset } from "@prisma/client";
import { prisma } from "../../app/api/_lib/prisma";
import { AppError, ConflictError, NotFoundError, UnprocessableEntityError } from "../../lib/errors";
import {
  allocationPolicy,
  isTransactionCoveredByFullScope,
  type AllocationPolicy,
  type AllocationAccess,
  type Permission,
  type PolicyClient,
} from "./allocation.policy";
import {
  AllocationFieldsSchema,
  ReceiptSchema,
  type AllocationFields,
  type AllocationQuery,
  type CreateAllocation,
  type EligibleQuery,
  type Handover,
  type HistoryQuery,
  type PatchAllocation,
  type Receipt,
} from "./allocation.schema";
import {
  allocationStatusWhere,
  assertDraft,
  assertEligible,
  assertReceiptPending,
  assertSource,
  eligibleWhere,
  pendingAllocationTransactionWhere,
  pendingConflict,
  warnings,
} from "./allocation.rules";
import {
  mapAssetSearch,
  mapTransaction,
  serializePublic,
  transactionInclude,
  type TicketVisibility,
  type TransactionEntity,
} from "./allocation.mapper";
import { ASSET_INCLUDE_RELATIONS } from "../assets/asset.repository";
import { AssetSearchSchema } from "./allocation.schema";
import { NotificationService } from "../notifications/notification.service";
import type { ApprovedNotificationEvent } from "../notifications/notification.types";

const handoverWhere: Prisma.AssetTransactionWhereInput = {
  OR: [{ status: { in: ["PENDING", "COMPLETED"] } },
    { status: "CANCELLED", handoverBy: { not: null }, expectedHandoverAt: { not: null } }],
};
const pagination = (q: { page: number; limit: number }, total: number) => ({ ...q, total, totalPages: Math.ceil(total / q.limit) });
const source = (a: Asset) => ({ fromDepartmentId: a.departmentId, fromLocationId: a.locationId, fromCustodianId: a.custodianId });
const usage = (a: Asset) => ({ departmentId: a.departmentId?.toString() ?? null, locationId: a.locationId?.toString() ?? null,
  custodianId: a.custodianId?.toString() ?? null, lifecycleStatus: a.lifecycleStatus });

export class AllocationService {
  constructor(private readonly db: PrismaClient = prisma, private readonly policy: AllocationPolicy = allocationPolicy,
    private readonly notifications: Pick<NotificationService, "emitForBusinessEvent"> = new NotificationService(db)) {}

  private async notifyAllocation(tx: Prisma.TransactionClient, actorId: bigint, headerId: bigint, eventType: ApprovedNotificationEvent) {
    const result = await this.notifications.emitForBusinessEvent(tx, { eventType, referenceType: "ALLOCATION", headerId, actorId });
    if (result.status === "SKIPPED") console.info("[notification]", { eventType, reason: result.reason });
  }

  async authorize(db: PolicyClient, actorId: bigint, permission: Permission) {
    // Re-run against the transaction client after locks for all writes.
    const access = await this.policy.authorize(db, actorId, permission);
    if (!access?.assets || !access?.transactions)
      throw new AppError("Data scope is required.", 403, "AUTHORIZATION_NOT_CONFIGURED");
    const actor = await db.user.findFirst({ where: { id: actorId, isActive: true }, select: { id: true } });
    if (!actor) throw new AppError("Active authenticated user required.", 401, "AUTH_REQUIRED");
    return access;
  }

  private transaction<T>(run: (tx: Prisma.TransactionClient) => Promise<T>) {
    return this.db.$transaction(run, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, maxWait: 15000, timeout: 60000 });
  }

  private async lockAsset(tx: Prisma.TransactionClient, id: bigint) {
    await tx.$queryRaw`SELECT id FROM public.assets WHERE id = ${id} FOR UPDATE`;
  }

  private async lockedHeader(tx: Prisma.TransactionClient, id: bigint) {
    await tx.$queryRaw`SELECT id FROM public.asset_transactions WHERE id = ${id} FOR UPDATE`;
  }

  private classifyVisibility(actorId: bigint, access: AllocationAccess, t: TransactionEntity): TicketVisibility {
    if (!access.resolvedScope) return "FULL";
    return isTransactionCoveredByFullScope(actorId, access.resolvedScope, t.items) ? "FULL" : "PERSONAL";
  }

  // Single batch lookup for nested current asset profile visibility (avoids N+1 queries).
  // Never infers `asset.read` from ticket visibility.
  private async resolveReadableAssetIds(
    db: PolicyClient,
    actorId: bigint,
    rows: ReadonlyArray<TransactionEntity>
  ): Promise<ReadonlySet<bigint>> {
    const assetIds = [...new Set(rows.flatMap((row) => row.items.map((item) => item.assetId)))];
    if (!assetIds.length) return new Set<bigint>();
    let readAccess: AllocationAccess;
    try {
      readAccess = await this.authorize(db, actorId, "asset.read");
    } catch (error) {
      if ((error instanceof AppError && error.statusCode === 403) || (error as { code?: string })?.code === "FORBIDDEN") {
        return new Set<bigint>();
      }
      throw error;
    }
    const readable = await db.asset.findMany({
      where: { AND: [{ id: { in: assetIds } }, { deletedAt: null }, readAccess.assets] },
      select: { id: true },
    });
    return new Set(readable.map((a) => a.id));
  }

  private async mapTransactionsWithVisibility(
    db: PolicyClient,
    actorId: bigint,
    access: AllocationAccess,
    rows: TransactionEntity[]
  ) {
    const visibilities = rows.map((row) => this.classifyVisibility(actorId, access, row));
    const fullRows = rows.filter((_, index) => visibilities[index] === "FULL");
    const readableAssetIds = fullRows.length
      ? await this.resolveReadableAssetIds(db, actorId, fullRows)
      : new Set<bigint>();
    return rows.map((row, index) =>
      mapTransaction(row, {
        visibility: visibilities[index],
        actorId,
        readableAssetIds,
      })
    );
  }

  private async getTransactionWithAccess(
    db: PolicyClient,
    actorId: bigint,
    permission: Permission,
    id: bigint,
    options: { handover?: boolean; requireFull?: boolean } = {}
  ) {
    const handover = options.handover ?? false;
    const requireFull = options.requireFull ?? false;
    const access = await this.authorize(db, actorId, permission);
    const txScope = requireFull ? (access.fullTransactions ?? access.transactions) : access.transactions;
    const itemAssetScope = requireFull ? access.assets : (access.transactionAssets ?? access.assets);
    const t = await db.assetTransaction.findFirst({
      where: {
        AND: [
          { id, transactionType: "ALLOCATION" },
          txScope,
          { items: { every: { asset: itemAssetScope }, some: {} } },
          ...(handover ? [handoverWhere] : []),
        ],
      },
      include: transactionInclude,
    });
    if (!t) {
      throw new NotFoundError(
        "Allocation or handover not found in your scope.",
        handover ? "HANDOVER_NOT_FOUND" : "ALLOCATION_NOT_FOUND"
      );
    }
    return { transaction: t, access };
  }

  private singleItem(t: TransactionEntity) {
    if (t.items.length !== 1) throw new ConflictError("Sprint 3 requires exactly one asset.", "TRANSACTION_CONFLICT");
    return t.items[0];
  }

  // Management writes (create/patch/submit) MUST pass transactionId=undefined so the
  // asset's CURRENT scope is verified after row locking (historical tickets cannot mutate
  // assets that have moved out of scope). Only recipient receipt uses transactionAssets.
  private async scopedAsset(tx: PolicyClient, actorId: bigint, permission: Permission, assetId: bigint, transactionId?: bigint) {
    const access = await this.authorize(tx, actorId, permission);
    const scope = transactionId !== undefined && access.transactionAssets
      ? { AND: [access.transactionAssets, { transactionItems: { some: { transactionId, transaction: access.transactions } } }] }
      : access.assets;
    const asset = await tx.asset.findFirst({ where: { AND: [{ id: assetId }, scope] } });
    if (!asset) throw new NotFoundError("Asset not found in your scope.", "ASSET_NOT_FOUND");
    return asset;
  }

  private async validateEligibility(tx: Prisma.TransactionClient, asset: Asset, excludeId?: bigint) {
    const pending = await tx.assetTransactionItem.findFirst({
      where: { assetId: asset.id, transaction: pendingConflict(excludeId) }, select: { id: true },
    });
    assertEligible(asset, pending !== null);
  }

  private async validateTargets(tx: Prisma.TransactionClient, actorId: bigint, dto: AllocationFields) {
    const recipient = await tx.user.findFirst({ where: { id: BigInt(dto.custodianId), isActive: true }, select: { id: true, departmentId: true } });
    if (!recipient) throw new UnprocessableEntityError("Recipient is invalid or inactive.", "INVALID_RECIPIENT");
    const departmentId = dto.departmentId ? BigInt(dto.departmentId) : null;
    if (departmentId !== null) {
      const department = await tx.department.findFirst({ where: { id: departmentId, isActive: true }, select: { id: true } });
      if (!department) throw new UnprocessableEntityError("Department is invalid or inactive.", "INVALID_DEPARTMENT");
      // Membership alone does not grant representation; the policy below must verify authority.
      if (recipient.departmentId !== departmentId)
        throw new UnprocessableEntityError("Recipient does not belong to the destination department.", "RECIPIENT_DEPARTMENT_MISMATCH");
    }
    const location = await tx.location.findFirst({ where: { id: BigInt(dto.locationId), isActive: true }, select: { id: true } });
    if (!location) throw new UnprocessableEntityError("Location is invalid or inactive.", "INVALID_LOCATION");
    const context = { assetId: BigInt(dto.assetId), departmentId, locationId: location.id, custodianId: recipient.id };
    await this.policy.validateDestination(tx, actorId, recipient.id, departmentId, location.id, dto.allocationType, context);
    if (dto.handoverBy) {
      const handover = await tx.user.findFirst({ where: { id: BigInt(dto.handoverBy), isActive: true }, select: { id: true } });
      if (!handover) throw new UnprocessableEntityError("Handover user is invalid or inactive.", "INVALID_HANDOVER_USER");
      await this.policy.validateHandover(tx, actorId, handover.id, context);
    }
  }

  // Shared by direct SUBMIT and DRAFT -> PENDING. Caller holds the asset lock.
  private async prepareSubmission(tx: Prisma.TransactionClient, actorId: bigint, asset: Asset, dto: AllocationFields, excludeId?: bigint) {
    // Direct SUBMIT and DRAFT -> PENDING must satisfy CURRENT asset scope for handover create.
    asset = await this.scopedAsset(tx, actorId, "asset.handover.create", asset.id);
    if (!dto.handoverBy || !dto.expectedHandoverAt)
      throw new UnprocessableEntityError("Handover user and expected time are required.", "INVALID_HANDOVER_USER");
    await this.validateEligibility(tx, asset, excludeId);
    await this.validateTargets(tx, actorId, dto);
    return source(asset);
  }

  async create(actorId: bigint, dto: CreateAllocation) {
    return this.transaction(async (tx) => {
      await this.lockAsset(tx, BigInt(dto.assetId));
      const asset = await this.scopedAsset(tx, actorId, "asset.allocation.create", BigInt(dto.assetId));
      const from = dto.mode === "SUBMIT"
        ? await this.prepareSubmission(tx, actorId, asset, dto)
        : await (async () => { await this.validateEligibility(tx, asset); await this.validateTargets(tx, actorId, dto); return source(asset); })();
      const t = await tx.assetTransaction.create({ data: {
        transactionCode: `PB-${randomUUID()}`, transactionType: "ALLOCATION", status: dto.mode === "DRAFT" ? "DRAFT" : "PENDING",
        allocationType: dto.allocationType, reason: dto.reason, createdBy: actorId,
        handoverBy: dto.handoverBy ? BigInt(dto.handoverBy) : null,
        expectedHandoverAt: dto.expectedHandoverAt ? new Date(dto.expectedHandoverAt) : null,
        items: { create: { assetId: asset.id, ...from, toDepartmentId: dto.departmentId ? BigInt(dto.departmentId) : null,
          toLocationId: BigInt(dto.locationId), toCustodianId: BigInt(dto.custodianId) } },
      }, include: transactionInclude });
      // Require FULL source+destination scope on the newly created ticket.
      const { transaction: created, access } = await this.getTransactionWithAccess(tx, actorId, "asset.allocation.create", t.id, { requireFull: true });
      if (dto.mode === "SUBMIT") {
        await this.getTransactionWithAccess(tx, actorId, "asset.handover.create", t.id, { handover: true, requireFull: true });
        await this.notifyAllocation(tx, actorId, t.id, "ALLOCATION_HANDOVER_PENDING");
      }
      const [mapped] = await this.mapTransactionsWithVisibility(tx, actorId, access, [created]);
      return mapped;
    });
  }

  async submit(actorId: bigint, dto: Handover) {
    return this.transaction(async (tx) => {
      const id = BigInt(dto.allocationId);
      await this.lockedHeader(tx, id);
      let { transaction: t } = await this.getTransactionWithAccess(tx, actorId, "asset.handover.create", id, { requireFull: true });
      const item = this.singleItem(t);
      await this.lockAsset(tx, item.assetId);
      ({ transaction: t } = await this.getTransactionWithAccess(tx, actorId, "asset.handover.create", id, { requireFull: true }));
      assertDraft(t, true);
      const current = this.singleItem(t);
      const asset = await this.scopedAsset(tx, actorId, "asset.handover.create", current.assetId);
      const fields = AllocationFieldsSchema.parse({ assetId: current.assetId.toString(), allocationType: t.allocationType,
        departmentId: current.toDepartmentId?.toString() ?? null, custodianId: current.toCustodianId?.toString(),
        locationId: current.toLocationId?.toString(), reason: t.reason,
        handoverBy: dto.handoverBy, expectedHandoverAt: dto.expectedHandoverAt });
      const from = await this.prepareSubmission(tx, actorId, asset, fields, id);
      await tx.assetTransactionItem.update({ where: { id: current.id }, data: from });
      await tx.assetTransaction.update({ where: { id }, data: {
        status: "PENDING", handoverBy: BigInt(dto.handoverBy), expectedHandoverAt: new Date(dto.expectedHandoverAt),
      }, include: transactionInclude });
      // Revalidate FULL source+destination scope before committing.
      const { transaction: sent, access } = await this.getTransactionWithAccess(tx, actorId, "asset.handover.create", id, { handover: true, requireFull: true });
      await this.notifyAllocation(tx, actorId, sent.id, "ALLOCATION_HANDOVER_PENDING");
      const [mapped] = await this.mapTransactionsWithVisibility(tx, actorId, access, [sent]);
      return mapped;
    });
  }

  async patch(actorId: bigint, id: bigint, dto: PatchAllocation) {
    return this.transaction(async (tx) => {
      await this.lockedHeader(tx, id);
      let { transaction: t } = await this.getTransactionWithAccess(tx, actorId, "asset.allocation.update", id, { requireFull: true });
      await this.lockAsset(tx, this.singleItem(t).assetId);
      ({ transaction: t } = await this.getTransactionWithAccess(tx, actorId, "asset.allocation.update", id, { requireFull: true }));
      assertDraft(t);
      const item = this.singleItem(t);
      // Verify CURRENT asset scope after row lock (never via historical transaction link).
      await this.scopedAsset(tx, actorId, "asset.allocation.update", item.assetId);
      const fields = AllocationFieldsSchema.parse({ assetId: item.assetId.toString(), allocationType: t.allocationType,
        departmentId: item.toDepartmentId?.toString() ?? null, custodianId: item.toCustodianId?.toString(),
        locationId: item.toLocationId?.toString(), reason: t.reason, handoverBy: t.handoverBy?.toString() ?? null,
        expectedHandoverAt: t.expectedHandoverAt?.toISOString() ?? null, ...dto });
      await this.validateTargets(tx, actorId, fields);
      await tx.assetTransactionItem.update({ where: { id: item.id }, data: {
        toDepartmentId: fields.departmentId ? BigInt(fields.departmentId) : null,
        toLocationId: BigInt(fields.locationId), toCustodianId: BigInt(fields.custodianId),
      } });
      await tx.assetTransaction.update({ where: { id }, data: {
        allocationType: fields.allocationType, reason: fields.reason,
        handoverBy: fields.handoverBy ? BigInt(fields.handoverBy) : null,
        expectedHandoverAt: fields.expectedHandoverAt ? new Date(fields.expectedHandoverAt) : null,
      }, include: transactionInclude });
      // Revalidate FULL source+destination scope after applying destination edits.
      const { transaction: updated, access } = await this.getTransactionWithAccess(tx, actorId, "asset.allocation.update", id, { requireFull: true });
      const [mapped] = await this.mapTransactionsWithVisibility(tx, actorId, access, [updated]);
      return mapped;
    });
  }

  async receipt(actorId: bigint, id: bigint, dto: Receipt) {
    dto = ReceiptSchema.parse(dto);
    return this.transaction(async (tx) => {
      await this.lockedHeader(tx, id);
      let { transaction: t, access } = await this.getTransactionWithAccess(tx, actorId, "asset.handover.receive", id, { handover: true, requireFull: false });
      await this.lockAsset(tx, this.singleItem(t).assetId);
      ({ transaction: t, access } = await this.getTransactionWithAccess(tx, actorId, "asset.handover.receive", id, { handover: true, requireFull: false }));
      const item = this.singleItem(t);
      // No substitute-receipt mechanism exists. Never infer an ADMIN exception.
      if (item.toCustodianId !== actorId) throw new AppError("Only the designated recipient can respond.", 403, "RECEIPT_FORBIDDEN");
      assertReceiptPending(t);
      const asset = await this.scopedAsset(tx, actorId, "asset.handover.receive", item.assetId, id);
      const now = new Date();
      if (dto.result === "RECEIVED") {
        assertSource(asset, item);
        await this.validateEligibility(tx, asset, id);
        if (!item.toLocationId || !item.toCustodianId) throw new ConflictError("Destination is incomplete.", "TRANSACTION_CONFLICT");
        const fields = AllocationFieldsSchema.parse({ assetId: item.assetId.toString(), allocationType: t.allocationType,
          departmentId: item.toDepartmentId?.toString() ?? null, custodianId: item.toCustodianId.toString(),
          locationId: item.toLocationId.toString() });
        await this.validateTargets(tx, actorId, fields);
        const updated = await tx.asset.update({ where: { id: asset.id }, data: {
          departmentId: item.toDepartmentId, locationId: item.toLocationId, custodianId: item.toCustodianId,
          lifecycleStatus: "IN_USE", updatedAt: now,
        } });
        await tx.assetHistory.create({ data: { assetId: asset.id, changedBy: actorId, eventType: "ALLOCATED",
          oldValue: JSON.stringify(usage(asset)), newValue: JSON.stringify(usage(updated)),
          referenceType: "ASSET_TRANSACTION", referenceId: id, createdAt: now } });
      }
      await tx.assetTransactionItem.update({ where: { id: item.id }, data: { conditionAfter: dto.conditionAfter ?? null } });
      const updated = await tx.assetTransaction.update({ where: { id }, data: {
        status: dto.result === "RECEIVED" ? "COMPLETED" : "CANCELLED", receiptResult: dto.result,
        receiptNote: dto.note ?? null, respondedBy: actorId, respondedAt: now,
        receivedBy: dto.result === "RECEIVED" ? actorId : null, receivedAt: dto.result === "RECEIVED" ? now : null,
        completedBy: dto.result === "RECEIVED" ? actorId : null, completedAt: dto.result === "RECEIVED" ? now : null,
        updatedAt: now,
      }, include: transactionInclude });
      await this.notifyAllocation(tx, actorId, updated.id, dto.result === "RECEIVED" ? "ALLOCATION_RECEIVED" : "ALLOCATION_NOT_RECEIVED");
      const [mapped] = await this.mapTransactionsWithVisibility(tx, actorId, access, [updated]);
      return mapped;
    });
  }

  async detail(actorId: bigint, id: bigint, handover = false) {
    const { transaction, access } = await this.getTransactionWithAccess(
      this.db,
      actorId,
      handover ? "asset.handover.read" : "asset.allocation.read",
      id,
      { handover, requireFull: false }
    );
    const [mapped] = await this.mapTransactionsWithVisibility(this.db, actorId, access, [transaction]);
    return mapped;
  }

  async list(actorId: bigint, q: AllocationQuery, handover = false) {
    const access = await this.authorize(this.db, actorId, handover ? "asset.handover.read" : "asset.allocation.read");
    const fullScope = access.fullTransactions ?? access.transactions;
    const item: Prisma.AssetTransactionItemWhereInput = {
      ...(q.assetId ? { assetId: BigInt(q.assetId) } : {}),
      ...(q.assetCode ? { asset: { assetCode: { equals: q.assetCode, mode: "insensitive" } } } : {}),
    };
    // Anti-inference: departmentId filter ONLY matches FULL tickets so redacted
    // department IDs on PERSONAL tickets can never be probed via search or total count.
    const departmentFilter: Prisma.AssetTransactionWhereInput[] = q.departmentId
      ? [{ AND: [fullScope, { items: { some: { toDepartmentId: BigInt(q.departmentId) } } }] }]
      : [];
    // Anti-inference: custodianId filter for another user ONLY matches tickets where
    // the caller is allowed to see toCustodianId (FULL or designated deliverer).
    const custodianFilter: Prisma.AssetTransactionWhereInput[] = q.custodianId
      ? (() => {
          const targetId = BigInt(q.custodianId);
          if (targetId === actorId) {
            return [{ items: { some: { toCustodianId: targetId } } }];
          }
          return [{
            AND: [
              { OR: [fullScope, { handoverBy: actorId }] },
              { items: { some: { toCustodianId: targetId } } },
            ],
          }];
        })()
      : [];
    const where: Prisma.AssetTransactionWhereInput = { AND: [
      { transactionType: "ALLOCATION", status: q.status, allocationType: q.allocationType, receiptResult: q.receiptResult,
        createdAt: { ...(q.fromDate ? { gte: new Date(q.fromDate) } : {}), ...(q.toDate ? { lt: new Date(q.toDate) } : {}) } },
      access.transactions, { items: { some: item, every: { asset: access.transactionAssets ?? access.assets } } },
      ...(handover ? [handoverWhere] : []),
      ...departmentFilter,
      ...custodianFilter,
      ...(q.search ? [{ OR: [{ transactionCode: { contains: q.search, mode: "insensitive" as const } },
        { items: { some: { asset: { OR: [{ assetCode: { contains: q.search, mode: "insensitive" as const } },
          { assetName: { contains: q.search, mode: "insensitive" as const } }] } } } }] }] : []),
    ] };
    const [rows, total] = await Promise.all([
      this.db.assetTransaction.findMany({ where, include: transactionInclude,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (q.page - 1) * q.limit, take: q.limit }),
      this.db.assetTransaction.count({ where }),
    ]);
    const data = await this.mapTransactionsWithVisibility(this.db, actorId, access, rows);
    return { data, pagination: pagination({ page: q.page, limit: q.limit }, total) };
  }

  // Section 12.1: Eligible allocation list requires ONLY `asset.allocation.create`
  // and its own scope (NVQLTS only; never asset.read + asset.allocation.read).
  async eligible(actorId: bigint, q: EligibleQuery) {
    const access = await this.authorize(this.db, actorId, "asset.allocation.create");
    const where: Prisma.AssetWhereInput = { AND: [eligibleWhere(), access.assets, {
      modelId: q.modelId ? BigInt(q.modelId) : undefined, locationId: q.locationId ? BigInt(q.locationId) : undefined,
      conditionStatus: q.conditionStatus, ...(q.categoryId ? { model: { categoryId: BigInt(q.categoryId) } } : {}),
      ...(q.search ? { OR: ["assetCode", "assetName", "serialNumber"].map((key) => ({ [key]: { contains: q.search, mode: "insensitive" } })) } : {}),
    }] };
    const [rows, total] = await Promise.all([
      this.db.asset.findMany({ where, select: { id: true, assetCode: true, assetName: true, serialNumber: true,
        conditionStatus: true, lifecycleStatus: true,
        model: { select: { id: true, modelName: true, category: { select: { id: true, categoryName: true } } } },
        location: { select: { id: true, locationName: true } } },
        orderBy: { id: "asc" }, skip: (q.page - 1) * q.limit, take: q.limit }),
      this.db.asset.count({ where }),
    ]);
    return { data: rows.map((a) => serializePublic({ ...a, category: a.model.category, warnings: warnings(a.conditionStatus) })),
      pagination: pagination({ page: q.page, limit: q.limit }, total) };
  }

  async history(actorId: bigint, assetCode: string, q: HistoryQuery) {
    const access = await this.authorize(this.db, actorId, "asset.allocation.history.read");
    const visibleAssets = access.transactionAssets ? { OR: [access.assets, access.transactionAssets] } : access.assets;
    const asset = await this.db.asset.findFirst({ where: { AND: [visibleAssets,
      { assetCode: { equals: assetCode, mode: "insensitive" } }] }, select: { id: true, assetCode: true } });
    if (!asset) throw new NotFoundError("Asset not found in your scope.", "ASSET_NOT_FOUND");
    const where: Prisma.AssetTransactionWhereInput = { AND: [access.transactions, {
      transactionType: "ALLOCATION", items: { some: { assetId: asset.id }, every: { asset: access.transactionAssets ?? access.assets } }, status: q.status,
      createdAt: { ...(q.fromDate ? { gte: new Date(q.fromDate) } : {}), ...(q.toDate ? { lt: new Date(q.toDate) } : {}) },
    }] };
    const [rows, total] = await Promise.all([
      this.db.assetTransaction.findMany({ where, include: transactionInclude,
        orderBy: [{ createdAt: q.sortOrder }, { id: q.sortOrder }], skip: (q.page - 1) * q.limit, take: q.limit }),
      this.db.assetTransaction.count({ where }),
    ]);
    const visibilities = rows.map((row) => this.classifyVisibility(actorId, access, row));
    const fullRows = rows.filter((_, index) => visibilities[index] === "FULL");
    const fullIds = fullRows.map((row) => row.id);
    // Only fetch detailed asset_histories payloads for FULL tickets (PERSONAL gets allocationEvents: []).
    const [events, readableAssetIds] = await Promise.all([
      fullIds.length
        ? this.db.assetHistory.findMany({
            where: {
              assetId: asset.id,
              eventType: "ALLOCATED",
              referenceType: "ASSET_TRANSACTION",
              referenceId: { in: fullIds },
            },
            select: { id: true, referenceId: true, changedBy: true, oldValue: true, newValue: true, createdAt: true },
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          })
        : Promise.resolve([]),
      fullRows.length ? this.resolveReadableAssetIds(this.db, actorId, fullRows) : Promise.resolve(new Set<bigint>()),
    ]);
    return {
      data: {
        assetCode: asset.assetCode,
        history: rows.map((r, index) => {
          const visibility = visibilities[index];
          return {
            ...(mapTransaction(r, { visibility, actorId, readableAssetIds }) as Record<string, unknown>),
            transactionId: r.id.toString(),
            allocationEvents: visibility === "FULL"
              ? serializePublic(events.filter((e) => e.referenceId === r.id))
              : [],
          };
        }),
        namesAreCurrent: true,
      },
      pagination: pagination({ page: q.page, limit: q.limit }, total),
    };
  }

  // Scoped, paginated mode; the legacy route is unchanged for code-only/no query.
  async searchAssets(actorId: bigint, q: z.infer<typeof AssetSearchSchema>) {
    const access = await this.assetReadAccess(actorId);
    const pendingTransactionWhere = pendingAllocationTransactionWhere(access.transactions);
    const where: Prisma.AssetWhereInput = { AND: [access.assets, { deletedAt: null }, allocationStatusWhere(q.allocationStatus, access.transactions), {
      ...(q.assetCode ? { assetCode: { equals: q.assetCode, mode: "insensitive" } } : {}),
      departmentId: q.departmentId ? BigInt(q.departmentId) : undefined,
      custodianId: q.custodianId ? BigInt(q.custodianId) : undefined,
      locationId: q.locationId ? BigInt(q.locationId) : undefined,
      ...(q.search ? { OR: [{ assetCode: { contains: q.search, mode: "insensitive" } },
        { assetName: { contains: q.search, mode: "insensitive" } }] } : {}),
    }] };
    const [rows, total] = await Promise.all([this.db.asset.findMany({ where, include: { ...ASSET_INCLUDE_RELATIONS,
      transactionItems: { where: { transaction: pendingTransactionWhere }, select: { id: true } },
    }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (q.page - 1) * q.limit, take: q.limit }),
    this.db.asset.count({ where })]);
    const assigned = rows.filter((a) => a.custodianId !== null);
    // One batch for the entire page. Match current department + custodian across ALLOCATION,
    // TRANSFER, and COMPLETED LOCATION_CHANGE within transaction + asset scopes.
    // Exact (department, location, custodian) match takes precedence; LOCATION_CHANGE
    // preserves the active assignmentStartedAt without resetting it (DEC-BA-08).
    const receipts = assigned.length ? await this.db.assetTransactionItem.findMany({
      where: {
        OR: assigned.map((a) => ({ assetId: a.id, toDepartmentId: a.departmentId, toCustodianId: a.custodianId })),
        asset: access.assets,
        transaction: {
          AND: [
            access.transactions,
            {
              status: "COMPLETED",
              items: { every: { asset: access.assets } },
              OR: [
                { transactionType: { in: ["ALLOCATION", "TRANSFER"] }, receiptResult: "RECEIVED", receivedAt: { not: null } },
                { transactionType: "LOCATION_CHANGE" },
              ],
            },
          ],
        },
      },
      select: { assetId: true, toLocationId: true, transaction: { select: { transactionType: true, receivedAt: true } } },
      orderBy: [{ transaction: { receivedAt: "desc" } }, { transactionId: "desc" }, { id: "desc" }],
    }) : [];
    const assetLocationById = new Map<bigint, bigint | null>(assigned.map((a) => [a.id, a.locationId]));
    const relocatedToCurrent = new Set<bigint>();
    for (const item of receipts) {
      if (item.transaction.transactionType === "LOCATION_CHANGE" && item.toLocationId === assetLocationById.get(item.assetId)) {
        relocatedToCurrent.add(item.assetId);
      }
    }
    const started = new Map<bigint, Date>();
    for (const item of receipts) {
      if (item.transaction.transactionType === "LOCATION_CHANGE" || !item.transaction.receivedAt) continue;
      if (started.has(item.assetId)) continue;
      // When a COMPLETED LOCATION_CHANGE moved the current (department, custodian) to asset.locationId,
      // the latest ALLOCATION/TRANSFER receipt for that (department, custodian) is the active start,
      // even if an older pre-recovery receipt happened to share the current locationId.
      // When no LOCATION_CHANGE moved into asset.locationId, require exact toLocationId match.
      if (relocatedToCurrent.has(item.assetId) || item.toLocationId === assetLocationById.get(item.assetId)) {
        started.set(item.assetId, item.transaction.receivedAt);
      }
    }
    return { data: rows.map((a) => mapAssetSearch(a, a.transactionItems.length > 0, started.get(a.id) ?? null)),
      pagination: pagination({ page: q.page, limit: q.limit }, total) };
  }

  private async assetReadAccess(actorId: bigint): Promise<AllocationAccess> {
    const read = await this.authorize(this.db, actorId, "asset.read");
    const allocation = await this.authorize(this.db, actorId, "asset.allocation.read");
    return { assets: { AND: [read.assets, allocation.assets] },
      transactions: { AND: [read.transactions, allocation.transactions] } };
  }
}

export const allocationService = new AllocationService();
