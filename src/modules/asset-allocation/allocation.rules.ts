import type { Asset, AssetTransaction, AssetTransactionItem, Prisma } from "@prisma/client";
import { ConflictError, UnprocessableEntityError } from "../../lib/errors";

export const pendingConflict = (excludeId?: bigint): Prisma.AssetTransactionWhereInput => ({
  status: "PENDING", transactionType: { in: ["ALLOCATION", "TRANSFER", "RECOVERY"] },
  ...(excludeId ? { id: { not: excludeId } } : {}),
});
export function eligibleWhere(): Prisma.AssetWhereInput {
  return { deletedAt: null, lifecycleStatus: "IN_STOCK", custodianId: null,
    conditionStatus: { not: "BROKEN" }, transactionItems: { none: { transaction: pendingConflict() } } };
}
export function assertEligible(asset: Asset, pending: boolean) {
  if (asset.deletedAt || asset.lifecycleStatus !== "IN_STOCK")
    throw new UnprocessableEntityError("Asset is not in stock or has been deleted.", "ASSET_NOT_ELIGIBLE");
  if (asset.custodianId !== null)
    throw new ConflictError("Asset already has a custodian.", "ASSET_ALREADY_ALLOCATED");
  if (asset.conditionStatus === "BROKEN")
    throw new UnprocessableEntityError("Stored asset condition prevents allocation.", "ASSET_CONDITION_BLOCKED");
  if (pending) throw new ConflictError("Asset has a pending transaction.", "ASSET_PENDING_TRANSACTION");
}
export function assertDraft(t: Pick<AssetTransaction, "status">, handover = false) {
  if (t.status !== "DRAFT") throw new ConflictError("Only drafts can be changed.",
    handover ? "HANDOVER_ALREADY_CREATED" : "ALLOCATION_NOT_EDITABLE");
}
export function assertReceiptPending(t: Pick<AssetTransaction, "status" | "receiptResult">) {
  if (t.receiptResult !== null) throw new ConflictError("Receipt has already been confirmed.", "RECEIPT_ALREADY_CONFIRMED");
  if (t.status !== "PENDING") throw new ConflictError("Receipt requires a pending handover.", "INVALID_TRANSACTION_STATUS");
}
export function assertSource(asset: Asset, item: AssetTransactionItem) {
  if (asset.departmentId !== item.fromDepartmentId || asset.locationId !== item.fromLocationId || asset.custodianId !== item.fromCustodianId)
    throw new ConflictError("Asset source changed after submission.", "TRANSACTION_CONFLICT");
}
export const warnings = (condition: string) => condition === "DEGRADED" || condition === "UNKNOWN"
  ? [{ code: `ASSET_CONDITION_${condition}`, message: `Asset condition is ${condition}.` }] : [];
export function allocationStatus(custodianId: bigint | null, pending: boolean) {
  return pending ? "PENDING_RECEIPT" : custodianId !== null ? "ALLOCATED" : "UNALLOCATED";
}
export function pendingAllocationTransactionWhere(
  transactionScope?: Prisma.AssetTransactionWhereInput
): Prisma.AssetTransactionWhereInput {
  const base: Prisma.AssetTransactionWhereInput = {
    transactionType: "ALLOCATION",
    status: "PENDING",
    receiptResult: null,
  };
  if (!transactionScope || Object.keys(transactionScope).length === 0) return base;
  return { AND: [transactionScope, base] };
}
export function allocationStatusWhere(
  status?: string,
  transactionScope?: Prisma.AssetTransactionWhereInput
): Prisma.AssetWhereInput {
  const pending: Prisma.AssetWhereInput = {
    transactionItems: { some: { transaction: pendingAllocationTransactionWhere(transactionScope) } },
  };
  if (status === "PENDING_RECEIPT") return pending;
  if (status === "ALLOCATED") return { AND: [{ NOT: pending }, { custodianId: { not: null } }] };
  if (status === "UNALLOCATED") return { AND: [{ NOT: pending }, { custodianId: null }] };
  return {};
}
