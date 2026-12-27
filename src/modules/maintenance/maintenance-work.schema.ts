import { z } from "zod";
import { AssetMaintenanceQuery, MaintenanceId } from "./maintenance.schema";
import { CreatePlanInput } from "./maintenance-plan.types";
import { businessDate } from "./maintenance.calendar";

// PostgreSQL text and jsonb cannot store the null character in a string.
export const workTextPattern = new RegExp("^[^\\u0000]*$");
const text = (max: number) => z.string().trim().min(1).max(max).regex(workTextPattern);
export const RequestKey = z.string().min(1).max(128).regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]*(?![\s\S])/);
const instant = z.iso.datetime({ offset: true }).refine(v => Number.isFinite(Date.parse(v)));
const date = z.string().length(10).refine(v => { try { businessDate(v); return true; } catch { return false; } });
const scalar = z.union([text(2000), z.number().finite(), z.boolean()]);
const measurement = z.object({ key: text(64), value: scalar, note: text(2000).optional() }).strict();
const uniqueKeys = <T extends { key: string }>(rows: T[]) => new Set(rows.map(r => r.key)).size === rows.length;
export const InspectionInput = z.object({ assetId: MaintenanceId, observedAt: instant, observation: text(10000),
  measurements: z.array(measurement).max(100).refine(uniqueKeys).optional(),
  finding: z.enum(["MAINTENANCE_NEEDED", "REPAIR_NEEDED", "NO_ACTION"]), requestKey: RequestKey }).strict();
export const ConditionWorkInput = z.object({ inspectionId: MaintenanceId, dueDate: date,
  checklist: CreatePlanInput.shape.checklist.refine(items => items.every(item => workTextPattern.test(item.label))),
  reason: text(2000), requestKey: RequestKey }).strict();
export const AssignWorkInput = z.object({ assignedTo: MaintenanceId, expectedWorkVersion: MaintenanceId, reason: text(2000) }).strict();
export const CancelWorkInput = z.object({ expectedWorkVersion: MaintenanceId, reason: text(2000) }).strict();
export const ReplacementInput = z.object({ cancelledWorkId: MaintenanceId, expectedWorkVersion: MaintenanceId,
  reason: text(2000), requestKey: RequestKey }).strict();
export const StartWorkInput = z.object({ expectedWorkVersion: MaintenanceId, recheckEvidence: text(10000).optional() }).strict();
export const ContinueWorkInput = StartWorkInput.extend({ recheckEvidence: text(10000) }).strict();
const resultItem = z.object({ key: text(64), completed: z.boolean(), finding: text(2000).optional(),
  measurement: scalar.optional(), note: text(2000).optional() }).strict();
const resolution = z.object({ sourceResultId: MaintenanceId, disposition: z.enum(["PARTIAL", "RESOLVED"]),
  evidence: text(10000), remaining: text(10000).optional() }).strict()
  .refine(v => v.disposition === "PARTIAL" ? v.remaining !== undefined : v.remaining === undefined);
const resultOutcome = z.enum(["PASSED", "FOLLOW_UP", "REPAIR_REQUIRED"]);
const technicalResult = z.object({ expectedWorkVersion: MaintenanceId, performedAt: instant, content: text(10000),
  items: z.array(resultItem).min(1).max(100).refine(uniqueKeys), outcome: z.enum(["PASSED", "FOLLOW_UP"]),
  conditionAfter: z.enum(["UNKNOWN", "GOOD", "DEGRADED", "BROKEN"]), updateAssetCondition: z.boolean().default(false),
  conditionEvidence: text(10000).optional(), outstanding: text(10000).optional(), defectDescription: text(10000).optional(),
  resolutions: z.array(resolution).max(100).default([]), recheckEvidence: text(10000).optional() }).strict()
  .refine(v => new Set(v.resolutions.map(r => r.sourceResultId)).size === v.resolutions.length)
  .refine(v => !v.updateAssetCondition || v.conditionEvidence !== undefined)
  .refine(v => v.outcome !== "FOLLOW_UP" || v.outstanding !== undefined)
  .refine(v => v.outcome !== "PASSED" || (v.outstanding === undefined && v.defectDescription === undefined));
export const RepairFindingInput = z.object({
  outcome: z.literal("REPAIR_REQUIRED"),
  expectedWorkVersion: MaintenanceId,
  performedAt: instant,
  defectDescription: text(10000),
  content: text(10000).optional(),
  outstanding: text(10000).optional(),
  items: z.array(resultItem).max(0).optional(),
  resolutions: z.array(resolution).max(0).optional(),
  updateAssetCondition: z.literal(false).optional(),
  conditionAfter: z.literal("UNKNOWN").optional(),
}).strict();
export const ResultInput = z.discriminatedUnion("outcome", [technicalResult, RepairFindingInput]);

const integer = (max: number, fallback: number) => z.string().regex(/^[1-9][0-9]{0,5}(?![\s\S])/)
  .refine(v => Number(v) <= max).transform(Number).default(fallback);
const page = integer(100000, 1), limit = integer(100, 20);
const window = { from: date.optional(), to: date.optional() };
const ordered = (q: { from?: string; to?: string }) => !(q.from && q.to) || q.from <= q.to;
const assetProfileFilters = AssetMaintenanceQuery.pick({ q: true, departmentId: true, locationId: true, categoryId: true }).shape;
const profileSearch = { ...assetProfileFilters, q: assetProfileFilters.q.unwrap().regex(workTextPattern).optional() };
const source = z.enum(["PERIODIC", "CONDITION"]);
export const WorkListQuery = z.object({ page, limit, assetId: MaintenanceId.optional(), source: source.optional(),
  status: z.enum(["UNASSIGNED", "ASSIGNED", "IN_PROGRESS", "COMPLETED", "CANCELLED"]).optional(),
  assignedTo: MaintenanceId.optional(), ...window, ...profileSearch, include: z.literal("asset").optional() }).strict().refine(ordered);
export const InspectionListQuery = z.object({ page, limit, assetId: MaintenanceId.optional(), ...window }).strict().refine(ordered);
export const WorkDetailQuery = z.object({ auditPage: page, auditLimit: limit, include: z.literal("asset").optional() }).strict();
export const ResultListQuery = z.object({ page, limit, workId: MaintenanceId.optional(), assetId: MaintenanceId.optional(), ...window }).strict()
  .refine(q => q.workId !== undefined || q.assetId !== undefined).refine(ordered);
export const AssetResultHistoryQuery = z.object({ page, limit, ...window, ...profileSearch,
  outcome: resultOutcome.optional(), source: source.optional(), assignedTo: MaintenanceId.optional() })
  .strict().refine(ordered);
export const WorkResultHistoryQuery = AssetResultHistoryQuery.safeExtend({ assetId: MaintenanceId.optional() });
