export type BusinessDate = string & { readonly businessDate: unique symbol };
// Prisma Int coordinates are represented as bigint internally, bounded explicitly.
export type GlobalSequence = bigint;
export type LocalOccurrenceIndex = bigint;
export type IntervalUnit = "DAY" | "WEEK" | "MONTH" | "YEAR";
export interface MaintenanceInterval { readonly value: number; readonly unit: IntervalUnit }
export interface RevisionBoundary {
  readonly effectiveSequenceNo: GlobalSequence;
  readonly firstOccurrenceIndex: LocalOccurrenceIndex;
}
export interface ScheduleRevision extends RevisionBoundary {
  readonly id: bigint;
  readonly planId: bigint;
  readonly revisionNo: number;
  readonly anchorDate: BusinessDate;
  readonly interval: MaintenanceInterval;
  readonly effectiveFrom: BusinessDate;
}
export type PlanLifecycle = "ACTIVE" | "PAUSED" | "ENDED";
export type PeriodLifecycle = "OPEN" | "COMPLETED" | "NOT_APPLICABLE";
export type WorkLifecycle = "UNASSIGNED" | "ASSIGNED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
export interface PeriodWork {
  readonly id: bigint;
  readonly status: WorkLifecycle;
  readonly dueDate: BusinessDate;
}
export interface MaterializedPeriod {
  readonly id: bigint;
  readonly planId: bigint;
  readonly revisionId: bigint;
  readonly sequenceNo: GlobalSequence;
  readonly occurrenceIndex: LocalOccurrenceIndex;
  readonly dueDate: BusinessDate;
  readonly status: PeriodLifecycle;
  // Complete history, including CANCELLED. Missing history is not an empty list.
  readonly works: readonly PeriodWork[];
}
export interface PauseRange { readonly from: BusinessDate; readonly through: BusinessDate | null }
export interface Tombstone { readonly sequenceNo: GlobalSequence; readonly revisionId: bigint }
export type DueStatus = "NOT_DUE" | "UPCOMING" | "DUE" | "OVERDUE" | "COMPLETED" | "NOT_APPLICABLE";
export interface ScheduleContext {
  readonly planId: bigint;
  readonly lifecycle: PlanLifecycle;
  readonly endedOn: BusinessDate | null;
  readonly assetEligible: boolean;
  readonly metadataComplete: boolean;
  readonly revisions: readonly ScheduleRevision[];
  readonly periods: readonly MaterializedPeriod[];
  readonly pauses: readonly PauseRange[];
}
export interface ProjectionWindow { readonly from: BusinessDate; readonly through: BusinessDate }
export interface ProjectionBudget { readonly maxExamined: number; readonly maxResults: number }
export interface Occurrence {
  readonly planId: bigint;
  readonly revisionId: bigint;
  readonly revisionNo: number;
  readonly sequenceNo: GlobalSequence;
  readonly occurrenceIndex: LocalOccurrenceIndex;
  readonly dueDate: BusinessDate;
  readonly periodId: bigint | null;
  readonly status: PeriodLifecycle;
  readonly works: readonly PeriodWork[];
}
export interface ProjectionCoordinate { readonly dueDate: BusinessDate; readonly sequenceNo: GlobalSequence }
export interface ProjectionContinuation {
  // Exact canonical input binding, internal only; neither a token nor a capability.
  readonly binding: string;
  readonly after: ProjectionCoordinate;
}
export interface ProjectionResult {
  readonly items: readonly (Occurrence & { readonly dueStatus: DueStatus })[];
  readonly examined: number;
  readonly complete: boolean;
  readonly calendarExhausted: boolean;
  readonly continuation: ProjectionContinuation | null;
}
