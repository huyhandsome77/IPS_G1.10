import { Prisma, type Asset, type PrismaClient } from "@prisma/client";
import type { Permission, ResolvedScope, SecurityDb } from "../../lib/security/grants";
import { isRoleGrantAllowed } from "../../lib/security/grants";
import { movementInclude, type HistoryEventRow } from "./movement.mapper";
import { globalPendingConflict } from "./movement.rules";
import type { MovementEntity } from "./movement.types";

export const eligibleAssetSelect = {
  id: true,
  assetCode: true,
  assetName: true,
  serialNumber: true,
  conditionStatus: true,
  lifecycleStatus: true,
  departmentId: true,
  department: { select: { id: true, departmentName: true } },
  locationId: true,
  location: { select: { id: true, locationName: true } },
  custodianId: true,
  custodian: { select: { id: true, fullName: true } },
  model: {
    select: {
      id: true,
      modelName: true,
      category: { select: { id: true, categoryName: true } },
    },
  },
} satisfies Prisma.AssetSelect;

export class MovementRepository {
  private async optionTreeTargets(db: SecurityDb, table: "departments" | "locations", roots: bigint[]) {
    const targets = new Map<bigint, Set<bigint>>();
    if (!roots.length) return targets;
    // Batch all candidate roots in one query per hierarchy, never one query/user.
    const rows = await db.$queryRaw<Array<{ rootId: bigint; id: bigint; cycle: boolean; depth: number }>>(Prisma.sql`
      WITH RECURSIVE tree AS (
        SELECT id AS root_id, id, ARRAY[id] AS path, false AS cycle
        FROM public.${Prisma.raw(table)} WHERE id IN (${Prisma.join(roots)}) AND is_active
        UNION ALL
        SELECT tree.root_id, child.id, tree.path || child.id, child.id = ANY(tree.path)
        FROM tree JOIN public.${Prisma.raw(table)} child ON child.parent_id = tree.id
        WHERE child.is_active AND NOT tree.cycle AND cardinality(tree.path) <= 10000
      )
      SELECT root_id AS "rootId", id, cycle, cardinality(path)::int AS depth FROM tree`);
    const invalid = new Set(rows.filter((row) => row.cycle || row.depth > 10000).map((row) => row.rootId));
    for (const row of rows) {
      if (invalid.has(row.rootId)) continue;
      const ids = targets.get(row.rootId) ?? new Set<bigint>();
      ids.add(row.id);
      targets.set(row.rootId, ids);
    }
    for (const [root, ids] of targets) if (ids.size > 10000) targets.delete(root);
    return targets;
  }

  async lockAsset(tx: Prisma.TransactionClient, assetId: bigint): Promise<void> {
    await tx.$queryRaw`SELECT id FROM public.assets WHERE id = ${assetId} FOR UPDATE`;
  }

  async lockAssetsAsc(tx: Prisma.TransactionClient, assetIds: bigint[]): Promise<void> {
    const unique = [...new Set(assetIds)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    for (const id of unique) {
      await this.lockAsset(tx, id);
    }
  }

  async lockHeader(tx: Prisma.TransactionClient, transactionId: bigint): Promise<void> {
    await tx.$queryRaw`SELECT id FROM public.asset_transactions WHERE id = ${transactionId} FOR UPDATE`;
  }

  async hasGlobalPendingConflict(
    db: SecurityDb,
    assetId: bigint,
    excludeTransactionId?: bigint
  ): Promise<boolean> {
    const row = await db.assetTransactionItem.findFirst({
      where: {
        assetId,
        transaction: globalPendingConflict(excludeTransactionId),
      },
      select: { id: true },
    });
    return row !== null;
  }

  async findScopedAssetById(
    db: SecurityDb,
    assetId: bigint,
    assetScope: Prisma.AssetWhereInput
  ): Promise<Asset | null> {
    return db.asset.findFirst({
      where: { AND: [{ id: assetId }, assetScope] },
    });
  }

  async findScopedAssetByCode(
    db: SecurityDb,
    assetCode: string,
    assetScope: Prisma.AssetWhereInput
  ): Promise<Asset | null> {
    return db.asset.findFirst({
      where: { AND: [{ assetCode: { equals: assetCode, mode: "insensitive" } }, { deletedAt: null }, assetScope] },
    });
  }

  async findHistoryVisibleAssetByCode(
    db: SecurityDb,
    assetCode: string,
    visibleWhere: Prisma.AssetWhereInput
  ): Promise<{ id: bigint; assetCode: string } | null> {
    return db.asset.findFirst({
      where: { AND: [visibleWhere, { assetCode: { equals: assetCode, mode: "insensitive" } }] },
      select: { id: true, assetCode: true },
    });
  }

  async findTransactionById(
    db: SecurityDb,
    where: Prisma.AssetTransactionWhereInput
  ): Promise<MovementEntity | null> {
    return db.assetTransaction.findFirst({
      where,
      include: movementInclude,
    });
  }

  async findTransactionsPaginated(
    db: SecurityDb,
    where: Prisma.AssetTransactionWhereInput,
    orderBy: Prisma.AssetTransactionOrderByWithRelationInput[],
    skip: number,
    take: number
  ): Promise<[MovementEntity[], number]> {
    return Promise.all([
      db.assetTransaction.findMany({ where, include: movementInclude, orderBy, skip, take }),
      db.assetTransaction.count({ where }),
    ]);
  }

  async findEligibleAssetsPaginated(
    db: SecurityDb,
    where: Prisma.AssetWhereInput,
    skip: number,
    take: number
  ) {
    return Promise.all([
      db.asset.findMany({
        where,
        select: eligibleAssetSelect,
        orderBy: [{ assetCode: "asc" }, { id: "asc" }],
        skip,
        take,
      }),
      db.asset.count({ where }),
    ]);
  }

  async findHistoryEvents(
    db: SecurityDb,
    assetId: bigint,
    transactionIds: bigint[],
    eventTypes: string[]
  ): Promise<HistoryEventRow[]> {
    if (!transactionIds.length) return [];
    return db.assetHistory.findMany({
      where: {
        assetId,
        eventType: { in: eventTypes },
        referenceType: "ASSET_TRANSACTION",
        referenceId: { in: transactionIds },
      },
      select: {
        id: true,
        referenceId: true,
        eventType: true,
        oldValue: true,
        newValue: true,
        changedBy: true,
        actor: { select: { id: true, fullName: true } },
        createdAt: true,
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
  }

  async findActiveUserIdsWithPermission(
    db: SecurityDb,
    permission: Permission,
    filter?: {
      scope?: ResolvedScope;
      departmentId?: bigint;
      search?: string;
      allowAllScopeGrant?: boolean;
      sourceAsset?: { departmentId: bigint | null; locationId: bigint | null };
    }
  ): Promise<Array<{ id: bigint; fullName: string; departmentId: bigint | null }>> {
    const rawRows = await db.$queryRaw<
      Array<{
        id: bigint;
        fullName: string;
        departmentId: bigint | null;
        roleCode: string;
        scopeType: "ALL" | "DEPARTMENT_TREE" | "DEPARTMENT" | "LOCATION_TREE" | "LOCATION" | "SELF";
        grantDepartmentId: bigint | null;
        grantLocationId: bigint | null;
      }>
    >`
      SELECT
        u.id AS id,
        u.full_name AS "fullName",
        u.department_id AS "departmentId",
        r.role_code AS "roleCode",
        g.scope_type AS "scopeType",
        g.department_id AS "grantDepartmentId",
        g.location_id AS "grantLocationId"
      FROM public.permission_scope_grants g
      JOIN public.user_roles ur ON ur.id = g.user_role_id AND ur.role_id = g.role_id
      JOIN public.role_permissions rp ON rp.id = g.role_permission_id AND rp.role_id = g.role_id
      JOIN public.roles r ON r.id = g.role_id
      JOIN public.permissions p ON p.id = rp.permission_id
      JOIN public.users u ON u.id = ur.user_id
      LEFT JOIN public.departments gd ON gd.id = g.department_id
      LEFT JOIN public.locations gl ON gl.id = g.location_id
      WHERE u.is_active
        AND p.permission_code = ${permission}
        AND r.is_active AND p.is_active
        AND ur.is_active AND ur.revoked_at IS NULL AND (ur.expires_at IS NULL OR ur.expires_at > statement_timestamp())
        AND rp.is_active AND rp.revoked_at IS NULL AND (rp.expires_at IS NULL OR rp.expires_at > statement_timestamp())
        AND g.is_active AND g.revoked_at IS NULL AND (g.expires_at IS NULL OR g.expires_at > statement_timestamp())
        AND (g.department_id IS NULL OR gd.is_active)
        AND (g.location_id IS NULL OR gl.is_active)
      ORDER BY u.full_name ASC, u.id ASC`;

    const actorScope = filter?.scope;
    const actorDepts = new Set<bigint>(actorScope?.departments ?? []);
    const actorLocs = new Set<bigint>(actorScope?.locations ?? []);
    const searchLower = filter?.search?.trim().toLowerCase() ?? "";
    const treeRoots = (type: string, field: "grantDepartmentId" | "grantLocationId") =>
      [...new Set(rawRows.filter((row) => row.scopeType === type && row[field] !== null).map((row) => row[field]!))];
    const [departmentTrees, locationTrees] = await Promise.all([
      this.optionTreeTargets(db, "departments", treeRoots("DEPARTMENT_TREE", "grantDepartmentId")),
      this.optionTreeTargets(db, "locations", treeRoots("LOCATION_TREE", "grantLocationId")),
    ]);

    // Anti-inference: if caller filters by a departmentId outside their scope, return empty.
    if (actorScope && !actorScope.all && filter?.departmentId !== undefined && !actorDepts.has(filter.departmentId)) {
      return [];
    }

    const users = new Map<bigint, { id: bigint; fullName: string; departmentId: bigint | null }>();
    for (const row of rawRows) {
      if (!isRoleGrantAllowed(row.roleCode, permission, row.scopeType)) continue;
      if (filter?.departmentId !== undefined && row.departmentId !== filter.departmentId) continue;
      if (searchLower && !row.fullName.toLowerCase().includes(searchLower)) continue;
      const departmentTargets = row.scopeType === "DEPARTMENT_TREE"
        ? departmentTrees.get(row.grantDepartmentId!)
        : new Set(row.grantDepartmentId === null ? [] : [row.grantDepartmentId]);
      const locationTargets = row.scopeType === "LOCATION_TREE"
        ? locationTrees.get(row.grantLocationId!)
        : new Set(row.grantLocationId === null ? [] : [row.grantLocationId]);
      if (!departmentTargets || !locationTargets) continue; // Invalid hierarchy: fail closed.

      if (filter?.sourceAsset) {
        const src = filter.sourceAsset;
        const coversSource =
          row.scopeType === "ALL" ||
          (src.departmentId !== null && departmentTargets.has(src.departmentId)) ||
          (src.locationId !== null && locationTargets.has(src.locationId));
        if (!coversSource) continue;
      }

      if (actorScope && !actorScope.all && !filter?.sourceAsset) {
        const coveredByUserDept = row.departmentId !== null && actorDepts.has(row.departmentId);
        const coveredByGrantDept = [...departmentTargets].some((id) => actorDepts.has(id));
        const coveredByGrantLoc = [...locationTargets].some((id) => actorLocs.has(id));
        const coveredByAllWarehouseReceiver =
          Boolean(filter?.allowAllScopeGrant) && row.scopeType === "ALL" && (coveredByUserDept || actorLocs.size > 0);
        if (!coveredByUserDept && !coveredByGrantDept && !coveredByGrantLoc && !coveredByAllWarehouseReceiver) {
          continue;
        }
      }

      if (!users.has(row.id)) {
        // Never leak an out-of-scope departmentId on returned option users.
        const safeDeptId =
          actorScope && !actorScope.all && row.departmentId !== null && !actorDepts.has(row.departmentId)
            ? null
            : row.departmentId;
        users.set(row.id, { id: row.id, fullName: row.fullName, departmentId: safeDeptId });
      }
    }
    return [...users.values()];
  }

  async findScopedDepartments(
    db: SecurityDb,
    scope: ResolvedScope,
    search: string | undefined,
    skip: number,
    take: number
  ) {
    const where: Prisma.DepartmentWhereInput = {
      isActive: true,
      ...(scope.all ? {} : { id: { in: scope.departments } }),
      ...(search
        ? {
            OR: [
              { departmentCode: { contains: search, mode: "insensitive" } },
              { departmentName: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      db.department.findMany({
        where,
        select: { id: true, departmentCode: true, departmentName: true, parentId: true },
        orderBy: [{ departmentName: "asc" }, { id: "asc" }],
        skip,
        take,
      }),
      db.department.count({ where }),
    ]);
    const visibleParents = new Set(scope.departments);
    return [rows.map((row) => ({
      ...row,
      parentId: scope.all || (row.parentId !== null && visibleParents.has(row.parentId)) ? row.parentId : null,
    })), total] as const;
  }

  async findScopedLocations(
    db: SecurityDb,
    scope: ResolvedScope,
    options: {
      warehousesOnly?: boolean;
      departmentId?: bigint;
      search?: string;
    },
    skip: number,
    take: number
  ) {
    const locations = scope.locations ?? [];
    const scopeOr: Prisma.LocationWhereInput[] = [];
    if (!scope.all) {
      if (locations.length) scopeOr.push({ id: { in: locations } });
      if (scope.departments.length) {
        scopeOr.push({ AND: [{ departmentId: { not: null } }, { departmentId: { in: scope.departments } }] });
      }
    }
    const scopeWhere: Prisma.LocationWhereInput = scope.all ? {} : scopeOr.length ? { OR: scopeOr } : { OR: [] };

    const where: Prisma.LocationWhereInput = {
      AND: [
        { isActive: true },
        ...(options.warehousesOnly ? [{ locationType: "WAREHOUSE" }] : []),
        ...(options.departmentId !== undefined ? [{ departmentId: options.departmentId }] : []),
        scopeWhere,
        ...(options.search
          ? [
              {
                OR: [
                  { locationCode: { contains: options.search, mode: "insensitive" as const } },
                  { locationName: { contains: options.search, mode: "insensitive" as const } },
                ],
              },
            ]
          : []),
      ],
    };

    const [rows, total] = await Promise.all([
      db.location.findMany({
        where,
        select: {
          id: true,
          locationCode: true,
          locationName: true,
          locationType: true,
          parentId: true,
        },
        orderBy: [{ locationName: "asc" }, { id: "asc" }],
        skip,
        take,
      }),
      db.location.count({ where }),
    ]);
    // LOCATION grants do not authorize disclosure of department IDs. Warehouses
    // use the smaller v1.1 DTO; locations expose only parents covered by this scope.
    if (options.warehousesOnly) {
      return [rows.map(({ id, locationCode, locationName, locationType }) => ({
        id, locationCode, locationName, locationType,
      })), total] as const;
    }
    const parentIds = [...new Set(rows.flatMap((row) => row.parentId === null ? [] : [row.parentId]))];
    const parents = parentIds.length ? await db.location.findMany({
      where: { AND: [{ id: { in: parentIds }, isActive: true }, scopeWhere] },
      select: { id: true },
    }) : [];
    const visibleParents = new Set(parents.map((row) => row.id));
    return [rows.map((row) => ({
      ...row,
      parentId: row.parentId !== null && visibleParents.has(row.parentId) ? row.parentId : null,
    })), total] as const;
  }
}

export const movementRepository = new MovementRepository();
export type { PrismaClient };
