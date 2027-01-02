/**
 * Tầng API Client tích hợp FE–BE cho phân hệ Quản lý Sửa chữa (FR-07)
 * Dự án: IPS_G1.10 - Security Asset Management System
 * Task: G1GO-121 (Tích hợp FE–BE và lịch sử kỹ thuật — Sprint 7)
 * Contract: docs/api/openapi.yaml & src/modules/repairs/*
 */

import { authorizedFetch, clearStoredAuthSession } from "@/lib/api/auth";
import type {
  RepairAssessmentMode,
  RepairCondition,
  RepairCreateMode,
  RepairDisposition,
  RepairOutcome,
  RepairPriority,
  RepairSource,
  RepairStatus,
} from "@/components/repairs/repairTypes";

export type BackendRepairAction =
  | "CLAIM_START"
  | "ASSIGN"
  | "START"
  | "PAUSE"
  | "RESUME"
  | "CANCEL"
  | "RESET_START"
  | "EDIT"
  | "REVIEW_DATE"
  | "OBSERVE"
  | "EXCLUDE"
  | "CONFIRM_RESULT";

export interface ApiRepairDto {
  id: string;
  repairCode: string;
  assetId: string;
  status: RepairStatus;
  priority: RepairPriority;
  version: string;
  initialSource: RepairSource;
  previousRepairId: string | null;
  assigneeId: string | null;
  assignedBy: string | null;
  assignedAt: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  detectedAt: string;
  startedAt: string | null;
  pausedAt: string | null;
  reviewDate: string | null;
  closedAt: string | null;
  cancelledAt: string | null;
  cancelledBy: string | null;
  cancelReason: string | null;
  technicalActivityDeclared: boolean;
  finalOutcome: RepairOutcome | null;
}

export interface ApiRepairListItem extends ApiRepairDto {
  description: string | null;
  needsCoordination: boolean;
}

export interface ApiRepairSummary {
  open: number;
  closed: number;
  cancelled: number;
  repaired: number;
  noFaultFound: number;
  unresolved: number;
}

export interface ApiRepairPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface ApiRepairListResponse {
  data: ApiRepairListItem[];
  pagination: ApiRepairPagination;
  summary: ApiRepairSummary;
}

export interface ApiRepairObservationDto {
  id: string;
  isInitial: boolean;
  sourceType: RepairSource;
  description: string;
  detectedAt: string;
  reporterName: string | null;
  reporterUserId: string | null;
  recordedBy: string;
  createdAt: string;
  excluded: boolean;
  excludedAt: string | null;
  excludedBy: string | null;
  excludeReason: string | null;
  duplicateOfId: string | null;
}

export interface ApiRepairAssetDto {
  id: string;
  assetCode: string;
  assetName: string;
  modelId: string;
  lifecycleStatus: string;
  conditionStatus: RepairCondition;
  departmentId: string | null;
  locationId: string | null;
  custodianId: string | null;
}

export interface ApiRepairResultSummaryDto {
  resultId: string;
  confirmedBy: string;
  confirmedAt: string;
  originalOutcome: RepairOutcome;
  effectiveOutcome: RepairOutcome;
  effectiveRevisionId: string;
  assessmentMode: RepairAssessmentMode;
  conditionBefore: RepairCondition;
  conditionAfter: RepairCondition;
  assessedAt: string | null;
}

export interface ApiRepairResultDto {
  id: string;
  confirmedBy: string;
  confirmedAt: string;
  originalOutcome: RepairOutcome;
  effectiveOutcome: RepairOutcome;
  effectiveRevisionId: string;
  effectiveRevision: number;
  assessmentMode: RepairAssessmentMode;
  conditionBefore: RepairCondition;
  conditionAfter: RepairCondition;
  assessedAt: string | null;
  content: string;
  notes: string | null;
  hasRepairActivity: boolean;
  functionalCheckPassed: boolean;
  assessmentEvidence: string;
  assetVersionBefore: string;
  assetVersionAfter: string;
  observationDispositions: Array<{
    observationId: string;
    disposition: RepairDisposition;
    evidence: string;
  }>;
}

export interface ApiRepairAuditDto {
  id: string;
  action: string;
  actorId: string;
  entityType: string;
  entityId: string;
  reason: string | null;
  beforeData: Record<string, unknown> | null;
  afterData: Record<string, unknown> | null;
  createdAt: string;
}

export interface ApiRepairAssessmentContext {
  assetVersion: string;
  effectiveCondition: RepairCondition;
  effectiveAssessedAt: string | null;
}

export interface ApiRepairDetailDto extends ApiRepairDto {
  creationContext: {
    departmentId: string | null;
    locationId: string | null;
    custodianId: string | null;
  } | null;
  currentAsset: ApiRepairAssetDto | null;
  observations: ApiRepairObservationDto[];
  needsCoordination: boolean;
  allowedActions: BackendRepairAction[];
  blockReasons: string[];
  result: ApiRepairResultDto | null;
  assessmentContext: ApiRepairAssessmentContext | null;
  audit: ApiRepairAuditDto[];
  auditPagination: ApiRepairPagination;
}

export interface ApiAssetRepairHistoryItem {
  repairId: string;
  repairCode: string;
  assetId: string;
  status: RepairStatus;
  priority: RepairPriority;
  detectedAt: string;
  assigneeId: string | null;
  initialSource: RepairSource;
  previousRepairId: string | null;
  description: string | null;
  closedAt: string | null;
  finalOutcome: RepairOutcome | null;
  result: ApiRepairResultSummaryDto | null;
  detailPath: string;
  auditPath: string;
}

export interface ApiAssetRepairHistoryResponse {
  data: ApiAssetRepairHistoryItem[];
  currentAsset: ApiRepairAssetDto | null;
  pagination: ApiRepairPagination;
}

export interface ApiConfirmRepairResultResponse {
  repair: ApiRepairDto;
  result: ApiRepairResultDto;
}

export class RepairApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code: string = "REPAIR_API_ERROR",
    public readonly field: string | null = null
  ) {
    super(message);
    this.name = "RepairApiError";
  }
}

const CANONICAL_ID_REGEX = /^[1-9]\d{0,18}$/;

export function isCanonicalRepairId(value: string): boolean {
  const trimmed = value.trim();
  if (!CANONICAL_ID_REGEX.test(trimmed)) return false;
  try {
    return BigInt(trimmed) <= BigInt("9223372036854775807");
  } catch {
    return false;
  }
}

export function generateRepairRequestKey(prefix = "repair"): string {
  const random =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${random}`.slice(0, 128);
}

const ERROR_MESSAGES: Record<string, string> = {
  AUTH_REQUIRED: "Phiên đăng nhập đã hết hạn hoặc không hợp lệ. Vui lòng đăng nhập lại.",
  AUTH_INVALID_TOKEN: "Phiên đăng nhập không hợp lệ. Vui lòng đăng nhập lại.",
  FORBIDDEN: "Bạn không có quyền thực hiện thao tác sửa chữa này.",
  REPAIR_NOT_FOUND: "Không tìm thấy phiếu sửa chữa hoặc tài sản nằm ngoài phạm vi truy cập.",
  OPEN_REPAIR_EXISTS: "Thiết bị đang có phiếu sửa chữa chưa kết thúc.",
  INVALID_STATE: "Trạng thái phiếu hiện tại không cho phép thực hiện thao tác này.",
  VERSION_CONFLICT: "Phiếu sửa chữa đã được cập nhật bởi thao tác khác. Vui lòng tải lại.",
  ASSET_RETIRED: "Tài sản đã ngừng sử dụng, không thể lập mới hoặc tiếp tục sửa chữa.",
  HANDOVER_PENDING: "Tài sản đang có phiếu giao nhận hoặc đối chiếu chờ xử lý.",
  MAINTENANCE_ACTIVE: "Tài sản đang có công việc bảo trì chưa xác minh dừng kỹ thuật.",
  ASSET_VERSION_CONFLICT: "Phiên bản hồ sơ tài sản đã thay đổi. Vui lòng tải lại trước khi xác nhận.",
  STALE_ASSESSMENT: "Thời điểm đánh giá kỹ thuật cũ hơn hoặc trùng mốc đánh giá hiện hành.",
  IDEMPOTENCY_CONFLICT: "Khóa yêu cầu đã được sử dụng cho nội dung khác. Vui lòng thử lại.",
  OBSERVATION_CONFLICT: "Danh sách phát hiện đã thay đổi hoặc phát hiện không hợp lệ. Vui lòng tải lại.",
  ASSIGNEE_INELIGIBLE: "Nhân viên kỹ thuật được chọn không hoạt động, thiếu quyền hoặc ngoài phạm vi tài sản.",
  INVALID_OUTCOME: "Kết luận sửa chữa, trạng thái phát hiện và đánh giá tình trạng không nhất quán.",
  ASSESSMENT_UNAVAILABLE: "Dịch vụ đánh giá kỹ thuật tài sản hiện chưa sẵn sàng (503).",
  DEPENDENCY_UNAVAILABLE: "Tạm thời không xác minh được dữ liệu liên phân hệ. Vui lòng thử lại.",
  AUTHORIZATION_NOT_CONFIGURED: "Môi trường phân quyền/CSDL sửa chữa chưa được cấu hình đầy đủ.",
  VALIDATION_ERROR: "Dữ liệu gửi lên không hợp lệ. Vui lòng kiểm tra lại các trường bắt buộc.",
};

export function formatRepairApiError(error: unknown): string {
  if (error instanceof RepairApiError) {
    if (error.message && !/^HTTP_\d+$/.test(error.message)) {
      return error.message;
    }
    return ERROR_MESSAGES[error.code] ?? "Đã xảy ra lỗi khi xử lý yêu cầu sửa chữa.";
  }
  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }
  return "Đã xảy ra lỗi khi kết nối hệ thống sửa chữa. Vui lòng thử lại.";
}

export const REPAIR_BLOCK_REASON_LABELS: Record<string, string> = {
  ASSET_RETIRED: "Tài sản đã ngừng sử dụng.",
  HANDOVER_PENDING: "Tài sản đang có phiếu giao nhận hoặc đối chiếu chưa hoàn tất.",
  MAINTENANCE_ACTIVE: "Tài sản đang có công việc bảo trì chưa xác minh dừng kỹ thuật.",
  ASSESSMENT_UNAVAILABLE:
    "Chưa xác minh được dịch vụ đánh giá kỹ thuật tài sản (chưa thể xác nhận kết quả cuối).",
  DEPENDENCY_UNAVAILABLE: "Tạm thời không xác minh được xung đột liên phân hệ.",
};

export function formatRepairBlockReason(code: string): string {
  return REPAIR_BLOCK_REASON_LABELS[code] ?? code;
}

interface RawEnvelope<T> {
  success?: boolean;
  message?: string;
  data?: T;
  pagination?: ApiRepairPagination;
  summary?: ApiRepairSummary;
  currentAsset?: ApiRepairAssetDto | null;
  error?: {
    code?: string;
    field?: string | null;
  };
}

async function repairRequest<T>(
  path: string,
  options: {
    method?: "GET" | "POST" | "PATCH";
    body?: Record<string, unknown>;
    idempotencyKey?: string;
    signal?: AbortSignal;
  } = {}
): Promise<RawEnvelope<T>> {
  const method = options.method ?? "GET";
  const headers: Record<string, string> = {
    Accept: "application/json",
  };

  if (method !== "GET") {
    headers["Content-Type"] = "application/json";
    headers["Idempotency-Key"] =
      options.idempotencyKey ?? generateRepairRequestKey("rep");
  }

  const response = await authorizedFetch(path, {
    method,
    headers,
    body: method !== "GET" ? JSON.stringify(options.body ?? {}) : undefined,
    cache: "no-store",
    signal: options.signal,
  });

  const payload = (await response.json().catch(() => null)) as RawEnvelope<T> | null;

  if (!response.ok || !payload || payload.success !== true) {
    if (response.status === 401) {
      clearStoredAuthSession();
    }
    const code = payload?.error?.code ?? `HTTP_${response.status}`;
    const field = payload?.error?.field ?? null;
    const rawMessage =
      typeof payload?.message === "string" && payload.message.trim()
        ? payload.message.trim()
        : "";
    const message =
      rawMessage && !rawMessage.includes("?")
        ? rawMessage
        : (ERROR_MESSAGES[code] ??
          (rawMessage || "Không thể xử lý yêu cầu sửa chữa."));
    throw new RepairApiError(response.status, message, code, field);
  }

  return payload;
}

export interface ListRepairsParams {
  page?: number;
  limit?: number;
  q?: string;
  assetId?: string;
  status?: RepairStatus;
  priority?: RepairPriority;
  assigneeId?: string;
  mine?: boolean;
  unassigned?: boolean;
  outcome?: RepairOutcome;
  detectedFrom?: string;
  detectedTo?: string;
  reviewDateFrom?: string;
  reviewDateTo?: string;
  needsCoordination?: boolean;
}

export async function fetchRepairsApi(
  params: ListRepairsParams = {},
  signal?: AbortSignal
): Promise<ApiRepairListResponse> {
  const query = new URLSearchParams();
  if (params.page) query.set("page", String(Math.max(1, Math.floor(params.page))));
  if (params.limit) {
    query.set("limit", String(Math.min(100, Math.max(1, Math.floor(params.limit)))));
  }
  if (params.q?.trim()) query.set("q", params.q.trim());
  if (params.assetId && isCanonicalRepairId(params.assetId)) {
    query.set("assetId", params.assetId.trim());
  }
  if (params.status) query.set("status", params.status);
  if (params.priority) query.set("priority", params.priority);
  if (params.assigneeId && isCanonicalRepairId(params.assigneeId)) {
    query.set("assigneeId", params.assigneeId.trim());
  }
  if (params.mine !== undefined) query.set("mine", params.mine ? "true" : "false");
  if (params.unassigned !== undefined) {
    query.set("unassigned", params.unassigned ? "true" : "false");
  }
  if (params.outcome) query.set("outcome", params.outcome);
  if (params.detectedFrom) query.set("detectedFrom", params.detectedFrom);
  if (params.detectedTo) query.set("detectedTo", params.detectedTo);
  if (params.reviewDateFrom) query.set("reviewDateFrom", params.reviewDateFrom);
  if (params.reviewDateTo) query.set("reviewDateTo", params.reviewDateTo);
  if (params.needsCoordination !== undefined) {
    query.set("needsCoordination", params.needsCoordination ? "true" : "false");
  }

  const qs = query.toString();
  const res = await repairRequest<ApiRepairListItem[]>(
    qs ? `/api/repairs?${qs}` : "/api/repairs",
    { method: "GET", signal }
  );

  return {
    data: Array.isArray(res.data) ? res.data : [],
    pagination: res.pagination ?? {
      page: params.page ?? 1,
      limit: params.limit ?? 20,
      total: 0,
      totalPages: 0,
    },
    summary: res.summary ?? {
      open: 0,
      closed: 0,
      cancelled: 0,
      repaired: 0,
      noFaultFound: 0,
      unresolved: 0,
    },
  };
}

export async function fetchRepairDetailApi(
  id: string,
  options: { auditPage?: number; auditLimit?: number; signal?: AbortSignal } = {}
): Promise<ApiRepairDetailDto> {
  const query = new URLSearchParams();
  if (options.auditPage) query.set("auditPage", String(options.auditPage));
  if (options.auditLimit) query.set("auditLimit", String(options.auditLimit));
  const qs = query.toString();
  const url = `/api/repairs/${encodeURIComponent(id)}${qs ? `?${qs}` : ""}`;
  const res = await repairRequest<ApiRepairDetailDto>(url, {
    method: "GET",
    signal: options.signal,
  });
  if (!res.data) {
    throw new RepairApiError(404, ERROR_MESSAGES.REPAIR_NOT_FOUND, "REPAIR_NOT_FOUND");
  }
  return res.data;
}

export async function createRepairApi(
  payload: {
    assetId: string;
    description: string;
    detectedAt?: string;
    priority?: RepairPriority;
    reporterName?: string;
    mode?: RepairCreateMode;
    assigneeId?: string | null;
    previousRepairId?: string | null;
  },
  idempotencyKey?: string
): Promise<ApiRepairDto> {
  const body: Record<string, unknown> = {
    assetId: payload.assetId,
    description: payload.description.trim(),
    mode: payload.mode ?? "WAIT",
    priority: payload.priority ?? "NORMAL",
  };
  if (payload.detectedAt) body.detectedAt = payload.detectedAt;
  if (payload.reporterName?.trim()) body.reporterName = payload.reporterName.trim();
  if (payload.assigneeId) body.assigneeId = payload.assigneeId;
  if (payload.previousRepairId) body.previousRepairId = payload.previousRepairId;

  const res = await repairRequest<ApiRepairDto>("/api/repairs", {
    method: "POST",
    body,
    idempotencyKey,
  });
  return res.data!;
}

export async function editRepairApi(
  id: string,
  payload: {
    expectedVersion: string;
    description?: string;
    detectedAt?: string;
    priority?: RepairPriority;
    reason: string;
  },
  idempotencyKey?: string
): Promise<ApiRepairDto> {
  const body: Record<string, unknown> = {
    expectedVersion: payload.expectedVersion,
    reason: payload.reason.trim(),
  };
  if (payload.description !== undefined) body.description = payload.description.trim();
  if (payload.detectedAt !== undefined) body.detectedAt = payload.detectedAt;
  if (payload.priority !== undefined) body.priority = payload.priority;

  const res = await repairRequest<ApiRepairDto>(
    `/api/repairs/${encodeURIComponent(id)}`,
    { method: "PATCH", body, idempotencyKey }
  );
  return res.data!;
}

export async function claimStartRepairApi(
  id: string,
  expectedVersion: string,
  idempotencyKey?: string
): Promise<ApiRepairDto> {
  const res = await repairRequest<ApiRepairDto>(
    `/api/repairs/${encodeURIComponent(id)}/claim-start`,
    { method: "POST", body: { expectedVersion }, idempotencyKey }
  );
  return res.data!;
}

export async function assignRepairApi(
  id: string,
  payload: { expectedVersion: string; assigneeId: string; reason?: string },
  idempotencyKey?: string
): Promise<ApiRepairDto> {
  const body: Record<string, unknown> = {
    expectedVersion: payload.expectedVersion,
    assigneeId: payload.assigneeId.trim(),
  };
  if (payload.reason?.trim()) body.reason = payload.reason.trim();

  const res = await repairRequest<ApiRepairDto>(
    `/api/repairs/${encodeURIComponent(id)}/assignment`,
    { method: "PATCH", body, idempotencyKey }
  );
  return res.data!;
}

export async function startRepairApi(
  id: string,
  expectedVersion: string,
  idempotencyKey?: string
): Promise<ApiRepairDto> {
  const res = await repairRequest<ApiRepairDto>(
    `/api/repairs/${encodeURIComponent(id)}/start`,
    { method: "POST", body: { expectedVersion }, idempotencyKey }
  );
  return res.data!;
}

export async function pauseRepairApi(
  id: string,
  payload: {
    expectedVersion: string;
    mode: "NORMAL" | "HANDOVER";
    reason: string;
    remainingWork: string;
    reviewDate?: string | null;
    technicalActivityDeclared: boolean;
  },
  idempotencyKey?: string
): Promise<ApiRepairDto> {
  const body: Record<string, unknown> = {
    expectedVersion: payload.expectedVersion,
    mode: payload.mode,
    reason: payload.reason.trim(),
    remainingWork: payload.remainingWork.trim(),
    reviewDate: payload.reviewDate || null,
    technicalActivityDeclared: payload.technicalActivityDeclared,
  };
  const res = await repairRequest<ApiRepairDto>(
    `/api/repairs/${encodeURIComponent(id)}/pause`,
    { method: "POST", body, idempotencyKey }
  );
  return res.data!;
}

export async function resumeRepairApi(
  id: string,
  payload: { expectedVersion: string; handoverCheck?: string },
  idempotencyKey?: string
): Promise<ApiRepairDto> {
  const body: Record<string, unknown> = {
    expectedVersion: payload.expectedVersion,
  };
  if (payload.handoverCheck?.trim()) {
    body.handoverCheck = payload.handoverCheck.trim();
  }
  const res = await repairRequest<ApiRepairDto>(
    `/api/repairs/${encodeURIComponent(id)}/resume`,
    { method: "POST", body, idempotencyKey }
  );
  return res.data!;
}

export async function updateRepairReviewDateApi(
  id: string,
  payload: {
    expectedVersion: string;
    reviewDate: string | null;
    coordinationNote?: string;
    reason: string;
  },
  idempotencyKey?: string
): Promise<ApiRepairDto> {
  const body: Record<string, unknown> = {
    expectedVersion: payload.expectedVersion,
    reviewDate: payload.reviewDate || null,
    reason: payload.reason.trim(),
  };
  if (payload.coordinationNote?.trim()) {
    body.coordinationNote = payload.coordinationNote.trim();
  }
  const res = await repairRequest<ApiRepairDto>(
    `/api/repairs/${encodeURIComponent(id)}/review-date`,
    { method: "PATCH", body, idempotencyKey }
  );
  return res.data!;
}

export async function resetStartRepairApi(
  id: string,
  payload: {
    expectedVersion: string;
    reason: string;
    noTechnicalActivity: true;
    verificationEvidence: string;
  },
  idempotencyKey?: string
): Promise<ApiRepairDto> {
  const res = await repairRequest<ApiRepairDto>(
    `/api/repairs/${encodeURIComponent(id)}/reset-start`,
    {
      method: "POST",
      body: {
        expectedVersion: payload.expectedVersion,
        reason: payload.reason.trim(),
        noTechnicalActivity: true,
        verificationEvidence: (
          payload.verificationEvidence.trim() || payload.reason.trim()
        ).slice(0, 2000),
      },
      idempotencyKey,
    }
  );
  return res.data!;
}

export async function cancelRepairApi(
  id: string,
  payload: { expectedVersion: string; reason: string },
  idempotencyKey?: string
): Promise<ApiRepairDto> {
  const res = await repairRequest<ApiRepairDto>(
    `/api/repairs/${encodeURIComponent(id)}/cancel`,
    {
      method: "POST",
      body: {
        expectedVersion: payload.expectedVersion,
        reason: payload.reason.trim(),
      },
      idempotencyKey,
    }
  );
  return res.data!;
}

export async function addRepairObservationApi(
  id: string,
  payload: {
    expectedVersion: string;
    description: string;
    detectedAt?: string;
    reporterName?: string;
  },
  idempotencyKey?: string
): Promise<ApiRepairDto & { observationId?: string }> {
  const body: Record<string, unknown> = {
    expectedVersion: payload.expectedVersion,
    description: payload.description.trim(),
  };
  if (payload.detectedAt) body.detectedAt = payload.detectedAt;
  if (payload.reporterName?.trim()) body.reporterName = payload.reporterName.trim();

  const res = await repairRequest<ApiRepairDto & { observationId?: string }>(
    `/api/repairs/${encodeURIComponent(id)}/observations`,
    { method: "POST", body, idempotencyKey }
  );
  return res.data!;
}

export async function excludeRepairObservationApi(
  id: string,
  observationId: string,
  payload: { expectedVersion: string; reason: string; duplicateOfId?: string | null },
  idempotencyKey?: string
): Promise<ApiRepairDto & { observationId?: string }> {
  const body: Record<string, unknown> = {
    expectedVersion: payload.expectedVersion,
    reason: payload.reason.trim(),
  };
  if (payload.duplicateOfId?.trim()) {
    body.duplicateOfId = payload.duplicateOfId.trim();
  }
  const res = await repairRequest<ApiRepairDto & { observationId?: string }>(
    `/api/repairs/${encodeURIComponent(id)}/observations/${encodeURIComponent(observationId)}/exclude`,
    { method: "POST", body, idempotencyKey }
  );
  return res.data!;
}

export async function confirmRepairResultApi(
  id: string,
  payload: {
    expectedVersion: string;
    expectedAssetVersion: string;
    content: string;
    outcome: RepairOutcome;
    hasRepairActivity: boolean;
    functionalCheckPassed: boolean;
    observationDispositions: Array<{
      observationId: string;
      disposition: RepairDisposition;
      evidence: string;
    }>;
    assessment:
      | {
          mode: "NEW";
          conditionAfter: Exclude<RepairCondition, "UNKNOWN">;
          assessedAt: string;
          evidence: string;
        }
      | {
          mode: "KEEP";
          reason: string;
        };
    notes?: string;
  },
  idempotencyKey?: string
): Promise<ApiConfirmRepairResultResponse> {
  const body: Record<string, unknown> = {
    expectedVersion: payload.expectedVersion,
    expectedAssetVersion: payload.expectedAssetVersion,
    content: payload.content.trim(),
    outcome: payload.outcome,
    hasRepairActivity: payload.hasRepairActivity,
    functionalCheckPassed: payload.functionalCheckPassed,
    observationDispositions: payload.observationDispositions.map((item) => ({
      observationId: item.observationId,
      disposition: item.disposition,
      evidence: item.evidence.trim(),
    })),
    assessment:
      payload.assessment.mode === "NEW"
        ? {
            mode: "NEW",
            conditionAfter: payload.assessment.conditionAfter,
            assessedAt: payload.assessment.assessedAt,
            evidence: payload.assessment.evidence.trim(),
          }
        : {
            mode: "KEEP",
            reason: payload.assessment.reason.trim(),
          },
  };
  if (payload.notes?.trim()) body.notes = payload.notes.trim();

  const res = await repairRequest<ApiConfirmRepairResultResponse>(
    `/api/repairs/${encodeURIComponent(id)}/results`,
    { method: "POST", body, idempotencyKey }
  );
  return res.data!;
}

export interface AssetRepairHistoryParams {
  page?: number;
  limit?: number;
  status?: RepairStatus;
  outcome?: RepairOutcome;
  priority?: RepairPriority;
  detectedFrom?: string;
  detectedTo?: string;
}

export async function fetchAssetRepairHistoryApi(
  assetId: string,
  params: AssetRepairHistoryParams = {},
  signal?: AbortSignal
): Promise<ApiAssetRepairHistoryResponse> {
  const query = new URLSearchParams();
  if (params.page) query.set("page", String(Math.max(1, Math.floor(params.page))));
  if (params.limit) {
    query.set("limit", String(Math.min(100, Math.max(1, Math.floor(params.limit)))));
  }
  if (params.status) query.set("status", params.status);
  if (params.outcome) query.set("outcome", params.outcome);
  if (params.priority) query.set("priority", params.priority);
  if (params.detectedFrom) query.set("detectedFrom", params.detectedFrom);
  if (params.detectedTo) query.set("detectedTo", params.detectedTo);

  const qs = query.toString();
  const res = await repairRequest<ApiAssetRepairHistoryItem[]>(
    `/api/assets/${encodeURIComponent(assetId)}/repairs${qs ? `?${qs}` : ""}`,
    { method: "GET", signal }
  );

  return {
    data: Array.isArray(res.data) ? res.data : [],
    currentAsset: res.currentAsset ?? null,
    pagination: res.pagination ?? {
      page: params.page ?? 1,
      limit: params.limit ?? 20,
      total: 0,
      totalPages: 0,
    },
  };
}
