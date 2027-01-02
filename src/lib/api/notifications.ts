/**
 * Tầng API Client tích hợp FE–BE cho chức năng Thông báo nội bộ
 * Dự án: IPS_G1.10 - Security Asset Management System
 * Task: G1GO-83 (Sprint 5)
 * Contract: docs/api/NOTIFICATION-API.md & docs/api/NOTIFICATION-FRONTEND-HANDOFF.md
 */

import { authorizedFetch, clearStoredAuthSession } from "@/lib/api/auth";
import {
  fetchMaintenancePeriods,
  type MaintenancePeriodDto,
} from "@/lib/api/maintenance";
import { fetchRepairsApi, type ApiRepairListItem } from "@/lib/api/repairs";

export type NotificationEventType =
  | "ALLOCATION_HANDOVER_PENDING"
  | "ALLOCATION_RECEIVED"
  | "ALLOCATION_NOT_RECEIVED"
  | "TRANSFER_HANDOVER_PENDING"
  | "TRANSFER_RECEIVED"
  | "TRANSFER_NOT_RECEIVED"
  | "RECOVERY_HANDOVER_PENDING"
  | "RECOVERY_RECEIVED"
  | "RECOVERY_NOT_RECEIVED"
  | "MAINTENANCE_WORK_ASSIGNED"
  | "MAINTENANCE_WORK_REASSIGNED"
  | "MAINTENANCE_RESULT_FOLLOW_UP"
  | "MAINTENANCE_WORK_COMPLETED"
  | "MAINTENANCE_RESULT_DEFECT_FOUND"
  | "MAINTENANCE_INSPECTION_DEFECT_FOUND";

export type NotificationReferenceType =
  | "ALLOCATION"
  | "TRANSFER"
  | "RECOVERY"
  | "MAINTENANCE_WORK"
  | "MAINTENANCE_RESULT"
  | "MAINTENANCE_INSPECTION"
  | "REPAIR";

export interface RepairAttentionAlertItem {
  key: string;
  eventCode: "NT07-07" | "NT07-08";
  severity: "URGENT" | "COORDINATION";
  title: string;
  message: string;
  href: string;
  repairCode: string;
}

export type MaintenanceDeadlineSeverity = "OVERDUE" | "DUE" | "UPCOMING";

export interface MaintenanceDeadlineAlertItem {
  key: string;
  eventCode: "NT-BT-01" | "NT-BT-02" | "NT-BT-03";
  severity: MaintenanceDeadlineSeverity;
  title: string;
  message: string;
  dueDate: string;
  href: string;
  periodCode: string | null;
  assetLabel: string;
  isProjected: boolean;
}

export type NotificationReadStatus = "ALL" | "READ" | "UNREAD";

export interface NotificationDto {
  id: string;
  eventType: NotificationEventType;
  title: string;
  message: string;
  referenceType: NotificationReferenceType;
  referenceId: string;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface NotificationListResponse {
  data: NotificationDto[];
  pagination: NotificationPagination;
}

export interface MarkReadResponse {
  id: string;
  readAt: string;
}

export interface MarkAllReadResponse {
  updatedCount: number;
}

export class NotificationApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code: string = "NOTIFICATION_API_ERROR"
  ) {
    super(message);
    this.name = "NotificationApiError";
  }
}

const NOTIFICATIONS_CHANGED_EVENT = "ips-g110-notifications-changed";
const POSITIVE_BIGINT_REGEX = /^[1-9][0-9]{0,18}$/;

export function emitNotificationsChanged(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(NOTIFICATIONS_CHANGED_EVENT));
}

export function subscribeNotificationsChanged(
  listener: () => void
): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, listener);
  return () => {
    window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, listener);
  };
}

function defaultNotificationErrorMessage(status: number): string {
  if (status === 401) {
    return "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.";
  }
  if (status === 404) {
    return "Thông báo không còn khả dụng trong hộp thư của bạn.";
  }
  if (status === 400) {
    return "Yêu cầu truy vấn thông báo không hợp lệ.";
  }
  if (status === 503) {
    return "Dịch vụ thông báo tạm thời không khả dụng. Vui lòng thử lại sau.";
  }
  return "Không thể tải thông báo lúc này. Vui lòng thử lại.";
}

async function notificationRequest<T>(
  path: string,
  method: "GET" | "PATCH" = "GET",
  signal?: AbortSignal
): Promise<T> {
  // Tuyệt đối không gửi body hoặc Content-Type trên GET/PATCH (contract Backend requireNoBody).
  const response = await authorizedFetch(path, {
    method,
    cache: "no-store",
    signal,
  });

  const payload = (await response.json().catch(() => null)) as
    | {
        success?: boolean;
        message?: string;
        data?: unknown;
        pagination?: NotificationPagination;
        error?: { code?: string };
      }
    | null;

  if (!response.ok || !payload || payload.success !== true) {
    if (response.status === 401) {
      clearStoredAuthSession();
    }
    const code = payload?.error?.code ?? `HTTP_${response.status}`;
    const message =
      payload && typeof payload.message === "string" && payload.message.trim()
        ? payload.message
        : defaultNotificationErrorMessage(response.status);
    throw new NotificationApiError(response.status, message, code);
  }

  return payload as T;
}

/**
 * 1. GET /api/notifications?page=&limit=&status=ALL|READ|UNREAD
 */
export async function fetchNotifications(options: {
  page?: number;
  limit?: number;
  status?: NotificationReadStatus;
  signal?: AbortSignal;
} = {}): Promise<NotificationListResponse> {
  const page = Math.max(1, Math.floor(options.page ?? 1));
  const limit = Math.min(100, Math.max(1, Math.floor(options.limit ?? 20)));
  const status = options.status ?? "ALL";

  const query = new URLSearchParams({
    page: String(page),
    limit: String(limit),
    status,
  });

  const payload = await notificationRequest<{
    success: true;
    data: NotificationDto[];
    pagination: NotificationPagination;
  }>(`/api/notifications?${query.toString()}`, "GET", options.signal);

  return {
    data: Array.isArray(payload.data) ? payload.data : [],
    pagination: payload.pagination ?? {
      page,
      limit,
      total: 0,
      totalPages: 0,
    },
  };
}

/**
 * 2. GET /api/notifications/unread-count
 */
export async function fetchUnreadNotificationCount(
  signal?: AbortSignal
): Promise<number> {
  const payload = await notificationRequest<{
    success: true;
    data: { unreadCount: number };
  }>("/api/notifications/unread-count", "GET", signal);

  return typeof payload.data?.unreadCount === "number"
    ? payload.data.unreadCount
    : 0;
}

/**
 * 3. PATCH /api/notifications/{id}/read (không body)
 */
export async function markNotificationReadApi(
  id: string
): Promise<MarkReadResponse> {
  const payload = await notificationRequest<{
    success: true;
    data: MarkReadResponse;
  }>(`/api/notifications/${encodeURIComponent(id)}/read`, "PATCH");

  return payload.data;
}

/**
 * 4. PATCH /api/notifications/read-all (không body)
 */
export async function markAllNotificationsReadApi(): Promise<MarkAllReadResponse> {
  const payload = await notificationRequest<{
    success: true;
    data: MarkAllReadResponse;
  }>("/api/notifications/read-all", "PATCH");

  return payload.data;
}

/**
 * Điều hướng nội bộ theo allowlist 9 sự kiện đã phê duyệt (NOTIFICATION-FRONTEND-HANDOFF.md).
 * Tuyệt đối không ghép URL ngoài allowlist; referenceId luôn kiểm tra chuẩn BIGINT dương.
 */
export function resolveNotificationHref(
  item: Pick<NotificationDto, "eventType" | "referenceType" | "referenceId">
): string | null {
  if (!POSITIVE_BIGINT_REGEX.test(item.referenceId)) {
    return null;
  }

  const encodedId = encodeURIComponent(item.referenceId);

  if (item.referenceType === "ALLOCATION") {
    if (item.eventType === "ALLOCATION_HANDOVER_PENDING") {
      return `/handovers/${encodedId}`;
    }
    if (
      item.eventType === "ALLOCATION_RECEIVED" ||
      item.eventType === "ALLOCATION_NOT_RECEIVED"
    ) {
      return `/allocations/${encodedId}`;
    }
    return null;
  }

  if (item.referenceType === "TRANSFER") {
    if (
      item.eventType === "TRANSFER_HANDOVER_PENDING" ||
      item.eventType === "TRANSFER_RECEIVED" ||
      item.eventType === "TRANSFER_NOT_RECEIVED"
    ) {
      return `/movements/transfers/${encodedId}`;
    }
    return null;
  }

  if (item.referenceType === "RECOVERY") {
    if (
      item.eventType === "RECOVERY_HANDOVER_PENDING" ||
      item.eventType === "RECOVERY_RECEIVED" ||
      item.eventType === "RECOVERY_NOT_RECEIVED"
    ) {
      return `/movements/recalls/${encodedId}`;
    }
    return null;
  }

  if (item.referenceType === "MAINTENANCE_WORK") {
    if (
      item.eventType === "MAINTENANCE_WORK_ASSIGNED" ||
      item.eventType === "MAINTENANCE_WORK_REASSIGNED" ||
      item.eventType === "MAINTENANCE_WORK_COMPLETED"
    ) {
      return `/maintenance/works/${encodedId}`;
    }
    return null;
  }

  if (item.referenceType === "MAINTENANCE_RESULT") {
    if (
      item.eventType === "MAINTENANCE_RESULT_FOLLOW_UP" ||
      item.eventType === "MAINTENANCE_RESULT_DEFECT_FOUND"
    ) {
      return `/maintenance/results/${encodedId}`;
    }
    return null;
  }

  if (item.referenceType === "MAINTENANCE_INSPECTION") {
    if (item.eventType === "MAINTENANCE_INSPECTION_DEFECT_FOUND") {
      return `/maintenance/inspections/${encodedId}`;
    }
    return null;
  }

  if (item.referenceType === "REPAIR") {
    return `/repairs/${encodedId}`;
  }

  return null;
}

export type NotificationIconKind =
  | "handover"
  | "transfer"
  | "recovery"
  | "maintenance_work"
  | "maintenance_alert"
  | "maintenance_completed"
  | "repair"
  | "info";

export function getNotificationIconKind(
  eventType: string
): NotificationIconKind {
  if (eventType.startsWith("ALLOCATION_")) return "handover";
  if (eventType.startsWith("TRANSFER_")) return "transfer";
  if (eventType.startsWith("RECOVERY_")) return "recovery";
  if (eventType === "MAINTENANCE_WORK_COMPLETED") return "maintenance_completed";
  if (
    eventType === "MAINTENANCE_RESULT_FOLLOW_UP" ||
    eventType === "MAINTENANCE_RESULT_DEFECT_FOUND" ||
    eventType === "MAINTENANCE_INSPECTION_DEFECT_FOUND"
  ) {
    return "maintenance_alert";
  }
  if (eventType.startsWith("MAINTENANCE_")) return "maintenance_work";
  if (eventType.startsWith("REPAIR_")) return "repair";
  return "info";
}

function mapPeriodToDeadlineAlert(
  period: MaintenancePeriodDto
): MaintenanceDeadlineAlertItem | null {
  if (
    period.dueStatus !== "OVERDUE" &&
    period.dueStatus !== "DUE" &&
    period.dueStatus !== "UPCOMING"
  ) {
    return null;
  }

  const assetLabel = period.asset
    ? `${period.asset.assetCode} - ${period.asset.assetName}`
    : `Tài sản #${period.assetId}`;

  const [y, m, d] = period.dueDate.split("-");
  const formattedDue = y && m && d ? `${d}/${m}/${y}` : period.dueDate;

  const eventCode =
    period.dueStatus === "OVERDUE"
      ? "NT-BT-03"
      : period.dueStatus === "DUE"
        ? "NT-BT-02"
        : "NT-BT-01";

  const title =
    period.dueStatus === "OVERDUE"
      ? "Quá hạn bảo trì"
      : period.dueStatus === "DUE"
        ? "Đến hạn bảo trì hôm nay"
        : "Sắp đến hạn bảo trì";

  const message = `${assetLabel} · Hạn kỳ #${period.sequenceNo}: ${formattedDue}${
    period.periodCode ? ` (${period.periodCode})` : " (Kỳ dự kiến)"
  }`;

  const href =
    !period.isProjected && period.id
      ? `/maintenance/periods/${encodeURIComponent(period.id)}`
      : `/maintenance/plans/${encodeURIComponent(period.planId)}`;

  const key = period.id
    ? `period:${period.id}:${period.dueStatus}`
    : `proj:${period.logicalIdentity.planId}:${period.logicalIdentity.revisionNo}:${period.logicalIdentity.sequenceNo}:${period.dueStatus}`;

  return {
    key,
    eventCode,
    severity: period.dueStatus,
    title,
    message,
    dueDate: period.dueDate,
    href,
    periodCode: period.periodCode,
    assetLabel,
    isProjected: period.isProjected,
  };
}

/**
 * Kết nối dữ liệu kỳ hạn từ Backend (GET /api/maintenance/periods) cho
 * 3 nhóm cảnh báo NT-BT-01 (Sắp hạn), NT-BT-02 (Đến hạn), NT-BT-03 (Quá hạn),
 * tự động chống trùng theo kỳ và sắp theo mức độ ưu tiên (Quá hạn -> Đến hạn -> Sắp hạn).
 */
export async function fetchMaintenanceDeadlineAlerts(
  options: {
    includeAsset?: boolean;
    limitPerStatus?: number;
    signal?: AbortSignal;
  } = {}
): Promise<MaintenanceDeadlineAlertItem[]> {
  const limit = Math.min(20, Math.max(1, options.limitPerStatus ?? 5));
  const include = options.includeAsset ? "asset" : undefined;

  const [overdueRes, dueRes, upcomingRes] = await Promise.all([
    fetchMaintenancePeriods(
      { page: 1, limit, dueStatus: "OVERDUE", include },
      options.signal
    ),
    fetchMaintenancePeriods(
      { page: 1, limit, dueStatus: "DUE", include },
      options.signal
    ),
    fetchMaintenancePeriods(
      { page: 1, limit, dueStatus: "UPCOMING", include },
      options.signal
    ),
  ]);

  const seen = new Set<string>();
  const alerts: MaintenanceDeadlineAlertItem[] = [];

  for (const period of [
    ...overdueRes.data,
    ...dueRes.data,
    ...upcomingRes.data,
  ]) {
    const mapped = mapPeriodToDeadlineAlert(period);
    if (!mapped || seen.has(mapped.key)) continue;
    seen.add(mapped.key);
    alerts.push(mapped);
  }

  return alerts;
}

function mapRepairToAlert(
  item: ApiRepairListItem,
  kind: "URGENT" | "COORDINATION"
): RepairAttentionAlertItem {
  const isCoord = kind === "COORDINATION";
  return {
    key: `repair:${item.id}:${kind}`,
    eventCode: isCoord ? "NT07-07" : "NT07-08",
    severity: kind,
    title: isCoord
      ? "Phiếu sửa chữa cần điều phối"
      : "Phiếu sửa chữa ưu tiên Khẩn cấp",
    message: `${item.repairCode}${item.description ? ` · ${item.description}` : ""}`,
    href: `/repairs/${encodeURIComponent(item.id)}`,
    repairCode: item.repairCode,
  };
}

/**
 * Truy vấn nhanh các phiếu sửa chữa đang mở cần chú ý (Khẩn cấp NT07-08
 * & Cần điều phối NT07-07) từ GET /api/repairs theo đúng quyền/phạm vi.
 */
export async function fetchRepairAttentionAlerts(
  options: { limit?: number; signal?: AbortSignal } = {}
): Promise<RepairAttentionAlertItem[]> {
  const limit = Math.min(20, Math.max(1, options.limit ?? 5));
  const [coordRes, urgentRes] = await Promise.all([
    fetchRepairsApi(
      { page: 1, limit, needsCoordination: true },
      options.signal
    ).catch(() => null),
    fetchRepairsApi(
      { page: 1, limit, priority: "URGENT" },
      options.signal
    ).catch(() => null),
  ]);

  const seen = new Set<string>();
  const alerts: RepairAttentionAlertItem[] = [];

  for (const row of coordRes?.data ?? []) {
    if (row.status === "CLOSED" || row.status === "CANCELLED") continue;
    const mapped = mapRepairToAlert(row, "COORDINATION");
    if (!seen.has(mapped.key)) {
      seen.add(mapped.key);
      alerts.push(mapped);
    }
  }
  for (const row of urgentRes?.data ?? []) {
    if (row.status === "CLOSED" || row.status === "CANCELLED") continue;
    const mapped = mapRepairToAlert(row, "URGENT");
    if (!seen.has(mapped.key)) {
      seen.add(mapped.key);
      alerts.push(mapped);
    }
  }

  return alerts;
}

export function formatNotificationDateTime(dateString: string): string {
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hourCycle: "h23",
  }).format(date);
}

export function formatNotificationRelativeTime(
  dateString: string,
  referenceNowMs: number
): string {
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return "—";

  const difference = referenceNowMs - date.getTime();
  if (difference < 0) {
    return formatNotificationDateTime(dateString);
  }

  const minutes = Math.floor(difference / 60000);
  if (minutes < 1) return "Vừa xong";
  if (minutes < 60) return `${minutes} phút trước`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} giờ trước`;

  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} ngày trước`;

  return formatNotificationDateTime(dateString);
}
