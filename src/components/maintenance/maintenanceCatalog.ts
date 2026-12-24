import {
  maintenanceDemoWorks,
  type MaintenanceAsset,
  type MaintenanceWork,
  type MaintenanceChecklistItem,
  type MaintenanceIntervalUnit,
  type MaintenanceDueStatus,
} from "./demoData";

import {
  maintenancePreviewEnabled,
  getMaintenancePreview,
  subscribeMaintenancePreview,
  updateMaintenancePreviewWork,
} from "./previewStore";

export type PlanStatus = "ACTIVE" | "PAUSED" | "ENDED";

export type PlanInput = {
  assetId: string;
  name: string;
  intervalValue: number;
  intervalUnit: MaintenanceIntervalUnit;
  anchorDate: string;
  checklist: MaintenanceChecklistItem[];
};

export type PlanRevision = {
  id: string;
  action: "CREATE" | "UPDATE" | "PAUSE" | "RESUME" | "END";
  at: string;
  actor: string;
  reason: string;
  before: (PlanInput & { status: PlanStatus }) | null;
  after: PlanInput & { status: PlanStatus };
};

export type MaintenancePlan = PlanInput & {
  id: string;
  planCode: string;
  status: PlanStatus;
  revisionNo: number;
  createdAt: string;
  createdBy: string;
  endedAt: string | null;
  pausedAt: string | null;
  effectiveAfter: string | null;
  history: PlanRevision[];
};

export type InspectionFinding =
  | "MAINTENANCE_NEEDED"
  | "REPAIR_NEEDED"
  | "NO_ACTION";

export type InspectionInput = {
  assetId: string;
  observedAt: string;
  observation: string;
  finding: InspectionFinding;
};

export type Inspection = InspectionInput & {
  id: string;
  createdAt: string;
  createdBy: string;
};

export type ConditionWorkInput = {
  inspection: InspectionInput;
  dueDate: string;
  checklist: MaintenanceChecklistItem[];
};

type Catalog = {
  plans: MaintenancePlan[];
  works: MaintenanceWork[];
  inspections: Inspection[];
};

const STORAGE_KEY = "ips-fr06-catalog-v1";

const EMPTY_CATALOG: Catalog = {
  plans: [],
  works: [],
  inspections: [],
};

const EMPTY_WORKS: MaintenanceWork[] = [];

const listeners = new Set<() => void>();

let cachedRaw: string | null | undefined;

let cachedCatalog: Catalog | undefined;

let cachedWorksCatalog: Catalog | undefined;

let cachedBaseWorks: MaintenanceWork[] = [];

let cachedCurrentWorks: MaintenanceWork[] = [];
let cachedRawWorks: MaintenanceWork[] = [];
let cachedWorksDate = "";

export const planStatusLabels: Record<PlanStatus, string> = {
  ACTIVE: "Đang áp dụng",
  PAUSED: "Tạm dừng",
  ENDED: "Đã kết thúc",
};

export const planStatusStyles: Record<PlanStatus, string> = {
  ACTIVE: "bg-emerald-50 text-emerald-700",
  PAUSED: "bg-amber-50 text-amber-700",
  ENDED: "bg-slate-100 text-slate-600",
};

export const revisionLabels: Record<
  PlanRevision["action"],
  string
> = {
  CREATE: "Tạo kế hoạch",
  UPDATE: "Chỉnh sửa kế hoạch",
  PAUSE: "Tạm dừng kế hoạch",
  RESUME: "Tiếp tục kế hoạch",
  END: "Kết thúc kế hoạch",
};

export function maintenanceToday() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export function newMaintenanceId(prefix: string) {
  return `${prefix}-${crypto.randomUUID()}`;
}

function assertPreview() {
  if (
    !maintenancePreviewEnabled ||
    typeof window === "undefined"
  ) {
    throw new Error("Chưa kết nối API bảo trì.");
  }
}

function parseDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error("Ngày không hợp lệ.");
  }

  const date = new Date(`${value}T00:00:00Z`);

  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    throw new Error("Ngày không hợp lệ.");
  }

  return date;
}

function dateOnly(date: Date) {
  if (Number.isNaN(date.getTime())) {
    throw new Error("Ngày bảo trì vượt phạm vi hợp lệ.");
  }

  const value = date.toISOString().slice(0, 10);

  parseDate(value);

  return value;
}

export function calculateDueDate(
  anchorDate: string,
  intervalValue: number,
  intervalUnit: MaintenanceIntervalUnit,
  sequence = 1
) {
  const date = parseDate(anchorDate);

  const amount = intervalValue * sequence;

  if (!Number.isSafeInteger(amount)) {
    throw new Error("Chu kỳ không hợp lệ.");
  }

  if (intervalUnit === "DAY") {
    date.setUTCDate(date.getUTCDate() + amount);
  } else if (intervalUnit === "WEEK") {
    date.setUTCDate(date.getUTCDate() + amount * 7);
  } else {
    const originalDay = date.getUTCDate();

    date.setUTCDate(1);

    date.setUTCMonth(
      date.getUTCMonth() +
        amount * (intervalUnit === "YEAR" ? 12 : 1)
    );

    const lastDay = new Date(
      Date.UTC(
        date.getUTCFullYear(),
        date.getUTCMonth() + 1,
        0
      )
    ).getUTCDate();

    date.setUTCDate(Math.min(originalDay, lastDay));
  }

  return dateOnly(date);
}

function nextDateAfter(plan: PlanInput, after: string) {
  parseDate(after);

  let low = 1;
  let high = 1;

  const calculate = (sequence: number) =>
    calculateDueDate(
      plan.anchorDate,
      plan.intervalValue,
      plan.intervalUnit,
      sequence
    );

  while (calculate(high) <= after) {
    high *= 2;
  }

  while (low < high) {
    const middle = Math.floor((low + high) / 2);

    if (calculate(middle) <= after) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }

  return calculate(low);
}

function getYesterday() {
  const date = parseDate(maintenanceToday());

  date.setUTCDate(date.getUTCDate() - 1);

  return dateOnly(date);
}

function getDueStatus(date: string): MaintenanceDueStatus {
  const days =
    (parseDate(date).getTime() -
      parseDate(maintenanceToday()).getTime()) /
    86400000;

  if (days < 0) return "OVERDUE";
  if (days === 0) return "DUE";
  if (days <= 7) return "UPCOMING";

  return "NOT_DUE";
}

const assets = Array.from(
  new Map(
    maintenanceDemoWorks
      .filter((work) => work.asset?.id)
      .map((work) => [
        work.asset!.id!,
        work.asset!,
      ])
  ).values()
);

export const maintenanceCatalogAssets: MaintenanceAsset[] = [
  ...assets,
  {
    id: "preview-asset-008",
    code: "TS-0008",
    name: "Camera giám sát khu vực kho",
    category: "Thiết bị giám sát",
    model: "CAM-08",
    location: "Kho thiết bị",
  },
  {
    id: "preview-asset-009",
    code: "TS-0009",
    name: "Thiết bị mạng nội bộ",
    category: "Thiết bị kỹ thuật",
    model: "NET-09",
    location: "Phòng kỹ thuật",
  },
];

export function findMaintenanceAsset(id: string) {
  return maintenanceCatalogAssets.find(
    (asset) => asset.id === id
  );
}

function asPlanInput(plan: PlanInput): PlanInput {
  return {
    assetId: plan.assetId,
    name: plan.name,
    intervalValue: plan.intervalValue,
    intervalUnit: plan.intervalUnit,
    anchorDate: plan.anchorDate,
    checklist: plan.checklist.map((item) => ({ ...item })),
  };
}

function planSnapshot(plan: MaintenancePlan) {
  return {
    ...asPlanInput(plan),
    status: plan.status,
  };
}

function seedCatalog(): Catalog {
  const records = maintenanceDemoWorks.filter(
    (work) =>
      work.kind === "PERIODIC" &&
      work.planCode &&
      work.asset?.id
  );

  const unique = Array.from(
    new Map(
      records.map((work) => [work.planCode!, work])
    ).values()
  );

  return {
    works: maintenanceDemoWorks,
    inspections: [],
    plans: unique.map((work) => {
      const intervalValue =
        work.intervalValue || work.intervalMonths || 1;

      const intervalUnit = work.intervalUnit || "MONTH";

      const plan: MaintenancePlan = {
        id: `plan-${work.id}`,
        planCode: work.planCode!,
        assetId: work.asset!.id!,
        name: `Bảo trì ${work.asset!.name.toLowerCase()}`,
        intervalValue,
        intervalUnit,
        anchorDate: calculateDueDate(
          work.dueDate,
          intervalValue,
          intervalUnit,
          -1
        ),
        checklist: work.checklist || [],
        status: "ACTIVE",
        revisionNo: 1,
        createdAt: work.createdAt || work.dueDate,
        createdBy: "Nhân viên kỹ thuật",
        endedAt: null,
        pausedAt: null,
        effectiveAfter: null,
        history: [],
      };

      return plan;
    }),
  };
}

export function getServerMaintenanceCatalog() {
  return EMPTY_CATALOG;
}

export function getMaintenanceCatalog(): Catalog {
  if (
    !maintenancePreviewEnabled ||
    typeof window === "undefined"
  ) {
    return EMPTY_CATALOG;
  }

  const raw = window.sessionStorage.getItem(STORAGE_KEY);

  if (cachedCatalog && cachedRaw === raw) {
    return cachedCatalog;
  }

  cachedRaw = raw;

  try {
    cachedCatalog = raw
      ? (JSON.parse(raw) as Catalog)
      : seedCatalog();
  } catch {
    cachedCatalog = seedCatalog();
  }

  return cachedCatalog;
}

function commit(catalog: Catalog) {
  assertPreview();

  const raw = JSON.stringify(catalog);

  window.sessionStorage.setItem(STORAGE_KEY, raw);

  cachedRaw = raw;
  cachedCatalog = catalog;

  listeners.forEach((listener) => listener());
}

export function subscribeMaintenanceCatalog(
  listener: () => void
) {
  listeners.add(listener);

  const unsubscribePreview =
    subscribeMaintenancePreview(listener);

  return () => {
    listeners.delete(listener);
    unsubscribePreview();
  };
}

export function getMaintenanceBaseWorks() {
  return getMaintenanceCatalog().works;
}

export function getServerMaintenanceWorks() {
  return EMPTY_WORKS;
}

export function getMaintenanceAllWorks() {
  const catalog = getMaintenanceCatalog();
  const today = maintenanceToday();
  const works = catalog.works.map(
    (work) => getMaintenancePreview(work.id)?.work ?? work
  );
  if (cachedWorksCatalog === catalog &&
      cachedBaseWorks === catalog.works && cachedWorksDate === today &&
      works.length === cachedRawWorks.length &&
      works.every((work, index) => work === cachedRawWorks[index])) {
    return cachedCurrentWorks;
  }
  const completedPeriods = new Set(works.filter(work =>
    work.kind === "PERIODIC" && work.periodId &&
    (work.status === "COMPLETED" || work.dueStatus === "COMPLETED")
  ).map(work => work.periodId));
  cachedCurrentWorks = works.map(work => {
    if (work.kind !== "PERIODIC" || !work.periodId) return work;
    if (completedPeriods.has(work.periodId)) {
      return work.dueStatus === "COMPLETED" && !work.replacementAllowed
        ? work : { ...work, dueStatus: "COMPLETED" as const, replacementAllowed: false };
    }
    if (work.dueStatus === "NOT_APPLICABLE") return work;
    const dueStatus = getDueStatus(work.dueDate);
    return work.dueStatus === dueStatus ? work : { ...work, dueStatus };
  });
  cachedWorksCatalog = catalog;
  cachedBaseWorks = catalog.works;
  cachedRawWorks = works;
  cachedWorksDate = today;
  return cachedCurrentWorks;
}

export function validateChecklist(
  checklist: MaintenanceChecklistItem[]
) {
  if (
    checklist.length < 1 ||
    checklist.length > 100
  ) {
    throw new Error("Cần có từ 1 đến 100 hạng mục.");
  }

  if (
    checklist.some(
      (item) =>
        !item.name.trim() || item.name.trim().length > 500
    )
  ) {
    throw new Error(
      "Nội dung hạng mục phải có từ 1 đến 500 ký tự."
    );
  }

  if (
    new Set(checklist.map((item) => item.id)).size !==
    checklist.length
  ) {
    throw new Error("Hạng mục bị trùng mã.");
  }
}

function cleanChecklist(
  checklist: MaintenanceChecklistItem[]
) {
  validateChecklist(checklist);

  return checklist.map((item) => ({
    ...item,
    name: item.name.trim(),
    required: Boolean(item.required),
    measurementRequired: Boolean(
      item.measurementRequired
    ),
  }));
}

function validatePlan(input: PlanInput) {
  if (!findMaintenanceAsset(input.assetId)) {
    throw new Error("Vui lòng chọn tài sản hợp lệ.");
  }

  if (
    !input.name.trim() ||
    input.name.trim().length > 200
  ) {
    throw new Error(
      "Tên kế hoạch phải có từ 1 đến 200 ký tự."
    );
  }

  if (
    !Number.isSafeInteger(input.intervalValue) ||
    input.intervalValue < 1
  ) {
    throw new Error("Chu kỳ phải là số nguyên dương.");
  }

  if (
    !["DAY", "WEEK", "MONTH", "YEAR"].includes(
      input.intervalUnit
    )
  ) {
    throw new Error("Đơn vị chu kỳ không hợp lệ.");
  }

  calculateDueDate(
    input.anchorDate,
    input.intervalValue,
    input.intervalUnit
  );

  validateChecklist(input.checklist);
}

function nextCode(
  prefix: string,
  codes: string[]
) {
  const max = codes.reduce((current, code) => {
    const match = code.match(/(\d+)$/);

    return match
      ? Math.max(current, Number(match[1]))
      : current;
  }, 0);

  return `${prefix}-${String(max + 1).padStart(4, "0")}`;
}

export function getPlanWorks(plan: MaintenancePlan) {
  return getMaintenanceAllWorks().filter(
    (work) => work.planCode === plan.planCode
  );
}

export function getPlanNextDue(
  plan: MaintenancePlan,
  works: MaintenanceWork[] = getPlanWorks(plan)
) {
  if (plan.status !== "ACTIVE") return null;
  const planWorks = works.filter(work => work.kind === "PERIODIC" && work.planCode === plan.planCode);
  const completedPeriods = new Set(planWorks.filter(work => work.periodId &&
    (work.status === "COMPLETED" || work.dueStatus === "COMPLETED")
  ).map(work => work.periodId));
  const closedDates = new Set(planWorks.filter(work =>
    completedPeriods.has(work.periodId) || work.status === "COMPLETED" ||
    work.dueStatus === "COMPLETED" || work.dueStatus === "NOT_APPLICABLE"
  ).map(work => work.dueDate));
  const openDates = planWorks.filter(work =>
    !completedPeriods.has(work.periodId) && work.status !== "COMPLETED" &&
    work.dueStatus !== "COMPLETED" && work.dueStatus !== "NOT_APPLICABLE"
  ).map(work => work.dueDate).sort();
  const yesterday = getYesterday();
  const after = plan.effectiveAfter && plan.effectiveAfter > yesterday ? plan.effectiveAfter : yesterday;
  let next = nextDateAfter(plan, after);
  while (closedDates.has(next)) next = nextDateAfter(plan, next);
  return openDates[0] && openDates[0] < next ? openDates[0] : next;
}

function appendUpcomingWork(
  catalog: Catalog,
  plan: MaintenancePlan
): Catalog {
  if (plan.status !== "ACTIVE") return catalog;

  const after =
    plan.effectiveAfter &&
    plan.effectiveAfter > getYesterday()
      ? plan.effectiveAfter
      : getYesterday();

  const dueDate = nextDateAfter(plan, after);

  const dueStatus = getDueStatus(dueDate);

  if (
    dueStatus !== "UPCOMING" &&
    dueStatus !== "DUE"
  ) {
    return catalog;
  }

  if (
    catalog.works.some(
      (work) =>
        work.planCode === plan.planCode &&
        work.dueDate === dueDate
    )
  ) {
    return catalog;
  }

  const work: MaintenanceWork = {
    id: newMaintenanceId("work"),
    code: nextCode(
      "BT",
      catalog.works.map((item) => item.code)
    ),
    asset: findMaintenanceAsset(plan.assetId),
    planCode: plan.planCode,
    kind: "PERIODIC",
    periodId: newMaintenanceId("period"),
    inspectionId: null,
    status: "UNASSIGNED",
    dueStatus,
    dueDate,
    scheduledDate: dueDate,
    createdAt: new Date().toISOString(),
    description: plan.name,
    intervalValue: plan.intervalValue,
    intervalUnit: plan.intervalUnit,
    intervalMonths:
      plan.intervalUnit === "MONTH"
        ? plan.intervalValue
        : null,
    assignee: null,
    assignedTo: null,
    blockedReason:
      getMaintenanceAllWorks().some(
        (item) =>
          item.asset?.id === plan.assetId &&
          item.blockedReason === "REPAIR_OPEN"
      )
        ? "REPAIR_OPEN"
        : null,
    checklist: cleanChecklist(plan.checklist),
  };

  return {
    ...catalog,
    works: [work, ...catalog.works],
  };
}

export function createMaintenancePlan(
  input: PlanInput,
  actor: string
) {
  assertPreview();

  validatePlan(input);

  const catalog = getMaintenanceCatalog();

  if (
    catalog.plans.some(
      (plan) =>
        plan.assetId === input.assetId &&
        plan.status !== "ENDED"
    )
  ) {
    throw new Error(
      "Tài sản đã có kế hoạch bảo trì chưa kết thúc."
    );
  }

  const now = new Date().toISOString();

  const plan: MaintenancePlan = {
    ...asPlanInput(input),
    name: input.name.trim(),
    checklist: cleanChecklist(input.checklist),
    id: newMaintenanceId("plan"),
    planCode: nextCode(
      "KH-BT",
      catalog.plans.map((item) => item.planCode)
    ),
    status: "ACTIVE",
    revisionNo: 1,
    createdAt: now,
    createdBy: actor,
    endedAt: null,
    pausedAt: null,
    effectiveAfter: null,
    history: [],
  };

  plan.history = [
    {
      id: newMaintenanceId("revision"),
      action: "CREATE",
      at: now,
      actor,
      reason: "Thiết lập kế hoạch bảo trì.",
      before: null,
      after: planSnapshot(plan),
    },
  ];

  commit(
    appendUpcomingWork(
      {
        ...catalog,
        plans: [plan, ...catalog.plans],
      },
      plan
    )
  );

  return plan;
}

function getCurrentPlan(
  id: string,
  expectedRevisionNo: number
) {
  const plan = getMaintenanceCatalog().plans.find(
    (item) => item.id === id
  );

  if (!plan) {
    throw new Error("Không tìm thấy kế hoạch.");
  }

  if (plan.revisionNo !== expectedRevisionNo) {
    throw new Error(
      "Kế hoạch đã thay đổi. Vui lòng tải lại trang."
    );
  }

  return plan;
}

function applyWorkChanges(
  catalog: Catalog,
  changes: Map<string, MaintenanceWork>
): Catalog {
  changes.forEach((work) => {
    const base = catalog.works.find(
      (item) => item.id === work.id
    );

    if (base && getMaintenancePreview(base.id)) {
      updateMaintenancePreviewWork(
        base,
        (previous) => ({
          ...previous,
          ...work,
        })
      );
    }
  });

  return {
    ...catalog,
    works: catalog.works.map(
      (work) => changes.get(work.id) ?? work
    ),
  };
}

export function updateMaintenancePlan(
  id: string,
  input: PlanInput,
  reason: string,
  actor: string,
  expectedRevisionNo: number
) {
  assertPreview();

  validatePlan(input);

  if (!reason.trim()) {
    throw new Error("Vui lòng nhập lý do điều chỉnh.");
  }

  const previous = getCurrentPlan(id, expectedRevisionNo);

  if (previous.status === "ENDED") {
    throw new Error("Kế hoạch đã kết thúc.");
  }

  if (input.assetId !== previous.assetId) {
    throw new Error(
      "Không được thay đổi tài sản của kế hoạch."
    );
  }

  const scheduleChanged =
    previous.anchorDate !== input.anchorDate ||
    previous.intervalValue !== input.intervalValue ||
    previous.intervalUnit !== input.intervalUnit ||
    JSON.stringify(previous.checklist) !==
      JSON.stringify(cleanChecklist(input.checklist));

  const works = getPlanWorks(previous);

  const today = maintenanceToday();

  const futureWorks = works.filter(
    (work) =>
      work.dueDate > today &&
      (work.status === "UNASSIGNED" ||
        work.status === "ASSIGNED") &&
      work.dueStatus !== "NOT_APPLICABLE"
  );

  const historical = works.filter(
    (work) => !futureWorks.some(
      (item) => item.id === work.id
    )
  );

  const boundary = historical
    .map((work) => work.dueDate)
    .filter((date) => date > today)
    .sort()
    .at(-1) || today;

  const next: MaintenancePlan = {
    ...previous,
    ...asPlanInput(input),
    name: input.name.trim(),
    checklist: cleanChecklist(input.checklist),
    effectiveAfter: scheduleChanged
      ? boundary
      : previous.effectiveAfter,
    revisionNo: previous.revisionNo + 1,
  };

  const changes = new Map<string, MaintenanceWork>();

  if (scheduleChanged) {
    if (
      futureWorks.length > 1 ||
      historical.some(
        (work) =>
          work.dueDate > today &&
          work.status === "CANCELLED" &&
          work.replacementAllowed
      )
    ) {
      throw new Error(
        "Cần xử lý các kỳ tương lai hiện có trước khi điều chỉnh."
      );
    }

    if (futureWorks.length === 1) {
      const work = futureWorks[0];

      const dueDate = nextDateAfter(next, boundary);

      changes.set(work.id, {
        ...work,
        description: next.name,
        dueDate,
        scheduledDate: dueDate,
        dueStatus: getDueStatus(dueDate),
        intervalValue: next.intervalValue,
        intervalUnit: next.intervalUnit,
        intervalMonths:
          next.intervalUnit === "MONTH"
            ? next.intervalValue
            : null,
        checklist: cleanChecklist(next.checklist),
      });
    }
  }

  next.history = [
    {
      id: newMaintenanceId("revision"),
      action: "UPDATE",
      at: new Date().toISOString(),
      actor,
      reason: reason.trim(),
      before: planSnapshot(previous),
      after: planSnapshot(next),
    },
    ...previous.history,
  ];

  const catalog = applyWorkChanges(
    getMaintenanceCatalog(),
    changes
  );

  commit(
    appendUpcomingWork(
      {
        ...catalog,
        plans: catalog.plans.map(
          (item) => item.id === id ? next : item
        ),
      },
      next
    )
  );

  return next;
}

export function changeMaintenancePlanStatus(
  id: string,
  action: "PAUSE" | "RESUME" | "END",
  reason: string,
  actor: string,
  expectedRevisionNo: number
) {
  assertPreview();

  if (!reason.trim()) {
    throw new Error("Vui lòng nhập lý do.");
  }

  const previous = getCurrentPlan(id, expectedRevisionNo);

  const allowed =
    (action === "PAUSE" &&
      previous.status === "ACTIVE") ||
    (action === "RESUME" &&
      previous.status === "PAUSED") ||
    (action === "END" &&
      previous.status !== "ENDED");

  if (!allowed) {
    throw new Error(
      "Trạng thái kế hoạch không hợp lệ."
    );
  }

  const works = getPlanWorks(previous);

  if (
    action !== "RESUME" &&
    works.some((work) => work.status === "IN_PROGRESS")
  ) {
    throw new Error(
      "Cần xử lý công việc đang thực hiện trước khi tạm dừng hoặc kết thúc kế hoạch."
    );
  }

  const now = new Date().toISOString();

  const next: MaintenancePlan = {
    ...previous,
    status:
      action === "PAUSE"
        ? "PAUSED"
        : action === "RESUME"
          ? "ACTIVE"
          : "ENDED",
    revisionNo: previous.revisionNo + 1,
    pausedAt:
      action === "PAUSE"
        ? now
        : action === "RESUME"
          ? null
          : previous.pausedAt,
    endedAt:
      action === "END"
        ? now
        : previous.endedAt,
    effectiveAfter:
      action === "RESUME"
        ? maintenanceToday()
        : previous.effectiveAfter,
  };

  next.history = [
    {
      id: newMaintenanceId("revision"),
      action,
      at: now,
      actor,
      reason: reason.trim(),
      before: planSnapshot(previous),
      after: planSnapshot(next),
    },
    ...previous.history,
  ];

  const completedPeriods = new Set(
    works
      .filter((work) => work.status === "COMPLETED")
      .map((work) => work.periodId)
  );

  const changes = new Map<string, MaintenanceWork>();

  if (action !== "RESUME") {
    works.forEach((work) => {
      if (
        work.status === "UNASSIGNED" ||
        work.status === "ASSIGNED" ||
        (
          work.status === "CANCELLED" &&
          !completedPeriods.has(work.periodId)
        )
      ) {
        changes.set(work.id, {
          ...work,
          status: "CANCELLED",
          dueStatus: "NOT_APPLICABLE",
          replacementAllowed: false,
          cancelledAt: work.cancelledAt || now,
          cancellationReason:
            work.cancellationReason ||
            `${action === "PAUSE"
              ? "Kế hoạch tạm dừng"
              : "Kế hoạch kết thúc"}: ${reason.trim()}`,
        });
      }
    });
  }

  const catalog = applyWorkChanges(
    getMaintenanceCatalog(),
    changes
  );

  const updated = {
    ...catalog,
    plans: catalog.plans.map(
      (plan) => plan.id === id ? next : plan
    ),
  };

  commit(
    action === "RESUME"
      ? appendUpcomingWork(updated, next)
      : updated
  );

  return next;
}

function buildInspection(
  input: InspectionInput,
  actor: string
): Inspection {
  if (!findMaintenanceAsset(input.assetId)) {
    throw new Error("Vui lòng chọn tài sản.");
  }

  if (!input.observation.trim()) {
    throw new Error("Vui lòng nhập nội dung kiểm tra.");
  }

  const observed = new Date(input.observedAt);

  if (
    Number.isNaN(observed.getTime()) ||
    observed.getTime() > Date.now()
  ) {
    throw new Error(
      "Thời điểm kiểm tra không hợp lệ hoặc nằm trong tương lai."
    );
  }

  return {
    ...input,
    observation: input.observation.trim(),
    observedAt: observed.toISOString(),
    id: newMaintenanceId("inspection"),
    createdAt: new Date().toISOString(),
    createdBy: actor,
  };
}

export function recordMaintenanceInspection(
  input: InspectionInput,
  actor: string
) {
  assertPreview();

  if (input.finding === "MAINTENANCE_NEEDED") {
    throw new Error(
      "Vui lòng tạo công việc bảo trì từ kết quả kiểm tra."
    );
  }

  const inspection = buildInspection(input, actor);

  const catalog = getMaintenanceCatalog();

  commit({
    ...catalog,
    inspections: [inspection, ...catalog.inspections],
  });

  return inspection;
}

export function createConditionWork(
  input: ConditionWorkInput,
  actor: string
) {
  assertPreview();

  if (
    input.inspection.finding !== "MAINTENANCE_NEEDED"
  ) {
    throw new Error(
      "Chỉ tạo công việc khi kết quả kiểm tra xác định cần bảo trì."
    );
  }

  parseDate(input.dueDate);

  if (input.dueDate < maintenanceToday()) {
    throw new Error(
      "Hạn hoàn thành không được trước ngày hiện tại."
    );
  }

  const checklist = cleanChecklist(input.checklist);

  const inspection = buildInspection(
    input.inspection,
    actor
  );

  const catalog = getMaintenanceCatalog();

  const work: MaintenanceWork = {
    id: newMaintenanceId("work"),
    code: nextCode(
      "BT",
      catalog.works.map((item) => item.code)
    ),
    description: inspection.observation,
    asset: findMaintenanceAsset(inspection.assetId),
    kind: "CONDITION",
    status: "UNASSIGNED",
    assignee: null,
    assignedTo: null,
    periodId: null,
    inspectionId: inspection.id,
    planCode: null,
    dueDate: input.dueDate,
    scheduledDate: input.dueDate,
    dueStatus: null,
    createdAt: new Date().toISOString(),
    blockedReason:
      getMaintenanceAllWorks().some(
        (item) =>
          item.asset?.id === inspection.assetId &&
          item.blockedReason === "REPAIR_OPEN"
      )
        ? "REPAIR_OPEN"
        : null,
    checklist,
    replacementAllowed: false,
  };

  commit({
    ...catalog,
    works: [work, ...catalog.works],
    inspections: [inspection, ...catalog.inspections],
  });

  return work;
}

export function canReplaceMaintenanceWork(
  work: MaintenanceWork
) {
  const plan = getMaintenanceCatalog().plans.find(
    (item) => item.planCode === work.planCode
  );

  return (
    maintenancePreviewEnabled &&
    work.kind === "PERIODIC" &&
    work.status === "CANCELLED" &&
    work.replacementAllowed === true &&
    Boolean(work.periodId) &&
    plan?.status === "ACTIVE" &&
    work.dueStatus !== "NOT_APPLICABLE" &&
    work.dueStatus !== "COMPLETED" &&
    !getMaintenanceAllWorks().some(
      (item) =>
        item.periodId === work.periodId &&
        item.status !== "CANCELLED"
    )
  );
}

export function replaceMaintenanceWork(
  workId: string,
  reason: string
) {
  assertPreview();

  if (!reason.trim()) {
    throw new Error("Vui lòng nhập lý do thay thế.");
  }

  const original = getMaintenanceAllWorks().find(
    (work) => work.id === workId
  );

  if (
    !original ||
    !canReplaceMaintenanceWork(original)
  ) {
    throw new Error(
      "Kỳ bảo trì không đủ điều kiện tạo công việc thay thế."
    );
  }

  const catalog = getMaintenanceCatalog();

  const work: MaintenanceWork = {
    id: newMaintenanceId("work"),
    code: nextCode(
      "BT",
      catalog.works.map((item) => item.code)
    ),
    asset: original.asset,
    description: original.description,
    kind: "PERIODIC",
    periodId: original.periodId,
    inspectionId: null,
    planCode: original.planCode,
    status: "UNASSIGNED",
    dueDate: original.dueDate,
    dueStatus: getDueStatus(original.dueDate),
    scheduledDate: original.scheduledDate,
    intervalMonths: original.intervalMonths,
    intervalValue: original.intervalValue,
    intervalUnit: original.intervalUnit,
    createdAt: new Date().toISOString(),
    checklist: (original.checklist || []).map(
      (item) => ({ ...item })
    ),
    assignee: null,
    assignedTo: null,
    blockedReason: original.blockedReason,
    note: `Thay thế công việc ${original.code}. Lý do: ${reason.trim()}`,
    replacementAllowed: false,
  };

  const changes = new Map<string, MaintenanceWork>();

  getMaintenanceAllWorks()
    .filter(
      (item) =>
        item.periodId === original.periodId &&
        item.status === "CANCELLED"
    )
    .forEach((item) => {
      changes.set(item.id, {
        ...item,
        replacementAllowed: false,
      });
    });

  const updated = applyWorkChanges(catalog, changes);

  commit({
    ...updated,
    works: [work, ...updated.works],
  });

  return work;
}