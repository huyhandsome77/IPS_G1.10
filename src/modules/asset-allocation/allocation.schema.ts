import { z } from "zod";

export const IdSchema = z.string().regex(/^[1-9]\d{0,18}$/).refine(
  (value) => /^[1-9]\d{0,18}$/.test(value) && BigInt(value) <= BigInt("9223372036854775807"), "ID exceeds PostgreSQL BIGINT",
);
export const ConditionSchema = z.enum(["GOOD", "DEGRADED", "BROKEN", "UNKNOWN"]);
export const TimestampSchema = z.iso.datetime({ offset: true });
const fields = {
  assetId: IdSchema,
  allocationType: z.enum(["DEPARTMENT", "INDIVIDUAL"]),
  departmentId: IdSchema.nullable().optional(),
  custodianId: IdSchema,
  locationId: IdSchema,
  reason: z.string().trim().max(2000).nullable().optional(),
  handoverBy: IdSchema.nullable().optional(),
  expectedHandoverAt: TimestampSchema.nullable().optional(),
};
export const AllocationFieldsSchema = z.object(fields).strict().superRefine((v, ctx) => {
  if (v.allocationType === "DEPARTMENT" && !v.departmentId)
    ctx.addIssue({ code: "custom", path: ["departmentId"], message: "Department is required" });
});
export const CreateAllocationSchema = z.object({ ...fields, mode: z.enum(["SUBMIT", "DRAFT"]).default("SUBMIT") })
  .strict().superRefine((v, ctx) => {
    if (v.allocationType === "DEPARTMENT" && !v.departmentId)
      ctx.addIssue({ code: "custom", path: ["departmentId"], message: "Department is required" });
    if (v.mode === "SUBMIT") {
      for (const key of ["handoverBy", "expectedHandoverAt"] as const)
        if (!v[key]) ctx.addIssue({ code: "custom", path: [key], message: "Required for submission" });
    }
  });
export const PatchAllocationSchema = z.object({
  allocationType: fields.allocationType.optional(), departmentId: fields.departmentId,
  custodianId: fields.custodianId.optional(), locationId: fields.locationId.optional(),
  reason: fields.reason, handoverBy: fields.handoverBy, expectedHandoverAt: fields.expectedHandoverAt,
}).strict().refine((v) => Object.keys(v).length > 0, "At least one field is required");
export const HandoverSchema = z.object({
  allocationId: IdSchema, handoverBy: IdSchema, expectedHandoverAt: TimestampSchema,
}).strict();
export const ReceiptSchema = z.object({
  result: z.enum(["RECEIVED", "NOT_RECEIVED"]), conditionAfter: ConditionSchema.nullable().optional(),
  note: z.string().trim().max(2000).nullable().optional(),
}).strict().superRefine((v, ctx) => {
  if (v.result === "RECEIVED" && !v.conditionAfter)
    ctx.addIssue({ code: "custom", path: ["conditionAfter"], message: "Observed condition is required" });
  if (v.result === "NOT_RECEIVED" && !v.note)
    ctx.addIssue({ code: "custom", path: ["note"], message: "RECEIPT_NOTE_REQUIRED" });
});
const page = {
  page: z.coerce.number().int().min(1).max(1000000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
};
const dates = { fromDate: TimestampSchema.optional(), toDate: TimestampSchema.optional() };
const status = z.enum(["DRAFT", "PENDING", "COMPLETED", "CANCELLED"]);
export const EligibleQuerySchema = z.object({ ...page, search: z.string().trim().max(200).optional(),
  categoryId: IdSchema.optional(), modelId: IdSchema.optional(), locationId: IdSchema.optional(),
  conditionStatus: ConditionSchema.optional(),
}).strict();
export const AllocationQuerySchema = z.object({ ...page, ...dates,
  search: z.string().trim().max(200).optional(), assetId: IdSchema.optional(),
  assetCode: z.string().trim().min(1).max(50).optional(), status: status.optional(),
  allocationType: fields.allocationType.optional(), departmentId: IdSchema.optional(),
  custodianId: IdSchema.optional(), receiptResult: z.enum(["RECEIVED", "NOT_RECEIVED"]).optional(),
}).strict().refine((v) => !v.fromDate || !v.toDate || new Date(v.fromDate) < new Date(v.toDate), "fromDate must precede toDate");
export const HistoryQuerySchema = z.object({ ...page, ...dates, status: status.optional(),
  sortOrder: z.enum(["asc", "desc"]).default("desc"),
}).strict().refine((v) => !v.fromDate || !v.toDate || new Date(v.fromDate) < new Date(v.toDate), "fromDate must precede toDate");
export const AssetSearchSchema = z.object({
  ...page,
  assetCode: z.string().trim().min(1).max(50).optional(),
  search: z.string().trim().max(200).optional(), departmentId: IdSchema.optional(),
  custodianId: IdSchema.optional(), locationId: IdSchema.optional(),
  allocationStatus: z.enum(["UNALLOCATED", "PENDING_RECEIPT", "ALLOCATED"]).optional(),
}).strict();
// Only an empty query or exactly one assetCode parameter uses legacy behavior.
// Every other combination goes through scoped search and strict validation.
export function isFilteredAssetSearch(params: URLSearchParams): boolean {
  return params.size > 0 && !(params.size === 1 && params.has("assetCode"));
}
export type CreateAllocation = z.infer<typeof CreateAllocationSchema>;
export type AllocationFields = z.infer<typeof AllocationFieldsSchema>;
export type PatchAllocation = z.infer<typeof PatchAllocationSchema>;
export type Handover = z.infer<typeof HandoverSchema>;
export type Receipt = z.infer<typeof ReceiptSchema>;
export type AllocationQuery = z.infer<typeof AllocationQuerySchema>;
export type EligibleQuery = z.infer<typeof EligibleQuerySchema>;
export type HistoryQuery = z.infer<typeof HistoryQuerySchema>;
