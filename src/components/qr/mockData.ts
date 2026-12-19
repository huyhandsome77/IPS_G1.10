import type { QRAsset, QRResolveResult } from "./qrTypes";

export const mockQRAssets: QRAsset[] = [
  {
    id: "101",
    asset_code: "TS-0001",
    asset_name: "Camera IP Hikvision",
    parent_category: "Thiết bị giám sát",
    category_id: 1,
    category_name: "Camera IP",
    model_id: 1,
    model_name: "Hikvision DS-2CD",
    lifecycle_status: "IN_USE",
    image_url: null,
  },
  {
    id: "102",
    asset_code: "TS-0002",
    asset_name: "Camera PTZ Dahua",
    parent_category: "Thiết bị giám sát",
    category_id: 2,
    category_name: "Camera PTZ",
    model_id: 2,
    model_name: "Dahua SD6",
    lifecycle_status: "IN_USE",
    image_url: null,
  },
  {
    id: "103",
    asset_code: "TS-0003",
    asset_name: "Cảm biến chuyển động",
    parent_category: "Thiết bị cảnh báo",
    category_id: 3,
    category_name: "Cảm biến",
    model_id: 3,
    model_name: "PIR-01",
    lifecycle_status: "IN_USE",
    image_url: null,
  },
  {
    id: "104",
    asset_code: "TS-0004",
    asset_name: "Máy chủ Dell R740",
    parent_category: "Thiết bị xử lý và lưu trữ",
    category_id: 4,
    category_name: "Máy chủ",
    model_id: 4,
    model_name: "Dell PowerEdge R740",
    lifecycle_status: "IN_USE",
    image_url: null,
  },
  {
    id: "105",
    asset_code: "TS-0005",
    asset_name: "Bộ đàm Motorola",
    parent_category: "Thiết bị liên lạc",
    category_id: 5,
    category_name: "Bộ đàm",
    model_id: 5,
    model_name: "Motorola CP1660",
    lifecycle_status: "IN_STOCK",
    image_url: null,
  },
  {
    id: "106",
    asset_code: "TS-0006",
    asset_name: "Switch Cisco",
    parent_category: "Thiết bị mạng",
    category_id: 6,
    category_name: "Switch",
    model_id: 6,
    model_name: "Cisco Catalyst 2960",
    lifecycle_status: "IN_USE",
    image_url: null,
  },
  {
    id: "107",
    asset_code: "TS-0007",
    asset_name: "Camera IP ngừng sử dụng",
    parent_category: "Thiết bị giám sát",
    category_id: 1,
    category_name: "Camera IP",
    model_id: 1,
    model_name: "Hikvision DS-2CD",
    lifecycle_status: "RETIRED",
    image_url: null,
  },
];

// Giữ token cố định để tem đã in vẫn tra cứu được khi tải lại trang.
export const mockQRReferences: Record<string, QRResolveResult> = {
  "c73d5b89-2b76-4b50-987a-0e2a913f3f01": {
    assetId: "101",
    assetCode: "TS-0001",
  },
  "c73d5b89-2b76-4b50-987a-0e2a913f3f02": {
    assetId: "102",
    assetCode: "TS-0002",
  },
  "c73d5b89-2b76-4b50-987a-0e2a913f3f03": {
    assetId: "103",
    assetCode: "TS-0003",
  },
  "c73d5b89-2b76-4b50-987a-0e2a913f3f04": {
    assetId: "104",
    assetCode: "TS-0004",
  },
  "c73d5b89-2b76-4b50-987a-0e2a913f3f05": {
    assetId: "105",
    assetCode: "TS-0005",
  },
  "c73d5b89-2b76-4b50-987a-0e2a913f3f06": {
    assetId: "106",
    assetCode: "TS-0006",
  },
  "c73d5b89-2b76-4b50-987a-0e2a913f3f07": {
    assetId: "107",
    assetCode: "TS-0007",
  },
};

// Dùng riêng để kiểm tra giao diện lỗi.
export const mockQRScenarios = {
  forbiddenToken: "c73d5b89-2b76-4b50-987a-0e2a913f3f08",
  deletedToken: "c73d5b89-2b76-4b50-987a-0e2a913f3f09",
  unknownToken: "c73d5b89-2b76-4b50-987a-0e2a913f3f10",
} as const;