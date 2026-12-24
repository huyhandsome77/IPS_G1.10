import { z } from "zod";
import { businessDate, dayDifference } from "./maintenance.calendar";
import { CreatePlanInput, UpdatePlanInput } from "./maintenance-plan.types";
import { LifecycleInput } from "./maintenance-lifecycle.types";

export const MaintenanceId = z.string().max(19).refine(v => v.length <= 19 && /^[1-9][0-9]*$/.test(v)
  && !/\s/.test(v) && BigInt(v) <= BigInt("9223372036854775807"));
const integer = (max: number, fallback: number) => z.string().max(6).refine(v => /^[1-9][0-9]*$/.test(v)
  && !/\s/.test(v) && Number(v) <= max).transform(Number).default(fallback);
const page = integer(100000, 1), limit = integer(100, 20), text = z.string().trim().min(1).max(100);
const date = z.string().length(10).refine(v => { try { businessDate(v); return true; } catch { return false; } });
const base = { assetId: MaintenanceId.optional(), q: text.optional(), departmentId: MaintenanceId.optional(),
  locationId: MaintenanceId.optional(), categoryId: MaintenanceId.optional() };
const window = { from: date.optional(), to: date.optional() };
const include = z.literal("asset").optional();
export const DueStatusSchema = z.enum(["NOT_DUE", "UPCOMING", "DUE", "OVERDUE", "COMPLETED", "NOT_APPLICABLE"]);
export const PlanListQuery = z.object({ ...base, page, limit, include, status: z.enum(["ACTIVE", "PAUSED", "ENDED"]).optional() }).strict();
export const PlanDetailQuery = z.object({ include, revisionPage: page, revisionLimit: limit, pausePage: page,
  pauseLimit: limit, auditPage: page, auditLimit: limit }).strict();
const validWindow = (v: { from?: string; to?: string }) => v.from === undefined && v.to === undefined || v.from !== undefined && v.to !== undefined && dayDifference(businessDate(v.from), businessDate(v.to)) >= 0 && dayDifference(businessDate(v.from), businessDate(v.to)) <= 365;
export const PeriodListQuery = z.object({ ...base, ...window, page, limit, planId: MaintenanceId.optional(),
  dueStatus: DueStatusSchema.optional(), include }).strict().refine(v => { try { return validWindow(v); } catch { return false; } });
export const ProgressQuery = z.object({ ...base, ...window, planId: MaintenanceId.optional() }).strict().refine(v => { try { return validWindow(v); } catch { return false; } });
export const AssetMaintenanceQuery = z.object({ ...base, page, limit, include,
  dueStatus: z.enum([...DueStatusSchema.options, "NO_PLAN"]).optional() }).strict();
export const PeriodDetailQuery = z.object({ include, workPage: page, workLimit: limit }).strict();
export const EmptyQuery = z.object({}).strict();
// Reuse the Core checklist/calendar/body constraints; strengthen HTTP canonical
// IDs before entering older Core validators (which are intentionally unchanged).
const checklist = CreatePlanInput.shape.checklist.refine(items => items.every(item => !/\s/.test(item.key)));
export const CreatePlanSchema = CreatePlanInput.extend({ assetId: MaintenanceId, anchorDate: date, checklist });
export const UpdatePlanSchema = UpdatePlanInput.safeExtend({ expectedVersion: MaintenanceId, anchorDate: date.optional(), checklist: checklist.optional() });
export const LifecycleSchema = LifecycleInput;
export const MAINTENANCE_BODY_BYTES = 256 * 1024;
