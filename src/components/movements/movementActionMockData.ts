
import type { UIAsset } from "@/types/asset";
import {
  createMovementId,
  getMovementAssetById,
  getMovementDocuments,
  saveMovementDocument,
  updateMovementAsset,
  upsertMovementAsset,
  type MovementDocumentRecord,
} from "@/components/movements/movementRepository";
import { transferLocations } from "@/components/movements/transferDetailMockData";

export interface RelocatePreviewInput {
  asset: UIAsset;
  locationId: string;
  reason: string;
  confirmedMovedAndNotified: boolean;
}

export interface RetirePreviewInput {
  asset: UIAsset;
  authorityId: string;
  decisionBasis: string;
  reason: string;
  confirmedPhysicalCheck: boolean;
}

export interface RetireAuthorityOption {
  id: string;
  name: string;
}

// Mock options only. Replace with the authorized-user API when BE is available.
export const retireAuthorities: RetireAuthorityOption[] = [
  { id: "AUTH-01", name: "Admin Test" },
  { id: "AUTH-02", name: "Nguyễn Văn A" },
  { id: "AUTH-03", name: "Trần Thị B" },
];

export const relocateLocations = transferLocations;

const OPEN_STATUSES = new Set([
  "PENDING_HANDOVER",
  "PENDING_RECEIPT",
  "REJECTED",
  "PENDING_RECONCILIATION",
]);

function hasOpenMovement(assetId: string): boolean {
  return getMovementDocuments().some(
    (document) =>
      String(document.assetId) === String(assetId) &&
      OPEN_STATUSES.has(document.status)
  );
}

export function getMovementActionWarning(
  asset: UIAsset,
  action: "relocate" | "retire"
): string | null {
  if (hasOpenMovement(String(asset.id))) {
    return "Tài sản đang có phiếu biến động chưa hoàn tất.";
  }

  if (action === "relocate") {
    if (
      asset.lifecycle_status !== "IN_USE" &&
      asset.lifecycle_status !== "IN_STOCK"
    ) {
      return "Chỉ thay đổi vị trí đối với tài sản đang sử dụng hoặc chưa phân bổ.";
    }

    if (!asset.location_name?.trim()) {
      return "Tài sản chưa có vị trí hiện tại để đối chiếu.";
    }

    return null;
  }

  const hasCustodian = Boolean(
    asset.custodian_id || asset.custodian_name?.trim()
  );

  if (asset.lifecycle_status !== "IN_STOCK" || hasCustodian) {
    return "Tài sản phải chưa phân bổ và không có người phụ trách.";
  }

  if (!asset.location_name?.trim()) {
    return "Cần xác minh nơi lưu giữ trước khi ngừng sử dụng.";
  }

  return null;
}

function createDocumentBase(
  asset: UIAsset,
  type: "RELOCATE" | "RETIRE",
  prefix: string,
  departmentName: string | null,
  receiverName: string | null,
  details: unknown
): MovementDocumentRecord {
  const id = createMovementId(prefix);
  const now = new Date().toISOString();

  return {
    id,
    code:
      type === "RELOCATE"
        ? id.replace("RELOCATE-", "VT-")
        : id.replace("RETIRE-", "NSD-"),
    type,
    status: "COMPLETED",
    assetId: String(asset.id),
    assetCode: asset.asset_code,
    assetName: asset.asset_name,
    departmentName,
    receiverName,
    createdBy: "Người dùng demo",
    createdAt: now,
    updatedAt: now,
    details,
  };
}

export function saveRelocatePreview(
  input: RelocatePreviewInput
): MovementDocumentRecord {
  if (!input.asset?.id) {
    throw new Error("Thông tin tài sản không hợp lệ.");
  }

  const warning = getMovementActionWarning(input.asset, "relocate");
  if (warning) throw new Error(warning);

  const location = relocateLocations.find(
    (item) => item.id === input.locationId
  );

  if (!location) {
    throw new Error("Vui lòng chọn vị trí mới hợp lệ.");
  }

  if (!input.reason.trim()) {
    throw new Error("Vui lòng nhập lý do thay đổi vị trí.");
  }

  if (!input.confirmedMovedAndNotified) {
    throw new Error(
      "Vui lòng xác nhận đã di chuyển thực tế và thông báo người phụ trách."
    );
  }

  upsertMovementAsset(input.asset);
  const current = getMovementAssetById(String(input.asset.id));

  if (!current) {
    throw new Error("Không tìm thấy tài sản cần cập nhật.");
  }

  if (current.location_name === location.name) {
    throw new Error("Vị trí mới phải khác vị trí hiện tại.");
  }

  const details = {
    movementType: "RELOCATE" as const,
    asset: {
      id: current.id,
      code: current.asset_code,
      name: current.asset_name,
    },
    previousLocation: {
      id: current.location_id,
      name: current.location_name,
    },
    newLocation: {
      id: location.id,
      name: location.name,
    },
    department: current.department_name,
    custodian: current.custodian_name,
    reason: input.reason.trim(),
    confirmedMovedAndNotified: true,
    createdBy: "Người dùng demo",
    createdAt: new Date().toISOString(),
  };

  updateMovementAsset(String(current.id), {
    // Mock location IDs (LOC-01, LOC-02, ...) are strings,
    // while UIAsset.location_id is a numeric backend ID.
    // Preserve location_id until real location options are integrated.
    location_name: location.name,
  });

  const document = createDocumentBase(
    current,
    "RELOCATE",
    "RELOCATE",
    current.department_name ?? null,
    current.custodian_name ?? null,
    details
  );

  saveMovementDocument(document);
  return document;
}

export function saveRetirePreview(
  input: RetirePreviewInput
): MovementDocumentRecord {
  if (!input.asset?.id) {
    throw new Error("Thông tin tài sản không hợp lệ.");
  }

  const warning = getMovementActionWarning(input.asset, "retire");
  if (warning) throw new Error(warning);

  const authority = retireAuthorities.find(
    (item) => item.id === input.authorityId
  );

  if (!authority) {
    throw new Error("Vui lòng chọn người có thẩm quyền quyết định.");
  }

  if (!input.decisionBasis.trim()) {
    throw new Error("Vui lòng nhập căn cứ hoặc số quyết định.");
  }

  if (!input.reason.trim()) {
    throw new Error("Vui lòng nhập lý do ngừng sử dụng.");
  }

  if (!input.confirmedPhysicalCheck) {
    throw new Error("Vui lòng xác nhận đã đối chiếu thực tế.");
  }

  upsertMovementAsset(input.asset);
  const current = getMovementAssetById(String(input.asset.id));

  if (!current) {
    throw new Error("Không tìm thấy tài sản cần cập nhật.");
  }

  const details = {
    movementType: "RETIRE" as const,
    asset: {
      id: current.id,
      code: current.asset_code,
      name: current.asset_name,
    },
    previous: {
      lifecycleStatus: current.lifecycle_status,
      department: current.department_name,
      custodian: current.custodian_name,
      location: current.location_name,
    },
    authority: {
      id: authority.id,
      name: authority.name,
    },
    decisionBasis: input.decisionBasis.trim(),
    reason: input.reason.trim(),
    confirmedPhysicalCheck: true,
    createdBy: "Người dùng demo",
    createdAt: new Date().toISOString(),
  };

  updateMovementAsset(String(current.id), {
    lifecycle_status: "RETIRED",
  });

  const document = createDocumentBase(
    current,
    "RETIRE",
    "RETIRE",
    current.department_name ?? null,
    current.custodian_name ?? null,
    details
  );

  saveMovementDocument(document);
  return document;
}
