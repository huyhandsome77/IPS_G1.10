import type { SpecDefinitionDto } from "../categories/category.types";

export interface ModelCategoryDto {
  id: string;
  categoryCode: string;
  categoryName: string;
  isActive: boolean;
}

export interface ModelManufacturerDto {
  id: string;
  manufacturerName: string;
  isActive: boolean;
}

export interface ModelDto {
  id: string;
  categoryId: string;
  manufacturerId: string | null;
  modelCode: string | null;
  modelName: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  category: ModelCategoryDto;
  manufacturer: ModelManufacturerDto | null;
}

export interface ModelDetailDto extends ModelDto {
  specDefinitions: SpecDefinitionDto[];
}

export interface CreateModelDto {
  categoryId: string;
  manufacturerId?: string | null;
  modelCode?: string | null;
  modelName: string;
  isActive?: boolean;
}

export interface ModelQueryFilter {
  categoryId?: bigint;
  isActive?: boolean;
  search?: string;
}
