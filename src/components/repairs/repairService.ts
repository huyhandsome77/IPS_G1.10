/**
 * Adapter tích hợp FE–BE thật 100% cho toàn bộ màn hình Quản lý Sửa chữa (FR-07)
 * Thay thế hoàn toàn dữ liệu mô phỏng localStorage/demoData bằng API thật.
 */

import {
  getStoredAuthSession,
  hasAnyPermission,
  hasPermission,
  subscribeAuthSession,
  type AuthSession,
} from "@/lib/api/auth";
import { fetchAssetsList } from "@/lib/api/assets";
import {
  addRepairObservationApi,
  assignRepairApi,
  cancelRepairApi,
  claimStartRepairApi,
  confirmRepairResultApi,
  createRepairApi,
  editRepairApi,
  excludeRepairObservationApi,
  fetchRepairDetailApi,
  fetchRepairsApi,
  formatRepairBlockReason,
  pauseRepairApi,
  resetStartRepairApi,
  resumeRepairApi,
  startRepairApi,
  updateRepairReviewDateApi,
  type ApiRepairAssetDto,
  type ApiRepairAuditDto,
  type ApiRepairDetailDto,
  type ApiRepairDto,
  type ApiRepairListItem,
  type ApiRepairObservationDto,
  type ApiRepairResultDto,
  type BackendRepairAction,
} from "@/lib/api/repairs";
import type { UIAsset } from "@/types/asset";

import {
  type RepairOutcome,
  type RepairPriority,
  type RepairStatus,
} from "./repairTypes";

import {
  type RepairAsset,
  type RepairAudit,
  type RepairObservation,
  type RepairPreviewRole,
  type RepairPreviewUser,
  type RepairResult,
  type RepairTicket,
} from "./demoData";

import {
  type CreateRepairInput,
  type RepairAction,
  type RepairActionInput,
} from "./repairActions";

export type RepairFilters = {
  q: string;
  status: "" | RepairStatus;
  priority: "" | RepairPriority;
  assetId: string;
  assigneeId: string;
  assignment: "" | "MINE" | "UNASSIGNED";
  outcome: "" | RepairOutcome;
  detectedFrom: string;
  detectedTo: string;
  reviewDateFrom: string;
  reviewDateTo: string;
  needsCoordination: boolean;
};

export const initialRepairFilters: RepairFilters = {
  q: "",
  status: "",
  priority: "",
  assetId: "",
  assigneeId: "",
  assignment: "",
  outcome: "",
  detectedFrom: "",
  detectedTo: "",
  reviewDateFrom: "",
  reviewDateTo: "",
  needsCoordination: false,
};

export type RepairSummary = {
  total: number;
  open: number;
  waiting: number;
  inProgress: number;
  paused: number;
  closed: number;
  cancelled: number;
  repaired: number;
  noFaultFound: number;
  unresolved: number;
};

export type RepairListItem = {
  ticket: RepairTicket;
  asset: RepairAsset | null;
  assigneeName: string | null;
};

export type RepairListResponse = {
  data: RepairListItem[];
  summary: RepairSummary;
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
};

export type RepairContext = {
  preview: boolean;
  ready: boolean;
  actorId: string;
  role: RepairPreviewRole;
  canRead: boolean;
  canCreate: boolean;
  canAssign: boolean;
  canExecute: boolean;
  users: RepairPreviewUser[];
  technicians: RepairPreviewUser[];
  assets: RepairAsset[];
};

const SERVER_CONTEXT: RepairContext = {
  preview: false,
  ready: false,
  actorId: "",
  role: "NQL",
  canRead: false,
  canCreate: false,
  canAssign: false,
  canExecute: false,
  users: [],
  technicians: [],
  assets: [],
};

// Bộ đệm tài sản và nhân sự tải từ API thật theo từng phiên đăng nhập
let cachedAssetsUserId: string | null = null;
let cachedAssets: RepairAsset[] = [];
let assetsLoadingForUserId: string | null = null;
const knownUsers = new Map<string, RepairPreviewUser>();
const listeners = new Set<() => void>();

let cachedContextSession: AuthSession | null | undefined = undefined;
let cachedContextAssetsRef: RepairAsset[] = cachedAssets;
let cachedContextUsersSize = -1;
let cachedContext: RepairContext = SERVER_CONTEXT;

function emitContextChanged() {
  listeners.forEach((listener) => listener());
}

function deriveRoleFromPermissions(session: AuthSession): RepairPreviewRole {
  const perms = Array.isArray(session.permissions) ? session.permissions : [];
  if (
    perms.includes("repair.assign") ||
    perms.includes("repair.coordinate") ||
    perms.includes("repair.cancel")
  ) {
    return "NVQLTS";
  }
  if (
    perms.includes("repair.execute") ||
    perms.includes("repair.claim") ||
    perms.includes("repair.result.create")
  ) {
    return "NVKT";
  }
  const readEntry = session.permissionCatalog?.find(
    (item) => item.permission === "repair.read"
  );
  if (
    readEntry &&
    readEntry.scopes.length > 0 &&
    readEntry.scopes.every((scope) => scope.type === "SELF")
  ) {
    return "NPT";
  }
  return "NQL";
}

function uiAssetToRepairAsset(asset: UIAsset): RepairAsset {
  return {
    id: asset.id,
    code: asset.asset_code,
    name: asset.asset_name,
    category: asset.category_name || asset.parent_category || "—",
    model: asset.model_name || "—",
    location: asset.location_name || "—",
    department: asset.department_name || "—",
    custodianId: "",
    custodianName: asset.custodian_name || "—",
    condition: asset.condition_status,
    version: "1",
    assessedAt: null,
    retired: asset.lifecycle_status === "RETIRED",
    executionBlock: null,
  };
}

function rememberUser(id: string | null | undefined, name?: string, role: RepairPreviewRole = "NVKT") {
  if (!id) return;
  const existing = knownUsers.get(id);
  if (existing) {
    if (name && existing.name.startsWith("Người dùng #")) {
      knownUsers.set(id, { ...existing, name });
    }
    return;
  }
  knownUsers.set(id, {
    id,
    name: name || `Người dùng #${id}`,
    role,
    active: true,
  });
}

function ensureAssetsLoaded(session: AuthSession) {
  if (typeof window === "undefined") return;
  const userId = session.user.id;
  const perms = Array.isArray(session.permissions) ? session.permissions : [];

  rememberUser(userId, session.user.fullName, deriveRoleFromPermissions(session));

  if (cachedAssetsUserId !== userId) {
    cachedAssets = [];
    cachedAssetsUserId = userId;
    assetsLoadingForUserId = null;
  }

  if (!perms.includes("asset.read")) return;
  if (assetsLoadingForUserId === userId) return;

  assetsLoadingForUserId = userId;
  fetchAssetsList()
    .then((items) => {
      if (getStoredAuthSession()?.user.id !== userId) return;
      cachedAssets = items.map(uiAssetToRepairAsset);
      emitContextChanged();
    })
    .catch(() => {
      // Cho phép thử lại nếu cần
      if (assetsLoadingForUserId === userId) {
        assetsLoadingForUserId = null;
      }
    });
}

export function getRepairContext(): RepairContext {
  if (typeof window === "undefined") return SERVER_CONTEXT;

  const session = getStoredAuthSession();
  if (!session?.user?.id) {
    cachedContextSession = null;
    cachedContext = SERVER_CONTEXT;
    return SERVER_CONTEXT;
  }

  ensureAssetsLoaded(session);

  if (
    cachedContextSession === session &&
    cachedContextAssetsRef === cachedAssets &&
    cachedContextUsersSize === knownUsers.size
  ) {
    return cachedContext;
  }

  const perms = Array.isArray(session.permissions) ? session.permissions : [];
  const role = deriveRoleFromPermissions(session);
  const allUsers = Array.from(knownUsers.values());
  const technicians = allUsers.filter((user) => user.role === "NVKT" && user.active);

  cachedContextSession = session;
  cachedContextAssetsRef = cachedAssets;
  cachedContextUsersSize = knownUsers.size;
  cachedContext = {
    preview: false,
    ready: true,
    actorId: session.user.id,
    role,
    canRead: hasPermission("repair.read"),
    canCreate: hasPermission("repair.create"),
    canAssign: hasPermission("repair.assign"),
    canExecute: hasAnyPermission(["repair.execute", "repair.claim"], perms),
    users: allUsers,
    technicians,
    assets: cachedAssets,
  };

  return cachedContext;
}

export function getServerRepairContext(): RepairContext {
  return SERVER_CONTEXT;
}

export function subscribeRepairService(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  listeners.add(listener);
  const unsubAuth = subscribeAuthSession(() => {
    listener();
  });
  return () => {
    listeners.delete(listener);
    unsubAuth();
  };
}

export function validateRepairFilters(
  filters: RepairFilters
): Record<string, string> {
  const errors: Record<string, string> = {};

  if (
    filters.detectedFrom &&
    filters.detectedTo &&
    filters.detectedFrom > filters.detectedTo
  ) {
    errors.detectedTo = "Ngày đến không được trước ngày bắt đầu.";
  }

  if (
    filters.reviewDateFrom &&
    filters.reviewDateTo &&
    filters.reviewDateFrom > filters.reviewDateTo
  ) {
    errors.reviewDateTo = "Ngày đến không được trước ngày bắt đầu.";
  }

  if (filters.assignment && filters.assigneeId) {
    errors.assigneeId =
      "Không chọn đồng thời người thực hiện và bộ lọc phân công.";
  }

  return errors;
}

const AUDIT_ACTION_LABELS: Record<string, string> = {
  CREATE: "Lập phiếu sửa chữa",
  ASSIGN: "Phân công / đổi nhân viên kỹ thuật",
  CLAIM_START: "Nhận và bắt đầu xử lý sửa chữa",
  START: "Bắt đầu xử lý sửa chữa",
  PAUSE: "Tạm dừng xử lý sửa chữa",
  RESUME: "Tiếp tục xử lý sửa chữa",
  REVIEW_DATE: "Cập nhật ngày xem lại",
  RESET_START: "Đưa phiếu về trạng thái chờ xử lý",
  CANCEL: "Hủy phiếu sửa chữa",
  EDIT: "Cập nhật thông tin phiếu",
  OBSERVE: "Bổ sung phát hiện bất thường",
  EXCLUDE: "Loại trừ phát hiện",
  CONFIRM_RESULT: "Xác nhận kết quả sửa chữa và kết thúc phiếu",
};

function mapObservation(dto: ApiRepairObservationDto): RepairObservation {
  rememberUser(dto.recordedBy);
  rememberUser(dto.excludedBy);
  return {
    id: dto.id,
    description: dto.description,
    detectedAt: dto.detectedAt,
    sourceType: dto.sourceType,
    isInitial: dto.isInitial,
    reporterName: dto.reporterName ?? "",
    recordedBy: dto.recordedBy,
    excluded: dto.excluded,
    excludedAt: dto.excludedAt,
    excludedBy: dto.excludedBy,
    exclusionReason: dto.excludeReason,
    duplicateOfId: dto.duplicateOfId,
    maintenanceWorkId: null,
    maintenanceWorkCode: null,
    maintenanceResultId: null,
    maintenanceInspectionId: null,
  };
}

function mapResult(dto: ApiRepairResultDto): RepairResult {
  rememberUser(dto.confirmedBy, undefined, "NVKT");
  return {
    id: dto.id,
    content: dto.content,
    originalOutcome: dto.originalOutcome,
    effectiveOutcome: dto.effectiveOutcome,
    effectiveRevisionId: dto.effectiveRevisionId,
    effectiveRevision: dto.effectiveRevision,
    hasRepairActivity: dto.hasRepairActivity,
    functionalCheckPassed: dto.functionalCheckPassed,
    conditionBefore: dto.conditionBefore,
    conditionAfter: dto.conditionAfter,
    assessmentMode: dto.assessmentMode,
    assessedAt: dto.assessedAt,
    assessmentEvidence: dto.assessmentMode === "NEW" ? dto.assessmentEvidence : "",
    assessmentReason: dto.assessmentMode === "KEEP" ? dto.assessmentEvidence : "",
    observationDispositions: dto.observationDispositions,
    notes: dto.notes ?? "",
    confirmedBy: dto.confirmedBy,
    confirmedAt: dto.confirmedAt,
  };
}

function mapAudit(dto: ApiRepairAuditDto): RepairAudit {
  rememberUser(dto.actorId);
  const actorName =
    knownUsers.get(dto.actorId)?.name ?? `Người dùng #${dto.actorId}`;
  const label = AUDIT_ACTION_LABELS[dto.action] ?? dto.action;
  const remainingWork =
    dto.action === "PAUSE" && typeof dto.afterData?.remainingWork === "string"
      ? ` — Việc còn dở: ${dto.afterData.remainingWork}`
      : "";
  const handoverNote =
    dto.action === "RESUME" && typeof dto.afterData?.handoverCheck === "string"
      ? ` — Xác nhận bàn giao: ${dto.afterData.handoverCheck}`
      : "";
  return {
    id: dto.id,
    action: dto.action === "REVIEW_DATE" ? "UPDATE_REVIEW_DATE" : dto.action,
    actorId: dto.actorId,
    actorName,
    occurredAt: dto.createdAt,
    description: `${label}${remainingWork}${handoverNote}`,
    reason: dto.reason,
  };
}

function mapAssetFromDetail(
  currentAsset: ApiRepairAssetDto | null,
  detail: ApiRepairDetailDto
): RepairAsset | null {
  const cached = cachedAssets.find((item) => item.id === detail.assetId);
  if (!currentAsset && !cached) return null;

  const condition =
    detail.assessmentContext?.effectiveCondition ??
    currentAsset?.conditionStatus ??
    cached?.condition ??
    "UNKNOWN";

  return {
    id: currentAsset?.id ?? cached?.id ?? detail.assetId,
    code: currentAsset?.assetCode ?? cached?.code ?? `#${detail.assetId}`,
    name: currentAsset?.assetName ?? cached?.name ?? `Tài sản #${detail.assetId}`,
    category: cached?.category ?? "—",
    model: cached?.model ?? (currentAsset?.modelId ? `Model #${currentAsset.modelId}` : "—"),
    location:
      cached?.location ??
      (currentAsset?.locationId ? `Vị trí #${currentAsset.locationId}` : "—"),
    department:
      cached?.department ??
      (currentAsset?.departmentId ? `Đơn vị #${currentAsset.departmentId}` : "—"),
    custodianId: currentAsset?.custodianId ?? cached?.custodianId ?? "",
    custodianName:
      cached?.custodianName ??
      (currentAsset?.custodianId ? `Người dùng #${currentAsset.custodianId}` : "—"),
    condition,
    version: detail.assessmentContext?.assetVersion ?? cached?.version ?? "1",
    assessedAt: detail.assessmentContext?.effectiveAssessedAt ?? null,
    retired:
      currentAsset
        ? currentAsset.lifecycleStatus === "RETIRED"
        : (cached?.retired ?? false),
    executionBlock:
      detail.blockReasons.length > 0
        ? formatRepairBlockReason(detail.blockReasons[0])
        : null,
  };
}

function mapListTicket(item: ApiRepairListItem): RepairTicket {
  rememberUser(item.createdBy);
  rememberUser(item.assigneeId, undefined, "NVKT");
  rememberUser(item.assignedBy, undefined, "NVQLTS");
  rememberUser(item.cancelledBy, undefined, "NVQLTS");

  return {
    id: item.id,
    repairCode: item.repairCode,
    assetId: item.assetId,
    version: item.version,
    status: item.status,
    priority: item.priority,
    initialSource: item.initialSource,
    description: item.description ?? "",
    detectedAt: item.detectedAt,
    reporterName: "",
    createdAt: item.createdAt,
    createdBy: item.createdBy,
    assigneeId: item.assigneeId,
    assignedAt: item.assignedAt,
    assignedBy: item.assignedBy,
    startedAt: item.startedAt,
    pausedAt: item.pausedAt,
    pausedBy: null,
    pauseReason: null,
    remainingWork: null,
    reviewDate: item.reviewDate,
    closedAt: item.closedAt,
    cancelledAt: item.cancelledAt,
    cancelledBy: item.cancelledBy,
    cancelReason: item.cancelReason,
    technicalActivityDeclared: item.technicalActivityDeclared,
    needsCoordination: item.needsCoordination,
    handoverCheckRequired: false,
    previousRepairId: item.previousRepairId,
    observations: [],
    result: item.finalOutcome
      ? {
          id: "",
          content: "",
          originalOutcome: item.finalOutcome,
          effectiveOutcome: item.finalOutcome,
          effectiveRevisionId: "",
          effectiveRevision: 1,
          hasRepairActivity: item.finalOutcome === "REPAIRED",
          functionalCheckPassed: item.finalOutcome === "REPAIRED",
          conditionBefore: "UNKNOWN",
          conditionAfter: "UNKNOWN",
          assessmentMode: "NEW",
          assessedAt: null,
          assessmentEvidence: "",
          assessmentReason: "",
          observationDispositions: [],
          notes: "",
          confirmedBy: "",
          confirmedAt: item.closedAt ?? "",
        }
      : null,
    corrections: [],
    outcomeCorrections: [],
    audit: [],
  };
}

function mapDetailTicket(dto: ApiRepairDetailDto): RepairTicket {
  rememberUser(dto.createdBy);
  rememberUser(dto.assigneeId, undefined, "NVKT");
  rememberUser(dto.assignedBy, undefined, "NVQLTS");
  rememberUser(dto.cancelledBy, undefined, "NVQLTS");

  const observations = dto.observations.map(mapObservation);
  const initialObs =
    observations.find((item) => item.isInitial) ?? observations[0];

  const latestPauseAudit = dto.audit.find((item) => item.action === "PAUSE");
  const latestPauseOrAssign = dto.audit.find(
    (item) => item.action === "PAUSE" || item.action === "ASSIGN"
  );
  const handoverCheckRequired =
    dto.status === "PAUSED" && latestPauseOrAssign?.action === "ASSIGN";

  return {
    id: dto.id,
    repairCode: dto.repairCode,
    assetId: dto.assetId,
    version: dto.version,
    status: dto.status,
    priority: dto.priority,
    initialSource: dto.initialSource,
    description: initialObs?.description ?? "",
    detectedAt: dto.detectedAt,
    reporterName: initialObs?.reporterName ?? "",
    createdAt: dto.createdAt,
    createdBy: dto.createdBy,
    assigneeId: dto.assigneeId,
    assignedAt: dto.assignedAt,
    assignedBy: dto.assignedBy,
    startedAt: dto.startedAt,
    pausedAt: dto.pausedAt,
    pausedBy: latestPauseAudit?.actorId ?? null,
    pauseReason: latestPauseAudit?.reason ?? null,
    remainingWork:
      typeof latestPauseAudit?.afterData?.remainingWork === "string"
        ? latestPauseAudit.afterData.remainingWork
        : null,
    reviewDate: dto.reviewDate,
    closedAt: dto.closedAt,
    cancelledAt: dto.cancelledAt,
    cancelledBy: dto.cancelledBy,
    cancelReason: dto.cancelReason,
    technicalActivityDeclared: dto.technicalActivityDeclared,
    needsCoordination: dto.needsCoordination,
    handoverCheckRequired,
    previousRepairId: dto.previousRepairId,
    observations,
    result: dto.result ? mapResult(dto.result) : null,
    corrections: [],
    outcomeCorrections: [],
    audit: dto.audit.map(mapAudit),
  };
}

function mapAllowedActions(
  backendActions: BackendRepairAction[],
  dto: ApiRepairDetailDto,
  actorId: string
): RepairAction[] {
  const mapped: RepairAction[] = [];
  for (const action of backendActions) {
    switch (action) {
      case "ASSIGN":
        mapped.push(dto.assigneeId ? "CHANGE_ASSIGNEE" : "ASSIGN");
        break;
      case "CLAIM_START":
        mapped.push("CLAIM_START");
        break;
      case "START":
        mapped.push("START");
        break;
      case "PAUSE":
        mapped.push(dto.assigneeId === actorId ? "PAUSE" : "HANDOVER_PAUSE");
        break;
      case "RESUME":
        mapped.push("RESUME");
        break;
      case "RESET_START":
        mapped.push("RESET_START");
        break;
      case "CANCEL":
        mapped.push("CANCEL");
        break;
      case "EDIT":
        mapped.push("EDIT");
        break;
      case "REVIEW_DATE":
        mapped.push("UPDATE_REVIEW_DATE");
        break;
      case "OBSERVE":
        mapped.push("ADD_OBSERVATION");
        break;
      case "EXCLUDE":
        mapped.push("EXCLUDE_OBSERVATION");
        break;
      case "CONFIRM_RESULT":
        mapped.push("RECORD_RESULT");
        break;
    }
  }
  return mapped;
}

function toMinimalTicket(dto: ApiRepairDto): RepairTicket {
  return mapListTicket({
    ...dto,
    description: "",
    needsCoordination: false,
  });
}

// Adapter gọi trực tiếp Backend FR-07 (/api/repairs/*)
export const repairService = {
  async list(
    filters: RepairFilters,
    page = 1,
    limit = 20
  ): Promise<RepairListResponse> {
    const errors = validateRepairFilters(filters);
    if (Object.keys(errors).length) {
      throw new Error(Object.values(errors)[0]);
    }

    const commonParams = {
      q: filters.q || undefined,
      priority: filters.priority || undefined,
      assetId: filters.assetId || undefined,
      assigneeId: filters.assigneeId || undefined,
      mine: filters.assignment === "MINE" ? true : undefined,
      unassigned: filters.assignment === "UNASSIGNED" ? true : undefined,
      outcome: filters.outcome || undefined,
      detectedFrom: filters.detectedFrom || undefined,
      detectedTo: filters.detectedTo || undefined,
      reviewDateFrom: filters.reviewDateFrom || undefined,
      reviewDateTo: filters.reviewDateTo || undefined,
      needsCoordination: filters.needsCoordination ? true : undefined,
    };

    const mainRes = await fetchRepairsApi({
      ...commonParams,
      status: filters.status || undefined,
      page,
      limit,
    });

    // Tính số lượng chi tiết cho 3 trạng thái mở (WAITING / IN_PROGRESS / PAUSED)
    let waiting = 0;
    let inProgress = 0;
    let paused = 0;

    if (filters.status === "WAITING") {
      waiting = mainRes.summary.open;
    } else if (filters.status === "IN_PROGRESS") {
      inProgress = mainRes.summary.open;
    } else if (filters.status === "PAUSED") {
      paused = mainRes.summary.open;
    } else if (mainRes.summary.open > 0 && !filters.outcome) {
      const [wRes, ipRes, pRes] = await Promise.all([
        fetchRepairsApi({ ...commonParams, status: "WAITING", page: 1, limit: 1 }).catch(
          () => null
        ),
        fetchRepairsApi({
          ...commonParams,
          status: "IN_PROGRESS",
          page: 1,
          limit: 1,
        }).catch(() => null),
        fetchRepairsApi({ ...commonParams, status: "PAUSED", page: 1, limit: 1 }).catch(
          () => null
        ),
      ]);
      waiting = wRes?.pagination.total ?? 0;
      inProgress = ipRes?.pagination.total ?? 0;
      paused = pRes?.pagination.total ?? 0;
    }

    const items: RepairListItem[] = mainRes.data.map((row) => {
      const ticket = mapListTicket(row);
      const asset =
        cachedAssets.find((item) => item.id === row.assetId) ?? null;
      const assigneeName = row.assigneeId
        ? (knownUsers.get(row.assigneeId)?.name ?? `NVKT #${row.assigneeId}`)
        : null;
      return { ticket, asset, assigneeName };
    });

    emitContextChanged();

    return {
      data: items,
      summary: {
        total: mainRes.pagination.total,
        open: mainRes.summary.open,
        waiting,
        inProgress,
        paused,
        closed: mainRes.summary.closed,
        cancelled: mainRes.summary.cancelled,
        repaired: mainRes.summary.repaired,
        noFaultFound: mainRes.summary.noFaultFound,
        unresolved: mainRes.summary.unresolved,
      },
      pagination: mainRes.pagination,
    };
  },

  async detail(id: string) {
    const dto = await fetchRepairDetailApi(id, { auditPage: 1, auditLimit: 50 });
    const actorId = getStoredAuthSession()?.user.id ?? "";
    const ticket = mapDetailTicket(dto);
    const asset = mapAssetFromDetail(dto.currentAsset, dto);
    const allowedActions = mapAllowedActions(dto.allowedActions, dto, actorId);
    const blockReasons = dto.blockReasons.map(formatRepairBlockReason);

    emitContextChanged();

    return {
      ticket,
      asset,
      allowedActions,
      blockReasons,
    };
  },

  async create(input: CreateRepairInput): Promise<RepairTicket> {
    const created = await createRepairApi({
      assetId: input.assetId,
      description: input.description,
      detectedAt: input.detectedAt,
      priority: input.priority,
      reporterName: input.reporterName || undefined,
      mode: input.mode,
      assigneeId: input.assigneeId || undefined,
      previousRepairId: input.previousRepairId || undefined,
    });
    return toMinimalTicket(created);
  },

  async execute(
    id: string,
    expectedVersion: string,
    input: RepairActionInput
  ): Promise<RepairTicket> {
    switch (input.action) {
      case "ASSIGN":
      case "CHANGE_ASSIGNEE": {
        const updated = await assignRepairApi(id, {
          expectedVersion,
          assigneeId: input.assigneeId,
          reason: input.reason || undefined,
        });
        return toMinimalTicket(updated);
      }

      case "CLAIM_START": {
        const updated = await claimStartRepairApi(id, expectedVersion);
        return toMinimalTicket(updated);
      }

      case "START": {
        const updated = await startRepairApi(id, expectedVersion);
        return toMinimalTicket(updated);
      }

      case "PAUSE":
      case "HANDOVER_PAUSE": {
        const updated = await pauseRepairApi(id, {
          expectedVersion,
          mode: input.action === "HANDOVER_PAUSE" ? "HANDOVER" : "NORMAL",
          reason: input.reason,
          remainingWork: input.remainingWork,
          reviewDate: input.reviewDate,
          technicalActivityDeclared: input.technicalActivityDeclared,
        });
        return toMinimalTicket(updated);
      }

      case "RESUME": {
        const updated = await resumeRepairApi(id, {
          expectedVersion,
          handoverCheck: input.handoverCheck || undefined,
        });
        return toMinimalTicket(updated);
      }

      case "RESET_START": {
        const updated = await resetStartRepairApi(id, {
          expectedVersion,
          reason: input.reason,
          noTechnicalActivity: true,
          verificationEvidence: input.verificationEvidence || input.reason,
        });
        return toMinimalTicket(updated);
      }

      case "CANCEL": {
        const updated = await cancelRepairApi(id, {
          expectedVersion,
          reason: input.reason,
        });
        return toMinimalTicket(updated);
      }

      case "EDIT": {
        const updated = await editRepairApi(id, {
          expectedVersion,
          description: input.values.description,
          detectedAt: input.values.detectedAt,
          priority: input.values.priority,
          reason: input.values.reason,
        });
        return toMinimalTicket(updated);
      }

      case "UPDATE_REVIEW_DATE": {
        const updated = await updateRepairReviewDateApi(id, {
          expectedVersion,
          reviewDate: input.reviewDate,
          coordinationNote: input.coordinationNote || undefined,
          reason: input.reason,
        });
        return toMinimalTicket(updated);
      }

      case "ADD_OBSERVATION": {
        const updated = await addRepairObservationApi(id, {
          expectedVersion,
          description: input.description,
          detectedAt: input.detectedAt,
          reporterName: input.reporterName || undefined,
        });
        return toMinimalTicket(updated);
      }

      case "EXCLUDE_OBSERVATION": {
        const updated = await excludeRepairObservationApi(
          id,
          input.observationId,
          {
            expectedVersion,
            reason: input.reason,
            duplicateOfId: input.duplicateOfId || undefined,
          }
        );
        return toMinimalTicket(updated);
      }

      case "RECORD_RESULT": {
        const assessmentPayload =
          input.values.assessment.mode === "NEW"
            ? {
                mode: "NEW" as const,
                conditionAfter: input.values.assessment.conditionAfter as
                  | "GOOD"
                  | "DEGRADED"
                  | "BROKEN",
                assessedAt: input.values.assessment.assessedAt,
                evidence: input.values.assessment.evidence,
              }
            : {
                mode: "KEEP" as const,
                reason: input.values.assessment.reason,
              };

        const confirmed = await confirmRepairResultApi(id, {
          expectedVersion,
          expectedAssetVersion: input.values.expectedAssetVersion,
          content: input.values.content,
          outcome: input.values.outcome,
          hasRepairActivity: input.values.hasRepairActivity,
          functionalCheckPassed: input.values.functionalCheckPassed,
          observationDispositions: input.values.observationDispositions,
          assessment: assessmentPayload,
          notes: input.values.notes || undefined,
        });
        return toMinimalTicket(confirmed.repair);
      }
    }
  },

  choosePreviewUser(userId: string) {
    // Chế độ mô phỏng đã được gỡ bỏ sau khi tích hợp API thật.
    void userId;
  },

  resetPreview() {
    // Chế độ mô phỏng đã được gỡ bỏ sau khi tích hợp API thật.
  },
};
