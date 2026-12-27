import type { MaintenanceTx } from "./maintenance-plan.types";

export type RepairState = { status: "OPEN" | "CLEAR" | "UNKNOWN"; requiresRecheck: boolean };
// Trusted server-owned dependency only. Implementations must share the asset
// mutex/transaction and verify all repairs; an HTTP read alone cannot prove this.
export interface MaintenanceRepairSource {
  inspect(tx: MaintenanceTx, assetId: bigint): Promise<RepairState>;
}
export const unavailableMaintenanceRepair: MaintenanceRepairSource = {
  async inspect() { return { status: "UNKNOWN", requiresRecheck: true }; },
};
