import { approvedEventDefinition } from "./notification.events";
import type { ApprovedNotificationEvent, MaintenanceNotificationEvent, NotificationEventType } from "./notification.types";

const templates: Readonly<Record<ApprovedNotificationEvent, Readonly<{ title: string; message: string }>>> = Object.freeze({
  ALLOCATION_HANDOVER_PENDING: Object.freeze({ title: "Phiếu chờ tiếp nhận", message: "Bạn có phiếu bàn giao chờ tiếp nhận." }),
  ALLOCATION_RECEIVED: Object.freeze({ title: "Đã tiếp nhận tài sản", message: "Phiếu bàn giao đã được xác nhận tiếp nhận." }),
  ALLOCATION_NOT_RECEIVED: Object.freeze({ title: "Chưa tiếp nhận tài sản", message: "Phiếu bàn giao được xác nhận chưa tiếp nhận." }),
  TRANSFER_HANDOVER_PENDING: Object.freeze({ title: "Phiếu chờ tiếp nhận", message: "Bạn có phiếu bàn giao chờ tiếp nhận." }),
  TRANSFER_RECEIVED: Object.freeze({ title: "Đã tiếp nhận tài sản", message: "Phiếu bàn giao đã được xác nhận tiếp nhận." }),
  TRANSFER_NOT_RECEIVED: Object.freeze({ title: "Chưa tiếp nhận tài sản", message: "Phiếu bàn giao được xác nhận chưa tiếp nhận." }),
  RECOVERY_HANDOVER_PENDING: Object.freeze({ title: "Phiếu chờ tiếp nhận", message: "Bạn có phiếu bàn giao chờ tiếp nhận." }),
  RECOVERY_RECEIVED: Object.freeze({ title: "Đã tiếp nhận tài sản", message: "Phiếu bàn giao đã được xác nhận tiếp nhận." }),
  RECOVERY_NOT_RECEIVED: Object.freeze({ title: "Chưa tiếp nhận tài sản", message: "Phiếu bàn giao được xác nhận chưa tiếp nhận." }),
});
export function notificationTemplate(event: NotificationEventType): Readonly<{ title: string; message: string }> {
  approvedEventDefinition(event);
  return templates[event as ApprovedNotificationEvent];
}

export const maintenanceNotificationTemplates: Readonly<Record<MaintenanceNotificationEvent, Readonly<{ title: string; message: string }>>> =
  Object.freeze({
    MAINTENANCE_WORK_ASSIGNED: Object.freeze({ title: "Công việc bảo trì được phân công", message: "Có công việc bảo trì vừa được phân công cho bạn." }),
    MAINTENANCE_WORK_REASSIGNED: Object.freeze({ title: "Thay đổi phân công bảo trì", message: "Phân công của một công việc bảo trì đã thay đổi." }),
    MAINTENANCE_RESULT_FOLLOW_UP: Object.freeze({ title: "Bảo trì cần bổ sung", message: "Một kết quả bảo trì cần theo dõi hoặc thực hiện bổ sung." }),
    MAINTENANCE_WORK_COMPLETED: Object.freeze({ title: "Hoàn thành công việc bảo trì", message: "Một công việc bảo trì đã hoàn thành." }),
    MAINTENANCE_RESULT_DEFECT_FOUND: Object.freeze({ title: "Đã ghi nhận hư hỏng", message: "Đã lưu phát hiện hư hỏng trong công việc bảo trì." }),
    MAINTENANCE_INSPECTION_DEFECT_FOUND: Object.freeze({ title: "Đã ghi nhận hư hỏng", message: "Đã lưu phát hiện hư hỏng trong lần kiểm tra thiết bị." }),
  });
