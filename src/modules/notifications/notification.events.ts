import { AppError } from "../../lib/errors";
import { InternalNotificationIdSchema, NotificationEventReferenceSchema } from "./notification.schema";
import { APPROVED_NOTIFICATION_EVENTS, type ApprovedNotificationEvent, type NotificationEventType,
  type NotificationEventDefinition, type NotificationEmissionContext, type PersistedNotificationReference } from "./notification.types";

export const NOTIFICATION_EVENT_DEFINITIONS: Readonly<Record<ApprovedNotificationEvent, NotificationEventDefinition>> = Object.freeze({
  ALLOCATION_HANDOVER_PENDING: { referenceType: "ALLOCATION", approval: "BUSINESS_APPROVED", permissions: ["asset.handover.read", "asset.handover.receive"] },
  ALLOCATION_RECEIVED: { referenceType: "ALLOCATION", approval: "BUSINESS_APPROVED", permissions: ["asset.allocation.read"] },
  ALLOCATION_NOT_RECEIVED: { referenceType: "ALLOCATION", approval: "BUSINESS_APPROVED", permissions: ["asset.allocation.read"] },
  TRANSFER_HANDOVER_PENDING: { referenceType: "TRANSFER", approval: "BUSINESS_APPROVED", permissions: ["asset.transfer.read", "asset.transfer.receive"] },
  TRANSFER_RECEIVED: { referenceType: "TRANSFER", approval: "BUSINESS_APPROVED", permissions: ["asset.transfer.read"] },
  TRANSFER_NOT_RECEIVED: { referenceType: "TRANSFER", approval: "BUSINESS_APPROVED", permissions: ["asset.transfer.read"] },
  RECOVERY_HANDOVER_PENDING: { referenceType: "RECOVERY", approval: "BUSINESS_APPROVED", permissions: ["asset.recovery.read", "asset.recovery.receive"] },
  RECOVERY_RECEIVED: { referenceType: "RECOVERY", approval: "BUSINESS_APPROVED", permissions: ["asset.recovery.read"] },
  RECOVERY_NOT_RECEIVED: { referenceType: "RECOVERY", approval: "BUSINESS_APPROVED", permissions: ["asset.recovery.read"] },
});
for (const definition of Object.values(NOTIFICATION_EVENT_DEFINITIONS)) {
  Object.freeze(definition.permissions); Object.freeze(definition);
}
export const PENDING_NOTIFICATION_EVENTS = Object.freeze(
  APPROVED_NOTIFICATION_EVENTS.filter(event => NOTIFICATION_EVENT_DEFINITIONS[event].approval !== "BUSINESS_APPROVED"),
);

export function approvedEventDefinition(event: NotificationEventType): NotificationEventDefinition {
  const definition = NOTIFICATION_EVENT_DEFINITIONS[event as ApprovedNotificationEvent];
  if (!definition || definition.approval !== "BUSINESS_APPROVED")
    throw new AppError("Notification event is not business-approved.", 409, "NOTIFICATION_EVENT_NOT_APPROVED");
  return definition;
}
export function buildNotificationEventKey(value: Pick<NotificationEmissionContext, "eventType" | "referenceType" | "headerId">): string {
  const reference = NotificationEventReferenceSchema.parse(value);
  return `${reference.referenceType}:${reference.headerId.toString()}:${reference.eventType}:V1`;
}

// Validates the persisted post-state, NOT proof that a transition just occurred.
// The future business hook must call this only after its successful transition.
export function allocationEventRecipient(context: NotificationEmissionContext, reference: PersistedNotificationReference): bigint {
  const invalid = () => { throw new AppError("Persisted notification reference/state is invalid.", 409, "NOTIFICATION_EVENT_STATE_INVALID"); };
  if (reference.id !== context.headerId || reference.transactionType !== "ALLOCATION" || reference.items.length !== 1) return invalid();
  const item = reference.items[0];
  if (item.transactionId !== reference.id || item.toCustodianId === null || reference.handoverBy === null || reference.expectedHandoverAt === null)
    return invalid();
  InternalNotificationIdSchema.parse(item.id); InternalNotificationIdSchema.parse(item.assetId);
  InternalNotificationIdSchema.parse(item.toCustodianId); InternalNotificationIdSchema.parse(reference.createdBy);
  if (context.eventType === "ALLOCATION_HANDOVER_PENDING") {
    if (reference.status !== "PENDING" || reference.receiptResult !== null || reference.respondedBy !== null || reference.respondedAt !== null
      || reference.receivedBy !== null || reference.receivedAt !== null || reference.completedBy !== null || reference.completedAt !== null) return invalid();
    return item.toCustodianId;
  }
  if (reference.respondedBy !== context.actorId || reference.respondedAt === null || item.toCustodianId !== context.actorId) return invalid();
  if (context.eventType === "ALLOCATION_RECEIVED") {
    if (reference.status !== "COMPLETED" || reference.receiptResult !== "RECEIVED" || reference.receivedBy !== context.actorId
      || reference.completedBy !== context.actorId || reference.receivedAt === null || reference.completedAt === null) return invalid();
  } else if (context.eventType === "ALLOCATION_NOT_RECEIVED") {
    if (reference.status !== "CANCELLED" || reference.receiptResult !== "NOT_RECEIVED" || reference.receivedBy !== null
      || reference.receivedAt !== null || reference.completedBy !== null || reference.completedAt !== null) return invalid();
  } else return invalid();
  return reference.createdBy;
}

// Movement has its own persisted state contract: a NOT_RECEIVED result remains
// PENDING until reconciliation. Keep ALLOCATION's CANCELLED validator separate.
export function movementEventRecipient(context: NotificationEmissionContext, reference: PersistedNotificationReference): bigint {
  const invalid = () => { throw new AppError("Persisted notification reference/state is invalid.", 409, "NOTIFICATION_EVENT_STATE_INVALID"); };
  const definition = approvedEventDefinition(context.eventType);
  if (definition.referenceType === "ALLOCATION" || context.referenceType !== definition.referenceType
    || reference.transactionType !== definition.referenceType || reference.id !== context.headerId || reference.items.length !== 1) return invalid();
  const item = reference.items[0];
  if (item.transactionId !== reference.id || reference.expectedReceiverId === null
    || reference.handoverBy === null || reference.expectedHandoverAt === null) return invalid();
  InternalNotificationIdSchema.parse(reference.id); InternalNotificationIdSchema.parse(reference.expectedReceiverId);
  InternalNotificationIdSchema.parse(reference.createdBy); InternalNotificationIdSchema.parse(reference.handoverBy);
  InternalNotificationIdSchema.parse(context.actorId); InternalNotificationIdSchema.parse(item.id); InternalNotificationIdSchema.parse(item.assetId);
  if (reference.transactionType === "TRANSFER" && item.toCustodianId !== reference.expectedReceiverId) return invalid();
  if (reference.transactionType === "RECOVERY" && item.toCustodianId !== null) return invalid();
  switch (context.eventType) {
    case "TRANSFER_HANDOVER_PENDING":
    case "RECOVERY_HANDOVER_PENDING":
      if (reference.status !== "PENDING" || reference.receiptResult !== null || reference.respondedBy !== null || reference.respondedAt !== null
        || reference.receivedBy !== null || reference.receivedAt !== null || reference.completedBy !== null || reference.completedAt !== null) return invalid();
      return reference.expectedReceiverId;
    case "TRANSFER_RECEIVED":
    case "RECOVERY_RECEIVED":
      if (reference.status !== "COMPLETED" || reference.receiptResult !== "RECEIVED" || reference.receivedBy !== context.actorId
        || reference.receivedAt === null || reference.completedBy !== context.actorId || reference.completedAt === null) return invalid();
      break;
    case "TRANSFER_NOT_RECEIVED":
    case "RECOVERY_NOT_RECEIVED":
      if (reference.status !== "PENDING" || reference.receiptResult !== "NOT_RECEIVED" || reference.receivedBy !== null
        || reference.receivedAt !== null || reference.completedBy !== null || reference.completedAt !== null) return invalid();
      break;
    default: return invalid();
  }
  if (reference.respondedBy !== context.actorId || reference.respondedAt === null || reference.expectedReceiverId !== context.actorId) return invalid();
  return reference.createdBy;
}
