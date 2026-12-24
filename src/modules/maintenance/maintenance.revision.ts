import { coordinate, occurrenceDate, validateInterval } from "./maintenance.calendar";
import { businessDate, MAX_COORDINATE } from "./maintenance.calendar";
import { scheduleError } from "./maintenance.errors";
import type { MaterializedPeriod, RevisionBoundary, ScheduleContext, ScheduleRevision } from "./maintenance.types";
import type { RankedGapInput } from "./maintenance.range.types";

// Unchecked intermediate BIGINT arithmetic shared by both validated entry paths.
// Bounds are checked at their original boundaries, preserving legacy precedence.
const localAt = (b: RevisionBoundary, s: bigint, rank: bigint): bigint => b.firstOccurrenceIndex + s - b.effectiveSequenceNo - rank;
const globalAt = (b: RevisionBoundary, k: bigint, rank: bigint): bigint => b.effectiveSequenceNo + k - b.firstOccurrenceIndex + rank;
function rankedGap(gap: RankedGapInput) {
  if (!gap || typeof gap !== "object") scheduleError("INCONSISTENT_CONTEXT", "Ranked gap required.");
  coordinate(gap.effectiveSequenceNo); coordinate(gap.firstOccurrenceIndex); coordinate(gap.first); coordinate(gap.last);
  if (gap.first < gap.effectiveSequenceNo || gap.last < gap.first || typeof gap.inheritedRankBefore !== "bigint"
    || gap.inheritedRankBefore < BigInt(0) || gap.inheritedRankBefore > gap.first - gap.effectiveSequenceNo)
    scheduleError("INCONSISTENT_CONTEXT", "Invalid ranked gap boundaries/rank.");
  return { firstK: coordinate(localAt(gap, gap.first, gap.inheritedRankBefore)), lastK: coordinate(localAt(gap, gap.last, gap.inheritedRankBefore)) };
}
export function occurrenceForRankedGap(gap: RankedGapInput, sequence: bigint): bigint {
  rankedGap(gap); coordinate(sequence);
  if (sequence < gap.first || sequence > gap.last) scheduleError("INDEX_OUT_OF_RANGE", "Sequence outside ranked gap.");
  return coordinate(localAt(gap, sequence, gap.inheritedRankBefore));
}
export function globalForRankedGap(gap: RankedGapInput, occurrence: bigint): bigint {
  const { firstK, lastK } = rankedGap(gap); coordinate(occurrence);
  if (occurrence < firstK || occurrence > lastK) scheduleError("INDEX_OUT_OF_RANGE", "Occurrence outside ranked gap.");
  return coordinate(globalAt(gap, occurrence, gap.inheritedRankBefore));
}

const compare = (a: bigint, b: bigint) => a < b ? -1 : a > b ? 1 : 0;
const id = (value: unknown) => {
  if (typeof value !== "bigint" || value < BigInt(1) || value > BigInt("9223372036854775807"))
    scheduleError("INCONSISTENT_CONTEXT", "Expected positive BIGINT entity ID.");
};
const lower = (values: readonly bigint[], value: bigint): number => {
  let lo = 0, hi = values.length;
  while (lo < hi) { const mid = (lo + hi) >>> 1; if (values[mid] < value) lo = mid + 1; else hi = mid; }
  return lo;
};
function holes(boundary: RevisionBoundary, inherited: readonly bigint[]): bigint[] {
  coordinate(boundary.effectiveSequenceNo); coordinate(boundary.firstOccurrenceIndex);
  if (!Array.isArray(inherited) || inherited.length > 5000) scheduleError("PROJECTION_LIMIT", "Too many inherited tombstones.");
  const result = [...inherited].map(coordinate).sort(compare);
  if (result.some((v, i) => i > 0 && v === result[i - 1])) scheduleError("INCONSISTENT_CONTEXT", "Duplicate tombstone sequence.");
  return result.filter(v => v >= boundary.effectiveSequenceNo);
}
export function occurrenceForGlobal(boundary: RevisionBoundary, inherited: readonly bigint[], sequence: bigint): bigint | null {
  const sorted = holes(boundary, inherited); coordinate(sequence);
  if (sequence < boundary.effectiveSequenceNo) scheduleError("INDEX_OUT_OF_RANGE", "Sequence precedes revision boundary.");
  const rank = lower(sorted, sequence);
  if (sorted[rank] === sequence) return null;
  return coordinate(localAt(boundary, sequence, BigInt(rank)));
}
export function globalForOccurrence(boundary: RevisionBoundary, inherited: readonly bigint[], occurrence: bigint): bigint {
  const sorted = holes(boundary, inherited); coordinate(occurrence);
  if (occurrence < boundary.firstOccurrenceIndex) scheduleError("INDEX_OUT_OF_RANGE", "Occurrence precedes revision boundary.");
  const rank = occurrence - boundary.firstOccurrenceIndex + BigInt(1);
  let lo = boundary.effectiveSequenceNo, hi = MAX_COORDINATE;
  const freeThrough = (s: bigint) => localAt(boundary, s + BigInt(1), BigInt(lower(sorted, s + BigInt(1)))) - boundary.firstOccurrenceIndex;
  if (freeThrough(hi) < rank) scheduleError("INDEX_OUT_OF_RANGE", "Global coordinate exhausted.");
  while (lo < hi) { const mid = (lo + hi) / BigInt(2); if (freeThrough(mid) >= rank) hi = mid; else lo = mid + BigInt(1); }
  return globalAt(boundary, occurrence, BigInt(lower(sorted, lo)));
}

export interface PreparedSchedule {
  readonly context: ScheduleContext;
  readonly revisions: readonly ScheduleRevision[];
  readonly segments: readonly { readonly revision: ScheduleRevision; readonly through: bigint }[];
  readonly periods: ReadonlyMap<bigint, MaterializedPeriod>;
  readonly inherited: ReadonlyMap<bigint, readonly bigint[]>;
}

// Rebuilt per call; no global cache, DB, time source or mutation of caller data.
export function prepareSchedule(context: ScheduleContext): PreparedSchedule {
  if (!context || context.metadataComplete !== true || typeof context.assetEligible !== "boolean"
    || !Array.isArray(context.revisions) || !context.revisions.length
    || !Array.isArray(context.periods) || !Array.isArray(context.pauses))
    scheduleError("INCOMPLETE_CONTEXT", "Complete revision/period/work/pause and asset eligibility context is required.");
  id(context.planId);
  let metadataRows = context.revisions.length + context.periods.length + context.pauses.length;
  if (metadataRows > 5000)
    scheduleError("PROJECTION_LIMIT", "Metadata exceeds the reviewed 5000-row budget.");
  for (const p of context.periods) {
    if (!p || !Array.isArray(p.works)) scheduleError("INCOMPLETE_CONTEXT", "Work history must be explicitly complete.");
    metadataRows += p.works.length;
    if (metadataRows > 5000) scheduleError("PROJECTION_LIMIT", "Metadata exceeds the reviewed 5000-row budget.");
  }
  if (!["ACTIVE", "PAUSED", "ENDED"].includes(context.lifecycle) || context.endedOn === undefined
    || (context.lifecycle === "ENDED") !== (context.endedOn !== null))
    scheduleError("INCONSISTENT_CONTEXT", "Plan lifecycle/end metadata mismatch.");
  if (context.endedOn !== null) businessDate(context.endedOn);
  const revisions = [...context.revisions].sort((a, b) => a.revisionNo - b.revisionNo);
  const byId = new Map<bigint, ScheduleRevision>();
  revisions.forEach((r, i) => {
    id(r.id); id(r.planId); validateInterval(r.interval); businessDate(r.anchorDate); businessDate(r.effectiveFrom);
    coordinate(r.effectiveSequenceNo); coordinate(r.firstOccurrenceIndex);
    if (r.planId !== context.planId || r.revisionNo !== i + 1 || byId.has(r.id)
      || (i === 0 && (r.effectiveSequenceNo !== BigInt(1) || r.firstOccurrenceIndex !== BigInt(1)))
      || (i > 0 && r.effectiveSequenceNo < revisions[i - 1].effectiveSequenceNo))
      scheduleError("INCONSISTENT_CONTEXT", "Invalid revision identity/order/boundary chain.");
    if (occurrenceDate(r.anchorDate, r.interval, r.firstOccurrenceIndex) < r.effectiveFrom)
      scheduleError("INCONSISTENT_CONTEXT", "Revision starts before effectiveFrom.");
    byId.set(r.id, r);
  });
  for (const pause of context.pauses) {
    businessDate(pause.from);
    if (pause.through !== null) { businessDate(pause.through); if (pause.through < pause.from) scheduleError("INCONSISTENT_CONTEXT", "Reversed pause range."); }
  }
  const open = context.pauses.filter(p => p.through === null).length;
  if (open > 1 || context.lifecycle === "ACTIVE" && open || context.lifecycle === "PAUSED" && open !== 1)
    scheduleError("INCONSISTENT_CONTEXT", "Open pause does not match lifecycle.");
  const periods = new Map<bigint, MaterializedPeriod>(), ids = new Set<bigint>(), workIds = new Set<bigint>(), coords = new Set<string>();
  for (const p of context.periods) {
    id(p.id); coordinate(p.sequenceNo); coordinate(p.occurrenceIndex); businessDate(p.dueDate);
    const r = byId.get(p.revisionId), key = `${p.revisionId}:${p.occurrenceIndex}`;
    if (!r || p.planId !== context.planId || periods.has(p.sequenceNo) || ids.has(p.id) || coords.has(key)
      || !["OPEN", "COMPLETED", "NOT_APPLICABLE"].includes(p.status))
      scheduleError("INCONSISTENT_CONTEXT", "Invalid/duplicate materialized identity or lifecycle.");
    if (!Array.isArray(p.works)) scheduleError("INCOMPLETE_CONTEXT", "Work history must be explicitly complete, including cancellations.");
    let live = 0;
    for (const w of p.works) {
      id(w.id); businessDate(w.dueDate);
      if (workIds.has(w.id) || !["UNASSIGNED", "ASSIGNED", "IN_PROGRESS", "COMPLETED", "CANCELLED"].includes(w.status))
        scheduleError("INCONSISTENT_CONTEXT", "Invalid/duplicate work history.");
      workIds.add(w.id); if (w.status !== "CANCELLED") live++;
    }
    if (live > 1) scheduleError("INCONSISTENT_CONTEXT", "More than one non-cancelled work for a period.");
    if (occurrenceDate(r.anchorDate, r.interval, p.occurrenceIndex) !== p.dueDate)
      scheduleError("INCONSISTENT_CONTEXT", "Persisted due does not match revision coordinate.");
    periods.set(p.sequenceNo, p); ids.add(p.id); coords.add(key);
  }
  const inherited = new Map(revisions.map(r => [r.id, context.periods.filter(p => p.status === "NOT_APPLICABLE"
    && byId.get(p.revisionId)!.revisionNo < r.revisionNo && p.sequenceNo >= r.effectiveSequenceNo).map(p => p.sequenceNo).sort(compare)]));
  const owners: ScheduleRevision[] = [];
  for (const r of revisions) {
    if (owners.at(-1)?.effectiveSequenceNo === r.effectiveSequenceNo) owners.pop();
    owners.push(r);
  }
  const segments = owners.map((revision, i) => ({ revision, through: (owners[i + 1]?.effectiveSequenceNo ?? (MAX_COORDINATE + BigInt(1))) - BigInt(1) }));
  const prepared = { context, revisions, segments, periods, inherited };
  for (const p of periods.values()) {
    const r = byId.get(p.revisionId)!;
    if (occurrenceForGlobal(r, inherited.get(r.id)!, p.sequenceNo) !== p.occurrenceIndex
      || p.status !== "NOT_APPLICABLE" && ownerOf(prepared, p.sequenceNo).id !== r.id)
      scheduleError("INCONSISTENT_CONTEXT", "Materialized period does not match global mapping/segment owner.");
  }
  let previous: string | null = null;
  for (const p of [...periods.values()].filter(p => p.status !== "NOT_APPLICABLE").sort((a, b) => compare(a.sequenceNo, b.sequenceNo))) {
    if (previous !== null && p.dueDate <= previous) scheduleError("REVISION_CONFLICT", "Applicable dates collide or reverse global order.");
    previous = p.dueDate;
  }
  let lastApplicableDate: string | null = null;
  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i], r = segment.revision;
    let first = r.effectiveSequenceNo, last = segment.through;
    // Carry the preceding applicable date across an entirely NA segment.
    // Checking only adjacent boundaries would miss collisions with a virtual
    // prefix separated from this revision by a tombstone-only segment.
    while (first <= last && periods.get(first)?.status === "NOT_APPLICABLE") first++;
    if (first > last) continue;
    const firstK = occurrenceForGlobal(r, inherited.get(r.id)!, first)!;
    const firstDate = occurrenceDate(r.anchorDate, r.interval, firstK);
    if (lastApplicableDate !== null && firstDate <= lastApplicableDate)
      scheduleError("REVISION_CONFLICT", "Revision cutover duplicates or reverses calendar dates.");
    if (i + 1 < segments.length) {
      while (last >= first && periods.get(last)?.status === "NOT_APPLICABLE") last--;
      lastApplicableDate = occurrenceDate(r.anchorDate, r.interval, occurrenceForGlobal(r, inherited.get(r.id)!, last)!);
    }
  }
  return prepared;
}

export function ownerOf(schedule: PreparedSchedule, sequence: bigint): ScheduleRevision {
  coordinate(sequence);
  const segment = schedule.segments.find(s => s.revision.effectiveSequenceNo <= sequence && sequence <= s.through);
  if (!segment) scheduleError("INCONSISTENT_CONTEXT", "Global sequence has no revision owner.");
  return segment.revision;
}
