export interface RawSpecificationInput {
  definitionId: string | number;
  value: string | number | boolean;
}

export interface CreateAssetInput {
  modelId: string | number;
  assetCode: string;
  assetName: string;
  serialNumber?: string | null;
  description?: string | null;
  conditionStatus?: string;
  locationId?: string | number | null;
  receivedDate?: string | null;
  warrantyExpiryDate?: string | null;
  specifications?: RawSpecificationInput[];
}

export interface ValidatedSpecificationItem {
  definitionId: string;
  value: string | number | boolean;
}

export interface ValidatedCreateAssetDto {
  modelId: string;
  assetCode: string;
  assetName: string;
  serialNumber: string | null;
  description: string | null;
  conditionStatus?: string;
  locationId?: string | null;
  receivedDate: string | null;
  warrantyExpiryDate: string | null;
  specifications: ValidatedSpecificationItem[];
}

export interface ValidatedUpdateAssetDto {
  assetName?: string;
  serialNumber?: string | null;
  description?: string | null;
  receivedDate?: string | null;
  warrantyExpiryDate?: string | null;
  conditionStatus?: string;
  specifications?: ValidatedSpecificationItem[];
}

export interface NormalizedSpecification {
  definitionId: bigint;
  normalizedValueText: string;
}

export interface AssetSpecificationResponseDto {
  definitionId: string;
  key: string;
  label: string;
  dataType: string;
  unit: string | null;
  value: string | null;
}

export interface AssetCategoryResponseDto {
  id: string;
  categoryCode: string;
  categoryName: string;
  parentId?: string | null;
  parentCategoryName?: string | null;
}

export interface AssetModelResponseDto {
  id: string;
  modelCode: string | null;
  modelName: string;
  manufacturerName?: string | null;
  category: AssetCategoryResponseDto;
}

export interface AssetResponseDto {
  qr?: import("../asset-qr/qr.types").QrMetadata;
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
  model: AssetModelResponseDto;
  specifications: AssetSpecificationResponseDto[];
  createdAt: string;
  updatedAt: string;
}

export interface DeleteAssetResponseDto {
  id: string;
  deletedAt: string;
}

export interface AssetSearchResponseDto extends AssetResponseDto {
  allocationStatus: "UNALLOCATED" | "PENDING_RECEIPT" | "ALLOCATED";
  assignmentStartedAt: string | null;
}
