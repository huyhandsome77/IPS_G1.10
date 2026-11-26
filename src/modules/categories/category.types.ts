export interface SpecDefinitionDto {
  id: string;
  categoryId: string;
  key: string;
  label: string;
  dataType: string;
  unit: string | null;
  isRequired: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CategoryModelSummaryDto {
  id: string;
  modelCode: string | null;
  modelName: string;
  isActive: boolean;
}

export interface CategoryDto {
  id: string;
  parentId: string | null;
  categoryCode: string;
  categoryName: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  specDefinitions?: SpecDefinitionDto[];
  models?: CategoryModelSummaryDto[];
}

export interface CategoryDetailDto extends CategoryDto {
  specDefinitions: SpecDefinitionDto[];
  models: CategoryModelSummaryDto[];
}

export interface CreateSpecDefinitionDto {
  key: string;
  label: string;
  dataType: "STRING" | "NUMBER" | "BOOLEAN" | "DATE";
  unit?: string | null;
  isRequired?: boolean;
}

export interface CreateCategoryDto {
  categoryCode: string;
  categoryName: string;
  parentId?: string | null;
  isActive?: boolean;
  specDefinitions?: CreateSpecDefinitionDto[];
}

export interface CategoryQueryFilter {
  isActive?: boolean;
  includeSpecs?: boolean;
  includeModels?: boolean;
}
