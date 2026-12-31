export type RepairStatus =
  | "WAITING"
  | "IN_PROGRESS"
  | "PAUSED"
  | "CLOSED"
  | "CANCELLED";

export type RepairPriority =
  | "NORMAL"
  | "HIGH"
  | "URGENT";

export type RepairOutcome =
  | "REPAIRED"
  | "NO_FAULT_FOUND"
  | "UNRESOLVED";

export type RepairCondition =
  | "UNKNOWN"
  | "GOOD"
  | "DEGRADED"
  | "BROKEN";

export type RepairSource =
  | "DIRECT"
  | "MAINTENANCE";

export type RepairCreateMode =
  | "WAIT"
  | "START";

export type RepairAssessmentMode =
  | "NEW"
  | "KEEP";

export type RepairDisposition =
  | "RESOLVED"
  | "NOT_CONFIRMED"
  | "UNRESOLVED";

export type RepairCorrectionStatus =
  | "PENDING"
  | "APPROVED"
  | "REJECTED";

export const repairStatusLabels: Record<
  RepairStatus,
  string
> = {
  WAITING: "Chờ xử lý",
  IN_PROGRESS: "Đang xử lý",
  PAUSED: "Tạm dừng",
  CLOSED: "Đã kết thúc",
  CANCELLED: "Đã hủy",
};

export const repairStatusStyles: Record<
  RepairStatus,
  string
> = {
  WAITING: "bg-amber-50 text-amber-700",
  IN_PROGRESS: "bg-blue-50 text-blue-700",
  PAUSED: "bg-orange-50 text-orange-700",
  CLOSED: "bg-emerald-50 text-emerald-700",
  CANCELLED: "bg-slate-100 text-slate-600",
};

export const repairPriorityLabels: Record<
  RepairPriority,
  string
> = {
  NORMAL: "Bình thường",
  HIGH: "Cao",
  URGENT: "Khẩn cấp",
};

export const repairPriorityStyles: Record<
  RepairPriority,
  string
> = {
  NORMAL: "bg-slate-100 text-slate-600",
  HIGH: "bg-amber-50 text-amber-700",
  URGENT: "bg-red-50 text-red-700",
};

export const repairOutcomeLabels: Record<
  RepairOutcome,
  string
> = {
  REPAIRED: "Đã khắc phục",
  NO_FAULT_FOUND: "Không phát hiện lỗi",
  UNRESOLVED: "Chưa khắc phục được",
};

export const repairOutcomeStyles: Record<
  RepairOutcome,
  string
> = {
  REPAIRED: "bg-emerald-50 text-emerald-700",
  NO_FAULT_FOUND: "bg-blue-50 text-blue-700",
  UNRESOLVED: "bg-red-50 text-red-700",
};

export const repairConditionLabels: Record<
  RepairCondition,
  string
> = {
  UNKNOWN: "Chưa đánh giá",
  GOOD: "Bình thường",
  DEGRADED: "Cần kiểm tra",
  BROKEN: "Hư hỏng",
};

export const repairSourceLabels: Record<
  RepairSource,
  string
> = {
  DIRECT: "Ghi nhận trực tiếp",
  MAINTENANCE: "Phát hiện từ bảo trì",
};

export const repairDispositionLabels: Record<
  RepairDisposition,
  string
> = {
  RESOLVED: "Đã khắc phục",
  NOT_CONFIRMED: "Không xác nhận có lỗi",
  UNRESOLVED: "Chưa khắc phục",
};

export const repairCorrectionStatusLabels: Record<
  RepairCorrectionStatus,
  string
> = {
  PENDING: "Chờ xác nhận",
  APPROVED: "Đã xác nhận",
  REJECTED: "Từ chối",
};

// Phiếu chưa kết thúc hoặc hủy vẫn là phiếu đang mở.
export function isOpenRepair(
  status: RepairStatus
): boolean {
  return (
    status === "WAITING" ||
    status === "IN_PROGRESS" ||
    status === "PAUSED"
  );
}

export function isClosedRepair(
  status: RepairStatus
): boolean {
  return (
    status === "CLOSED" ||
    status === "CANCELLED"
  );
}