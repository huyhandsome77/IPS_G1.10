import { Prisma, type Asset, type AssetTransaction, type AssetTransactionItem } from "@prisma/client";
import { AppError, ConflictError, UnprocessableEntityError } from "../../lib/errors";
import { databaseUnavailableError } from "../../lib/prisma-errors";
import type { InspectionResult, MovementBusinessState } from "./movement.types";

export const globalPendingConflict = (excludeId?: bigint): Prisma.AssetTransactionWhereInput => ({
  status: "PENDING",
  ...(excludeId !== undefined ? { id: { not: excludeId } } : {}),
});

export function deriveBusinessState(
  status: string,
  receiptResult: string | null
): MovementBusinessState {
  if (status === "DRAFT") return "AWAITING_HANDOVER";
  if (status === "PENDING") {
    return receiptResult === "NOT_RECEIVED" ? "AWAITING_RECONCILIATION" : "AWAITING_RECEIPT";
  }
  if (status === "COMPLETED") return "COMPLETED";
  return "CANCELLED";
}

export function businessStateWhere(state: MovementBusinessState): Prisma.AssetTransactionWhereInput {
  switch (state) {
    case "AWAITING_HANDOVER":
      return { status: "DRAFT", receiptResult: null };
    case "AWAITING_RECEIPT":
      return { status: "PENDING", receiptResult: null };
    case "AWAITING_RECONCILIATION":
      return { status: "PENDING", receiptResult: "NOT_RECEIVED" };
    case "COMPLETED":
      return { status: "COMPLETED" };
    case "CANCELLED":
      return { status: "CANCELLED" };
  }
}

export function eligibleForTransferWhere(): Prisma.AssetWhereInput {
  return {
    deletedAt: null,
    lifecycleStatus: "IN_USE",
    custodianId: { not: null },
    conditionStatus: { not: "BROKEN" },
    transactionItems: { none: { transaction: globalPendingConflict() } },
  };
}

export function eligibleForRecoveryWhere(): Prisma.AssetWhereInput {
  return {
    deletedAt: null,
    lifecycleStatus: "IN_USE",
    custodianId: { not: null },
    transactionItems: { none: { transaction: globalPendingConflict() } },
  };
}

export function assertTransferEligible(
  asset: Pick<Asset, "deletedAt" | "lifecycleStatus" | "custodianId" | "conditionStatus">,
  hasPending: boolean
): void {
  if (asset.deletedAt || asset.lifecycleStatus !== "IN_USE" || asset.custodianId === null) {
    throw new UnprocessableEntityError("Asset must be IN_USE with an active custodian to transfer.", "ASSET_NOT_ELIGIBLE");
  }
  if (asset.conditionStatus === "BROKEN") {
    throw new UnprocessableEntityError("Broken assets cannot be transferred.", "ASSET_CONDITION_BLOCKED");
  }
  if (hasPending) {
    throw new ConflictError("Asset already has a pending transaction.", "ASSET_PENDING_TRANSACTION");
  }
}

export function assertRecoveryEligible(
  asset: Pick<Asset, "deletedAt" | "lifecycleStatus" | "custodianId">,
  hasPending: boolean
): void {
  if (asset.deletedAt || asset.lifecycleStatus !== "IN_USE" || asset.custodianId === null) {
    throw new UnprocessableEntityError("Asset must be IN_USE with an active custodian to recover.", "ASSET_NOT_ELIGIBLE");
  }
  if (hasPending) {
    throw new ConflictError("Asset already has a pending transaction.", "ASSET_PENDING_TRANSACTION");
  }
}

export function assertLocationChangeEligible(
  asset: Pick<Asset, "deletedAt" | "lifecycleStatus">,
  hasPending: boolean
): void {
  if (asset.deletedAt || !["IN_STOCK", "IN_USE"].includes(asset.lifecycleStatus)) {
    throw new UnprocessableEntityError("Only active IN_STOCK or IN_USE assets can change location.", "ASSET_NOT_ELIGIBLE");
  }
  if (hasPending) {
    throw new ConflictError("Asset already has a pending transaction.", "ASSET_PENDING_TRANSACTION");
  }
}

export function assertTransferTargetChangesResponsibility(
  asset: Pick<Asset, "departmentId" | "custodianId">,
  toDepartmentId: bigint | null,
  toCustodianId: bigint
): void {
  if (asset.departmentId === toDepartmentId && asset.custodianId === toCustodianId) {
    throw new UnprocessableEntityError(
      "Transfer must change management responsibility (custodian or department); use location-change for location-only updates.",
      "INVALID_MOVEMENT_TARGET"
    );
  }
}

export function assertTransferExpectedReceiverMatchesCustodian(
  custodianId: bigint,
  expectedReceiverId?: bigint
): void {
  if (expectedReceiverId !== undefined && expectedReceiverId !== custodianId) {
    throw new UnprocessableEntityError(
      "For transfer transactions, expectedReceiverId must equal custodianId.",
      "INVALID_MOVEMENT_TARGET"
    );
  }
}

export function assertDraftEditable(tx: Pick<AssetTransaction, "status">): void {
  if (tx.status !== "DRAFT") {
    throw new ConflictError("Only DRAFT transactions can be edited.", "TRANSACTION_NOT_EDITABLE");
  }
}

export function assertDeliverableDraft(tx: Pick<AssetTransaction, "status">): void {
  if (tx.status !== "DRAFT") {
    throw new ConflictError("Only DRAFT transactions can be delivered.", "INVALID_TRANSACTION_STATUS");
  }
}

export function assertMovementReceiptPending(tx: Pick<AssetTransaction, "status" | "receiptResult">): void {
  if (tx.receiptResult !== null) {
    throw new ConflictError("Receipt has already been recorded for this transaction.", "RECEIPT_ALREADY_CONFIRMED");
  }
  if (tx.status !== "PENDING") {
    throw new ConflictError("Transaction must be PENDING to confirm receipt.", "INVALID_TRANSACTION_STATUS");
  }
}

export function assertReconcilable(tx: Pick<AssetTransaction, "status" | "receiptResult" | "transactionType">): void {
  if (
    !["TRANSFER", "RECOVERY"].includes(tx.transactionType) ||
    tx.status !== "PENDING" ||
    tx.receiptResult !== "NOT_RECEIVED"
  ) {
    throw new ConflictError(
      "Reconciliation requires a PENDING transfer or recovery transaction with NOT_RECEIVED receipt result.",
      "INVALID_TRANSACTION_STATUS"
    );
  }
}

export function assertTransferInspectionBeforeDeliver(
  conditionStatus: string,
  inspection: { result: InspectionResult; note?: string | null } | null | undefined
): void {
  const needsInspection = conditionStatus === "DEGRADED" || conditionStatus === "UNKNOWN";
  if (needsInspection && (!inspection || inspection.result !== "ELIGIBLE_FOR_TRANSFER")) {
    throw new UnprocessableEntityError(
      "Physical inspection with result ELIGIBLE_FOR_TRANSFER is required before delivering a DEGRADED or UNKNOWN asset.",
      "INSPECTION_REQUIRED"
    );
  }
  if (inspection && inspection.result === "NOT_ELIGIBLE") {
    throw new UnprocessableEntityError(
      "Asset marked NOT_ELIGIBLE by physical inspection cannot be delivered for transfer.",
      "INSPECTION_REQUIRED"
    );
  }
}

export function assertSourceSnapshotMatches(
  asset: Pick<Asset, "departmentId" | "locationId" | "custodianId">,
  item: Pick<AssetTransactionItem, "fromDepartmentId" | "fromLocationId" | "fromCustodianId">
): void {
  if (
    asset.departmentId !== item.fromDepartmentId ||
    asset.locationId !== item.fromLocationId ||
    asset.custodianId !== item.fromCustodianId
  ) {
    throw new ConflictError("Asset source state changed after the transaction was prepared.", "TRANSACTION_CONFLICT");
  }
}

export function formatAssetSnapshot(
  asset: Pick<Asset, "departmentId" | "locationId" | "custodianId" | "lifecycleStatus">
): string {
  return JSON.stringify({
    departmentId: asset.departmentId?.toString() ?? null,
    locationId: asset.locationId?.toString() ?? null,
    custodianId: asset.custodianId?.toString() ?? null,
    lifecycleStatus: asset.lifecycleStatus,
  });
}

export function eventTypeForTransaction(transactionType: string, status: string, hasReconciliation: boolean): string | null {
  if (status === "COMPLETED") {
    if (transactionType === "ALLOCATION") return "ALLOCATED";
    if (transactionType === "TRANSFER") return "TRANSFERRED";
    if (transactionType === "RECOVERY") return "RECOVERED";
    if (transactionType === "LOCATION_CHANGE") return "LOCATION_CHANGED";
  }
  if (status === "CANCELLED" && hasReconciliation) return "RECONCILED";
  return null;
}

/**
 * Verified against Prisma 6.19.3 + PostgreSQL 17:
 * - Overlap triggers (asset_movement_pending_header / asset_movement_pending_item) raise
 *   SQLSTATE 23505 with CONSTRAINT 'asset_movement_pending_asset_key'.
 * - Through Prisma model APIs this surfaces as P2002 on AssetTransaction or AssetTransactionItem
 *   with target == null/undefined (or target naming asset_movement_pending_asset_key), whereas
 *   standard table unique indexes (e.g. transaction_code, asset_code) carry explicit target arrays
 *   and must map to TRANSACTION_CONFLICT rather than ASSET_PENDING_TRANSACTION.
 * - Through raw queries (P2010, code 23505) only messages citing asset_movement_pending_asset_key
 *   or "Asset already has a PENDING transaction" map to ASSET_PENDING_TRANSACTION.
 * - Deadlock (40P01) / serialization failure (40001) map to 409 TRANSACTION_CONFLICT.
 * - Isolation violation (0A000) maps to 500 INTERNAL_SERVER_ERROR.
 */
export function mapMovementPrismaError(error: unknown): AppError | null {
  const unavailable = databaseUnavailableError(error);
  if (unavailable) return unavailable;

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    const meta = (error.meta ?? {}) as { code?: unknown; modelName?: unknown; target?: unknown; message?: unknown };
    const pgCode = typeof meta.code === "string" ? meta.code : null;
    const rawDetail = `${typeof meta.message === "string" ? meta.message : ""} ${error.message ?? ""}`;
    const isPendingTriggerDetail =
      rawDetail.includes("asset_movement_pending_asset_key") ||
      rawDetail.includes("Asset already has a PENDING transaction");

    if (error.code === "P2002") {
      const target = meta.target;
      const targetMentionsPendingTrigger =
        target === "asset_movement_pending_asset_key" ||
        (Array.isArray(target) && target.includes("asset_movement_pending_asset_key"));
      const isTriggerModel =
        meta.modelName === "AssetTransactionItem" || meta.modelName === "AssetTransaction";
      // Explicit evidence of a table unique constraint takes precedence over
      // missing target metadata. Prisma's overlap trigger normally has no target.
      const mentionsOtherUnique = /asset_transactions_transaction_code_key|transaction_code|asset_transaction_items_transaction_id_asset_id_key|transaction_id.*asset_id/.test(rawDetail);
      if (targetMentionsPendingTrigger || isPendingTriggerDetail ||
          (isTriggerModel && !mentionsOtherUnique && (target === null || target === undefined))) {
        return new ConflictError("Asset already has a pending transaction.", "ASSET_PENDING_TRANSACTION");
      }
      return new ConflictError("Transaction conflicted. Reload its current state.", "TRANSACTION_CONFLICT");
    }

    if (error.code === "P2010") {
      if (pgCode === "23505") {
        if (isPendingTriggerDetail) {
          return new ConflictError("Asset already has a pending transaction.", "ASSET_PENDING_TRANSACTION");
        }
        return new ConflictError("Transaction conflicted. Reload its current state.", "TRANSACTION_CONFLICT");
      }
      if (pgCode === "40P01" || pgCode === "40001") {
        return new ConflictError("Transaction conflicted due to concurrent write. Retry safely.", "TRANSACTION_CONFLICT");
      }
      if (pgCode === "0A000") {
        return new AppError("An internal transaction isolation error occurred.", 500, "INTERNAL_SERVER_ERROR");
      }
    }

    if (error.code === "P2034" || error.code === "P2025") {
      return new ConflictError("Transaction conflicted. Reload its current state.", "TRANSACTION_CONFLICT");
    }
  }

  return null;
}
