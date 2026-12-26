import { Prisma, type MaintenancePlan, type MaintenancePlanRevision } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { AppError, ConflictError } from "../../lib/errors";
import type { MaintenanceTx, PlanRows, ListPlan, DetailPlan } from "./maintenance-plan.types";
import { canonicalJson, dateValue } from "./maintenance-plan.mapper";
import type { BusinessDate } from "./maintenance.types";
import { businessDate } from "./maintenance.calendar";

export function assertMaintenanceTransaction(tx: MaintenanceTx): void {
  if (!tx || typeof tx.$queryRaw !== "function" || typeof (tx as { $transaction?: unknown }).$transaction === "function")
    throw new AppError("Maintenance requires the caller transaction.", 500, "INTERNAL_SERVER_ERROR");
}
export class MaintenancePlanRepository {
  async schedulerHighWater(tx: MaintenanceTx): Promise<bigint> {
    assertMaintenanceTransaction(tx);
    const [row] = await tx.$queryRaw<Array<{ id: bigint }>>`SELECT coalesce(max(id),0)::bigint AS id FROM public.maintenance_plans`;
    return row.id;
  }
  schedulerCandidates(tx: MaintenanceTx, after: bigint, through: bigint, limit: number) {
    assertMaintenanceTransaction(tx);
    return tx.maintenancePlan.findMany({ where: { id: { gt: after, lte: through } }, orderBy: { id: "asc" },
      take: limit, select: { id: true, assetId: true } });
  }
  schedulerTarget(tx: MaintenanceTx, id: bigint) {
    assertMaintenanceTransaction(tx);
    return tx.maintenancePlan.findUnique({ where: { id }, include: { asset: { select: { id: true, deletedAt: true, lifecycleStatus: true } } } });
  }
  async schedulerLiveResume(tx: MaintenanceTx, id: bigint): Promise<boolean> {
    assertMaintenanceTransaction(tx);
    const [row] = await tx.$queryRaw<Array<{ found: boolean }>>`SELECT EXISTS(SELECT 1 FROM public.maintenance_resume_operations
      WHERE plan_id=${id} AND phase IN ('VERIFYING','PREPARING','CLASSIFYING','READY')) AS found`;
    return row.found;
  }
  async assertRuntime(tx: MaintenanceTx) {
    assertMaintenanceTransaction(tx);
    const [role] = await tx.$queryRaw<Array<{ valid: boolean }>>`SELECT
      current_user='ips_app_runtime_v1' AND NOT r.rolsuper AND NOT r.rolbypassrls
      AND NOT r.rolcreatedb AND NOT r.rolcreaterole AND NOT r.rolinherit AND NOT r.rolreplication
      AND NOT pg_has_role(current_user,'ips_migration_owner_v1','MEMBER')
      AND NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='public' AND c.relkind IN ('r','p') AND pg_has_role(current_user,c.relowner,'MEMBER')) AS valid
      FROM pg_roles r WHERE r.rolname=current_user`;
    if (!role?.valid) throw new AppError("Dedicated Maintenance runtime is required.", 503, "AUTHORIZATION_NOT_CONFIGURED");
  }
  async now(tx: MaintenanceTx): Promise<Date> {
    const [value] = await tx.$queryRaw<Array<{ instant: Date }>>`SELECT clock_timestamp() AS instant`;
    return value.instant;
  }
  async lockAsset(tx: MaintenanceTx, assetId: bigint) {
    assertMaintenanceTransaction(tx);
    await tx.$queryRaw`SELECT id FROM public.assets WHERE id=${assetId} FOR UPDATE`;
  }
  async lockPlan(tx: MaintenanceTx, planId: bigint) {
    assertMaintenanceTransaction(tx);
    await tx.$queryRaw`SELECT id FROM public.maintenance_plans WHERE id=${planId} FOR UPDATE`;
  }
  where(scope: Prisma.AssetWhereInput, q: ListPlan): Prisma.MaintenancePlanWhereInput {
    const asset: Prisma.AssetWhereInput = { AND: [scope, { deletedAt: null },
      ...(q.departmentId ? [{ departmentId: BigInt(q.departmentId) }] : []),
      ...(q.locationId ? [{ locationId: BigInt(q.locationId) }] : []),
      ...(q.categoryId ? [{ model: { categoryId: BigInt(q.categoryId) } }] : [])] };
    return { asset, ...(q.assetId ? { assetId: BigInt(q.assetId) } : {}), ...(q.status ? { status: q.status } : {}),
      ...(q.q ? { OR: [{ name: { contains: q.q, mode: "insensitive" } }, { planCode: { contains: q.q, mode: "insensitive" } }] } : {}) };
  }
  find(tx: MaintenanceTx, id: bigint, scope: Prisma.AssetWhereInput) {
    return tx.maintenancePlan.findFirst({ where: { id, asset: { AND: [scope, { deletedAt: null }] } } });
  }
  readPlan(tx: MaintenanceTx, id: bigint) { return tx.maintenancePlan.findUniqueOrThrow({ where: { id } }); }
  currentRevision(tx: MaintenanceTx, planId: bigint) {
    return tx.maintenancePlanRevision.findFirstOrThrow({ where: { planId }, orderBy: { revisionNo: "desc" } });
  }
  activeActor(tx: MaintenanceTx, id: bigint) {
    return tx.user.findFirst({ where: { id, isActive: true, authUserId: { not: null } }, select: { id: true } });
  }
  scopedAsset(tx: MaintenanceTx, id: bigint, scope: Prisma.AssetWhereInput) {
    return tx.asset.findFirst({ where: { AND: [{ id, deletedAt: null }, scope] }, select: { id: true, lifecycleStatus: true, deletedAt: true } });
  }
  assetEligibility(tx: MaintenanceTx, ids: bigint[]) {
    return tx.asset.findMany({ where: { id: { in: ids } }, select: { id: true, lifecycleStatus: true, deletedAt: true } });
  }
  assetProjection(tx: MaintenanceTx, ids: bigint[], scope: Prisma.AssetWhereInput) {
    return tx.asset.findMany({ where: { AND: [{ id: { in: ids }, deletedAt: null }, scope] }, select: { id: true, assetCode: true, assetName: true } });
  }
  histories(tx: MaintenanceTx, planId: bigint, q: DetailPlan) {
    return Promise.all([
      tx.maintenancePlanRevision.findMany({ where: { planId }, orderBy: [{ revisionNo: "desc" }, { id: "desc" }], skip: (q.revisionPage - 1) * q.revisionLimit, take: q.revisionLimit }),
      tx.maintenancePlanRevision.count({ where: { planId } }),
      tx.maintenancePause.findMany({ where: { planId }, orderBy: [{ pausedAt: "desc" }, { id: "desc" }], skip: (q.pausePage - 1) * q.pauseLimit, take: q.pauseLimit }),
      tx.maintenancePause.count({ where: { planId } }),
      tx.maintenanceAuditLog.findMany({ where: { planId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (q.auditPage - 1) * q.auditLimit, take: q.auditLimit }),
      tx.maintenanceAuditLog.count({ where: { planId } })]);
  }
  open(tx: MaintenanceTx, assetId: bigint) {
    return tx.maintenancePlan.findFirst({ where: { assetId, status: { in: ["ACTIVE", "PAUSED"] } }, select: { id: true } });
  }
  list(tx: MaintenanceTx, scope: Prisma.AssetWhereInput, q: ListPlan) {
    const where = this.where(scope, q);
    return Promise.all([tx.maintenancePlan.count({ where }), tx.maintenancePlan.findMany({ where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (q.page - 1) * q.limit, take: q.limit })]);
  }
  async loadComplete(tx: MaintenanceTx, plans: MaintenancePlan[]): Promise<Map<bigint, PlanRows>> {
    const ids = plans.map(p => p.id); if (!ids.length) return new Map();
    const [revisions, periods, pauses] = await Promise.all([
      tx.maintenancePlanRevision.findMany({ where: { planId: { in: ids } }, orderBy: { id: "asc" }, take: 5001 }),
      tx.maintenancePeriod.findMany({ where: { planId: { in: ids } }, orderBy: { id: "asc" }, take: 5001 }),
      tx.maintenancePause.findMany({ where: { planId: { in: ids } }, orderBy: { id: "asc" }, take: 5001 })]);
    if (revisions.length + periods.length + pauses.length > 5000) throw new AppError("Maintenance metadata budget exceeded.", 400, "VALIDATION_ERROR");
    const works = await tx.maintenanceWork.findMany({ where: { periodId: { in: periods.map(p => p.id) } }, orderBy: { id: "asc" }, take: 5001 });
    if (revisions.length + periods.length + pauses.length + works.length > 5000) throw new AppError("Maintenance metadata budget exceeded.", 400, "VALIDATION_ERROR");
    // No query was truncated: each count <=5000, each bounded query requested 5001.
    return new Map(plans.map(plan => {
      const ps = periods.filter(p => p.planId === plan.id), periodIds = new Set(ps.map(p => p.id));
      return [plan.id, { plan, revisions: revisions.filter(r => r.planId === plan.id), periods: ps,
        pauses: pauses.filter(p => p.planId === plan.id), works: works.filter(w => w.periodId !== null && periodIds.has(w.periodId)) }];
    }));
  }
  async insertPlan(tx: MaintenanceTx, assetId: bigint, name: string, actorId: bigint, now: Date): Promise<MaintenancePlan> {
    assertMaintenanceTransaction(tx);
    const [row] = await tx.$queryRaw<Array<{ id: bigint }>>`INSERT INTO public.maintenance_plans
      (asset_id,plan_code,name,created_by,updated_by,created_at,updated_at)
      VALUES(${assetId},${"BT-" + randomUUID()},${name},${actorId},${actorId},${now},${now}) RETURNING id`;
    return tx.maintenancePlan.findUniqueOrThrow({ where: { id: row.id } });
  }
  async reserveRevisionIdentity(tx: MaintenanceTx): Promise<bigint> {
    const [mode] = await tx.$queryRaw<Array<{ identity: string; sequence: string }>>`SELECT attidentity::text AS identity,
      pg_get_serial_sequence('public.maintenance_plan_revisions','id') AS sequence FROM pg_attribute
      WHERE attrelid='public.maintenance_plan_revisions'::regclass AND attname='id' AND NOT attisdropped`;
    if (mode?.identity !== "d" || mode.sequence !== "public.maintenance_plan_revisions_id_seq")
      throw new AppError("Maintenance identity profile differs.", 503, "AUTHORIZATION_NOT_CONFIGURED");
    const [row] = await tx.$queryRaw<Array<{ id: bigint }>>`SELECT nextval('public.maintenance_plan_revisions_id_seq') AS id`;
    return row.id;
  }
  insertRevision(tx: MaintenanceTx, value: { id?: bigint; planId: bigint; revisionNo: number; effectiveSequenceNo: number;
    firstOccurrenceIndex: number; anchorDate: BusinessDate; intervalValue: number; intervalUnit: string; effectiveFrom: BusinessDate;
    checklist: unknown; reason: string; actorId: bigint; now: Date }) {
    assertMaintenanceTransaction(tx);
    const { actorId, now, ...fields } = value;
    return tx.maintenancePlanRevision.create({ data: { ...fields, checklist: canonicalJson(value.checklist),
      anchorDate: dateValue(value.anchorDate), effectiveFrom: dateValue(value.effectiveFrom), createdBy: actorId, createdAt: now } });
  }
  insertPeriod(tx: MaintenanceTx, value: { planId: bigint; assetId: bigint; revisionId: bigint; sequenceNo: number;
    occurrenceIndex: number; dueDate: BusinessDate; checklist: unknown; now: Date }) {
    assertMaintenanceTransaction(tx);
    const { now, ...data } = value;
    return tx.maintenancePeriod.create({ data: { ...data, dueDate: dateValue(value.dueDate), checklist: canonicalJson(value.checklist),
      periodCode: "KY-" + randomUUID(), createdAt: now, updatedAt: now } });
  }
  insertWork(tx: MaintenanceTx, period: { id: bigint; assetId: bigint; dueDate: Date; checklist: Prisma.JsonValue }, now: Date) {
    assertMaintenanceTransaction(tx);
    return tx.maintenanceWork.create({ data: { assetId: period.assetId, periodId: period.id, workCode: "CV-" + randomUUID(),
      source: "PERIODIC", dueDate: period.dueDate, checklist: canonicalJson(period.checklist), createdBy: null, createdAt: now, updatedAt: now } });
  }
  remapPeriod(tx: MaintenanceTx, id: bigint, revision: MaintenancePlanRevision, occurrenceIndex: number, due: BusinessDate, now: Date) {
    assertMaintenanceTransaction(tx);
    return tx.$executeRaw`UPDATE public.maintenance_periods SET revision_id=${revision.id},occurrence_index=${occurrenceIndex},
      due_date=${businessDate(due)}::date,checklist=${JSON.stringify(canonicalJson(revision.checklist))}::jsonb,
      updated_at=GREATEST(created_at,updated_at,${now}::timestamptz) WHERE id=${id} AND status='OPEN'`;
  }
  remapWork(tx: MaintenanceTx, id: bigint, due: BusinessDate, checklist: Prisma.JsonValue, now: Date) {
    assertMaintenanceTransaction(tx);
    return tx.$executeRaw`UPDATE public.maintenance_works SET due_date=${businessDate(due)}::date,checklist=${JSON.stringify(canonicalJson(checklist))}::jsonb,
      updated_at=GREATEST(created_at,updated_at,${now}::timestamptz) WHERE id=${id} AND source='PERIODIC' AND status IN ('UNASSIGNED','ASSIGNED')`;
  }
  async applyUpdate(tx: MaintenanceTx, plan: MaintenancePlan, name: string, cursor: number, actorId: bigint) {
    assertMaintenanceTransaction(tx);
    if (plan.lockVersion === BigInt("9223372036854775807")) throw new ConflictError("Maintenance version exhausted.", "INVALID_STATE");
    const count = await tx.$executeRaw`UPDATE public.maintenance_plans SET name=${name},generation_cursor_sequence_no=${cursor},
      lock_version=lock_version+1,updated_by=${actorId},updated_at=GREATEST(created_at,updated_at,clock_timestamp())
      WHERE id=${plan.id} AND status='ACTIVE' AND lock_version=${plan.lockVersion}`;
    if (count !== 1) throw new ConflictError("Maintenance version changed.", "REVISION_CONFLICT");
    return tx.maintenancePlan.findUniqueOrThrow({ where: { id: plan.id } });
  }
  async advanceCursor(tx: MaintenanceTx, plan: MaintenancePlan, cursor: number) {
    assertMaintenanceTransaction(tx);
    const count = await tx.$executeRaw`UPDATE public.maintenance_plans SET generation_cursor_sequence_no=${cursor}
      WHERE id=${plan.id} AND generation_cursor_sequence_no=${plan.generationCursorSequenceNo} AND status='ACTIVE'`;
    if (count !== 1) throw new ConflictError("Maintenance cursor changed.", "INVALID_STATE");
  }
}
