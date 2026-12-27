import { z } from "zod";
import { APPROVED_NOTIFICATION_EVENTS, NOTIFICATION_EVENT_TYPES, NOTIFICATION_REFERENCE_TYPES, NOTIFICATION_READ_STATUSES } from "./notification.types";

export const MAX_NOTIFICATION_ID = BigInt("9223372036854775807");
const canonicalId = /^[1-9]\d{0,18}$/;
// External IDs are strings; internal identities remain bigint throughout.
export const NotificationIdSchema = z.string().regex(canonicalId).refine(
  value => value.trim() === value && canonicalId.test(value) && BigInt(value) <= MAX_NOTIFICATION_ID, "Expected a canonical PostgreSQL BIGINT ID"
);
export const InternalNotificationIdSchema = z.bigint().min(BigInt(1)).max(MAX_NOTIFICATION_ID);
export const NotificationEventTypeSchema = z.enum(NOTIFICATION_EVENT_TYPES);
export const NotificationReferenceTypeSchema = z.enum(NOTIFICATION_REFERENCE_TYPES);
export const NotificationReadStatusSchema = z.enum(NOTIFICATION_READ_STATUSES);
// Reject whitespace rather than trim it; JS regex `$` can match before a final newline.
const canonicalDecimal = (value: string) => value.trim() === value;
const pageQuery = z.string().max(6).regex(/^[1-9]\d*$/).refine(canonicalDecimal).transform(Number).pipe(z.number().int().min(1).max(100000));
const limitQuery = z.string().max(3).regex(/^[1-9]\d*$/).refine(canonicalDecimal).transform(Number).pipe(z.number().int().min(1).max(100));
export const NotificationListQuerySchema = z.object({
  page: pageQuery.default(1), limit: limitQuery.default(20), status: NotificationReadStatusSchema.default("ALL"),
}).strict();
// Repository input is already parsed metadata, separate from HTTP query strings.
export const InternalNotificationListQuerySchema = z.object({
  page: z.number().int().min(1).max(100000).default(1), limit: z.number().int().min(1).max(100).default(20),
  status: NotificationReadStatusSchema.default("ALL"),
}).strict();
const referenceFields = {
  eventType: NotificationEventTypeSchema, referenceType: NotificationReferenceTypeSchema, headerId: InternalNotificationIdSchema,
};
const compatible = (value: { eventType: string; referenceType: string }) => value.eventType.startsWith(value.referenceType + "_");
export const NotificationEventReferenceSchema = z.object(referenceFields).strict().refine(compatible, "Event/reference mismatch");
export const NotificationEmissionContextSchema = z.object({
  ...referenceFields,
  eventType: z.enum(APPROVED_NOTIFICATION_EVENTS),
  referenceType: z.enum(["ALLOCATION", "TRANSFER", "RECOVERY"]),
  actorId: InternalNotificationIdSchema,
})
  .strict().refine(compatible, "Event/reference mismatch");
