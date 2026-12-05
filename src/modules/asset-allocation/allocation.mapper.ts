import { Prisma } from "@prisma/client";
import { allocationStatus, warnings } from "./allocation.rules";
import { mapAssetEntityToDto, type CompleteAssetEntity } from "../assets/asset.mapper";
import type { AssetSearchResponseDto } from "../assets/asset.types";

const user = { select: { id: true, fullName: true } } as const;
const department = { select: { id: true, departmentName: true } } as const;
const location = { select: { id: true, locationName: true } } as const;
export const transactionInclude = {
  creator: user, handover: user, responder: user, receiver: user, completer: user,
  items: { orderBy: { id: "asc" }, include: {
    asset: { select: { id: true, assetCode: true, assetName: true, serialNumber: true,
      lifecycleStatus: true, conditionStatus: true,
      model: { select: { id: true, modelName: true, category: { select: { id: true, categoryName: true } } } },
    } },
    fromDepartment: department, toDepartment: department, fromLocation: location, toLocation: location,
    fromCustodian: user, toCustodian: user,
  } },
} satisfies Prisma.AssetTransactionInclude;
export type TransactionEntity = Prisma.AssetTransactionGetPayload<{ include: typeof transactionInclude }>;

export function mapAssetSearch(asset: CompleteAssetEntity, pending: boolean, startedAt: Date | null): AssetSearchResponseDto {
  return { ...mapAssetEntityToDto(asset), allocationStatus: allocationStatus(asset.custodianId, pending),
    assignmentStartedAt: asset.custodianId === null ? null : startedAt?.toISOString() ?? null };
}

// Only call on explicitly selected public objects, never on a raw User entity.
export function serializePublic<T>(value: T): unknown {
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(serializePublic);
  if (value !== null && typeof value === "object")
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, serializePublic(v)]));
  return value;
}
export function mapTransaction(t: TransactionEntity) {
  const item = t.items.length === 1 ? t.items[0] : null;
  return serializePublic({
    id: t.id, transactionCode: t.transactionCode, transactionType: t.transactionType,
    status: t.status, allocationType: t.allocationType, reason: t.reason,
    createdBy: t.createdBy, creator: t.creator, handoverBy: t.handoverBy, handover: t.handover,
    respondedBy: t.respondedBy, responder: t.responder, receivedBy: t.receivedBy, receiver: t.receiver,
    completedBy: t.completedBy, completer: t.completer, receiptResult: t.receiptResult, receiptNote: t.receiptNote,
    expectedHandoverAt: t.expectedHandoverAt, respondedAt: t.respondedAt, receivedAt: t.receivedAt,
    completedAt: t.completedAt, createdAt: t.createdAt, updatedAt: t.updatedAt,
    assetId: item?.assetId ?? null, assetCode: item?.asset.assetCode ?? null,
    assetName: item?.asset.assetName ?? null, asset: item?.asset ?? null,
    from: item ? { departmentId: item.fromDepartmentId, department: item.fromDepartment,
      locationId: item.fromLocationId, location: item.fromLocation,
      custodianId: item.fromCustodianId, custodian: item.fromCustodian } : null,
    to: item ? { departmentId: item.toDepartmentId, department: item.toDepartment,
      locationId: item.toLocationId, location: item.toLocation,
      custodianId: item.toCustodianId, custodian: item.toCustodian } : null,
    designatedRecipient: item?.toCustodian ?? null, conditionAfter: item?.conditionAfter ?? null,
    items: t.items.map((i) => ({
      id: i.id, assetId: i.assetId, asset: i.asset,
      from: { departmentId: i.fromDepartmentId, department: i.fromDepartment, locationId: i.fromLocationId,
        location: i.fromLocation, custodianId: i.fromCustodianId, custodian: i.fromCustodian },
      to: { departmentId: i.toDepartmentId, department: i.toDepartment, locationId: i.toLocationId,
        location: i.toLocation, custodianId: i.toCustodianId, custodian: i.toCustodian },
      designatedRecipient: i.toCustodian, conditionAfter: i.conditionAfter, note: i.note,
      warnings: warnings(i.asset.conditionStatus),
    })),
  });
}
