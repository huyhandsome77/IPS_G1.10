import type { MaintenanceTx } from "./maintenance-plan.types";
import { RepairRepository } from "../repairs/repair.repository";

export type RepairState = { status: "OPEN" | "CLEAR" | "UNKNOWN"; requiresRecheck: boolean };
// Trusted server-owned dependency only. Implementations must share the asset
// mutex/transaction and verify all repairs; an HTTP read alone cannot prove this.
export interface MaintenanceRepairSource {
  inspect(tx: MaintenanceTx, assetId: bigint): Promise<RepairState>;
}
export const unavailableMaintenanceRepair: MaintenanceRepairSource = {
  async inspect() { return { status: "UNKNOWN", requiresRecheck: true }; },
};

/**
 * Nguồn xác minh phiếu sửa chữa FR-07 chính thức chạy chung transaction/khóa tài sản
 * với phân hệ Bảo trì FR-06 (fail-closed về UNKNOWN nếu không xác minh được).
 */
export function createPrismaMaintenanceRepairSource(
  repairRepo = new RepairRepository()
): MaintenanceRepairSource {
  return {
    async inspect(tx, assetId) {
      const status = await repairRepo.inspect(tx, assetId);
      if (status === "OPEN") {
        return { status: "OPEN", requiresRecheck: false };
      }
      if (status === "CLEAR") {
        return { status: "CLEAR", requiresRecheck: false };
      }
      return { status: "UNKNOWN", requiresRecheck: true };
    },
  };
}
