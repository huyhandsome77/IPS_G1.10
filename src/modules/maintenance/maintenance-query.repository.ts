import type { Prisma } from "@prisma/client";
import { MaintenancePlanRepository } from "./maintenance-plan.repository";
import type { MaintenanceTx } from "./maintenance-plan.types";
import type { CommonFilter } from "./maintenance-query.types";

export class MaintenanceQueryRepository extends MaintenancePlanRepository {
  assetsWhere(scope: Prisma.AssetWhereInput, q: CommonFilter): Prisma.AssetWhereInput {
    return { AND: [scope, { deletedAt: null }, ...(q.assetId ? [{ id: BigInt(q.assetId) }] : []),
      ...(q.departmentId ? [{ departmentId: BigInt(q.departmentId) }] : []),
      ...(q.locationId ? [{ locationId: BigInt(q.locationId) }] : []), ...(q.categoryId ? [{ model: { categoryId: BigInt(q.categoryId) } }] : [])] };
  }
  matchingPlans(tx: MaintenanceTx, scope: Prisma.AssetWhereInput, q: CommonFilter, openOnly = false) {
    return tx.maintenancePlan.findMany({ where: { asset: this.assetsWhere(scope, q),
      ...(q.planId ? { id: BigInt(q.planId) } : {}), ...(openOnly ? { status: { in: ["ACTIVE", "PAUSED"] } } : {}),
      ...(q.q ? { OR: [{ name: { contains: q.q, mode: "insensitive" } }, { planCode: { contains: q.q, mode: "insensitive" } },
        { periods: { some: { periodCode: { contains: q.q, mode: "insensitive" } } } }] } : {}) }, orderBy: { id: "asc" }, take: 1001 });
  }
  period(tx: MaintenanceTx, id: bigint, scope: Prisma.AssetWhereInput) {
    return tx.maintenancePeriod.findFirst({ where: { id, plan: { asset: { AND: [scope, { deletedAt: null }] } } } });
  }
  textMatches(tx: MaintenanceTx, ids: bigint[], q: string) {
    return Promise.all([tx.maintenancePlan.findMany({ where: { id: { in: ids }, OR: [
      { name: { contains: q, mode: "insensitive" } }, { planCode: { contains: q, mode: "insensitive" } }] }, select: { id: true } }),
      tx.maintenancePeriod.findMany({ where: { planId: { in: ids }, periodCode: { contains: q, mode: "insensitive" } }, select: { id: true }, take: 5001 })]);
  }
  workHistory(tx: MaintenanceTx, periodId: bigint, page: number, limit: number) {
    return Promise.all([tx.maintenanceWork.findFirst({ where: { periodId, status: { not: "CANCELLED" } } }),
      tx.maintenanceWork.count({ where: { periodId, status: "CANCELLED" } }),
      tx.maintenanceWork.findMany({ where: { periodId, status: "CANCELLED" }, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * limit, take: limit })]);
  }
  assetPage(tx: MaintenanceTx, where: Prisma.AssetWhereInput, page: number, limit: number) {
    return Promise.all([tx.asset.count({ where }), tx.asset.findMany({ where, orderBy: { id: "asc" },
      skip: (page - 1) * limit, take: limit, select: { id: true } })]);
  }
}
