import type { Notification } from "@prisma/client";
import { InternalNotificationIdSchema, NotificationEventReferenceSchema } from "./notification.schema";
import type { NotificationDto } from "./notification.types";

export function mapNotification(row: Notification): NotificationDto {
  const reference = NotificationEventReferenceSchema.parse({ eventType: row.eventType, referenceType: row.referenceType, headerId: row.referenceId });
  return {
    id: InternalNotificationIdSchema.parse(row.id).toString(), eventType: reference.eventType,
    title: row.title, message: row.message, referenceType: reference.referenceType,
    referenceId: reference.headerId.toString(), readAt: row.readAt === null ? null : row.readAt.toISOString(), createdAt: row.createdAt.toISOString(),
  };
}
