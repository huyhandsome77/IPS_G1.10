/**
 * Tầng Tích hợp FE/BE cho Phân bổ & Bàn giao Tài sản (Sprint 3 - FR-02)
 * Dự án: IPS_G1.10 - Security Asset Management System
 * Task: G1GO-46 (Trần Nguyễn Hữu Trí)
 */

import { authorizedFetch } from "@/lib/api/auth";
import type {
  Allocation,
  AllocationCondition,
  AllocationCustodian,
  AllocationFormData,
  AllocationOption,
  Handover,
  HandoverFormData,
  ReceiptFormData,
  ReceiptResult,
  TransactionStatus,
} from "@/components/allocations/mockData";

export interface ApiPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

interface ApiSuccessEnvelope<T> {
  success: true;
  message: string;
  data: T;
  pagination?: ApiPagination;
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

export class AllocationApiClientError extends Error {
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
    this.name = "AllocationApiClientError";
    this.status = status;
    this.code = code;
    this.field = field;
  }
}

export interface ApiTransactionPartyDto {
  departmentId: string | null;
  department: { id: string; departmentName: string } | null;
  locationId: string | null;
  location: { id: string; locationName: string } | null;
  custodianId: string | null;
  custodian: { id: string; fullName: string } | null;
}

export interface ApiTransactionItemDto {
  id: string;
  assetId: string;
  asset?: {
    id: string;
    assetCode: string;
    assetName: string;
    serialNumber: string | null;
    conditionStatus: string;
    lifecycleStatus: string;
  } | null;
  conditionAfter?: string | null;
  warnings?: string[];
}

export interface ApiTransactionDto {
  id: string;
  transactionCode: string;
  transactionType: string;
  status: TransactionStatus;
  allocationType: "DEPARTMENT" | "INDIVIDUAL" | null;
  reason: string | null;
  createdBy: string | null;
  creator?: { id: string; fullName: string } | null;
  handoverBy: string | null;
  handover?: { id: string; fullName: string } | null;
  respondedBy: string | null;
  responder?: { id: string; fullName: string } | null;
  receivedBy: string | null;
  receiver?: { id: string; fullName: string } | null;
  completedBy: string | null;
  completer?: { id: string; fullName: string } | null;
  receiptResult: ReceiptResult | null;
  receiptNote: string | null;
  expectedHandoverAt: string | null;
  respondedAt: string | null;
  receivedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  assetId: string | null;
  assetCode: string | null;
  assetName: string | null;
  asset?: ApiTransactionItemDto["asset"];
  from?: ApiTransactionPartyDto;
  to?: ApiTransactionPartyDto;
  designatedRecipient?: { id: string; fullName: string } | null;
  conditionAfter?: string | null;
  items?: ApiTransactionItemDto[];
}

export interface ApiEligibleAssetDto {
  id: string;
  assetCode: string;
  assetName: string;
  serialNumber: string | null;
  conditionStatus: string;
  lifecycleStatus: string;
  warnings?: string[];
}

export interface ApiAllocationOptionsDto {
  departments: Array<{
    id: string;
    departmentCode: string;
    departmentName: string;
  }>;
  locations: Array<{
    id: string;
    locationCode: string;
    locationName: string;
    locationType: string;
  }>;
  users: Array<{
    id: string;
    username: string;
    fullName: string;
    email: string | null;
    departmentId: string | null;
    departmentName: string | null;
  }>;
}

export interface AllocationOptionsResult {
  departments: AllocationOption[];
  custodians: AllocationCustodian[];
  locations: AllocationOption[];
  users: AllocationOption[];
}

function normalizeConditionAfter(
  value: string | null | undefined
): AllocationCondition | null {
  if (!value) return null;
  const upper = value.toUpperCase();
  if (
    upper === "GOOD" ||
    upper === "DEGRADED" ||
    upper === "BROKEN" ||
    upper === "UNKNOWN"
  ) {
    return upper;
  }
  return null;
}

/**
 * Chuyển đổi giá trị từ DateTimePicker (ISO hoặc YYYY-MM-DDTHH:mm giờ Việt Nam)
 * sang chuẩn ISO-8601 có múi giờ để khớp Zod `z.iso.datetime({ offset: true })`.
 */
export function toIsoDateTimeWithOffset(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error("Thời điểm dự kiến bàn giao không hợp lệ.");
  }

  if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed)) {
    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) {
      throw new Error("Thời điểm dự kiến bàn giao không hợp lệ.");
    }
    return parsed.toISOString();
  }

  const localMatch = trimmed.match(
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/
  );
  if (localMatch) {
    const [, year, month, day, hour, minute, second = "00"] = localMatch;
    return `${year}-${month}-${day}T${hour}:${minute}:${second}+07:00`;
  }

  const fallback = new Date(trimmed);
  if (Number.isNaN(fallback.getTime())) {
    throw new Error("Thời điểm dự kiến bàn giao không hợp lệ.");
  }
  return fallback.toISOString();
}

/**
 * Chuyển đổi DTO giao dịch từ Backend (mapTransaction) sang kiểu Allocation / Handover dùng chung trên UI.
 */
export function mapApiTransactionToAllocation(dto: ApiTransactionDto): Allocation {
  const firstItem = dto.items?.[0];
  const targetType =
    dto.allocationType === "INDIVIDUAL" ? "INDIVIDUAL" : "DEPARTMENT";
  const hasHandover = Boolean(dto.handoverBy);

  return {
    id: dto.id,
    allocation_code: dto.transactionCode,
    transaction_code: dto.transactionCode,
    handover_code: hasHandover ? dto.transactionCode : null,
    transaction_type: "ALLOCATION",
    asset_id: dto.assetId || firstItem?.assetId || "",
    target_type: targetType,
    department_id: dto.to?.departmentId || "",
    department_name: dto.to?.department?.departmentName || "",
    custodian_id:
      dto.to?.custodianId || dto.designatedRecipient?.id || "",
    custodian_name:
      dto.to?.custodian?.fullName ||
      dto.designatedRecipient?.fullName ||
      "",
    location_id: dto.to?.locationId || "",
    location_name: dto.to?.location?.locationName || "",
    planned_at: dto.expectedHandoverAt || dto.createdAt,
    status: dto.status,
    handover_by: dto.handoverBy ?? null,
    handover_by_name: dto.handover?.fullName ?? null,
    expected_handover_at: dto.expectedHandoverAt ?? null,
    handover_at: hasHandover ? dto.expectedHandoverAt || dto.updatedAt : null,
    receipt_result: dto.receiptResult ?? null,
    condition_after: normalizeConditionAfter(
      dto.conditionAfter ?? firstItem?.conditionAfter
    ),
    receipt_note: dto.receiptNote ?? "",
    responded_by: dto.responder?.fullName ?? dto.respondedBy ?? null,
    responded_at: dto.respondedAt ?? null,
    received_at: dto.receivedAt ?? null,
    completed_at: dto.completedAt ?? null,
    created_by:
      dto.creator?.fullName ||
      (dto.createdBy ? `Người dùng #${dto.createdBy}` : "Hệ thống"),
    created_at: dto.createdAt,
    updated_at: dto.updatedAt,
  };
}

function buildErrorMessage(
  status: number,
  json: ApiErrorEnvelope | null,
  fallback: string
): AllocationApiClientError {
  const code = json?.error?.code || "API_ERROR";
  const field = json?.error?.field ?? null;

  if (status === 401) {
    return new AllocationApiClientError(
      "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.",
      status,
      code,
      field
    );
  }

  if (code === "RECEIPT_FORBIDDEN") {
    return new AllocationApiClientError(
      "Chỉ người nhận được chỉ định trên phiếu bàn giao mới được phép xác nhận tiếp nhận.",
      status,
      code,
      field
    );
  }

  if (code === "RECIPIENT_DEPARTMENT_MISMATCH") {
    return new AllocationApiClientError(
      "Người phụ trách đại diện không thuộc đơn vị tiếp nhận đã chọn.",
      status,
      code,
      field
    );
  }

  if (code === "AUTHORITY_FORBIDDEN") {
    return new AllocationApiClientError(
      json?.message ||
        "Tài khoản hoặc người được chọn chưa có đủ quyền hạn RBAC cho thao tác này.",
      status,
      code,
      field
    );
  }

  if (code === "RECEIPT_NOTE_REQUIRED") {
    return new AllocationApiClientError(
      "Vui lòng nhập lý do chưa tiếp nhận tài sản.",
      status,
      code,
      field
    );
  }

  return new AllocationApiClientError(
    json?.message || fallback,
    status,
    code,
    field
  );
}

async function parseApiResponse<T>(
  response: Response,
  fallbackError: string
): Promise<ApiSuccessEnvelope<T>> {
  const json = (await response.json().catch(() => null)) as ApiEnvelope<T> | null;

  if (!response.ok || !json || !json.success) {
    throw buildErrorMessage(
      response.status,
      json && !json.success ? json : null,
      fallbackError
    );
  }

  return json;
}

/**
 * Lấy danh sách tài sản đủ điều kiện phân bổ từ GET /api/assets/eligible-for-allocation
 */
export async function fetchEligibleAssets(params?: {
  page?: number;
  limit?: number;
  search?: string;
}): Promise<{ data: ApiEligibleAssetDto[]; pagination?: ApiPagination }> {
  const query = new URLSearchParams();
  query.set("page", String(params?.page ?? 1));
  query.set("limit", String(params?.limit ?? 100));
  if (params?.search) query.set("search", params.search);

  const response = await authorizedFetch(
    `/api/assets/eligible-for-allocation?${query.toString()}`,
    { method: "GET", cache: "no-store" }
  );

  const json = await parseApiResponse<ApiEligibleAssetDto[]>(
    response,
    "Không thể tải danh sách tài sản đủ điều kiện phân bổ."
  );

  return { data: json.data, pagination: json.pagination };
}

/**
 * Lấy danh mục đơn vị, vị trí và nhân sự thật từ GET /api/allocations/options
 */
export async function fetchAllocationOptions(): Promise<AllocationOptionsResult> {
  const response = await authorizedFetch("/api/allocations/options", {
    method: "GET",
    cache: "no-store",
  });

  const json = await parseApiResponse<ApiAllocationOptionsDto>(
    response,
    "Không thể tải danh mục đơn vị, vị trí và nhân sự."
  );

  return {
    departments: json.data.departments.map((d) => ({
      id: d.id,
      name: d.departmentName,
    })),
    locations: json.data.locations.map((l) => ({
      id: l.id,
      name: l.locationName,
    })),
    custodians: json.data.users.map((u) => ({
      id: u.id,
      name: u.fullName,
      department_id: u.departmentId || "",
    })),
    users: json.data.users.map((u) => ({
      id: u.id,
      name: u.fullName,
    })),
  };
}

/**
 * Lấy danh sách phân bổ từ GET /api/allocations
 */
export async function fetchAllocations(params?: {
  page?: number;
  limit?: number;
  status?: TransactionStatus;
  assetId?: string;
  search?: string;
}): Promise<Allocation[]> {
  const query = new URLSearchParams();
  query.set("page", String(params?.page ?? 1));
  query.set("limit", String(params?.limit ?? 100));
  if (params?.status) query.set("status", params.status);
  if (params?.assetId) query.set("assetId", params.assetId);
  if (params?.search) query.set("search", params.search);

  const response = await authorizedFetch(`/api/allocations?${query.toString()}`, {
    method: "GET",
    cache: "no-store",
  });

  const json = await parseApiResponse<ApiTransactionDto[]>(
    response,
    "Không thể tải danh sách phân bổ."
  );

  return json.data.map(mapApiTransactionToAllocation);
}

/**
 * Lấy chi tiết 1 phiếu phân bổ từ GET /api/allocations/[id]
 */
export async function fetchAllocationById(
  id: string
): Promise<Allocation | null> {
  const response = await authorizedFetch(
    `/api/allocations/${encodeURIComponent(id)}`,
    { method: "GET", cache: "no-store" }
  );

  if (response.status === 404) {
    return null;
  }

  const json = await parseApiResponse<ApiTransactionDto>(
    response,
    "Không thể tải chi tiết phân bổ."
  );

  return mapApiTransactionToAllocation(json.data);
}

/**
 * Tạo phiếu phân bổ mới (trạng thái DRAFT) qua POST /api/allocations
 */
export async function createAllocationApi(
  assetId: string,
  formData: AllocationFormData
): Promise<Allocation> {
  const payload: Record<string, unknown> = {
    assetId: String(assetId),
    allocationType: formData.target_type,
    custodianId: String(formData.custodian_id),
    locationId: String(formData.location_id),
    expectedHandoverAt: toIsoDateTimeWithOffset(formData.planned_at),
    mode: "DRAFT",
  };

  if (formData.target_type === "DEPARTMENT") {
    payload.departmentId = String(formData.department_id);
  } else {
    payload.departmentId = null;
  }

  const response = await authorizedFetch("/api/allocations", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  const json = await parseApiResponse<ApiTransactionDto>(
    response,
    "Không thể tạo phiếu phân bổ."
  );

  return mapApiTransactionToAllocation(json.data);
}

/**
 * Lấy danh sách phiếu bàn giao từ GET /api/handovers
 */
export async function fetchHandovers(params?: {
  page?: number;
  limit?: number;
  status?: TransactionStatus;
  search?: string;
}): Promise<Handover[]> {
  const query = new URLSearchParams();
  query.set("page", String(params?.page ?? 1));
  query.set("limit", String(params?.limit ?? 100));
  if (params?.status) query.set("status", params.status);
  if (params?.search) query.set("search", params.search);

  const response = await authorizedFetch(`/api/handovers?${query.toString()}`, {
    method: "GET",
    cache: "no-store",
  });

  const json = await parseApiResponse<ApiTransactionDto[]>(
    response,
    "Không thể tải danh sách phiếu bàn giao."
  );

  return json.data.map(mapApiTransactionToAllocation);
}

/**
 * Lấy chi tiết 1 phiếu bàn giao từ GET /api/handovers/[id]
 */
export async function fetchHandoverById(id: string): Promise<Handover | null> {
  const response = await authorizedFetch(
    `/api/handovers/${encodeURIComponent(id)}`,
    { method: "GET", cache: "no-store" }
  );

  if (response.status === 404) {
    return null;
  }

  const json = await parseApiResponse<ApiTransactionDto>(
    response,
    "Không thể tải chi tiết phiếu bàn giao."
  );

  return mapApiTransactionToAllocation(json.data);
}

/**
 * Lập phiếu bàn giao (chuyển DRAFT -> PENDING) qua POST /api/handovers
 */
export async function createHandoverApi(
  allocationId: string,
  formData: HandoverFormData
): Promise<Handover> {
  const payload = {
    allocationId: String(allocationId),
    handoverBy: String(formData.handover_by),
    expectedHandoverAt: toIsoDateTimeWithOffset(formData.expected_handover_at),
  };

  const response = await authorizedFetch("/api/handovers", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  const json = await parseApiResponse<ApiTransactionDto>(
    response,
    "Không thể lập phiếu bàn giao."
  );

  return mapApiTransactionToAllocation(json.data);
}

/**
 * Xác nhận tiếp nhận tài sản (RECEIVED / NOT_RECEIVED) qua POST /api/handovers/[id]/receipt
 */
export async function confirmReceiptApi(
  handoverId: string,
  formData: ReceiptFormData
): Promise<Handover> {
  const payload: Record<string, unknown> = {
    result: formData.result,
  };

  if (formData.result === "RECEIVED") {
    payload.conditionAfter = formData.condition_after;
    if (formData.note.trim()) {
      payload.note = formData.note.trim();
    }
  } else {
    payload.note = formData.note.trim();
  }

  const response = await authorizedFetch(
    `/api/handovers/${encodeURIComponent(handoverId)}/receipt`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    }
  );

  const json = await parseApiResponse<ApiTransactionDto>(
    response,
    "Không thể xác nhận tiếp nhận tài sản."
  );

  return mapApiTransactionToAllocation(json.data);
}

/**
 * Lấy lịch sử phân bổ & bàn giao của 1 tài sản theo assetCode
 * từ GET /api/assets/[assetCode]/allocation-history
 */
export async function fetchAssetAllocationHistory(
  assetCode: string,
  params?: {
    page?: number;
    limit?: number;
    sortOrder?: "asc" | "desc";
  }
): Promise<Allocation[]> {
  const query = new URLSearchParams();
  query.set("page", String(params?.page ?? 1));
  query.set("limit", String(params?.limit ?? 100));
  query.set("sortOrder", params?.sortOrder ?? "desc");

  const response = await authorizedFetch(
    `/api/assets/${encodeURIComponent(assetCode)}/allocation-history?${query.toString()}`,
    { method: "GET", cache: "no-store" }
  );

  if (response.status === 404) {
    return [];
  }

  const json = await parseApiResponse<{
    assetCode: string;
    history: ApiTransactionDto[];
    namesAreCurrent: boolean;
  }>(response, "Không thể tải lịch sử phân bổ / bàn giao của tài sản.");

  return (json.data.history || []).map(mapApiTransactionToAllocation);
}
