import type { Prisma, PrismaClient } from "@prisma/client";
import { AppError } from "../errors";

export const PERMISSIONS = ["asset.read", "asset.create", "asset.update", "asset.delete",
  "category.read", "category.create", "model.read", "model.create", "asset.allocation.read", "asset.allocation.create", "asset.allocation.update",
  "asset.allocation.cancel", "asset.allocation.represent", "asset.handover.read", "asset.handover.create",
  "asset.handover.deliver", "asset.handover.receive", "asset.allocation.history.read"] as const;
export type Permission = typeof PERMISSIONS[number];
export type SecurityDb = Prisma.TransactionClient | PrismaClient;
export type ScopeGrant = { permission: Permission; scope: "ALL" | "DEPARTMENT_TREE" | "DEPARTMENT" | "SELF"; departmentId?: bigint };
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
}
const VALID_SCOPES = new Set(["ALL", "SELF", "DEPARTMENT", "DEPARTMENT_TREE"]);
const MAX_BIGINT = BigInt("9223372036854775807");

function validateGrantStructure(grant: ScopeGrant, allowedPermissions: ReadonlySet<Permission>, expectedPermission?: Permission) {
  if (!grant || !allowedPermissions.has(grant.permission) || (expectedPermission && grant.permission !== expectedPermission)
    || !VALID_SCOPES.has(grant.scope))
    throw new AppError("Invalid permission/scope grant.", 403, "INVALID_SECURITY_GRANT");
  if (grant.scope === "ALL" || grant.scope === "SELF") {
    if (grant.departmentId !== undefined) throw new AppError("Invalid scope grant.", 403, "INVALID_SECURITY_GRANT");
    return;
  }
  if (typeof grant.departmentId !== "bigint" || grant.departmentId <= BigInt(0) || grant.departmentId > MAX_BIGINT)
    throw new AppError("Department scope requires a valid department.", 403, "INVALID_SECURITY_GRANT");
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

export async function loadScopes(db: SecurityDb, source: PermissionGrantSource, userId: bigint, permission: Permission) {
  const grants = await source.load(db, userId, permission);
  if (!Array.isArray(grants) || !grants.length) throw new AppError("Permission is not granted.", 403, "FORBIDDEN");
  const allowed = new Set<Permission>([permission]);
  const departments = new Set<bigint>(); let all = false, self = false;
  for (const grant of grants) {
    validateGrantStructure(grant, allowed, permission);
    if (grant.scope === "ALL") { all = true; continue; }
    if (grant.scope === "SELF") { self = true; continue; }
    const departmentId = grant.departmentId as bigint;
    const root = await db.department.findFirst({ where: { id: departmentId, isActive: true }, select: { id: true } });
    if (!root) throw new AppError("Scope department is not active.", 403, "INVALID_SECURITY_GRANT");
    departments.add(root.id);
    if (grant.scope === "DEPARTMENT_TREE") {
      for (const id of await expandActiveDepartmentTree(db, root.id)) departments.add(id);
    }
  }
  return { all, self, departments: [...departments] };
}

export interface EffectivePermissionEntry {
  permission: Permission;
  scopes: { type: ScopeGrant["scope"]; departmentId: string | null }[];
}

// Display-only catalog evaluator for /api/auth/me. Reuses exact structural validation,
// active department checks and tree cycle guards. Excludes grants whose target department
// is inactive (never expanding to ALL), while failing closed on malformed grants,
// missing department rows or department-tree cycles.
export async function loadEffectivePermissionCatalog(
  db: SecurityDb,
  source: PermissionGrantSource,
  userId: bigint,
  permissions: readonly Permission[]
): Promise<EffectivePermissionEntry[]> {
  const allowed = new Set<Permission>(permissions);
  const rawGrants = source.loadAll
    ? await source.loadAll(db, userId, permissions)
    : (await Promise.all(permissions.map(permission => source.load(db, userId, permission)))).flat();
  if (!Array.isArray(rawGrants)) throw new AppError("Invalid permission/scope grant.", 403, "INVALID_SECURITY_GRANT");
  if (!rawGrants.length) return [];

  const departmentIds = new Set<bigint>();
  for (const grant of rawGrants) {
    validateGrantStructure(grant, allowed);
    if (grant.departmentId !== undefined) departmentIds.add(grant.departmentId);
  }

  const departmentStatus = new Map<bigint, boolean>();
  if (departmentIds.size > 0) {
    const rows = await db.department.findMany({
      where: { id: { in: [...departmentIds] } },
      select: { id: true, isActive: true },
    });
    for (const row of rows) departmentStatus.set(row.id, row.isActive);
  }

  const verifiedTrees = new Set<bigint>();
  const grouped = new Map<Permission, { type: ScopeGrant["scope"]; departmentId: string | null }[]>();
  const seenKeys = new Set<string>();

  for (const grant of rawGrants) {
    if (grant.scope === "DEPARTMENT" || grant.scope === "DEPARTMENT_TREE") {
      const deptId = grant.departmentId as bigint;
      const active = departmentStatus.get(deptId);
      if (active === undefined) throw new AppError("Scope department does not exist.", 403, "INVALID_SECURITY_GRANT");
      if (!active) continue;
      if (grant.scope === "DEPARTMENT_TREE" && !verifiedTrees.has(deptId)) {
        await expandActiveDepartmentTree(db, deptId);
        verifiedTrees.add(deptId);
      }
    }
    const departmentId = grant.departmentId?.toString() ?? null;
    const key = `${grant.permission}|${grant.scope}|${departmentId ?? ""}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    const list = grouped.get(grant.permission) ?? [];
    list.push({ type: grant.scope, departmentId });
    grouped.set(grant.permission, list);
  }

  return permissions
    .filter(permission => grouped.has(permission))
    .map(permission => ({ permission, scopes: grouped.get(permission)! }));
}
export function compileScopes(userId: bigint, scope: Awaited<ReturnType<typeof loadScopes>>): CompiledAccess {
  if (scope.all) return { assets: {}, transactions: {}, transactionAssets: {} };
  const assets: Prisma.AssetWhereInput[] = [];
  const items: Prisma.AssetTransactionItemWhereInput[] = [];
  if (scope.departments.length) {
    assets.push({ departmentId: { in: scope.departments } });
    items.push({ OR: [{ fromDepartmentId: { in: scope.departments } }, { toDepartmentId: { in: scope.departments } },
      { asset: { departmentId: { in: scope.departments } } }] });
  }
  if (scope.self) { assets.push({ custodianId: userId }); items.push({ toCustodianId: userId }); }
  const transactions: Prisma.AssetTransactionWhereInput = { OR: [
    ...(scope.self ? [{ handoverBy: userId }] : []), { items: { some: {}, every: { OR: items } } },
  ] };
  return { assets: { OR: assets }, transactions,
    transactionAssets: { transactionItems: { some: { transaction: transactions } } } };
}
