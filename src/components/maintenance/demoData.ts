/** Dữ liệu mẫu FR-06 tại ngày 24/12/2026. */

export type MaintenanceStatus =
  | "UNASSIGNED"
  | "ASSIGNED"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "CANCELLED";

export type MaintenanceKind = "PERIODIC" | "CONDITION";

export type MaintenanceDueStatus =
  | "NOT_DUE"
  | "UPCOMING"
  | "DUE"
  | "OVERDUE"
  | "COMPLETED"
  | "NOT_APPLICABLE";

export type MaintenanceIntervalUnit =
  | "DAY"
  | "WEEK"
  | "MONTH"
  | "YEAR";

export type MaintenanceBlockedReason =
  | "REPAIR_OPEN"
  | "REPAIR_RECHECK_REQUIRED";

export type MaintenanceAsset = {
  id?: string;
  code: string;
  name: string;
  category: string;
  model: string;
  location: string;
};

export type MaintenanceChecklistItem = {
  id: string;
  name: string;
  required: boolean;
  measurementRequired?: boolean;
};

export type MaintenanceWork = {
  id: string;
  code: string;
  description: string;
  dueDate: string;
  assignee: string | null;
  assignedTo: string | null;
  status: MaintenanceStatus;
  kind: MaintenanceKind;

  periodId: string | null;
  inspectionId: string | null;
  dueStatus: MaintenanceDueStatus | null;
  blockedReason: MaintenanceBlockedReason | null;
  replacementAllowed?: boolean;

  asset?: MaintenanceAsset;
  planCode?: string | null;
  intervalMonths?: number | null;
  intervalValue?: number | null;
  intervalUnit?: MaintenanceIntervalUnit | null;

  createdAt?: string;
  scheduledDate?: string;
  startedAt?: string | null;
  note?: string;
  checklist?: MaintenanceChecklistItem[];
  resultSummary?: string | null;
  completedAt?: string | null;
  cancellationReason?: string | null;
  cancelledAt?: string | null;
};

export const statusLabels: Record<MaintenanceStatus, string> = {
  UNASSIGNED: "Chưa phân công",
  ASSIGNED: "Đã phân công",
  IN_PROGRESS: "Đang thực hiện",
  COMPLETED: "Hoàn thành",
  CANCELLED: "Đã hủy",
};

export const statusStyles: Record<MaintenanceStatus, string> = {
  UNASSIGNED: "bg-slate-100 text-slate-700",
  ASSIGNED: "bg-blue-50 text-blue-700",
  IN_PROGRESS: "bg-indigo-50 text-indigo-700",
  COMPLETED: "bg-emerald-50 text-emerald-700",
  CANCELLED: "bg-slate-100 text-slate-500",
};

export const dueStatusLabels: Record<
  MaintenanceDueStatus,
  string
> = {
  NOT_DUE: "Chưa đến hạn",
  UPCOMING: "Sắp đến hạn",
  DUE: "Đến hạn",
  OVERDUE: "Quá hạn",
  COMPLETED: "Hoàn thành kỳ",
  NOT_APPLICABLE: "Không áp dụng",
};

export const dueStatusStyles: Record<
  MaintenanceDueStatus,
  string
> = {
  NOT_DUE: "bg-slate-100 text-slate-600",
  UPCOMING: "bg-amber-50 text-amber-700",
  DUE: "bg-orange-50 text-orange-700",
  OVERDUE: "bg-rose-50 text-rose-700",
  COMPLETED: "bg-emerald-50 text-emerald-700",
  NOT_APPLICABLE: "bg-slate-100 text-slate-500",
};

export const kindLabels: Record<MaintenanceKind, string> = {
  PERIODIC: "Bảo trì định kỳ",
  CONDITION: "Bảo trì phát sinh",
};

export const intervalUnitLabels: Record<
  MaintenanceIntervalUnit,
  string
> = {
  DAY: "ngày",
  WEEK: "tuần",
  MONTH: "tháng",
  YEAR: "năm",
};

// Vai trò mẫu dùng để test UI, không cấp quyền thật.
export type MaintenancePreviewRole =
  | "SESSION"
  | "NVKT_ASSIGNED"
  | "NVKT_OTHER"
  | "NVQLTS"
  | "READ_ONLY";

export const previewRoleOptions: {
  value: MaintenancePreviewRole;
  label: string;
}[] = [
  {
    value: "SESSION",
    label: "Theo quyền tài khoản hiện tại",
  },
  {
    value: "NVKT_ASSIGNED",
    label: "NVKT được giao - minh họa",
  },
  {
    value: "NVKT_OTHER",
    label: "NVKT không được giao - minh họa",
  },
  {
    value: "NVQLTS",
    label: "NVQLTS - minh họa",
  },
  {
    value: "READ_ONLY",
    label: "Chỉ xem - minh họa",
  },
];

export function formatMaintenanceDate(value?: string | null) {
  if (!value) return "—";

  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split("-");
    return `${day}/${month}/${year}`;
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

const demoChecklist: MaintenanceChecklistItem[] = [
  {
    id: "item-01",
    name: "Kiểm tra tình trạng bên ngoài thiết bị",
    required: true,
    measurementRequired: false,
  },
  {
    id: "item-02",
    name: "Vệ sinh và kiểm tra các bộ phận",
    required: true,
    measurementRequired: false,
  },
  {
    id: "item-03",
    name: "Kiểm tra hoạt động sau bảo trì",
    required: true,
    measurementRequired: false,
  },
];

export const maintenanceDemoWorks: MaintenanceWork[] = [
  {
    id: "demo-128",
    code: "BT-0128",
    description: "Vệ sinh, kiểm tra định kỳ",
    dueDate: "2026-12-20",
    assignee: null,
    assignedTo: null,
    status: "UNASSIGNED",
    kind: "PERIODIC",
    periodId: "demo-period-001",
    inspectionId: null,
    dueStatus: "OVERDUE",
    blockedReason: null,
    asset: {
      id: "demo-asset-001",
      code: "TS-DEMO-001",
      name: "Thiết bị liên lạc mẫu",
      category: "Thiết bị liên lạc",
      model: "MODEL-DEMO-01",
      location: "Khu vực A",
    },
    planCode: "KH-DEMO-001",
    intervalMonths: 3,
    intervalValue: 3,
    intervalUnit: "MONTH",
    createdAt: "2026-12-13",
    scheduledDate: "2026-12-20",
    note: "Ưu tiên thực hiện đúng lịch bảo trì.",
    checklist: demoChecklist,
  },
  {
    id: "demo-130",
    code: "BT-0130",
    description: "Kiểm tra đầu nối, dây tín hiệu",
    dueDate: "2026-12-21",
    assignee: "Lê Hoàng Nam",
    assignedTo: "demo-tech-01",
    status: "IN_PROGRESS",
    kind: "PERIODIC",
    periodId: "demo-period-002",
    inspectionId: null,
    dueStatus: "OVERDUE",
    blockedReason: null,
    asset: {
      id: "demo-asset-002",
      code: "TS-DEMO-002",
      name: "Thiết bị tín hiệu mẫu",
      category: "Thiết bị kỹ thuật",
      model: "MODEL-DEMO-02",
      location: "Phòng kỹ thuật",
    },
    planCode: "KH-DEMO-002",
    intervalMonths: 6,
    intervalValue: 6,
    intervalUnit: "MONTH",
    createdAt: "2026-12-14",
    scheduledDate: "2026-12-21",
    startedAt: "2026-12-21T01:00:00Z",
    note: "Kiểm tra kỹ các đầu nối và dây tín hiệu.",
    checklist: demoChecklist,
  },
  {
    id: "demo-131",
    code: "BT-0131",
    description: "Kiểm tra định kỳ",
    dueDate: "2026-12-22",
    assignee: null,
    assignedTo: null,
    status: "UNASSIGNED",
    kind: "PERIODIC",
    periodId: "demo-period-003",
    inspectionId: null,
    dueStatus: "OVERDUE",
    blockedReason: null,
    asset: {
      id: "demo-asset-003",
      code: "TS-DEMO-003",
      name: "Thiết bị giám sát mẫu",
      category: "Thiết bị giám sát",
      model: "MODEL-DEMO-03",
      location: "Khu vực B",
    },
    planCode: "KH-DEMO-003",
    intervalMonths: 3,
    intervalValue: 3,
    intervalUnit: "MONTH",
    createdAt: "2026-12-15",
    scheduledDate: "2026-12-22",
    checklist: demoChecklist,
  },
  {
    id: "demo-132",
    code: "BT-0132",
    description: "Vệ sinh, kiểm tra hoạt động",
    dueDate: "2026-12-23",
    assignee: "Nguyễn Đức Anh",
    assignedTo: "demo-tech-02",
    status: "ASSIGNED",
    kind: "PERIODIC",
    periodId: "demo-period-004",
    inspectionId: null,
    dueStatus: "OVERDUE",
    blockedReason: null,
    asset: {
      id: "demo-asset-004",
      code: "TS-DEMO-004",
      name: "Thiết bị kiểm soát mẫu",
      category: "Thiết bị an ninh",
      model: "MODEL-DEMO-04",
      location: "Cổng chính",
    },
    planCode: "KH-DEMO-004",
    intervalMonths: 3,
    intervalValue: 3,
    intervalUnit: "MONTH",
    createdAt: "2026-12-16",
    scheduledDate: "2026-12-23",
    checklist: demoChecklist,
  },
  {
    id: "demo-133",
    code: "BT-0133",
    description: "Kiểm tra tình trạng thiết bị",
    dueDate: "2026-12-24",
    assignee: "Lê Hoàng Nam",
    assignedTo: "demo-tech-01",
    status: "COMPLETED",
    kind: "CONDITION",
    periodId: null,
    inspectionId: "demo-inspection-001",
    dueStatus: null,
    blockedReason: null,
    asset: {
      id: "demo-asset-005",
      code: "TS-DEMO-005",
      name: "Thiết bị kiểm tra mẫu",
      category: "Thiết bị kỹ thuật",
      model: "MODEL-DEMO-05",
      location: "Kho thiết bị",
    },
    planCode: null,
    intervalMonths: null,
    intervalValue: null,
    intervalUnit: null,
    createdAt: "2026-12-20",
    scheduledDate: "2026-12-24",
    startedAt: "2026-12-24T01:00:00Z",
    completedAt: "2026-12-24T03:00:00Z",
    checklist: demoChecklist,
    resultSummary: "Kết quả minh họa: Đạt yêu cầu.",
  },
  {
    id: "demo-134",
    code: "BT-0134",
    description: "Kiểm tra nguồn điện thiết bị",
    dueDate: "2026-12-27",
    assignee: "Nguyễn Đức Anh",
    assignedTo: "demo-tech-02",
    status: "ASSIGNED",
    kind: "PERIODIC",
    periodId: "demo-period-006",
    inspectionId: null,
    dueStatus: "UPCOMING",
    blockedReason: "REPAIR_OPEN",
    asset: {
      id: "demo-asset-006",
      code: "TS-DEMO-006",
      name: "Bộ lưu điện UPS mẫu",
      category: "Thiết bị nguồn",
      model: "MODEL-DEMO-06",
      location: "Phòng kỹ thuật",
    },
    planCode: "KH-DEMO-006",
    intervalMonths: 1,
    intervalValue: 1,
    intervalUnit: "MONTH",
    createdAt: "2026-12-20",
    scheduledDate: "2026-12-27",
    checklist: [
      ...demoChecklist,
      {
        id: "item-04",
        name: "Đo điện áp đầu ra",
        required: true,
        measurementRequired: true,
      },
    ],
  },
  {
    id: "demo-135",
    code: "BT-0135",
    description: "Kiểm tra hệ thống cảnh báo",
    dueDate: "2026-12-28",
    assignee: null,
    assignedTo: null,
    status: "CANCELLED",
    kind: "PERIODIC",
    periodId: "demo-period-007",
    inspectionId: null,
    // Hủy công việc không hủy kỳ bảo trì.
    dueStatus: "UPCOMING",
    blockedReason: null,
    replacementAllowed: true,
    asset: {
      id: "demo-asset-007",
      code: "TS-DEMO-007",
      name: "Thiết bị cảnh báo mẫu",
      category: "Thiết bị an ninh",
      model: "MODEL-DEMO-07",
      location: "Khu vực C",
    },
    planCode: "KH-DEMO-007",
    intervalMonths: 3,
    intervalValue: 3,
    intervalUnit: "MONTH",
    createdAt: "2026-12-21",
    scheduledDate: "2026-12-28",
    cancelledAt: "2026-12-24T02:00:00Z",
    cancellationReason: "Cần bố trí lại công việc bảo trì.",
    checklist: demoChecklist,
  },
];