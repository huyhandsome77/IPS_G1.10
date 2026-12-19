import type {
  AssetResponseDto,
  AssetSpecificationResponseDto,
} from "./asset.types";

export interface CompleteAssetEntity {
  qrMetadata?: import("../asset-qr/qr.types").QrMetadata;
  id: bigint;
  assetCode: string;
  assetName: string;
  serialNumber: string | null;
  description: string | null;
  lifecycleStatus: string;
  conditionStatus: string;
  receivedDate: Date | null;
  warrantyExpiryDate: Date | null;
  departmentId: bigint | null;
  locationId: bigint | null;
  custodianId: bigint | null;
  createdBy: bigint;
  createdAt: Date;
  updatedAt: Date;
  department?: {
    id: bigint;
    departmentName: string;
  } | null;
  location?: {
    id: bigint;
    locationName: string;
  } | null;
  custodian?: {
    id: bigint;
    fullName: string;
  } | null;
  creator?: {
    id: bigint;
    fullName: string;
  } | null;
  model: {
    id: bigint;
    modelCode: string | null;
    modelName: string;
    manufacturer?: {
      id: bigint;
      manufacturerName: string;
    } | null;
    category: {
      id: bigint;
      categoryCode: string;
      categoryName: string;
      parentId?: bigint | null;
      parent?: {
        id: bigint;
        categoryName: string;
      } | null;
    };
  };
  specifications: Array<{
    id: bigint;
    definitionId: bigint;
    valueText: string | null;
    definition: {
      id: bigint;
      key: string;
      label: string;
      dataType: string;
      unit: string | null;
    };
  }>;
}

/**
 * Converts a Date object to YYYY-MM-DD string representation.
 */
function formatDateOnly(date: Date | null): string | null {
  if (!date) return null;
  return date.toISOString().split("T")[0];
}

/**
 * Maps a full Prisma Asset entity to the public AssetResponseDto,
 * safely serializing all BigInt identifiers into string format.
 */
export function mapAssetEntityToDto(entity: CompleteAssetEntity): AssetResponseDto {
  const specifications: AssetSpecificationResponseDto[] = (
    entity.specifications || []
  ).map((spec) => ({
    definitionId: spec.definitionId.toString(),
    key: spec.definition.key,
    label: spec.definition.label,
    dataType: spec.definition.dataType,
    unit: spec.definition.unit,
    value: spec.valueText,
  }));

  return {
    id: entity.id.toString(),
    assetCode: entity.assetCode,
    assetName: entity.assetName,
    serialNumber: entity.serialNumber,
    description: entity.description,
    lifecycleStatus: entity.lifecycleStatus,
    conditionStatus: entity.conditionStatus,
    receivedDate: formatDateOnly(entity.receivedDate),
    warrantyExpiryDate: formatDateOnly(entity.warrantyExpiryDate),
    departmentId: entity.departmentId ? entity.departmentId.toString() : null,
    departmentName: entity.department?.departmentName ?? null,
    locationId: entity.locationId ? entity.locationId.toString() : null,
    locationName: entity.location?.locationName ?? null,
    custodianId: entity.custodianId ? entity.custodianId.toString() : null,
    custodianName: entity.custodian?.fullName ?? null,
    createdBy: entity.createdBy.toString(),
    createdByName: entity.creator?.fullName ?? null,
    model: {
      id: entity.model.id.toString(),
      modelCode: entity.model.modelCode,
      modelName: entity.model.modelName,
      manufacturerName: entity.model.manufacturer?.manufacturerName ?? null,
      category: {
        id: entity.model.category.id.toString(),
        categoryCode: entity.model.category.categoryCode,
        categoryName: entity.model.category.categoryName,
        parentId: entity.model.category.parentId
          ? entity.model.category.parentId.toString()
          : null,
        parentCategoryName: entity.model.category.parent?.categoryName ?? null,
      },
    },
    specifications,
    createdAt: entity.createdAt.toISOString(),
    updatedAt: entity.updatedAt.toISOString(),
  };
}

