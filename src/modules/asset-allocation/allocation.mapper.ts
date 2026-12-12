import { Prisma } from "@prisma/client";
import { allocationStatus, warnings } from "./allocation.rules";
import { mapAssetEntityToDto, type CompleteAssetEntity } from "../assets/asset.mapper";
import type { AssetSearchResponseDto } from "../assets/asset.types";

export type TicketVisibility = "FULL" | "PERSONAL";

export interface TransactionViewOptions {
  visibility: TicketVisibility;
  actorId?: bigint;
  // Set of assetIds currently readable via the caller's `asset.read` scope.
  // Never inferred from ticket visibility.
  readableAssetIds?: ReadonlySet<bigint>;
}

const user = { select: { id: true, fullName: true } } as const;
const department = { select: { id: true, departmentName: true } } as const;
const location = { select: { id: true, locationName: true } } as const;
export const transactionInclude = {
  creator: user, handover: user, expectedReceiver: user, responder: user, receiver: user, completer: user,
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

const REDACTED_PLACE = {
  departmentId: null,
  department: null,
  locationId: null,
  location: null,
  custodianId: null,
  custodian: null,
} as const;

type TransactionItemEntity = TransactionEntity["items"][number];

function projectItemForView(
  t: TransactionEntity,
  i: TransactionItemEntity,
  visibility: TicketVisibility,
  actorId: bigint | undefined,
  readableAssetIds: ReadonlySet<bigint> | undefined
) {
  if (visibility === "FULL") {
    const canReadAsset = readableAssetIds === undefined ? true : readableAssetIds.has(i.assetId);
    const from = {
      departmentId: i.fromDepartmentId,
      department: i.fromDepartment,
      locationId: i.fromLocationId,
      location: i.fromLocation,
      custodianId: i.fromCustodianId,
      custodian: i.fromCustodian,
    };
    const to = {
      departmentId: i.toDepartmentId,
      department: i.toDepartment,
      locationId: i.toLocationId,
      location: i.toLocation,
      custodianId: i.toCustodianId,
      custodian: i.toCustodian,
    };
    return {
      id: i.id,
      assetId: i.assetId,
      asset: canReadAsset ? i.asset : null,
      from,
      to,
      designatedRecipient: t.expectedReceiver ?? i.toCustodian,
      conditionAfter: i.conditionAfter,
      note: i.note,
      warnings: canReadAsset ? warnings(i.asset.conditionStatus) : [],
    };
  }

  // PERSONAL view: strictly minimize exposed fields at both header and items.
  // Never expose nested current asset profile, redacted department metadata,
  // unrelated source/destination details, or sensitive notes.
  const isSourceCustodian = actorId !== undefined && i.fromCustodianId === actorId;
  const isRecipient = actorId !== undefined && (i.toCustodianId === actorId || t.expectedReceiverId === actorId);
  const isDeliverer = actorId !== undefined && t.handoverBy === actorId;

  const from = isSourceCustodian
    ? {
        departmentId: null,
        department: null,
        locationId: i.fromLocationId,
        location: i.fromLocation,
        custodianId: i.fromCustodianId,
        custodian: i.fromCustodian,
      }
    : { ...REDACTED_PLACE };

  const to = isRecipient || isDeliverer
    ? {
        departmentId: null,
        department: null,
        locationId: i.toLocationId,
        location: i.toLocation,
        custodianId: i.toCustodianId,
        custodian: i.toCustodian,
      }
    : { ...REDACTED_PLACE };

  return {
    id: i.id,
    assetId: i.assetId,
    asset: null,
    from,
    to,
    designatedRecipient: isRecipient || isDeliverer ? (t.expectedReceiver ?? i.toCustodian) : null,
    conditionAfter: i.conditionAfter,
    note: null,
    warnings: [],
  };
}

export function mapTransaction(t: TransactionEntity, options?: TransactionViewOptions) {
  const visibility: TicketVisibility = options?.visibility ?? "FULL";
  const actorId = options?.actorId;
  const readableAssetIds = options?.readableAssetIds;

  const projectedItems = t.items.map((i) => projectItemForView(t, i, visibility, actorId, readableAssetIds));
  const rawItem = t.items.length === 1 ? t.items[0] : null;
  const item = projectedItems.length === 1 ? projectedItems[0] : null;

  const isPersonal = visibility === "PERSONAL";
  const isRecipientOrResponder =
    actorId !== undefined &&
    (t.expectedReceiverId === actorId ||
      t.respondedBy === actorId ||
      t.receivedBy === actorId ||
      (rawItem !== null && rawItem.toCustodianId === actorId));
  const isDeliverer = actorId !== undefined && t.handoverBy === actorId;
  const canSeeReceiptActors = !isPersonal || isRecipientOrResponder || isDeliverer;

  return serializePublic({
    id: t.id,
    visibility,
    transactionCode: t.transactionCode,
    transactionType: t.transactionType,
    status: t.status,
    allocationType: t.allocationType,
    reason: isPersonal ? null : t.reason,
    createdBy: t.createdBy,
    creator: t.creator,
    handoverBy: t.handoverBy,
    handover: t.handover,
    respondedBy: canSeeReceiptActors ? t.respondedBy : null,
    responder: canSeeReceiptActors ? t.responder : null,
    receivedBy: canSeeReceiptActors ? t.receivedBy : null,
    receiver: canSeeReceiptActors ? t.receiver : null,
    completedBy: canSeeReceiptActors ? t.completedBy : null,
    completer: canSeeReceiptActors ? t.completer : null,
    receiptResult: t.receiptResult,
    receiptNote: !isPersonal || isRecipientOrResponder ? t.receiptNote : null,
    expectedHandoverAt: t.expectedHandoverAt,
    respondedAt: t.respondedAt,
    receivedAt: t.receivedAt,
    completedAt: t.completedAt,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
    assetId: rawItem?.assetId ?? null,
    assetCode: rawItem?.asset.assetCode ?? null,
    assetName: rawItem?.asset.assetName ?? null,
    asset: item?.asset ?? null,
    from: item?.from ?? null,
    to: item?.to ?? null,
    designatedRecipient: item?.designatedRecipient ?? null,
    conditionAfter: item?.conditionAfter ?? null,
    items: projectedItems,
  });
}
