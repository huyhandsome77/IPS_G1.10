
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

export type TransferMode = "department" | "individual";

export type TransferStatus =
  | "PENDING_HANDOVER"
  | "PENDING_RECEIPT"
  | "REJECTED"
  | "PENDING_RECONCILIATION"
  | "COMPLETED"
  | "CANCELLED";

export type TransferStatusTone =
  | "warning"
  | "info"
  | "success"
  | "danger"
  | "neutral";

export interface TransferDetailViewModel {
  id: string;
  transferCode: string;
  status: TransferStatus;
  statusLabel: string;
  statusTone: TransferStatusTone;
  mode: TransferMode;

  asset: {
    id: string;
    code: string;
    name: string;
    category: string;
    condition: string;
  };

  createdBy: string;
  createdAt: string;

  current: {
    department: string;
    custodian: string;
    location: string;
  };

  destination: {
    department: string;
    receiver: string;
    location: string;
  };

  plannedAt: string;
  reason: string;

  handover: {
    actualHandoverPerson: string | null;
    handedOverAt: string | null;
    conditionAtHandover: string | null;
    confirmedBy: string | null;
    confirmedAt: string | null;
    receiptResult: string | null;
    conditionAtReceipt: string | null;
    receiptNote: string | null;
  };

  reconciliation: {
    holderName: string;
    locationName: string;
    note: string;
    result: "RETURNED" | "UNCONFIRMED";
    reconciledBy: string;
    reconciledAt: string;
  } | null;
}

export const transferDepartments = [
  { id: "DEP-01", name: "Phòng Công nghệ" },
  { id: "DEP-02", name: "Phòng Vận hành" },
  { id: "DEP-03", name: "Phòng Kỹ thuật" },
  { id: "DEP-04", name: "Phòng Hạ tầng" },
  { id: "DEP-05", name: "Bảo vệ" },
];

export const transferPeople = [
  {
    id: "USER-00",
    name: "Nguyễn Văn A",
    departmentId: "DEP-01",
    departmentName: "Phòng Công nghệ",
  },
  {
    id: "USER-01",
    name: "Trần Thị B",
    departmentId: "DEP-02",
    departmentName: "Phòng Vận hành",
  },
  {
    id: "USER-02",
    name: "Lê Văn C",
    departmentId: "DEP-03",
    departmentName: "Phòng Kỹ thuật",
  },
  {
    id: "USER-03",
    name: "Phạm Văn D",
    departmentId: "DEP-04",
    departmentName: "Phòng Hạ tầng",
  },
  {
    id: "USER-04",
    name: "Nguyễn Văn E",
    departmentId: "DEP-05",
    departmentName: "Bảo vệ",
  },
  {
    id: "USER-05",
    name: "Nguyễn Thị F",
    departmentId: "DEP-02",
    departmentName: "Phòng Vận hành",
  },
];

export const transferLocations = [
  { id: "LOC-01", name: "Kho thiết bị" },
  { id: "LOC-02", name: "Phòng kỹ thuật" },
  { id: "LOC-03", name: "Cổng chính" },
  { id: "LOC-04", name: "Phòng 201" },
  { id: "LOC-05", name: "Phòng 302" },
  { id: "LOC-06", name: "Phòng 403" },
];

export interface CreateTransferPreviewInput {
  asset: UIAsset;
  mode: TransferMode;
  departmentId: string;
  receiverId: string;
  individualId: string;
  locationId: string;
  plannedAt: string;
  reason: string;
}

export interface HandoverPreviewInput {
  actualHandoverPerson: string;
  handedOverAt: string;
  conditionAtHandover: string;
}

export interface ReceiptPreviewInput {
  confirmedBy: string;
  confirmedAt: string;
  result?: "RECEIVED" | "NOT_RECEIVED";
  conditionAtReceipt?: string;
  note?: string;
}

export interface ReconciliationPreviewInput {
  holderName: string;
  locationName: string;
  note: string;
  result: "RETURNED" | "UNCONFIRMED";
  reconciledBy: string;
}

const statusLabels: Record<TransferStatus, string> = {
  PENDING_HANDOVER: "Chờ bàn giao",
  PENDING_RECEIPT: "Chờ tiếp nhận",
  REJECTED: "Chưa tiếp nhận",
  PENDING_RECONCILIATION: "Chờ đối chiếu",
  COMPLETED: "Hoàn tất",
  CANCELLED: "Đã hủy",
};

const statusTones: Record<TransferStatus, TransferStatusTone> = {
  PENDING_HANDOVER: "warning",
  PENDING_RECEIPT: "info",
  REJECTED: "danger",
  PENDING_RECONCILIATION: "danger",
  COMPLETED: "success",
  CANCELLED: "neutral",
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

function updateStatus(
  record: TransferDetailViewModel,
  status: TransferStatus
): TransferDetailViewModel {
  return {
    ...record,
    status,
    statusLabel: statusLabels[status],
    statusTone: statusTones[status],
  };
}

function getStoredTransfers(): TransferDetailViewModel[] {
  return getMovementDocuments()
    .filter((document) => document.type === "TRANSFER")
    .map((document) => {
      const record = document.details as TransferDetailViewModel;

      return {
        ...record,
        statusLabel: statusLabels[record.status],
        statusTone: statusTones[record.status],
      };
    })
    .filter(Boolean);
}

function saveTransferRecord(
  record: TransferDetailViewModel
): void {
  const document: MovementDocumentRecord = {
    id: record.id,
    code: record.transferCode,
    type: "TRANSFER",
    status: record.status,
    assetId: record.asset.id,
    assetCode: record.asset.code,
    assetName: record.asset.name,
    departmentName: record.destination.department,
    receiverName: record.destination.receiver,
    createdBy: record.createdBy,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    details: record,
  };

  saveMovementDocument(document);
}

function persistTransferUpdate(
  record: TransferDetailViewModel
): void {
  updateMovementDocument(record.id, {
    status: record.status,
    departmentName: record.destination.department,
    receiverName: record.destination.receiver,
    details: record,
  });
}

function updateAssetAfterTransfer(
  record: TransferDetailViewModel
): void {
  const asset = getMovementAssetById(record.asset.id);

  if (!asset) {
    throw new Error("Không tìm thấy tài sản cần cập nhật.");
  }

  updateMovementAsset(record.asset.id, {
    department_name: record.destination.department,
    custodian_name: record.destination.receiver,
    location_name: record.destination.location,
    condition_status:
      (record.handover.conditionAtReceipt as UIAsset["condition_status"]) ||
      asset.condition_status,
    lifecycle_status: "IN_USE",
  });
}

export function saveTransferPreview(
  input: CreateTransferPreviewInput
): TransferDetailViewModel {
  if (!input.asset?.id) {
    throw new Error("Thông tin tài sản không hợp lệ.");
  }

  const asset = upsertMovementAsset(input.asset);

  const department = transferDepartments.find(
    (item) => item.id === input.departmentId
  );

  const representative = transferPeople.find(
    (person) =>
      person.id === input.receiverId &&
      person.departmentId === input.departmentId
  );

  const individual = transferPeople.find(
    (person) => person.id === input.individualId
  );

  const location = transferLocations.find(
    (item) => item.id === input.locationId
  );

  const destinationPerson =
    input.mode === "department" ? representative : individual;

  const destinationDepartment =
    input.mode === "department"
      ? department?.name
      : individual?.departmentName;

  if (!destinationPerson || !destinationDepartment || !location) {
    throw new Error("Thông tin tiếp nhận hoặc vị trí đích không hợp lệ.");
  }

  if (!input.plannedAt || !input.reason.trim()) {
    throw new Error("Vui lòng nhập đầy đủ thông tin điều chuyển.");
  }

  const id = createMovementId("TRANSFER");

  const record: TransferDetailViewModel = {
    id,
    transferCode: id.replace("TRANSFER-", "DC-"),
    status: "PENDING_HANDOVER",
    statusLabel: statusLabels.PENDING_HANDOVER,
    statusTone: statusTones.PENDING_HANDOVER,

    mode: input.mode,

    asset: {
      id: asset.id,
      code: asset.asset_code,
      name: asset.asset_name,
      category: asset.category_name,
      condition: asset.condition_status,
    },

    createdBy: "Người dùng demo",
    createdAt: formatCreatedAt(),

    current: {
      department: asset.department_name || "Chưa phân bổ",
      custodian: asset.custodian_name || "Chưa có người phụ trách",
      location: asset.location_name || "Chưa cập nhật",
    },

    destination: {
      department: destinationDepartment,
      receiver: destinationPerson.name,
      location: location.name,
    },

    plannedAt: formatDateTime(input.plannedAt),
    reason: input.reason.trim(),

    handover: {
      actualHandoverPerson: null,
      handedOverAt: null,
      conditionAtHandover: null,
      confirmedBy: null,
      confirmedAt: null,
      receiptResult: null,
      conditionAtReceipt: null,
      receiptNote: null,
    },

    reconciliation: null,
  };

  saveTransferRecord(record);

  return record;
}

export function getMockTransferList(): TransferDetailViewModel[] {
  return getStoredTransfers();
}

export function getMockTransferDetail(
  id: string
): TransferDetailViewModel | null {
  return (
    getStoredTransfers().find(
      (item) => item.id === id || item.transferCode === id
    ) ?? null
  );
}

export function updateTransferHandoverPreview(
  id: string,
  input: HandoverPreviewInput
): TransferDetailViewModel | null {
  const current = getMockTransferDetail(id);

  if (!current) return null;

  if (current.status !== "PENDING_HANDOVER") {
    throw new Error("Phiếu không ở trạng thái chờ bàn giao.");
  }

  if (
    !input.actualHandoverPerson.trim() ||
    !input.handedOverAt ||
    !input.conditionAtHandover
  ) {
    throw new Error("Vui lòng nhập đầy đủ thông tin bàn giao.");
  }

  const updated: TransferDetailViewModel = {
    ...updateStatus(current, "PENDING_RECEIPT"),
    handover: {
      ...current.handover,
      actualHandoverPerson: input.actualHandoverPerson.trim(),
      handedOverAt: formatDateTime(input.handedOverAt),
      conditionAtHandover: input.conditionAtHandover,
    },
  };

  persistTransferUpdate(updated);

  return updated;
}

export function completeTransferReceiptPreview(
  id: string,
  input: ReceiptPreviewInput
): TransferDetailViewModel | null {
  const current = getMockTransferDetail(id);

  if (!current) return null;

  if (current.status !== "PENDING_RECEIPT") {
    throw new Error("Phiếu chưa ở trạng thái chờ xác nhận tiếp nhận.");
  }

  if (input.result === "NOT_RECEIVED") {
    return rejectTransferReceiptPreview(id, input);
  }

  if (!input.confirmedBy.trim() || !input.confirmedAt) {
    throw new Error("Vui lòng nhập đầy đủ thông tin xác nhận.");
  }

  const updated: TransferDetailViewModel = {
    ...updateStatus(current, "COMPLETED"),
    handover: {
      ...current.handover,
      confirmedBy: input.confirmedBy.trim(),
      confirmedAt: formatDateTime(input.confirmedAt),
      receiptResult: "Đã tiếp nhận",
      conditionAtReceipt: input.conditionAtReceipt || null,
      receiptNote: input.note || null,
    },
  };

  persistTransferUpdate(updated);
  updateAssetAfterTransfer(updated);

  return updated;
}

export function rejectTransferReceiptPreview(
  id: string,
  input: ReceiptPreviewInput
): TransferDetailViewModel | null {
  const current = getMockTransferDetail(id);

  if (!current) return null;

  if (current.status !== "PENDING_RECEIPT") {
    throw new Error("Phiếu chưa ở trạng thái chờ xác nhận tiếp nhận.");
  }

  if (!input.confirmedBy.trim() || !input.confirmedAt) {
    throw new Error("Vui lòng nhập đầy đủ thông tin xác nhận.");
  }

  const updated: TransferDetailViewModel = {
    ...updateStatus(current, "PENDING_RECONCILIATION"),
    handover: {
      ...current.handover,
      confirmedBy: input.confirmedBy.trim(),
      confirmedAt: formatDateTime(input.confirmedAt),
      receiptResult: "Chưa tiếp nhận",
      conditionAtReceipt: input.conditionAtReceipt || null,
      receiptNote: input.note || null,
    },
  };

  persistTransferUpdate(updated);

  return updated;
}

export function saveTransferReconciliationPreview(
  id: string,
  input: ReconciliationPreviewInput
): TransferDetailViewModel | null {
  const current = getMockTransferDetail(id);

  if (!current) return null;

  if (current.status !== "PENDING_RECONCILIATION") {
    throw new Error("Phiếu không ở trạng thái chờ đối chiếu.");
  }

  if (
    !input.holderName.trim() ||
    !input.locationName.trim() ||
    !input.note.trim() ||
    !input.reconciledBy.trim()
  ) {
    throw new Error("Vui lòng nhập đầy đủ thông tin đối chiếu.");
  }

  const completed = input.result === "RETURNED";

  const updated: TransferDetailViewModel = {
    ...updateStatus(
      current,
      completed ? "COMPLETED" : "PENDING_RECONCILIATION"
    ),
    reconciliation: {
      ...input,
      holderName: input.holderName.trim(),
      locationName: input.locationName.trim(),
      note: input.note.trim(),
      reconciledBy: input.reconciledBy.trim(),
      reconciledAt: formatCreatedAt(),
    },
  };

  persistTransferUpdate(updated);

  if (completed) {
    updateMovementAsset(current.asset.id, {
      department_name: current.current.department,
      custodian_name: current.current.custodian,
      location_name: current.current.location,
      lifecycle_status: "IN_USE",
    });
  }

  return updated;
}

export function cancelTransferPreview(
  id: string
): TransferDetailViewModel | null {
  const current = getMockTransferDetail(id);

  if (!current) return null;

  if (
    current.status === "COMPLETED" ||
    current.status === "CANCELLED"
  ) {
    throw new Error("Không thể hủy phiếu ở trạng thái hiện tại.");
  }

  const updated = updateStatus(current, "CANCELLED");

  persistTransferUpdate(updated);

  return updated;
}
