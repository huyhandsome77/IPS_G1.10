import { Prisma } from "@prisma/client";
import { AppError, NotFoundError } from "../../lib/errors";
import { InternalNotificationIdSchema, InternalNotificationListQuerySchema, NotificationReadStatusSchema } from "./notification.schema";
import type { NotificationDb, NotificationInsert, NotificationListQuery, NotificationReadStatus, PersistedNotificationReference } from "./notification.types";

export function assertNotificationTransaction(tx: Prisma.TransactionClient): void {
  if (!tx || typeof tx.$queryRaw !== "function" || typeof (tx as { $transaction?: unknown }).$transaction === "function")
    throw new AppError("Emission requires the caller transaction client.", 500, "NOTIFICATION_TRANSACTION_REQUIRED");
}
function recipientWhere(recipientId: bigint, status: NotificationReadStatus): Prisma.NotificationWhereInput {
  InternalNotificationIdSchema.parse(recipientId); NotificationReadStatusSchema.parse(status);
  return { recipientId, ...(status === "READ" ? { readAt: { not: null } } : status === "UNREAD" ? { readAt: null } : {}) };
}

export class NotificationRepository {
  async insertIfAbsent(tx: Prisma.TransactionClient, value: NotificationInsert): Promise<{ created: true; id: bigint } | { created: false }> {
    assertNotificationTransaction(tx);
    InternalNotificationIdSchema.parse(value.recipientId); InternalNotificationIdSchema.parse(value.referenceId);
    if (value.actorId !== null) InternalNotificationIdSchema.parse(value.actorId);
    const rows = await tx.$queryRaw<Array<{ id: bigint }>>`
      INSERT INTO public.notifications(recipient_id,actor_id,event_type,event_key,title,message,reference_type,reference_id)
      VALUES(${value.recipientId},${value.actorId},${value.eventType},${value.eventKey},${value.title},${value.message},${value.referenceType},${value.referenceId})
      ON CONFLICT(recipient_id,event_key) DO NOTHING RETURNING id`;
    return rows.length ? { created: true, id: rows[0].id } : { created: false };
  }

  async findByRecipient(db: NotificationDb, recipientId: bigint, query: NotificationListQuery) {
    const parsed = InternalNotificationListQuerySchema.parse(query);
    return db.notification.findMany({ where: recipientWhere(recipientId, parsed.status),
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (parsed.page - 1) * parsed.limit, take: parsed.limit });
  }
  async countByRecipient(db: NotificationDb, recipientId: bigint, status: NotificationReadStatus) {
    return db.notification.count({ where: recipientWhere(recipientId, status) });
  }
  async countUnread(db: NotificationDb, recipientId: bigint) {
    return this.countByRecipient(db, recipientId, "UNREAD");
  }

  async markRead(db: NotificationDb, recipientId: bigint, notificationId: bigint): Promise<{ id: bigint; readAt: Date }> {
    InternalNotificationIdSchema.parse(recipientId); InternalNotificationIdSchema.parse(notificationId);
    const rows = await db.$queryRaw<Array<{ id: bigint; readAt: Date }>>`
      UPDATE public.notifications SET read_at=GREATEST(created_at,statement_timestamp())
      WHERE id=${notificationId} AND recipient_id=${recipientId} AND read_at IS NULL RETURNING id,read_at AS "readAt"`;
    if (rows.length) return rows[0];
    const existing = await db.notification.findFirst({ where: { id: notificationId, recipientId }, select: { id: true, readAt: true } });
    if (!existing) throw new NotFoundError("Không tìm thấy thông báo.", "NOTIFICATION_NOT_FOUND");
    if (existing.readAt === null) throw new AppError("Notification read state changed unexpectedly.", 409, "NOTIFICATION_READ_CONFLICT");
    return { id: existing.id, readAt: existing.readAt };
  }
  async markAllRead(db: NotificationDb, recipientId: bigint): Promise<number> {
    InternalNotificationIdSchema.parse(recipientId);
    return db.$executeRaw`UPDATE public.notifications SET read_at=GREATEST(created_at,statement_timestamp())
      WHERE recipient_id=${recipientId} AND read_at IS NULL`;
  }

  // Internal emission reference lookup, never an inbox lookup without recipient.
  async lockAndFindBusinessReference(tx: Prisma.TransactionClient, headerId: bigint): Promise<PersistedNotificationReference | null> {
    assertNotificationTransaction(tx); InternalNotificationIdSchema.parse(headerId);
    await tx.$queryRaw`SELECT id FROM public.asset_transactions WHERE id=${headerId} FOR UPDATE`;
    return tx.assetTransaction.findUnique({ where: { id: headerId }, select: {
      id: true, transactionType: true, status: true, receiptResult: true, createdBy: true, handoverBy: true, expectedHandoverAt: true, expectedReceiverId: true,
      respondedBy: true, respondedAt: true, receivedBy: true, receivedAt: true, completedBy: true, completedAt: true,
      items: { select: { id: true, transactionId: true, assetId: true, toCustodianId: true } },
    } });
  }
}
