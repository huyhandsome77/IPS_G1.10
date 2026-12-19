import { Prisma, type PrismaClient } from "@prisma/client";
import { AppError, NotFoundError } from "../../lib/errors";
import { approvedEventDefinition, allocationEventRecipient, movementEventRecipient, buildNotificationEventKey } from "./notification.events";
import { mapNotification } from "./notification.mapper";
import { AuthoritativeNotificationRecipientPolicy } from "./notification.policy";
import { assertNotificationTransaction, NotificationRepository } from "./notification.repository";
import { InternalNotificationIdSchema, InternalNotificationListQuerySchema, NotificationEmissionContextSchema } from "./notification.schema";
import { notificationTemplate } from "./notification.templates";
import type { NotificationDto, NotificationEmissionContext, NotificationEmissionResult, NotificationListQuery, NotificationPagination, NotificationRecipientPolicy } from "./notification.types";

export class NotificationService {
  constructor(private readonly db: PrismaClient, private readonly repository = new NotificationRepository(),
    private readonly policy: NotificationRecipientPolicy = new AuthoritativeNotificationRecipientPolicy()) {}

  async list(recipientId: bigint, input: Partial<NotificationListQuery> = {}): Promise<{ data: NotificationDto[]; pagination: NotificationPagination }> {
    InternalNotificationIdSchema.parse(recipientId);
    const query = InternalNotificationListQuerySchema.parse(input);
    // Count and items share one REPEATABLE READ snapshot. Separate API requests
    // still have independent snapshots; offset pagination is not a cursor lock.
    return this.db.$transaction(async tx => {
      const total = await this.repository.countByRecipient(tx, recipientId, query.status);
      const rows = await this.repository.findByRecipient(tx, recipientId, query);
      return { data: rows.map(mapNotification), pagination: { page: query.page, limit: query.limit, total, totalPages: Math.ceil(total / query.limit) } };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, maxWait: 15000, timeout: 60000 });
  }
  async unreadCount(recipientId: bigint): Promise<{ unreadCount: number }> {
    return { unreadCount: await this.repository.countUnread(this.db, recipientId) };
  }
  async markRead(recipientId: bigint, notificationId: bigint): Promise<{ id: string; readAt: string }> {
    return this.db.$transaction(async tx => {
      const row = await this.repository.markRead(tx, recipientId, notificationId);
      return { id: row.id.toString(), readAt: row.readAt.toISOString() };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, maxWait: 15000, timeout: 60000 });
  }
  async markAllRead(recipientId: bigint): Promise<{ updatedCount: number }> {
    return { updatedCount: await this.repository.markAllRead(this.db, recipientId) };
  }

  async emitForBusinessEvent(tx: Prisma.TransactionClient, rawContext: NotificationEmissionContext): Promise<NotificationEmissionResult> {
    assertNotificationTransaction(tx);
    const context = NotificationEmissionContextSchema.parse(rawContext);
    approvedEventDefinition(context.eventType);
    const reference = await this.repository.lockAndFindBusinessReference(tx, context.headerId);
    if (!reference) throw new NotFoundError("Business reference not found.", "NOTIFICATION_REFERENCE_NOT_FOUND");
    const recipientId = context.referenceType === "ALLOCATION"
      ? allocationEventRecipient(context, reference) : movementEventRecipient(context, reference);
    const eligibility = await this.policy.evaluate(tx, recipientId, reference, context.eventType);
    if (eligibility.status === "SKIPPED_RECIPIENT_INELIGIBLE") return { status: "SKIPPED", reason: eligibility.reason };
    if (eligibility.status !== "ELIGIBLE" || eligibility.recipientId !== recipientId)
      throw new AppError("Recipient eligibility result is invalid.", 503, "NOTIFICATION_ELIGIBILITY_INVALID");
    const template = notificationTemplate(context.eventType);
    const inserted = await this.repository.insertIfAbsent(tx, {
      recipientId, actorId: context.actorId, eventType: context.eventType, referenceType: context.referenceType,
      referenceId: reference.id, eventKey: buildNotificationEventKey({ eventType: context.eventType, referenceType: context.referenceType, headerId: reference.id }),
      title: template.title, message: template.message,
    });
    return inserted.created ? { status: "CREATED", notificationId: inserted.id.toString() } : { status: "DUPLICATE" };
  }
}
