// Internal transaction primitive. No HTTP/CLI, transaction creation or clock.
import { AppError } from "../../lib/errors";
import { businessDate, businessDateFromInstant, dayDifference, MAX_COORDINATE, occurrenceDate } from "./maintenance.calendar";
import { ScheduleDomainError } from "./maintenance.errors";
import { generationEligibility } from "./maintenance.schedule";
import { ownerOf, occurrenceForGlobal, prepareSchedule } from "./maintenance.revision";
import { MaintenancePlanRepository, assertMaintenanceTransaction } from "./maintenance-plan.repository";
import { MaintenanceAuditRepository } from "./maintenance-audit.repository";
import { sameJson, scheduleContext } from "./maintenance-plan.mapper";
import { deriveVerifiedRange, classifyVirtualSkipRange, validateSkipRangeProof } from "./maintenance.range";
import { lifecycleIncomplete, type LifecycleLimits } from "./maintenance-lifecycle.types";
import type { BusinessDate, Occurrence } from "./maintenance.types";
import { cursorCoordinate, entityId, intCoordinate, type Actor, type MaintenanceTx, type PlanRows } from "./maintenance-plan.types";

export class MaintenanceGenerationService {
  constructor(private readonly repository: MaintenancePlanRepository, private readonly audit: MaintenanceAuditRepository) {}
  async run(tx: MaintenanceTx, lockedRows: PlanRows, assetEligible: boolean, now: Date, horizon: BusinessDate,
    options: { catchUp: boolean; maxSlots: number; initiator: Actor | null }) {
    assertMaintenanceTransaction(tx); businessDate(horizon);
    await this.repository.assertRuntime(tx);
    const today = businessDateFromInstant(now.toISOString());
    if (typeof options?.catchUp !== "boolean" || !Number.isInteger(options.maxSlots) || options.maxSlots < 1 || options.maxSlots > 100
      || dayDifference(today, horizon) < 0 || dayDifference(today, horizon) > 7)
      throw new AppError("Invalid Maintenance generation horizon/budget.", 400, "VALIDATION_ERROR");
    if (options.initiator !== null) entityId(options.initiator.id);
    scheduleContext(lockedRows, assetEligible); // Explicit complete-context precondition.
    // The trusted caller already holds asset -> plan. Reacquire the same plan
    // lock and reload persisted context so repeated calls never reuse stale rows.
    await this.repository.lockPlan(tx, lockedRows.plan.id);
    const plan = await this.repository.readPlan(tx, lockedRows.plan.id);
    const rows = (await this.repository.loadComplete(tx, [plan])).get(plan.id)!;
    const context = scheduleContext(rows, assetEligible), prepared = prepareSchedule(context);
    if (plan.status !== "ACTIVE" || !assetEligible) throw new AppError("Maintenance generation is not allowed.", 409, "INVALID_STATE");
    let cursor = BigInt(plan.generationCursorSequenceNo), processed = 0, insertedPeriods = 0, insertedWorks = 0, complete = false;
    const coordinate = (sequenceNo: bigint): Occurrence | null => {
      if (sequenceNo > MAX_COORDINATE) return null;
      const r = ownerOf(prepared, sequenceNo), k = occurrenceForGlobal(r, prepared.inherited.get(r.id)!, sequenceNo);
      if (k === null) return null;
      const p = prepared.periods.get(sequenceNo);
      return { planId: plan.id, revisionId: r.id, revisionNo: r.revisionNo, sequenceNo, occurrenceIndex: k,
        dueDate: occurrenceDate(r.anchorDate, r.interval, k), periodId: p?.id ?? null, status: p?.status ?? "OPEN", works: p?.works ?? [] };
    };
    while (processed < options.maxSlots) {
      const next = cursor + BigInt(1);
      if (next > MAX_COORDINATE) { complete = true; break; }
      const persisted = rows.periods.find(p => BigInt(p.sequenceNo) === next);
      // These slots are already classified non-applicable, even if their old due
      // differs from the current calendar. Never allocate them to a new period.
      if (persisted?.status === "NOT_APPLICABLE") { cursor = next; processed++; continue; }
      let item: Occurrence | null;
      try { item = coordinate(next); }
      catch (e) { if (e instanceof ScheduleDomainError && e.code === "CALENDAR_EXHAUSTED") { complete = true; break; } throw e; }
      if (!item) { cursor = next; processed++; continue; }
      if (item.dueDate > horizon) { complete = true; break; }
      const decision = generationEligibility(context, item, today, options.catchUp);
      if (!decision.eligible && decision.reason === "CATCH_UP_REQUIRED") break;
      if (persisted && decision.reason === "PAUSE_SKIPPED") throw new AppError("Inconsistent materialized pause history.", 409, "INVALID_STATE");
      if (decision.eligible) {
        const counts = { insertedPeriods, insertedWorks };
        await this.persistEligible(tx, rows, item, now, counts);
        ({ insertedPeriods, insertedWorks } = counts);
      }
      cursor = next; processed++;
    }
    if (!complete) {
      try {
        const nextSequence = cursor + BigInt(1);
        const tombstone = rows.periods.some(p => BigInt(p.sequenceNo) === nextSequence && p.status === "NOT_APPLICABLE");
        const next = coordinate(nextSequence);
        complete = nextSequence > MAX_COORDINATE || !tombstone && next !== null && next.dueDate > horizon;
      }
      catch (e) { if (e instanceof ScheduleDomainError && e.code === "CALENDAR_EXHAUSTED") complete = true; else throw e; }
    }
    if (cursor !== BigInt(plan.generationCursorSequenceNo)) {
      await this.repository.advanceCursor(tx, plan, cursorCoordinate(cursor));
      await this.audit.append(tx, { assetId: plan.assetId, planId: plan.id, entityType: "PLAN", entityId: plan.id,
        action: "ADVANCE_CURSOR", actorId: null, beforeData: { cursor: plan.generationCursorSequenceNo }, afterData: { cursor }, now });
    }
    return { processed, insertedPeriods, insertedWorks, cursor, complete };
  }
  private async persistEligible(tx: MaintenanceTx, rows: PlanRows, item: Occurrence, now: Date,
    counts: { insertedPeriods: number; insertedWorks: number }) {
    const plan = rows.plan, persisted = rows.periods.find(p => BigInt(p.sequenceNo) === item.sequenceNo);
    if (rows.revisions.length + rows.periods.length + rows.pauses.length + rows.works.length
      + counts.insertedPeriods + counts.insertedWorks + (persisted ? 1 : 2) > 5000)
      throw new AppError("Maintenance metadata budget exceeded.", 400, "VALIDATION_ERROR");
    const revision = rows.revisions.find(r => r.id === item.revisionId)!;
    if (persisted && !sameJson(persisted.checklist, revision.checklist)) throw new AppError("Inconsistent Maintenance snapshot.", 409, "INVALID_STATE");
    const period = persisted ?? await this.repository.insertPeriod(tx, { planId: plan.id, assetId: plan.assetId, revisionId: revision.id,
      sequenceNo: intCoordinate(item.sequenceNo), occurrenceIndex: intCoordinate(item.occurrenceIndex), dueDate: item.dueDate, checklist: revision.checklist, now });
    if (!persisted) {
      counts.insertedPeriods++;
      await this.audit.append(tx, { assetId: plan.assetId, planId: plan.id, entityType: "PERIOD", entityId: period.id,
        action: "MATERIALIZE_PERIOD", actorId: null, afterData: { sequenceNo: period.sequenceNo, revisionId: period.revisionId,
          occurrenceIndex: period.occurrenceIndex, dueDate: item.dueDate, checklist: period.checklist }, now });
    }
    const work = await this.repository.insertWork(tx, period, now); counts.insertedWorks++;
    await this.audit.append(tx, { assetId: plan.assetId, planId: plan.id, entityType: "WORK", entityId: work.id,
      action: "GENERATE_WORK", actorId: null, afterData: { periodId: period.id, dueDate: item.dueDate, checklist: period.checklist, status: work.status }, now });
  }
  // Internal caller must hold asset -> plan locks. Unlike run(maxSlots<=100),
  // this atomic entry scans Q7 obligations, including ones behind the live cursor.
  // It preflights a finite write set and uses proven arithmetic ONLY for virtual
  // pause gaps; materialized exceptions/cancelled history are never jumped over.
  async runSynchronous(tx: MaintenanceTx, planId: bigint, now: Date, horizon: BusinessDate, limits: LifecycleLimits) {
    assertMaintenanceTransaction(tx); await this.repository.assertRuntime(tx);
    const started = performance.now(), today = businessDateFromInstant(now.toISOString());
    businessDate(horizon);
    if (dayDifference(today, horizon) < 0 || dayDifference(today, horizon) > 7) throw lifecycleIncomplete();
    await this.repository.lockPlan(tx, planId);
    const plan = await this.repository.readPlan(tx, planId);
    if (plan.status !== "ACTIVE") throw lifecycleIncomplete();
    const rows = (await this.repository.loadComplete(tx, [plan])).get(planId)!;
    const context = scheduleContext(rows, true), prepared = prepareSchedule(context);
    const current = rows.revisions.reduce((a, b) => a.revisionNo > b.revisionNo ? a : b);
    const range = deriveVerifiedRange(context, { planId, revisionId: current.id, revisionNo: current.revisionNo,
      baseLockVersion: plan.lockVersion, originalCursor: BigInt(plan.generationCursorSequenceNo), pauseId: null, operationId: null },
      { first: BigInt(1), last: MAX_COORDINATE, asOfDate: today, horizon });
    if (range.state !== "VERIFIED") throw lifecycleIncomplete();
    const pending: Occurrence[] = [];
    let cursor = BigInt(0), steps = 0, skipped = BigInt(0), complete = false, auditBytes = 0;
    while (steps < limits.maxSteps) {
      if (performance.now() - started > limits.maxDurationMs) throw lifecycleIncomplete();
      const next = cursor + BigInt(1); steps++;
      if (next > MAX_COORDINATE) { complete = true; break; }
      const p = prepared.periods.get(next);
      if (p?.status === "NOT_APPLICABLE") { cursor = next; continue; }
      const proof = classifyVirtualSkipRange(range.context, next);
      if (proof) { const gap = validateSkipRangeProof(range.context, proof); skipped += gap.last - next + BigInt(1); cursor = gap.last; continue; }
      const r = ownerOf(prepared, next), k = occurrenceForGlobal(r, prepared.inherited.get(r.id)!, next);
      if (k === null) throw lifecycleIncomplete();
      let due: BusinessDate;
      try { due = p?.dueDate ?? occurrenceDate(r.anchorDate, r.interval, k); }
      catch (error) { if (error instanceof ScheduleDomainError && error.code === "CALENDAR_EXHAUSTED") { complete = true; break; } throw error; }
      if (due > horizon) { complete = true; break; }
      const item: Occurrence = { planId, revisionId: p?.revisionId ?? r.id, revisionNo: r.revisionNo,
        sequenceNo: next, occurrenceIndex: p?.occurrenceIndex ?? k, dueDate: due, periodId: p?.id ?? null,
        status: p?.status ?? "OPEN", works: p?.works ?? [] };
      const decision = generationEligibility(context, item, today, true);
      if (p && decision.reason === "PAUSE_SKIPPED") throw lifecycleIncomplete();
      if (decision.eligible) {
        pending.push(item);
        const revision = rows.revisions.find(v => v.id === item.revisionId)!;
        if (!revision) throw lifecycleIncomplete();
        auditBytes += 2 * Buffer.byteLength(JSON.stringify(revision.checklist), "utf8") + 2048;
        if (pending.length > limits.maxPairs || auditBytes > limits.maxAuditBytes) throw lifecycleIncomplete();
      }
      cursor = next;
    }
    if (!complete) throw lifecycleIncomplete();
    const newPeriods = pending.filter(item => item.periodId === null).length;
    if (rows.revisions.length + rows.periods.length + rows.pauses.length + rows.works.length
      + newPeriods + pending.length > 5000) throw lifecycleIncomplete();
    const counts = { insertedPeriods: 0, insertedWorks: 0 };
    for (const item of pending) {
      if (performance.now() - started > limits.maxDurationMs) throw lifecycleIncomplete();
      await this.persistEligible(tx, rows, item, now, counts);
    }
    const liveCursor = cursor > BigInt(plan.generationCursorSequenceNo) ? cursor : BigInt(plan.generationCursorSequenceNo);
    if (liveCursor !== BigInt(plan.generationCursorSequenceNo)) {
      await this.repository.advanceCursor(tx, plan, cursorCoordinate(liveCursor));
      await this.audit.append(tx, { assetId: plan.assetId, planId, entityType: "PLAN", entityId: planId, action: "ADVANCE_CURSOR",
        actorId: null, beforeData: { cursor: plan.generationCursorSequenceNo }, afterData: { cursor: liveCursor }, now });
    }
    return { ...counts, estimatedAuditBytes: auditBytes, processed: steps, virtualSkipped: skipped.toString(), cursor: liveCursor.toString(), complete: true as const };
  }

}
