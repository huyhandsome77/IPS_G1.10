// Pure additive range contracts. No database adapter or producer for partial DB
// pages exists here. Opaque instances have runtime provenance, not permissions.
import { businessDate, coordinate, MAX_COORDINATE, maxOccurrence, occurrenceDate, searchOccurrence, dayDifference } from "./maintenance.calendar";
import { prepareSchedule, ownerOf, occurrenceForGlobal, occurrenceForRankedGap, globalForRankedGap } from "./maintenance.revision";
import { generationEligibility } from "./maintenance.schedule";
import type { PreparedSchedule } from "./maintenance.revision";
import type { ScheduleContext, ScheduleRevision, MaterializedPeriod, PeriodWork, BusinessDate, Occurrence } from "./maintenance.types";
import type { RangeSnapshotBinding, RangeRequest, RangeFacts, RangeSentinel, RangeLoadResult, RangeProcessingMetrics,
  SkipRangeData, StoredClassificationData, ClassificationProof, GenerationPurpose, PreparationPurposeFacts, PurposeClassification,
  VirtualGapCalculationInput, VirtualGapCalculationResult } from "./maintenance.range.types";

const producer = Object.freeze({}); // Immutable lexical marker; not an auth token.
const ONE = BigInt(1), ZERO = BigInt(0), MAX_ID = BigInt("9223372036854775807");
export class RangeDomainError extends Error {
  constructor(readonly code: string, message: string) { super(message); this.name = "RangeDomainError"; }
}
function fail(code: string, message: string): never { throw new RangeDomainError(code, message); }
function entity(value: unknown): bigint {
  if (typeof value !== "bigint" || value < ONE || value > MAX_ID) fail("INVALID_BINDING", "Positive BIGINT identity required.");
  return value;
}
function cursor(value: unknown): bigint { return value === ZERO ? ZERO : coordinate(value); }
function record(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === "object" && !Array.isArray(value); }
function canonical(value: unknown): string {
  if (typeof value === "bigint") return `bigint:${value}`;
  if (value === null || typeof value === "string" || typeof value === "boolean" || typeof value === "number" && Number.isSafeInteger(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (record(value)) return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${canonical(value[k])}`).join(",")}}`;
  return fail("INVALID_FACTS", "Noncanonical fact value.");
}
function equalFacts(actual: unknown, expected: unknown): boolean {
  if (Object.is(actual, expected)) return true;
  if (Array.isArray(expected)) return Array.isArray(actual) && actual.length === expected.length && expected.every((item: unknown, i: number) => equalFacts(actual[i], item));
  if (!record(expected) || !record(actual)) return false;
  const keys = Object.keys(expected); let count = 0;
  for (const key in actual) if (Object.prototype.hasOwnProperty.call(actual, key) && ++count > keys.length) return false;
  return count === keys.length && keys.every(key => Object.prototype.hasOwnProperty.call(actual, key) && equalFacts(actual[key], expected[key]));
}
function cloneContext(c: ScheduleContext): ScheduleContext {
  if (!c || !Array.isArray(c.revisions) || !Array.isArray(c.periods) || !Array.isArray(c.pauses)) fail("INVALID_CONTEXT", "Missing full-context arrays.");
  let count = c.revisions.length + c.periods.length + c.pauses.length;
  if (count > 5000) fail("PROJECTION_LIMIT", "Legacy complete-context cap remains 5000.");
  for (const p of c.periods) {
    if (!p || !Array.isArray(p.works)) fail("INCOMPLETE_CONTEXT", "Complete cancelled-inclusive work history required.");
    count += p.works.length;
    if (count > 5000) fail("PROJECTION_LIMIT", "Legacy complete-context cap remains 5000.");
  }
  if (count > 5000) fail("PROJECTION_LIMIT", "Legacy complete-context cap remains 5000.");
  return Object.freeze({ planId: c.planId, lifecycle: c.lifecycle, endedOn: c.endedOn, assetEligible: c.assetEligible, metadataComplete: c.metadataComplete,
    revisions: Object.freeze(c.revisions.map((r: ScheduleRevision) => Object.freeze({ id: r.id, planId: r.planId, revisionNo: r.revisionNo,
      anchorDate: r.anchorDate, interval: Object.freeze({ unit: r.interval.unit, value: r.interval.value }), effectiveFrom: r.effectiveFrom,
      effectiveSequenceNo: r.effectiveSequenceNo, firstOccurrenceIndex: r.firstOccurrenceIndex }))),
    periods: Object.freeze(c.periods.map((p: MaterializedPeriod) => Object.freeze({ id: p.id, planId: p.planId, revisionId: p.revisionId,
      sequenceNo: p.sequenceNo, occurrenceIndex: p.occurrenceIndex, dueDate: p.dueDate, status: p.status,
      works: Object.freeze(p.works.map((w: PeriodWork) => Object.freeze({ id: w.id, status: w.status, dueDate: w.dueDate }))) }))),
    pauses: Object.freeze(c.pauses.map(p => Object.freeze({ from: p.from, through: p.through }))) });
}
function bindingFor(c: ScheduleContext, input: RangeSnapshotBinding): RangeSnapshotBinding {
  if (!input || input.planId !== c.planId || !Number.isInteger(input.revisionNo) || input.revisionNo < 1 || input.revisionNo > 2147483647)
    fail("INVALID_BINDING", "Binding differs from plan/revision.");
  entity(input.planId); entity(input.revisionId); entity(input.baseLockVersion); cursor(input.originalCursor);
  if (input.pauseId !== null) entity(input.pauseId);
  if (input.operationId !== null) entity(input.operationId);
  const current = c.revisions.reduce((a, b) => a.revisionNo > b.revisionNo ? a : b);
  if (current.id !== input.revisionId || current.revisionNo !== input.revisionNo) fail("STALE_BINDING", "Binding is not the current revision.");
  return Object.freeze({ planId: input.planId, revisionId: input.revisionId, revisionNo: input.revisionNo, baseLockVersion: input.baseLockVersion,
    originalCursor: input.originalCursor, pauseId: input.pauseId, operationId: input.operationId });
}
function requestFor(input: RangeRequest): RangeRequest {
  if (!input) fail("INVALID_RANGE", "Requested range is required.");
  coordinate(input.first); coordinate(input.last); businessDate(input.asOfDate); businessDate(input.horizon);
  if (input.first > input.last || input.horizon < input.asOfDate || dayDifference(input.asOfDate, input.horizon) > 7)
    fail("INVALID_RANGE", "Invalid inclusive range/date horizon.");
  return Object.freeze({ first: input.first, last: input.last, asOfDate: input.asOfDate, horizon: input.horizon });
}
function unionFor(c: ScheduleContext, asOf: BusinessDate) {
  const intervals: Array<{ from: BusinessDate; through: BusinessDate }> = [];
  for (const p of c.pauses) {
    if (p.from > asOf || p.through !== null && p.through > asOf) fail("INVALID_PAUSE_FACTS", "Pause facts exceed explicit as-of date.");
    const through = p.through ?? c.endedOn ?? asOf;
    if (through < p.from) fail("INVALID_PAUSE_FACTS", "Effective pause end precedes start.");
    if (through > p.from) intervals.push({ from: p.from, through });
  }
  intervals.sort((a, b) => a.from < b.from ? -1 : a.from > b.from ? 1 : a.through < b.through ? -1 : 1);
  const merged: Array<{ from: BusinessDate; through: BusinessDate }> = [];
  for (const p of intervals) {
    const previous = merged.at(-1);
    if (previous && p.from <= previous.through) { if (p.through > previous.through) previous.through = p.through; }
    else merged.push({ ...p });
  }
  return Object.freeze(merged.map(p => Object.freeze(p)));
}
class VerifiedRangeContext {
  readonly #source: ScheduleContext;
  readonly #prepared: PreparedSchedule;
  readonly binding: RangeSnapshotBinding;
  readonly request: RangeRequest;
  readonly snapshotKey: string;
  readonly factCount: number;
  readonly pauseUnion: readonly Readonly<{ from: BusinessDate; through: BusinessDate }>[];
  private constructor(token: object, source: ScheduleContext, prepared: PreparedSchedule, binding: RangeSnapshotBinding, request: RangeRequest) {
    if (token !== producer) fail("INVALID_HANDLE", "Use the validated complete-context producer.");
    this.#source = source; this.#prepared = prepared; this.binding = binding; this.request = request;
    this.pauseUnion = unionFor(source, request.asOfDate);
    this.factCount = source.revisions.length + source.periods.length + source.pauses.length + source.periods.reduce((n, p) => n + p.works.length, 0);
    this.snapshotKey = canonical({ source, binding, asOfDate: request.asOfDate, horizon: request.horizon });
    Object.freeze(this);
  }
  static valid(value: unknown): value is VerifiedRangeContext { return value instanceof VerifiedRangeContext && #source in value; }
  static derive(source: ScheduleContext, binding: RangeSnapshotBinding, request: RangeRequest) {
    const cloned = cloneContext(source), prepared = prepareSchedule(cloned);
    return new VerifiedRangeContext(producer, cloned, prepared, bindingFor(cloned, binding), requestFor(request));
  }
  source(): ScheduleContext { return this.#source; }
  owner(sequence: bigint): ScheduleRevision { return ownerOf(this.#prepared, sequence); }
  segmentEnd(sequence: bigint): bigint {
    const segment = this.#prepared.segments.find(s => s.revision.effectiveSequenceNo <= sequence && sequence <= s.through);
    if (!segment) return fail("MISSING_OWNER", "No owner segment.");
    return segment.through;
  }
  inherited(revisionId: bigint): readonly bigint[] {
    const values = this.#prepared.inherited.get(revisionId);
    if (values === undefined) return fail("MISSING_RANK", "No inherited-rank facts for this revision.");
    return Object.freeze([...values]);
  }
  requireSequence(sequence: bigint) {
    coordinate(sequence);
    if (sequence < this.request.first || sequence > this.request.last) fail("UNPROVEN_RANGE", "Sequence is outside verified requested bounds.");
  }
  occurrence(sequence: bigint): Occurrence | null {
    this.requireSequence(sequence);
    const p = this.#prepared.periods.get(sequence);
    if (p) {
      const r = this.#source.revisions.find(r => r.id === p.revisionId);
      if (!r) return fail("MISSING_OWNER", "Missing stored revision.");
      return Object.freeze({ planId: p.planId, revisionId: p.revisionId, revisionNo: r.revisionNo, sequenceNo: sequence,
        occurrenceIndex: p.occurrenceIndex, dueDate: p.dueDate, periodId: p.id, status: p.status, works: p.works });
    }
    const r = this.owner(sequence), k = occurrenceForGlobal(r, this.inherited(r.id), sequence);
    if (k === null) return fail("INCONSISTENT_CONTEXT", "Inherited hole without stored tombstone.");
    if (k > maxOccurrence(r.anchorDate, r.interval)) return null;
    return Object.freeze({ planId: this.binding.planId, revisionId: r.id, revisionNo: r.revisionNo, sequenceNo: sequence,
      occurrenceIndex: k, dueDate: occurrenceDate(r.anchorDate, r.interval, k), periodId: null, status: "OPEN", works: Object.freeze([]) });
  }
  factsAt(sequence: bigint): RangeFacts {
    this.requireSequence(sequence);
    const owner = this.owner(sequence), inherited = this.inherited(owner.id), end = this.segmentEnd(sequence);
    const sentinel = (next: bigint | undefined): RangeSentinel => next !== undefined && next <= this.request.last
      ? Object.freeze({ kind: "NEXT", sequenceNo: next }) : Object.freeze({ kind: "NONE_WITHIN_RANGE", through: this.request.last });
    const materialized = this.#source.periods.filter(p => p.sequenceNo >= sequence).sort((a, b) => a.sequenceNo < b.sequenceNo ? -1 : 1)[0];
    return Object.freeze({ snapshot: this.binding, requestedFirst: sequence, requestedLast: this.request.last, owner, ownerThrough: end,
      inheritedRankBefore: BigInt(inherited.filter(s => s < sequence).length), nextRevision: sentinel(end < MAX_COORDINATE ? end + ONE : undefined),
      nextMaterialized: sentinel(materialized?.sequenceNo), nextInheritedHole: sentinel(inherited.find(s => s >= sequence)), pauseUnion: this.pauseUnion,
      horizon: this.request.horizon, coordinateLimit: MAX_COORDINATE,
      sentinels: Object.freeze({ revisionsComplete: true, inheritedRankComplete: true, periodsComplete: true, workHistoryComplete: true, pauseUnionComplete: true }),
      provenance: "COMPLETE_IN_MEMORY_CONTEXT_ONLY", databaseCompleteness: "NOT_ESTABLISHED" });
  }
}
export type { VerifiedRangeContext };
function requireContext(value: unknown): VerifiedRangeContext {
  if (!VerifiedRangeContext.valid(value)) return fail("INVALID_HANDLE", "Malformed/unproduced verified-range handle.");
  return value;
}
export function deriveVerifiedRange(source: ScheduleContext, binding: RangeSnapshotBinding, request: RangeRequest, claimedFacts?: unknown): RangeLoadResult {
  try {
    if (!source || source.metadataComplete !== true) return Object.freeze({ state: "PARTIAL", reason: "INCOMPLETE_CONTEXT" });
    const context = VerifiedRangeContext.derive(source, binding, request), expected = context.factsAt(request.first);
    if (claimedFacts !== undefined) {
      if (!record(claimedFacts)) return Object.freeze({ state: "UNKNOWN", reason: "MALFORMED_FACTS" });
      if (Object.keys(expected).some(k => !(k in claimedFacts))) return Object.freeze({ state: "PARTIAL", reason: "MISSING_FACTS_OR_SENTINELS" });
      if (!equalFacts(claimedFacts, expected)) return Object.freeze({ state: "UNKNOWN", reason: "CONTRADICTORY_FACTS" });
    }
    return Object.freeze({ state: "VERIFIED", context });
  } catch (error) {
    return Object.freeze({ state: "UNKNOWN", reason: error instanceof RangeDomainError ? error.code : "INVALID_COMPLETE_CONTEXT" });
  }
}
// This export computes mathematics, never a branded proof or DB completeness.
export function calculateSkipFromGap(input: VirtualGapCalculationInput): VirtualGapCalculationResult | null {
  if (!input || !input.revision || !input.gap || !input.pause) fail("INVALID_FACTS", "Explicit raw gap inputs required.");
  const { revision, gap, pause, asOfDate, horizon, endedOn } = input;
  businessDate(asOfDate); businessDate(horizon); businessDate(pause.from); businessDate(pause.through);
  if (horizon < asOfDate || dayDifference(asOfDate, horizon) > 7) fail("INVALID_HORIZON", "Invalid calculation horizon.");
  if (pause.through < pause.from || pause.through > asOfDate) fail("INVALID_PAUSE_FACTS", "Invalid bounded pause.");
  if (revision.effectiveSequenceNo !== gap.effectiveSequenceNo || revision.firstOccurrenceIndex !== gap.firstOccurrenceIndex)
    fail("INVALID_FACTS", "Gap differs from original revision boundary.");
  if (endedOn !== null) businessDate(endedOn);
  const firstK = occurrenceForRankedGap(gap, gap.first);
  if (firstK > maxOccurrence(revision.anchorDate, revision.interval)) return null;
  const due = occurrenceDate(revision.anchorDate, revision.interval, firstK);
  if (due > horizon || due <= pause.from || due > pause.through) return null;
  let throughDate = pause.through < horizon ? pause.through : horizon;
  if (endedOn !== null && endedOn < throughDate) throughDate = endedOn;
  const search = searchOccurrence(revision.anchorDate, revision.interval, throughDate, "AT_OR_BEFORE");
  if (!search.occurrence || search.occurrence.occurrenceIndex < firstK) return null;
  const boundK = occurrenceForRankedGap(gap, gap.last);
  const lastK = search.occurrence.occurrenceIndex < boundK ? search.occurrence.occurrenceIndex : boundK;
  return Object.freeze({ trust: "UNVERIFIED_CALCULATION", first: gap.first, last: globalForRankedGap(gap, lastK), firstK, lastK,
    inheritedRankBefore: gap.inheritedRankBefore, pauseFrom: pause.from, pauseThrough: throughDate, arithmeticProbes: search.probes });
}
function calculateSkip(context: VerifiedRangeContext, start: bigint, horizon: BusinessDate): SkipRangeData | null {
  context.requireSequence(start); businessDate(horizon);
  if (horizon > context.request.horizon || horizon < context.request.asOfDate) fail("INVALID_HORIZON", "Horizon exceeds verified dates.");
  const facts = context.factsAt(start), item = context.occurrence(start);
  if (!item || item.periodId !== null || item.dueDate > horizon) return null;
  const pause = facts.pauseUnion.find(p => p.from < item.dueDate && item.dueDate <= p.through);
  if (!pause) return null;
  const blockers = [facts.nextMaterialized, facts.nextInheritedHole, facts.nextRevision];
  let lastBound = context.request.last < facts.ownerThrough ? context.request.last : facts.ownerThrough;
  for (const b of blockers) if (b.kind === "NEXT" && b.sequenceNo - ONE < lastBound) lastBound = b.sequenceNo - ONE;
  if (lastBound < start) return null;
  // Clip only unrepresentable local coordinates; legacy calendar search already
  // stops sooner. This preserves results without giving raw arithmetic overflow.
  const coordinateEnd = start + MAX_COORDINATE - item.occurrenceIndex;
  if (lastBound > coordinateEnd) lastBound = coordinateEnd;
  const raw = calculateSkipFromGap({ revision: facts.owner, gap: { effectiveSequenceNo: facts.owner.effectiveSequenceNo,
    firstOccurrenceIndex: facts.owner.firstOccurrenceIndex, first: start, last: lastBound, inheritedRankBefore: facts.inheritedRankBefore },
    pause, asOfDate: context.request.asOfDate, horizon, endedOn: context.source().endedOn });
  if (raw === null) return null;
  const { last, lastK } = raw;
  if (last < start || last > lastBound) return fail("INVALID_PROOF", "Mapped endpoint exceeds certified gap.");
  return Object.freeze({ kind: "VIRTUAL_SKIP", first: start, last, revisionId: facts.owner.id, firstK: item.occurrenceIndex, lastK,
    inheritedRankBefore: facts.inheritedRankBefore, pauseFrom: pause.from, pauseThrough: raw.pauseThrough, binding: context.binding, boundaries: facts,
    metrics: Object.freeze({ classifiedSlots: last - start + ONE, examinedFacts: context.factCount, rangeProofs: 1, arithmeticProbes: raw.arithmeticProbes, plannedPairs: 0 }) });
}
class SkipRangeProof {
  readonly #data: SkipRangeData;
  readonly #snapshot: string;
  private constructor(token: object, context: VerifiedRangeContext, data: SkipRangeData) {
    if (token !== producer) fail("INVALID_HANDLE", "Range proof constructor is private.");
    this.#data = data; this.#snapshot = context.snapshotKey; Object.freeze(this);
  }
  static create(context: VerifiedRangeContext, start: bigint, horizon: BusinessDate) {
    requireContext(context);
    const data = calculateSkip(context, start, horizon); return data === null ? null : new SkipRangeProof(producer, context, data);
  }
  static valid(value: unknown): value is SkipRangeProof { return value instanceof SkipRangeProof && #data in value; }
  data(): SkipRangeData { return this.#data; }
  compatible(context: VerifiedRangeContext): boolean { return this.#snapshot === context.snapshotKey; }
}
export type { SkipRangeProof };
export function classifyVirtualSkipRange(value: VerifiedRangeContext, start: bigint, horizon?: BusinessDate): SkipRangeProof | null {
  const context = requireContext(value);
  return SkipRangeProof.create(context, start, horizon ?? context.request.horizon);
}
export function validateSkipRangeProof(context: VerifiedRangeContext, proof: unknown): SkipRangeData {
  requireContext(context);
  if (!SkipRangeProof.valid(proof)) return fail("INVALID_PROOF", "Malformed/unproduced skip proof.");
  if (!proof.compatible(context)) return fail("STALE_BINDING", "Proof snapshot/binding differs.");
  const data = proof.data(); context.requireSequence(data.first); context.requireSequence(data.last);
  return data;
}
class StoredClassificationProof {
  readonly #data: StoredClassificationData;
  readonly #snapshot: string;
  private constructor(token: object, context: VerifiedRangeContext, data: StoredClassificationData) {
    if (token !== producer) fail("INVALID_HANDLE", "Stored proof constructor is private.");
    this.#data = Object.freeze(data); this.#snapshot = context.snapshotKey; Object.freeze(this);
  }
  static valid(value: unknown): value is StoredClassificationProof { return value instanceof StoredClassificationProof && #data in value; }
  static create(context: VerifiedRangeContext, sequence: bigint): StoredClassificationProof | null {
    requireContext(context);
    const item = context.occurrence(sequence); if (!item || item.periodId === null) return null;
    if (item.status !== "NOT_APPLICABLE" && item.dueDate > context.request.horizon) return null;
    let kind: StoredClassificationData["kind"];
    if (item.status === "NOT_APPLICABLE") kind = "NOT_APPLICABLE";
    else if (item.status === "COMPLETED") kind = "TERMINAL_HISTORY";
    else if (!item.works.length) return null;
    else if (item.works.some(w => w.status !== "CANCELLED" && w.dueDate === item.dueDate)) kind = "MATERIALIZED_APPLICABLE";
    else kind = "WORK_HISTORY_GUARD";
    return new StoredClassificationProof(producer, context, { kind, first: sequence, last: sequence, revisionId: item.revisionId,
      periodId: item.periodId, obligationResolved: item.status === "COMPLETED", binding: context.binding });
  }
  data(): StoredClassificationData { return this.#data; }
  compatible(context: VerifiedRangeContext): boolean { return this.#snapshot === context.snapshotKey; }
}
export type { StoredClassificationProof };
export function classifyStoredSequence(context: VerifiedRangeContext, sequence: bigint): StoredClassificationProof | null {
  return StoredClassificationProof.create(requireContext(context), sequence);
}
function proofData(context: VerifiedRangeContext, proof: unknown): SkipRangeData | StoredClassificationData {
  if (SkipRangeProof.valid(proof)) return validateSkipRangeProof(context, proof);
  if (!StoredClassificationProof.valid(proof)) return fail("INVALID_PROOF", "Unknown classification proof.");
  if (!proof.compatible(context)) return fail("STALE_BINDING", "Stored classification binding differs.");
  const data = proof.data(); context.requireSequence(data.first); context.requireSequence(data.last); return data;
}
export function composeAdjacentRangeProofs(context: VerifiedRangeContext, proofs: readonly ClassificationProof[]) {
  requireContext(context);
  if (!Array.isArray(proofs) || proofs.length === 0 || proofs.length > 5000) return fail("INVALID_PROOF", "Explicit bounded proof list required.");
  const segments = proofs.map(p => proofData(context, p));
  let previous: bigint | null = null, slots = ZERO;
  for (const p of segments) {
    if (previous !== null && p.first !== previous + ONE) fail("UNCLASSIFIED_GAP_OR_OVERLAP", "Proofs are not adjacent in supplied order.");
    if (p.last < p.first) fail("INVALID_PROOF", "Reversed proof range.");
    slots += p.last - p.first + ONE; previous = p.last;
  }
  const first = segments[0], last = segments.at(-1);
  if (!first || !last) return fail("INVALID_PROOF", "No proof segments.");
  return Object.freeze({ first: first.first, last: last.last, classifiedSlots: slots, segments: Object.freeze(segments) });
}
export function assessClassifiedPrefix(context: VerifiedRangeContext, originalCursor: bigint, requiredThrough: bigint, proofs: readonly ClassificationProof[]) {
  requireContext(context); cursor(originalCursor); cursor(requiredThrough);
  if (!Array.isArray(proofs) || proofs.length > 5000) return fail("INVALID_PROOF", "Bounded proof list required.");
  if (originalCursor !== context.binding.originalCursor || requiredThrough < originalCursor || requiredThrough > context.request.last)
    return fail("INVALID_RANGE", "Prefix target/cursor differs from verified scope.");
  if (!proofs.length) return Object.freeze({ complete: requiredThrough === originalCursor, cursor: originalCursor, classifiedSlots: ZERO });
  const prefix = composeAdjacentRangeProofs(context, proofs);
  if (prefix.first !== originalCursor + ONE || prefix.last > requiredThrough) fail("UNCLASSIFIED_GAP_OR_OVERLAP", "Prefix skips original cursor or exceeds target.");
  return Object.freeze({ complete: prefix.last === requiredThrough, cursor: prefix.last, classifiedSlots: prefix.classifiedSlots });
}
export function classifyGenerationPurpose(context: VerifiedRangeContext, sequence: bigint, purpose: GenerationPurpose, preparation?: PreparationPurposeFacts, activeCatchUp = false): PurposeClassification {
  requireContext(context); const item = context.occurrence(sequence), source = context.source();
  const result = (eligible: boolean, reason: string, plannedAction?: "CREATE_WORK" | "CREATE_PERIOD_AND_WORK"): PurposeClassification => Object.freeze({
    eligible, reason, ...(plannedAction ? { plannedAction } : {}), occurrence: item, authorization: "NOT_ASSESSED", persistence: "NOT_PERFORMED" });
  if (purpose !== "ACTIVE_GENERATION" && purpose !== "RESUME_PREPARATION") return fail("INVALID_PURPOSE", "Unknown generation purpose.");
  if (typeof activeCatchUp !== "boolean") return fail("INVALID_PURPOSE", "Explicit boolean catch-up policy required.");
  if (!item) return result(false, "CALENDAR_EXHAUSTED");
  if (purpose === "ACTIVE_GENERATION") {
    const decision = generationEligibility(source, item, context.request.asOfDate, activeCatchUp);
    if (decision.eligible && item.dueDate > context.request.horizon) return result(false, "OUTSIDE_WINDOW");
    return result(decision.eligible, decision.reason, decision.eligible ? decision.action : undefined);
  }
  if (source.lifecycle !== "PAUSED") return result(false, "PLAN_NOT_PAUSED");
  if (!preparation || preparation.phase !== "PREPARING" || context.binding.operationId === null || context.binding.pauseId === null
    || preparation.operationId !== context.binding.operationId || preparation.pauseId !== context.binding.pauseId)
    return result(false, "INVALID_PREPARATION_BINDING");
  entity(preparation.operationId); entity(preparation.pauseId); businessDate(preparation.originalPauseDate);
  if (!source.pauses.some(p => p.from === preparation.originalPauseDate && p.through === null)) return result(false, "INVALID_PREPARATION_BINDING");
  if (!source.assetEligible) return result(false, "ASSET_INELIGIBLE");
  if (item.status === "NOT_APPLICABLE" || item.status === "COMPLETED") return result(false, item.status);
  if (context.pauseUnion.some(p => p.from < item.dueDate && item.dueDate <= p.through)) return result(false, "PAUSE_SKIPPED");
  if (item.dueDate > preparation.originalPauseDate) return result(false, "NOT_RETAINED");
  if (item.works.length) return result(false, "WORK_HISTORY");
  return result(true, "RETAINED_PREPARATION", item.periodId === null ? "CREATE_PERIOD_AND_WORK" : "CREATE_WORK");
}
export function estimateRangeResources(context: VerifiedRangeContext, proofs: readonly ClassificationProof[], plannedPairs = 0): RangeProcessingMetrics {
  requireContext(context);
  if (!Array.isArray(proofs) || proofs.length > 5000) return fail("INVALID_PROOF", "Bounded proof list required.");
  if (!Number.isSafeInteger(plannedPairs) || plannedPairs < 0) return fail("INVALID_BUDGET", "Planned pairs must be a safe nonnegative integer.");
  if (proofs.length) composeAdjacentRangeProofs(context, proofs);
  let slots = ZERO, probes = 0, facts = context.factCount, ranges = 0;
  for (const p of proofs) {
    const d = proofData(context, p); slots += d.last - d.first + ONE;
    if (d.kind === "VIRTUAL_SKIP") { probes += d.metrics.arithmeticProbes; ranges++; facts += d.metrics.examinedFacts; }
  }
  return Object.freeze({ classifiedSlots: slots, examinedFacts: facts, rangeProofs: ranges, arithmeticProbes: probes, plannedPairs });
}

// Prevent a caller from replacing prototype accessors/static producers after
// obtaining an opaque instance. These markers are not a database/auth boundary.
Object.freeze(VerifiedRangeContext.prototype); Object.freeze(VerifiedRangeContext);
Object.freeze(SkipRangeProof.prototype); Object.freeze(SkipRangeProof);
Object.freeze(StoredClassificationProof.prototype); Object.freeze(StoredClassificationProof);
