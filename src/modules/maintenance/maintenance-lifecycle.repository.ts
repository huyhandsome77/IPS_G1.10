import { Prisma, type MaintenancePlan } from "@prisma/client";
import { AppError, ConflictError } from "../../lib/errors";
import { MaintenancePlanRepository, assertMaintenanceTransaction } from "./maintenance-plan.repository";
import { businessDate } from "./maintenance.calendar";
import type { BusinessDate } from "./maintenance.types";
import type { MaintenanceTx } from "./maintenance-plan.types";

export interface FutureEffect {
  periodId: bigint; sequenceNo: number; dueDate: string; workId: bigint | null;
  workStatus: string | null; snapshotsMatch: boolean;
}
export class MaintenanceLifecycleRepository extends MaintenancePlanRepository {
  async assertNoLiveResume(tx: MaintenanceTx, planId: bigint) {
    assertMaintenanceTransaction(tx);
    const rows = await tx.$queryRaw<Array<{ id: bigint }>>`SELECT id FROM public.maintenance_resume_operations
      WHERE plan_id=${planId} AND phase IN ('VERIFYING','PREPARING','CLASSIFYING','READY') LIMIT 1`;
    if (rows.length) throw new ConflictError("A live Resume preparation must be resolved first.", "INVALID_STATE");
  }
  async inProgress(tx: MaintenanceTx, planId: bigint): Promise<boolean> {
    const [row] = await tx.$queryRaw<Array<{ found: boolean }>>`SELECT EXISTS(SELECT 1 FROM public.maintenance_works w
      JOIN public.maintenance_periods p ON p.id=w.period_id WHERE p.plan_id=${planId}
      AND w.source='PERIODIC' AND w.status='IN_PROGRESS') AS found`;
    return row?.found === true;
  }
  async futureEffects(tx: MaintenanceTx, plan: MaintenancePlan, today: BusinessDate, limit: number): Promise<FutureEffect[]> {
    businessDate(today);
    return tx.$queryRaw<FutureEffect[]>(Prisma.sql`SELECT p.id AS "periodId",p.sequence_no AS "sequenceNo",p.due_date::text AS "dueDate",
      w.id AS "workId",w.status AS "workStatus",(p.checklist=r.checklist AND (w.id IS NULL OR
      (w.due_date=p.due_date AND w.checklist=p.checklist AND w.asset_id=p.asset_id AND w.source='PERIODIC'))) AS "snapshotsMatch"
      FROM public.maintenance_periods p JOIN public.maintenance_plan_revisions r ON r.id=p.revision_id AND r.plan_id=p.plan_id
      LEFT JOIN public.maintenance_works w ON w.period_id=p.id AND w.status<>'CANCELLED'
      WHERE p.plan_id=${plan.id} AND p.asset_id=${plan.assetId} AND p.status='OPEN' AND p.due_date>${today}::date
      ORDER BY p.sequence_no,p.id LIMIT ${limit + 1}`);
  }
  async cancelWork(tx: MaintenanceTx, id: bigint, actorId: bigint, reason: string, now: Date) {
    const count = await tx.$executeRaw`UPDATE public.maintenance_works SET status='CANCELLED',cancelled_by=${actorId},
      cancelled_at=GREATEST(created_at,updated_at,${now}::timestamptz),cancel_reason=${reason},
      updated_at=GREATEST(created_at,updated_at,${now}::timestamptz)
      WHERE id=${id} AND source='PERIODIC' AND status IN ('UNASSIGNED','ASSIGNED')`;
    if (count !== 1) throw new ConflictError("Maintenance work changed.", "INVALID_STATE");
  }
  async excludePeriod(tx: MaintenanceTx, id: bigint, now: Date) {
    const count = await tx.$executeRaw`UPDATE public.maintenance_periods SET status='NOT_APPLICABLE',
      updated_at=GREATEST(created_at,updated_at,${now}::timestamptz) WHERE id=${id} AND status='OPEN'`;
    if (count !== 1) throw new ConflictError("Maintenance period changed.", "INVALID_STATE");
  }
  async openPause(tx: MaintenanceTx, planId: bigint, actorId: bigint, reason: string, now: Date) {
    return tx.maintenancePause.create({ data: { planId, pausedBy: actorId, reason, pausedAt: now } });
  }
  openPauses(tx: MaintenanceTx, planId: bigint) {
    return tx.maintenancePause.findMany({ where: { planId, resumedAt: null }, take: 2, orderBy: { id: "asc" } });
  }
  async closePause(tx: MaintenanceTx, id: bigint, actorId: bigint, now: Date) {
    const count = await tx.$executeRaw`UPDATE public.maintenance_pauses SET resumed_at=GREATEST(paused_at,${now}::timestamptz),
      resumed_by=${actorId} WHERE id=${id} AND resumed_at IS NULL`;
    if (count !== 1) throw new ConflictError("Maintenance pause changed.", "INVALID_STATE");
  }
  async candidateActive(tx: MaintenanceTx, plan: MaintenancePlan) {
    const count = await tx.$executeRaw`UPDATE public.maintenance_plans SET status='ACTIVE'
      WHERE id=${plan.id} AND status='PAUSED' AND lock_version=${plan.lockVersion}`;
    if (count !== 1) throw new ConflictError("Maintenance version changed.", "REVISION_CONFLICT");
    return this.readPlan(tx, plan.id);
  }
  async finish(tx: MaintenanceTx, plan: MaintenancePlan, expectedState: "ACTIVE" | "PAUSED", state: "ACTIVE" | "PAUSED" | "ENDED",
    actorId: bigint, reason: string, now: Date) {
    if (plan.lockVersion === BigInt("9223372036854775807")) throw new ConflictError("Maintenance version exhausted.", "INVALID_STATE");
    const count = await tx.$executeRaw(Prisma.sql`UPDATE public.maintenance_plans SET status=${state},lock_version=lock_version+1,
      updated_by=${actorId},updated_at=GREATEST(created_at,updated_at,${now}::timestamptz),
      ended_at=${state === "ENDED" ? Prisma.sql`${now}::timestamptz` : Prisma.sql`NULL`},end_reason=${state === "ENDED" ? reason : null}
      WHERE id=${plan.id} AND status=${expectedState} AND lock_version=${plan.lockVersion}`);
    if (count !== 1) throw new ConflictError("Maintenance version changed.", "REVISION_CONFLICT");
    return this.readPlan(tx, plan.id);
  }
  assertEffects(rows: FutureEffect[], limit: number) {
    if (rows.length > limit || rows.reduce((n, r) => n + 1 + (r.workId === null ? 0 : 1), 0) > limit)
      throw new AppError("Maintenance future effects exceed this synchronous transaction budget.", 409, "INVALID_STATE");
    if (rows.some(r => !r.snapshotsMatch || r.workStatus !== null && !["UNASSIGNED", "ASSIGNED"].includes(r.workStatus)))
      throw new ConflictError("Inconsistent Maintenance future history.", "INVALID_STATE");
  }
}
