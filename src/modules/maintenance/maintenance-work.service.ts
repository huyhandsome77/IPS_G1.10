import { createHash, randomUUID } from "node:crypto";
import type { z } from "zod";
import { Prisma, type PrismaClient, type MaintenanceInspection, type MaintenanceWork } from "@prisma/client";
import { AppError, ConflictError } from "../../lib/errors";
import { databaseUnavailableError } from "../../lib/prisma-errors";
import type { Permission } from "../../lib/security/grants";
import { MaintenanceAuthorization } from "./maintenance-authorization";
import { MaintenanceAuditRepository } from "./maintenance-audit.repository";
import { MaintenanceWorkPolicy, missingWork } from "./maintenance-work.policy";
import { MaintenanceWorkNotifications } from "./maintenance-work-notifications";
import { MaintenanceWorkRepository, workInclude, resultInclude, resultHistoryInclude } from "./maintenance-work.repository";
import { unavailableMaintenanceRepair, type MaintenanceRepairSource } from "./maintenance-repair";
import type { WorkActor } from "./maintenance-work.identity";
import { parseInput, entityId, type MaintenanceTx } from "./maintenance-plan.types";
import { CreatePlanInput } from "./maintenance-plan.types";
import { dateValue, sqlDate } from "./maintenance-plan.mapper";
import * as schemas from "./maintenance-work.schema";

type Work = Prisma.MaintenanceWorkGetPayload<{ include: typeof workInclude }>;
type Result = Prisma.MaintenanceResultGetPayload<{ include: typeof resultInclude }>;
type HistoryResult = Prisma.MaintenanceResultGetPayload<{ include: typeof resultHistoryInclude }>;
type ProfileFilters = { q?: string; departmentId?: string; locationId?: string; categoryId?: string };
const conflict = (message = "Maintenance work cannot satisfy this operation.", code = "INVALID_STATE") => new ConflictError(message, code);
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === "object") return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .filter(([, v]) => v !== undefined).map(([k, v]) => [k, canonical(v)]));
  return value;
}
const digest = (command: string, input: unknown) => createHash("sha256").update(JSON.stringify(canonical({ command, input }))).digest("hex");
function replay(hash: string | null, expected: string) {
  if (hash !== expected) throw conflict("Request key was used with different input.", "IDEMPOTENCY_CONFLICT");
}
const page = (q: { page: number; limit: number }, total: number) => ({ page: q.page, limit: q.limit, total, totalPages: Math.ceil(total / q.limit) });
const offset = (q: { page: number; limit: number }) => (q.page - 1) * q.limit;
function instantRange(q: { from?: string; to?: string }) {
  return { ...(q.from ? { gte: new Date(q.from + "T00:00:00+07:00") } : {}),
    ...(q.to ? { lt: new Date(dateValue(q.to).getTime() + 86400000 - 7 * 3600000) } : {}) };
}
function searchTerm(q: string) {
  return { contains: q.replace(/[\\%_]/g, "\\$&"), mode: "insensitive" as const };
}
function assetSearch(scope: Prisma.AssetWhereInput, term: ReturnType<typeof searchTerm>): Prisma.AssetWhereInput {
  return { AND: [scope], OR: [{ assetCode: term }, { assetName: term }] };
}
function inspectionDto(i: MaintenanceInspection) {
  return { id: String(i.id), assetId: String(i.assetId), observedAt: i.observedAt.toISOString(), observation: i.observation,
    measurements: i.measurements, finding: i.finding, createdBy: String(i.createdBy), createdAt: i.createdAt.toISOString(),
    repairHandoffStatus: i.finding === "REPAIR_NEEDED" ? "UNAVAILABLE" : null };
}
function workDto(w: MaintenanceWork) {
  return { id: String(w.id), assetId: String(w.assetId), workCode: w.workCode, source: w.source,
    periodId: w.periodId?.toString() ?? null, inspectionId: w.inspectionId?.toString() ?? null, dueDate: sqlDate(w.dueDate),
    checklist: w.checklist, status: w.status, version: String(w.lockVersion), assignedTo: w.assignedTo?.toString() ?? null,
    assignedBy: w.assignedBy?.toString() ?? null, assignedAt: w.assignedAt?.toISOString() ?? null,
    startedAt: w.startedAt?.toISOString() ?? null, completedAt: w.completedAt?.toISOString() ?? null,
    cancelledBy: w.cancelledBy?.toString() ?? null, cancelledAt: w.cancelledAt?.toISOString() ?? null, cancelReason: w.cancelReason,
    createdBy: w.createdBy?.toString() ?? null, createdAt: w.createdAt.toISOString(), updatedAt: w.updatedAt.toISOString() };
}
function resultDto(r: Result) {
  return { id: String(r.id), workId: String(r.workId), resultCode: r.resultCode, performedBy: String(r.performedBy),
    performedAt: r.performedAt.toISOString(), createdAt: r.createdAt.toISOString(), content: r.content, items: r.items,
    checklistSnapshot: r.checklistSnapshot, outcome: r.outcome, conditionAfter: r.conditionAfter, conditionEvidence: r.conditionEvidence,
    outstanding: r.outstanding, defectDescription: r.defectDescription,
    ...(r.outcome === "REPAIR_REQUIRED" ? { repairHandoffStatus: "UNAVAILABLE" as const } : {}),
    resolvedByResultId: r.resolutions[0]?.resolvingResultId.toString() ?? null,
    resolves: r.resolves.map(l => ({ sourceResultId: String(l.sourceResultId), disposition: l.disposition, evidence: l.evidence,
      remaining: l.remaining, createdAt: l.createdAt.toISOString() })) };
}
function resultHistoryDto(r: HistoryResult) {
  return {
    ...resultDto(r),
    assetId: String(r.work.assetId),
    periodId: r.work.periodId?.toString() ?? null,
    source: r.work.source,
    workCode: r.work.workCode,
    periodCode: r.work.period?.periodCode ?? null,
    performedByName: r.performer.fullName,
  };
}
function storageFailure(e: unknown): never {
  if (e instanceof AppError) throw e;
  const unavailable = databaseUnavailableError(e); if (unavailable) throw unavailable;
  if (e instanceof Prisma.PrismaClientKnownRequestError) {
    const sql = String(e.meta?.code);
    if (["P2021", "P2022"].includes(e.code) || e.code === "P2010" && ["42P01", "42703", "42501"].includes(sql))
      throw new AppError("Work/Result database configuration is required.", 503, "AUTHORIZATION_NOT_CONFIGURED");
    if (e.code === "P2034" || ["40P01", "40001"].includes(sql)) throw conflict("Concurrent modification; retry with current state.", "CONCURRENT_MODIFICATION");
    if (e.code === "P2002") {
      const target = JSON.stringify(e.meta?.target ?? "");
      if (/request_key/.test(target)) throw conflict("Request key conflict.", "IDEMPOTENCY_CONFLICT");
      if (/inspection_id|maintenance_one_condition_work/.test(target)) throw conflict("Inspection already has an effective work.", "ACTIVE_WORK_EXISTS");
      if (/source_result_id|maintenance_resolution/.test(target)) throw conflict("Resolution changed.", "RESULT_RESOLUTION_CONFLICT");
      if (target === '["work_id"]' || /maintenance_one_passed_result/.test(target)) throw conflict("Work already has a passed result.");
    }
  }
  const safe = new AppError("Work/Result storage operation failed.", 500, "INTERNAL_SERVER_ERROR");
  Object.defineProperty(safe, "cause", { value: e, enumerable: false }); throw safe;
}

export class MaintenanceWorkService {
  constructor(private readonly db: PrismaClient, private readonly repairs: MaintenanceRepairSource = unavailableMaintenanceRepair,
    private readonly repository = new MaintenanceWorkRepository(), private readonly policy = new MaintenanceWorkPolicy(),
    private readonly audit = new MaintenanceAuditRepository(), private readonly notifications = new MaintenanceWorkNotifications()) {}
  private async tx<T>(read: boolean, run: (tx: MaintenanceTx) => Promise<T>): Promise<T> {
    try { return await this.db.$transaction(async tx => { await this.repository.assertRuntime(tx); return run(tx); },
      { isolationLevel: read ? "RepeatableRead" : "ReadCommitted", maxWait: 15000, timeout: 30000 }); }
    catch (e) { storageFailure(e); }
  }
  private eligible(asset: { lifecycleStatus: string }) { if (asset.lifecycleStatus === "RETIRED") throw conflict("Retired asset cannot receive or execute work."); }
  private version(w: MaintenanceWork, expected: string) {
    if (w.lockVersion !== BigInt(expected)) throw conflict("Work version changed.", "WORK_VERSION_CONFLICT");
    if (w.lockVersion === BigInt("9223372036854775807")) throw conflict("Work version is exhausted.", "WORK_VERSION_CONFLICT");
  }
  private async periodic(tx: MaintenanceTx, w: Work) {
    if (!w.period) return;
    if (w.period.plan.status !== "ACTIVE" || w.period.status !== "OPEN") throw conflict("Periodic plan/period is not active.");
    if (await this.repository.plans.schedulerLiveResume(tx, w.period.planId)) throw conflict("Plan has a live Resume operation.");
  }
  private async repairClear(tx: MaintenanceTx, assetId: bigint) {
    const state = await this.repairs.inspect(tx, assetId);
    if (state.status !== "CLEAR" && state.status !== "OPEN" || typeof state.requiresRecheck !== "boolean")
      throw new AppError("Authoritative repair status is unavailable.", 503, "REPAIR_STATUS_UNAVAILABLE");
    if (state.status === "OPEN") throw conflict("Asset has an open repair.", "REPAIR_OPEN");
    if (state.requiresRecheck) throw conflict("Verified repair recheck is required.", "REPAIR_RECHECK_REQUIRED");
  }
  private async execution(tx: MaintenanceTx, actor: WorkActor, w: Work) {
    if (w.assignedTo !== actor.id) throw new AppError("Only the designated technician may execute this work.", 403, "FORBIDDEN");
    const scope = await this.policy.scope(tx, actor, "maintenance.work.execute");
    this.eligible(await this.policy.asset(tx, w.assetId, scope)); await this.periodic(tx, w);
    await this.repairClear(tx, w.assetId);
    if (await this.repository.hasOpenRepairFinding(tx, w.id))
      throw conflict("Work has an unresolved repair finding.", "UNRESOLVED_REPAIR_FINDING");
  }
  private async locked(tx: MaintenanceTx, actor: WorkActor, id: bigint, permission: Permission) {
    entityId(id); const scope = await this.policy.scope(tx, actor, permission);
    const first = await this.repository.located(tx, id, scope); await this.repository.lockWork(tx, first);
    return this.repository.located(tx, id, await this.policy.scope(tx, actor, permission));
  }
  private async writeAudit(tx: MaintenanceTx, actor: WorkActor, w: Work,
    action: "ASSIGN_WORK" | "REASSIGN_WORK" | "CANCEL_WORK" | "START_WORK" | "CONTINUE_WORK" | "COMPLETE_WORK",
    before: object, reason?: string) {
    return this.audit.append(tx, { assetId: w.assetId, planId: w.period?.planId ?? null, entityType: "WORK", entityId: w.id,
      action, actorId: actor.id, beforeData: before, afterData: workDto(w), ...(reason ? { reason } : {}), now: await this.repository.plans.now(tx) });
  }
  private async resultResponse(tx: MaintenanceTx, result: Result) {
    const work = await tx.maintenanceWork.findUniqueOrThrow({ where: { id: result.workId }, include: workInclude });
    return { ...resultDto(result), work: { id: String(work.id), status: work.status, version: String(work.lockVersion) },
      period: work.period ? { id: String(work.period.id), status: work.period.status } : null };
  }
  private async profileFilters(tx: MaintenanceTx, actor: WorkActor, q: ProfileFilters) {
    const byMetadata = Boolean(q.departmentId || q.locationId || q.categoryId);
    let scope: Prisma.AssetWhereInput = { id: { in: [] } };
    if (byMetadata || q.q) {
      try {
        scope = await this.policy.scope(tx, actor, "asset.read");
      } catch (error) {
        if (!(error instanceof AppError && error.code === "FORBIDDEN")) throw error;
      }
    }
    const metadata = byMetadata ? {
      AND: [scope],
      departmentId: q.departmentId ? BigInt(q.departmentId) : undefined,
      locationId: q.locationId ? BigInt(q.locationId) : undefined,
      model: q.categoryId ? { categoryId: BigInt(q.categoryId) } : undefined,
    } : undefined;
    return { scope, metadata };
  }

  async createInspection(actor: WorkActor, input: unknown) {
    const data = parseInput(schemas.InspectionInput, input), hash = digest("inspection", data), assetId = BigInt(data.assetId);
    return this.tx(false, async tx => {
      await this.policy.asset(tx, assetId, await this.policy.scope(tx, actor, "maintenance.inspection.create"));
      await this.repository.plans.lockAsset(tx, assetId);
      const asset = await this.policy.asset(tx, assetId, await this.policy.scope(tx, actor, "maintenance.inspection.create"));
      const existing = await tx.maintenanceInspection.findFirst({ where: { createdBy: actor.id, requestKey: data.requestKey } });
      if (existing) { replay(existing.requestHash, hash); return { data: inspectionDto(existing), replayed: true }; }
      this.eligible(asset); const now = await this.repository.plans.now(tx);
      if (new Date(data.observedAt) > now) throw new AppError("Observation time is in the future.", 400, "VALIDATION_ERROR");
      const record = await tx.maintenanceInspection.create({ data: { assetId, observedAt: new Date(data.observedAt), observation: data.observation,
        ...(data.measurements === undefined ? {} : { measurements: data.measurements }), finding: data.finding, createdBy: actor.id, createdAt: now,
        requestKey: data.requestKey, requestHash: hash } });
      await this.audit.append(tx, { assetId, planId: null, entityType: "INSPECTION", entityId: record.id, action: "CREATE_INSPECTION", actorId: actor.id,
        afterData: { inspectionId: record.id, finding: record.finding }, now });
      await this.policy.asset(tx, assetId, await this.policy.scope(tx, actor, "maintenance.inspection.create"));
      if (record.finding === "REPAIR_NEEDED" && await this.repository.supportsRepairFindings(tx)) {
        await this.notifications.finding(tx, actor.id, { inspectionId: record.id });
      }
      return { data: inspectionDto(record), replayed: false };
    });
  }
  async listInspections(actor: WorkActor, input: unknown = {}) {
    const q = parseInput(schemas.InspectionListQuery, input);
    return this.tx(true, async tx => {
      const access = await this.policy.visible(tx, actor), where: Prisma.MaintenanceInspectionWhereInput = { AND: [access.inspection],
        ...(q.assetId ? { assetId: BigInt(q.assetId) } : {}), observedAt: instantRange(q) };
      const total = await tx.maintenanceInspection.count({ where });
      const rows = await tx.maintenanceInspection.findMany({ where, orderBy: [{ observedAt: "desc" }, { id: "desc" }], take: q.limit, skip: offset(q) });
      return { data: rows.map(inspectionDto), pagination: page(q, total) };
    });
  }
  async inspectionDetail(actor: WorkActor, id: bigint) {
    entityId(id); return this.tx(true, async tx => {
      const access = await this.policy.visible(tx, actor);
      const i = await tx.maintenanceInspection.findFirst({ where: { id, AND: [access.inspection] } });
      if (!i) throw missingWork(); return inspectionDto(i);
    });
  }
  async createConditionWork(actor: WorkActor, input: unknown) {
    const data = parseInput(schemas.ConditionWorkInput, input), hash = digest("condition-work", data);
    return this.tx(false, async tx => {
      const scope = await this.policy.scope(tx, actor, "maintenance.work.create"), id = BigInt(data.inspectionId);
      const first = await tx.maintenanceInspection.findFirst({ where: { id, asset: { AND: [scope, { deletedAt: null }] } } });
      if (!first) throw missingWork();
      await this.repository.lockInspection(tx, id, first.assetId);
      const asset = await this.policy.asset(tx, first.assetId, await this.policy.scope(tx, actor, "maintenance.work.create"));
      const existing = await tx.maintenanceWork.findFirst({ where: { createdBy: actor.id, creationRequestKey: data.requestKey } });
      if (existing) { replay(existing.creationRequestHash, hash); return { data: workDto(existing), replayed: true }; }
      this.eligible(asset);
      const inspection = await tx.maintenanceInspection.findUniqueOrThrow({ where: { id } });
      if (inspection.finding !== "MAINTENANCE_NEEDED") throw conflict("Inspection does not require Maintenance work.");
      if (await tx.maintenanceWork.count({ where: { inspectionId: id, status: { not: "CANCELLED" } } })) throw conflict("Inspection already has an effective work.", "ACTIVE_WORK_EXISTS");
      const now = await this.repository.plans.now(tx);
      const w = await tx.maintenanceWork.create({ data: { assetId: asset.id, inspectionId: id, source: "CONDITION", workCode: "MW-" + randomUUID(),
        dueDate: dateValue(data.dueDate), checklist: data.checklist, createdBy: actor.id, createdAt: now, updatedAt: now,
        creationRequestKey: data.requestKey, creationRequestHash: hash } });
      await this.audit.append(tx, { assetId: asset.id, planId: null, entityType: "WORK", entityId: w.id, action: "CREATE_CONDITION_WORK", actorId: actor.id,
        afterData: workDto(w), reason: data.reason, now });
      await this.policy.asset(tx, asset.id, await this.policy.scope(tx, actor, "maintenance.work.create"));
      return { data: workDto(w), replayed: false };
    });
  }
  async listWorks(actor: WorkActor, input: unknown = {}) {
    const q = parseInput(schemas.WorkListQuery, input);
    return this.tx(true, async tx => {
      const access = await this.policy.visible(tx, actor);
      const { scope, metadata } = await this.profileFilters(tx, actor, q);
      const term = q.q ? searchTerm(q.q) : undefined;
      const where: Prisma.MaintenanceWorkWhereInput = { AND: [access.work], asset: metadata,
        ...(q.assetId ? { assetId: BigInt(q.assetId) } : {}), ...(q.assignedTo ? { assignedTo: BigInt(q.assignedTo) } : {}),
        ...(q.source ? { source: q.source } : {}), ...(q.status ? { status: q.status } : {}),
        ...(term ? { OR: [{ workCode: term }, { asset: assetSearch(scope, term) }] } : {}),
        dueDate: { ...(q.from ? { gte: dateValue(q.from) } : {}), ...(q.to ? { lte: dateValue(q.to) } : {}) } };
      const total = await tx.maintenanceWork.count({ where });
      const rows = await tx.maintenanceWork.findMany({ where, orderBy: [{ dueDate: "asc" }, { id: "asc" }], take: q.limit, skip: offset(q) });
      const assets = await new MaintenanceAuthorization().readableAssets(tx, actor, rows.map(w => w.assetId), q.include === "asset");
      return { data: rows.map(w => ({ ...workDto(w), asset: assets.get(String(w.assetId)) ?? null })), pagination: page(q, total) };
    });
  }
  async workDetail(actor: WorkActor, id: bigint, input: unknown = {}) {
    entityId(id); const q = parseInput(schemas.WorkDetailQuery, input);
    return this.tx(true, async tx => {
      const access = await this.policy.visible(tx, actor), w = await tx.maintenanceWork.findFirst({ where: { id, AND: [access.work] }, include: workInclude });
      if (!w) throw missingWork();
      const where = { entityType: "WORK", entityId: id }, total = await tx.maintenanceAuditLog.count({ where });
      const rows = await tx.maintenanceAuditLog.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: q.auditLimit, skip: (q.auditPage - 1) * q.auditLimit });
      const repair = await this.repairs.inspect(tx, w.assetId);
      const assets = await new MaintenanceAuthorization().readableAssets(tx, actor, [w.assetId], q.include === "asset");
      return { ...workDto(w), asset: assets.get(String(w.assetId)) ?? null,
        repairStatus: repair.status, blockReasons: [...(repair.status === "UNKNOWN" ? ["REPAIR_STATUS_UNAVAILABLE"] : repair.status === "OPEN" ? ["REPAIR_OPEN"] : []),
          ...(repair.status === "CLEAR" && repair.requiresRecheck ? ["REPAIR_RECHECK_REQUIRED"] : []),
          ...(await this.repository.hasOpenRepairFinding(tx, id) ? ["UNRESOLVED_REPAIR_FINDING"] : []),
          ...(w.period && w.period.plan.status !== "ACTIVE" ? ["PLAN_" + w.period.plan.status] : [])],
        audit: { data: rows.map(a => ({ id: String(a.id), action: a.action, actorId: a.actorId?.toString() ?? null,
          beforeData: a.beforeData, afterData: a.afterData, reason: a.reason, createdAt: a.createdAt.toISOString() })),
        pagination: page({ page: q.auditPage, limit: q.auditLimit }, total) } };
    });
  }
  async assignWork(actor: WorkActor, id: bigint, input: unknown) {
    const data = parseInput(schemas.AssignWorkInput, input);
    return this.tx(false, async tx => {
      const w = await this.locked(tx, actor, id, "maintenance.work.assign"); this.version(w, data.expectedWorkVersion);
      this.eligible(await this.policy.asset(tx, w.assetId, await this.policy.scope(tx, actor, "maintenance.work.assign")));
      await this.periodic(tx, w);
      if (!["UNASSIGNED", "ASSIGNED"].includes(w.status)) throw conflict();
      await this.policy.assignee(tx, BigInt(data.assignedTo), w.assetId);
      if (w.assignedTo === BigInt(data.assignedTo)) return workDto(w);
      const updated = await this.repository.update(tx, w, "assign", actor.id, BigInt(data.assignedTo));
      const audit = await this.writeAudit(tx, actor, updated, w.status === "UNASSIGNED" ? "ASSIGN_WORK" : "REASSIGN_WORK", workDto(w), data.reason);
      await this.policy.asset(tx, w.assetId, await this.policy.scope(tx, actor, "maintenance.work.assign"));
      await this.policy.assignee(tx, BigInt(data.assignedTo), w.assetId);
      await this.notifications.assignment(tx, w.id, actor.id, audit.id, w.assignedTo, BigInt(data.assignedTo));
      return workDto(updated);
    });
  }
  async cancelWork(actor: WorkActor, id: bigint, input: unknown) {
    const data = parseInput(schemas.CancelWorkInput, input);
    return this.tx(false, async tx => {
      const w = await this.locked(tx, actor, id, "maintenance.work.cancel"); this.version(w, data.expectedWorkVersion);
      if (!["UNASSIGNED", "ASSIGNED"].includes(w.status)) throw conflict();
      await this.periodic(tx, w); // PAUSED manual cancellation has no approved exception.
      const updated = await this.repository.update(tx, w, "cancel", actor.id, undefined, data.reason);
      await this.writeAudit(tx, actor, updated, "CANCEL_WORK", workDto(w), data.reason);
      await this.policy.asset(tx, w.assetId, await this.policy.scope(tx, actor, "maintenance.work.cancel")); return workDto(updated);
    });
  }
  async replacementWork(actor: WorkActor, periodId: bigint, input: unknown) {
    entityId(periodId); const data = parseInput(schemas.ReplacementInput, input), hash = digest("replacement:" + periodId, data);
    return this.tx(false, async tx => {
      const first = await this.repository.period(tx, periodId, await this.policy.scope(tx, actor, "maintenance.work.replace"));
      if (!first) throw missingWork(); await this.repository.lockPeriod(tx, first);
      const period = await this.repository.period(tx, periodId, await this.policy.scope(tx, actor, "maintenance.work.replace"));
      if (!period) throw missingWork();
      await tx.$queryRaw`SELECT id FROM public.maintenance_works WHERE id=${BigInt(data.cancelledWorkId)} AND period_id=${periodId} AND source='PERIODIC' FOR UPDATE`;
      const old = await tx.maintenanceWork.findFirst({ where: { id: BigInt(data.cancelledWorkId), periodId, source: "PERIODIC" } });
      if (!old) throw missingWork();
      const existing = await tx.maintenanceWork.findFirst({ where: { createdBy: actor.id, creationRequestKey: data.requestKey } });
      if (existing) { replay(existing.creationRequestHash, hash); return { data: workDto(existing), replayed: true }; }
      this.version(old, data.expectedWorkVersion); this.eligible(await this.policy.asset(tx, period.assetId, await this.policy.scope(tx, actor, "maintenance.work.replace")));
      if (old.status !== "CANCELLED" || period.status !== "OPEN" || period.plan.status !== "ACTIVE"
        || await this.repository.plans.schedulerLiveResume(tx, period.planId)) throw conflict();
      if (await tx.maintenanceWork.count({ where: { periodId, status: { not: "CANCELLED" } } })) throw conflict("Period already has an effective work.", "ACTIVE_WORK_EXISTS");
      const now = await this.repository.plans.now(tx);
      const w = await tx.maintenanceWork.create({ data: { assetId: period.assetId, periodId, source: "PERIODIC", workCode: "MW-" + randomUUID(),
        dueDate: period.dueDate, checklist: period.checklist as Prisma.InputJsonValue, createdBy: actor.id, createdAt: now, updatedAt: now,
        creationRequestKey: data.requestKey, creationRequestHash: hash } });
      await this.audit.append(tx, { assetId: w.assetId, planId: period.planId, entityType: "WORK", entityId: w.id, action: "REPLACE_WORK", actorId: actor.id,
        beforeData: { cancelledWorkId: old.id }, afterData: workDto(w), reason: data.reason, now });
      await this.policy.asset(tx, period.assetId, await this.policy.scope(tx, actor, "maintenance.work.replace"));
      return { data: workDto(w), replayed: false };
    });
  }
  async startWork(actor: WorkActor, id: bigint, input: unknown) { return this.execute(actor, id, input, false); }
  async continueWork(actor: WorkActor, id: bigint, input: unknown) { return this.execute(actor, id, input, true); }
  private async execute(actor: WorkActor, id: bigint, input: unknown, continuing: boolean) {
    const data = continuing ? parseInput(schemas.ContinueWorkInput, input) : parseInput(schemas.StartWorkInput, input);
    const evidence = "recheckEvidence" in data ? data.recheckEvidence : undefined;
    return this.tx(false, async tx => {
      const w = await this.locked(tx, actor, id, "maintenance.work.execute");
      if (w.assignedTo !== actor.id) throw new AppError("Only the designated technician may execute this work.", 403, "FORBIDDEN");
      this.version(w, data.expectedWorkVersion);
      if (w.status !== (continuing ? "IN_PROGRESS" : "ASSIGNED")) throw conflict();
      await this.execution(tx, actor, w);
      const updated = await this.repository.update(tx, w, continuing ? "touch" : "start", actor.id);
      await this.writeAudit(tx, actor, updated, continuing ? "CONTINUE_WORK" : "START_WORK", workDto(w), evidence);
      await this.execution(tx, actor, updated); return workDto(updated);
    });
  }
  private async saveRepairFinding(tx: MaintenanceTx, actor: WorkActor, work: Work,
    data: z.infer<typeof schemas.RepairFindingInput>, key: string, hash: string, performedAt: Date, now: Date) {
    if (!await this.repository.supportsRepairFindings(tx))
      throw new AppError("Repair finding migration is required.", 503, "AUTHORIZATION_NOT_CONFIGURED");
    const result = await tx.maintenanceResult.create({ data: {
      workId: work.id, resultCode: "MR-" + randomUUID(), performedBy: actor.id, performedAt, createdAt: now,
      content: data.content ?? data.defectDescription, items: [], checklistSnapshot: work.checklist as Prisma.InputJsonValue,
      outcome: data.outcome, conditionAfter: "UNKNOWN", outstanding: data.outstanding,
      defectDescription: data.defectDescription, requestKey: key, requestHash: hash,
    } });
    const updated = await this.repository.update(tx, work, "touch", actor.id);
    await this.audit.append(tx, {
      assetId: work.assetId, planId: work.period?.planId ?? null, entityType: "RESULT", entityId: result.id,
      action: "RECORD_RESULT", actorId: actor.id, reason: data.defectDescription,
      afterData: { workId: work.id, resultId: result.id, outcome: result.outcome, technicalStop: true,
        performedAt: performedAt.toISOString(), workVersion: updated.lockVersion }, now,
    });
    await this.policy.asset(tx, work.assetId, await this.policy.scope(tx, actor, "maintenance.result.create"));
    await this.policy.asset(tx, work.assetId, await this.policy.scope(tx, actor, "maintenance.work.execute"));
    await this.notifications.finding(tx, actor.id, { workId: work.id, resultId: result.id });
    return { data: await this.resultResponse(tx, await tx.maintenanceResult.findUniqueOrThrow({
      where: { id: result.id }, include: resultInclude,
    })), replayed: false };
  }
  async recordResult(actor: WorkActor, id: bigint, requestKey: unknown, input: unknown) {
    const key = parseInput(schemas.RequestKey, requestKey), data = parseInput(schemas.ResultInput, input), hash = digest("result:" + id, data);
    return this.tx(false, async tx => {
      const w = await this.locked(tx, actor, id, "maintenance.result.create");
      if (w.assignedTo !== actor.id) throw new AppError("Only the designated technician may submit results.", 403, "FORBIDDEN");
      if (data.updateAssetCondition) await this.policy.asset(tx, w.assetId, await this.policy.scope(tx, actor, "maintenance.condition.update"));
      const old = await tx.maintenanceResult.findUnique({ where: { workId_requestKey: { workId: id, requestKey: key } }, include: resultInclude });
      if (old) { replay(old.requestHash, hash); return { data: await this.resultResponse(tx, old), replayed: true }; }
      this.version(w, data.expectedWorkVersion); if (w.status !== "IN_PROGRESS") throw conflict();
      // New effects require current execute eligibility as well as result.create.
      // An authorized replay above only returns the immutable committed result.
      const scopedAsset = await this.policy.asset(tx, w.assetId, await this.policy.scope(tx, actor, "maintenance.work.execute"));
      if (data.outcome === "REPAIR_REQUIRED") this.eligible(scopedAsset);
      else await this.execution(tx, actor, w);
      const now = await this.repository.plans.now(tx), performedAt = new Date(data.performedAt);
      if (!w.startedAt || performedAt < w.startedAt || performedAt > now) throw new AppError("Invalid performance time.", 400, "VALIDATION_ERROR");
      if (data.outcome === "REPAIR_REQUIRED") return this.saveRepairFinding(tx, actor, w, data, key, hash, performedAt, now);
      const checklist = parseInput(CreatePlanInput.shape.checklist, w.checklist), byKey = new Map(data.items.map(i => [i.key, i]));
      if (data.items.some(i => !checklist.some(c => c.key === i.key))) throw new AppError("Unknown checklist key.", 400, "VALIDATION_ERROR");
      for (const c of checklist) {
        const item = byKey.get(c.key);
        if (item?.completed && c.measurementRequired && item.measurement === undefined
          || data.outcome === "PASSED" && (c.required && !item?.completed
            || c.measurementRequired && (!item?.completed || item.measurement === undefined)))
          throw new AppError("Required checklist or measurement is incomplete.", 400, "VALIDATION_ERROR");
      }
      const sources = await tx.maintenanceResult.findMany({ where: { id: { in: data.resolutions.map(r => BigInt(r.sourceResultId)) }, workId: id },
        include: { resolutions: { where: { disposition: "RESOLVED" }, take: 1 } } });
      if (sources.length !== data.resolutions.length || sources.some(s => !["FOLLOW_UP", "REPAIR_REQUIRED"].includes(s.outcome) || s.resolutions.length))
        throw conflict("Resolution source is not an open obligation.", "RESULT_RESOLUTION_CONFLICT");
      const asset = await this.policy.asset(tx, w.assetId, await this.policy.scope(tx, actor, "maintenance.result.create"));
      if (data.updateAssetCondition) await this.policy.asset(tx, w.assetId, await this.policy.scope(tx, actor, "maintenance.condition.update"));
      const result = await tx.maintenanceResult.create({ data: { workId: id, resultCode: "MR-" + randomUUID(), performedBy: actor.id, performedAt,
        createdAt: now, content: data.content, items: data.items, checklistSnapshot: w.checklist as Prisma.InputJsonValue, outcome: data.outcome,
        conditionAfter: data.conditionAfter, conditionEvidence: data.conditionEvidence, outstanding: data.outstanding,
        defectDescription: data.defectDescription, requestKey: key, requestHash: hash } });
      for (const link of data.resolutions) await tx.maintenanceResultResolution.create({ data: { workId: id,
        sourceResultId: BigInt(link.sourceResultId), resolvingResultId: result.id, disposition: link.disposition, evidence: link.evidence,
        remaining: link.remaining, createdAt: now } });
      if (data.outcome === "PASSED" && await tx.maintenanceResult.count({ where: { workId: id, outcome: { in: ["FOLLOW_UP", "REPAIR_REQUIRED"] },
        resolutions: { none: { disposition: "RESOLVED" } } } })) throw conflict("Work still has unresolved obligations.", "UNRESOLVED_RESULTS");
      if (data.updateAssetCondition && asset.conditionStatus !== data.conditionAfter) {
        const changed = await tx.$executeRaw`UPDATE public.assets SET condition_status=${data.conditionAfter},updated_at=GREATEST(updated_at,clock_timestamp()) WHERE id=${w.assetId}`;
        if (changed !== 1) throw conflict("Asset condition update did not affect exactly one asset.", "ASSET_CONDITION_CONFLICT");
        await tx.assetHistory.create({ data: { assetId: w.assetId, changedBy: actor.id, eventType: "MAINTENANCE", fieldName: "condition_status",
          oldValue: asset.conditionStatus, newValue: data.conditionAfter, referenceType: "MAINTENANCE_RESULT", referenceId: result.id, createdAt: now } });
      }
      const updated = await this.repository.update(tx, w, data.outcome === "PASSED" ? "complete" : "touch", actor.id);
      if (data.outcome === "PASSED") {
        await this.writeAudit(tx, actor, updated, "COMPLETE_WORK", workDto(w));
        if (w.period) {
          if (await tx.$executeRaw`UPDATE public.maintenance_periods SET status='COMPLETED',completed_at=GREATEST(created_at,clock_timestamp()),
            updated_at=GREATEST(updated_at,clock_timestamp()) WHERE id=${w.period.id} AND status='OPEN'` !== 1) throw conflict();
          await this.audit.append(tx, { assetId: w.assetId, planId: w.period.planId, entityType: "PERIOD", entityId: w.period.id,
            action: "COMPLETE_PERIOD", actorId: actor.id, afterData: { resultId: result.id, workId: id, status: "COMPLETED" }, now });
        }
      }
      await this.audit.append(tx, { assetId: w.assetId, planId: w.period?.planId ?? null, entityType: "RESULT", entityId: result.id,
        action: "RECORD_RESULT", actorId: actor.id, afterData: { workId: id, outcome: data.outcome, resultId: result.id }, now });
      // Do not re-run transient IN_PROGRESS/OPEN gates after our own completion.
      await this.policy.asset(tx, w.assetId, await this.policy.scope(tx, actor, "maintenance.work.execute"));
      await this.policy.asset(tx, w.assetId, await this.policy.scope(tx, actor, "maintenance.result.create"));
      if (data.updateAssetCondition) await this.policy.asset(tx, w.assetId, await this.policy.scope(tx, actor, "maintenance.condition.update"));
      await this.repairClear(tx, w.assetId);
      await this.notifications.result(tx, updated, actor.id, result);
      return { data: await this.resultResponse(tx, await tx.maintenanceResult.findUniqueOrThrow({ where: { id: result.id }, include: resultInclude })), replayed: false };
    });
  }
  async listResults(actor: WorkActor, input: unknown) {
    const q = parseInput(schemas.ResultListQuery, input);
    return this.tx(true, async tx => {
      const access = await this.policy.visible(tx, actor), where: Prisma.MaintenanceResultWhereInput = {
        ...(q.workId ? { workId: BigInt(q.workId) } : {}), work: { AND: [access.work], ...(q.assetId ? { assetId: BigInt(q.assetId) } : {}) },
        performedAt: instantRange(q) };
      const total = await tx.maintenanceResult.count({ where });
      const rows = await tx.maintenanceResult.findMany({ where, orderBy: [{ performedAt: "desc" }, { id: "desc" }], take: q.limit, skip: offset(q), include: resultInclude });
      return { data: rows.map(resultDto), pagination: page(q, total) };
    });
  }
  async resultDetail(actor: WorkActor, id: bigint) {
    entityId(id);
    return this.tx(true, async tx => {
      const access = await this.policy.visible(tx, actor);
      const result = await tx.maintenanceResult.findFirst({
        where: { id, work: access.work },
        include: resultHistoryInclude,
      });
      if (!result) throw missingWork();
      return resultHistoryDto(result);
    });
  }
  async listResultHistory(actor: WorkActor, parent: { workId: bigint } | { assetId: bigint }, input: unknown) {
    const byWork = "workId" in parent;
    const q = byWork ? parseInput(schemas.WorkResultHistoryQuery, input) : parseInput(schemas.AssetResultHistoryQuery, input);
    const parentId = entityId(byWork ? parent.workId : parent.assetId);
    return this.tx(true, async tx => {
      const access = await this.policy.visible(tx, actor);
      let assetId = "assetId" in q && typeof q.assetId === "string" ? BigInt(q.assetId) : undefined;
      if (byWork) {
        const visible = await tx.maintenanceWork.findFirst({
          where: { id: parentId, AND: [access.work] }, select: { id: true },
        });
        if (!visible) throw missingWork();
      } else {
        await this.policy.asset(tx, parentId, await this.policy.scope(tx, actor, "maintenance.work.read"));
        assetId = parentId;
      }

      const { scope, metadata } = await this.profileFilters(tx, actor, q);
      const term = q.q ? searchTerm(q.q) : undefined;
      const where: Prisma.MaintenanceResultWhereInput = {
        ...(byWork ? { workId: parentId } : {}),
        outcome: q.outcome,
        work: {
          AND: [access.work],
          assetId,
          source: q.source,
          assignedTo: q.assignedTo ? BigInt(q.assignedTo) : undefined,
          asset: metadata,
        },
        performedAt: instantRange(q),
        ...(term ? { OR: [
          { resultCode: term },
          { work: { workCode: term } },
          { work: { asset: assetSearch(scope, term) } },
        ] } : {}),
      };
      const total = await tx.maintenanceResult.count({ where });
      const rows = await tx.maintenanceResult.findMany({
        where, orderBy: [{ performedAt: "desc" }, { id: "desc" }],
        take: q.limit, skip: offset(q), include: resultHistoryInclude,
      });
      return { data: rows.map(resultHistoryDto), pagination: page(q, total) };
    });
  }
}
