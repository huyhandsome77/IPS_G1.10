/**
 * Định nghĩa TypeScript Interfaces, DTO và Enum dùng chung cho tích hợp FE & BE
 * Dự án: IPS_G1.10 - Security Asset Management System
 * Task: G1GO-14 & G1GO-26 (Trần Nguyễn Hữu Trí)
 */

export type ConditionStatus = "UNKNOWN" | "GOOD" | "DEGRADED" | "BROKEN";

export type LifecycleStatus = "IN_STOCK" | "IN_USE" | "RETIRED" | "LOST";

/**
 * Cấu trúc hiển thị trên tầng Giao diện (Frontend UI - G1GO-24)
 */
export interface UIAsset {
  id: string;
  asset_code: string;
  asset_name: string;

  parent_category: string;
  category_id: number;
  category_name: string;

  model_id: number;
  model_name: string;
  manufacturer: string;

  serial_number: string | null;

  condition_status: ConditionStatus;
  lifecycle_status: LifecycleStatus;

  location_id: number | null;
  location_name: string | null;
  department_id?: number | null;
  department_name: string | null;
  custodian_id?: number | null;
  custodian_name: string | null;

  specifications: Record<string, string>;

  created_by: string;
  created_at: string;

  qr?: {
    assetId: string;
    assetCode: string;
    token: string;
    qrUrl: string;
    imageUrl: string;
    createdAt: string;
  };
}

/**
 * Cấu trúc danh mục Loại thiết bị và Thông số kỹ thuật động dùng cho UI Form & Filter
 */
export interface UICategoryOption {
  id: number;
  code: string;
  parent: string;
  name: string;
  specs: string[];
  required: string[];
  specDefinitionIds: Record<string, string>;
  specLabels: Record<string, string>;
}

/**
 * Cấu trúc Model thiết bị dùng cho UI Form
 */
export interface UIModelOption {
  id: number;
  categoryId: number;
  code: string | null;
  name: string;
  manufacturer: string;
}

/**
 * Cấu trúc Vị trí / Đơn vị / Người phụ trách dùng cho UI Form & Filter
 */
export interface UILocationOption {
  id: number;
  name: string;
}

export interface UIDepartmentOption {
  id: string;
  name: string;
}

export interface UICustodianOption {
  id: string;
  name: string;
}

/**
 * Cấu trúc DTO trả về từ Backend Route Handlers (/api/assets)
 */
export interface ApiAssetSpecificationDto {
  definitionId: string;
  key: string;
  label: string;
  dataType: string;
  unit: string | null;
  value: string | null;
}

export interface ApiAssetResponseDto {
  id: string;
  assetCode: string;
  assetName: string;
  serialNumber: string | null;
  description: string | null;
  lifecycleStatus: string;
  conditionStatus: string;
  receivedDate: string | null;
  warrantyExpiryDate: string | null;
  departmentId: string | null;
  departmentName?: string | null;
  locationId: string | null;
  locationName?: string | null;
  custodianId: string | null;
  custodianName?: string | null;
  createdBy: string;
  createdByName?: string | null;
  model: {
    id: string;
    modelCode: string | null;
    modelName: string;
    manufacturerName?: string | null;
    category: {
      id: string;
      categoryCode: string;
      categoryName: string;
      parentId?: string | null;
      parentCategoryName?: string | null;
    };
  };
  specifications: ApiAssetSpecificationDto[];
  createdAt: string;
  updatedAt: string;
  qr?: {
    assetId: string;
    assetCode: string;
    token: string;
    qrUrl: string;
    imageUrl: string;
    createdAt: string;
  };
}

/**
 * Cấu trúc Payload gửi lên POST /api/assets
 */
export interface ApiCreateAssetRequestDto {
  modelId: string;
  assetCode: string;
  assetName: string;
  serialNumber?: string | null;
  description?: string | null;
  conditionStatus?: ConditionStatus;
  locationId?: string | null;
  receivedDate?: string | null;
  warrantyExpiryDate?: string | null;
  specifications: Array<{
    definitionId: string;
    value: string | number | boolean;
  }>;
}

/**
 * Cấu trúc DTO danh mục từ GET /api/categories?includeSpecs=true
 */
export interface ApiCategorySpecDefinitionDto {
  id: string;
  categoryId: string;
  key: string;
  label: string;
  dataType: string;
  unit: string | null;
  isRequired: boolean;
}

export interface ApiCategoryDto {
  id: string;
  parentId: string | null;
  categoryCode: string;
  categoryName: string;
  isActive: boolean;
  specDefinitions?: ApiCategorySpecDefinitionDto[];
}

/**
 * Cấu trúc DTO Model từ GET /api/models
 */
export interface ApiModelDto {
  id: string;
  categoryId: string;
  manufacturerId: string | null;
  modelCode: string | null;
  modelName: string;
  isActive: boolean;
  category: {
    id: string;
    categoryCode: string;
    categoryName: string;
    isActive: boolean;
  };
  manufacturer: {
    id: string;
    manufacturerName: string;
    isActive: boolean;
  } | null;
}

/**
 * Cấu trúc chuẩn gói phản hồi từ Backend
 */
export interface ApiSuccessEnvelope<T> {
  success: true;
  message: string;
  data: T;
}

export interface ApiErrorEnvelope {
  success: false;
  message: string;
  error: {
    code: string;
    field: string | null;
    details: unknown;
  };
}

export type ApiEnvelope<T> = ApiSuccessEnvelope<T> | ApiErrorEnvelope;

/**
 * Lỗi chuẩn hóa cho tầng giao diện bắt và hiển thị field_errors (400 / 409 / 404)
 */
export class AssetApiClientError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly field: string | null;
  public readonly fieldErrors: Record<string, string>;

  constructor(
    message: string,
    statusCode: number,
    code: string,
    field: string | null = null,
    fieldErrors: Record<string, string> = {}
  ) {
    super(message);
    this.name = "AssetApiClientError";
    this.statusCode = statusCode;
    this.code = code;
    this.field = field;
    this.fieldErrors = fieldErrors;
  }
}
