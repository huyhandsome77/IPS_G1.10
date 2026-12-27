import { Prisma, type MaintenanceWork } from "@prisma/client";
import { AppError, ConflictError } from "../../lib/errors";
import { MaintenancePlanRepository } from "./maintenance-plan.repository";
import type { MaintenanceTx } from "./maintenance-plan.types";
import { missingWork } from "./maintenance-work.policy";

export const workInclude = { period: { include: { plan: true } } } as const;
export const resultInclude = { resolves: { orderBy: { id: "asc" as const }, take: 100 },
  resolutions: { where: { disposition: "RESOLVED" }, take: 1, select: { resolvingResultId: true } } } as const;
export const resultHistoryInclude = {
  ...resultInclude,
  work: { select: { assetId: true, periodId: true, source: true, workCode: true,
    period: { select: { periodCode: true } } } },
  performer: { select: { fullName: true } },
} as const;
export class MaintenanceWorkRepository {
  constructor(readonly plans = new MaintenancePlanRepository()) {}
  async assertRuntime(tx: MaintenanceTx) {
    await this.plans.assertRuntime(tx);
    if (typeof tx.maintenanceResult?.findMany !== "function" || typeof tx.maintenanceResultResolution?.findMany !== "function")
      throw new AppError("Work/Result generated client is required.", 503, "AUTHORIZATION_NOT_CONFIGURED");
    const [schema] = await tx.$queryRaw<{ ready: boolean }[]>`SELECT
      to_regclass('public.maintenance_results') IS NOT NULL AND to_regclass('public.maintenance_result_resolutions') IS NOT NULL
      AND EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.maintenance_works'::regclass AND attname='lock_version' AND NOT attisdropped) AS ready`;
    if (!schema?.ready) throw new AppError("Work/Result foundation is not configured.", 503, "AUTHORIZATION_NOT_CONFIGURED");
  }
  async supportsRepairFindings(tx: MaintenanceTx) {
    const [row] = await tx.$queryRaw<{ ready: boolean }[]>`SELECT EXISTS (
      SELECT 1 FROM pg_constraint WHERE conrelid='public.maintenance_results'::regclass
        AND conname='maintenance_repair_finding_items_check' AND convalidated
    ) AS ready`;
    return row?.ready === true;
  }
  async hasOpenRepairFinding(tx: MaintenanceTx, workId: bigint) {
    return Boolean(await tx.maintenanceResult.findFirst({
      where: { workId, outcome: "REPAIR_REQUIRED", resolutions: { none: { disposition: "RESOLVED" } } },
      select: { id: true },
    }));
  }
  async lockInspection(tx: MaintenanceTx, id: bigint, assetId: bigint) {
    await this.plans.lockAsset(tx, assetId);
    // Inspection is append-only. The asset mutex serializes all Work creation;
    // do not grant UPDATE on inspection merely to obtain a PostgreSQL row lock.
    await tx.$queryRaw`SELECT id FROM public.maintenance_inspections WHERE id=${id}`;
  }
  async lockWork(tx: MaintenanceTx, work: { id: bigint; assetId: bigint; period: { id: bigint; planId: bigint } | null }) {
    await this.plans.lockAsset(tx, work.assetId);
    if (work.period) {
      await this.plans.lockPlan(tx, work.period.planId);
      await tx.$queryRaw`SELECT id FROM public.maintenance_periods WHERE id=${work.period.id} FOR UPDATE`;
    }
    await tx.$queryRaw`SELECT id FROM public.maintenance_works WHERE id=${work.id} FOR UPDATE`;
  }
  async period(tx: MaintenanceTx, id: bigint, scope: Prisma.AssetWhereInput) {
    return tx.maintenancePeriod.findFirst({ where: { id, plan: { asset: { AND: [scope, { deletedAt: null }] } } }, include: { plan: true } });
  }
  async lockPeriod(tx: MaintenanceTx, period: { id: bigint; assetId: bigint; planId: bigint }) {
    await this.plans.lockAsset(tx, period.assetId); await this.plans.lockPlan(tx, period.planId);
    await tx.$queryRaw`SELECT id FROM public.maintenance_periods WHERE id=${period.id} FOR UPDATE`;
  }
  async located(tx: MaintenanceTx, id: bigint, scope: Prisma.AssetWhereInput) {
    const work = await tx.maintenanceWork.findFirst({ where: { id, asset: { AND: [scope, { deletedAt: null }] } }, include: workInclude });
    if (!work) throw missingWork(); return work;
  }
  async update(tx: MaintenanceTx, work: MaintenanceWork, action: "assign" | "cancel" | "start" | "touch" | "complete",
    actor: bigint, assignee?: bigint, reason?: string) {
    const time = Prisma.sql`GREATEST(created_at,updated_at,clock_timestamp())`;
    const update = action === "assign" ? Prisma.sql`status='ASSIGNED',assigned_to=${assignee!},assigned_by=${actor},assigned_at=${time}`
      : action === "cancel" ? Prisma.sql`status='CANCELLED',cancelled_by=${actor},cancelled_at=${time},cancel_reason=${reason!}`
      : action === "start" ? Prisma.sql`status='IN_PROGRESS',started_at=${time}`
      : action === "complete" ? Prisma.sql`status='COMPLETED',completed_at=${time}` : Prisma.sql`status=status`;
    const count = await tx.$executeRaw`UPDATE public.maintenance_works SET ${update},updated_at=${time}
      WHERE id=${work.id} AND lock_version=${work.lockVersion}`;
    if (count !== 1) throw new ConflictError("Work version changed.", "WORK_VERSION_CONFLICT");
    return tx.maintenanceWork.findUniqueOrThrow({ where: { id: work.id }, include: workInclude });
  }
}
