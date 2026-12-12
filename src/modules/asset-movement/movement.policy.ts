import { AppError, ConflictError, UnprocessableEntityError } from "../../lib/errors";
import { databaseGrantSource } from "../../lib/security/database-grants";
import {
  compileScopes,
  isTransactionCoveredByFullScope,
  loadScopes,
  missingGrantSource,
  type Permission,
  type PermissionGrantSource,
  type ResolvedScope,
  type SecurityDb,
} from "../../lib/security/grants";
import type {
  ExceptionCategory,
  ManagedMovementType,
  MovementAccess,
  MovementPolicy,
} from "./movement.types";

function scopeCoversTarget(
  scope: ResolvedScope,
  departmentId: bigint | null,
  locationId: bigint | null,
  allowSelf: boolean
): boolean {
  if (scope.all) return true;
  if (allowSelf && scope.self) return true;
  if (departmentId !== null && scope.departments.includes(departmentId)) return true;
  const locations = scope.locations ?? [];
  if (locationId !== null && locations.includes(locationId)) return true;
  return false;
}

export class RbacMovementPolicy implements MovementPolicy {
  constructor(private readonly grants: PermissionGrantSource = missingGrantSource) {}

  async authorize(db: SecurityDb, actorId: bigint, permission: Permission): Promise<MovementAccess> {
    const scope = await loadScopes(db, this.grants, actorId, permission);
    const actor = await db.user.findFirst({ where: { id: actorId, isActive: true }, select: { id: true } });
    if (!actor) throw new AppError("Active authenticated user required.", 401, "AUTH_REQUIRED");
    return compileScopes(actorId, scope);
  }

  async tryAuthorize(db: SecurityDb, actorId: bigint, permission: Permission): Promise<MovementAccess | null> {
    try {
      return await this.authorize(db, actorId, permission);
    } catch (error) {
      if (error instanceof AppError && error.statusCode === 403 && (error.code === "FORBIDDEN" || error.code === "AUTHORITY_FORBIDDEN")) {
        return null;
      }
      throw error;
    }
  }

  async assertReceiverAuthorized(
    db: SecurityDb,
    receiverId: bigint,
    type: ManagedMovementType,
    target?: { departmentId: bigint | null; locationId: bigint }
  ): Promise<void> {
    const user = await db.user.findFirst({ where: { id: receiverId, isActive: true }, select: { id: true } });
    if (!user) {
      throw new UnprocessableEntityError("Designated receiver is invalid or inactive.", "INVALID_RECIPIENT");
    }

    const permission: Permission = type === "TRANSFER" ? "asset.transfer.receive" : "asset.recovery.receive";
    let scope: ResolvedScope;
    try {
      scope = await loadScopes(db, this.grants, receiverId, permission);
    } catch (error) {
      if (error instanceof AppError && error.statusCode === 403 && error.code === "FORBIDDEN") {
        throw new AppError(
          type === "RECOVERY"
            ? "Designated recovery receiver must be an active NVQLTS with asset.recovery.receive permission."
            : "Designated transfer receiver does not hold active asset.transfer.receive permission.",
          403,
          "AUTHORITY_FORBIDDEN"
        );
      }
      throw error;
    }

    if (target) {
      const covered = scopeCoversTarget(scope, target.departmentId, target.locationId, true);
      if (!covered) {
        throw new AppError(
          "Designated receiver's scope does not cover the destination target.",
          403,
          "AUTHORITY_FORBIDDEN"
        );
      }
    }
  }

  async assertDelivererAuthorized(
    db: SecurityDb,
    delivererId: bigint,
    type: ManagedMovementType,
    asset: { departmentId: bigint | null; locationId: bigint | null; custodianId: bigint | null }
  ): Promise<void> {
    const deliverer = await db.user.findFirst({ where: { id: delivererId, isActive: true }, select: { id: true } });
    if (!deliverer) {
      throw new UnprocessableEntityError("Handover user is invalid or inactive.", "INVALID_HANDOVER_USER");
    }

    // DEC-BA-04: current active custodian of the asset is always a valid physical deliverer.
    if (asset.custodianId !== null && asset.custodianId === delivererId) {
      return;
    }

    // Otherwise, handoverBy must be an authorized NVQLTS holding deliver permission covering the source asset.
    const permission: Permission = type === "TRANSFER" ? "asset.transfer.deliver" : "asset.recovery.deliver";
    let scope: ResolvedScope;
    try {
      scope = await loadScopes(db, this.grants, delivererId, permission);
    } catch (error) {
      if (error instanceof AppError && error.statusCode === 403 && error.code === "FORBIDDEN") {
        throw new AppError(
          "Handover user must be the current custodian or an authorized manager covering the source asset.",
          403,
          "AUTHORITY_FORBIDDEN"
        );
      }
      throw error;
    }

    const coversSource = scopeCoversTarget(scope, asset.departmentId, asset.locationId, false);
    if (!coversSource) {
      throw new AppError(
        "Handover user's permission scope does not cover the source asset.",
        403,
        "AUTHORITY_FORBIDDEN"
      );
    }
  }

  async verifyExceptionCancelCondition(
    db: SecurityDb,
    type: ManagedMovementType,
    expectedReceiverId: bigint | null,
    exceptionCategory: ExceptionCategory,
    targetDepartmentId: bigint | null,
    targetLocationId: bigint | null = null
  ): Promise<void> {
    if (expectedReceiverId === null) {
      throw new ConflictError("Exceptional cancellation requires a designated receiver on the transaction.", "EXCEPTION_CONDITION_NOT_MET");
    }

    // Keep the account/department evidence stable through the cancellation commit.
    await db.$queryRaw`SELECT id FROM public.users WHERE id = ${expectedReceiverId} FOR SHARE`;
    const receiver = await db.user.findUnique({
      where: { id: expectedReceiverId },
      select: { id: true, isActive: true, departmentId: true },
    });

    if (exceptionCategory === "RECEIVER_LOCKED") {
      if (receiver && receiver.isActive) {
        throw new ConflictError(
          "Designated receiver account is still active; RECEIVER_LOCKED condition is not met.",
          "EXCEPTION_CONDITION_NOT_MET"
        );
      }
      return;
    }

    if (!receiver || !receiver.isActive) {
      throw new ConflictError(
        "Designated receiver account is inactive; use exceptionCategory RECEIVER_LOCKED.",
        "EXCEPTION_CONDITION_NOT_MET"
      );
    }

    const permission: Permission = type === "TRANSFER" ? "asset.transfer.receive" : "asset.recovery.receive";

    if (exceptionCategory === "RECEIVER_PERMISSION_REVOKED") {
      let hasValidPermission = false;
      try {
        const scope = await loadScopes(db, this.grants, receiver.id, permission);
        hasValidPermission = scopeCoversTarget(scope, targetDepartmentId, targetLocationId, true);
      } catch (error) {
        if (error instanceof AppError && error.statusCode === 403 && error.code === "FORBIDDEN") {
          hasValidPermission = false;
        } else {
          throw error;
        }
      }
      if (hasValidPermission) {
        throw new ConflictError(
          "Designated receiver still holds valid receipt permission; RECEIVER_PERMISSION_REVOKED condition is not met.",
          "EXCEPTION_CONDITION_NOT_MET"
        );
      }
      return;
    }

    // RECEIVER_INELIGIBLE
    if (type === "TRANSFER") {
      if (targetDepartmentId !== null) {
        if (receiver.departmentId === targetDepartmentId) {
          throw new ConflictError(
            "Designated transfer receiver still satisfies business eligibility; RECEIVER_INELIGIBLE condition is not met.",
            "EXCEPTION_CONDITION_NOT_MET"
          );
        }
        return;
      }
      // For non-department transfers, receiver is ineligible only if they no longer hold active transfer receive authority.
      let stillEligible = false;
      try {
        const scope = await loadScopes(db, this.grants, receiver.id, "asset.transfer.receive");
        stillEligible = scopeCoversTarget(scope, null, targetLocationId, true);
      } catch (error) {
        if (error instanceof AppError && error.statusCode === 403 && error.code === "FORBIDDEN") {
          stillEligible = false;
        } else {
          throw error;
        }
      }
      if (stillEligible) {
        throw new ConflictError(
          "Designated transfer receiver still satisfies business eligibility; RECEIVER_INELIGIBLE condition is not met.",
          "EXCEPTION_CONDITION_NOT_MET"
        );
      }
      return;
    }

    // RECOVERY: ineligible if receiver no longer holds active NVQLTS/ASSET_MANAGER role or scope for destination warehouse
    let stillEligible = false;
    try {
      const scope = await loadScopes(db, this.grants, receiver.id, "asset.recovery.receive");
      stillEligible = scopeCoversTarget(scope, targetDepartmentId, targetLocationId, true);
    } catch (error) {
      if (error instanceof AppError && error.statusCode === 403 && error.code === "FORBIDDEN") {
        stillEligible = false;
      } else {
        throw error;
      }
    }
    if (stillEligible) {
      throw new ConflictError(
        "Designated recovery receiver is still eligible; RECEIVER_INELIGIBLE condition is not met.",
        "EXCEPTION_CONDITION_NOT_MET"
      );
    }
  }

  assertLocationChangeAuthorized(
    access: MovementAccess,
    actorId: bigint,
    asset: { departmentId: bigint | null; locationId: bigint | null; custodianId: bigint | null },
    toLocation: { id: bigint; departmentId: bigint | null }
  ): void {
    const scope = access.resolvedScope;
    if (!scope) {
      throw new AppError("Data scope is required.", 403, "AUTHORIZATION_NOT_CONFIGURED");
    }
    if (scope.all) return;

    const deptSet = new Set<bigint>(scope.departments);
    const locSet = new Set<bigint>(scope.locations ?? []);

    const sourceCovered =
      (asset.locationId !== null && locSet.has(asset.locationId)) ||
      (asset.departmentId !== null && deptSet.has(asset.departmentId)) ||
      (scope.self && asset.departmentId === null && asset.custodianId === actorId);

    // DEC-BA-07: location with departmentId === null is NEVER public and NEVER covered by DEPARTMENT alone.
    const destCovered =
      locSet.has(toLocation.id) ||
      (toLocation.departmentId !== null && deptSet.has(toLocation.departmentId));

    if (!sourceCovered || !destCovered) {
      throw new AppError(
        "Permission scope must cover both source asset and destination location.",
        403,
        "FORBIDDEN"
      );
    }
  }

  assertSourceAndDestinationCovered(
    access: MovementAccess,
    actorId: bigint,
    source: { departmentId: bigint | null; locationId: bigint | null; custodianId: bigint | null },
    dest: { departmentId: bigint | null; locationId: bigint | null; custodianId: bigint | null }
  ): void {
    const scope = access.resolvedScope;
    if (!scope) {
      throw new AppError("Data scope is required.", 403, "AUTHORIZATION_NOT_CONFIGURED");
    }
    const covered = isTransactionCoveredByFullScope(actorId, scope, [
      {
        fromDepartmentId: source.departmentId,
        fromLocationId: source.locationId,
        fromCustodianId: source.custodianId,
        toDepartmentId: dest.departmentId,
        toLocationId: dest.locationId,
        toCustodianId: dest.custodianId,
      },
    ]);
    if (!covered) {
      throw new AppError(
        "Permission scope must cover both source and destination.",
        403,
        "FORBIDDEN"
      );
    }
  }
}

export const movementPolicy: MovementPolicy = new RbacMovementPolicy(databaseGrantSource);
