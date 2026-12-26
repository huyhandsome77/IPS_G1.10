import { addDays, businessDate, coordinate, dayDifference, dateFromDay, dayNumber, firstOccurrenceAfter,
  firstOccurrenceOnOrAfter, MAX_DATE, maxOccurrence, occurrenceDate } from "./maintenance.calendar";
import { ScheduleDomainError, scheduleError } from "./maintenance.errors";
import { globalForOccurrence, occurrenceForGlobal, ownerOf, prepareSchedule } from "./maintenance.revision";
import type { PreparedSchedule } from "./maintenance.revision";
import type { BusinessDate, DueStatus, MaterializedPeriod, Occurrence, PauseRange, PeriodLifecycle,
  ProjectionBudget, ProjectionContinuation, ProjectionCoordinate, ProjectionResult, ProjectionWindow,
  ScheduleContext, ScheduleRevision, MaintenanceInterval } from "./maintenance.types";

export function dueStatus(status: PeriodLifecycle, due: BusinessDate, today: BusinessDate): DueStatus {
  businessDate(due); businessDate(today);
  if (status === "COMPLETED" || status === "NOT_APPLICABLE") return status;
  if (status !== "OPEN") scheduleError("INCONSISTENT_CONTEXT", "Unknown period lifecycle.");
  const remaining = dayDifference(today, due);
  return remaining > 7 ? "NOT_DUE" : remaining > 0 ? "UPCOMING" : remaining === 0 ? "DUE" : "OVERDUE";
}

// Q3 takes precedence: due on/before the pause business date is already an
// obligation. The inclusive pause interval applies only to eligible future due.
export function pauseDisposition(due: BusinessDate, status: PeriodLifecycle, pause: PauseRange) {
  businessDate(due); businessDate(pause.from);
  if (pause.through !== null) { businessDate(pause.through); if (pause.through < pause.from) scheduleError("INCONSISTENT_CONTEXT", "Reversed pause range."); }
  if (status === "NOT_APPLICABLE") return "TOMBSTONE" as const;
  if (status === "COMPLETED") return "COMPLETED" as const;
  if (status !== "OPEN") scheduleError("INCONSISTENT_CONTEXT", "Unknown period lifecycle.");
  if (due <= pause.from) return "PRESERVE_OBLIGATION" as const;
  return pause.through === null || due <= pause.through ? "SKIP_FUTURE" as const : "OUTSIDE_PAUSE" as const;
}
const skippedThrough = (context: ScheduleContext, due: BusinessDate): BusinessDate | null => {
  let through: BusinessDate | null = null;
  for (const p of context.pauses) if (pauseDisposition(due, "OPEN", p) === "SKIP_FUTURE") {
    const end = p.through ?? context.endedOn ?? MAX_DATE;
    if (through === null || end > through) through = end;
  }
  return through;
};
const compare = (a: ProjectionCoordinate, b: ProjectionCoordinate): number => a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1
  : a.sequenceNo < b.sequenceNo ? -1 : a.sequenceNo > b.sequenceNo ? 1 : 0;

function asOccurrence(p: MaterializedPeriod, schedule: PreparedSchedule): Occurrence {
  const revision = schedule.revisions.find(r => r.id === p.revisionId)!;
  return { planId: p.planId, revisionId: p.revisionId, revisionNo: revision.revisionNo, sequenceNo: p.sequenceNo,
    occurrenceIndex: p.occurrenceIndex, dueDate: p.dueDate, periodId: p.id, status: p.status, works: p.works };
}

// A merge of bounded metadata and one arithmetic-search cursor per segment.
// Closed/open pause ranges jump by binary search, never one day from anchor.
function occurrenceStream(schedule: PreparedSchedule, window: ProjectionWindow, after?: ProjectionCoordinate) {
  const context = schedule.context;
  const lower = after && after.dueDate > window.from ? after.dueDate : window.from;
  function* virtual(segment: PreparedSchedule["segments"][number]): Generator<Occurrence> {
    const r = segment.revision, inherited = schedule.inherited.get(r.id)!;
    const first = firstOccurrenceOnOrAfter(r.anchorDate, r.interval, lower > r.effectiveFrom ? lower : r.effectiveFrom);
    if (!first) return;
    let k = first.occurrenceIndex > r.firstOccurrenceIndex ? first.occurrenceIndex : r.firstOccurrenceIndex;
    const max = maxOccurrence(r.anchorDate, r.interval);
    while (k <= max) {
      let sequenceNo: bigint;
      try { sequenceNo = globalForOccurrence(r, inherited, k); }
      catch (e) { if (e instanceof ScheduleDomainError && e.code === "INDEX_OUT_OF_RANGE") return; throw e; }
      if (sequenceNo > segment.through) return;
      const dueDate = occurrenceDate(r.anchorDate, r.interval, k);
      if (dueDate > window.through || context.endedOn !== null && dueDate > context.endedOn) return;
      if (schedule.periods.has(sequenceNo)) { k++; continue; }
      const end = skippedThrough(context, dueDate);
      if (end !== null) {
        const next = firstOccurrenceAfter(r.anchorDate, r.interval, end); if (!next) return;
        k = next.occurrenceIndex; continue;
      }
      const item: Occurrence = { planId: context.planId, revisionId: r.id, revisionNo: r.revisionNo,
        sequenceNo, occurrenceIndex: k, dueDate, periodId: null, status: "OPEN", works: [] };
      if (!after || compare(item, after) > 0) yield item;
      k++;
    }
  }
  const sources = schedule.segments.map(virtual);
  const stored = [...schedule.periods.values()].filter(p => p.dueDate >= lower && p.dueDate <= window.through
    && (!after || compare(p, after) > 0)).map(p => asOccurrence(p, schedule)).sort(compare);
  sources.push((function* () { yield* stored; })());
  const heads = sources.map(s => s.next());
  const winner = () => {
    let index = -1;
    for (let i = 0; i < heads.length; i++) if (!heads[i].done && (index < 0 || compare(heads[i].value!, heads[index].value!) < 0)) index = i;
    return index;
  };
  return {
    peek(): Occurrence | null { const i = winner(); return i < 0 ? null : heads[i].value!; },
    take(): Occurrence | null { const i = winner(); if (i < 0) return null; const item = heads[i].value!; heads[i] = sources[i].next(); return item; }
  };
}

function validateBudget(b: ProjectionBudget): void {
  if (!b || !Number.isInteger(b.maxExamined) || b.maxExamined < 1 || b.maxExamined > 50000
    || !Number.isInteger(b.maxResults) || b.maxResults < 1 || b.maxResults > 50000)
    scheduleError("PROJECTION_LIMIT", "Explicit projection budgets must be integers 1–50000.");
}
function binding(schedule: PreparedSchedule, window: ProjectionWindow, today: BusinessDate): string {
  const c = schedule.context;
  return JSON.stringify([c.planId, c.lifecycle, c.endedOn, c.assetEligible, today, window.from, window.through,
    schedule.revisions.map(r => [r.id, r.planId, r.revisionNo, r.anchorDate, r.interval.unit, r.interval.value,
      r.effectiveFrom, r.effectiveSequenceNo, r.firstOccurrenceIndex]),
    [...schedule.periods.values()].sort((a, b) => a.sequenceNo < b.sequenceNo ? -1 : 1).map(p =>
      [p.id, p.revisionId, p.sequenceNo, p.occurrenceIndex, p.dueDate, p.status,
        [...p.works].sort((a, b) => a.id < b.id ? -1 : 1).map(w => [w.id, w.status, w.dueDate])]),
    [...c.pauses].sort((a, b) => a.from.localeCompare(b.from) || (a.through ?? MAX_DATE).localeCompare(b.through ?? MAX_DATE))
      .map(p => [p.from, p.through])], (_, v: unknown) => typeof v === "bigint" ? v.toString() : v);
}

export function projectSchedule(context: ScheduleContext, window: ProjectionWindow, today: BusinessDate,
  budget: ProjectionBudget, continuation: ProjectionContinuation | null = null): ProjectionResult {
  businessDate(window.from); businessDate(window.through); businessDate(today); validateBudget(budget);
  if (window.through < window.from || dayDifference(window.from, window.through) > 365)
    scheduleError("PROJECTION_LIMIT", "Projection window must contain 1–366 inclusive days.");
  const schedule = prepareSchedule(context), key = binding(schedule, window, today);
  if (continuation !== null) {
    if (!continuation || continuation.binding !== key || !continuation.after) scheduleError("STALE_CONTINUATION", "Projection inputs changed; restart from a fresh snapshot.");
    businessDate(continuation.after.dueDate); coordinate(continuation.after.sequenceNo);
    if (continuation.after.dueDate < window.from || continuation.after.dueDate > window.through)
      scheduleError("STALE_CONTINUATION", "Continuation coordinate is outside this window.");
  }
  const stream = occurrenceStream(schedule, window, continuation?.after), items = [];
  let examined = 0, last: Occurrence | null = null;
  while (examined < budget.maxExamined && items.length < budget.maxResults) {
    const item = stream.take(); if (!item) break; examined++; last = item;
    items.push({ ...item, dueStatus: dueStatus(item.status, item.dueDate, today) });
  }
  const complete = stream.peek() === null;
  const lastRevision = schedule.segments.at(-1)!.revision;
  const lastDate = occurrenceDate(lastRevision.anchorDate, lastRevision.interval, maxOccurrence(lastRevision.anchorDate, lastRevision.interval));
  return { items, examined, complete, calendarExhausted: complete && window.through >= lastDate,
    continuation: complete ? null : { binding: key, after: { dueDate: last!.dueDate, sequenceNo: last!.sequenceNo } } };
}

// No 366-day API range restriction here: search may span a long operational
// outage, but candidate examination and metadata remain explicitly bounded.
export function nextApplicableOccurrence(context: ScheduleContext, lower: BusinessDate, strictlyAfter: boolean,
  upper: BusinessDate = MAX_DATE, maxExamined = 50000, includeCompleted = false) {
  businessDate(lower); businessDate(upper);
  validateBudget({ maxExamined, maxResults: 1 });
  if (typeof strictlyAfter !== "boolean") scheduleError("INCOMPLETE_CONTEXT", "Explicit search boundary mode is required.");
  const schedule = prepareSchedule(context);
  if (strictlyAfter && lower === MAX_DATE || lower > upper) return { occurrence: null, complete: true, examined: 0 };
  const stream = occurrenceStream(schedule, { from: strictlyAfter ? addDays(lower, 1) : lower, through: upper });
  let examined = 0;
  while (examined < maxExamined) {
    const item = stream.take(); if (!item) return { occurrence: null, complete: true, examined };
    examined++;
    if (item.status !== "NOT_APPLICABLE" && (includeCompleted || item.status !== "COMPLETED")
      && skippedThrough(context, item.dueDate) === null)
      return { occurrence: item, complete: true, examined };
  }
  return { occurrence: null, complete: stream.peek() === null, examined };
}

export function generationEligibility(context: ScheduleContext, item: Occurrence, today: BusinessDate, operationalCatchUp: boolean) {
  const schedule = prepareSchedule(context); businessDate(today);
  if (typeof operationalCatchUp !== "boolean") scheduleError("INCOMPLETE_CONTEXT", "Explicit catch-up eligibility is required.");
  coordinate(item.sequenceNo);
  if (item.planId !== context.planId) scheduleError("INCONSISTENT_CONTEXT", "Occurrence belongs to another plan.");
  const existing = schedule.periods.get(item.sequenceNo);
  if (existing?.status === "NOT_APPLICABLE") return { eligible: false, reason: "TOMBSTONE" } as const;
  const r = ownerOf(schedule, item.sequenceNo), k = occurrenceForGlobal(r, schedule.inherited.get(r.id)!, item.sequenceNo);
  if (k === null || r.id !== item.revisionId || k !== item.occurrenceIndex
    || occurrenceDate(r.anchorDate, r.interval, k) !== item.dueDate)
    scheduleError("INCONSISTENT_CONTEXT", "Stale/invalid occurrence coordinate; refetch current mapping.");
  if (!context.assetEligible) return { eligible: false, reason: "ASSET_INELIGIBLE" } as const;
  if (context.lifecycle !== "ACTIVE") return { eligible: false, reason: "PLAN_INACTIVE" } as const;
  if (existing?.status === "COMPLETED") return { eligible: false, reason: "COMPLETED" } as const;
  if (skippedThrough(context, item.dueDate) !== null) return { eligible: false, reason: "PAUSE_SKIPPED" } as const;
  if (existing && existing.works.length > 0) return { eligible: false, reason: "WORK_HISTORY" } as const;
  if (dayDifference(today, item.dueDate) > 7) return { eligible: false, reason: "OUTSIDE_WINDOW" } as const;
  if (item.dueDate < today && !operationalCatchUp) return { eligible: false, reason: "CATCH_UP_REQUIRED" } as const;
  return { eligible: true, reason: item.dueDate < today ? "OPERATIONAL_CATCH_UP" : "IMMEDIATE_WINDOW",
    action: existing ? "CREATE_WORK" : "CREATE_PERIOD_AND_WORK" } as const;
}

export function validateFirstOccurrence(anchor: BusinessDate, interval: MaintenanceInterval, today: BusinessDate) {
  businessDate(today);
  const firstDue = occurrenceDate(anchor, interval, BigInt(1));
  return { valid: firstDue >= today, firstDue, occurrenceIndex: BigInt(1) };
}

export function assessEndObligations(context: ScheduleContext, today: BusinessDate, maxExamined = 50000) {
  businessDate(today);
  if (!context || context.metadataComplete !== true) return { status: "UNKNOWN", reason: "INCOMPLETE_CONTEXT" } as const;
  const schedule = prepareSchedule(context);
  if (context.periods.some(p => p.works.some(w => w.status === "IN_PROGRESS"))) return { status: "BLOCKED", reason: "IN_PROGRESS" } as const;
  const earliest = schedule.revisions.map(r => occurrenceDate(r.anchorDate, r.interval, r.firstOccurrenceIndex)).sort()[0];
  const result = nextApplicableOccurrence(context, earliest, false, today, maxExamined);
  if (result.occurrence) return { status: "BLOCKED", reason: "OUTSTANDING_OBLIGATION", occurrence: result.occurrence } as const;
  return result.complete ? { status: "NO_BLOCKER_IN_COMPLETE_CONTEXT" } as const : { status: "UNKNOWN", reason: "SEARCH_BUDGET" } as const;
}

export function proposeRevision(context: ScheduleContext, today: BusinessDate,
  candidate: Pick<ScheduleRevision, "id" | "anchorDate" | "interval">) {
  const schedule = prepareSchedule(context); businessDate(today);
  if (context.lifecycle !== "ACTIVE") scheduleError("REVISION_CONFLICT", "Only ACTIVE schedules can be revised.");
  const next = nextApplicableOccurrence(context, today, true, MAX_DATE, 50000, true);
  if (!next.complete) scheduleError("PROJECTION_LIMIT", "Cannot establish the full revision boundary within budget.");
  if (!next.occurrence) scheduleError("CALENDAR_EXHAUSTED", "No future cutover occurrence.");
  const start = next.occurrence.sequenceNo;
  const affected = context.periods.filter(p => p.sequenceNo >= start && p.status !== "NOT_APPLICABLE");
  if (affected.length + affected.reduce((n, p) => n + p.works.filter(w => w.status !== "CANCELLED").length, 0) > 1000)
    scheduleError("PROJECTION_LIMIT", "Revision exceeds the reviewed 1000-row mutation proposal budget.");
  if (affected.some(p => p.dueDate <= today || p.status === "COMPLETED" || p.works.some(w => w.status === "IN_PROGRESS" || w.status === "COMPLETED")))
    scheduleError("REVISION_CONFLICT", "Revision suffix contains frozen due/started/completed history.");
  const prefix = context.periods.filter(p => p.sequenceNo < start && p.status !== "NOT_APPLICABLE").map(p => p.dueDate).sort().at(-1);
  const effectiveFrom = dateFromDay(Math.max(dayNumber(today) + 1, prefix ? dayNumber(prefix) + 1 : 1));
  const first = firstOccurrenceOnOrAfter(candidate.anchorDate, candidate.interval, effectiveFrom);
  if (!first) scheduleError("CALENDAR_EXHAUSTED", "New revision has no supported future occurrence.");
  const revision: ScheduleRevision = { ...candidate, planId: context.planId, revisionNo: schedule.revisions.length + 1,
    effectiveFrom, effectiveSequenceNo: start, firstOccurrenceIndex: first.occurrenceIndex };
  const inherited = context.periods.filter(p => p.status === "NOT_APPLICABLE" && p.sequenceNo >= start).map(p => p.sequenceNo);
  const changed = new Map<bigint, MaterializedPeriod>();
  for (const p of affected) {
    const k = occurrenceForGlobal(revision, inherited, p.sequenceNo)!;
    const dueDate = occurrenceDate(revision.anchorDate, revision.interval, k);
    changed.set(p.id, { ...p, revisionId: revision.id, occurrenceIndex: k, dueDate,
      works: p.works.map(w => w.status === "CANCELLED" ? w : { ...w, dueDate }) });
  }
  const nextContext: ScheduleContext = { ...context, revisions: [...context.revisions, revision],
    periods: context.periods.map(p => changed.get(p.id) ?? p) };
  prepareSchedule(nextContext); // Reject final duplicate/reordered dates; never sort identities to repair them.
  const currentDates = new Map(affected.map(p => [p.dueDate, p.id])), byId = new Map(affected.map(p => [p.id, p]));
  const visiting = new Set<bigint>(), visited = new Set<bigint>(), updateOrder: bigint[] = [];
  function visit(id: bigint) {
    if (visiting.has(id)) scheduleError("REVISION_CONFLICT", "Transient due-date dependency cycle.");
    if (visited.has(id)) return;
    visiting.add(id);
    const dependency = currentDates.get(changed.get(id)!.dueDate);
    if (dependency !== undefined && dependency !== id && byId.has(dependency)) visit(dependency);
    visiting.delete(id); visited.add(id); updateOrder.push(id);
  }
  for (const p of affected) visit(p.id);
  return { revision, remappedPeriods: affected.map(p => changed.get(p.id)!), updateOrder,
    // Snapshots are selected by returned revisionId, not duplicated or persisted here.
    snapshotRevisionId: revision.id, context: nextContext };
}
