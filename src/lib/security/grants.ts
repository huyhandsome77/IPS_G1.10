import type { Prisma, PrismaClient } from "@prisma/client";
import { AppError } from "../errors";

export const PERMISSIONS = ["asset.read", "asset.allocation.read", "asset.allocation.create", "asset.allocation.update",
  "asset.allocation.cancel", "asset.allocation.represent", "asset.handover.read", "asset.handover.create",
  "asset.handover.deliver", "asset.handover.receive", "asset.allocation.history.read"] as const;
export type Permission = typeof PERMISSIONS[number];
export type SecurityDb = Prisma.TransactionClient | PrismaClient;
export type ScopeGrant = { permission: Permission; scope: "ALL" | "DEPARTMENT_TREE" | "DEPARTMENT" | "SELF"; departmentId?: bigint };
export interface PermissionGrantSource {
  // Adapter must join active roles/permissions, filter revocation/expiry and use
  // THIS client. JWT/client role metadata is not an authorization data source.
  load(db: SecurityDb, userId: bigint, permission: Permission): Promise<ScopeGrant[]>;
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
export async function loadScopes(db: SecurityDb, source: PermissionGrantSource, userId: bigint, permission: Permission) {
  const grants = await source.load(db, userId, permission);
  if (!Array.isArray(grants) || !grants.length) throw new AppError("Permission is not granted.", 403, "FORBIDDEN");
  const departments = new Set<bigint>(); let all = false, self = false;
  for (const grant of grants) {
    if (!grant || grant.permission !== permission || !["ALL", "SELF", "DEPARTMENT", "DEPARTMENT_TREE"].includes(grant.scope))
      throw new AppError("Invalid permission/scope grant.", 403, "INVALID_SECURITY_GRANT");
    if (grant.scope === "ALL" || grant.scope === "SELF") {
      if (grant.departmentId !== undefined) throw new AppError("Invalid scope grant.", 403, "INVALID_SECURITY_GRANT");
      if (grant.scope === "ALL") all = true; else self = true;
      continue;
    }
    if (typeof grant.departmentId !== "bigint" || grant.departmentId <= BigInt(0) || grant.departmentId > BigInt("9223372036854775807"))
      throw new AppError("Department scope requires a valid department.", 403, "INVALID_SECURITY_GRANT");
    const root = await db.department.findFirst({ where: { id: grant.departmentId, isActive: true }, select: { id: true } });
    if (!root) throw new AppError("Scope department is not active.", 403, "INVALID_SECURITY_GRANT");
    departments.add(root.id);
    if (grant.scope === "DEPARTMENT_TREE") {
      let frontier = [root.id]; const seen = new Set<bigint>(frontier);
      while (frontier.length) {
        const children = await db.department.findMany({ where: { parentId: { in: frontier }, isActive: true }, select: { id: true } });
        frontier = [];
        for (const child of children) {
          if (seen.has(child.id)) throw new AppError("Department tree contains a cycle.", 403, "INVALID_SECURITY_GRANT");
          seen.add(child.id); departments.add(child.id); frontier.push(child.id);
        }
        if (seen.size > 10000) throw new AppError("Department tree exceeds supported bounds.", 403, "INVALID_SECURITY_GRANT");
      }
    }
  }
  return { all, self, departments: [...departments] };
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
