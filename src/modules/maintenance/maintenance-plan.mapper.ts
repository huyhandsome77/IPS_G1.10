import { Prisma, type MaintenancePlan, type MaintenancePlanRevision } from "@prisma/client";
import { AppError } from "../../lib/errors";
import { databaseUnavailableError } from "../../lib/prisma-errors";
import { businessDate, businessDateFromInstant } from "./maintenance.calendar";
import { ScheduleDomainError } from "./maintenance.errors";
import { prepareSchedule } from "./maintenance.revision";
import type { ScheduleContext, PlanLifecycle, PeriodLifecycle, WorkLifecycle, IntervalUnit } from "./maintenance.types";
import type { PlanRows } from "./maintenance-plan.types";

export function sqlDate(value: Date) {
  if (!(value instanceof Date) || !Number.isFinite(value.getTime()) || !value.toISOString().endsWith("T00:00:00.000Z"))
    throw new AppError("Invalid persisted Maintenance DATE.", 500, "INTERNAL_SERVER_ERROR");
  return businessDate(value.toISOString().slice(0, 10));
}
export function dateValue(value: string): Date { return new Date(businessDate(value) + "T00:00:00.000Z"); }
export function canonicalJson(value: unknown): Prisma.InputJsonValue {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value as Prisma.InputJsonValue;
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "number" && Number.isSafeInteger(value)) return value;
  if (Array.isArray(value)) return value.map(canonicalJson);
  if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonicalJson((value as Record<string, unknown>)[key])])) as Prisma.InputJsonObject;
  throw new AppError("Invalid Maintenance audit snapshot.", 500, "INTERNAL_SERVER_ERROR");
}
export const sameJson = (a: unknown, b: unknown): boolean => JSON.stringify(canonicalJson(a)) === JSON.stringify(canonicalJson(b));
export function planWriteView(plan: MaintenancePlan, revision: MaintenancePlanRevision) {
  return { id: plan.id.toString(), assetId: plan.assetId.toString(), planCode: plan.planCode, name: plan.name, status: plan.status,
    version: plan.lockVersion.toString(), revisionNo: revision.revisionNo, anchorDate: sqlDate(revision.anchorDate),
    intervalValue: revision.intervalValue, intervalUnit: revision.intervalUnit, checklist: revision.checklist,
    createdBy: plan.createdBy.toString(), updatedBy: plan.updatedBy.toString(), createdAt: plan.createdAt.toISOString(), updatedAt: plan.updatedAt.toISOString() };
}
export function scheduleContext(rows: PlanRows, assetEligible: boolean): ScheduleContext {
  const { plan, revisions, periods, works, pauses } = rows;
  const context: ScheduleContext = { planId: plan.id, lifecycle: plan.status as PlanLifecycle, endedOn: plan.endedAt ? businessDateFromInstant(plan.endedAt.toISOString()) : null,
    metadataComplete: true, assetEligible, revisions: revisions.map(r => ({ id: r.id, planId: r.planId, revisionNo: r.revisionNo,
      anchorDate: sqlDate(r.anchorDate), interval: { unit: r.intervalUnit as IntervalUnit, value: r.intervalValue }, effectiveFrom: sqlDate(r.effectiveFrom),
      effectiveSequenceNo: BigInt(r.effectiveSequenceNo), firstOccurrenceIndex: BigInt(r.firstOccurrenceIndex) })),
    periods: periods.map(p => ({ id: p.id, planId: p.planId, revisionId: p.revisionId, sequenceNo: BigInt(p.sequenceNo),
      occurrenceIndex: BigInt(p.occurrenceIndex), dueDate: sqlDate(p.dueDate), status: p.status as PeriodLifecycle,
      works: works.filter(w => w.periodId === p.id).map(w => ({ id: w.id, status: w.status as WorkLifecycle, dueDate: sqlDate(w.dueDate) })) })),
    pauses: pauses.map(p => ({ from: businessDateFromInstant(p.pausedAt.toISOString()), through: p.resumedAt ? businessDateFromInstant(p.resumedAt.toISOString()) : null })) };
  prepareSchedule(context);
  return context;
}

export function maintenanceFailure(error: unknown): never {
  if (error instanceof AppError) throw error;
  if (error instanceof ScheduleDomainError) {
    const invalid = ["REVISION_CONFLICT", "INCONSISTENT_CONTEXT", "INCOMPLETE_CONTEXT"].includes(error.code);
    throw new AppError("Maintenance schedule cannot satisfy this request.", invalid ? 409 : 400, invalid ? "INVALID_STATE" : "VALIDATION_ERROR");
  }
  const unavailable = databaseUnavailableError(error); if (unavailable) throw unavailable;
  // Translate only this exact partial unique index, not unrelated code/PK/FK errors.
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2010" && String(error.meta?.code) === "23505"
    && String(error.meta?.message).includes('"maintenance_one_open_plan"'))
    throw new AppError("An active Maintenance plan already exists.", 409, "ACTIVE_PLAN_EXISTS");
  const safe = new AppError("Maintenance storage operation failed.", 500, "INTERNAL_SERVER_ERROR");
  Object.defineProperty(safe, "cause", { value: error, enumerable: false }); throw safe;
}
