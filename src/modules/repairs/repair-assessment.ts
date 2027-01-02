import { AppError } from "../../lib/errors";
import type { RepairTx } from "./repair.policy";
import { AssessmentInstant, conditions, type RepairCondition } from "./repair.schema";

export type AssetAssessmentSnapshot = {
  assetVersion: bigint;
  effectiveCondition: RepairCondition;
  // UTC ISO string with six fractional digits, read from PostgreSQL without a Date conversion.
  effectiveAssessedAt: string | null;
};

export type NewRepairAssessment = {
  assetId: bigint;
  conditionAfter: Exclude<RepairCondition, "UNKNOWN">;
  assessedAt: string;
  evidence: string;
};

// Common Assessment owns the version and effective timestamp. The caller holds
// the Asset lock for prepare/apply; apply must include AssetHistory in the same tx.
export interface RepairAssessment {
  read(tx: RepairTx, assetId: bigint): Promise<AssetAssessmentSnapshot | null>;
  prepareNew(tx: RepairTx, assessment: NewRepairAssessment, before: AssetAssessmentSnapshot): Promise<AssetAssessmentSnapshot | null>;
  applyNew(tx: RepairTx, input: NewRepairAssessment & { before: AssetAssessmentSnapshot; after: AssetAssessmentSnapshot; actorId: bigint; resultId: bigint }): Promise<AssetAssessmentSnapshot | null>;
}

export const assessmentUnavailable = () => new AppError("Không xác minh được đánh giá kỹ thuật của tài sản.", 503, "ASSESSMENT_UNAVAILABLE");

export function validatedAssessment(value: AssetAssessmentSnapshot | null | undefined) {
  if (!value || typeof value.assetVersion !== "bigint" || value.assetVersion <= BigInt(0) ||
    value.assetVersion > BigInt("9223372036854775807") || !conditions.includes(value.effectiveCondition) ||
    (value.effectiveAssessedAt !== null && !AssessmentInstant.safeParse(value.effectiveAssessedAt).success)) return null;
  return value;
}

export function equalAssessments(a: AssetAssessmentSnapshot, b: AssetAssessmentSnapshot) {
  return a.assetVersion === b.assetVersion && a.effectiveCondition === b.effectiveCondition &&
    a.effectiveAssessedAt === b.effectiveAssessedAt;
}
