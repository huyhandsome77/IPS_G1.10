import { approvedEventDefinition } from "./notification.events";
import type { ApprovedNotificationEvent, NotificationEventType } from "./notification.types";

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
  return templates[event];
}
