import type {
  RepairStatus,
  RepairPriority,
  RepairOutcome,
  RepairCondition,
  RepairSource,
  RepairAssessmentMode,
  RepairDisposition,
  RepairCorrectionStatus,
} from "./repairTypes";

export type RepairPreviewRole =
  | "NVQLTS"
  | "NVKT"
  | "NQL"
  | "NPT";

export type RepairPreviewUser = {
  id: string;
  name: string;
  role: RepairPreviewRole;
  active: boolean;
};

export type RepairAsset = {
  id: string;
  code: string;
  name: string;
  category: string;
  model: string;
  location: string;
  department: string;
  custodianId: string;
  custodianName: string;
  condition: RepairCondition;
  version: string;
  assessedAt: string | null;
  retired: boolean;
  executionBlock: string | null;
};

export type RepairObservation = {
  id: string;
  description: string;
  detectedAt: string;
  sourceType: RepairSource;
  isInitial: boolean;
  reporterName: string;
  recordedBy: string;
  excluded: boolean;
  excludedAt: string | null;
  excludedBy: string | null;
  exclusionReason: string | null;
  duplicateOfId: string | null;
  maintenanceWorkId: string | null;
  maintenanceWorkCode: string | null;
  maintenanceResultId: string | null;
  maintenanceInspectionId: string | null;
};

export type RepairObservationResult = {
  observationId: string;
  disposition: RepairDisposition;
  evidence: string;
};

export type RepairResult = {
  id: string;
  content: string;
  originalOutcome: RepairOutcome;
  effectiveOutcome: RepairOutcome;
  effectiveRevisionId: string;
  effectiveRevision: number;
  hasRepairActivity: boolean;
  functionalCheckPassed: boolean;
  conditionBefore: RepairCondition;
  conditionAfter: RepairCondition;
  assessmentMode: RepairAssessmentMode;
  assessedAt: string | null;
  assessmentEvidence: string;
  assessmentReason: string;
  observationDispositions: RepairObservationResult[];
  notes: string;
  confirmedBy: string;
  confirmedAt: string;
};

export type RepairAudit = {
  id: string;
  action: string;
  actorId: string;
  actorName: string;
  occurredAt: string;
  description: string;
  reason: string | null;
};

export type RepairCorrection = {
  id: string;
  targetKind: "REPAIR" | "OBSERVATION" | "RESULT";
  targetId: string | null;
  targetField: string;
  originalText: string;
  correctedText: string;
  reason: string;
  createdBy: string;
  createdAt: string;
};

export type RepairOutcomeCorrection = {
  id: string;
  baseRevisionId: string;
  proposedOutcome: RepairOutcome;
  proposedObservations: RepairObservationResult[];
  reason: string;
  evidence: string;
  status: RepairCorrectionStatus;
  requestedBy: string;
  requestedAt: string;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionReason: string | null;
};

export type RepairTicket = {
  id: string;
  repairCode: string;
  assetId: string;
  version: string;

  status: RepairStatus;
  priority: RepairPriority;
  initialSource: RepairSource;

  description: string;
  detectedAt: string;
  reporterName: string;

  createdAt: string;
  createdBy: string;

  assigneeId: string | null;
  assignedAt: string | null;
  assignedBy: string | null;

  startedAt: string | null;
  pausedAt: string | null;
  pausedBy: string | null;

  pauseReason: string | null;
  remainingWork: string | null;
  reviewDate: string | null;

  closedAt: string | null;
  cancelledAt: string | null;
  cancelledBy: string | null;
  cancelReason: string | null;

  technicalActivityDeclared: boolean;
  needsCoordination: boolean;
  handoverCheckRequired: boolean;

  previousRepairId: string | null;

  observations: RepairObservation[];
  result: RepairResult | null;
  corrections: RepairCorrection[];
  outcomeCorrections: RepairOutcomeCorrection[];
  audit: RepairAudit[];
};

export type RepairPreviewData = {
  users: RepairPreviewUser[];
  assets: RepairAsset[];
  tickets: RepairTicket[];
};

export const demoRepairUsers: RepairPreviewUser[] = [
  {
    id: "demo-manager-01",
    name: "Nguyễn Văn Quản Lý",
    role: "NVQLTS",
    active: true,
  },
  {
    id: "demo-technician-01",
    name: "Nguyễn Đức Anh",
    role: "NVKT",
    active: true,
  },
  {
    id: "demo-technician-02",
    name: "Lê Hoàng Nam",
    role: "NVKT",
    active: true,
  },
  {
    id: "demo-supervisor-01",
    name: "Trần Minh Tuấn",
    role: "NQL",
    active: true,
  },
  {
    id: "demo-custodian-01",
    name: "Phạm Văn Hùng",
    role: "NPT",
    active: true,
  },
];

export const demoRepairActors = {
  NVQLTS: "demo-manager-01",
  NVKT: "demo-technician-01",
  NQL: "demo-supervisor-01",
  NPT: "demo-custodian-01",
} as const;

const managerId = "demo-manager-01";
const technicianId = "demo-technician-01";
const secondTechnicianId = "demo-technician-02";

const defaultCustodian = {
  custodianId: "demo-custodian-01",
  custodianName: "Phạm Văn Hùng",
};

export const demoRepairAssets: RepairAsset[] = [
  {
    id: "repair-demo-asset-01",
    code: "TS-DEMO-001",
    name: "Thiết bị liên lạc mẫu",
    category: "Thiết bị liên lạc",
    model: "MODEL-DEMO-01",
    location: "Khu vực A",
    department: "Phòng vận hành",
    ...defaultCustodian,
    condition: "DEGRADED",
    version: "1",
    assessedAt: null,
    retired: false,
    executionBlock: null,
  },
  {
    id: "repair-demo-asset-02",
    code: "TS-DEMO-002",
    name: "Thiết bị tín hiệu mẫu",
    category: "Thiết bị tín hiệu",
    model: "MODEL-DEMO-02",
    location: "Khu vực A",
    department: "Phòng vận hành",
    ...defaultCustodian,
    condition: "BROKEN",
    version: "1",
    assessedAt: null,
    retired: false,
    executionBlock: null,
  },
  {
    id: "repair-demo-asset-03",
    code: "TS-DEMO-003",
    name: "Thiết bị giám sát mẫu",
    category: "Thiết bị giám sát",
    model: "MODEL-DEMO-03",
    location: "Khu vực B",
    department: "Phòng kỹ thuật",
    ...defaultCustodian,
    condition: "BROKEN",
    version: "1",
    assessedAt: null,
    retired: false,
    executionBlock: null,
  },
  {
    id: "repair-demo-asset-04",
    code: "TS-DEMO-004",
    name: "Thiết bị kiểm soát mẫu",
    category: "Thiết bị kiểm soát",
    model: "MODEL-DEMO-04",
    location: "Khu vực B",
    department: "Phòng kỹ thuật",
    ...defaultCustodian,
    condition: "DEGRADED",
    version: "1",
    assessedAt: null,
    retired: false,
    executionBlock: null,
  },
  {
    id: "repair-demo-asset-05",
    code: "TS-DEMO-005",
    name: "Thiết bị kiểm tra mẫu",
    category: "Thiết bị kiểm tra",
    model: "MODEL-DEMO-05",
    location: "Phòng kỹ thuật",
    department: "Phòng kỹ thuật",
    ...defaultCustodian,
    condition: "GOOD",
    version: "2",
    assessedAt: "2026-12-29T03:00:00Z",
    retired: false,
    executionBlock: null,
  },
  {
    id: "repair-demo-asset-06",
    code: "TS-DEMO-006",
    name: "Bộ lưu điện UPS mẫu",
    category: "Thiết bị nguồn",
    model: "MODEL-DEMO-06",
    location: "Phòng kỹ thuật",
    department: "Phòng kỹ thuật",
    ...defaultCustodian,
    condition: "DEGRADED",
    version: "1",
    assessedAt: null,
    retired: false,
    executionBlock: null,
  },
  {
    id: "repair-demo-asset-07",
    code: "TS-DEMO-007",
    name: "Thiết bị cảnh báo mẫu",
    category: "Thiết bị cảnh báo",
    model: "MODEL-DEMO-07",
    location: "Khu vực C",
    department: "Phòng vận hành",
    ...defaultCustodian,
    condition: "GOOD",
    version: "1",
    assessedAt: null,
    retired: false,
    executionBlock: null,
  },
  {
    id: "repair-demo-asset-08",
    code: "TS-DEMO-008",
    name: "Camera giám sát mẫu",
    category: "Thiết bị giám sát",
    model: "MODEL-DEMO-08",
    location: "Khu vực C",
    department: "Phòng vận hành",
    ...defaultCustodian,
    condition: "UNKNOWN",
    version: "1",
    assessedAt: null,
    retired: false,
    executionBlock: "Tài sản đang có giao nhận chưa hoàn tất.",
  },
];

type SeedTicketInput = Pick<
  RepairTicket,
  | "id"
  | "repairCode"
  | "assetId"
  | "description"
  | "detectedAt"
  | "priority"
> &
  Partial<RepairTicket>;

function makeSeedTicket(
  data: SeedTicketInput
): RepairTicket {
  const ticket: RepairTicket = {
    version: "1",

    status: "WAITING",
    initialSource: "DIRECT",

    reporterName: "Phạm Văn Hùng",

    createdAt: data.detectedAt,
    createdBy: managerId,

    assigneeId: null,
    assignedAt: null,
    assignedBy: null,

    startedAt: null,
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

    previousRepairId: null,

    observations: [],
    result: null,
    corrections: [],
    outcomeCorrections: [],
    audit: [],

    ...data,
  };

  if (!ticket.observations.length) {
    ticket.observations = [
      {
        id: `${ticket.id}-observation-01`,
        description: ticket.description,
        detectedAt: ticket.detectedAt,
        sourceType: ticket.initialSource,
        isInitial: true,
        reporterName: ticket.reporterName,
        recordedBy: ticket.createdBy,
        excluded: false,
        excludedAt: null,
        excludedBy: null,
        exclusionReason: null,
        duplicateOfId: null,
        maintenanceWorkId: null,
        maintenanceWorkCode: null,
        maintenanceResultId: null,
        maintenanceInspectionId: null,
      },
    ];
  }

  if (!ticket.audit.length) {
    ticket.audit = [
      {
        id: `${ticket.id}-created`,
        action: "CREATE",
        actorId: managerId,
        actorName: "Nguyễn Văn Quản Lý",
        occurredAt: ticket.createdAt,
        description: "Lập phiếu sửa chữa.",
        reason: null,
      },
    ];
  }

  return ticket;
}

export const demoRepairTickets: RepairTicket[] = [
  makeSeedTicket({
    id: "repair-demo-01",
    repairCode: "SC-0001",
    assetId: "repair-demo-asset-01",
    description: "Thiết bị liên lạc hoạt động không ổn định.",
    detectedAt: "2026-12-28T02:00:00Z",
    priority: "NORMAL",
  }),

  makeSeedTicket({
    id: "repair-demo-02",
    repairCode: "SC-0002",
    assetId: "repair-demo-asset-02",
    description: "Thiết bị không nhận được tín hiệu.",
    detectedAt: "2026-12-28T03:00:00Z",
    priority: "HIGH",
    assigneeId: technicianId,
    assignedAt: "2026-12-28T04:00:00Z",
    assignedBy: managerId,
    version: "2",
  }),

  makeSeedTicket({
    id: "repair-demo-03",
    repairCode: "SC-0003",
    assetId: "repair-demo-asset-03",
    description: "Tín hiệu giám sát bị gián đoạn.",
    detectedAt: "2026-12-28T05:00:00Z",
    priority: "URGENT",
    initialSource: "MAINTENANCE",
    status: "IN_PROGRESS",
    assigneeId: technicianId,
    assignedAt: "2026-12-28T06:00:00Z",
    assignedBy: managerId,
    startedAt: "2026-12-28T07:00:00Z",
    version: "3",
    observations: [
      {
        id: "repair-demo-03-observation-01",
        description: "Tín hiệu giám sát bị gián đoạn.",
        detectedAt: "2026-12-28T05:00:00Z",
        sourceType: "MAINTENANCE",
        isInitial: true,
        reporterName: "Nguyễn Đức Anh",
        recordedBy: technicianId,
        excluded: false,
        excludedAt: null,
        excludedBy: null,
        exclusionReason: null,
        duplicateOfId: null,
        maintenanceWorkId: "demo-maintenance-work-131",
        maintenanceWorkCode: "BT-0131",
        maintenanceResultId: "demo-maintenance-result-131",
        maintenanceInspectionId: null,
      },
    ],
  }),

  makeSeedTicket({
    id: "repair-demo-04",
    repairCode: "SC-0004",
    assetId: "repair-demo-asset-04",
    description: "Bộ phận kiểm soát phản hồi chậm.",
    detectedAt: "2026-12-28T08:00:00Z",
    priority: "HIGH",
    status: "PAUSED",
    assigneeId: secondTechnicianId,
    assignedAt: "2026-12-28T09:00:00Z",
    assignedBy: managerId,
    startedAt: "2026-12-28T10:00:00Z",
    pausedAt: "2026-12-29T02:00:00Z",
    pausedBy: secondTechnicianId,
    pauseReason: "Chờ linh kiện thay thế.",
    remainingWork: "Kiểm tra và thay thế bộ phận điều khiển.",
    reviewDate: "2027-01-02",
    technicalActivityDeclared: true,
    version: "4",
  }),

  makeSeedTicket({
    id: "repair-demo-05",
    repairCode: "SC-0005",
    assetId: "repair-demo-asset-05",
    description: "Thiết bị kiểm tra mất kết nối.",
    detectedAt: "2026-12-27T02:00:00Z",
    priority: "NORMAL",
    status: "CLOSED",
    assigneeId: technicianId,
    assignedAt: "2026-12-27T03:00:00Z",
    assignedBy: managerId,
    startedAt: "2026-12-28T02:00:00Z",
    closedAt: "2026-12-29T03:30:00Z",
    technicalActivityDeclared: true,
    version: "4",
    result: {
      id: "repair-demo-result-05",
      content:
        "Kiểm tra kết nối, khắc phục đầu nối và kiểm tra lại hoạt động thiết bị.",
      originalOutcome: "REPAIRED",
      effectiveOutcome: "REPAIRED",
      effectiveRevisionId: "repair-demo-revision-05",
      effectiveRevision: 1,
      hasRepairActivity: true,
      functionalCheckPassed: true,
      conditionBefore: "DEGRADED",
      conditionAfter: "GOOD",
      assessmentMode: "NEW",
      assessedAt: "2026-12-29T03:00:00Z",
      assessmentEvidence:
        "Thiết bị hoạt động ổn định sau khi kiểm tra kết nối.",
      assessmentReason: "",
      observationDispositions: [
        {
          observationId: "repair-demo-05-observation-01",
          disposition: "RESOLVED",
          evidence: "Kết nối đã được khôi phục.",
        },
      ],
      notes: "Tiếp tục theo dõi trong quá trình sử dụng.",
      confirmedBy: technicianId,
      confirmedAt: "2026-12-29T03:30:00Z",
    },
  }),

  makeSeedTicket({
    id: "repair-demo-06",
    repairCode: "SC-0006",
    assetId: "repair-demo-asset-06",
    description: "Nguồn điện đầu ra không ổn định.",
    detectedAt: "2026-12-29T02:00:00Z",
    priority: "NORMAL",
    status: "CANCELLED",
    cancelledAt: "2026-12-29T04:00:00Z",
    cancelledBy: managerId,
    cancelReason: "Ghi nhận nhầm thông tin cần kiểm tra.",
    version: "2",
  }),
];

export function createDemoRepairData(): RepairPreviewData {
  return structuredClone({
    users: demoRepairUsers,
    assets: demoRepairAssets,
    tickets: demoRepairTickets,
  });
}

export function findRepairAsset(
  assetId: string,
  assets: RepairAsset[] = demoRepairAssets
): RepairAsset | undefined {
  return assets.find((asset) => asset.id === assetId);
}

export function findRepairUser(
  userId: string | null,
  users: RepairPreviewUser[] = demoRepairUsers
): RepairPreviewUser | undefined {
  if (!userId) return undefined;

  return users.find((user) => user.id === userId);
}

export function getRepairUserName(
  userId: string | null,
  users: RepairPreviewUser[] = demoRepairUsers
): string {
  if (!userId) return "—";

  return findRepairUser(userId, users)?.name ?? "Không xác định";
}