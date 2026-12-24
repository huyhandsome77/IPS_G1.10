import { z } from "zod";
import { AppError } from "../../lib/errors";
import { businessDate } from "./maintenance.calendar";

const id = z.string().max(19).refine(v => /^(?:0|[1-9][0-9]*)$/.test(v) && !/\s/.test(v)
  && v.length <= 19 && BigInt(v) <= BigInt("9223372036854775807"));
export const SchedulerState = z.object({ afterId: id, throughId: id, finished: z.boolean(),
  hadFailure: z.boolean(), hadBacklog: z.boolean(), retrySweep: z.boolean().default(false), businessDate: z.string().refine(v => {
    try { businessDate(v); return true; } catch { return false; }
  }) }).strict().refine(v => BigInt(v.afterId) <= BigInt(v.throughId));
export type SchedulerContinuation = z.infer<typeof SchedulerState>;
export const SchedulerOptions = z.object({ pageSize: z.number().int().min(1).max(50).default(50),
  batchSlots: z.number().int().min(1).max(100).default(100), runSlots: z.number().int().min(1).max(2000).default(2000),
  maxPlans: z.number().int().min(1).max(200).default(200), runMs: z.number().int().min(1).max(120000).default(120000),
  retries: z.number().int().min(0).max(1).default(1) }).strict();
export type SchedulerConfig = z.infer<typeof SchedulerOptions>;
export type SchedulerStatus = "COMPLETE" | "HAS_BACKLOG" | "PARTIAL_FAILURE";
export interface SchedulerSummary {
  status: SchedulerStatus; start: string; end: string; businessDate: string; businessDatesSeen: string[];
  plansScanned: number; plansProcessed: number; plansSkipped: number; plansFailed: number;
  periodsCreated: number; worksCreated: number; cursorAdvances: number; logicalSlots: number; retries: number;
  pendingRetry: boolean; discoveryComplete: boolean; knownBacklog: boolean; durationMs: number;
  errors: Array<{ planId: string; code: string }>;
  continuation: SchedulerContinuation;
}
export function schedulerInput<T>(schema: z.ZodType<T>, value: unknown): T {
  const r = schema.safeParse(value);
  if (!r.success) throw new AppError("Invalid Maintenance scheduler configuration/state.", 400, "SCHEDULER_INPUT_INVALID");
  return r.data;
}
