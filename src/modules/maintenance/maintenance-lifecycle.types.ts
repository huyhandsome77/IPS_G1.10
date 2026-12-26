import { z } from "zod";
import { AppError } from "../../lib/errors";

const decimal = z.string().max(19).regex(/^[1-9][0-9]*$/)
  .refine(v => /^[1-9][0-9]*$/.test(v) && !/\s/.test(v) && BigInt(v) <= BigInt("9223372036854775807"));
export const LifecycleInput = z.object({ reason: z.string().trim().min(1).max(2000), expectedVersion: decimal,
  expectedRevisionNo: z.number().int().min(1).max(2147483647) }).strict();
export type LifecycleCommand = z.infer<typeof LifecycleInput>;
export type LifecycleAction = "PAUSE" | "RESUME" | "END";
export interface SynchronousGenerationBudget { readonly maxSteps: number; readonly maxPairs: number; readonly maxDurationMs: number }
export interface LifecycleLimits extends SynchronousGenerationBudget {
  readonly maxEffects: number;
  readonly maxAuditBytes: number;
  readonly statementTimeoutMs: number;
}
// Initial technical safeguards, not limits on valid business lifetime/history.
// The report distinguishes the tested workload from these protective ceilings.
export const SYNCHRONOUS_LIFECYCLE_LIMITS: Readonly<LifecycleLimits> = Object.freeze({
  maxSteps: 512, maxPairs: 200, maxEffects: 1000, maxAuditBytes: 8 * 1024 * 1024,
  maxDurationMs: 25000, statementTimeoutMs: 10000,
});
export function validateLifecycleLimits(value: LifecycleLimits): Readonly<LifecycleLimits> {
  const keys = Object.keys(SYNCHRONOUS_LIFECYCLE_LIMITS);
  if (!value || Object.keys(value).length !== keys.length || keys.some(k => !Object.hasOwn(value, k))
    || Object.values(value).some(v => !Number.isSafeInteger(v) || v < 1)
    || value.maxDurationMs > 25000 || value.statementTimeoutMs > value.maxDurationMs)
    throw new AppError("Invalid synchronous Maintenance limits.", 500, "INTERNAL_SERVER_ERROR");
  return Object.freeze({ ...value });
}
export function lifecycleIncomplete(): AppError {
  return new AppError("Maintenance could not complete synchronously; no lifecycle changes were saved.", 409, "INVALID_STATE");
}
