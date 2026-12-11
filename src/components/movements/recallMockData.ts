
import type { UIAsset } from "@/types/asset";
import {
  getMovementAssetById,
  getMovementDocuments,
  saveMovementDocument,
  updateMovementAsset,
  updateMovementDocument,
  upsertMovementAsset,
  createMovementId,
  type MovementDocumentRecord,
} from "@/components/movements/movementRepository";

export type RecallStatus =
  | "PENDING_RECALL"
  | "PENDING_RECEIPT"
  | "COMPLETED"
  | "CANCELLED";

export interface RecallStaffOption {
  id: string;
  name: string;
  department: string;
}

export interface RecallWarehouseOption {
  id: string;
  name: string;
}

export interface RecallPreview {
  id: string;
  recallCode: string;
  status: RecallStatus;
  statusLabel: string;

  asset: {
    id: string;
    code: string;
    name: string;
    category: string;
    condition: string;
  };

  current: {
    department: string;
    custodian: string;
    location: string;
  };

  receiver: {
    id: string;
    name: string;
  };

  warehouse: {
    id: string;
    name: string;
  };

  plannedAt: string;
  reason: string;
  createdAt: string;

  handover: {
    actualHandoverPerson: string | null;
    handedOverAt: string | null;
    conditionAtHandover: string | null;
  };

  receipt: {
    confirmedBy: string | null;
    confirmedAt: string | null;
    result: string | null;
    conditionAtReceipt: string | null;
    note: string | null;
  };
}

export interface CreateRecallPreviewInput {
  asset: UIAsset;
  receiverId: string;
  warehouseId: string;
  plannedAt: string;
  reason: string;
}

export interface ConfirmRecallHandoverInput {
  actualHandoverPerson: string;
  handedOverAt: string;
  conditionAtHandover: string;
}

export interface ConfirmRecallReceiptInput {
  confirmedBy: string;
  confirmedAt: string;
  result: "RECEIVED" | "NOT_RECEIVED";
  conditionAtReceipt: string;
  note: string;
}

export const recallStaff: RecallStaffOption[] = [
  {
    id: "QLTS-01",
    name: "Nguyễn Văn H",
    department: "Quản lý tài sản",
  },
  {
    id: "QLTS-02",
    name: "Trần Thị K",
    department: "Quản lý tài sản",
  },
  {
    id: "QLTS-03",
    name: "Lê Văn M",
    department: "Quản lý tài sản",
  },
];

export const recallWarehouses: RecallWarehouseOption[] = [
  {
    id: "WH-01",
    name: "Kho thiết bị",
  },
  {
    id: "WH-02",
    name: "Kho thiết bị dự phòng",
  },
  {
    id: "WH-03",
    name: "Kho bảo quản thiết bị hỏng",
  },
];

const statusLabels: Record<RecallStatus, string> = {
  PENDING_RECALL: "Chờ bàn giao",
  PENDING_RECEIPT: "Chờ xác nhận tiếp nhận",
  COMPLETED: "Hoàn tất",
  CANCELLED: "Đã hủy",
};

function formatDateTime(value: string): string {
  if (!value) return "";

  const match = value.match(
    /^(\d{2}):(\d{2})\s+(\d{2}\/\d{2}\/\d{4})$/
  );

  if (match) {
    return `${match[3]} - ${match[1]}:${match[2]}`;
  }

  const isoMatch = value.match(
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/
  );

  if (isoMatch) {
    return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]} - ${isoMatch[4]}:${isoMatch[5]}`;
  }

  return value;
}

function formatCreatedAt(): string {
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date());
}

function getRepositoryStatus(
  status: RecallStatus
): MovementDocumentRecord["status"] {
  switch (status) {
    case "PENDING_RECALL":
      return "PENDING_HANDOVER";
    case "PENDING_RECEIPT":
      return "PENDING_RECEIPT";
    case "COMPLETED":
      return "COMPLETED";
    case "CANCELLED":
      return "CANCELLED";
  }
}

function getStoredRecalls(): RecallPreview[] {
  return getMovementDocuments()
    .filter((document) => document.type === "RECALL")
    .map((document) => document.details as RecallPreview)
    .filter(Boolean);
}

function saveRecallRecord(record: RecallPreview): void {
  const document: MovementDocumentRecord = {
    id: record.id,
    code: record.recallCode,
    type: "RECALL",
    status: getRepositoryStatus(record.status),
    assetId: record.asset.id,
    assetCode: record.asset.code,
    assetName: record.asset.name,
    departmentName: record.current.department,
    receiverName: record.receiver.name,
    createdBy: "Người dùng demo",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    details: record,
  };

  saveMovementDocument(document);
}

function persistRecallUpdate(record: RecallPreview): void {
  updateMovementDocument(record.id, {
    status: getRepositoryStatus(record.status),
    departmentName:
      record.status === "COMPLETED"
        ? record.warehouse.name
        : record.current.department,
    receiverName: record.receiver.name,
    details: record,
  });
}

function updateAssetAfterRecall(record: RecallPreview): void {
  const asset = getMovementAssetById(record.asset.id);

  if (!asset) {
    throw new Error("Không tìm thấy tài sản cần cập nhật.");
  }

  updateMovementAsset(record.asset.id, {
    lifecycle_status: "IN_STOCK",
    department_id: null,
    department_name: null,
    custodian_id: null,
    custodian_name: null,
    location_name: record.warehouse.name,
    condition_status:
      (record.receipt.conditionAtReceipt as UIAsset["condition_status"]) ||
      asset.condition_status,
  });
}

export function saveRecallPreview(
  input: CreateRecallPreviewInput
): RecallPreview {
  if (!input.asset?.id) {
    throw new Error("Thông tin tài sản không hợp lệ.");
  }

  const asset = upsertMovementAsset(input.asset);

  const receiver = recallStaff.find(
    (item) => item.id === input.receiverId
  );

  const warehouse = recallWarehouses.find(
    (item) => item.id === input.warehouseId
  );

  if (!receiver || !warehouse) {
    throw new Error("Nhân viên hoặc kho lưu giữ không hợp lệ.");
  }

  if (!input.plannedAt || !input.reason.trim()) {
    throw new Error("Vui lòng nhập đầy đủ thông tin thu hồi.");
  }

  if (
    asset.lifecycle_status !== "IN_USE" ||
    !(asset.custodian_id || asset.custodian_name)
  ) {
    throw new Error(
      "Chỉ được thu hồi tài sản đang sử dụng và có người phụ trách."
    );
  }

  const id = createMovementId("RECALL");

  const record: RecallPreview = {
    id,
    recallCode: id.replace("RECALL-", "TH-"),
    status: "PENDING_RECALL",
    statusLabel: statusLabels.PENDING_RECALL,

    asset: {
      id: asset.id,
      code: asset.asset_code,
      name: asset.asset_name,
      category: asset.category_name,
      condition: asset.condition_status,
    },

    current: {
      department: asset.department_name || "Chưa phân bổ",
      custodian:
        asset.custodian_name || "Chưa có người phụ trách",
      location: asset.location_name || "Chưa cập nhật",
    },

    receiver: {
      id: receiver.id,
      name: receiver.name,
    },

    warehouse: {
      id: warehouse.id,
      name: warehouse.name,
    },

    plannedAt: formatDateTime(input.plannedAt),
    reason: input.reason.trim(),
    createdAt: formatCreatedAt(),

    handover: {
      actualHandoverPerson: null,
      handedOverAt: null,
      conditionAtHandover: null,
    },

    receipt: {
      confirmedBy: null,
      confirmedAt: null,
      result: null,
      conditionAtReceipt: null,
      note: null,
    },
  };

  saveRecallRecord(record);

  return record;
}

export function getRecallPreviews(): RecallPreview[] {
  return getStoredRecalls();
}

export function getRecallPreview(
  id: string
): RecallPreview | null {
  return (
    getStoredRecalls().find(
      (item) => item.id === id || item.recallCode === id
    ) ?? null
  );
}

export function confirmRecallHandoverPreview(
  id: string,
  input: ConfirmRecallHandoverInput
): RecallPreview | null {
  const current = getRecallPreview(id);

  if (!current) return null;

  if (current.status !== "PENDING_RECALL") {
    throw new Error("Phiếu không ở trạng thái chờ bàn giao.");
  }

  if (
    !input.actualHandoverPerson.trim() ||
    !input.handedOverAt ||
    !input.conditionAtHandover
  ) {
    throw new Error("Vui lòng nhập đầy đủ thông tin bàn giao.");
  }

  const updated: RecallPreview = {
    ...current,
    status: "PENDING_RECEIPT",
    statusLabel: statusLabels.PENDING_RECEIPT,
    handover: {
      actualHandoverPerson: input.actualHandoverPerson.trim(),
      handedOverAt: formatDateTime(input.handedOverAt),
      conditionAtHandover: input.conditionAtHandover,
    },
  };

  persistRecallUpdate(updated);

  return updated;
}

export function confirmRecallReceiptPreview(
  id: string,
  input: ConfirmRecallReceiptInput
): RecallPreview | null {
  const current = getRecallPreview(id);

  if (!current) return null;

  if (current.status !== "PENDING_RECEIPT") {
    throw new Error(
      "Phiếu chưa ở trạng thái chờ xác nhận tiếp nhận."
    );
  }

  if (
    !input.confirmedBy.trim() ||
    !input.confirmedAt ||
    !input.result ||
    !input.conditionAtReceipt
  ) {
    throw new Error("Vui lòng nhập đầy đủ kết quả tiếp nhận.");
  }

  if (input.result === "NOT_RECEIVED" && !input.note.trim()) {
    throw new Error("Vui lòng nhập lý do chưa tiếp nhận.");
  }

  const completed = input.result === "RECEIVED";

  const updated: RecallPreview = {
    ...current,
    status: completed ? "COMPLETED" : "PENDING_RECEIPT",
    statusLabel: completed
      ? statusLabels.COMPLETED
      : "Chưa tiếp nhận",
    receipt: {
      confirmedBy: input.confirmedBy.trim(),
      confirmedAt: formatDateTime(input.confirmedAt),
      result: completed ? "Đã tiếp nhận" : "Chưa tiếp nhận",
      conditionAtReceipt: input.conditionAtReceipt,
      note: input.note.trim() || null,
    },
  };

  persistRecallUpdate(updated);

  if (completed) {
    updateAssetAfterRecall(updated);
  }

  return updated;
}

export function cancelRecallPreview(
  id: string
): RecallPreview | null {
  const current = getRecallPreview(id);

  if (!current) return null;

  if (
    current.status === "COMPLETED" ||
    current.status === "CANCELLED"
  ) {
    throw new Error("Không thể hủy phiếu ở trạng thái hiện tại.");
  }

  const updated: RecallPreview = {
    ...current,
    status: "CANCELLED",
    statusLabel: statusLabels.CANCELLED,
  };

  persistRecallUpdate(updated);

  return updated;
}
