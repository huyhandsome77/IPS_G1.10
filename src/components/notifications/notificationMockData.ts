export type NotificationType =
  | "handover"
  | "transfer"
  | "maintenance"
  | "inventory"
  | "system";

export type NotificationItem = {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  createdAt: string;
  isRead: boolean;
  href?: string;
};

export const mockNotifications: NotificationItem[] = [
  {
    id: "TB-001",
    type: "handover",
    title: "Phiếu bàn giao mới",
    message:
      "Phiếu bàn giao BG-0005 đang chờ bạn tiếp nhận.",
    createdAt: "2026-12-18T08:30:00+07:00",
    isRead: false,
    href: "/allocations",
  },
  {
    id: "TB-002",
    type: "transfer",
    title: "Yêu cầu điều chuyển tài sản",
    message:
      "Phiếu điều chuyển DC-0003 đang chờ xử lý.",
    createdAt: "2026-12-18T07:15:00+07:00",
    isRead: false,
    href: "/movements",
  },
  {
    id: "TB-003",
    type: "maintenance",
    title: "Lịch bảo trì sắp đến",
    message:
      "Thiết bị Switch Cisco cần được bảo trì định kỳ.",
    createdAt: "2026-12-17T15:00:00+07:00",
    isRead: false,
  },
  {
    id: "TB-004",
    type: "inventory",
    title: "Thông báo kiểm kê",
    message:
      "Đợt kiểm kê tài sản tháng 12 đã được tạo.",
    createdAt: "2026-12-17T10:00:00+07:00",
    isRead: true,
  },
  {
    id: "TB-005",
    type: "system",
    title: "Cập nhật hệ thống",
    message:
      "Hệ thống quản lý tài sản đã được cập nhật.",
    createdAt: "2026-12-16T09:00:00+07:00",
    isRead: true,
  },
];
