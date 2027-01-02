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

const utcMicrosecondFormat = 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"';

/**
 * Triển khai dịch vụ đánh giá kỹ thuật dùng chung trên PostgreSQL/Prisma
 * cho phân hệ FR-07 (đọc phiên bản hồ sơ, mốc đánh giá hiệu lực & ghi đồng bộ
 * assets.condition_status + asset_histories trong cùng transaction).
 */
export function createPrismaRepairAssessment(): RepairAssessment {
  return {
    async read(tx, assetId) {
      const [row] = await tx.$queryRaw<{
        conditionStatus: string;
        assetVersion: bigint;
        effectiveAssessedAt: string | null;
      }[]>`
        WITH history_stats AS (
          SELECT COUNT(*)::bigint AS cond_count
          FROM public.asset_histories
          WHERE asset_id = ${assetId} AND field_name = 'condition_status'
        ),
        repair_stats AS (
          SELECT
            COALESCE(MAX(asset_version_after), 1)::bigint AS max_ver,
            MAX(assessed_at) FILTER (WHERE assessment_mode = 'NEW' AND assessed_at IS NOT NULL) AS max_repair_at
          FROM public.repair_results
          WHERE asset_id = ${assetId}
        ),
        maint_stats AS (
          SELECT MAX(mr.performed_at) AS max_maint_at
          FROM public.asset_histories ah
          JOIN public.maintenance_results mr
            ON ah.reference_type = 'MAINTENANCE_RESULT' AND ah.reference_id = mr.id
          WHERE ah.asset_id = ${assetId} AND ah.field_name = 'condition_status'
        )
        SELECT
          a.condition_status AS "conditionStatus",
          GREATEST(1 + h.cond_count, r.max_ver)::bigint AS "assetVersion",
          to_char(
            GREATEST(r.max_repair_at, m.max_maint_at) AT TIME ZONE 'UTC',
            ${utcMicrosecondFormat}
          ) AS "effectiveAssessedAt"
        FROM public.assets a
        CROSS JOIN history_stats h
        CROSS JOIN repair_stats r
        CROSS JOIN maint_stats m
        WHERE a.id = ${assetId} AND a.deleted_at IS NULL
      `;

      if (!row || !conditions.includes(row.conditionStatus as RepairCondition)) {
        return null;
      }

      return {
        assetVersion: BigInt(row.assetVersion),
        effectiveCondition: row.conditionStatus as RepairCondition,
        effectiveAssessedAt: row.effectiveAssessedAt ?? null,
      };
    },

    async prepareNew(_tx, assessment, before) {
      return {
        assetVersion: before.assetVersion + BigInt(1),
        effectiveCondition: assessment.conditionAfter,
        effectiveAssessedAt: assessment.assessedAt,
      };
    },

    async applyNew(tx, { assetId, before, after, actorId, resultId }) {
      const updated = await tx.$executeRaw`
        UPDATE public.assets
        SET condition_status = ${after.effectiveCondition},
            updated_at = GREATEST(updated_at, clock_timestamp())
        WHERE id = ${assetId}
          AND deleted_at IS NULL
          AND condition_status = ${before.effectiveCondition}
      `;
      if (updated !== 1) return null;

      await tx.assetHistory.create({
        data: {
          assetId,
          changedBy: actorId,
          eventType: "REPAIRED",
          referenceType: "REPAIR_RESULT",
          referenceId: resultId,
          fieldName: "condition_status",
          oldValue: before.effectiveCondition,
          newValue: after.effectiveCondition,
        },
      });
      return after;
    },
  };
}
