import type { BusinessDate, Occurrence, ScheduleRevision } from "./maintenance.types";
import type { VerifiedRangeContext, SkipRangeProof, StoredClassificationProof } from "./maintenance.range";
export type RangeLoadState = "VERIFIED" | "PARTIAL" | "UNKNOWN";
export interface RangeSnapshotBinding {
  readonly planId: bigint;
  readonly revisionId: bigint;
  readonly revisionNo: number;
  readonly baseLockVersion: bigint;
  readonly originalCursor: bigint;
  readonly pauseId: bigint | null;
  readonly operationId: bigint | null;
}
export interface RangeRequest {
  readonly first: bigint;
  readonly last: bigint;
  readonly asOfDate: BusinessDate;
  readonly horizon: BusinessDate;
}
export type RangeSentinel = Readonly<{ kind: "NEXT"; sequenceNo: bigint } | { kind: "NONE_WITHIN_RANGE"; through: bigint }>;
export interface RangeFacts {
  readonly snapshot: RangeSnapshotBinding;
  readonly requestedFirst: bigint;
  readonly requestedLast: bigint;
  readonly owner: ScheduleRevision;
  readonly ownerThrough: bigint;
  readonly inheritedRankBefore: bigint;
  readonly nextRevision: RangeSentinel;
  readonly nextMaterialized: RangeSentinel;
  readonly nextInheritedHole: RangeSentinel;
  readonly pauseUnion: readonly Readonly<{ from: BusinessDate; through: BusinessDate }>[];
  readonly horizon: BusinessDate;
  readonly coordinateLimit: bigint;
  readonly sentinels: Readonly<{ revisionsComplete: true; inheritedRankComplete: true; periodsComplete: true; workHistoryComplete: true; pauseUnionComplete: true }>;
  readonly provenance: "COMPLETE_IN_MEMORY_CONTEXT_ONLY";
  readonly databaseCompleteness: "NOT_ESTABLISHED";
}
export type RangeLoadResult = Readonly<{ state: "VERIFIED"; context: VerifiedRangeContext } | { state: "PARTIAL" | "UNKNOWN"; reason: string }>;
export interface RangeProcessingMetrics {
  readonly classifiedSlots: bigint;
  // Complete-input fact charges (one initial validation + one per range proof),
  // not total CPU comparisons, query count, bytes or instrumented DB row visits.
  readonly examinedFacts: number;
  readonly rangeProofs: number;
  // Calendar binary-search comparisons; legacy full-context validation/mapping
  // work is not instrumented by this field.
  readonly arithmeticProbes: number;
  readonly plannedPairs: number;
}
export interface SkipRangeData {
  readonly kind: "VIRTUAL_SKIP";
  readonly first: bigint;
  readonly last: bigint;
  readonly revisionId: bigint;
  readonly firstK: bigint;
  readonly lastK: bigint;
  readonly inheritedRankBefore: bigint;
  readonly pauseFrom: BusinessDate;
  readonly pauseThrough: BusinessDate;
  readonly binding: RangeSnapshotBinding;
  readonly boundaries: RangeFacts;
  readonly metrics: RangeProcessingMetrics;
}
export interface StoredClassificationData {
  readonly kind: "TERMINAL_HISTORY" | "NOT_APPLICABLE" | "WORK_HISTORY_GUARD" | "MATERIALIZED_APPLICABLE";
  readonly first: bigint;
  readonly last: bigint;
  readonly revisionId: bigint;
  readonly periodId: bigint;
  readonly obligationResolved: boolean;
  readonly binding: RangeSnapshotBinding;
}
export type ClassificationProof = SkipRangeProof | StoredClassificationProof;
export type GenerationPurpose = "ACTIVE_GENERATION" | "RESUME_PREPARATION";
export interface PreparationPurposeFacts {
  readonly operationId: bigint;
  readonly pauseId: bigint;
  readonly originalPauseDate: BusinessDate;
  readonly phase: "PREPARING";
}
export type PurposeClassification = Readonly<{
  eligible: boolean;
  reason: string;
  plannedAction?: "CREATE_WORK" | "CREATE_PERIOD_AND_WORK";
  occurrence: Occurrence | null;
  authorization: "NOT_ASSESSED";
  persistence: "NOT_PERFORMED";
}>;

// Documentation-level compatibility contract for future End range traversal.
// A Resume-range proof is deliberately not a GlobalEndProof constructor.
export type BoundedEndAssessmentDesign =
  | Readonly<{ status: "BLOCKED"; reason: "IN_PROGRESS" | "OUTSTANDING_OBLIGATION" }>
  | Readonly<{ status: "NO_BLOCKER_IN_COMPLETE_CONTEXT"; coverage: "COMPLETE_GLOBAL_OBLIGATIONS" }>
  | Readonly<{ status: "UNKNOWN"; reason: "INCOMPLETE_CONTEXT" | "SEARCH_BUDGET" | "SNAPSHOT_DRIFT" }>;

// Raw arithmetic only. Neither rank nor absence of holes is certified here.
export interface RankedGapInput {
  readonly effectiveSequenceNo: bigint;
  readonly firstOccurrenceIndex: bigint;
  readonly first: bigint;
  readonly last: bigint;
  readonly inheritedRankBefore: bigint;
}
export interface VirtualGapCalculationInput {
  readonly revision: ScheduleRevision;
  readonly gap: RankedGapInput;
  readonly pause: Readonly<{ from: BusinessDate; through: BusinessDate }>;
  readonly asOfDate: BusinessDate;
  readonly horizon: BusinessDate;
  readonly endedOn: BusinessDate | null;
}
export interface VirtualGapCalculationResult {
  readonly trust: "UNVERIFIED_CALCULATION";
  readonly first: bigint;
  readonly last: bigint;
  readonly firstK: bigint;
  readonly lastK: bigint;
  readonly inheritedRankBefore: bigint;
  readonly pauseFrom: BusinessDate;
  readonly pauseThrough: BusinessDate;
  readonly arithmeticProbes: number;
}
