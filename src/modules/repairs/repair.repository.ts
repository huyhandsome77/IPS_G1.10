import { Prisma, type Repair } from "@prisma/client";
import { AppError, ConflictError } from "../../lib/errors";
import { globalPendingConflict } from "../asset-movement/movement.rules";
import { openStatuses, type ConfirmResultInput } from "./repair.schema";
import { stateConflict, type RepairTx } from "./repair.policy";

export const repairWithInitial = {
  observations: { where: { isInitial: true }, select: { description: true } },
} satisfies Prisma.RepairInclude;

const utcMicrosecondFormat = 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"';
type FinalResultWrite = Omit<Prisma.RepairResultUncheckedCreateInput, "id" | "assessedAt" | "confirmedAt"> & {
  assessedAt: string | null;
  confirmedAt: string;
  outcome: ConfirmResultInput["outcome"];
};

export class RepairRepository {
  async assertRuntime(tx: RepairTx) {
    const [row] = await tx.$queryRaw<{ valid: boolean }[]>`SELECT
      current_user='ips_app_runtime_v1' AND NOT r.rolsuper AND NOT r.rolbypassrls AND NOT r.rolinherit
      AND NOT r.rolcreatedb AND NOT r.rolcreaterole AND NOT r.rolreplication
      AND NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='public' AND c.relkind IN ('r','p') AND pg_has_role(current_user,c.relowner,'MEMBER')) AS valid
      FROM pg_roles r WHERE r.rolname=current_user`;
    if (!row?.valid) throw new AppError("Runtime sửa chữa chưa được cấu hình.", 503, "AUTHORIZATION_NOT_CONFIGURED");
  }

  async lockAsset(tx: RepairTx, assetId: bigint) {
    const rows = await tx.$queryRaw<{ id: bigint }[]>`SELECT id FROM public.assets
      WHERE id=${assetId} AND deleted_at IS NULL FOR UPDATE`;
    // RLS can allow the preceding read but filter the row out of FOR UPDATE.
    if (rows.length !== 1 || rows[0].id !== assetId)
      throw new AppError("Không khóa được tài sản để xử lý phiếu sửa chữa.", 503, "DEPENDENCY_UNAVAILABLE");
  }

  async lockRepair(tx: RepairTx, id: bigint) {
    const rows = await tx.$queryRaw<{ id: bigint }[]>`SELECT id FROM public.repairs WHERE id=${id} FOR UPDATE`;
    if (rows.length !== 1 || rows[0].id !== id)
      throw new AppError("Không khóa được phiếu sửa chữa.", 503, "DEPENDENCY_UNAVAILABLE");
  }

  async lockRequest(tx: RepairTx, actor: bigint, requestKey: string) {
    // Serializes the same key even if two requests refer to different assets.
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"ips:repair:" + actor + ":" + requestKey},0)) IS NULL AS locked`;
  }

  async now(tx: RepairTx) {
    const [row] = await tx.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`;
    return row.now;
  }

  async resultClock(tx: RepairTx) {
    const [row] = await tx.$queryRaw<{ now: Date; instant: string }[]>`SELECT now,
      to_char(now AT TIME ZONE 'UTC', ${utcMicrosecondFormat}) AS instant
      FROM (SELECT clock_timestamp() AS now) AS clock`;
    return row;
  }

  async insertFinalResult(tx: RepairTx, data: FinalResultWrite) {
    // Prisma DateTime uses JavaScript Date. Bind the precise timestamps as text and cast in PostgreSQL.
    const [saved] = await tx.$queryRaw<{ resultId: bigint; revisionId: bigint }[]>`WITH result AS (
      INSERT INTO public.repair_results (repair_id, asset_id, content, notes, has_repair_activity,
        functional_check_passed, assessment_mode, condition_before, condition_after, assessment_evidence,
        assessed_at, asset_version_before, asset_version_after, confirmed_by, confirmed_at)
      VALUES (${data.repairId}, ${data.assetId}, ${data.content}, ${data.notes ?? null}, ${data.hasRepairActivity},
        ${data.functionalCheckPassed}, ${data.assessmentMode}, ${data.conditionBefore}, ${data.conditionAfter},
        ${data.assessmentEvidence}, ${data.assessedAt}::timestamptz, ${data.assetVersionBefore}, ${data.assetVersionAfter},
        ${data.confirmedBy}, ${data.confirmedAt}::timestamptz)
      RETURNING id, repair_id, confirmed_by, confirmed_at
    )
    INSERT INTO public.repair_result_revisions (result_id, repair_id, revision_no, outcome, created_by, created_at)
    SELECT id, repair_id, 1, ${data.outcome}, confirmed_by, confirmed_at FROM result
    RETURNING result_id AS "resultId", id AS "revisionId"`;
    return saved;
  }

  async resultAssessmentTimes(tx: RepairTx, ids: bigint[]) {
    if (!ids.length) return new Map<bigint, string | null>();
    const rows = await tx.$queryRaw<{ id: bigint; assessedAt: string | null }[]>`SELECT id,
      to_char(assessed_at AT TIME ZONE 'UTC', ${utcMicrosecondFormat}) AS "assessedAt"
      FROM public.repair_results WHERE id IN (${Prisma.join(ids)})`;
    if (rows.length !== ids.length) throw new AppError("Không đọc được mốc đánh giá đã lưu.", 503, "DEPENDENCY_UNAVAILABLE");
    return new Map(rows.map(row => [row.id, row.assessedAt]));
  }

  async closeWithResult(tx: RepairTx, repair: Repair, instant: string) {
    if (repair.lockVersion === BigInt("9223372036854775807")) throw stateConflict();
    const updated = await tx.$executeRaw`UPDATE public.repairs SET status='CLOSED',
      closed_at=${instant}::timestamptz, updated_at=${instant}::timestamptz,
      technical_activity_declared=true, lock_version=lock_version+1
      WHERE id=${repair.id} AND status='IN_PROGRESS' AND lock_version=${repair.lockVersion}`;
    if (updated !== 1) throw new ConflictError("Phiếu đã thay đổi. Vui lòng tải lại.", "VERSION_CONFLICT");
    return tx.repair.findUniqueOrThrow({ where: { id: repair.id } });
  }

  private async hasCompleteRead(tx: RepairTx, tables: string[]) {
    // A missing or filtering RLS policy must not turn an invisible conflict into CLEAR.
    const rows = await tx.$queryRaw<{ complete: boolean }[]>`SELECT
      has_table_privilege(c.oid,'SELECT') AND (NOT row_security_active(c.oid) OR (
        coalesce(bool_or(p.permissive='PERMISSIVE' AND coalesce(p.qual,'true')='true'),false)
        AND NOT coalesce(bool_or(p.permissive='RESTRICTIVE'),false)
      )) AS complete
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      LEFT JOIN pg_policies p ON p.schemaname=n.nspname AND p.tablename=c.relname
        AND p.cmd IN ('ALL','SELECT') AND EXISTS (
          SELECT 1 FROM unnest(p.roles) AS applicable(role_name)
          LEFT JOIN pg_roles grantee ON grantee.rolname=applicable.role_name
          WHERE applicable.role_name='public' OR pg_has_role(current_user,grantee.oid,'USAGE')
        )
      WHERE n.nspname='public' AND c.relkind IN ('r','p') AND c.relname=ANY(${tables}::text[])
      GROUP BY c.oid`;
    return rows.length === tables.length && rows.every(row => row.complete);
  }

  async requireCompleteObservations(tx: RepairTx) {
    if (!await this.hasCompleteRead(tx, ["repair_observations"]))
      throw new AppError("Không xác minh được toàn bộ phát hiện.", 503, "DEPENDENCY_UNAVAILABLE");
  }

  // Internal cross-module status. Run inside the caller's business transaction and fail closed on UNKNOWN.
  async inspect(tx: RepairTx, assetId: bigint): Promise<"OPEN" | "CLEAR" | "UNKNOWN"> {
    try {
      if (!await this.hasCompleteRead(tx, ["assets", "repairs"])) return "UNKNOWN";
      await this.lockAsset(tx, assetId);
      const open = await tx.repair.findFirst({ where: { assetId, status: { in: [...openStatuses] } }, select: { id: true } });
      return open ? "OPEN" : "CLEAR";
    } catch {
      return "UNKNOWN";
    }
  }

  async startBlock(tx: RepairTx, assetId: bigint) {
    if (!await this.hasCompleteRead(tx, ["asset_transactions", "asset_transaction_items", "maintenance_works"]))
      return "DEPENDENCY_UNAVAILABLE";
    const handover = await tx.assetTransactionItem.findFirst({
      where: { assetId, transaction: globalPendingConflict() }, select: { id: true },
    });
    if (handover) return "HANDOVER_PENDING";
    const maintenance = await tx.maintenanceWork.findFirst({
      where: { assetId, status: "IN_PROGRESS" }, select: { id: true },
    });
    // The Work status and a defect report do not prove that technical work stopped.
    return maintenance ? "MAINTENANCE_ACTIVE" : null;
  }

  async apply(tx: RepairTx, repair: Repair, now: Date, patch: Prisma.RepairUncheckedUpdateInput) {
    if (repair.lockVersion === BigInt("9223372036854775807")) throw stateConflict();
    const updated = await tx.repair.updateMany({
      where: { id: repair.id, lockVersion: repair.lockVersion },
      data: { ...patch, lockVersion: { increment: BigInt(1) }, updatedAt: now },
    });
    if (updated.count !== 1) throw new ConflictError("Phiếu đã thay đổi. Vui lòng tải lại.", "VERSION_CONFLICT");
    return tx.repair.findUniqueOrThrow({ where: { id: repair.id } });
  }
}
