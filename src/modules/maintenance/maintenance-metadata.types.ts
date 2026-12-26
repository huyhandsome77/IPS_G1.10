import type { BusinessDate, ScheduleRevision } from "./maintenance.types";
export type MetadataUnknownReason = "INCOMPLETE_CONTEXT" | "SEARCH_BUDGET" | "SNAPSHOT_DRIFT" | "INCONSISTENT_FACTS";
export class MetadataIncomplete extends Error {
  constructor(readonly reason: MetadataUnknownReason) { super(reason); this.name = "MetadataIncomplete"; }
}
export interface MetadataBudget {
  readonly pageSize: number;
  readonly maxFacts: number;
  readonly maxQueries: number;
  readonly maxPayloadBytes: number;
  readonly maxCalendarProbes: number;
  readonly maxResidentFacts: number;
  readonly maxDurationMs: number;
  readonly statementTimeoutMs: number;
}
export interface MetadataRequest {
  readonly planId: bigint;
  readonly expectedVersion: bigint;
  readonly expectedRevisionNo: number;
  readonly purpose: "RESUME" | "END";
  readonly operationId?: bigint;
  readonly expectedOperationVersion?: bigint;
}
export interface MetadataBinding {
  readonly planId: bigint;
  readonly assetId: bigint;
  readonly state: "ACTIVE" | "PAUSED";
  readonly version: bigint;
  readonly revisionId: bigint;
  readonly revisionNo: number;
  readonly originalCursor: number;
  readonly purpose: "RESUME" | "END";
  readonly operationId: bigint | null;
  readonly operationVersion: bigint | null;
  readonly pauseId: bigint | null;
  readonly pauseDate: BusinessDate | null;
  readonly today: BusinessDate;
}
export interface MetadataMetrics {
  queries: number;
  rowsReturned: number;
  payloadBytes: number;
  pages: number;
  maxPageSize: number;
  maxResidentFacts: number;
  calendarProbes: number;
  virtualSlots: bigint;
  maxObservedHeapBytes: number;
  maxStatementMs: number;
  elapsedMs: number;
}
export type RevisionFact = ScheduleRevision;
export interface PauseFact {
  readonly id: bigint;
  readonly planId: bigint;
  readonly instant: string; // exact UTC TIMESTAMPTZ(6), never JS Date cursor
  readonly resumedInstant: string | null;
  readonly from: BusinessDate;
  readonly through: BusinessDate | null;
}
export interface PeriodFact {
  readonly id: bigint;
  readonly planId: bigint;
  readonly assetId: bigint;
  readonly revisionId: bigint;
  readonly sequenceNo: number;
  readonly occurrenceIndex: number;
  readonly dueDate: BusinessDate;
  readonly status: "OPEN" | "COMPLETED" | "NOT_APPLICABLE";
  readonly anyHistory: boolean;
  readonly liveId: bigint | null;
  readonly liveStatus: "UNASSIGNED" | "ASSIGNED" | "IN_PROGRESS" | "COMPLETED" | null;
  readonly snapshotsMatch: boolean;
  readonly ownerId: bigint | null;
}
export interface HoleFact { readonly id: bigint; readonly sequenceNo: number; readonly revisionId: bigint; readonly revisionNo: number }
export interface OperationFact {
  readonly id: bigint; readonly planId: bigint; readonly pauseId: bigint; readonly revisionId: bigint;
  readonly baseLockVersion: bigint; readonly rowVersion: bigint; readonly revisionNo: number;
  readonly originalCursor: number; readonly classifiedThrough: number; readonly phase: string;
  readonly pauseDate: BusinessDate; readonly verificationCursor: unknown; readonly certificate: unknown;
}
export interface Page<T, K> {
  readonly completeness: "PARTIAL_PAGE" | "COMPLETE_KEY_RANGE";
  readonly binding: MetadataBinding;
  readonly items: readonly T[];
  readonly next: K | null;
}
export type RevisionKey = Readonly<{ revisionNo: number; id: bigint }>;
export type PauseKey = Readonly<{ instant: string; id: bigint }>;
export type PeriodKey = Readonly<{ sequenceNo: number; id: bigint }>;
