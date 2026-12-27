import type { Prisma } from "@prisma/client";
import { AppError } from "../../lib/errors";
import { allocationPolicy, type AllocationPolicy } from "../asset-allocation/allocation.policy";
import { movementPolicy } from "../asset-movement/movement.policy";
import type { MovementPolicy } from "../asset-movement/movement.types";
import { assertNotificationTransaction } from "./notification.repository";
import { InternalNotificationIdSchema } from "./notification.schema";
import { approvedEventDefinition } from "./notification.events";
import type { ApprovedNotificationEvent, NotificationRecipientPolicy, PersistedNotificationReference, RecipientEligibilityResult } from "./notification.types";

export class AuthoritativeNotificationRecipientPolicy implements NotificationRecipientPolicy {
  constructor(private readonly policy: AllocationPolicy = allocationPolicy,
    private readonly movement: Pick<MovementPolicy, "authorize"> = movementPolicy) {}

  async evaluate(tx: Prisma.TransactionClient, recipientId: bigint, reference: PersistedNotificationReference,
    eventType: ApprovedNotificationEvent): Promise<RecipientEligibilityResult> {
    assertNotificationTransaction(tx); InternalNotificationIdSchema.parse(recipientId);
    const definition = approvedEventDefinition(eventType);
    if (reference.transactionType !== definition.referenceType)
      throw new AppError("Business reference type does not match the event.", 409, "NOTIFICATION_EVENT_STATE_INVALID");
    // Same transaction as business/emission. Hold the internal identity stable
    // through commit against deactivation or mapping changes; no provider call.
    const [user] = await tx.$queryRaw<Array<{ id: bigint; isActive: boolean; authUserId: string | null }>>`
      SELECT id,is_active AS "isActive",auth_user_id AS "authUserId" FROM public.users WHERE id=${recipientId} FOR SHARE`;
    if (!user) return { status: "SKIPPED_RECIPIENT_INELIGIBLE", reason: "RECIPIENT_NOT_FOUND" };
    if (!user.isActive) return { status: "SKIPPED_RECIPIENT_INELIGIBLE", reason: "RECIPIENT_INACTIVE" };
    if (user.authUserId === null) return { status: "SKIPPED_RECIPIENT_INELIGIBLE", reason: "RECIPIENT_UNMAPPED" };
    for (const permission of definition.permissions) {
      let access;
      try { access = await (definition.referenceType === "ALLOCATION" ? this.policy : this.movement).authorize(tx, recipientId, permission); }
      catch (error) {
        // Do not treat INVALID_SECURITY_GRANT, AUTHORIZATION_NOT_CONFIGURED,
        // provider/storage unavailability, SQL failures or other 403s as skips.
        if (error instanceof AppError && error.statusCode === 403 && error.code === "FORBIDDEN")
          return { status: "SKIPPED_RECIPIENT_INELIGIBLE", reason: "RECIPIENT_PERMISSION_DENIED" };
        throw error;
      }
      if (!access?.transactions || !access.assets)
        throw new AppError("Authoritative ticket scope is required.", 503, "AUTHORIZATION_NOT_CONFIGURED");
      // Minimal adapter to AllocationService/MovementService getTransactionWithAccess:
      // reuse its authoritative policy and exact FULL/PERSONAL ticket/item
      // predicates, including the handover route's visibility filter.
      const visible = await tx.assetTransaction.findFirst({ where: { AND: [
        { id: reference.id, transactionType: definition.referenceType }, access.transactions,
        { items: { every: { asset: access.transactionAssets ?? access.assets }, some: {} } },
        ...(eventType === "ALLOCATION_HANDOVER_PENDING" ? [{ OR: [
          { status: { in: ["PENDING", "COMPLETED"] } },
          { status: "CANCELLED", handoverBy: { not: null }, expectedHandoverAt: { not: null } },
        ] }] : []),
      ] }, select: { id: true } });
      if (!visible) return { status: "SKIPPED_RECIPIENT_INELIGIBLE", reason: "RECIPIENT_OUT_OF_SCOPE" };
    }
    return { status: "ELIGIBLE", recipientId };
  }
}
