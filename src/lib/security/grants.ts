import type { Prisma, PrismaClient } from "@prisma/client";
import { AppError } from "../errors";
import permissionContract from "./permission-contract.json";

export const PERMISSIONS = [
  "asset.read", "asset.create", "asset.update", "asset.delete", "asset.qr.read",
  "category.read", "category.create", "model.read", "model.create",
  "asset.allocation.read", "asset.allocation.create", "asset.allocation.update",
  "asset.allocation.cancel", "asset.allocation.represent",
  "asset.handover.read", "asset.handover.create", "asset.handover.deliver", "asset.handover.receive",
  "asset.allocation.history.read",
  "asset.transfer.read", "asset.transfer.create", "asset.transfer.update",
  "asset.transfer.cancel", "asset.transfer.deliver", "asset.transfer.receive",
  "asset.recovery.read", "asset.recovery.create", "asset.recovery.update",
  "asset.recovery.cancel", "asset.recovery.deliver", "asset.recovery.receive",
  "asset.relocation.create", "asset.movement.history.read", "asset.movement.reconcile",
  "maintenance.read", "maintenance.plan.manage", "maintenance.progress.read",
  "maintenance.work.read", "maintenance.inspection.create", "maintenance.work.create",
  "maintenance.work.assign", "maintenance.work.cancel", "maintenance.work.replace",
  "maintenance.work.execute", "maintenance.result.create", "maintenance.condition.update",
  "repair.read", "repair.create", "repair.claim", "repair.assign", "repair.cancel",
  "repair.execute", "repair.observe", "repair.observe.exclude", "repair.edit", "repair.coordinate",
  "repair.result.create", "repair.assessment.update",
] as const;
export type Permission = typeof PERMISSIONS[number];
export type ScopeType = "ALL" | "DEPARTMENT_TREE" | "DEPARTMENT" | "LOCATION_TREE" | "LOCATION" | "SELF";
export type CanonicalRole = keyof typeof permissionContract.roles;
export type SecurityDb = Prisma.TransactionClient | PrismaClient;
export type ScopeGrant = {
  permission: Permission;
  scope: ScopeType;
  departmentId?: bigint;
  locationId?: bigint;
  roleCode?: string;
};
export interface ResolvedScope {
  all: boolean;
  self: boolean;
  departments: bigint[];
  locations?: bigint[];
}
export interface PermissionGrantSource {
  // Adapter must join active roles/permissions, filter revocation/expiry and use
  // THIS client. JWT/client role metadata is not an authorization data source.
  load(db: SecurityDb, userId: bigint, permission: Permission): Promise<ScopeGrant[]>;
  // Optional read-only batch loader for /api/auth/me display. Business authorization
  // always uses load() inside the transaction/enforcement path.
  loadAll?(db: SecurityDb, userId: bigint, permissions: readonly Permission[]): Promise<ScopeGrant[]>;
}
export const missingGrantSource: PermissionGrantSource = {
  async load() { throw new AppError("RBAC permission/scope storage is not configured.", 403, "AUTHORIZATION_NOT_CONFIGURED"); },
};
export interface CompiledAccess {
  assets: Prisma.AssetWhereInput;
  transactions: Prisma.AssetTransactionWhereInput;
  // Transaction-bound access only; never a warehouse asset-list scope.
  transactionAssets?: Prisma.AssetWhereInput;
  // Strict FULL ticket scope: covers both source AND destination of every item.
  fullTransactions?: Prisma.AssetTransactionWhereInput;
  // PERSONAL ticket scope: actor is personally involved on the ticket.
  personalTransactions?: Prisma.AssetTransactionWhereInput;
  // Structured resolved scope for O(1) in-memory FULL/PERSONAL classification.
  resolvedScope?: ResolvedScope;
}

const VALID_SCOPES = new Set<string>(["ALL", "SELF", "DEPARTMENT", "DEPARTMENT_TREE", "LOCATION", "LOCATION_TREE"]);
const MAX_BIGINT = BigInt("9223372036854775807");

const ROLE_ALIAS_MAP = new Map<string, CanonicalRole>();
const ROLE_ALLOWED_SCOPES = new Map<CanonicalRole, Map<Permission, ReadonlySet<ScopeType>>>();
const ENABLED_PERMISSION_SET = new Set<Permission>();
const BLOCKED_PERMISSION_SET = new Set<Permission>();

for (const [permission, meta] of Object.entries(permissionContract.permissions) as Array<
  [Permission, { status: string }]
>) {
  if (meta.status === "ENABLED") {
    ENABLED_PERMISSION_SET.add(permission);
  } else {
    BLOCKED_PERMISSION_SET.add(permission);
  }
}

for (const [roleCode, roleSpec] of Object.entries(permissionContract.roles) as Array<
  [CanonicalRole, { aliases: string[]; allowedPermissions: Record<string, string[]> }]
>) {
  ROLE_ALIAS_MAP.set(roleCode, roleCode);
  for (const alias of roleSpec.aliases) {
    ROLE_ALIAS_MAP.set(alias, roleCode);
  }
  const permMap = new Map<Permission, ReadonlySet<ScopeType>>();
  for (const [permission, scopes] of Object.entries(roleSpec.allowedPermissions) as Array<[Permission, ScopeType[]]>) {
    if (ENABLED_PERMISSION_SET.has(permission)) {
      permMap.set(permission, new Set<ScopeType>(scopes));
    }
  }
  ROLE_ALLOWED_SCOPES.set(roleCode, permMap);
}

export const PERMISSION_CONTRACT = permissionContract;
export const ENABLED_RUNTIME_PERMISSIONS: readonly Permission[] = Object.freeze(
  PERMISSIONS.filter((code) => ENABLED_PERMISSION_SET.has(code))
);
export const BLOCKED_RUNTIME_PERMISSIONS: readonly Permission[] = Object.freeze(
  PERMISSIONS.filter((code) => BLOCKED_PERMISSION_SET.has(code))
);

export function resolveCanonicalRoleCode(roleCode: string): CanonicalRole | null {
  if (typeof roleCode !== "string" || roleCode.length === 0) return null;
  return ROLE_ALIAS_MAP.get(roleCode) ?? null;
}

export function isPermissionEnabled(permission: string): permission is Permission {
  return ENABLED_PERMISSION_SET.has(permission as Permission);
}

export function isPermissionBlocked(permission: string): permission is Permission {
  return BLOCKED_PERMISSION_SET.has(permission as Permission);
}

export function isRoleGrantAllowed(roleCode: string, permission: Permission, scope: ScopeType): boolean {
  if (!isPermissionEnabled(permission)) return false;
  const canonical = resolveCanonicalRoleCode(roleCode);
  if (!canonical) return false;
  const allowedScopes = ROLE_ALLOWED_SCOPES.get(canonical)?.get(permission);
  return allowedScopes ? allowedScopes.has(scope) : false;
}

function validateGrantStructure(grant: ScopeGrant, allowedPermissions: ReadonlySet<Permission>, expectedPermission?: Permission) {
  if (!grant || !allowedPermissions.has(grant.permission) || (expectedPermission && grant.permission !== expectedPermission)
    || !VALID_SCOPES.has(grant.scope))
    throw new AppError("Invalid permission/scope grant.", 403, "INVALID_SECURITY_GRANT");
  if (grant.roleCode !== undefined && (typeof grant.roleCode !== "string" || !grant.roleCode.trim()))
    throw new AppError("Invalid role code on permission grant.", 403, "INVALID_SECURITY_GRANT");
  if (grant.departmentId !== undefined && grant.locationId !== undefined)
    throw new AppError("Scope grant cannot combine department and location targets.", 403, "INVALID_SECURITY_GRANT");
  if (grant.scope === "ALL" || grant.scope === "SELF") {
    if (grant.departmentId !== undefined || grant.locationId !== undefined)
      throw new AppError("Invalid scope grant.", 403, "INVALID_SECURITY_GRANT");
    return;
  }
  if (grant.scope === "DEPARTMENT" || grant.scope === "DEPARTMENT_TREE") {
    if (grant.locationId !== undefined)
      throw new AppError("Department scope cannot carry a location target.", 403, "INVALID_SECURITY_GRANT");
    if (typeof grant.departmentId !== "bigint" || grant.departmentId <= BigInt(0) || grant.departmentId > MAX_BIGINT)
      throw new AppError("Department scope requires a valid department.", 403, "INVALID_SECURITY_GRANT");
    return;
  }
  if (grant.departmentId !== undefined)
    throw new AppError("Location scope cannot carry a department target.", 403, "INVALID_SECURITY_GRANT");
  if (typeof grant.locationId !== "bigint" || grant.locationId <= BigInt(0) || grant.locationId > MAX_BIGINT)
    throw new AppError("Location scope requires a valid location.", 403, "INVALID_SECURITY_GRANT");
}

async function expandActiveDepartmentTree(db: SecurityDb, rootId: bigint): Promise<bigint[]> {
  let frontier = [rootId];
  const seen = new Set<bigint>(frontier);
  while (frontier.length) {
    const children = await db.department.findMany({ where: { parentId: { in: frontier }, isActive: true }, select: { id: true } });
    frontier = [];
    for (const child of children) {
      if (seen.has(child.id)) throw new AppError("Department tree contains a cycle.", 403, "INVALID_SECURITY_GRANT");
      seen.add(child.id);
      frontier.push(child.id);
    }
    if (seen.size > 10000) throw new AppError("Department tree exceeds supported bounds.", 403, "INVALID_SECURITY_GRANT");
  }
  return [...seen];
}

async function expandActiveLocationTree(db: SecurityDb, rootId: bigint): Promise<bigint[]> {
  let frontier = [rootId];
  const seen = new Set<bigint>(frontier);
  while (frontier.length) {
    const children = await db.location.findMany({ where: { parentId: { in: frontier }, isActive: true }, select: { id: true } });
    frontier = [];
    for (const child of children) {
      if (seen.has(child.id)) throw new AppError("Location tree contains a cycle.", 403, "INVALID_SECURITY_GRANT");
      seen.add(child.id);
      frontier.push(child.id);
    }
    if (seen.size > 10000) throw new AppError("Location tree exceeds supported bounds.", 403, "INVALID_SECURITY_GRANT");
  }
  return [...seen];
}

export async function loadScopes(
  db: SecurityDb,
  source: PermissionGrantSource,
  userId: bigint,
  permission: Permission
): Promise<ResolvedScope> {
  if (source === missingGrantSource) {
    await source.load(db, userId, permission);
  }
  if (!isPermissionEnabled(permission)) {
    throw new AppError("Permission is disabled by authorization policy.", 403, "FORBIDDEN");
  }
  const grants = await source.load(db, userId, permission);
  if (!Array.isArray(grants) || !grants.length) throw new AppError("Permission is not granted.", 403, "FORBIDDEN");
  const allowed = new Set<Permission>([permission]);
  const departments = new Set<bigint>();
  const locations = new Set<bigint>();
  let all = false;
  let self = false;
  let effectiveCount = 0;

  for (const grant of grants) {
    validateGrantStructure(grant, allowed, permission);
    // Drop grants disallowed for their issuing role at the role edge (e.g. stale ADMIN
    // grants or misconfigured NPT broad grants) without letting them escalate scope.
    if (grant.roleCode !== undefined && !isRoleGrantAllowed(grant.roleCode, grant.permission, grant.scope)) {
      continue;
    }
    effectiveCount++;
    if (grant.scope === "ALL") { all = true; continue; }
    if (grant.scope === "SELF") { self = true; continue; }
    if (grant.scope === "DEPARTMENT" || grant.scope === "DEPARTMENT_TREE") {
      const departmentId = grant.departmentId as bigint;
      const root = await db.department.findFirst({ where: { id: departmentId, isActive: true }, select: { id: true } });
      if (!root) throw new AppError("Scope department is not active.", 403, "INVALID_SECURITY_GRANT");
      departments.add(root.id);
      if (grant.scope === "DEPARTMENT_TREE") {
        for (const id of await expandActiveDepartmentTree(db, root.id)) departments.add(id);
      }
      continue;
    }
    const locationId = grant.locationId as bigint;
    const locRoot = await db.location.findFirst({ where: { id: locationId, isActive: true }, select: { id: true } });
    if (!locRoot) throw new AppError("Scope location is not active.", 403, "INVALID_SECURITY_GRANT");
    locations.add(locRoot.id);
    if (grant.scope === "LOCATION_TREE") {
      for (const id of await expandActiveLocationTree(db, locRoot.id)) locations.add(id);
    }
  }
  if (effectiveCount === 0) throw new AppError("Permission is not granted.", 403, "FORBIDDEN");
  return {
    all,
    self,
    departments: [...departments],
    ...(locations.size > 0 ? { locations: [...locations] } : {}),
  };
}

export interface EffectiveScopeEntry {
  type: ScopeType;
  departmentId: string | null;
  locationId?: string | null;
}

export interface EffectivePermissionEntry {
  permission: Permission;
  scopes: EffectiveScopeEntry[];
}

// Display-only catalog evaluator for /api/auth/me. Reuses exact structural validation,
// role-contract ceilings, active department/location checks and tree cycle guards.
// Excludes blocked permissions, disallowed role grants and inactive scope targets without
// expanding to ALL, while failing closed on malformed grants, missing targets or tree cycles.
export async function loadEffectivePermissionCatalog(
  db: SecurityDb,
  source: PermissionGrantSource,
  userId: bigint,
  permissions: readonly Permission[]
): Promise<EffectivePermissionEntry[]> {
  const enabledPermissions = permissions.filter((permission) => isPermissionEnabled(permission));
  if (!enabledPermissions.length) return [];
  const allowed = new Set<Permission>(enabledPermissions);
  const rawGrants = source.loadAll
    ? await source.loadAll(db, userId, enabledPermissions)
    : (await Promise.all(enabledPermissions.map(permission => source.load(db, userId, permission)))).flat();
  if (!Array.isArray(rawGrants)) throw new AppError("Invalid permission/scope grant.", 403, "INVALID_SECURITY_GRANT");
  if (!rawGrants.length) return [];

  const eligibleGrants: ScopeGrant[] = [];
  const departmentIds = new Set<bigint>();
  const locationIds = new Set<bigint>();
  for (const grant of rawGrants) {
    validateGrantStructure(grant, allowed);
    if (grant.roleCode !== undefined && !isRoleGrantAllowed(grant.roleCode, grant.permission, grant.scope)) {
      continue;
    }
    eligibleGrants.push(grant);
    if (grant.departmentId !== undefined) departmentIds.add(grant.departmentId);
    if (grant.locationId !== undefined) locationIds.add(grant.locationId);
  }
  if (!eligibleGrants.length) return [];

  const departmentStatus = new Map<bigint, boolean>();
  if (departmentIds.size > 0) {
    const rows = await db.department.findMany({
      where: { id: { in: [...departmentIds] } },
      select: { id: true, isActive: true },
    });
    for (const row of rows) departmentStatus.set(row.id, row.isActive);
  }

  const locationStatus = new Map<bigint, boolean>();
  if (locationIds.size > 0) {
    const rows = await db.location.findMany({
      where: { id: { in: [...locationIds] } },
      select: { id: true, isActive: true },
    });
    for (const row of rows) locationStatus.set(row.id, row.isActive);
  }

  const verifiedDeptTrees = new Set<bigint>();
  const verifiedLocTrees = new Set<bigint>();
  const grouped = new Map<Permission, EffectiveScopeEntry[]>();
  const seenKeys = new Set<string>();

  for (const grant of eligibleGrants) {
    if (grant.scope === "DEPARTMENT" || grant.scope === "DEPARTMENT_TREE") {
      const deptId = grant.departmentId as bigint;
      const active = departmentStatus.get(deptId);
      if (active === undefined) throw new AppError("Scope department does not exist.", 403, "INVALID_SECURITY_GRANT");
      if (!active) continue;
      if (grant.scope === "DEPARTMENT_TREE" && !verifiedDeptTrees.has(deptId)) {
        await expandActiveDepartmentTree(db, deptId);
        verifiedDeptTrees.add(deptId);
      }
    } else if (grant.scope === "LOCATION" || grant.scope === "LOCATION_TREE") {
      const locId = grant.locationId as bigint;
      const active = locationStatus.get(locId);
      if (active === undefined) throw new AppError("Scope location does not exist.", 403, "INVALID_SECURITY_GRANT");
      if (!active) continue;
      if (grant.scope === "LOCATION_TREE" && !verifiedLocTrees.has(locId)) {
        await expandActiveLocationTree(db, locId);
        verifiedLocTrees.add(locId);
      }
    }
    const departmentId = grant.departmentId?.toString() ?? null;
    const locationId = grant.locationId?.toString() ?? null;
    const key = `${grant.permission}|${grant.scope}|${departmentId ?? ""}|${locationId ?? ""}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    const list = grouped.get(grant.permission) ?? [];
    list.push(
      locationId !== null
        ? { type: grant.scope, departmentId: null, locationId }
        : { type: grant.scope, departmentId }
    );
    grouped.set(grant.permission, list);
  }

  return enabledPermissions
    .filter(permission => grouped.has(permission))
    .map(permission => ({ permission, scopes: grouped.get(permission)! }));
}

export function buildPersonalTransactionWhere(userId: bigint): Prisma.AssetTransactionWhereInput {
  return {
    OR: [
      { handoverBy: userId },
      { expectedReceiverId: userId },
      { receivedBy: userId },
      { respondedBy: userId },
      {
        items: {
          some: {
            OR: [{ toCustodianId: userId }, { fromCustodianId: userId }],
          },
        },
      },
    ],
  };
}

export function isTransactionCoveredByFullScope(
  actorId: bigint,
  scope: ResolvedScope,
  items: ReadonlyArray<{
    fromDepartmentId: bigint | null;
    toDepartmentId: bigint | null;
    fromLocationId?: bigint | null;
    toLocationId?: bigint | null;
    fromCustodianId: bigint | null;
    toCustodianId: bigint | null;
  }>
): boolean {
  if (scope.all) return true;
  if (!items.length) return false;
  const deptSet = new Set<bigint>(scope.departments);
  const locSet = new Set<bigint>(scope.locations ?? []);
  return items.every((item) => {
    const sourceCovered =
      (item.fromDepartmentId !== null && deptSet.has(item.fromDepartmentId)) ||
      (item.fromLocationId != null && locSet.has(item.fromLocationId)) ||
      (scope.self && item.fromDepartmentId === null && item.fromCustodianId === actorId);
    const destCovered =
      (item.toDepartmentId !== null && deptSet.has(item.toDepartmentId)) ||
      (item.toLocationId != null && locSet.has(item.toLocationId)) ||
      (scope.self && item.toDepartmentId === null && item.toCustodianId === actorId);
    return sourceCovered && destCovered;
  });
}

export function compileScopes(userId: bigint, scope: ResolvedScope): CompiledAccess {
  const locations = scope.locations ? [...scope.locations] : [];
  const resolvedScope: ResolvedScope = {
    all: scope.all,
    self: scope.self,
    departments: [...scope.departments],
    ...(locations.length > 0 ? { locations } : {}),
  };
  if (scope.all) {
    return {
      assets: {},
      transactions: {},
      transactionAssets: {},
      fullTransactions: {},
      personalTransactions: buildPersonalTransactionWhere(userId),
      resolvedScope,
    };
  }
  if (!scope.self && scope.departments.length === 0 && locations.length === 0) {
    const denyAssets: Prisma.AssetWhereInput = { OR: [] };
    const denyTransactions: Prisma.AssetTransactionWhereInput = { OR: [] };
    return {
      assets: denyAssets,
      transactions: denyTransactions,
      transactionAssets: { transactionItems: { some: { transaction: denyTransactions } } },
      fullTransactions: denyTransactions,
      personalTransactions: denyTransactions,
      resolvedScope,
    };
  }

  const assets: Prisma.AssetWhereInput[] = [];
  const sourceConds: Prisma.AssetTransactionItemWhereInput[] = [];
  const destConds: Prisma.AssetTransactionItemWhereInput[] = [];

  // Every predicate leaf below is explicitly guarded against SQL NULL so Prisma's
  // `every` (translated to `NOT EXISTS (... AND NOT (...))`) stays strictly 2-valued
  // in PostgreSQL and never treats a NULL department_id/location_id/custodian_id as matching.
  if (scope.departments.length) {
    assets.push({
      AND: [{ departmentId: { not: null } }, { departmentId: { in: scope.departments } }],
    });
    sourceConds.push({
      AND: [{ fromDepartmentId: { not: null } }, { fromDepartmentId: { in: scope.departments } }],
    });
    destConds.push({
      AND: [{ toDepartmentId: { not: null } }, { toDepartmentId: { in: scope.departments } }],
    });
  }
  if (locations.length) {
    assets.push({
      AND: [{ locationId: { not: null } }, { locationId: { in: locations } }],
    });
    sourceConds.push({
      AND: [{ fromLocationId: { not: null } }, { fromLocationId: { in: locations } }],
    });
    destConds.push({
      AND: [{ toLocationId: { not: null } }, { toLocationId: { in: locations } }],
    });
  }
  if (scope.self) {
    assets.push({
      AND: [{ custodianId: { not: null } }, { custodianId: userId }],
    });
    sourceConds.push({
      AND: [{ fromDepartmentId: null }, { fromCustodianId: { not: null } }, { fromCustodianId: userId }],
    });
    destConds.push({
      AND: [{ toDepartmentId: null }, { toCustodianId: { not: null } }, { toCustodianId: userId }],
    });
  }

  // FULL visibility / write scope requires BOTH source AND destination of every item to be covered.
  // Never substitute asset.departmentId for source/destination ticket scope.
  const fullTransactions: Prisma.AssetTransactionWhereInput =
    sourceConds.length && destConds.length
      ? { items: { some: {}, every: { AND: [{ OR: sourceConds }, { OR: destConds }] } } }
      : { OR: [] };

  const personalTransactions = buildPersonalTransactionWhere(userId);
  const transactions: Prisma.AssetTransactionWhereInput = {
    OR: [fullTransactions, personalTransactions],
  };

  return {
    assets: { OR: assets },
    transactions,
    transactionAssets: { transactionItems: { some: { transaction: transactions } } },
    fullTransactions,
    personalTransactions,
    resolvedScope,
  };
}
