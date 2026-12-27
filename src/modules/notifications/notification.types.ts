import type { AssetTransaction, AssetTransactionItem, Notification, Prisma, PrismaClient } from "@prisma/client";
import type { Permission } from "../../lib/security/grants";

export const APPROVED_NOTIFICATION_EVENTS = Object.freeze([
  "ALLOCATION_HANDOVER_PENDING", "ALLOCATION_RECEIVED", "ALLOCATION_NOT_RECEIVED",
  "TRANSFER_HANDOVER_PENDING", "TRANSFER_RECEIVED", "TRANSFER_NOT_RECEIVED",
  "RECOVERY_HANDOVER_PENDING", "RECOVERY_RECEIVED", "RECOVERY_NOT_RECEIVED",
] as const);
export const MAINTENANCE_NOTIFICATION_REFERENCES = Object.freeze({
  MAINTENANCE_WORK_ASSIGNED: "MAINTENANCE_WORK",
  MAINTENANCE_WORK_REASSIGNED: "MAINTENANCE_WORK",
  MAINTENANCE_RESULT_FOLLOW_UP: "MAINTENANCE_RESULT",
  MAINTENANCE_WORK_COMPLETED: "MAINTENANCE_WORK",
  MAINTENANCE_RESULT_DEFECT_FOUND: "MAINTENANCE_RESULT",
  MAINTENANCE_INSPECTION_DEFECT_FOUND: "MAINTENANCE_INSPECTION",
} as const);
export type MaintenanceNotificationEvent = keyof typeof MAINTENANCE_NOTIFICATION_REFERENCES;
export const MAINTENANCE_NOTIFICATION_EVENTS = Object.freeze(
  Object.keys(MAINTENANCE_NOTIFICATION_REFERENCES) as MaintenanceNotificationEvent[],
);
export const NOTIFICATION_EVENT_TYPES = Object.freeze([...APPROVED_NOTIFICATION_EVENTS, ...MAINTENANCE_NOTIFICATION_EVENTS]);
export const NOTIFICATION_REFERENCE_TYPES = Object.freeze([
  "ALLOCATION", "TRANSFER", "RECOVERY", "MAINTENANCE_WORK", "MAINTENANCE_RESULT", "MAINTENANCE_INSPECTION",
] as const);
export const NOTIFICATION_READ_STATUSES = Object.freeze(["ALL", "READ", "UNREAD"] as const);
export type NotificationEventType = typeof NOTIFICATION_EVENT_TYPES[number];
export type ApprovedNotificationEvent = typeof APPROVED_NOTIFICATION_EVENTS[number];
export type NotificationReferenceType = typeof NOTIFICATION_REFERENCE_TYPES[number];
export type NotificationReadStatus = typeof NOTIFICATION_READ_STATUSES[number];
export type NotificationDb = PrismaClient | Prisma.TransactionClient;

export interface NotificationDto {
  id: string;
  eventType: NotificationEventType;
  title: string;
  message: string;
  referenceType: NotificationReferenceType;
  referenceId: string;
  readAt: string | null;
  createdAt: string;
}
export interface NotificationListQuery { page: number; limit: number; status: NotificationReadStatus }
export interface NotificationPagination { page: number; limit: number; total: number; totalPages: number }
export interface NotificationEmissionContext {
  eventType: ApprovedNotificationEvent;
  referenceType: "ALLOCATION" | "TRANSFER" | "RECOVERY";
  headerId: bigint;
  actorId: bigint;
}
export type RecipientIneligibilityReason = "RECIPIENT_NOT_FOUND" | "RECIPIENT_INACTIVE" | "RECIPIENT_UNMAPPED"
  | "RECIPIENT_PERMISSION_DENIED" | "RECIPIENT_OUT_OF_SCOPE";
export type RecipientEligibilityResult =
  | { status: "ELIGIBLE"; recipientId: bigint }
  | { status: "SKIPPED_RECIPIENT_INELIGIBLE"; reason: RecipientIneligibilityReason };
export type NotificationEmissionResult =
  | { status: "CREATED"; notificationId: string }
  | { status: "DUPLICATE" }
  | { status: "SKIPPED"; reason: RecipientIneligibilityReason };
export interface NotificationEventDefinition {
  readonly referenceType: NotificationEmissionContext["referenceType"];
  readonly approval: "BUSINESS_APPROVED" | "PENDING_BUSINESS_CONFIRMATION";
  readonly permissions: readonly Permission[];
}
export type PersistedNotificationReference = Pick<AssetTransaction,
  "id" | "transactionType" | "status" | "receiptResult" | "createdBy" | "handoverBy" | "expectedHandoverAt"
  | "respondedBy" | "respondedAt" | "receivedBy" | "receivedAt" | "completedBy" | "completedAt"
  | "expectedReceiverId"
> & { items: Array<Pick<AssetTransactionItem, "id" | "transactionId" | "assetId" | "toCustodianId">> };
export interface NotificationRecipientPolicy {
  evaluate(tx: Prisma.TransactionClient, recipientId: bigint, reference: PersistedNotificationReference,
    eventType: ApprovedNotificationEvent): Promise<RecipientEligibilityResult>;
}
export type NotificationInsert = Pick<Notification, "recipientId" | "actorId" | "eventKey" | "title" | "message" | "referenceId">
  & { eventType: NotificationEventType; referenceType: NotificationReferenceType };
