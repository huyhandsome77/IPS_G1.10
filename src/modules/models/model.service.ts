import { Prisma } from "@prisma/client";
import { BadRequestError, ConflictError, NotFoundError } from "../../lib/errors";
import { assertCatalogAuthorization, type CatalogAuthorization } from "../../lib/security/catalog-authorization";
import {
  MODEL_ERROR_CODES,
  BIGINT_STRING_REGEX,
  POSTGRES_MAX_BIGINT,
} from "./model.constants";
import { modelRepository, ModelRepository } from "./model.repository";
import { categoryRepository, CategoryRepository } from "../categories/category.repository";
import type {
  CreateModelDto,
  ModelDetailDto,
  ModelDto,
  ModelQueryFilter,
} from "./model.types";
import type { SpecDefinitionDto } from "../categories/category.types";

type ModelWithRelations = Prisma.AssetModelGetPayload<{
  include: {
    category: {
      include: {
        specDefinitions: true;
      };
    };
    manufacturer: true;
  };
}>;

export class ModelService {
  constructor(
    private readonly repository: ModelRepository = modelRepository,
    private readonly categoryRepo: CategoryRepository = categoryRepository
  ) {}

  public parseBigIntId(idStr: string): bigint {
    if (!BIGINT_STRING_REGEX.test(idStr)) {
      throw new BadRequestError(
        `ID "${idStr}" không hợp lệ. Phải là số nguyên dương.`,
        MODEL_ERROR_CODES.INVALID_MODEL_ID
      );
    }

    try {
      const parsed = BigInt(idStr);
      if (parsed > POSTGRES_MAX_BIGINT) {
        throw new BadRequestError(
          `ID vượt quá giá trị số nguyên tối đa cho phép.`,
          MODEL_ERROR_CODES.INVALID_MODEL_ID
        );
      }
      return parsed;
    } catch {
      throw new BadRequestError(
        `ID không hợp lệ.`,
        MODEL_ERROR_CODES.INVALID_MODEL_ID
      );
    }
  }

  private mapModelDto(entity: ModelWithRelations): ModelDto {
    return {
      id: entity.id.toString(),
      categoryId: entity.categoryId.toString(),
      manufacturerId: entity.manufacturerId ? entity.manufacturerId.toString() : null,
      modelCode: entity.modelCode,
      modelName: entity.modelName,
      isActive: entity.isActive,
      createdAt: entity.createdAt.toISOString(),
      updatedAt: entity.updatedAt.toISOString(),
      category: {
        id: entity.category.id.toString(),
        categoryCode: entity.category.categoryCode,
        categoryName: entity.category.categoryName,
        isActive: entity.category.isActive,
      },
      manufacturer: entity.manufacturer
        ? {
            id: entity.manufacturer.id.toString(),
            manufacturerName: entity.manufacturer.manufacturerName,
            isActive: entity.manufacturer.isActive,
          }
        : null,
    };
  }

  async getModels(
    query: { categoryId?: string; isActive?: boolean; search?: string },
    authorization: CatalogAuthorization<"model.read">
  ): Promise<ModelDto[]> {
    assertCatalogAuthorization(authorization, "model.read");
    const filter: ModelQueryFilter = {};

    if (query.categoryId) {
      filter.categoryId = this.parseBigIntId(query.categoryId);
    }

    if (typeof query.isActive === "boolean") {
      filter.isActive = query.isActive;
    }

    if (query.search) {
      filter.search = query.search;
    }

    const models = await this.repository.findAll(filter);
    return (models as unknown as ModelWithRelations[]).map((m) => this.mapModelDto(m));
  }

  private async loadModelDetailById(id: bigint, rawId: string): Promise<ModelDetailDto> {
    const model = await this.repository.findById(id);

    if (!model) {
      throw new NotFoundError(
        `Không tìm thấy mẫu tài sản với ID "${rawId}".`,
        MODEL_ERROR_CODES.MODEL_NOT_FOUND
      );
    }

    const typedModel = model as ModelWithRelations;
    const baseDto = this.mapModelDto(typedModel);
    const specDefinitions: SpecDefinitionDto[] = (
      typedModel.category.specDefinitions || []
    ).map((spec): SpecDefinitionDto => ({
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

    return {
      ...baseDto,
      specDefinitions,
    };
  }

  async getModelById(
    idStr: string,
    authorization: CatalogAuthorization<"model.read">
  ): Promise<ModelDetailDto> {
    assertCatalogAuthorization(authorization, "model.read");
    const id = this.parseBigIntId(idStr);
    return this.loadModelDetailById(id, idStr);
  }

  async createModel(
    dto: CreateModelDto,
    authorization: CatalogAuthorization<"model.create">
  ): Promise<ModelDetailDto> {
    assertCatalogAuthorization(authorization, "model.create");
    // 1. Verify Category exists and is active
    const categoryId = this.parseBigIntId(dto.categoryId);
    const category = await this.categoryRepo.findById(categoryId);

    if (!category) {
      throw new NotFoundError(
        `Không tìm thấy danh mục với ID "${dto.categoryId}".`,
        MODEL_ERROR_CODES.CATEGORY_NOT_FOUND
      );
    }

    if (!category.isActive) {
      throw new BadRequestError(
        `Danh mục "${category.categoryName}" đang bị vô hiệu hóa. Không thể thêm mẫu tài sản mới.`,
        MODEL_ERROR_CODES.CATEGORY_INACTIVE
      );
    }

    // 2. If modelCode is provided, check uniqueness within manufacturer
    if (dto.modelCode) {
      const mfgId = dto.manufacturerId ? BigInt(dto.manufacturerId) : null;
      const existing = await this.repository.findByCodeAndManufacturer(
        dto.modelCode,
        mfgId
      );
      if (existing) {
        throw new ConflictError(
          `Mã mẫu tài sản "${dto.modelCode}" đã tồn tại cho nhà sản xuất này.`,
          MODEL_ERROR_CODES.MODEL_CODE_DUPLICATE
        );
      }
    }

    const created = await this.repository.create(dto);
    return this.loadModelDetailById(created.id, created.id.toString());
  }
}

export const modelService = new ModelService();
