import { Prisma } from "@prisma/client";
import { BadRequestError, ConflictError, NotFoundError } from "../../lib/errors";
import { assertCatalogAuthorization, type CatalogAuthorization } from "../../lib/security/catalog-authorization";
import {
  CATEGORY_ERROR_CODES,
  BIGINT_STRING_REGEX,
  POSTGRES_MAX_BIGINT,
} from "./category.constants";
import { categoryRepository, CategoryRepository } from "./category.repository";
import type {
  CategoryDetailDto,
  CategoryDto,
  CategoryQueryFilter,
  CreateCategoryDto,
  SpecDefinitionDto,
  CategoryModelSummaryDto,
} from "./category.types";

type CategoryWithRelations = Prisma.AssetCategoryGetPayload<{
  include: {
    specDefinitions: true;
    models: {
      select: {
        id: true;
        modelCode: true;
        modelName: true;
        isActive: true;
      };
    };
  };
}>;

export class CategoryService {
  constructor(private readonly repository: CategoryRepository = categoryRepository) {}

  private parseBigIntId(idStr: string): bigint {
    if (!BIGINT_STRING_REGEX.test(idStr)) {
      throw new BadRequestError(
        `ID danh mục "${idStr}" không hợp lệ. Phải là số nguyên dương.`,
        CATEGORY_ERROR_CODES.INVALID_CATEGORY_ID
      );
    }

    try {
      const parsed = BigInt(idStr);
      if (parsed > POSTGRES_MAX_BIGINT) {
        throw new BadRequestError(
          `ID danh mục vượt quá giá trị số nguyên tối đa cho phép.`,
          CATEGORY_ERROR_CODES.INVALID_CATEGORY_ID
        );
      }
      return parsed;
    } catch {
      throw new BadRequestError(
        `ID danh mục không hợp lệ.`,
        CATEGORY_ERROR_CODES.INVALID_CATEGORY_ID
      );
    }
  }

  private mapCategoryDto(entity: CategoryWithRelations): CategoryDto {
    const dto: CategoryDto = {
      id: entity.id.toString(),
      parentId: entity.parentId ? entity.parentId.toString() : null,
      categoryCode: entity.categoryCode,
      categoryName: entity.categoryName,
      isActive: entity.isActive,
      createdAt: entity.createdAt.toISOString(),
      updatedAt: entity.updatedAt.toISOString(),
    };

    if (entity.specDefinitions) {
      dto.specDefinitions = entity.specDefinitions.map((spec): SpecDefinitionDto => ({
        id: spec.id.toString(),
        categoryId: spec.categoryId.toString(),
        key: spec.key,
        label: spec.label,
        dataType: spec.dataType,
        unit: spec.unit,
        isRequired: spec.isRequired,
        createdAt: spec.createdAt.toISOString(),
        updatedAt: spec.updatedAt.toISOString(),
      }));
    }

    if (entity.models) {
      dto.models = entity.models.map((m): CategoryModelSummaryDto => ({
        id: m.id.toString(),
        modelCode: m.modelCode,
        modelName: m.modelName,
        isActive: m.isActive,
      }));
    }

    return dto;
  }

  async getCategories(
    filter: CategoryQueryFilter,
    authorization: CatalogAuthorization<"category.read">
  ): Promise<CategoryDto[]> {
    assertCatalogAuthorization(authorization, "category.read");
    const categories = await this.repository.findAll(filter);
    return (categories as CategoryWithRelations[]).map((cat) => this.mapCategoryDto(cat));
  }

  async getCategoryById(
    idStr: string,
    authorization: CatalogAuthorization<"category.read">
  ): Promise<CategoryDetailDto> {
    assertCatalogAuthorization(authorization, "category.read");
    const id = this.parseBigIntId(idStr);
    const category = await this.repository.findById(id);

    if (!category) {
      throw new NotFoundError(
        `Không tìm thấy danh mục với ID "${idStr}".`,
        CATEGORY_ERROR_CODES.CATEGORY_NOT_FOUND
      );
    }

    return this.mapCategoryDto(category as CategoryWithRelations) as CategoryDetailDto;
  }

  async createCategory(
    dto: CreateCategoryDto,
    authorization: CatalogAuthorization<"category.create">
  ): Promise<CategoryDetailDto> {
    assertCatalogAuthorization(authorization, "category.create");
    // 1. Check duplicate categoryCode
    const existing = await this.repository.findByCode(dto.categoryCode);
    if (existing) {
      throw new ConflictError(
        `Mã danh mục "${dto.categoryCode}" đã tồn tại trên hệ thống.`,
        CATEGORY_ERROR_CODES.CATEGORY_CODE_DUPLICATE
      );
    }

    // 2. Validate parent category if specified
    if (dto.parentId) {
      const parentId = this.parseBigIntId(dto.parentId);
      const parent = await this.repository.findById(parentId);
      if (!parent) {
        throw new NotFoundError(
          `Danh mục cha với ID "${dto.parentId}" không tồn tại.`,
          CATEGORY_ERROR_CODES.PARENT_CATEGORY_NOT_FOUND
        );
      }
      if (!parent.isActive) {
        throw new BadRequestError(
          `Danh mục cha "${parent.categoryName}" đang bị vô hiệu hóa.`,
          CATEGORY_ERROR_CODES.PARENT_CATEGORY_INACTIVE
        );
      }
    }

    const created = await this.repository.create(dto);
    return this.mapCategoryDto(created as CategoryWithRelations) as CategoryDetailDto;
  }
}

export const categoryService = new CategoryService();
