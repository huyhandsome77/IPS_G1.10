import type {
  MaintenancePreviewRole,
  MaintenanceWork,
} from "./demoData";

export type MaintenanceResultOutcome =
  | "PASSED"
  | "FOLLOW_UP"
  | "REPAIR_REQUIRED";

export type MaintenanceCondition =
  | "GOOD"
  | "DEGRADED"
  | "BROKEN";

export type MaintenanceResultItem = {
  key: string;
  completed: boolean;
  note: string;
  measurement: {
    value: number;
    unit: string;
  } | null;
};

export type MaintenanceResultInput = {
  performedAt: string;
  content: string;
  items: MaintenanceResultItem[];
  outcome: MaintenanceResultOutcome;
  conditionAfter: MaintenanceCondition;
  outstanding: string;
  conditionEvidence: string;
};

export type MaintenancePreviewResult =
  MaintenanceResultInput & {
    id: string;
    workId: string;
    performedBy: string;
    performerName: string;
    createdAt: string;
  };

export type MaintenancePreviewWork =
  MaintenanceWork & {
    assignedAt?: string | null;
    assignedBy?: string | null;
    assignmentNote?: string | null;
    cancelledBy?: string | null;
    repairHandoffPending?: boolean;
  };

type PreviewEntry = {
  role: MaintenancePreviewRole;
  work: MaintenancePreviewWork;
  results: MaintenancePreviewResult[];
};

type PreviewStore = Record<string, PreviewEntry>;

const STORAGE_KEY = "ips-fr06-preview-v1";
const CHANGE_EVENT = "ips-fr06-preview-change";

export const maintenancePreviewEnabled =
  process.env.NODE_ENV !== "production";

export const outcomeLabels: Record<
  MaintenanceResultOutcome,
  string
> = {
  PASSED: "Đạt yêu cầu",
  FOLLOW_UP: "Cần theo dõi/thực hiện bổ sung",
  REPAIR_REQUIRED: "Phát hiện hư hỏng cần sửa chữa",
};

export const conditionLabels: Record<
  MaintenanceCondition,
  string
> = {
  GOOD: "Bình thường",
  DEGRADED: "Cần kiểm tra",
  BROKEN: "Hư hỏng",
};

let cachedRaw: string | null | undefined;
let cachedStore: PreviewStore = {};
let storageUnavailable = false;

function canUsePreview() {
  return (
    maintenancePreviewEnabled &&
    typeof window !== "undefined"
  );
}

function readStore(): PreviewStore {
  if (!canUsePreview()) return {};

  if (storageUnavailable) {
    return cachedStore;
  }

  try {
    const raw = window.sessionStorage.getItem(
      STORAGE_KEY
    );

    if (cachedRaw === raw) {
      return cachedStore;
    }

    cachedRaw = raw;

    const parsed: unknown = raw
      ? JSON.parse(raw)
      : {};

    cachedStore =
      parsed &&
      typeof parsed === "object" &&
      !Array.isArray(parsed)
        ? (parsed as PreviewStore)
        : {};

    return cachedStore;
  } catch {
    return cachedStore;
  }
}

function writeStore(nextStore: PreviewStore) {
  if (!canUsePreview()) return;

  cachedStore = nextStore;

  try {
    cachedRaw = JSON.stringify(nextStore);

    window.sessionStorage.setItem(
      STORAGE_KEY,
      cachedRaw
    );
  } catch {
    storageUnavailable = true;
  }

  window.dispatchEvent(
    new Event(CHANGE_EVENT)
  );
}

function createEntry(
  work: MaintenanceWork
): PreviewEntry {
  return {
    role: "NVQLTS",
    work: {
      ...work,
    },
    results: [],
  };
}

export function subscribeMaintenancePreview(
  callback: () => void
) {
  if (!canUsePreview()) {
    return () => {};
  }

  window.addEventListener(
    CHANGE_EVENT,
    callback
  );

  window.addEventListener(
    "storage",
    callback
  );

  return () => {
    window.removeEventListener(
      CHANGE_EVENT,
      callback
    );

    window.removeEventListener(
      "storage",
      callback
    );
  };
}

export function getServerMaintenancePreview() {
  return null;
}

export function getMaintenancePreview(
  workId: string
): PreviewEntry | null {
  const store = readStore();

  return Object.prototype.hasOwnProperty.call(
    store,
    workId
  )
    ? store[workId]
    : null;
}

export function setMaintenancePreviewRole(
  initialWork: MaintenanceWork,
  role: MaintenancePreviewRole
) {
  if (!canUsePreview()) return;

  const store = readStore();

  const current =
    getMaintenancePreview(initialWork.id) ??
    createEntry(initialWork);

  writeStore({
    ...store,
    [initialWork.id]: {
      ...current,
      role,
    },
  });
}

export function updateMaintenancePreviewWork(
  initialWork: MaintenanceWork,
  updater: (
    work: MaintenancePreviewWork
  ) => MaintenancePreviewWork
) {
  if (!canUsePreview()) return;

  const store = readStore();

  const current =
    getMaintenancePreview(initialWork.id) ??
    createEntry(initialWork);

  writeStore({
    ...store,
    [initialWork.id]: {
      ...current,
      work: updater(current.work),
    },
  });
}

export function resetMaintenancePreview(
  initialWork: MaintenanceWork
) {
  if (!canUsePreview()) return;

  const store = readStore();

  const current = getMaintenancePreview(
    initialWork.id
  );

  writeStore({
    ...store,
    [initialWork.id]: {
      role: current?.role ?? "NVQLTS",
      work: {
        ...initialWork,
      },
      results: [],
    },
  });
}

export function validateMaintenanceResult(
  work: MaintenancePreviewWork,
  input: MaintenanceResultInput
): string | null {
  if (
    work.status !== "IN_PROGRESS" ||
    !work.assignedTo
  ) {
    return "Công việc không đủ điều kiện ghi nhận kết quả.";
  }

  if (
    work.blockedReason ||
    work.repairHandoffPending
  ) {
    return "Công việc đang bị chặn.";
  }

  if (!work.asset?.id) {
    return "Chưa xác định được tài sản bảo trì.";
  }

  const performedAt = Date.parse(
    input.performedAt
  );

  const startedAt = Date.parse(
    work.startedAt ?? ""
  );

  if (
    !Number.isFinite(performedAt) ||
    !Number.isFinite(startedAt)
  ) {
    return "Thời điểm thực hiện không hợp lệ.";
  }

  if (performedAt < startedAt) {
    return "Thời điểm thực hiện không được trước thời điểm bắt đầu công việc.";
  }

  if (performedAt > Date.now()) {
    return "Thời điểm thực hiện không được nằm trong tương lai.";
  }

  if (!input.content.trim()) {
    return "Vui lòng nhập nội dung đã thực hiện.";
  }

  if (
    !Object.prototype.hasOwnProperty.call(
      outcomeLabels,
      input.outcome
    )
  ) {
    return "Vui lòng chọn kết quả bảo trì.";
  }

  if (
    !Object.prototype.hasOwnProperty.call(
      conditionLabels,
      input.conditionAfter
    )
  ) {
    return "Vui lòng chọn tình trạng kỹ thuật sau bảo trì.";
  }

  const checklist = work.checklist ?? [];

  const itemKeys = new Set(
    input.items.map((item) => item.key)
  );

  if (
    itemKeys.size !== input.items.length ||
    input.items.length !== checklist.length
  ) {
    return "Danh sách kết quả hạng mục không hợp lệ.";
  }

  for (const checklistItem of checklist) {
    const resultItem = input.items.find(
      (item) => item.key === checklistItem.id
    );

    if (!resultItem) {
      return `Chưa ghi nhận hạng mục: ${checklistItem.name}.`;
    }

    if (checklistItem.measurementRequired) {
      const measurement =
        resultItem.measurement;

      if (
        !measurement ||
        !Number.isFinite(
          measurement.value
        ) ||
        !measurement.unit.trim()
      ) {
        return `Vui lòng nhập chỉ số đo và đơn vị cho hạng mục: ${checklistItem.name}.`;
      }
    }

    if (
      input.outcome === "PASSED" &&
      checklistItem.required &&
      !resultItem.completed
    ) {
      return `Hạng mục bắt buộc chưa hoàn tất: ${checklistItem.name}.`;
    }
  }

  if (input.outcome === "PASSED") {
    if (!checklist.length) {
      return "Công việc chưa có danh sách hạng mục để xác nhận hoàn thành.";
    }

    if (input.outstanding.trim()) {
      return "Không thể xác nhận Đạt yêu cầu khi còn nội dung tồn tại.";
    }
  } else if (!input.outstanding.trim()) {
    return "Vui lòng mô tả nội dung cần bổ sung hoặc hư hỏng phát hiện.";
  }

  return null;
}

export function saveMaintenancePreviewResult(
  workId: string,
  input: MaintenanceResultInput
): {
  success: boolean;
  message: string;
} {
  if (!canUsePreview()) {
    return {
      success: false,
      message: "Chế độ xem trước không khả dụng.",
    };
  }

  const entry = getMaintenancePreview(
    workId
  );

  if (
    !entry ||
    entry.role !== "NVKT_ASSIGNED"
  ) {
    return {
      success: false,
      message:
        "Chỉ NVKT được phân công mới được ghi nhận kết quả.",
    };
  }

  const work = entry.work;

  const validationError =
    validateMaintenanceResult(
      work,
      input
    );

  if (validationError) {
    return {
      success: false,
      message: validationError,
    };
  }

  if (!work.assignedTo) {
    return {
      success: false,
      message: "Chưa xác định người thực hiện.",
    };
  }

  const createdAt = new Date().toISOString();

  const result: MaintenancePreviewResult = {
    ...input,
    id: crypto.randomUUID(),
    workId: work.id,
    performedBy: work.assignedTo,
    performerName:
      work.assignee ?? "NVKT minh họa",
    createdAt,
  };

  let nextWork: MaintenancePreviewWork = {
    ...work,
    resultSummary:
      outcomeLabels[input.outcome],
  };

  if (input.outcome === "PASSED") {
    nextWork = {
      ...nextWork,
      status: "COMPLETED",
      completedAt: createdAt,
      dueStatus:
        work.kind === "PERIODIC" &&
        work.periodId
          ? "COMPLETED"
          : work.dueStatus,
    };
  }

  if (
    input.outcome === "REPAIR_REQUIRED"
  ) {
    // Chờ FR-07 xác nhận xử lý, không giả lập phiếu sửa chữa thật.
    nextWork = {
      ...nextWork,
      repairHandoffPending: true,
    };
  }

  writeStore({
    ...readStore(),
    [workId]: {
      ...entry,
      work: nextWork,
      results: [
        ...entry.results,
        result,
      ],
    },
  });

  return {
    success: true,
    message:
      "Đã ghi nhận kết quả trong bản xem trước. Chưa lưu vào hệ thống.",
  };
}