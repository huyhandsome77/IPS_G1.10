import { Prisma } from "@prisma/client";
import type { MaintenanceTx } from "./maintenance-plan.types";
import { assertMaintenanceTransaction } from "./maintenance-plan.repository";
import { canonicalJson } from "./maintenance-plan.mapper";

type AuditAction = "CREATE_PLAN" | "RENAME_PLAN" | "CHANGE_SCHEDULE" | "ADVANCE_CURSOR" | "CREATE_REVISION"
  | "MATERIALIZE_PERIOD" | "RESCHEDULE_PERIOD" | "GENERATE_WORK" | "RESCHEDULE_WORK" | "PAUSE_PLAN" | "RESUME_PLAN" | "END_PLAN" | "OPEN_PAUSE" | "CLOSE_PAUSE"
  | "EXCLUDE_PERIOD" | "CANCEL_FOR_PAUSE" | "CANCEL_FOR_END"
  | "CREATE_INSPECTION" | "CREATE_CONDITION_WORK" | "ASSIGN_WORK" | "REASSIGN_WORK" | "CANCEL_WORK" | "REPLACE_WORK"
  | "START_WORK" | "CONTINUE_WORK" | "RECORD_RESULT" | "COMPLETE_WORK" | "COMPLETE_PERIOD";
export class MaintenanceAuditRepository {
  append(tx: MaintenanceTx, value: { assetId: bigint; planId: bigint | null; entityType: "PLAN" | "REVISION" | "PERIOD" | "WORK" | "PAUSE" | "INSPECTION" | "RESULT";
    entityId: bigint; action: AuditAction; actorId: bigint | null; beforeData?: object; afterData: object; reason?: string; now: Date }) {
    assertMaintenanceTransaction(tx);
    const { now, ...data } = value;
    return tx.maintenanceAuditLog.create({ data: { ...data, createdAt: now,
      beforeData: value.beforeData ? canonicalJson(value.beforeData) : Prisma.DbNull, afterData: canonicalJson(value.afterData) } });
  }
}
