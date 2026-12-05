
export type AllocationTarget = "DEPARTMENT" | "INDIVIDUAL";

export type TransactionType =
  | "ALLOCATION"
  | "TRANSFER"
  | "RECOVERY"
  | "RETIREMENT";

export type TransactionStatus =
  | "DRAFT"
  | "PENDING"
  | "COMPLETED"
  | "CANCELLED";

export type ReceiptResult = "RECEIVED" | "NOT_RECEIVED";

export type AllocationCondition = "UNKNOWN" | "GOOD" | "DEGRADED" | "BROKEN";

export type AllocationFormData = {
  target_type: AllocationTarget;
  department_id: string;
  custodian_id: string;
  location_id: string;
  planned_at: string;
};

export type AllocationOption = {
  id: string;
  name: string;
};

export type AllocationCustodian = AllocationOption & {
  department_id: string;
};

export type CreateAllocationRequest = {
  assetId: string;
  allocationType: AllocationTarget;
  departmentId?: string | null;
  custodianId: string;
  locationId: string;
  expectedHandoverAt?: string | null;
  reason?: string | null;
  handoverBy?: string | null;
  mode: "DRAFT" | "SUBMIT";
};

export type CreateHandoverRequest = {
  allocationId: string;
  handoverBy: string;
  expectedHandoverAt: string;
};

export type ConfirmReceiptRequest =
  | {
      result: "RECEIVED";
      conditionAfter: AllocationCondition;
      note?: string | null;
    }
  | {
      result: "NOT_RECEIVED";
      note: string;
      conditionAfter?: AllocationCondition | null;
    };

export type HandoverFormData = {
  handover_by: string;
  expected_handover_at: string;
};

export type ReceiptFormData = {
  result: ReceiptResult;
  condition_after: AllocationCondition | "";
  note: string;
};

// Dữ liệu giao dịch dùng để test FE, chưa phải response API
export type AssetTransaction = AllocationFormData & {
  id: string;
  allocation_code: string;
  transaction_code?: string;
  asset_id: string;
  transaction_type: TransactionType;
  department_name: string;
  custodian_name: string;
  location_name: string;
  status: TransactionStatus;
  handover_by: string | null;
  handover_code?: string | null;
  handover_by_name?: string | null;
  handover_at?: string | null;
  expected_handover_at?: string | null;
  receipt_result: ReceiptResult | null;
  receipt_note: string | null;
  condition_after: AllocationCondition | null;
  responded_by?: string | null;
  responded_at: string | null;
  received_at: string | null;
  completed_at: string | null;
  created_by?: string | null;
  created_at: string;
  updated_at: string;
};

export type Allocation = AssetTransaction;
export type Handover = AssetTransaction;

export const transactionStatusLabels: Record<TransactionStatus, string> = {
  DRAFT: "Chờ bàn giao",
  PENDING: "Chờ tiếp nhận",
  COMPLETED: "Đã tiếp nhận",
  CANCELLED: "Đã hủy",
};

export const receiptResultLabels: Record<ReceiptResult, string> = {
  RECEIVED: "Đã tiếp nhận",
  NOT_RECEIVED: "Chưa tiếp nhận",
};

export const allocationTargetLabels: Record<AllocationTarget, string> = {
  DEPARTMENT: "Cho đơn vị / phòng ban",
  INDIVIDUAL: "Cho cá nhân",
};

export const allocationConditionLabels: Record<AllocationCondition, string> = {
  UNKNOWN: "Chưa xác định",
  GOOD: "Tốt",
  DEGRADED: "Xuống cấp",
  BROKEN: "Hư hỏng",
};

export function getTransactionStatusLabel(transaction: Allocation): string {
  if (transaction.receipt_result === "NOT_RECEIVED") {
    return "Chưa tiếp nhận";
  }

  return transactionStatusLabels[transaction.status];
}

// Chuyển thời gian người dùng chọn theo giờ Việt Nam thành ISO UTC.
function toVietnamISOString(value: string): string {
  const normalized = value.trim();

  if (!normalized) {
    throw new Error("Vui lòng chọn thời điểm hợp lệ.");
  }

  const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(normalized);

  const date = new Date(
    hasTimezone ? normalized : `${normalized}+07:00`
  );

  if (Number.isNaN(date.getTime())) {
    throw new Error("Thời điểm không hợp lệ.");
  }

  return date.toISOString();
}

// Dùng chung dữ liệu cho phân bổ và bàn giao
const storageKey = "allocationDraftsV2";

// Danh mục mẫu dùng khi chưa tích hợp API
export const allocationDepartments: AllocationOption[] = [
  { id: "demo-department-1", name: "Phòng Kỹ thuật" },
  { id: "demo-department-2", name: "Phòng Hành chính" },
  { id: "demo-department-3", name: "Phòng Vận hành" },
];

export const allocationCustodians: AllocationCustodian[] = [
  {
    id: "demo-user-1",
    name: "Người dùng mẫu 1",
    department_id: "demo-department-1",
  },
  {
    id: "demo-user-2",
    name: "Người dùng mẫu 2",
    department_id: "demo-department-2",
  },
  {
    id: "demo-user-3",
    name: "Người dùng mẫu 3",
    department_id: "demo-department-3",
  },
];

export const allocationLocations: AllocationOption[] = [
  { id: "demo-location-1", name: "Phòng Kỹ thuật" },
  { id: "demo-location-2", name: "Phòng Hành chính" },
  { id: "demo-location-3", name: "Phòng Vận hành" },
];

export const handoverUsers: AllocationOption[] = allocationCustodians.map(
  ({ id, name }) => ({ id, name })
);

export function getAllocations(): Allocation[] {
  if (typeof window === "undefined") {
    return [];
  }

  try {
    const stored = sessionStorage.getItem(storageKey);

    if (!stored) {
      return [];
    }

    const parsed: unknown = JSON.parse(stored);

    return Array.isArray(parsed) ? (parsed as Allocation[]) : [];
  } catch (error) {
    console.error("Không thể đọc dữ liệu phân bổ:", error);
    return [];
  }
}

function saveAllocations(allocations: Allocation[]): void {
  if (typeof window === "undefined") {
    throw new Error("Không thể lưu dữ liệu phân bổ.");
  }

  sessionStorage.setItem(storageKey, JSON.stringify(allocations));
}

export function getAllocationById(id: string): Allocation | undefined {
  return getAllocations().find((allocation) => allocation.id === id);
}

export function hasPendingAllocation(assetId: string): boolean {
  return getAllocations().some(
    (allocation) =>
      allocation.asset_id === assetId &&
      allocation.status === "PENDING"
  );
}

export function hasCompletedAllocation(assetId: string): boolean {
  return getAllocations().some(
    (allocation) =>
      allocation.asset_id === assetId &&
      allocation.status === "COMPLETED" &&
      allocation.receipt_result === "RECEIVED"
  );
}

export function buildCreateAllocationRequest(
  assetId: string,
  data: AllocationFormData
): CreateAllocationRequest {
  return {
    assetId,
    allocationType: data.target_type,
    departmentId:
      data.target_type === "DEPARTMENT" ? data.department_id : null,
    custodianId: data.custodian_id,
    locationId: data.location_id,
    expectedHandoverAt: data.planned_at
      ? toVietnamISOString(data.planned_at)
      : null,
    mode: "DRAFT",
  };
}

export function buildCreateHandoverRequest(
  allocationId: string,
  data: HandoverFormData
): CreateHandoverRequest {
  return {
    allocationId,
    handoverBy: data.handover_by,
    expectedHandoverAt: toVietnamISOString(data.expected_handover_at),
  };
}

export function buildConfirmReceiptRequest(
  data: ReceiptFormData
): ConfirmReceiptRequest {
  if (data.result === "RECEIVED") {
    if (!data.condition_after) {
      throw new Error("Vui lòng chọn tình trạng kỹ thuật khi tiếp nhận.");
    }

    return {
      result: "RECEIVED",
      conditionAfter: data.condition_after,
      note: data.note.trim() || null,
    };
  }

  if (data.result === "NOT_RECEIVED") {
    if (!data.note.trim()) {
      throw new Error("Vui lòng nhập lý do chưa tiếp nhận.");
    }

    return {
      result: "NOT_RECEIVED",
      note: data.note.trim(),
    };
  }

  throw new Error("Kết quả tiếp nhận không hợp lệ.");
}

export function createAllocation(
  assetId: string,
  data: AllocationFormData
): Allocation {
  if (typeof window === "undefined") {
    throw new Error("Không thể lưu phiếu phân bổ.");
  }

  const allocations = getAllocations();

  const existing = allocations.some(
    (allocation) =>
      allocation.asset_id === assetId &&
      allocation.status === "PENDING"
  );

  if (existing) {
    throw new Error("Tài sản đang có phiếu chờ tiếp nhận.");
  }

  if (hasCompletedAllocation(assetId)) {
    throw new Error("Tài sản đã được tiếp nhận.");
  }

  const department = allocationDepartments.find(
    (item) => item.id === data.department_id
  );

  const custodian = allocationCustodians.find(
    (item) => item.id === data.custodian_id
  );

  const location = allocationLocations.find(
    (item) => item.id === data.location_id
  );

  if (
    !assetId ||
    !custodian ||
    !location ||
    !data.planned_at ||
    Number.isNaN(Date.parse(data.planned_at))
  ) {
    throw new Error("Thông tin phân bổ chưa hợp lệ.");
  }

  if (
    data.target_type !== "DEPARTMENT" &&
    data.target_type !== "INDIVIDUAL"
  ) {
    throw new Error("Hình thức giao không hợp lệ.");
  }

  if (
    data.target_type === "DEPARTMENT" &&
    (!department || custodian.department_id !== department.id)
  ) {
    throw new Error("Đơn vị và người phụ trách không hợp lệ.");
  }

  const now = new Date().toISOString();

  const allocation: Allocation = {
    ...data,
    id: crypto.randomUUID(),
    allocation_code: `PB-${String(allocations.length + 1).padStart(4, "0")}`,
    asset_id: assetId,
    transaction_type: "ALLOCATION",
    department_id:
      data.target_type === "DEPARTMENT" ? data.department_id : "",
    department_name:
      data.target_type === "DEPARTMENT" ? department?.name ?? "" : "",
    custodian_name: custodian.name,
    location_name: location.name,
    planned_at: toVietnamISOString(data.planned_at),
    status: "DRAFT",
    handover_by: null,
    handover_code: null,
    handover_by_name: null,
    handover_at: null,
    receipt_result: null,
    receipt_note: null,
    condition_after: null,
    responded_at: null,
    received_at: null,
    completed_at: null,
    created_at: now,
    updated_at: now,
  };

  saveAllocations([...allocations, allocation]);

  return allocation;
}

export function getHandoverCode(handover: Handover): string {
  return handover.handover_code ||
    handover.allocation_code.replace(/^PB-/, "BG-");
}

export function getHandovers(): Handover[] {
  return getAllocations()
    .filter(
      (allocation) =>
        allocation.transaction_type === "ALLOCATION" &&
        allocation.status !== "DRAFT" &&
        Boolean(allocation.handover_by)
    )
    .sort(
      (a, b) =>
        Date.parse(b.handover_at || b.updated_at) -
        Date.parse(a.handover_at || a.updated_at)
    );
}

export function getHandoverById(id: string): Handover | undefined {
  return getHandovers().find((handover) => handover.id === id);
}

export function createHandover(
  allocationId: string,
  data: HandoverFormData
): Handover {
  const allocations = getAllocations();

  const allocation = allocations.find(
    (item) => item.id === allocationId
  );

  if (!allocation) {
    throw new Error("Không tìm thấy phiếu phân bổ.");
  }

  if (allocation.status !== "DRAFT") {
    throw new Error("Phiếu phân bổ không còn ở trạng thái chờ bàn giao.");
  }

  const existing = allocations.some(
    (item) =>
      item.id !== allocationId &&
      item.asset_id === allocation.asset_id &&
      (
        item.status === "PENDING" ||
        (
          item.status === "COMPLETED" &&
          item.receipt_result === "RECEIVED"
        )
      )
  );

  if (existing) {
    throw new Error("Tài sản không còn đủ điều kiện bàn giao.");
  }

  const handoverUser = handoverUsers.find(
    (item) => item.id === data.handover_by
  );

  if (!handoverUser) {
    throw new Error("Vui lòng chọn người bàn giao.");
  }

  if (
    !data.expected_handover_at ||
    Number.isNaN(Date.parse(data.expected_handover_at))
  ) {
    throw new Error("Thời điểm dự kiến bàn giao không hợp lệ.");
  }

  const now = new Date().toISOString();

  const handover: Handover = {
    ...allocation,
    handover_code: getHandoverCode(allocation),
    handover_by: handoverUser.id,
    handover_by_name: handoverUser.name,
    handover_at: now,
    planned_at: toVietnamISOString(data.expected_handover_at),
    status: "PENDING",
    updated_at: now,
  };

  saveAllocations(
    allocations.map((item) =>
      item.id === allocationId ? handover : item
    )
  );

  return handover;
}

export function confirmReceipt(
  handoverId: string,
  data: ReceiptFormData
): Handover {
  const allocations = getAllocations();

  const handover = allocations.find(
    (item) => item.id === handoverId
  );

  if (!handover || !handover.handover_by) {
    throw new Error("Không tìm thấy phiếu bàn giao.");
  }

  if (
    handover.status !== "PENDING" ||
    handover.receipt_result !== null
  ) {
    throw new Error("Phiếu bàn giao đã được xử lý.");
  }

  const request = buildConfirmReceiptRequest(data);

  const now = new Date().toISOString();

  let updatedHandover: Handover;

  if (request.result === "RECEIVED") {
    const conditions: AllocationCondition[] = [
      "UNKNOWN",
      "GOOD",
      "DEGRADED",
      "BROKEN",
    ];

    if (!conditions.includes(request.conditionAfter)) {
      throw new Error("Tình trạng kỹ thuật không hợp lệ.");
    }

    const existing = allocations.some(
      (item) =>
        item.id !== handoverId &&
        item.asset_id === handover.asset_id &&
        item.status === "COMPLETED"
    );

    if (existing) {
      throw new Error("Tài sản đã được tiếp nhận ở phiếu khác.");
    }

    updatedHandover = {
      ...handover,
      status: "COMPLETED",
      receipt_result: "RECEIVED",
      receipt_note: request.note || null,
      condition_after: request.conditionAfter,
      responded_at: now,
      received_at: now,
      completed_at: now,
      updated_at: now,
    };
  } else {
    updatedHandover = {
      ...handover,
      status: "CANCELLED",
      receipt_result: "NOT_RECEIVED",
      receipt_note: request.note,
      condition_after: null,
      responded_at: now,
      received_at: null,
      completed_at: null,
      updated_at: now,
    };
  }

  saveAllocations(
    allocations.map((item) =>
      item.id === handoverId ? updatedHandover : item
    )
  );

  return updatedHandover;
}

export function getAllocationHistory(assetId?: string): Allocation[] {
  return getAllocations()
    .filter(
      (allocation) =>
        allocation.transaction_type === "ALLOCATION" &&
        allocation.status === "COMPLETED" &&
        allocation.receipt_result === "RECEIVED" &&
        (!assetId || allocation.asset_id === assetId)
    )
    .sort(
      (a, b) =>
        Date.parse(b.completed_at || b.updated_at) -
        Date.parse(a.completed_at || a.updated_at)
    );
}

export function getLatestCompletedAllocation(
  assetId: string
): Allocation | undefined {
  return getAllocationHistory(assetId)[0];
}
