import {
  isOpenRepair,
  repairPriorityLabels,
  repairOutcomeLabels,
  type RepairPriority,
  type RepairCreateMode,
  type RepairOutcome,
  type RepairCondition,
} from "./repairTypes";

import type {
  RepairAsset,
  RepairTicket,
  RepairObservation,
  RepairObservationResult,
  RepairPreviewUser,
} from "./demoData";

import {
  createRepairPreviewId,
  getNextRepairCode,
  updateRepairPreview,
  assertRepairPreviewVersion,
  nextRepairPreviewVersion,
  type RepairPreviewState,
} from "./previewStore";

export type RepairAction =
  | "ASSIGN"
  | "CHANGE_ASSIGNEE"
  | "CLAIM_START"
  | "START"
  | "PAUSE"
  | "HANDOVER_PAUSE"
  | "RESUME"
  | "RESET_START"
  | "CANCEL"
  | "EDIT"
  | "UPDATE_REVIEW_DATE"
  | "ADD_OBSERVATION"
  | "EXCLUDE_OBSERVATION"
  | "RECORD_RESULT";

export type RepairFieldErrors = Record<string, string>;

export class RepairValidationError extends Error {
  fields: RepairFieldErrors;

  constructor(fields: RepairFieldErrors) {
    super(
      Object.values(fields)[0] ??
        "Vui lòng kiểm tra lại thông tin."
    );

    this.name = "RepairValidationError";
    this.fields = fields;
  }
}

export function getRepairErrorMessage(
  error: unknown
): string {
  return error instanceof Error
    ? error.message
    : "Đã xảy ra lỗi. Vui lòng thử lại.";
}

export function getRepairFieldErrors(
  error: unknown
): RepairFieldErrors {
  return error instanceof RepairValidationError
    ? error.fields
    : {};
}

export type CreateRepairInput = {
  assetId: string;
  description: string;
  detectedAt: string;
  priority: RepairPriority;
  reporterName: string;
  mode: RepairCreateMode;
  assigneeId?: string | null;
  previousRepairId?: string | null;
};

export type EditRepairInput = {
  description?: string;
  detectedAt?: string;
  priority?: RepairPriority;
  reason: string;
};

export type RepairAssessmentInput =
  | {
      mode: "NEW";
      conditionAfter: RepairCondition;
      assessedAt: string;
      evidence: string;
    }
  | {
      mode: "KEEP";
      reason: string;
    };

export type RecordRepairResultInput = {
  expectedAssetVersion: string;
  content: string;
  outcome: RepairOutcome;
  hasRepairActivity: boolean;
  functionalCheckPassed: boolean;
  observationDispositions: RepairObservationResult[];
  assessment: RepairAssessmentInput;
  notes: string;
};

export type RepairActionInput =
  | {
      action: "ASSIGN" | "CHANGE_ASSIGNEE";
      assigneeId: string;
      reason: string;
    }
  | {
      action: "CLAIM_START" | "START";
    }
  | {
      action: "PAUSE" | "HANDOVER_PAUSE";
      reason: string;
      remainingWork: string;
      reviewDate: string | null;
      technicalActivityDeclared: boolean;
    }
  | {
      action: "RESUME";
      handoverCheck: string;
    }
  | {
      action: "RESET_START";
      reason: string;
      noTechnicalActivity: boolean;
      verificationEvidence: string;
    }
  | {
      action: "CANCEL";
      reason: string;
      acknowledgeMaintenanceSource: boolean;
    }
  | {
      action: "EDIT";
      values: EditRepairInput;
    }
  | {
      action: "UPDATE_REVIEW_DATE";
      reviewDate: string | null;
      coordinationNote: string;
      reason: string;
    }
  | {
      action: "ADD_OBSERVATION";
      description: string;
      detectedAt: string;
      reporterName: string;
    }
  | {
      action: "EXCLUDE_OBSERVATION";
      observationId: string;
      reason: string;
      duplicateOfId?: string | null;
    }
  | {
      action: "RECORD_RESULT";
      values: RecordRepairResultInput;
    };

function addRequiredError(
  errors: RepairFieldErrors,
  field: string,
  value: string,
  label: string,
  maxLength: number
) {
  const normalized = value.trim();

  if (!normalized) {
    errors[field] = `Vui lòng nhập ${label}.`;
    return;
  }

  if (normalized.length > maxLength) {
    errors[field] =
      `${label} không được vượt quá ${maxLength} ký tự.`;
  }
}

function addOptionalError(
  errors: RepairFieldErrors,
  field: string,
  value: string,
  label: string,
  maxLength: number
) {
  if (value.trim().length > maxLength) {
    errors[field] =
      `${label} không được vượt quá ${maxLength} ký tự.`;
  }
}

function throwFieldErrors(
  errors: RepairFieldErrors
) {
  if (Object.keys(errors).length) {
    throw new RepairValidationError(errors);
  }
}

function requireText(
  field: string,
  value: string,
  label: string,
  maxLength = 1000
): string {
  const errors: RepairFieldErrors = {};

  addRequiredError(
    errors,
    field,
    value,
    label,
    maxLength
  );

  throwFieldErrors(errors);

  return value.trim();
}

function validateTimestamp(
  errors: RepairFieldErrors,
  field: string,
  value: string,
  label: string
) {
  if (!value) {
    errors[field] = `Vui lòng chọn ${label}.`;
    return;
  }

  const timestamp = Date.parse(value);

  if (!Number.isFinite(timestamp)) {
    errors[field] = `${label} không hợp lệ.`;
    return;
  }

  if (timestamp > Date.now()) {
    errors[field] =
      `${label} không được ở tương lai.`;
  }
}

export function getVietnamCalendarDate(
  value: string | Date
): string {
  const date = new Date(value);

  if (!Number.isFinite(date.getTime())) {
    return "";
  }

  const parts = new Intl.DateTimeFormat(
    "en-CA",
    {
      timeZone: "Asia/Ho_Chi_Minh",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }
  ).formatToParts(date);

  const year = parts.find(
    (item) => item.type === "year"
  )?.value;

  const month = parts.find(
    (item) => item.type === "month"
  )?.value;

  const day = parts.find(
    (item) => item.type === "day"
  )?.value;

  return year && month && day
    ? `${year}-${month}-${day}`
    : "";
}

function validateReviewDate(
  value: string | null,
  pausedAt: string
) {
  if (!value) return;

  const date = new Date(`${value}T00:00:00Z`);

  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    throw new RepairValidationError({
      reviewDate: "Ngày xem lại không hợp lệ.",
    });
  }

  if (value < getVietnamCalendarDate(pausedAt)) {
    throw new RepairValidationError({
      reviewDate:
        "Ngày xem lại không được trước ngày tạm dừng.",
    });
  }
}

function isValidPriority(
  value: RepairPriority
): boolean {
  return Object.prototype.hasOwnProperty.call(
    repairPriorityLabels,
    value
  );
}

function getCurrentActor(
  state: RepairPreviewState
): RepairPreviewUser | undefined {
  return state.users.find(
    (user) =>
      user.id === state.session.userId &&
      user.active &&
      user.role === state.session.role
  );
}

function requireActor(
  state: RepairPreviewState
): RepairPreviewUser {
  const actor = getCurrentActor(state);

  if (!actor) {
    throw new Error(
      "Tài khoản kiểm thử không có quyền thực hiện."
    );
  }

  return actor;
}

export function canReadRepair(
  state: RepairPreviewState,
  ticket: RepairTicket
): boolean {
  const actor = getCurrentActor(state);

  if (!actor) return false;

  const asset = state.assets.find(
    (item) => item.id === ticket.assetId
  );

  if (!asset) return false;

  if (actor.role === "NPT") {
    return asset.custodianId === actor.id;
  }

  return (
    actor.role === "NVKT" ||
    actor.role === "NVQLTS" ||
    actor.role === "NQL"
  );
}

export function canCreateRepair(
  state: RepairPreviewState
): boolean {
  const actor = getCurrentActor(state);

  return (
    actor?.role === "NVKT" ||
    actor?.role === "NVQLTS"
  );
}

export function canEditRepairDescription(
  state: RepairPreviewState,
  ticket: RepairTicket
): boolean {
  const actor = getCurrentActor(state);

  if (!actor || !canReadRepair(state, ticket)) {
    return false;
  }

  const isAssignedTechnician =
    actor.role === "NVKT" &&
    ticket.assigneeId === actor.id;

  const isUnassignedCreator =
    (
      actor.role === "NVKT" ||
      actor.role === "NVQLTS"
    ) &&
    !ticket.assigneeId &&
    ticket.createdBy === actor.id;

  return (
    ticket.status === "WAITING" &&
    !ticket.technicalActivityDeclared &&
    ticket.initialSource === "DIRECT" &&
    (
      isAssignedTechnician ||
      isUnassignedCreator
    )
  );
}

export function getRepairBlockReasons(
  state: RepairPreviewState,
  ticket: RepairTicket
): string[] {
  const reasons: string[] = [];

  const asset = state.assets.find(
    (item) => item.id === ticket.assetId
  );

  if (!asset) {
    reasons.push(
      "Không tìm thấy thông tin tài sản."
    );
  } else {
    if (asset.retired) {
      reasons.push(
        "Tài sản đã ngừng sử dụng."
      );
    }

    if (asset.executionBlock) {
      reasons.push(asset.executionBlock);
    }
  }

  if (isOpenRepair(ticket.status)) {
    const invalidAssignee =
      !!ticket.assigneeId &&
      !state.users.some(
        (user) =>
          user.id === ticket.assigneeId &&
          user.role === "NVKT" &&
          user.active
      );

    if (
      ticket.needsCoordination ||
      invalidAssignee
    ) {
      reasons.push(
        "Phiếu cần điều phối lại người thực hiện."
      );
    }
  }

  return reasons;
}

export function getAllowedRepairActions(
  state: RepairPreviewState,
  ticket: RepairTicket
): RepairAction[] {
  const actor = getCurrentActor(state);

  if (
    !actor ||
    !canReadRepair(state, ticket) ||
    !isOpenRepair(ticket.status)
  ) {
    return [];
  }

  const actions: RepairAction[] = [];

  const isManager =
    actor.role === "NVQLTS";

  const isTechnician =
    actor.role === "NVKT";

  const isAssignee =
    isTechnician &&
    ticket.assigneeId === actor.id;

  const isUnassignedCreator =
    (isTechnician || isManager) &&
    !ticket.assigneeId &&
    ticket.createdBy === actor.id;

  const blocked =
    getRepairBlockReasons(state, ticket).length > 0;

  const needsCoordination =
    ticket.needsCoordination ||
    (
      !!ticket.assigneeId &&
      !state.users.some(
        (user) =>
          user.id === ticket.assigneeId &&
          user.role === "NVKT" &&
          user.active
      )
    );

  if (isManager || isTechnician) {
    actions.push("ADD_OBSERVATION");
  }

  if (isAssignee) {
    actions.push("EXCLUDE_OBSERVATION");
  }

  if (
    isManager ||
    isAssignee ||
    isUnassignedCreator
  ) {
    actions.push("EDIT");
  }

  if (
    isManager &&
    (
      ticket.status === "WAITING" ||
      ticket.status === "PAUSED"
    )
  ) {
    actions.push(
      ticket.assigneeId
        ? "CHANGE_ASSIGNEE"
        : "ASSIGN"
    );
  }

  if (ticket.status === "WAITING") {
    if (
      isManager &&
      !ticket.technicalActivityDeclared &&
      !ticket.result
    ) {
      actions.push("CANCEL");
    }

    if (
      isTechnician &&
      !ticket.assigneeId &&
      !blocked
    ) {
      actions.push("CLAIM_START");
    }

    if (isAssignee && !blocked) {
      actions.push("START");
    }
  }

  if (ticket.status === "IN_PROGRESS") {
    if (isAssignee) {
      actions.push("PAUSE");

      if (!blocked && !ticket.result) {
        actions.push("RECORD_RESULT");
      }
    }

    if (
      isManager &&
      needsCoordination
    ) {
      actions.push("HANDOVER_PAUSE");
    }
  }

  if (ticket.status === "PAUSED") {
    if (
      isManager ||
      isAssignee
    ) {
      actions.push("UPDATE_REVIEW_DATE");
    }

    if (
      isAssignee &&
      !blocked
    ) {
      actions.push("RESUME");
    }
  }

  if (
    (
      ticket.status === "IN_PROGRESS" ||
      ticket.status === "PAUSED"
    ) &&
    (
      isAssignee ||
      (isManager && needsCoordination)
    ) &&
    !ticket.technicalActivityDeclared &&
    !ticket.result
  ) {
    actions.push("RESET_START");
  }

  return actions;
}

export function getAssignableRepairUsers(
  state: RepairPreviewState
): RepairPreviewUser[] {
  return state.users.filter(
    (user) =>
      user.role === "NVKT" &&
      user.active
  );
}

function requireAsset(
  state: RepairPreviewState,
  assetId: string
): RepairAsset {
  const asset = state.assets.find(
    (item) => item.id === assetId
  );

  if (!asset) {
    throw new RepairValidationError({
      assetId: "Không tìm thấy tài sản.",
    });
  }

  return asset;
}

function requireAssignableUser(
  state: RepairPreviewState,
  userId: string
): RepairPreviewUser {
  const user = getAssignableRepairUsers(
    state
  ).find((item) => item.id === userId);

  if (!user) {
    throw new RepairValidationError({
      assigneeId:
        "Vui lòng chọn nhân viên kỹ thuật hợp lệ.",
    });
  }

  return user;
}

function addAudit(
  ticket: RepairTicket,
  actor: RepairPreviewUser,
  action: string,
  description: string,
  reason: string | null = null
): RepairTicket {
  return {
    ...ticket,
    audit: [
      ...ticket.audit,
      {
        id: createRepairPreviewId("audit"),
        action,
        actorId: actor.id,
        actorName: actor.name,
        occurredAt: new Date().toISOString(),
        description,
        reason,
      },
    ],
  };
}

function createObservation(
  input: {
    description: string;
    detectedAt: string;
    reporterName: string;
  },
  actor: RepairPreviewUser,
  isInitial: boolean
): RepairObservation {
  return {
    id: createRepairPreviewId("observation"),
    description: input.description.trim(),
    detectedAt: new Date(
      input.detectedAt
    ).toISOString(),
    sourceType: "DIRECT",
    isInitial,
    reporterName: input.reporterName.trim(),
    recordedBy: actor.id,

    excluded: false,
    excludedAt: null,
    excludedBy: null,
    exclusionReason: null,
    duplicateOfId: null,

    maintenanceWorkId: null,
    maintenanceWorkCode: null,
    maintenanceResultId: null,
    maintenanceInspectionId: null,
  };
}

export function validateCreateRepair(
  state: RepairPreviewState,
  input: CreateRepairInput
): RepairFieldErrors {
  const errors: RepairFieldErrors = {};

  if (!input.assetId) {
    errors.assetId =
      "Vui lòng chọn tài sản cần sửa chữa.";
  } else {
    const asset = state.assets.find(
      (item) => item.id === input.assetId
    );

    if (!asset) {
      errors.assetId =
        "Không tìm thấy tài sản.";
    } else if (asset.retired) {
      errors.assetId =
        "Tài sản đã ngừng sử dụng.";
    } else if (
      state.tickets.some(
        (ticket) =>
          ticket.assetId === asset.id &&
          isOpenRepair(ticket.status)
      )
    ) {
      errors.assetId =
        "Tài sản đang có phiếu sửa chữa mở.";
    } else if (
      input.mode === "START" &&
      asset.executionBlock
    ) {
      errors.assetId = asset.executionBlock;
    }
  }

  addRequiredError(
    errors,
    "description",
    input.description,
    "hiện tượng bất thường",
    2000
  );

  addOptionalError(
    errors,
    "reporterName",
    input.reporterName,
    "Người báo",
    200
  );

  validateTimestamp(
    errors,
    "detectedAt",
    input.detectedAt,
    "thời điểm phát hiện"
  );

  if (!isValidPriority(input.priority)) {
    errors.priority =
      "Vui lòng chọn mức ưu tiên hợp lệ.";
  }

  if (
    input.mode !== "WAIT" &&
    input.mode !== "START"
  ) {
    errors.mode = "Thao tác tạo phiếu không hợp lệ.";
  }

  if (input.previousRepairId) {
    const previous = state.tickets.find(
      (ticket) =>
        ticket.id === input.previousRepairId
    );

    if (
      !previous ||
      previous.assetId !== input.assetId ||
      isOpenRepair(previous.status)
    ) {
      errors.previousRepairId =
        "Phiếu trước phải đã đóng và thuộc cùng tài sản.";
    }
  }

  return errors;
}

export function createRepair(
  input: CreateRepairInput
): RepairTicket {
  let created: RepairTicket | undefined;

  updateRepairPreview((state) => {
    const actor = requireActor(state);

    if (!canCreateRepair(state)) {
      throw new Error(
        "Bạn không có quyền lập phiếu sửa chữa."
      );
    }

    if (
      input.mode === "START" &&
      actor.role !== "NVKT"
    ) {
      throw new Error(
        "Chỉ nhân viên kỹ thuật được tạo và bắt đầu."
      );
    }

    if (
      input.assigneeId &&
      actor.role !== "NVQLTS"
    ) {
      throw new Error(
        "Bạn không có quyền phân công người thực hiện."
      );
    }

    throwFieldErrors(
      validateCreateRepair(state, input)
    );

    const now = new Date().toISOString();

    let assigneeId: string | null = null;

    if (input.mode === "START") {
      assigneeId = actor.id;
    } else if (input.assigneeId) {
      assigneeId = requireAssignableUser(
        state,
        input.assigneeId
      ).id;
    }

    const observation = createObservation(
      {
        description: input.description,
        detectedAt: input.detectedAt,
        reporterName: input.reporterName,
      },
      actor,
      true
    );

    const ticket: RepairTicket = {
      id: createRepairPreviewId(),
      repairCode: getNextRepairCode(
        state.tickets
      ),
      assetId: input.assetId,
      version: "1",

      status:
        input.mode === "START"
          ? "IN_PROGRESS"
          : "WAITING",

      priority: input.priority,
      initialSource: "DIRECT",

      description: observation.description,
      detectedAt: observation.detectedAt,
      reporterName: observation.reporterName,

      createdAt: now,
      createdBy: actor.id,

      assigneeId,
      assignedAt: assigneeId ? now : null,
      assignedBy: assigneeId ? actor.id : null,

      startedAt:
        input.mode === "START"
          ? now
          : null,

      pausedAt: null,
      pausedBy: null,
      pauseReason: null,
      remainingWork: null,
      reviewDate: null,

      closedAt: null,
      cancelledAt: null,
      cancelledBy: null,
      cancelReason: null,

      technicalActivityDeclared: false,
      needsCoordination: false,
      handoverCheckRequired: false,

      previousRepairId:
        input.previousRepairId ?? null,

      observations: [observation],
      result: null,
      corrections: [],
      outcomeCorrections: [],
      audit: [],
    };

    created = addAudit(
      ticket,
      actor,
      "CREATE",
      input.mode === "START"
        ? "Lập phiếu và bắt đầu xử lý."
        : assigneeId
          ? "Lập phiếu chờ xử lý và phân công."
          : "Lập phiếu chờ xử lý."
    );

    return {
      ...state,
      tickets: [
        created,
        ...state.tickets,
      ],
    };
  });

  if (!created) {
    throw new Error(
      "Không thể tạo phiếu sửa chữa."
    );
  }

  return created;
}

export function validateRepairResult(
  ticket: RepairTicket,
  asset: RepairAsset,
  input: RecordRepairResultInput
): RepairFieldErrors {
  const errors: RepairFieldErrors = {};

  addRequiredError(
    errors,
    "content",
    input.content,
    "nội dung xử lý",
    4000
  );

  addOptionalError(
    errors,
    "notes",
    input.notes,
    "Ghi chú",
    2000
  );

  if (
    !Object.prototype.hasOwnProperty.call(
      repairOutcomeLabels,
      input.outcome
    )
  ) {
    errors.outcome =
      "Vui lòng chọn kết quả sửa chữa.";
  }

  if (
    input.outcome === "REPAIRED" &&
    (
      !input.hasRepairActivity ||
      !input.functionalCheckPassed
    )
  ) {
    if (!input.hasRepairActivity) {
      errors.hasRepairActivity =
        "Cần xác nhận có hoạt động khắc phục.";
    }

    if (!input.functionalCheckPassed) {
      errors.functionalCheckPassed =
        "Cần xác nhận kiểm tra chức năng đạt.";
    }
  }

  if (
    input.outcome === "NO_FAULT_FOUND" &&
    input.hasRepairActivity
  ) {
    errors.hasRepairActivity =
      "Kết quả không phát hiện lỗi không được có hoạt động khắc phục.";
  }

  const observations = ticket.observations.filter(
    (item) => !item.excluded
  );

  const validIds = new Set(
    observations.map((item) => item.id)
  );

  const suppliedIds = new Set(
    input.observationDispositions.map(
      (item) => item.observationId
    )
  );

  if (
    input.observationDispositions.length !==
      observations.length ||
    suppliedIds.size !== observations.length ||
    [...suppliedIds].some(
      (id) => !validIds.has(id)
    )
  ) {
    errors.observations =
      "Cần ghi nhận đầy đủ kết quả của các phát hiện còn hiệu lực.";
  }

  for (const item of input.observationDispositions) {
    const key =
      `observation-${item.observationId}`;

    if (!item.evidence.trim()) {
      errors[key] =
        "Vui lòng nhập căn cứ đánh giá.";
    }

    if (
      ![
        "RESOLVED",
        "NOT_CONFIRMED",
        "UNRESOLVED",
      ].includes(item.disposition)
    ) {
      errors[key] =
        "Kết quả phát hiện không hợp lệ.";
    }

    if (
      input.outcome === "REPAIRED" &&
      item.disposition === "UNRESOLVED"
    ) {
      errors[key] =
        "Vẫn còn phát hiện chưa được khắc phục.";
    }

    if (
      input.outcome === "NO_FAULT_FOUND" &&
      item.disposition !== "NOT_CONFIRMED"
    ) {
      errors[key] =
        "Kết quả phát hiện phải phù hợp với kết luận không phát hiện lỗi.";
    }
  }

  if (input.assessment.mode === "KEEP") {
    if (input.outcome !== "UNRESOLVED") {
      errors.assessmentMode =
        "Chỉ được giữ tình trạng hiện tại khi kết luận chưa khắc phục được.";
    }

    addRequiredError(
      errors,
      "assessmentReason",
      input.assessment.reason,
      "lý do giữ tình trạng hiện tại",
      2000
    );
  } else {
    const condition =
      input.assessment.conditionAfter;

    const allowedConditions: RepairCondition[] =
      input.outcome === "UNRESOLVED"
        ? ["DEGRADED", "BROKEN"]
        : ["GOOD", "DEGRADED"];

    if (
      !allowedConditions.includes(condition)
    ) {
      errors.conditionAfter =
        "Tình trạng kỹ thuật không phù hợp với kết quả sửa chữa.";
    }

    validateTimestamp(
      errors,
      "assessedAt",
      input.assessment.assessedAt,
      "thời điểm đánh giá"
    );

    addRequiredError(
      errors,
      "assessmentEvidence",
      input.assessment.evidence,
      "căn cứ đánh giá tình trạng kỹ thuật",
      2000
    );

    if (
      asset.assessedAt &&
      Date.parse(input.assessment.assessedAt) <=
        Date.parse(asset.assessedAt)
    ) {
      errors.assessedAt =
        "Thời điểm đánh giá phải mới hơn lần đánh giá có hiệu lực hiện tại.";
    }
  }

  return errors;
}

export function executeRepairAction(
  id: string,
  expectedVersion: string,
  input: RepairActionInput
): RepairTicket {
  let updated: RepairTicket | undefined;

  updateRepairPreview((state) => {
    const actor = requireActor(state);

    const ticket = state.tickets.find(
      (item) => item.id === id
    );

    if (
      !ticket ||
      !canReadRepair(state, ticket)
    ) {
      throw new Error(
        "Không tìm thấy phiếu sửa chữa."
      );
    }

    assertRepairPreviewVersion(
      ticket,
      expectedVersion
    );

    if (
      !getAllowedRepairActions(
        state,
        ticket
      ).includes(input.action)
    ) {
      throw new Error(
        "Bạn không có quyền hoặc trạng thái phiếu không cho phép thao tác này."
      );
    }

    const now = new Date().toISOString();

    let next: RepairTicket = {
      ...ticket,
    };

    let assets = state.assets;
    let description = "";
    let reason: string | null = null;

    switch (input.action) {
      case "ASSIGN":
      case "CHANGE_ASSIGNEE": {
        const user = requireAssignableUser(
          state,
          input.assigneeId
        );

        if (ticket.assigneeId === user.id) {
          updated = ticket;
          return state;
        }

        if (ticket.assigneeId) {
          reason = requireText(
            "reason",
            input.reason,
            "lý do đổi người thực hiện"
          );
        }

        next.assigneeId = user.id;
        next.assignedAt = now;
        next.assignedBy = actor.id;
        next.needsCoordination = false;

        if (ticket.status === "PAUSED") {
          next.handoverCheckRequired = true;
        }

        const previousName = state.users.find(
          (item) =>
            item.id === ticket.assigneeId
        )?.name;

        description = ticket.assigneeId
          ? `Đổi người thực hiện từ ${previousName ?? "Không xác định"} sang ${user.name}.`
          : `Phân công ${user.name} thực hiện sửa chữa.`;

        break;
      }

      case "CLAIM_START":
      case "START": {
        if (input.action === "CLAIM_START") {
          next.assigneeId = actor.id;
          next.assignedAt = now;
          next.assignedBy = actor.id;
        }

        next.status = "IN_PROGRESS";
        next.startedAt = now;
        next.needsCoordination = false;

        description =
          input.action === "CLAIM_START"
            ? "Nhận phiếu và bắt đầu sửa chữa."
            : "Bắt đầu xử lý sửa chữa.";

        break;
      }

      case "PAUSE":
      case "HANDOVER_PAUSE": {
        const errors: RepairFieldErrors = {};

        addRequiredError(
          errors,
          "reason",
          input.reason,
          "lý do tạm dừng",
          1000
        );

        addRequiredError(
          errors,
          "remainingWork",
          input.remainingWork,
          "công việc còn dở",
          2000
        );

        throwFieldErrors(errors);

        validateReviewDate(
          input.reviewDate,
          now
        );

        reason = input.reason.trim();

        next.status = "PAUSED";
        next.pausedAt = now;
        next.pausedBy = actor.id;
        next.pauseReason = reason;
        next.remainingWork =
          input.remainingWork.trim();

        next.reviewDate =
          input.reviewDate || null;

        next.technicalActivityDeclared =
          ticket.technicalActivityDeclared ||
          input.technicalActivityDeclared;

        if (
          input.action === "HANDOVER_PAUSE"
        ) {
          next.needsCoordination = true;
          next.handoverCheckRequired = true;
        }

        description =
          input.action === "HANDOVER_PAUSE"
            ? "Tạm dừng để điều phối bàn giao."
            : "Tạm dừng xử lý sửa chữa.";

        break;
      }

      case "RESUME": {
        let handoverCheck =
          input.handoverCheck.trim();

        if (ticket.handoverCheckRequired) {
          handoverCheck = requireText(
            "handoverCheck",
            input.handoverCheck,
            "căn cứ kiểm tra bàn giao",
            2000
          );
        }

        next.status = "IN_PROGRESS";
        next.pausedAt = null;
        next.pausedBy = null;
        next.pauseReason = null;
        next.remainingWork = null;
        next.reviewDate = null;
        next.handoverCheckRequired = false;
        next.needsCoordination = false;

        reason = handoverCheck || null;

        description =
          "Tiếp tục xử lý sửa chữa.";

        break;
      }

      case "RESET_START": {
        reason = requireText(
          "reason",
          input.reason,
          "lý do đưa phiếu về chờ xử lý"
        );

        if (!input.noTechnicalActivity) {
          throw new RepairValidationError({
            noTechnicalActivity:
              "Cần xác nhận chưa thực hiện hoạt động kỹ thuật.",
          });
        }

        if (actor.role === "NVQLTS") {
          const evidence = requireText(
            "verificationEvidence",
            input.verificationEvidence,
            "căn cứ xác minh",
            2000
          );

          reason = `${reason}. Căn cứ: ${evidence}`;
        }

        next.status = "WAITING";
        next.startedAt = null;
        next.pausedAt = null;
        next.pausedBy = null;
        next.pauseReason = null;
        next.remainingWork = null;
        next.reviewDate = null;
        next.handoverCheckRequired = false;

        description =
          "Đưa phiếu về trạng thái chờ xử lý do bắt đầu nhầm.";

        break;
      }

      case "CANCEL": {
        reason = requireText(
          "reason",
          input.reason,
          "lý do hủy phiếu"
        );

        const hasMaintenanceSource =
          ticket.observations.some(
            (item) =>
              item.sourceType === "MAINTENANCE"
          );

        if (
          hasMaintenanceSource &&
          !input.acknowledgeMaintenanceSource
        ) {
          throw new RepairValidationError({
            acknowledgeMaintenanceSource:
              "Cần xác nhận phát hiện bảo trì vẫn phải được xử lý.",
          });
        }

        next.status = "CANCELLED";
        next.cancelledAt = now;
        next.cancelledBy = actor.id;
        next.cancelReason = reason;
        next.needsCoordination = false;
        next.handoverCheckRequired = false;

        description =
          "Hủy phiếu sửa chữa, giữ nguyên lịch sử.";

        break;
      }

      case "EDIT": {
        const values = input.values;

        reason = requireText(
          "reason",
          values.reason,
          "lý do cập nhật"
        );

        const errors: RepairFieldErrors = {};

        if (
          values.description !== undefined ||
          values.detectedAt !== undefined
        ) {
          if (
            !canEditRepairDescription(
              state,
              ticket
            )
          ) {
            throw new Error(
              "Không được sửa mô tả hoặc thời điểm phát hiện của phiếu này."
            );
          }
        }

        if (
          values.description !== undefined
        ) {
          addRequiredError(
            errors,
            "description",
            values.description,
            "hiện tượng bất thường",
            2000
          );
        }

        if (
          values.detectedAt !== undefined
        ) {
          validateTimestamp(
            errors,
            "detectedAt",
            values.detectedAt,
            "thời điểm phát hiện"
          );
        }

        if (
          values.priority !== undefined &&
          !isValidPriority(values.priority)
        ) {
          errors.priority =
            "Mức ưu tiên không hợp lệ.";
        }

        throwFieldErrors(errors);

        if (
          values.description !== undefined
        ) {
          next.description =
            values.description.trim();
        }

        if (
          values.detectedAt !== undefined
        ) {
          next.detectedAt = new Date(
            values.detectedAt
          ).toISOString();
        }

        if (values.priority !== undefined) {
          next.priority = values.priority;
        }

        if (
          next.description === ticket.description &&
          next.detectedAt === ticket.detectedAt &&
          next.priority === ticket.priority
        ) {
          throw new Error(
            "Thông tin phiếu chưa có thay đổi."
          );
        }

        next.observations =
          ticket.observations.map(
            (item) =>
              item.isInitial &&
              item.sourceType === "DIRECT"
                ? {
                    ...item,
                    description: next.description,
                    detectedAt: next.detectedAt,
                  }
                : item
          );

        const changes: string[] = [];

        if (
          next.description !== ticket.description
        ) {
          changes.push(
            `Hiện tượng: ${ticket.description} → ${next.description}`
          );
        }

        if (
          next.detectedAt !== ticket.detectedAt
        ) {
          changes.push(
            `Thời điểm phát hiện: ${ticket.detectedAt} → ${next.detectedAt}`
          );
        }

        if (
          next.priority !== ticket.priority
        ) {
          changes.push(
            `Mức ưu tiên: ${repairPriorityLabels[ticket.priority]} → ${repairPriorityLabels[next.priority]}`
          );
        }

        description =
          `Cập nhật thông tin phiếu. ${changes.join("; ")}`;

        break;
      }

      case "UPDATE_REVIEW_DATE": {
        reason = requireText(
          "reason",
          input.reason,
          "lý do cập nhật ngày xem lại"
        );

        validateReviewDate(
          input.reviewDate,
          ticket.pausedAt ?? now
        );

        next.reviewDate =
          input.reviewDate || null;

        description =
          `Ngày xem lại: ${ticket.reviewDate ?? "Chưa thiết lập"} → ${next.reviewDate ?? "Không thiết lập"}.`;

        if (input.coordinationNote.trim()) {
          description +=
            ` Ghi chú: ${input.coordinationNote.trim()}`;
        }

        break;
      }

      case "ADD_OBSERVATION": {
        const errors: RepairFieldErrors = {};

        addRequiredError(
          errors,
          "description",
          input.description,
          "hiện tượng bổ sung",
          2000
        );

        addOptionalError(
          errors,
          "reporterName",
          input.reporterName,
          "Người báo",
          200
        );

        validateTimestamp(
          errors,
          "detectedAt",
          input.detectedAt,
          "thời điểm phát hiện"
        );

        throwFieldErrors(errors);

        const observation =
          createObservation(
            input,
            actor,
            false
          );

        next.observations = [
          ...ticket.observations,
          observation,
        ];

        description =
          `Bổ sung phát hiện: ${observation.description}`;

        break;
      }

      case "EXCLUDE_OBSERVATION": {
        reason = requireText(
          "reason",
          input.reason,
          "lý do loại trừ phát hiện"
        );

        const observation =
          ticket.observations.find(
            (item) =>
              item.id === input.observationId &&
              !item.excluded
          );

        if (!observation) {
          throw new Error(
            "Phát hiện không tồn tại hoặc đã được loại trừ."
          );
        }

        if (input.duplicateOfId) {
          const duplicate =
            ticket.observations.find(
              (item) =>
                item.id === input.duplicateOfId &&
                item.id !== observation.id &&
                !item.excluded
            );

          if (!duplicate) {
            throw new RepairValidationError({
              duplicateOfId:
                "Phát hiện tham chiếu không hợp lệ.",
            });
          }
        }

        next.observations =
          ticket.observations.map(
            (item) =>
              item.id === observation.id
                ? {
                    ...item,
                    excluded: true,
                    excludedAt: now,
                    excludedBy: actor.id,
                    exclusionReason: reason,
                    duplicateOfId:
                      input.duplicateOfId ?? null,
                  }
                : item
          );

        description =
          `Loại trừ phát hiện: ${observation.description}`;

        break;
      }

      case "RECORD_RESULT": {
        const values = input.values;

        const asset = requireAsset(
          state,
          ticket.assetId
        );

        if (
          asset.version !==
          values.expectedAssetVersion
        ) {
          throw new Error(
            "Thông tin tài sản đã thay đổi. Vui lòng tải lại dữ liệu để đánh giá."
          );
        }

        throwFieldErrors(
          validateRepairResult(
            ticket,
            asset,
            values
          )
        );

        const assessment =
          values.assessment;

        const conditionAfter =
          assessment.mode === "NEW"
            ? assessment.conditionAfter
            : asset.condition;

        const assessedAt =
          assessment.mode === "NEW"
            ? new Date(
                assessment.assessedAt
              ).toISOString()
            : null;

        next.result = {
          id: createRepairPreviewId("result"),

          content: values.content.trim(),

          originalOutcome: values.outcome,
          effectiveOutcome: values.outcome,

          effectiveRevisionId:
            createRepairPreviewId("revision"),

          effectiveRevision: 1,

          hasRepairActivity:
            values.hasRepairActivity,

          functionalCheckPassed:
            values.functionalCheckPassed,

          conditionBefore: asset.condition,
          conditionAfter,

          assessmentMode: assessment.mode,
          assessedAt,

          assessmentEvidence:
            assessment.mode === "NEW"
              ? assessment.evidence.trim()
              : "",

          assessmentReason:
            assessment.mode === "KEEP"
              ? assessment.reason.trim()
              : "",

          observationDispositions:
            values.observationDispositions.map(
              (item) => ({
                ...item,
                evidence: item.evidence.trim(),
              })
            ),

          notes: values.notes.trim(),
          confirmedBy: actor.id,
          confirmedAt: now,
        };

        next.status = "CLOSED";
        next.closedAt = now;
        next.technicalActivityDeclared = true;
        next.needsCoordination = false;

        if (assessment.mode === "NEW") {
          assets = state.assets.map(
            (item) =>
              item.id === asset.id
                ? {
                    ...item,
                    condition: conditionAfter,
                    assessedAt,
                    version:
                      nextRepairPreviewVersion(
                        item.version
                      ),
                  }
                : item
          );
        }

        description =
          `Ghi nhận kết quả: ${repairOutcomeLabels[values.outcome]}. Kết thúc phiếu sửa chữa.`;

        break;
      }
    }

    next = addAudit(
      {
        ...next,
        version: nextRepairPreviewVersion(
          ticket.version
        ),
      },
      actor,
      input.action,
      description,
      reason
    );

    updated = next;

    return {
      ...state,
      assets,
      tickets: state.tickets.map(
        (item) =>
          item.id === ticket.id
            ? next
            : item
      ),
    };
  });

  if (!updated) {
    throw new Error(
      "Không thể cập nhật phiếu sửa chữa."
    );
  }

  return updated;
}