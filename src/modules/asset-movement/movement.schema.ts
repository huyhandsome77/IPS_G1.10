import { z } from "zod";
import { ConditionSchema, IdSchema, ReceiptSchema, TimestampSchema } from "../asset-allocation/allocation.schema";

export { ConditionSchema, IdSchema, ReceiptSchema, TimestampSchema };

export const AssetCodeParamSchema = z.string().trim().min(1).max(50);

const requiredReason = z.string().trim().min(1, "Reason is required").max(1000);
const optionalNote = z.string().trim().min(1).max(1000).nullable().optional();

export const InspectionInputSchema = z.object({
  result: z.enum(["ELIGIBLE_FOR_TRANSFER", "NOT_ELIGIBLE"]),
  note: optionalNote,
}).strict();

export const PhysicalVerificationSchema = z.object({
  verifiedAtSource: z.literal(true),
  observedCondition: ConditionSchema,
  note: z.string().trim().min(1).max(1000),
}).strict();

export const ExceptionCategorySchema = z.enum([
  "RECEIVER_LOCKED",
  "RECEIVER_PERMISSION_REVOKED",
  "RECEIVER_INELIGIBLE",
]);

export const BusinessStateSchema = z.enum([
  "AWAITING_HANDOVER",
  "AWAITING_RECEIPT",
  "AWAITING_RECONCILIATION",
  "COMPLETED",
  "CANCELLED",
]);

const pagination = {
  page: z.coerce.number().int().min(1).max(1000000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
};
const dateRange = {
  fromDate: TimestampSchema.optional(),
  toDate: TimestampSchema.optional(),
};
const statusSchema = z.enum(["DRAFT", "PENDING", "COMPLETED", "CANCELLED"]);
const receiptResultSchema = z.enum(["RECEIVED", "NOT_RECEIVED"]);

// API-01 & API-06
export const MovementEligibleQuerySchema = z.object({
  ...pagination,
  search: z.string().trim().max(200).optional(),
  categoryId: IdSchema.optional(),
  modelId: IdSchema.optional(),
  departmentId: IdSchema.optional(),
  locationId: IdSchema.optional(),
  custodianId: IdSchema.optional(),
  conditionStatus: ConditionSchema.optional(),
}).strict();

// API-02: POST /api/transfers (always creates DRAFT; allocationType forbidden)
export const CreateTransferSchema = z.object({
  assetId: IdSchema,
  departmentId: IdSchema.nullable(),
  custodianId: IdSchema,
  expectedReceiverId: IdSchema.optional(),
  locationId: IdSchema,
  expectedHandoverAt: TimestampSchema.nullable().optional(),
  reason: requiredReason,
  note: optionalNote,
}).strict();

// API-15: PATCH /api/transfers/{id} (DRAFT only; assetId & allocationType forbidden)
export const PatchTransferSchema = z.object({
  departmentId: IdSchema.nullable().optional(),
  custodianId: IdSchema.optional(),
  expectedReceiverId: IdSchema.optional(),
  locationId: IdSchema.optional(),
  expectedHandoverAt: TimestampSchema.nullable().optional(),
  reason: requiredReason.optional(),
  note: optionalNote,
}).strict().refine((v) => Object.keys(v).length > 0, "At least one field is required");

// API-16: POST /api/transfers/{id}/deliver
export const DeliverTransferSchema = z.object({
  handoverBy: IdSchema,
  expectedHandoverAt: TimestampSchema,
  inspection: InspectionInputSchema.nullable().optional(),
}).strict();

// API-07: POST /api/recoveries (always creates DRAFT; allocationType & custodianId forbidden)
export const CreateRecoverySchema = z.object({
  assetId: IdSchema,
  departmentId: IdSchema.nullable(),
  locationId: IdSchema,
  expectedReceiverId: IdSchema,
  expectedHandoverAt: TimestampSchema,
  reason: requiredReason,
  note: optionalNote,
}).strict();

// API-18: PATCH /api/recoveries/{id} (DRAFT only; assetId & custodianId forbidden)
export const PatchRecoverySchema = z.object({
  departmentId: IdSchema.nullable().optional(),
  locationId: IdSchema.optional(),
  expectedReceiverId: IdSchema.optional(),
  expectedHandoverAt: TimestampSchema.optional(),
  reason: requiredReason.optional(),
  note: optionalNote,
}).strict().refine((v) => Object.keys(v).length > 0, "At least one field is required");

// API-19: POST /api/recoveries/{id}/deliver
export const DeliverRecoverySchema = z.object({
  handoverBy: IdSchema,
  expectedHandoverAt: TimestampSchema,
}).strict();

// API-17 & API-20: POST /api/{transfers|recoveries}/{id}/cancel
export const CancelMovementSchema = z.object({
  reason: requiredReason,
  exceptionCategory: ExceptionCategorySchema.optional(),
  physicalVerification: PhysicalVerificationSchema.optional(),
}).strict();

// API-21: POST /api/movements/{id}/reconcile
export const ReconcileMovementSchema = z.object({
  verifiedAtSource: z.literal(true),
  observedCondition: ConditionSchema,
  note: z.string().trim().min(1).max(1000),
}).strict();

// API-11: POST /api/assets/{assetCode}/location-change
export const LocationChangeSchema = z.object({
  locationId: IdSchema,
  reason: requiredReason,
}).strict();

// API-03 & API-08: GET /api/{transfers|recoveries}
export const MovementListQuerySchema = z.object({
  ...pagination,
  ...dateRange,
  search: z.string().trim().max(200).optional(),
  assetId: IdSchema.optional(),
  assetCode: AssetCodeParamSchema.optional(),
  status: statusSchema.optional(),
  receiptResult: receiptResultSchema.optional(),
  businessState: BusinessStateSchema.optional(),
  departmentId: IdSchema.optional(),
  custodianId: IdSchema.optional(),
}).strict().refine((v) => !v.fromDate || !v.toDate || new Date(v.fromDate) < new Date(v.toDate), "fromDate must precede toDate");

// API-12 & API-13: GET /api/assets/{assetCode}/{transfer|recovery}-history
export const MovementHistoryQuerySchema = z.object({
  ...pagination,
  ...dateRange,
  status: statusSchema.optional(),
  sortOrder: z.enum(["asc", "desc"]).default("desc"),
}).strict().refine((v) => !v.fromDate || !v.toDate || new Date(v.fromDate) < new Date(v.toDate), "fromDate must precede toDate");

// API-14: GET /api/assets/{assetCode}/movement-history (rejects RETIREMENT)
export const UnifiedMovementHistoryQuerySchema = z.object({
  ...pagination,
  ...dateRange,
  status: statusSchema.optional(),
  sortOrder: z.enum(["asc", "desc"]).default("desc"),
  transactionType: z.enum(["ALLOCATION", "TRANSFER", "RECOVERY", "LOCATION_CHANGE"]).optional(),
}).strict().refine((v) => !v.fromDate || !v.toDate || new Date(v.fromDate) < new Date(v.toDate), "fromDate must precede toDate");

// API-22: GET /api/movements/options
export const MovementOptionsQuerySchema = z.object({
  operation: z.enum(["TRANSFER", "RECOVERY", "LOCATION_CHANGE"]),
  target: z.enum(["deliverers", "receivers", "departments", "locations", "warehouses"]),
  assetId: IdSchema.optional(),
  departmentId: IdSchema.optional(),
  search: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).max(1000000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
}).strict();

export type MovementEligibleQuery = z.infer<typeof MovementEligibleQuerySchema>;
export type CreateTransferInput = z.infer<typeof CreateTransferSchema>;
export type PatchTransferInput = z.infer<typeof PatchTransferSchema>;
export type DeliverTransferInput = z.infer<typeof DeliverTransferSchema>;
export type CreateRecoveryInput = z.infer<typeof CreateRecoverySchema>;
export type PatchRecoveryInput = z.infer<typeof PatchRecoverySchema>;
export type DeliverRecoveryInput = z.infer<typeof DeliverRecoverySchema>;
export type CancelMovementInput = z.infer<typeof CancelMovementSchema>;
export type ReconcileMovementInput = z.infer<typeof ReconcileMovementSchema>;
export type LocationChangeInput = z.infer<typeof LocationChangeSchema>;
export type MovementListQuery = z.infer<typeof MovementListQuerySchema>;
export type MovementHistoryQuery = z.infer<typeof MovementHistoryQuerySchema>;
export type UnifiedMovementHistoryQuery = z.infer<typeof UnifiedMovementHistoryQuerySchema>;
export type MovementOptionsQuery = z.infer<typeof MovementOptionsQuerySchema>;
