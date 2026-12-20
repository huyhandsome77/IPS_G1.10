import type { UIAsset, LifecycleStatus } from "@/types/asset";

// Dùng lại thông tin tài sản từ FR-01
export type QRAsset = Pick<
  UIAsset,
  | "id"
  | "asset_code"
  | "asset_name"
  | "parent_category"
  | "category_id"
  | "category_name"
  | "model_id"
  | "model_name"
  | "lifecycle_status"
> & {
  serial_number?: string | null;
  location_name?: string | null;
  department_name?: string | null;
  custodian_name?: string | null;
  image_url?: string | null;
};

export interface QRMetadata {
  assetId: string;
  assetCode: string;
  token: string;
  qrUrl: string;
  imageUrl: string;
  createdAt: string;
}

export interface QRLabel {
  asset: QRAsset;
  metadata: QRMetadata;
  imageSrc: string;
}

export interface QRResolveResult {
  assetId: string;
  assetCode: string;
}

export interface QRFilter {
  keyword: string;
  category: string;
  status: LifecycleStatus | "";
}

export type QRLookupStatus =
  | "idle"
  | "loading"
  | "success"
  | "invalid"
  | "forbidden"
  | "error";

export type QRCameraStatus =
  | "idle"
  | "starting"
  | "scanning"
  | "denied"
  | "unavailable"
  | "error";

export interface QRPermissions {
  canViewQR: boolean;
  canScanQR: boolean;
}

// Khổ tem đề xuất theo BA-03 (tính bằng mm)
export interface QRPrintConfig {
  width: number;
  height: number;
}
