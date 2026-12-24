import { Prisma } from "@prisma/client";
import type { MaintenanceTx } from "./maintenance-plan.types";
import { assertMaintenanceTransaction } from "./maintenance-plan.repository";
import { canonicalJson } from "./maintenance-plan.mapper";

type AuditAction = "CREATE_PLAN" | "RENAME_PLAN" | "CHANGE_SCHEDULE" | "ADVANCE_CURSOR" | "CREATE_REVISION"
  | "MATERIALIZE_PERIOD" | "RESCHEDULE_PERIOD" | "GENERATE_WORK" | "RESCHEDULE_WORK" | "PAUSE_PLAN" | "RESUME_PLAN" | "END_PLAN" | "OPEN_PAUSE" | "CLOSE_PAUSE"
  | "EXCLUDE_PERIOD" | "CANCEL_FOR_PAUSE" | "CANCEL_FOR_END";
export class MaintenanceAuditRepository {
  append(tx: MaintenanceTx, value: { assetId: bigint; planId: bigint; entityType: "PLAN" | "REVISION" | "PERIOD" | "WORK" | "PAUSE";
    entityId: bigint; action: AuditAction; actorId: bigint | null; beforeData?: object; afterData: object; reason?: string; now: Date }) {
    assertMaintenanceTransaction(tx);
    const { now, ...data } = value;
    return tx.maintenanceAuditLog.create({ data: { ...data, createdAt: now,
      beforeData: value.beforeData ? canonicalJson(value.beforeData) : Prisma.DbNull, afterData: canonicalJson(value.afterData) } });
  }
}
