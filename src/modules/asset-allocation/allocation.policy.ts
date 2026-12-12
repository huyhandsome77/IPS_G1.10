import { AppError } from "../../lib/errors";
import { databaseGrantSource } from "../../lib/security/database-grants";
import {
  compileScopes,
  loadScopes,
  missingGrantSource,
  type CompiledAccess,
  type PermissionGrantSource,
  type Permission,
  type SecurityDb,
} from "../../lib/security/grants";

export {
  PERMISSIONS,
  ENABLED_RUNTIME_PERMISSIONS,
  BLOCKED_RUNTIME_PERMISSIONS,
  isPermissionEnabled,
  isRoleGrantAllowed,
  resolveCanonicalRoleCode,
  isTransactionCoveredByFullScope,
  type Permission,
  type ResolvedScope,
} from "../../lib/security/grants";

export type PolicyClient = SecurityDb;
export type AllocationAccess = CompiledAccess;
export interface AuthorityContext {
  assetId: bigint;
  departmentId: bigint | null;
  locationId: bigint;
  custodianId: bigint;
}
export interface AllocationPolicy {
  authorize(db: PolicyClient, actorId: bigint, permission: Permission): Promise<AllocationAccess>;
  validateDestination(
    db: PolicyClient,
    actorId: bigint,
    recipientId: bigint,
    departmentId: bigint | null,
    locationId: bigint,
    allocationType: string,
    context?: AuthorityContext
  ): Promise<void>;
  validateHandover(db: PolicyClient, actorId: bigint, handoverId: bigint, context?: AuthorityContext): Promise<void>;
}

export class RbacAllocationPolicy implements AllocationPolicy {
  constructor(private readonly grants: PermissionGrantSource = missingGrantSource) {}

  async authorize(db: PolicyClient, actorId: bigint, permission: Permission): Promise<AllocationAccess> {
    const scope = await loadScopes(db, this.grants, actorId, permission);
    const actor = await db.user.findFirst({ where: { id: actorId, isActive: true }, select: { id: true } });
    if (!actor) throw new AppError("Active authenticated user required.", 401, "AUTH_REQUIRED");
    return compileScopes(actorId, scope);
  }

  private async authority(
    db: PolicyClient,
    userId: bigint,
    permission: Permission,
    departmentId: bigint | null,
    selfAssigned: boolean,
    sourceDepartmentId?: bigint | null,
    locationId?: bigint | null,
    sourceLocationId?: bigint | null
  ) {
    const scope = await loadScopes(db, this.grants, userId, permission);
    const user = await db.user.findFirst({ where: { id: userId, isActive: true }, select: { id: true } });
    if (!user) throw new AppError("Authority user is not active.", 403, "AUTHORITY_FORBIDDEN");
    const locations = scope.locations ?? [];
    if (
      !scope.all &&
      !(selfAssigned && scope.self) &&
      !(departmentId !== null && scope.departments.includes(departmentId)) &&
      !(sourceDepartmentId != null && scope.departments.includes(sourceDepartmentId)) &&
      !(locationId != null && locations.includes(locationId)) &&
      !(sourceLocationId != null && locations.includes(sourceLocationId))
    ) {
      throw new AppError("Permission scope does not cover this assignment.", 403, "AUTHORITY_FORBIDDEN");
    }
  }

  async validateDestination(
    db: PolicyClient,
    _actorId: bigint,
    recipientId: bigint,
    departmentId: bigint | null,
    locationId: bigint,
    allocationType: string,
    context?: AuthorityContext
  ) {
    await this.authority(db, recipientId, "asset.handover.receive", departmentId, true, undefined, locationId);
    if (!context || context.custodianId !== recipientId || context.departmentId !== departmentId) {
      throw new AppError("Assignment context is required.", 403, "AUTHORITY_FORBIDDEN");
    }
    if (allocationType === "DEPARTMENT") {
      const user = await db.user.findFirst({ where: { id: recipientId, isActive: true, departmentId }, select: { id: true } });
      if (departmentId === null || !user) {
        throw new AppError("Recipient cannot represent this department.", 403, "AUTHORITY_FORBIDDEN");
      }
      await this.authority(db, recipientId, "asset.allocation.represent", departmentId, false);
    }
  }

  async validateHandover(db: PolicyClient, _actorId: bigint, handoverId: bigint, context?: AuthorityContext) {
    if (!context) {
      await this.authority(db, handoverId, "asset.handover.deliver", null, false);
    }
    if (!context) throw new AppError("Handover context is required.", 403, "AUTHORITY_FORBIDDEN");
    const asset = await db.asset.findFirst({
      where: { id: context.assetId, deletedAt: null },
      select: { departmentId: true, locationId: true, custodianId: true },
    });
    if (!asset) throw new AppError("Handover asset is not available.", 403, "AUTHORITY_FORBIDDEN");
    // Fail closed: request-supplied handoverBy never proves SELF ownership.
    // SELF only covers a deliverer who is already the persisted current custodian of the asset.
    const isCurrentCustodian = asset.custodianId !== null && asset.custodianId === handoverId;
    await this.authority(
      db,
      handoverId,
      "asset.handover.deliver",
      context.departmentId,
      isCurrentCustodian,
      asset.departmentId,
      context.locationId,
      asset.locationId
    );
  }
}

export const allocationPolicy: AllocationPolicy = new RbacAllocationPolicy(databaseGrantSource);
