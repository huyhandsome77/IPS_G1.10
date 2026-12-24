import type { z } from "zod";
import type { PeriodListQuery, ProgressQuery, AssetMaintenanceQuery, PeriodDetailQuery } from "./maintenance.schema";
import { AppError } from "../../lib/errors";
import { businessDate, dateFromDay, dayDifference, dayNumber, MAX_DATE } from "./maintenance.calendar";
import type { BusinessDate, DueStatus } from "./maintenance.types";

export type PeriodQuery = z.infer<typeof PeriodListQuery>;
export type ProgressFilter = z.infer<typeof ProgressQuery>;
export type AssetQuery = z.infer<typeof AssetMaintenanceQuery>;
export type PeriodDetailFilter = z.infer<typeof PeriodDetailQuery>;
export type CommonFilter = Pick<ProgressFilter, "assetId" | "planId" | "departmentId" | "locationId" | "categoryId" | "q">;
export const QUERY_LIMITS = Object.freeze({ plans: 1000, occurrences: 50000, metadata: 5000 });
export class MaintenanceQueryBudgetError extends AppError {
  constructor(readonly budget: "PLANS" | "OCCURRENCES" | "METADATA") {
    super("Maintenance query exceeds its budget; narrow the filters/window.", 400, "VALIDATION_ERROR");
  }
}
export function queryWindow(q: { from?: string; to?: string }, today: BusinessDate) {
  if ((q.from === undefined) !== (q.to === undefined)) throw new AppError("Both from and to are required.", 400, "VALIDATION_ERROR");
  const from = q.from ? businessDate(q.from) : dateFromDay(Math.max(1, dayNumber(today) - 30));
  const to = q.to ? businessDate(q.to) : dateFromDay(Math.min(dayNumber(MAX_DATE), dayNumber(today) + 30));
  if (dayDifference(from, to) < 0 || dayDifference(from, to) > 365) throw new AppError("Date window must contain 1..366 days.", 400, "VALIDATION_ERROR");
  return { from, to };
}
export const pagination = (page: number, limit: number, total: number) => ({ page, limit, total, totalPages: Math.ceil(total / limit) });
export const statusCounts = (): Record<DueStatus, number> => ({ NOT_DUE: 0, UPCOMING: 0, DUE: 0, OVERDUE: 0, COMPLETED: 0, NOT_APPLICABLE: 0 });

export interface AssetSchedule {
  assetId: string; planId: string | null; planStatus: string; nextDueDate: BusinessDate | null;
  nextFutureDueDate: BusinessDate | null; dueStatus: DueStatus | "NO_PLAN" | null;
  hasOutstandingObligations: boolean; asset: object | null;
}
