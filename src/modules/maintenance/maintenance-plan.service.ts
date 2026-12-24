import { Prisma, type PrismaClient, type MaintenancePlan } from "@prisma/client";
import { AppError, ConflictError, NotFoundError } from "../../lib/errors";
import { addDays, businessDate, businessDateFromInstant, MAX_DATE } from "./maintenance.calendar";
import { nextApplicableOccurrence, proposeRevision, validateFirstOccurrence, dueStatus } from "./maintenance.schedule";
import { MaintenancePlanRepository } from "./maintenance-plan.repository";
import { MaintenanceAuditRepository } from "./maintenance-audit.repository";
import { MaintenanceGenerationService } from "./maintenance-generation.service";
import { MaintenanceAuthorization } from "./maintenance-authorization";
import { sameJson, sqlDate, scheduleContext, maintenanceFailure, planWriteView } from "./maintenance-plan.mapper";
import { CreatePlanInput, UpdatePlanInput, ListPlanInput, DetailPlanInput, parseInput, entityId, intCoordinate,
  type MaintenanceTx, type Actor } from "./maintenance-plan.types";

const missing = () => new NotFoundError("Maintenance resource not found.", "MAINTENANCE_NOT_FOUND");
export class MaintenancePlanService {
  private readonly generation: MaintenanceGenerationService;
  constructor(private readonly db: PrismaClient, private readonly repository = new MaintenancePlanRepository(),
    private readonly authorization = new MaintenanceAuthorization(undefined, repository), private readonly audit = new MaintenanceAuditRepository()) {
    this.generation = new MaintenanceGenerationService(repository, audit);
  }
  private async transaction<T>(read: boolean, action: (tx: MaintenanceTx) => Promise<T>): Promise<T> {
    try {
      return await this.db.$transaction(async tx => { await this.repository.assertRuntime(tx); return action(tx); },
        { isolationLevel: read ? Prisma.TransactionIsolationLevel.RepeatableRead : Prisma.TransactionIsolationLevel.ReadCommitted,
          maxWait: 15000, timeout: 30000 });
    } catch (error) { maintenanceFailure(error); }
  }
  private async views(tx: MaintenanceTx, plans: MaintenancePlan[], actor: Actor, includeAsset: boolean) {
    const rows = await this.repository.loadComplete(tx, plans);
    const assets = await this.repository.assetEligibility(tx, plans.map(p => p.assetId));
    const readable = await this.authorization.readableAssets(tx, actor, plans.map(p => p.assetId), includeAsset);
    const today = businessDateFromInstant((await this.repository.now(tx)).toISOString());
    let examined = 0;
    return plans.map(plan => {
      const records = rows.get(plan.id)!, asset = assets.find(a => a.id === plan.assetId)!;
      const context = scheduleContext(records, asset.deletedAt === null && asset.lifecycleStatus !== "RETIRED");
      const current = records.revisions.reduce((a, b) => a.revisionNo > b.revisionNo ? a : b);
      const first = context.revisions.map(r => r.effectiveFrom).sort()[0];
      const next = nextApplicableOccurrence(context, first, false, MAX_DATE, Math.max(1, 50000 - examined)); examined += next.examined;
      const future = nextApplicableOccurrence(context, today, true, MAX_DATE, Math.max(1, 50000 - examined)); examined += future.examined;
      if (!next.complete || !future.complete || examined > 50000) throw new AppError("Maintenance projection budget exceeded.", 400, "VALIDATION_ERROR");
      return { id: plan.id.toString(), assetId: plan.assetId.toString(), planCode: plan.planCode, name: plan.name, status: plan.status,
        version: plan.lockVersion.toString(), revisionNo: current.revisionNo, anchorDate: sqlDate(current.anchorDate), intervalValue: current.intervalValue,
        intervalUnit: current.intervalUnit, checklist: current.checklist, nextDueDate: next.occurrence?.dueDate ?? null,
        dueStatus: next.occurrence ? dueStatus(next.occurrence.status, next.occurrence.dueDate, today) : null,
        nextFutureDueDate: future.occurrence?.dueDate ?? null, hasOutstandingObligations: Boolean(next.occurrence && next.occurrence.dueDate <= today),
        createdBy: plan.createdBy.toString(), updatedBy: plan.updatedBy.toString(), createdAt: plan.createdAt.toISOString(), updatedAt: plan.updatedAt.toISOString(),
        endedAt: plan.endedAt?.toISOString() ?? null, endReason: plan.endReason, asset: readable.get(plan.assetId.toString()) ?? null };
    });
  }
  async createPlan(actor: Actor, input: unknown) {
    const data = parseInput(CreatePlanInput, input);
    return this.transaction(false, async tx => {
      await this.authorization.authorize(tx, actor, "maintenance.plan.manage");
      const assetId = BigInt(data.assetId);
      await this.repository.lockAsset(tx, assetId);
      const scope = await this.authorization.authorize(tx, actor, "maintenance.plan.manage");
      const asset = await this.authorization.assertAsset(tx, assetId, scope);
      if (asset.lifecycleStatus === "RETIRED") throw new ConflictError("Retired asset cannot have a new Maintenance plan.", "INVALID_STATE");
      if (await this.repository.open(tx, assetId)) throw new ConflictError("An active Maintenance plan already exists.", "ACTIVE_PLAN_EXISTS");
      const now = await this.repository.now(tx), today = businessDateFromInstant(now.toISOString());
      if (!validateFirstOccurrence(businessDate(data.anchorDate), { unit: data.intervalUnit, value: data.intervalValue }, today).valid)
        throw new AppError("First Maintenance due date is already past.", 400, "VALIDATION_ERROR");
      const plan = await this.repository.insertPlan(tx, assetId, data.name, actor.id, now);
      const revision = await this.repository.insertRevision(tx, { planId: plan.id, revisionNo: 1, effectiveSequenceNo: 1, firstOccurrenceIndex: 1,
        anchorDate: businessDate(data.anchorDate), intervalValue: data.intervalValue, intervalUnit: data.intervalUnit,
        effectiveFrom: businessDate(data.anchorDate), checklist: data.checklist, reason: "Initial plan", actorId: actor.id, now });
      await this.audit.append(tx, { assetId, planId: plan.id, entityType: "PLAN", entityId: plan.id, action: "CREATE_PLAN", actorId: actor.id,
        afterData: { name: data.name, status: plan.status, revisionId: revision.id, version: plan.lockVersion }, now });
      await this.audit.append(tx, { assetId, planId: plan.id, entityType: "REVISION", entityId: revision.id, action: "CREATE_REVISION", actorId: actor.id,
        afterData: { anchorDate: data.anchorDate, intervalValue: data.intervalValue, intervalUnit: data.intervalUnit, checklist: data.checklist,
          revisionNo: 1, effectiveSequenceNo: 1, firstOccurrenceIndex: 1 }, now });
      await this.repository.lockPlan(tx, plan.id);
      const rows = (await this.repository.loadComplete(tx, [plan])).get(plan.id)!;
      const horizon = today > "9999-12-24" ? MAX_DATE : addDays(today, 7);
      const generated = await this.generation.run(tx, rows, true, now, horizon, { catchUp: false, maxSlots: 100, initiator: actor });
      // Q6 and minimum DAY/1 imply at most 8 immediate create occurrences D..D+7.
      if (!generated.complete) throw new ConflictError("Immediate Maintenance generation is incomplete.", "INVALID_STATE");
      // Write response does not imply maintenance.read or asset.read.
      return planWriteView(plan, revision);
    });
  }
  async listPlans(actor: Actor, input: unknown = {}) {
    const q = parseInput(ListPlanInput, input);
    return this.transaction(true, async tx => {
      const scope = await this.authorization.authorize(tx, actor, "maintenance.read");
      const [total, plans] = await this.repository.list(tx, scope, q);
      return { data: await this.views(tx, plans, actor, q.include === "asset"), pagination: { page: q.page, limit: q.limit, total, totalPages: Math.ceil(total / q.limit) } };
    });
  }
  async getPlanDetail(actor: Actor, planId: bigint, input: unknown = {}) {
    entityId(planId); const q = parseInput(DetailPlanInput, input);
    return this.transaction(true, async tx => {
      const scope = await this.authorization.authorize(tx, actor, "maintenance.read");
      const plan = await this.repository.find(tx, planId, scope); if (!plan) throw missing();
      const [data] = await this.views(tx, [plan], actor, q.include === "asset");
      const [revisions, revisionTotal, pauses, pauseTotal, audits, auditTotal] = await this.repository.histories(tx, planId, q);
      return { ...data, revisions: { data: revisions.map(r => ({ id: r.id.toString(), revisionNo: r.revisionNo, anchorDate: sqlDate(r.anchorDate),
        intervalUnit: r.intervalUnit, intervalValue: r.intervalValue, effectiveFrom: sqlDate(r.effectiveFrom), effectiveSequenceNo: r.effectiveSequenceNo,
        firstOccurrenceIndex: r.firstOccurrenceIndex, checklist: r.checklist, reason: r.reason, createdBy: r.createdBy.toString(), createdAt: r.createdAt.toISOString() })),
        page: q.revisionPage, limit: q.revisionLimit, total: revisionTotal },
        pauses: { data: pauses.map(p => ({ id: p.id.toString(), pausedAt: p.pausedAt.toISOString(), pausedBy: p.pausedBy.toString(), reason: p.reason,
          resumedAt: p.resumedAt?.toISOString() ?? null, resumedBy: p.resumedBy?.toString() ?? null })), page: q.pausePage, limit: q.pauseLimit, total: pauseTotal },
        audit: { data: audits.map(a => ({ id: a.id.toString(), entityType: a.entityType, entityId: a.entityId.toString(), action: a.action,
          actorId: a.actorId?.toString() ?? null, beforeData: a.beforeData, afterData: a.afterData, reason: a.reason, createdAt: a.createdAt.toISOString() })),
          page: q.auditPage, limit: q.auditLimit, total: auditTotal } };
    });
  }
  async updatePlan(actor: Actor, planId: bigint, input: unknown) {
    entityId(planId); const data = parseInput(UpdatePlanInput, input);
    return this.transaction(false, async tx => {
      const firstScope = await this.authorization.authorize(tx, actor, "maintenance.plan.manage");
      const located = await this.repository.find(tx, planId, firstScope); if (!located) throw missing();
      await this.repository.lockAsset(tx, located.assetId); await this.repository.lockPlan(tx, planId);
      const scope = await this.authorization.authorize(tx, actor, "maintenance.plan.manage");
      const plan = await this.repository.find(tx, planId, scope); if (!plan) throw missing();
      const asset = await this.authorization.assertAsset(tx, plan.assetId, scope);
      if (plan.status !== "ACTIVE" || asset.lifecycleStatus === "RETIRED") throw new ConflictError("Maintenance plan cannot be edited.", "INVALID_STATE");
      const current = await this.repository.currentRevision(tx, planId);
      if (plan.lockVersion !== BigInt(data.expectedVersion) || current.revisionNo !== data.expectedRevisionNo)
        throw new ConflictError("Maintenance version/revision changed.", "REVISION_CONFLICT");
      const now = await this.repository.now(tx), today = businessDateFromInstant(now.toISOString());
      const changedName = data.name !== undefined && data.name !== plan.name;
      const calendar = { anchorDate: businessDate(data.anchorDate ?? sqlDate(current.anchorDate)), intervalValue: data.intervalValue ?? current.intervalValue,
        intervalUnit: data.intervalUnit ?? current.intervalUnit, checklist: data.checklist ?? current.checklist };
      const changedSchedule = calendar.anchorDate !== sqlDate(current.anchorDate) || calendar.intervalValue !== current.intervalValue
        || calendar.intervalUnit !== current.intervalUnit || !sameJson(calendar.checklist, current.checklist);
      if (!changedName && !changedSchedule) return planWriteView(plan, current);
      let cursor = plan.generationCursorSequenceNo, revisionNo = current.revisionNo, persistedRevision = current;
      if (changedSchedule) {
        const rows = (await this.repository.loadComplete(tx, [plan])).get(plan.id)!;
        const id = await this.repository.reserveRevisionIdentity(tx);
        const proposal = proposeRevision(scheduleContext(rows, true), today, { id, anchorDate: calendar.anchorDate,
          interval: { unit: calendar.intervalUnit as "DAY" | "WEEK" | "MONTH" | "YEAR", value: calendar.intervalValue } });
        const r = proposal.revision;
        const revision = await this.repository.insertRevision(tx, { id, planId, revisionNo: r.revisionNo, effectiveSequenceNo: intCoordinate(r.effectiveSequenceNo),
          firstOccurrenceIndex: intCoordinate(r.firstOccurrenceIndex), anchorDate: r.anchorDate, intervalValue: r.interval.value, intervalUnit: r.interval.unit,
          effectiveFrom: r.effectiveFrom, checklist: calendar.checklist, reason: data.reason, actorId: actor.id, now });
        if (proposal.snapshotRevisionId !== revision.id) throw new ConflictError("Maintenance snapshot identity differs.", "INVALID_STATE");
        revisionNo = revision.revisionNo;
        persistedRevision = revision;
        await this.audit.append(tx, { assetId: plan.assetId, planId, entityType: "REVISION", entityId: revision.id, action: "CREATE_REVISION", actorId: actor.id,
          afterData: { ...calendar, revisionNo, effectiveSequenceNo: r.effectiveSequenceNo, firstOccurrenceIndex: r.firstOccurrenceIndex }, reason: data.reason, now });
        for (const id of proposal.updateOrder) {
          const before = rows.periods.find(p => p.id === id)!, target = proposal.remappedPeriods.find(p => p.id === id)!;
          if (await this.repository.remapPeriod(tx, id, revision, intCoordinate(target.occurrenceIndex), target.dueDate, now) !== 1)
            throw new ConflictError("Maintenance period changed.", "INVALID_STATE");
          await this.audit.append(tx, { assetId: plan.assetId, planId, entityType: "PERIOD", entityId: id, action: "RESCHEDULE_PERIOD", actorId: actor.id,
            beforeData: { revisionId: before.revisionId, occurrenceIndex: before.occurrenceIndex, dueDate: sqlDate(before.dueDate), checklist: before.checklist },
            afterData: { revisionId: revision.id, occurrenceIndex: target.occurrenceIndex, dueDate: target.dueDate, checklist: calendar.checklist }, reason: data.reason, now });
          for (const work of rows.works.filter(w => w.periodId === id && ["UNASSIGNED", "ASSIGNED"].includes(w.status))) {
            if (sqlDate(work.dueDate) === target.dueDate && sameJson(work.checklist, calendar.checklist)) continue;
            if (await this.repository.remapWork(tx, work.id, target.dueDate, revision.checklist, now) !== 1)
              throw new ConflictError("Maintenance work changed.", "INVALID_STATE");
            await this.audit.append(tx, { assetId: plan.assetId, planId, entityType: "WORK", entityId: work.id, action: "RESCHEDULE_WORK", actorId: actor.id,
              beforeData: { dueDate: sqlDate(work.dueDate), checklist: work.checklist }, afterData: { dueDate: target.dueDate, checklist: calendar.checklist }, reason: data.reason, now });
          }
        }
        cursor = Math.min(cursor, intCoordinate(r.effectiveSequenceNo) - 1);
        await this.audit.append(tx, { assetId: plan.assetId, planId, entityType: "PLAN", entityId: planId, action: "CHANGE_SCHEDULE", actorId: actor.id,
          beforeData: { revisionId: current.id, cursor: plan.generationCursorSequenceNo }, afterData: { revisionId: revision.id, cursor }, reason: data.reason, now });
      }
      if (changedName) await this.audit.append(tx, { assetId: plan.assetId, planId, entityType: "PLAN", entityId: planId, action: "RENAME_PLAN", actorId: actor.id,
        beforeData: { name: plan.name }, afterData: { name: data.name! }, reason: data.reason, now });
      const updated = await this.repository.applyUpdate(tx, plan, data.name ?? plan.name, cursor, actor.id);
      return planWriteView(updated, persistedRevision);
    });
  }
}
