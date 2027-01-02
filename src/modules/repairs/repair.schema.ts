import { z } from "zod";

export const RepairId = z.string().regex(/^[1-9]\d{0,18}$/).refine(value =>
  value.trim() === value && /^[1-9]\d{0,18}$/.test(value) && BigInt(value) <= BigInt("9223372036854775807"));
export const RequestKey = z.string().regex(/^[\x21-\x7e]{1,128}(?![\s\S])/);
export const openStatuses = ["WAITING", "IN_PROGRESS", "PAUSED"] as const;
export const priorities = ["URGENT", "HIGH", "NORMAL"] as const;
export const outcomes = ["REPAIRED", "NO_FAULT_FOUND", "UNRESOLVED"] as const;
export const conditions = ["UNKNOWN", "GOOD", "DEGRADED", "BROKEN"] as const;
export type RepairCondition = typeof conditions[number];
const word = (max: number) => z.string().trim().min(1).max(max).refine(value => !value.includes("\0"));
const instant = z.iso.datetime({ offset: true }).transform(value => new Date(value).toISOString());
const assessmentTimeParts = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?(Z|[+-]\d{2}:\d{2})$/;
export const AssessmentInstant = z.iso.datetime({ offset: false, precision: 6 }).refine(value => !value.startsWith("0000"));
const assessmentInstant = z.iso.datetime({ offset: true }).transform((value, ctx) => {
  const parts = assessmentTimeParts.exec(value);
  if (!parts || value.startsWith("0000")) {
    ctx.addIssue({ code: "custom", message: "Thời điểm đánh giá phải có múi giờ và tối đa 6 chữ số thập phân." });
    return z.NEVER;
  }
  const [, seconds, fraction = "", offset] = parts;
  // Convert only the whole second to UTC. The fraction never passes through Date.
  const utc = new Date(seconds + offset).toISOString();
  return `${utc.slice(0, -5)}.${fraction.padEnd(6, "0")}Z`;
}).pipe(AssessmentInstant);
const civilDate = z.iso.date();
const reason = word(1000);
const version = { expectedVersion: RepairId };
const report = { description: word(2000), detectedAt: instant.optional(), reporterName: word(200).optional(), reporterUserId: RepairId.optional() };
const oneReporter = (data: { reporterName?: string; reporterUserId?: string }) => !data.reporterName || !data.reporterUserId;
export const Create = z.strictObject({
  ...report, assetId: RepairId, mode: z.enum(["WAIT", "START"]).default("WAIT"),
  priority: z.enum(priorities).default("NORMAL"), assigneeId: RepairId.nullable().optional(), previousRepairId: RepairId.nullable().optional(),
}).refine(oneReporter).refine(data => data.mode !== "START" || !data.assigneeId, { path: ["assigneeId"] });
export const Versioned = z.strictObject(version);
export const Assign = z.strictObject({ ...version, assigneeId: RepairId, reason: reason.optional() });
export const Pause = z.strictObject({
  ...version, mode: z.enum(["NORMAL", "HANDOVER"]).default("NORMAL"), reason, remainingWork: word(2000),
  reviewDate: civilDate.nullable().optional(), technicalActivityDeclared: z.boolean().default(false),
});
export const Resume = z.strictObject({ ...version, handoverCheck: word(2000).optional() });
export const Cancel = z.strictObject({ ...version, reason });
export const Reset = z.strictObject({ ...version, reason, noTechnicalActivity: z.literal(true), verificationEvidence: word(2000) });
export const Edit = z.strictObject({
  ...version, description: word(2000).optional(), detectedAt: instant.optional(), priority: z.enum(priorities).optional(), reason,
}).refine(data => data.description !== undefined || data.detectedAt !== undefined || data.priority !== undefined);
export const ReviewDate = z.strictObject({ ...version, reviewDate: civilDate.nullable(), coordinationNote: word(2000).optional(), reason });
export const Observe = z.strictObject({ ...version, ...report }).refine(oneReporter);
export const Exclude = z.strictObject({ ...version, reason, duplicateOfId: RepairId.optional() });

const dispositions = ["RESOLVED", "NOT_CONFIRMED", "UNRESOLVED"] as const;
const evidence = word(16 * 1024);
export const ConfirmResult = z.strictObject({
  ...version,
  expectedAssetVersion: RepairId,
  content: word(4000),
  outcome: z.enum(outcomes),
  hasRepairActivity: z.boolean(),
  functionalCheckPassed: z.boolean(),
  observationDispositions: z.array(z.strictObject({
    observationId: RepairId, disposition: z.enum(dispositions), evidence,
  })),
  assessment: z.discriminatedUnion("mode", [
    z.strictObject({ mode: z.literal("NEW"), conditionAfter: z.enum(["GOOD", "DEGRADED", "BROKEN"]), assessedAt: assessmentInstant, evidence }),
    z.strictObject({ mode: z.literal("KEEP"), reason }),
  ]),
  notes: z.string().trim().max(2000).refine(value => !value.includes("\0")).optional(),
});
export type ConfirmResultInput = z.output<typeof ConfirmResult>;

const integer = (max: number, fallback: number) => z.string().regex(/^[1-9]\d{0,5}$/).transform(Number)
  .pipe(z.number().int().max(max)).optional().transform(value => value ?? fallback);
const flag = z.enum(["true", "false"]).transform(value => value === "true").optional();
const historyFilters = {
  page: integer(100000, 1), limit: integer(100, 20),
  status: z.enum([...openStatuses, "CLOSED", "CANCELLED"]).optional(),
  outcome: z.enum(outcomes).optional(), priority: z.enum(priorities).optional(),
  detectedFrom: civilDate.optional(), detectedTo: civilDate.optional(),
};
const validHistoryFilters = (data: z.output<z.ZodObject<typeof historyFilters>>) =>
  (!data.outcome || !data.status || data.status === "CLOSED") &&
  (!data.detectedFrom || !data.detectedTo || data.detectedFrom <= data.detectedTo);
export const AssetHistory = z.strictObject(historyFilters).refine(validHistoryFilters);
export const List = z.strictObject({
  ...historyFilters, q: word(100).optional(), assetId: RepairId.optional(),
  assigneeId: RepairId.optional(), mine: flag, unassigned: flag, needsCoordination: flag,
  reviewDateFrom: civilDate.optional(), reviewDateTo: civilDate.optional(),
}).refine(data => !(data.unassigned === true && (data.assigneeId || data.mine)) && !(data.assigneeId && data.mine))
  .refine(validHistoryFilters)
  .refine(data => !data.reviewDateFrom || !data.reviewDateTo || data.reviewDateFrom <= data.reviewDateTo);
export const Detail = z.strictObject({ auditPage: integer(100000, 1), auditLimit: integer(100, 20) });
export const Empty = z.strictObject({});
export type CreateInput = z.output<typeof Create>;
export type ListInput = z.output<typeof List>;
