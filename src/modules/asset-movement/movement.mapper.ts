import type { Prisma } from "@prisma/client";
import { warnings } from "../asset-allocation/allocation.rules";
import { serializePublic, type TicketVisibility, type TransactionViewOptions } from "../asset-allocation/allocation.mapper";
import { deriveBusinessState, eventTypeForTransaction } from "./movement.rules";
import type { MovementEntity, MovementItemEntity } from "./movement.types";

const userSelect = { select: { id: true, fullName: true } } as const;
const departmentSelect = { select: { id: true, departmentName: true } } as const;
const locationSelect = { select: { id: true, locationName: true } } as const;

export const movementInclude = {
  creator: userSelect,
  handover: userSelect,
  expectedReceiver: userSelect,
  responder: userSelect,
  receiver: userSelect,
  completer: userSelect,
  reconciler: userSelect,
  canceller: userSelect,
  items: {
    orderBy: { id: "asc" as const },
    include: {
      asset: {
        select: {
          id: true,
          assetCode: true,
          assetName: true,
          serialNumber: true,
          lifecycleStatus: true,
          conditionStatus: true,
          model: {
            select: {
              id: true,
              modelName: true,
              category: { select: { id: true, categoryName: true } },
            },
          },
        },
      },
      fromDepartment: departmentSelect,
      toDepartment: departmentSelect,
      fromLocation: locationSelect,
      toLocation: locationSelect,
      fromCustodian: userSelect,
      toCustodian: userSelect,
      inspector: userSelect,
    },
  },
} satisfies Prisma.AssetTransactionInclude;

const REDACTED_PLACE = {
  departmentId: null,
  department: null,
  locationId: null,
  location: null,
  custodianId: null,
  custodian: null,
} as const;

function projectInspection(item: MovementItemEntity) {
  if (item.inspectedBy === null || item.inspectedAt === null || item.inspectionResult === null) {
    return null;
  }
  return {
    inspectedBy: item.inspectedBy,
    inspector: item.inspector,
    inspectedAt: item.inspectedAt,
    result: item.inspectionResult,
    note: item.inspectionNote,
  };
}

function projectReconciliation(t: MovementEntity) {
  if (t.reconciledBy === null || t.reconciledAt === null || t.reconcileNote === null) {
    return null;
  }
  return {
    reconciledBy: t.reconciledBy,
    reconciler: t.reconciler,
    reconciledAt: t.reconciledAt,
    note: t.reconcileNote,
  };
}

function projectCancellation(t: MovementEntity) {
  if (t.cancelledBy === null || t.cancelledAt === null || t.cancelReason === null) {
    return null;
  }
  return {
    cancelType: t.exceptionCategory ? "EXCEPTIONAL" : "NORMAL",
    exceptionCategory: t.exceptionCategory,
    cancelledBy: t.cancelledBy,
    canceller: t.canceller,
    cancelledAt: t.cancelledAt,
    reason: t.cancelReason,
  };
}

function projectItem(
  t: MovementEntity,
  i: MovementItemEntity,
  visibility: TicketVisibility,
  actorId: bigint | undefined,
  readableAssetIds: ReadonlySet<bigint> | undefined
) {
  if (visibility === "FULL") {
    const canReadAsset = readableAssetIds === undefined ? true : readableAssetIds.has(i.assetId);
    return {
      id: i.id,
      assetId: i.assetId,
      asset: canReadAsset ? i.asset : null,
      from: {
        departmentId: i.fromDepartmentId,
        department: i.fromDepartment,
        locationId: i.fromLocationId,
        location: i.fromLocation,
        custodianId: i.fromCustodianId,
        custodian: i.fromCustodian,
      },
      to: {
        departmentId: i.toDepartmentId,
        department: i.toDepartment,
        locationId: i.toLocationId,
        location: i.toLocation,
        custodianId: i.toCustodianId,
        custodian: i.toCustodian,
      },
      designatedRecipient: t.expectedReceiver ?? i.toCustodian,
      conditionAfter: i.conditionAfter,
      inspection: projectInspection(i),
      note: i.note,
      warnings: canReadAsset ? warnings(i.asset.conditionStatus) : [],
    };
  }

  // Strict PERSONAL redaction per Design v1.1 Section 8.2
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

  const to =
    isRecipient || isDeliverer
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
    inspection: null,
    note: null,
    warnings: [],
  };
}

export function mapMovementTransaction(t: MovementEntity, options?: TransactionViewOptions) {
  const visibility: TicketVisibility = options?.visibility ?? "FULL";
  const actorId = options?.actorId;
  const readableAssetIds = options?.readableAssetIds;
  const isPersonal = visibility === "PERSONAL";

  const projectedItems = t.items.map((i) => projectItem(t, i, visibility, actorId, readableAssetIds));
  const rawItem = t.items.length === 1 ? t.items[0] : null;
  const item = projectedItems.length === 1 ? projectedItems[0] : null;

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
    businessState: deriveBusinessState(t.status, t.receiptResult),
    transactionCode: t.transactionCode,
    transactionType: t.transactionType,
    status: t.status,
    allocationType: t.allocationType,
    reason: isPersonal ? null : t.reason,
    createdBy: t.createdBy,
    creator: t.creator,
    handoverBy: t.handoverBy,
    handover: t.handover,
    expectedReceiverId: canSeeReceiptActors ? t.expectedReceiverId : null,
    expectedReceiver: canSeeReceiptActors ? t.expectedReceiver : null,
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
    inspection: isPersonal ? null : (item?.inspection ?? null),
    reconciliation: isPersonal ? null : projectReconciliation(t),
    cancellation: isPersonal ? null : projectCancellation(t),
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

export interface HistoryEventRow {
  id: bigint;
  referenceId: bigint | null;
  eventType: string;
  oldValue: string | null;
  newValue: string | null;
  changedBy: bigint | null;
  actor: { id: bigint; fullName: string } | null;
  createdAt: Date;
}

export function mapMovementHistoryEntry(
  t: MovementEntity,
  options: TransactionViewOptions,
  allEvents: ReadonlyArray<HistoryEventRow>
) {
  const base = mapMovementTransaction(t, options) as Record<string, unknown>;
  const matchedEvents = allEvents.filter((e) => e.referenceId === t.id);
  const effectiveAt = t.completedAt ?? t.reconciledAt ?? matchedEvents[0]?.createdAt ?? null;
  const eventType = eventTypeForTransaction(t.transactionType, t.status, t.reconciledBy !== null);
  const events =
    options.visibility === "FULL"
      ? serializePublic(
          matchedEvents.map((e) => ({
            id: e.id,
            eventType: e.eventType,
            oldValue: e.oldValue,
            newValue: e.newValue,
            changedBy: e.changedBy,
            changer: e.actor,
            createdAt: e.createdAt,
          }))
        )
      : [];

  return {
    ...base,
    transactionId: t.id.toString(),
    effectiveAt: effectiveAt ? effectiveAt.toISOString() : null,
    eventType,
    events,
  };
}

export function mapEligibleAsset(asset: {
  id: bigint;
  assetCode: string;
  assetName: string;
  serialNumber: string | null;
  conditionStatus: string;
  lifecycleStatus: string;
  departmentId: bigint | null;
  department: { id: bigint; departmentName: string } | null;
  locationId: bigint | null;
  location: { id: bigint; locationName: string } | null;
  custodianId: bigint | null;
  custodian: { id: bigint; fullName: string } | null;
  model: {
    id: bigint;
    modelName: string;
    category: { id: bigint; categoryName: string };
  };
}) {
  return serializePublic({
    ...asset,
    category: asset.model.category,
    warnings: warnings(asset.conditionStatus),
  });
}
