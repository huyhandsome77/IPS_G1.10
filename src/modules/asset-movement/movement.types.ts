import type { Prisma } from "@prisma/client";
import type { CompiledAccess, Permission, SecurityDb } from "../../lib/security/grants";
import type { movementInclude } from "./movement.mapper";

export type MovementBusinessState =
  | "AWAITING_HANDOVER"
  | "AWAITING_RECEIPT"
  | "AWAITING_RECONCILIATION"
  | "COMPLETED"
  | "CANCELLED";

export type ManagedMovementType = "TRANSFER" | "RECOVERY";
export type MovementHistoryType = "ALLOCATION" | "TRANSFER" | "RECOVERY" | "LOCATION_CHANGE";
export type MovementOptionOperation = "TRANSFER" | "RECOVERY" | "LOCATION_CHANGE";
export type MovementOptionTarget = "deliverers" | "receivers" | "departments" | "locations" | "warehouses";
export type ExceptionCategory = "RECEIVER_LOCKED" | "RECEIVER_PERMISSION_REVOKED" | "RECEIVER_INELIGIBLE";
export type InspectionResult = "ELIGIBLE_FOR_TRANSFER" | "NOT_ELIGIBLE";

export type MovementEntity = Prisma.AssetTransactionGetPayload<{ include: typeof movementInclude }>;
export type MovementItemEntity = MovementEntity["items"][number];
export type MovementAccess = CompiledAccess;

export interface MovementPolicy {
  authorize(db: SecurityDb, actorId: bigint, permission: Permission): Promise<MovementAccess>;
  tryAuthorize(db: SecurityDb, actorId: bigint, permission: Permission): Promise<MovementAccess | null>;
  assertReceiverAuthorized(
    db: SecurityDb,
    receiverId: bigint,
    type: ManagedMovementType,
    target?: { departmentId: bigint | null; locationId: bigint }
  ): Promise<void>;
  assertDelivererAuthorized(
    db: SecurityDb,
    delivererId: bigint,
    type: ManagedMovementType,
    asset: { departmentId: bigint | null; locationId: bigint | null; custodianId: bigint | null }
  ): Promise<void>;
  verifyExceptionCancelCondition(
    db: SecurityDb,
    type: ManagedMovementType,
    expectedReceiverId: bigint | null,
    exceptionCategory: ExceptionCategory,
    targetDepartmentId: bigint | null,
    targetLocationId?: bigint | null
  ): Promise<void>;
  assertLocationChangeAuthorized(
    access: MovementAccess,
    actorId: bigint,
    asset: { departmentId: bigint | null; locationId: bigint | null; custodianId: bigint | null },
    toLocation: { id: bigint; departmentId: bigint | null }
  ): void;
  assertSourceAndDestinationCovered(
    access: MovementAccess,
    actorId: bigint,
    source: { departmentId: bigint | null; locationId: bigint | null; custodianId: bigint | null },
    dest: { departmentId: bigint | null; locationId: bigint | null; custodianId: bigint | null }
  ): void;
}
