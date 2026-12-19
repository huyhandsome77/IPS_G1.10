import type { UIAsset, LifecycleStatus } from "@/types/asset";

// Dùng lại thông tin tài sản bên FR01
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

// Khổ tem tính bằng mm, tạm dùng 50x40 để test giao diện
export interface QRPrintConfig {
  width: number;
  height: number;
}