import type { PermissionScopeType } from "@/types/permissions";

export const scopeLabels: Record<PermissionScopeType, string> = {
  ALL: "Toàn hệ thống",
  SELF: "Bản thân",
  DEPARTMENT: "Đơn vị",
  DEPARTMENT_TREE: "Đơn vị và đơn vị trực thuộc",
  LOCATION: "Vị trí",
  LOCATION_TREE: "Vị trí và vị trí trực thuộc",
};

const labels: Record<string, string> = {
  "asset.read": "Xem hồ sơ tài sản", "asset.create": "Tạo hồ sơ tài sản",
  "asset.qr.read": "Xem và in mã QR", "category.read": "Xem nhóm tài sản", "model.read": "Xem mẫu thiết bị",
  "asset.allocation.read": "Xem phiếu phân bổ", "asset.allocation.create": "Lập phiếu phân bổ",
  "asset.allocation.update": "Sửa phiếu phân bổ nháp", "asset.allocation.represent": "Đại diện đơn vị nhận tài sản",
  "asset.handover.read": "Xem phiếu bàn giao", "asset.handover.create": "Lập phiếu bàn giao",
  "asset.handover.deliver": "Bàn giao tài sản", "asset.handover.receive": "Tiếp nhận tài sản bàn giao",
  "asset.allocation.history.read": "Xem lịch sử phân bổ, bàn giao",
  "asset.transfer.read": "Xem phiếu điều chuyển", "asset.transfer.create": "Lập phiếu điều chuyển",
  "asset.transfer.update": "Sửa phiếu điều chuyển nháp", "asset.transfer.cancel": "Hủy phiếu điều chuyển",
  "asset.transfer.deliver": "Bàn giao điều chuyển", "asset.transfer.receive": "Tiếp nhận điều chuyển",
  "asset.recovery.read": "Xem phiếu thu hồi", "asset.recovery.create": "Lập phiếu thu hồi",
  "asset.recovery.update": "Sửa phiếu thu hồi nháp", "asset.recovery.cancel": "Hủy phiếu thu hồi",
  "asset.recovery.deliver": "Bàn giao thu hồi", "asset.recovery.receive": "Tiếp nhận thu hồi",
  "asset.relocation.create": "Thay đổi vị trí tài sản", "asset.movement.history.read": "Xem lịch sử biến động",
  "asset.movement.reconcile": "Đối chiếu sau từ chối tiếp nhận",
};

export function permissionLabel(code: string): string { return labels[code] ?? code; }

export function scopeLabel(scope: string, departmentId?: string | null, locationId?: string | null): string {
  const label = scopeLabels[scope as PermissionScopeType] ?? scope;
  const target = scope.startsWith("DEPARTMENT") ? departmentId : scope.startsWith("LOCATION") ? locationId : null;
  return target ? `${label} #${target}` : label;
}
