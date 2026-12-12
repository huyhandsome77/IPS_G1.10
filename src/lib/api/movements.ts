/**
 * Tầng Tích hợp FE/BE cho Quản lý Biến động Thiết bị (Sprint 4 - FR-03)
 * Dự án: IPS_G1.10 - Security Asset Management System
 * Task: G1GO-57 (Trần Nguyễn Hữu Trí)
 * Bao phủ đầy đủ 22 API theo docs/api/SPRINT-4-FRONTEND-HANDOVER.md
 */

import { authorizedFetch, getStoredAuthSession } from "@/lib/api/auth";
import { toIsoDateTimeWithOffset } from "@/lib/api/allocations";
import type { ConditionStatus, LifecycleStatus } from "@/types/asset";

export interface MovementPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

interface ApiSuccessEnvelope<T> {
  success: true;
  message?: string;
  data: T;
  pagination?: MovementPagination;
}

interface ApiErrorEnvelope {
  success: false;
  message: string;
  error?: {
    code?: string;
    field?: string | null;
    details?: unknown;
  };
}

type ApiEnvelope<T> = ApiSuccessEnvelope<T> | ApiErrorEnvelope;

export type MovementBusinessState =
  | "AWAITING_HANDOVER"
  | "AWAITING_RECEIPT"
  | "AWAITING_RECONCILIATION"
  | "COMPLETED"
  | "CANCELLED";

export type MovementTransactionType =
  | "ALLOCATION"
  | "TRANSFER"
  | "RECOVERY"
  | "LOCATION_CHANGE";

export type MovementTransactionStatus =
  | "DRAFT"
  | "PENDING"
  | "COMPLETED"
  | "CANCELLED";

export type MovementReceiptResult = "RECEIVED" | "NOT_RECEIVED";

export type ExceptionCategory =
  | "RECEIVER_LOCKED"
  | "RECEIVER_PERMISSION_REVOKED"
  | "RECEIVER_INELIGIBLE";

export interface ApiNamedUser {
  id: string;
  fullName: string;
}

export interface ApiMovementPartyDto {
  departmentId: string | null;
  department: { id: string; departmentName: string } | null;
  locationId: string | null;
  location: { id: string; locationName: string } | null;
  custodianId: string | null;
  custodian: ApiNamedUser | null;
}

export interface ApiMovementInspectionDto {
  inspectedBy: string;
  inspector: ApiNamedUser | null;
  inspectedAt: string;
  result: "ELIGIBLE_FOR_TRANSFER" | "NOT_ELIGIBLE";
  note: string | null;
}

export interface ApiMovementReconciliationDto {
  reconciledBy: string;
  reconciler: ApiNamedUser | null;
  reconciledAt: string;
  note: string;
}

export interface ApiMovementCancellationDto {
  cancelType: "NORMAL" | "EXCEPTIONAL";
  exceptionCategory: ExceptionCategory | null;
  cancelledBy: string;
  canceller: ApiNamedUser | null;
  cancelledAt: string;
  reason: string;
}

export interface ApiMovementAssetSummaryDto {
  id: string;
  assetCode: string;
  assetName: string;
  serialNumber: string | null;
  lifecycleStatus: LifecycleStatus;
  conditionStatus: ConditionStatus;
  model?: {
    id: string;
    modelName: string;
    category: { id: string; categoryName: string };
  } | null;
}

export interface ApiMovementItemDto {
  id: string;
  assetId: string;
  asset: ApiMovementAssetSummaryDto | null;
  from: ApiMovementPartyDto;
  to: ApiMovementPartyDto;
  designatedRecipient: ApiNamedUser | null;
  conditionAfter: ConditionStatus | null;
  inspection: ApiMovementInspectionDto | null;
  note: string | null;
  warnings: string[];
}

export interface ApiMovementTicketDto {
  id: string;
  visibility: "FULL" | "PERSONAL";
  businessState: MovementBusinessState;
  transactionCode: string;
  transactionType: MovementTransactionType;
  status: MovementTransactionStatus;
  allocationType: string | null;
  reason: string | null;
  createdBy: string | null;
  creator: ApiNamedUser | null;
  handoverBy: string | null;
  handover: ApiNamedUser | null;
  expectedReceiverId: string | null;
  expectedReceiver: ApiNamedUser | null;
  respondedBy: string | null;
  responder: ApiNamedUser | null;
  receivedBy: string | null;
  receiver: ApiNamedUser | null;
  completedBy: string | null;
  completer: ApiNamedUser | null;
  receiptResult: MovementReceiptResult | null;
  receiptNote: string | null;
  expectedHandoverAt: string | null;
  respondedAt: string | null;
  receivedAt: string | null;
  completedAt: string | null;
  inspection: ApiMovementInspectionDto | null;
  reconciliation: ApiMovementReconciliationDto | null;
  cancellation: ApiMovementCancellationDto | null;
  createdAt: string;
  updatedAt: string;
  assetId: string | null;
  assetCode: string | null;
  assetName: string | null;
  asset: ApiMovementAssetSummaryDto | null;
  from: ApiMovementPartyDto | null;
  to: ApiMovementPartyDto | null;
  designatedRecipient: ApiNamedUser | null;
  conditionAfter: ConditionStatus | null;
  items: ApiMovementItemDto[];
}

export interface ApiMovementHistoryEventDto {
  id: string;
  eventType: string;
  oldValue: string | null;
  newValue: string | null;
  changedBy: string | null;
  changer: ApiNamedUser | null;
  createdAt: string;
}

export interface ApiMovementHistoryEntryDto extends ApiMovementTicketDto {
  transactionId: string;
  effectiveAt: string | null;
  eventType: string | null;
  events: ApiMovementHistoryEventDto[];
}

export interface ApiEligibleMovementAssetDto {
  id: string;
  assetCode: string;
  assetName: string;
  serialNumber: string | null;
  conditionStatus: ConditionStatus;
  lifecycleStatus: LifecycleStatus;
  departmentId: string | null;
  department: { id: string; departmentName: string } | null;
  locationId: string | null;
  location: { id: string; locationName: string } | null;
  custodianId: string | null;
  custodian: ApiNamedUser | null;
  model: {
    id: string;
    modelName: string;
    category: { id: string; categoryName: string };
  };
  category: { id: string; categoryName: string };
  warnings: string[];
}

export interface ApiOptionUser {
  id: string;
  fullName: string;
  departmentId: string | null;
}

export interface ApiOptionDepartment {
  id: string;
  departmentCode: string;
  departmentName: string;
  parentId: string | null;
}

export interface ApiOptionLocation {
  id: string;
  locationCode: string;
  locationName: string;
  locationType: string;
  parentId?: string | null;
}

export class MovementApiClientError extends Error {
  status: number;
  code: string;
  field: string | null;

  constructor(
    message: string,
    status: number,
    code = "API_ERROR",
    field: string | null = null
  ) {
    super(message);
    this.name = "MovementApiClientError";
    this.status = status;
    this.code = code;
    this.field = field;
  }
}

export function hasPermission(permission: string): boolean {
  const perms = getStoredAuthSession()?.permissions;
  if (!perms || perms.length === 0) return true; // Cho phép UI hiển thị nếu /api/auth/me chưa load xong; server luôn là quyết định cuối
  return perms.includes(permission);
}

export function getCurrentUserId(): string | null {
  return getStoredAuthSession()?.user?.id ?? null;
}

export const businessStateLabels: Record<MovementBusinessState, string> = {
  AWAITING_HANDOVER: "Chờ bàn giao",
  AWAITING_RECEIPT: "Chờ tiếp nhận",
  AWAITING_RECONCILIATION: "Chờ đối chiếu",
  COMPLETED: "Hoàn tất",
  CANCELLED: "Đã hủy",
};

export const businessStateColors: Record<MovementBusinessState, string> = {
  AWAITING_HANDOVER: "bg-amber-100 text-amber-700",
  AWAITING_RECEIPT: "bg-blue-100 text-blue-700",
  AWAITING_RECONCILIATION: "bg-red-100 text-red-700",
  COMPLETED: "bg-green-100 text-green-700",
  CANCELLED: "bg-slate-100 text-slate-600",
};

export const transactionTypeLabels: Record<MovementTransactionType, string> = {
  ALLOCATION: "Phân bổ / Bàn giao",
  TRANSFER: "Điều chuyển",
  RECOVERY: "Thu hồi",
  LOCATION_CHANGE: "Thay đổi vị trí",
};

function mapMovementError(
  status: number,
  json: ApiErrorEnvelope | null,
  fallback: string
): MovementApiClientError {
  const code = json?.error?.code || "API_ERROR";
  const field = json?.error?.field ?? null;

  if (status === 401) {
    return new MovementApiClientError(
      "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.",
      status,
      code,
      field
    );
  }

  const codeMessages: Record<string, string> = {
    RECEIPT_FORBIDDEN:
      "Chỉ người nhận được chỉ định trên phiếu mới được phép xác nhận tiếp nhận.",
    RECEIPT_NOTE_REQUIRED: "Vui lòng nhập lý do chưa tiếp nhận tài sản.",
    ASSET_PENDING_TRANSACTION:
      "Tài sản đang thuộc một giao dịch chờ xử lý khác. Vui lòng hoàn tất hoặc đối chiếu phiếu hiện tại trước.",
    TRANSACTION_CONFLICT:
      "Dữ liệu giao dịch vừa thay đổi hoặc xung đột. Vui lòng tải lại trang.",
    ASSET_CONDITION_BLOCKED:
      "Tài sản đang hư hỏng (BROKEN), không được phép điều chuyển.",
    INSPECTION_REQUIRED:
      "Tài sản ở tình trạng Cần kiểm tra / Chưa đánh giá cần xác nhận kết quả kiểm tra thực tế đạt yêu cầu trước khi bàn giao.",
    INVALID_MOVEMENT_TARGET:
      "Thông tin đích chưa thay đổi đơn vị hoặc người phụ trách. Nếu chỉ đổi vị trí, hãy dùng chức năng Thay đổi vị trí.",
    LOCATION_UNCHANGED: "Vị trí mới phải khác vị trí hiện tại của tài sản.",
    INVALID_WAREHOUSE_LOCATION:
      "Vị trí lưu giữ thu hồi phải là kho (WAREHOUSE) đang hoạt động.",
    RECONCILIATION_REQUIRED:
      "Phiếu đã bị từ chối tiếp nhận và cần thực hiện Đối chiếu tại nguồn trước khi mở khóa tài sản.",
    EXCEPTION_CONDITION_NOT_MET:
      "Chưa đáp ứng điều kiện hủy ngoại lệ trong hệ thống (tài khoản người nhận vẫn đang hợp lệ/hoạt động).",
    FORBIDDEN:
      "Tài khoản hiện tại không đủ quyền hạn RBAC hoặc phạm vi dữ liệu cho thao tác này.",
    AUTHORITY_FORBIDDEN:
      "Người được chọn hoặc tài khoản thao tác không có đủ thẩm quyền RBAC nguồn/đích.",
  };

  const message = json?.message || codeMessages[code] || fallback;
  return new MovementApiClientError(message, status, code, field);
}

async function parseResponse<T>(
  response: Response,
  fallbackError: string
): Promise<ApiSuccessEnvelope<T>> {
  const json = (await response.json().catch(() => null)) as ApiEnvelope<T> | null;
  if (!response.ok || !json || !json.success) {
    throw mapMovementError(
      response.status,
      json && !json.success ? json : null,
      fallbackError
    );
  }
  return json;
}

// ============================================================================
// API-01 & API-06: Eligible assets for Transfer / Recovery
// ============================================================================

export async function fetchEligibleForTransfer(params?: {
  page?: number;
  limit?: number;
  search?: string;
}): Promise<{ data: ApiEligibleMovementAssetDto[]; pagination?: MovementPagination }> {
  const q = new URLSearchParams();
  q.set("page", String(params?.page ?? 1));
  q.set("limit", String(params?.limit ?? 100));
  if (params?.search) q.set("search", params.search);

  const res = await authorizedFetch(`/api/assets/eligible-for-transfer?${q}`, {
    method: "GET",
    cache: "no-store",
  });
  const json = await parseResponse<ApiEligibleMovementAssetDto[]>(
    res,
    "Không thể tải danh sách tài sản đủ điều kiện điều chuyển."
  );
  return { data: json.data, pagination: json.pagination };
}

export async function fetchEligibleForRecovery(params?: {
  page?: number;
  limit?: number;
  search?: string;
}): Promise<{ data: ApiEligibleMovementAssetDto[]; pagination?: MovementPagination }> {
  const q = new URLSearchParams();
  q.set("page", String(params?.page ?? 1));
  q.set("limit", String(params?.limit ?? 100));
  if (params?.search) q.set("search", params.search);

  const res = await authorizedFetch(`/api/assets/eligible-for-recovery?${q}`, {
    method: "GET",
    cache: "no-store",
  });
  const json = await parseResponse<ApiEligibleMovementAssetDto[]>(
    res,
    "Không thể tải danh sách tài sản đủ điều kiện thu hồi."
  );
  return { data: json.data, pagination: json.pagination };
}

// ============================================================================
// API-02..05 & API-15..17: Transfer CRUD, Deliver, Receipt, Cancel
// ============================================================================

export async function fetchTransfers(params?: {
  page?: number;
  limit?: number;
  search?: string;
  businessState?: MovementBusinessState;
}): Promise<ApiMovementTicketDto[]> {
  const q = new URLSearchParams();
  q.set("page", String(params?.page ?? 1));
  q.set("limit", String(params?.limit ?? 100));
  if (params?.search) q.set("search", params.search);
  if (params?.businessState) q.set("businessState", params.businessState);

  const res = await authorizedFetch(`/api/transfers?${q}`, {
    method: "GET",
    cache: "no-store",
  });
  const json = await parseResponse<ApiMovementTicketDto[]>(
    res,
    "Không thể tải danh sách phiếu điều chuyển."
  );
  return json.data;
}

export async function fetchTransferById(
  id: string
): Promise<ApiMovementTicketDto | null> {
  const res = await authorizedFetch(`/api/transfers/${encodeURIComponent(id)}`, {
    method: "GET",
    cache: "no-store",
  });
  if (res.status === 404) return null;
  const json = await parseResponse<ApiMovementTicketDto>(
    res,
    "Không thể tải chi tiết phiếu điều chuyển."
  );
  return json.data;
}

export async function createTransferApi(input: {
  assetId: string;
  departmentId: string | null;
  custodianId: string;
  locationId: string;
  expectedHandoverAt?: string | null;
  reason: string;
  note?: string | null;
}): Promise<ApiMovementTicketDto> {
  const payload: Record<string, unknown> = {
    assetId: String(input.assetId),
    departmentId: input.departmentId ? String(input.departmentId) : null,
    custodianId: String(input.custodianId),
    expectedReceiverId: String(input.custodianId),
    locationId: String(input.locationId),
    reason: input.reason.trim(),
  };
  if (input.expectedHandoverAt) {
    payload.expectedHandoverAt = toIsoDateTimeWithOffset(input.expectedHandoverAt);
  }
  if (input.note && input.note.trim()) {
    payload.note = input.note.trim();
  }

  const res = await authorizedFetch("/api/transfers", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const json = await parseResponse<ApiMovementTicketDto>(
    res,
    "Không thể tạo phiếu điều chuyển."
  );
  return json.data;
}

export async function patchTransferApi(
  id: string,
  input: {
    departmentId?: string | null;
    custodianId?: string;
    locationId?: string;
    expectedHandoverAt?: string | null;
    reason?: string;
    note?: string | null;
  }
): Promise<ApiMovementTicketDto> {
  const payload: Record<string, unknown> = {};
  if (input.departmentId !== undefined) {
    payload.departmentId = input.departmentId ? String(input.departmentId) : null;
  }
  if (input.custodianId !== undefined) {
    payload.custodianId = String(input.custodianId);
    payload.expectedReceiverId = String(input.custodianId);
  }
  if (input.locationId !== undefined) {
    payload.locationId = String(input.locationId);
  }
  if (input.expectedHandoverAt !== undefined) {
    payload.expectedHandoverAt = input.expectedHandoverAt
      ? toIsoDateTimeWithOffset(input.expectedHandoverAt)
      : null;
  }
  if (input.reason !== undefined) {
    payload.reason = input.reason.trim();
  }
  if (input.note !== undefined) {
    payload.note = input.note && input.note.trim() ? input.note.trim() : null;
  }

  const res = await authorizedFetch(`/api/transfers/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const json = await parseResponse<ApiMovementTicketDto>(
    res,
    "Không thể cập nhật phiếu điều chuyển."
  );
  return json.data;
}

export async function deliverTransferApi(
  id: string,
  input: {
    handoverBy: string;
    expectedHandoverAt: string;
    inspection?: {
      result: "ELIGIBLE_FOR_TRANSFER" | "NOT_ELIGIBLE";
      note?: string | null;
    } | null;
  }
): Promise<ApiMovementTicketDto> {
  const payload: Record<string, unknown> = {
    handoverBy: String(input.handoverBy),
    expectedHandoverAt: toIsoDateTimeWithOffset(input.expectedHandoverAt),
  };
  if (input.inspection) {
    payload.inspection = {
      result: input.inspection.result,
      ...(input.inspection.note?.trim()
        ? { note: input.inspection.note.trim() }
        : {}),
    };
  }

  const res = await authorizedFetch(
    `/api/transfers/${encodeURIComponent(id)}/deliver`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
  const json = await parseResponse<ApiMovementTicketDto>(
    res,
    "Không thể ghi nhận bàn giao điều chuyển."
  );
  return json.data;
}

export async function receiptTransferApi(
  id: string,
  input: {
    result: MovementReceiptResult;
    conditionAfter?: ConditionStatus;
    note?: string;
  }
): Promise<ApiMovementTicketDto> {
  const payload: Record<string, unknown> = { result: input.result };
  if (input.result === "RECEIVED") {
    payload.conditionAfter = input.conditionAfter || "GOOD";
    if (input.note?.trim()) payload.note = input.note.trim();
  } else {
    payload.note = (input.note || "").trim();
  }

  const res = await authorizedFetch(
    `/api/transfers/${encodeURIComponent(id)}/receipt`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
  const json = await parseResponse<ApiMovementTicketDto>(
    res,
    "Không thể xác nhận tiếp nhận điều chuyển."
  );
  return json.data;
}

export async function cancelTransferApi(
  id: string,
  input: {
    reason: string;
    exceptionCategory?: ExceptionCategory;
    physicalVerification?: {
      verifiedAtSource: true;
      observedCondition: ConditionStatus;
      note: string;
    };
  }
): Promise<ApiMovementTicketDto> {
  const payload: Record<string, unknown> = { reason: input.reason.trim() };
  if (input.exceptionCategory && input.physicalVerification) {
    payload.exceptionCategory = input.exceptionCategory;
    payload.physicalVerification = {
      verifiedAtSource: true,
      observedCondition: input.physicalVerification.observedCondition,
      note: input.physicalVerification.note.trim(),
    };
  }

  const res = await authorizedFetch(
    `/api/transfers/${encodeURIComponent(id)}/cancel`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
  const json = await parseResponse<ApiMovementTicketDto>(
    res,
    "Không thể hủy phiếu điều chuyển."
  );
  return json.data;
}

// ============================================================================
// API-07..10 & API-18..20: Recovery CRUD, Deliver, Receipt, Cancel
// ============================================================================

export async function fetchRecoveries(params?: {
  page?: number;
  limit?: number;
  search?: string;
  businessState?: MovementBusinessState;
}): Promise<ApiMovementTicketDto[]> {
  const q = new URLSearchParams();
  q.set("page", String(params?.page ?? 1));
  q.set("limit", String(params?.limit ?? 100));
  if (params?.search) q.set("search", params.search);
  if (params?.businessState) q.set("businessState", params.businessState);

  const res = await authorizedFetch(`/api/recoveries?${q}`, {
    method: "GET",
    cache: "no-store",
  });
  const json = await parseResponse<ApiMovementTicketDto[]>(
    res,
    "Không thể tải danh sách phiếu thu hồi."
  );
  return json.data;
}

export async function fetchRecoveryById(
  id: string
): Promise<ApiMovementTicketDto | null> {
  const res = await authorizedFetch(`/api/recoveries/${encodeURIComponent(id)}`, {
    method: "GET",
    cache: "no-store",
  });
  if (res.status === 404) return null;
  const json = await parseResponse<ApiMovementTicketDto>(
    res,
    "Không thể tải chi tiết phiếu thu hồi."
  );
  return json.data;
}

export async function createRecoveryApi(input: {
  assetId: string;
  departmentId?: string | null;
  locationId: string;
  expectedReceiverId: string;
  expectedHandoverAt: string;
  reason: string;
  note?: string | null;
}): Promise<ApiMovementTicketDto> {
  const payload: Record<string, unknown> = {
    assetId: String(input.assetId),
    departmentId: input.departmentId ? String(input.departmentId) : null,
    locationId: String(input.locationId),
    expectedReceiverId: String(input.expectedReceiverId),
    expectedHandoverAt: toIsoDateTimeWithOffset(input.expectedHandoverAt),
    reason: input.reason.trim(),
  };
  if (input.note && input.note.trim()) {
    payload.note = input.note.trim();
  }

  const res = await authorizedFetch("/api/recoveries", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const json = await parseResponse<ApiMovementTicketDto>(
    res,
    "Không thể tạo phiếu thu hồi."
  );
  return json.data;
}

export async function patchRecoveryApi(
  id: string,
  input: {
    departmentId?: string | null;
    locationId?: string;
    expectedReceiverId?: string;
    expectedHandoverAt?: string;
    reason?: string;
    note?: string | null;
  }
): Promise<ApiMovementTicketDto> {
  const payload: Record<string, unknown> = {};
  if (input.departmentId !== undefined) {
    payload.departmentId = input.departmentId ? String(input.departmentId) : null;
  }
  if (input.locationId !== undefined) payload.locationId = String(input.locationId);
  if (input.expectedReceiverId !== undefined) {
    payload.expectedReceiverId = String(input.expectedReceiverId);
  }
  if (input.expectedHandoverAt !== undefined) {
    payload.expectedHandoverAt = toIsoDateTimeWithOffset(input.expectedHandoverAt);
  }
  if (input.reason !== undefined) payload.reason = input.reason.trim();
  if (input.note !== undefined) {
    payload.note = input.note && input.note.trim() ? input.note.trim() : null;
  }

  const res = await authorizedFetch(`/api/recoveries/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const json = await parseResponse<ApiMovementTicketDto>(
    res,
    "Không thể cập nhật phiếu thu hồi."
  );
  return json.data;
}

export async function deliverRecoveryApi(
  id: string,
  input: {
    handoverBy: string;
    expectedHandoverAt: string;
  }
): Promise<ApiMovementTicketDto> {
  const res = await authorizedFetch(
    `/api/recoveries/${encodeURIComponent(id)}/deliver`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        handoverBy: String(input.handoverBy),
        expectedHandoverAt: toIsoDateTimeWithOffset(input.expectedHandoverAt),
      }),
    }
  );
  const json = await parseResponse<ApiMovementTicketDto>(
    res,
    "Không thể ghi nhận bàn giao thu hồi."
  );
  return json.data;
}

export async function receiptRecoveryApi(
  id: string,
  input: {
    result: MovementReceiptResult;
    conditionAfter?: ConditionStatus;
    note?: string;
  }
): Promise<ApiMovementTicketDto> {
  const payload: Record<string, unknown> = { result: input.result };
  if (input.result === "RECEIVED") {
    payload.conditionAfter = input.conditionAfter || "GOOD";
    if (input.note?.trim()) payload.note = input.note.trim();
  } else {
    payload.note = (input.note || "").trim();
  }

  const res = await authorizedFetch(
    `/api/recoveries/${encodeURIComponent(id)}/receipt`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
  const json = await parseResponse<ApiMovementTicketDto>(
    res,
    "Không thể xác nhận tiếp nhận thu hồi."
  );
  return json.data;
}

export async function cancelRecoveryApi(
  id: string,
  input: {
    reason: string;
    exceptionCategory?: ExceptionCategory;
    physicalVerification?: {
      verifiedAtSource: true;
      observedCondition: ConditionStatus;
      note: string;
    };
  }
): Promise<ApiMovementTicketDto> {
  const payload: Record<string, unknown> = { reason: input.reason.trim() };
  if (input.exceptionCategory && input.physicalVerification) {
    payload.exceptionCategory = input.exceptionCategory;
    payload.physicalVerification = {
      verifiedAtSource: true,
      observedCondition: input.physicalVerification.observedCondition,
      note: input.physicalVerification.note.trim(),
    };
  }

  const res = await authorizedFetch(
    `/api/recoveries/${encodeURIComponent(id)}/cancel`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
  const json = await parseResponse<ApiMovementTicketDto>(
    res,
    "Không thể hủy phiếu thu hồi."
  );
  return json.data;
}

// ============================================================================
// API-11: Location Change (by assetCode)
// ============================================================================

export async function changeAssetLocationApi(
  assetCode: string,
  input: { locationId: string; reason: string }
): Promise<ApiMovementTicketDto> {
  const res = await authorizedFetch(
    `/api/assets/${encodeURIComponent(assetCode)}/location-change`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        locationId: String(input.locationId),
        reason: input.reason.trim(),
      }),
    }
  );
  const json = await parseResponse<ApiMovementTicketDto>(
    res,
    "Không thể cập nhật vị trí tài sản."
  );
  return json.data;
}

// ============================================================================
// API-12..14: Transfer, Recovery & Unified Movement History (by assetCode)
// ============================================================================

export async function fetchUnifiedMovementHistory(
  assetCode: string,
  params?: {
    page?: number;
    limit?: number;
    sortOrder?: "asc" | "desc";
    transactionType?: MovementTransactionType;
  }
): Promise<{
  assetCode: string;
  namesAreCurrent: boolean;
  history: ApiMovementHistoryEntryDto[];
}> {
  const q = new URLSearchParams();
  q.set("page", String(params?.page ?? 1));
  q.set("limit", String(params?.limit ?? 100));
  q.set("sortOrder", params?.sortOrder ?? "desc");
  if (params?.transactionType) q.set("transactionType", params.transactionType);

  const res = await authorizedFetch(
    `/api/assets/${encodeURIComponent(assetCode)}/movement-history?${q}`,
    { method: "GET", cache: "no-store" }
  );
  if (res.status === 404) {
    return { assetCode, namesAreCurrent: true, history: [] };
  }
  const json = await parseResponse<{
    assetCode: string;
    namesAreCurrent: boolean;
    history: ApiMovementHistoryEntryDto[];
  }>(res, "Không thể tải lịch sử biến động tài sản.");
  return json.data;
}

// ============================================================================
// API-21: Reconcile (PENDING + NOT_RECEIVED -> CANCELLED + RECONCILED event)
// ============================================================================

export async function reconcileMovementApi(
  id: string,
  input: {
    verifiedAtSource: true;
    observedCondition: ConditionStatus;
    note: string;
  }
): Promise<ApiMovementTicketDto> {
  const res = await authorizedFetch(
    `/api/movements/${encodeURIComponent(id)}/reconcile`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        verifiedAtSource: true,
        observedCondition: input.observedCondition,
        note: input.note.trim(),
      }),
    }
  );
  const json = await parseResponse<ApiMovementTicketDto>(
    res,
    "Không thể hoàn tất đối chiếu phiếu biến động."
  );
  return json.data;
}

// ============================================================================
// API-22: Scoped Movement Options
// ============================================================================

export async function fetchMovementOptions<T>(
  operation: "TRANSFER" | "RECOVERY" | "LOCATION_CHANGE",
  target: "deliverers" | "receivers" | "departments" | "locations" | "warehouses",
  params?: {
    assetId?: string;
    departmentId?: string;
    search?: string;
    limit?: number;
  }
): Promise<T[]> {
  const q = new URLSearchParams();
  q.set("operation", operation);
  q.set("target", target);
  q.set("limit", String(Math.min(params?.limit ?? 50, 50)));
  if (params?.assetId) q.set("assetId", String(params.assetId));
  if (params?.departmentId) q.set("departmentId", String(params.departmentId));
  if (params?.search) q.set("search", params.search);

  const res = await authorizedFetch(`/api/movements/options?${q}`, {
    method: "GET",
    cache: "no-store",
  });
  const json = await parseResponse<T[]>(
    res,
    "Không thể tải danh mục lựa chọn biến động."
  );
  return json.data;
}
