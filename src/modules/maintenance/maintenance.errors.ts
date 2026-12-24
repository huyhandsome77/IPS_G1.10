export type ScheduleErrorCode =
  | "INVALID_DATE" | "INVALID_INSTANT" | "INVALID_INTERVAL" | "INDEX_OUT_OF_RANGE"
  | "CALENDAR_EXHAUSTED" | "INCOMPLETE_CONTEXT" | "INCONSISTENT_CONTEXT"
  | "REVISION_CONFLICT" | "PROJECTION_LIMIT" | "STALE_CONTINUATION";

// Domain errors have no HTTP or storage dependency. Boundary adapters map them.
export class ScheduleDomainError extends Error {
  constructor(readonly code: ScheduleErrorCode, message: string) {
    super(message);
    this.name = "ScheduleDomainError";
  }
}

export function scheduleError(code: ScheduleErrorCode, message: string): never {
  throw new ScheduleDomainError(code, message);
}
