/**
 * Tầng API Client tích hợp FE–BE cho chức năng Quản lý Bảo trì (FR-06)
 * Dự án: IPS_G1.10 - Security Asset Management System
 * Task: G1GO-105 (Sprint 6 - Giai đoạn 1: Kế hoạch, Chu kỳ, Kỳ hạn & Tiến độ)
 * Contract: docs/api/MAINTENANCE-API-INTEGRATION.md & src/modules/maintenance/*
 */

import { authorizedFetch, clearStoredAuthSession } from "@/lib/api/auth";
import type {
  MaintenanceChecklistItem,
  MaintenanceDueStatus,
  MaintenanceIntervalUnit,
} from "@/components/maintenance/demoData";

export type MaintenancePlanStatus = "ACTIVE" | "PAUSED" | "ENDED";
export type MaintenancePeriodLifecycle = "OPEN" | "COMPLETED" | "NOT_APPLICABLE";
export type MaintenanceAssetDueStatus = MaintenanceDueStatus | "NO_PLAN";
export type MaintenancePlanLifecycleAction = "PAUSE" | "RESUME" | "END";

export interface MaintenanceChecklistItemApiDto {
  key: string;
  label: string;
  required: boolean;
  measurementRequired: boolean;
}

export interface MaintenanceAssetProjectionDto {
  id: string;
  assetCode: string;
  assetName: string;
}

export interface MaintenancePagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface PaginatedList<T> {
  data: T[];
  pagination: MaintenancePagination;
}

export interface MaintenanceQueryWindow {
  from: string;
  to: string;
}

export interface MaintenancePlanWriteDto {
  id: string;
  assetId: string;
  planCode: string;
  name: string;
  status: MaintenancePlanStatus;
  version: string;
  revisionNo: number;
  anchorDate: string;
  intervalValue: number;
  intervalUnit: MaintenanceIntervalUnit;
  checklist: MaintenanceChecklistItemApiDto[];
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
  endedAt: string | null;
  endReason: string | null;
}

export interface MaintenancePlanReadDto extends MaintenancePlanWriteDto {
  nextDueDate: string | null;
  dueStatus: MaintenanceDueStatus | null;
  nextFutureDueDate: string | null;
  hasOutstandingObligations: boolean;
  asset: MaintenanceAssetProjectionDto | null;
}

export interface MaintenancePlanRevisionDto {
  id: string;
  revisionNo: number;
  anchorDate: string;
  intervalUnit: MaintenanceIntervalUnit;
  intervalValue: number;
  effectiveFrom: string;
  effectiveSequenceNo: number;
  firstOccurrenceIndex: number;
  checklist: MaintenanceChecklistItemApiDto[];
  reason: string;
  createdBy: string;
  createdAt: string;
}

export interface MaintenancePlanPauseDto {
  id: string;
  pausedAt: string;
  pausedBy: string;
  reason: string;
  resumedAt: string | null;
  resumedBy: string | null;
  effectiveTo: string | null;
}

export interface MaintenanceAuditLogDto {
  id: string;
  entityType: string;
  entityId: string;
  action: string;
  actorId: string | null;
  beforeData: unknown;
  afterData: unknown;
  reason: string | null;
  createdAt: string;
}

export interface MaintenancePlanDetailDto extends MaintenancePlanReadDto {
  revisions: PaginatedList<MaintenancePlanRevisionDto>;
  pauses: PaginatedList<MaintenancePlanPauseDto>;
  audit: PaginatedList<MaintenanceAuditLogDto>;
}

export interface MaintenanceLogicalIdentityDto {
  planId: string;
  revisionNo: number;
  sequenceNo: number;
  occurrenceIndex: number;
}

export interface MaintenancePeriodWorkSummaryDto {
  id: string;
  workCode: string;
  status: string;
  dueDate: string;
  createdAt: string;
  cancelledAt: string | null;
  cancelReason: string | null;
}

export interface MaintenancePeriodDto {
  id: string | null;
  periodCode: string | null;
  planId: string;
  assetId: string;
  revisionNo: number;
  sequenceNo: number;
  occurrenceIndex: number;
  logicalIdentity: MaintenanceLogicalIdentityDto;
  isProjected: boolean;
  dueDate: string;
  status: MaintenancePeriodLifecycle;
  dueStatus: MaintenanceDueStatus;
  workId: string | null;
  checklist: MaintenanceChecklistItemApiDto[];
  asset: MaintenanceAssetProjectionDto | null;
}

export interface MaintenancePeriodDetailDto extends MaintenancePeriodDto {
  id: string;
  periodCode: string;
  isProjected: false;
  currentWork: MaintenancePeriodWorkSummaryDto | null;
  cancelledWorks: PaginatedList<MaintenancePeriodWorkSummaryDto>;
}

export interface MaintenancePeriodListResponse {
  data: MaintenancePeriodDto[];
  pagination: MaintenancePagination;
  queryWindow: MaintenanceQueryWindow;
}

export interface MaintenanceAssetScheduleDto {
  assetId: string;
  planId: string | null;
  planStatus: MaintenancePlanStatus | "NO_PLAN" | string;
  nextDueDate: string | null;
  nextFutureDueDate: string | null;
  dueStatus: MaintenanceAssetDueStatus | null;
  hasOutstandingObligations: boolean;
  asset: MaintenanceAssetProjectionDto | null;
}

export interface MaintenanceProgressDto {
  queryWindow: MaintenanceQueryWindow;
  total: number;
  planned: number;
  completed: number;
  notApplicable: number;
  completionRate: number;
  statusCounts: Record<MaintenanceDueStatus, number>;
}

export interface MaintenancePlanListQuery {
  page?: number;
  limit?: number;
  q?: string;
  assetId?: string;
  departmentId?: string;
  locationId?: string;
  categoryId?: string;
  status?: MaintenancePlanStatus;
  include?: "asset";
}

export interface MaintenancePlanDetailQuery {
  include?: "asset";
  revisionPage?: number;
  revisionLimit?: number;
  pausePage?: number;
  pauseLimit?: number;
  auditPage?: number;
  auditLimit?: number;
}

export interface MaintenancePeriodListQuery {
  page?: number;
  limit?: number;
  q?: string;
  assetId?: string;
  planId?: string;
  departmentId?: string;
  locationId?: string;
  categoryId?: string;
  from?: string;
  to?: string;
  dueStatus?: MaintenanceDueStatus;
  include?: "asset";
}

export interface MaintenancePeriodDetailQuery {
  include?: "asset";
  workPage?: number;
  workLimit?: number;
}

export interface MaintenanceAssetListQuery {
  page?: number;
  limit?: number;
  q?: string;
  assetId?: string;
  departmentId?: string;
  locationId?: string;
  categoryId?: string;
  dueStatus?: MaintenanceAssetDueStatus;
  include?: "asset";
}

export interface MaintenanceProgressQuery {
  q?: string;
  assetId?: string;
  planId?: string;
  departmentId?: string;
  locationId?: string;
  categoryId?: string;
  from?: string;
  to?: string;
}

export interface CreateMaintenancePlanPayload {
  assetId: string;
  name: string;
  anchorDate: string;
  intervalValue: number;
  intervalUnit: MaintenanceIntervalUnit;
  checklist: MaintenanceChecklistItemApiDto[];
}

export interface UpdateMaintenancePlanPayload {
  name?: string;
  anchorDate?: string;
  intervalValue?: number;
  intervalUnit?: MaintenanceIntervalUnit;
  checklist?: MaintenanceChecklistItemApiDto[];
  reason: string;
  expectedVersion: string;
  expectedRevisionNo: number;
}

export interface MaintenanceLifecyclePayload {
  reason: string;
  expectedVersion: string;
  expectedRevisionNo: number;
}

export class MaintenanceApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code: string = "MAINTENANCE_API_ERROR",
    public readonly field: string | null = null,
    public readonly details: unknown = null
  ) {
    super(message);
    this.name = "MaintenanceApiError";
  }
}

const CANONICAL_ID_REGEX = /^[1-9][0-9]{0,18}$/;
const MAX_BIGINT = BigInt("9223372036854775807");
const CHECKLIST_KEY_REGEX = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;

export function isCanonicalMaintenanceId(value: string | null | undefined): value is string {
  if (!value || !CANONICAL_ID_REGEX.test(value)) return false;
  try {
    return BigInt(value) <= MAX_BIGINT;
  } catch {
    return false;
  }
}

/**
 * Chuyển đổi checklist từ cấu trúc UI sang đúng wire contract Backend:
 * key: /^[A-Za-z][A-Za-z0-9_-]{0,63}$/ duy nhất; label 1..500; required & measurementRequired boolean.
 */
export function toApiChecklist(
  items: MaintenanceChecklistItem[]
): MaintenanceChecklistItemApiDto[] {
  const used = new Set<string>();

  return items.map((item, index) => {
    const rawId = (item.id || "").trim();
    let candidate = CHECKLIST_KEY_REGEX.test(rawId)
      ? rawId
      : `item_${index + 1}_${rawId.replace(/[^A-Za-z0-9_-]/g, "")}`.slice(0, 64);

    if (!CHECKLIST_KEY_REGEX.test(candidate)) {
      candidate = `item_${index + 1}`;
    }

    let suffix = 2;
    let uniqueKey = candidate;
    while (used.has(uniqueKey)) {
      const tail = `_${suffix++}`;
      uniqueKey = `${candidate.slice(0, 64 - tail.length)}${tail}`;
    }
    used.add(uniqueKey);

    return {
      key: uniqueKey,
      label: item.name.trim(),
      required: Boolean(item.required),
      measurementRequired: Boolean(item.measurementRequired),
    };
  });
}

export function fromApiChecklist(
  items: MaintenanceChecklistItemApiDto[] | null | undefined
): MaintenanceChecklistItem[] {
  if (!Array.isArray(items)) return [];
  return items.map((item, index) => ({
    id: item.key || `item_${index + 1}`,
    name: item.label || "",
    required: Boolean(item.required),
    measurementRequired: Boolean(item.measurementRequired),
  }));
}

export function checklistSignature(
  items: MaintenanceChecklistItemApiDto[]
): string {
  return JSON.stringify(
    items.map((i) => ({
      key: i.key,
      label: i.label.trim(),
      required: Boolean(i.required),
      measurementRequired: Boolean(i.measurementRequired),
    }))
  );
}

/**
 * Chuẩn hóa thông điệp lỗi tiếng Việt an toàn dựa trên error.code / HTTP status
 * theo mục 4 của docs/api/MAINTENANCE-API-INTEGRATION.md.
 */
export function formatMaintenanceApiError(error: unknown): string {
  if (error instanceof MaintenanceApiError) {
    switch (error.code) {
      case "AUTH_REQUIRED":
      case "AUTH_INVALID_TOKEN":
        return "Phiên đăng nhập đã hết hạn hoặc không hợp lệ. Vui lòng đăng nhập lại.";
      case "FORBIDDEN":
        return "Bạn không có đủ quyền thực hiện thao tác hoặc truy cập dữ liệu bảo trì này.";
      case "MAINTENANCE_NOT_FOUND":
        return "Tài nguyên bảo trì không tồn tại hoặc nằm ngoài phạm vi dữ liệu được cấp.";
      case "ACTIVE_PLAN_EXISTS":
        return "Tài sản này đã có kế hoạch bảo trì đang áp dụng hoặc tạm dừng.";
      case "REVISION_CONFLICT":
        return "Kế hoạch đã được cập nhật bởi thao tác khác. Vui lòng tải lại dữ liệu mới nhất trước khi thực hiện lại.";
      case "INVALID_STATE":
        return (
          error.message ||
          "Trạng thái hiện tại của kế hoạch, tài sản hoặc kỳ tồn đọng không cho phép thực hiện thao tác này."
        );
      case "VALIDATION_ERROR": {
        const budget =
          error.details &&
          typeof error.details === "object" &&
          "budget" in error.details
            ? String((error.details as { budget?: unknown }).budget ?? "")
            : "";
        if (budget) {
          return "Phạm vi truy vấn vượt giới hạn xử lý của hệ thống. Vui lòng thu hẹp bộ lọc hoặc khoảng thời gian.";
        }
        return error.message || "Dữ liệu gửi lên không hợp lệ. Vui lòng kiểm tra lại.";
      }
      case "PAYLOAD_TOO_LARGE":
        return "Dữ liệu gửi lên vượt quá dung lượng cho phép (256 KiB).";
      case "AUTHORIZATION_NOT_CONFIGURED":
        return "Dịch vụ bảo trì chưa sẵn sàng do kết nối DB chưa chạy đúng role runtime bảo trì (ips_app_runtime_v1).";
      case "DATABASE_UNAVAILABLE":
      case "AUTH_NOT_CONFIGURED":
      case "AUTH_PROVIDER_UNAVAILABLE":
        return "Dịch vụ bảo trì tạm thời không khả dụng. Vui lòng thử lại sau.";
      default:
        if (error.status === 401) {
          return "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.";
        }
        if (error.status === 403) {
          return "Bạn không có quyền truy cập chức năng bảo trì này.";
        }
        if (error.status === 404) {
          return "Không tìm thấy dữ liệu bảo trì trong phạm vi được phép.";
        }
        if (error.status === 503) {
          return "Dịch vụ bảo trì tạm thời chưa sẵn sàng. Vui lòng thử lại sau.";
        }
        return error.message || "Không thể xử lý yêu cầu bảo trì. Vui lòng thử lại.";
    }
  }

  if (error instanceof Error) {
    return error.message;
  }

  return "Không thể kết nối tới dịch vụ bảo trì. Vui lòng kiểm tra mạng và thử lại.";
}

function buildSearchParams(params: Record<string, string | number | undefined>): string {
  const sp = new URLSearchParams();
  for (const [key, raw] of Object.entries(params)) {
    if (raw === undefined || raw === null) continue;
    const str = typeof raw === "number" ? String(raw) : raw.trim();
    if (!str) continue;
    sp.set(key, str);
  }
  const serialized = sp.toString();
  return serialized ? `?${serialized}` : "";
}

type RawApiEnvelope<T> = {
  success?: boolean;
  message?: string;
  data?: T;
  pagination?: MaintenancePagination;
  queryWindow?: MaintenanceQueryWindow;
  error?: {
    code?: string;
    field?: string | null;
    details?: unknown;
  };
};

async function maintenanceRequest<T>(
  path: string,
  options: {
    method: "GET" | "POST" | "PATCH";
    body?: unknown;
    signal?: AbortSignal;
  }
): Promise<RawApiEnvelope<T>> {
  const init: RequestInit = {
    method: options.method,
    cache: "no-store",
    signal: options.signal,
  };

  if (options.method !== "GET" && options.body !== undefined) {
    init.headers = {
      "Content-Type": "application/json",
    };
    init.body = JSON.stringify(options.body);
  }

  const response = await authorizedFetch(path, init);
  const payload = (await response.json().catch(() => null)) as RawApiEnvelope<T> | null;

  if (response.status === 401) {
    clearStoredAuthSession();
  }

  if (!response.ok || !payload || payload.success !== true) {
    const code = payload?.error?.code || (response.status === 401 ? "AUTH_REQUIRED" : "MAINTENANCE_API_ERROR");
    const field = payload?.error?.field ?? null;
    const details = payload?.error?.details ?? null;
    const message =
      payload?.message ||
      (response.status === 503
        ? "Dịch vụ bảo trì tạm thời không khả dụng."
        : "Yêu cầu bảo trì thất bại.");
    throw new MaintenanceApiError(response.status, message, code, field, details);
  }

  return payload;
}

/**
 * 1. GET /api/maintenance/plans — Danh sách kế hoạch bảo trì
 */
export async function fetchMaintenancePlans(
  query: MaintenancePlanListQuery = {},
  signal?: AbortSignal
): Promise<PaginatedList<MaintenancePlanReadDto>> {
  const qs = buildSearchParams({
    page: query.page,
    limit: query.limit,
    q: query.q,
    assetId: query.assetId,
    departmentId: query.departmentId,
    locationId: query.locationId,
    categoryId: query.categoryId,
    status: query.status,
    include: query.include,
  });

  const payload = await maintenanceRequest<MaintenancePlanReadDto[]>(
    `/api/maintenance/plans${qs}`,
    { method: "GET", signal }
  );

  return {
    data: Array.isArray(payload.data) ? payload.data : [],
    pagination: payload.pagination ?? {
      page: query.page ?? 1,
      limit: query.limit ?? 20,
      total: 0,
      totalPages: 0,
    },
  };
}

/**
 * 2. POST /api/maintenance/plans — Tạo mới kế hoạch bảo trì định kỳ
 */
export async function createMaintenancePlanApi(
  input: CreateMaintenancePlanPayload
): Promise<MaintenancePlanWriteDto> {
  if (!isCanonicalMaintenanceId(input.assetId)) {
    throw new MaintenanceApiError(400, "Mã tài sản không hợp lệ.", "VALIDATION_ERROR", "assetId");
  }

  const payload = await maintenanceRequest<MaintenancePlanWriteDto>(
    "/api/maintenance/plans",
    {
      method: "POST",
      body: {
        assetId: input.assetId,
        name: input.name.trim(),
        anchorDate: input.anchorDate,
        intervalValue: input.intervalValue,
        intervalUnit: input.intervalUnit,
        checklist: input.checklist,
      },
    }
  );

  if (!payload.data) {
    throw new MaintenanceApiError(500, "Phản hồi tạo kế hoạch không hợp lệ.", "INTERNAL_SERVER_ERROR");
  }

  return payload.data;
}

/**
 * 3. GET /api/maintenance/plans/{id} — Chi tiết kế hoạch kèm lịch sử revisions/pauses/audit
 */
export async function fetchMaintenancePlanDetail(
  planId: string,
  query: MaintenancePlanDetailQuery = {},
  signal?: AbortSignal
): Promise<MaintenancePlanDetailDto> {
  if (!isCanonicalMaintenanceId(planId)) {
    throw new MaintenanceApiError(404, "Kế hoạch bảo trì không tồn tại.", "MAINTENANCE_NOT_FOUND");
  }

  const qs = buildSearchParams({
    include: query.include,
    revisionPage: query.revisionPage,
    revisionLimit: query.revisionLimit,
    pausePage: query.pausePage,
    pauseLimit: query.pauseLimit,
    auditPage: query.auditPage,
    auditLimit: query.auditLimit,
  });

  const payload = await maintenanceRequest<MaintenancePlanDetailDto>(
    `/api/maintenance/plans/${encodeURIComponent(planId)}${qs}`,
    { method: "GET", signal }
  );

  if (!payload.data) {
    throw new MaintenanceApiError(404, "Không tìm thấy kế hoạch bảo trì.", "MAINTENANCE_NOT_FOUND");
  }

  return payload.data;
}

/**
 * 4. PATCH /api/maintenance/plans/{id} — Điều chỉnh kế hoạch (chỉ gửi các trường thay đổi)
 */
export async function updateMaintenancePlanApi(
  planId: string,
  input: UpdateMaintenancePlanPayload
): Promise<MaintenancePlanWriteDto> {
  if (!isCanonicalMaintenanceId(planId)) {
    throw new MaintenanceApiError(400, "Mã kế hoạch không hợp lệ.", "VALIDATION_ERROR", "planId");
  }

  const body: Record<string, unknown> = {
    reason: input.reason.trim(),
    expectedVersion: input.expectedVersion,
    expectedRevisionNo: input.expectedRevisionNo,
  };

  if (input.name !== undefined) body.name = input.name.trim();
  if (input.anchorDate !== undefined) body.anchorDate = input.anchorDate;
  if (input.intervalValue !== undefined) body.intervalValue = input.intervalValue;
  if (input.intervalUnit !== undefined) body.intervalUnit = input.intervalUnit;
  if (input.checklist !== undefined) body.checklist = input.checklist;

  const payload = await maintenanceRequest<MaintenancePlanWriteDto>(
    `/api/maintenance/plans/${encodeURIComponent(planId)}`,
    { method: "PATCH", body }
  );

  if (!payload.data) {
    throw new MaintenanceApiError(500, "Phản hồi cập nhật kế hoạch không hợp lệ.", "INTERNAL_SERVER_ERROR");
  }

  return payload.data;
}

/**
 * 5–7. POST /api/maintenance/plans/{id}/(pause|resume|end) — Chuyển trạng thái kế hoạch
 */
export async function executeMaintenancePlanActionApi(
  planId: string,
  action: MaintenancePlanLifecycleAction,
  input: MaintenanceLifecyclePayload
): Promise<MaintenancePlanWriteDto> {
  if (!isCanonicalMaintenanceId(planId)) {
    throw new MaintenanceApiError(400, "Mã kế hoạch không hợp lệ.", "VALIDATION_ERROR", "planId");
  }

  const slug = action === "PAUSE" ? "pause" : action === "RESUME" ? "resume" : "end";

  const payload = await maintenanceRequest<MaintenancePlanWriteDto>(
    `/api/maintenance/plans/${encodeURIComponent(planId)}/${slug}`,
    {
      method: "POST",
      body: {
        reason: input.reason.trim(),
        expectedVersion: input.expectedVersion,
        expectedRevisionNo: input.expectedRevisionNo,
      },
    }
  );

  if (!payload.data) {
    throw new MaintenanceApiError(500, "Phản hồi chuyển trạng thái không hợp lệ.", "INTERNAL_SERVER_ERROR");
  }

  return payload.data;
}

/**
 * 8. GET /api/maintenance/periods — Danh sách kỳ bảo trì (đã sinh & dự kiến) trong cửa sổ thời gian
 */
export async function fetchMaintenancePeriods(
  query: MaintenancePeriodListQuery = {},
  signal?: AbortSignal
): Promise<MaintenancePeriodListResponse> {
  const hasFrom = Boolean(query.from?.trim());
  const hasTo = Boolean(query.to?.trim());
  if (hasFrom !== hasTo) {
    throw new MaintenanceApiError(
      400,
      "Cần nhập đồng thời cả Từ ngày và Đến ngày (hoặc để trống cả hai).",
      "VALIDATION_ERROR"
    );
  }

  const qs = buildSearchParams({
    page: query.page,
    limit: query.limit,
    q: query.q,
    assetId: query.assetId,
    planId: query.planId,
    departmentId: query.departmentId,
    locationId: query.locationId,
    categoryId: query.categoryId,
    from: hasFrom ? query.from : undefined,
    to: hasTo ? query.to : undefined,
    dueStatus: query.dueStatus,
    include: query.include,
  });

  const payload = await maintenanceRequest<MaintenancePeriodDto[]>(
    `/api/maintenance/periods${qs}`,
    { method: "GET", signal }
  );

  return {
    data: Array.isArray(payload.data) ? payload.data : [],
    pagination: payload.pagination ?? {
      page: query.page ?? 1,
      limit: query.limit ?? 20,
      total: 0,
      totalPages: 0,
    },
    queryWindow: payload.queryWindow ?? { from: "", to: "" },
  };
}

/**
 * 9. GET /api/maintenance/periods/{id} — Chi tiết kỳ đã materialize (chỉ gọi khi id !== null)
 */
export async function fetchMaintenancePeriodDetail(
  periodId: string,
  query: MaintenancePeriodDetailQuery = {},
  signal?: AbortSignal
): Promise<MaintenancePeriodDetailDto> {
  if (!isCanonicalMaintenanceId(periodId)) {
    throw new MaintenanceApiError(404, "Kỳ bảo trì không tồn tại.", "MAINTENANCE_NOT_FOUND");
  }

  const qs = buildSearchParams({
    include: query.include,
    workPage: query.workPage,
    workLimit: query.workLimit,
  });

  const payload = await maintenanceRequest<MaintenancePeriodDetailDto>(
    `/api/maintenance/periods/${encodeURIComponent(periodId)}${qs}`,
    { method: "GET", signal }
  );

  if (!payload.data) {
    throw new MaintenanceApiError(404, "Không tìm thấy chi tiết kỳ bảo trì.", "MAINTENANCE_NOT_FOUND");
  }

  return payload.data;
}

/**
 * 10. GET /api/maintenance/assets — Danh sách tài sản & tình trạng lịch bảo trì (gồm NO_PLAN)
 */
export async function fetchMaintenanceAssets(
  query: MaintenanceAssetListQuery = {},
  signal?: AbortSignal
): Promise<PaginatedList<MaintenanceAssetScheduleDto>> {
  const qs = buildSearchParams({
    page: query.page,
    limit: query.limit,
    q: query.q,
    assetId: query.assetId,
    departmentId: query.departmentId,
    locationId: query.locationId,
    categoryId: query.categoryId,
    dueStatus: query.dueStatus,
    include: query.include,
  });

  const payload = await maintenanceRequest<MaintenanceAssetScheduleDto[]>(
    `/api/maintenance/assets${qs}`,
    { method: "GET", signal }
  );

  return {
    data: Array.isArray(payload.data) ? payload.data : [],
    pagination: payload.pagination ?? {
      page: query.page ?? 1,
      limit: query.limit ?? 20,
      total: 0,
      totalPages: 0,
    },
  };
}

/**
 * 11. GET /api/maintenance/progress — Tổng hợp tiến độ bảo trì trong cửa sổ thời gian
 */
export async function fetchMaintenanceProgress(
  query: MaintenanceProgressQuery = {},
  signal?: AbortSignal
): Promise<MaintenanceProgressDto> {
  const hasFrom = Boolean(query.from?.trim());
  const hasTo = Boolean(query.to?.trim());
  if (hasFrom !== hasTo) {
    throw new MaintenanceApiError(
      400,
      "Cần nhập đồng thời cả Từ ngày và Đến ngày (hoặc để trống cả hai).",
      "VALIDATION_ERROR"
    );
  }

  const qs = buildSearchParams({
    q: query.q,
    assetId: query.assetId,
    planId: query.planId,
    departmentId: query.departmentId,
    locationId: query.locationId,
    categoryId: query.categoryId,
    from: hasFrom ? query.from : undefined,
    to: hasTo ? query.to : undefined,
  });

  const payload = await maintenanceRequest<MaintenanceProgressDto>(
    `/api/maintenance/progress${qs}`,
    { method: "GET", signal }
  );

  if (!payload.data) {
    throw new MaintenanceApiError(500, "Phản hồi tiến độ bảo trì không hợp lệ.", "INTERNAL_SERVER_ERROR");
  }

  return payload.data;
}
