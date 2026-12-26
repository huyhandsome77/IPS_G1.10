import { z } from "zod";
import type { Prisma, MaintenancePlan, MaintenancePlanRevision, MaintenancePeriod, MaintenancePause, MaintenanceWork } from "@prisma/client";
import { AppError } from "../../lib/errors";
import { businessDate, coordinate } from "./maintenance.calendar";

export type MaintenanceTx = Prisma.TransactionClient;
export type PlanRows = { plan: MaintenancePlan; revisions: MaintenancePlanRevision[]; periods: MaintenancePeriod[]; pauses: MaintenancePause[]; works: MaintenanceWork[] };
export type Actor = { readonly id: bigint };
const text = (max: number) => z.string().trim().min(1).max(max);
const decimal = z.string().regex(/^[1-9][0-9]{0,18}$/).refine(v => BigInt(v) <= BigInt("9223372036854775807"));
const date = z.string().refine(v => { try { businessDate(v); return true; } catch { return false; } });
const interval = z.number().int().min(1).max(1000);
const unit = z.enum(["DAY", "WEEK", "MONTH", "YEAR"]);
const checklist = z.array(z.object({ key: z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,63}$/), label: text(500),
  required: z.boolean(), measurementRequired: z.boolean() }).strict()).min(1).max(100)
  .refine(items => new Set(items.map(i => i.key)).size === items.length);
export const CreatePlanInput = z.object({ assetId: decimal, name: text(200), anchorDate: date,
  intervalValue: interval, intervalUnit: unit, checklist }).strict();
export const UpdatePlanInput = z.object({ name: text(200).optional(), anchorDate: date.optional(), intervalValue: interval.optional(),
  intervalUnit: unit.optional(), checklist: checklist.optional(), reason: text(2000), expectedVersion: decimal,
  expectedRevisionNo: z.number().int().min(1).max(2147483647) }).strict()
  .refine(v => [v.name, v.anchorDate, v.intervalValue, v.intervalUnit, v.checklist].some(x => x !== undefined));
const page = z.number().int().min(1).max(100000).default(1), limit = z.number().int().min(1).max(100).default(20);
export const ListPlanInput = z.object({ page, limit, assetId: decimal.optional(), q: text(100).optional(), departmentId: decimal.optional(),
  locationId: decimal.optional(), categoryId: decimal.optional(), status: z.enum(["ACTIVE", "PAUSED", "ENDED"]).optional(), include: z.literal("asset").optional() }).strict();
export const DetailPlanInput = z.object({ include: z.literal("asset").optional(), revisionPage: page, revisionLimit: limit,
  pausePage: page, pauseLimit: limit, auditPage: page, auditLimit: limit }).strict();
export type CreatePlan = z.infer<typeof CreatePlanInput>;
export type UpdatePlan = z.infer<typeof UpdatePlanInput>;
export type ListPlan = z.infer<typeof ListPlanInput>;
export type DetailPlan = z.infer<typeof DetailPlanInput>;

export function parseInput<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new AppError("Invalid Maintenance input.", 400, "VALIDATION_ERROR");
  return result.data;
}
export function entityId(value: unknown): bigint {
  if (typeof value !== "bigint" || value < BigInt(1) || value > BigInt("9223372036854775807"))
    throw new AppError("Invalid Maintenance identifier.", 400, "VALIDATION_ERROR");
  return value;
}
export function intCoordinate(value: bigint): number { return Number(coordinate(value)); }
export function cursorCoordinate(value: bigint): number {
  return value === BigInt(0) ? 0 : intCoordinate(value);
}
