import { Prisma } from "@prisma/client";
import {
  AppError,
  BadRequestError,
  ConflictError,
  NotFoundError,
} from "../../lib/errors";
import {
  ASSET_ERROR_CODES,
  POSTGRES_MAX_BIGINT,
} from "./asset.constants";
import { mapAssetEntityToDto } from "./asset.mapper";
import {
  AssetRepository,
  assetRepository as defaultRepository,
} from "./asset.repository";
import { isValidCalendarDate } from "./asset.schema";
import type {
  AssetResponseDto,
  NormalizedSpecification,
  ValidatedCreateAssetDto,
  ValidatedSpecificationItem,
} from "./asset.types";

export class AssetService {
  constructor(
    private readonly repository: AssetRepository = defaultRepository
  ) {}

  /**
   * Normalizes and validates a single specification value against its definition.
   */
  private normalizeSpecificationValue(
    item: ValidatedSpecificationItem,
    definition: {
      id: bigint;
      key: string;
      label: string;
      dataType: string;
      isRequired: boolean;
    }
  ): string {
    const rawVal = item.value;

    // 1. Check for null or undefined
    if (rawVal === null || rawVal === undefined) {
      throw new BadRequestError(
        `Giá trị thông số kỹ thuật "${definition.label}" không được để trống khi đã gửi kèm.`,
        ASSET_ERROR_CODES.INVALID_SPECIFICATION_VALUE
      );
    }

    const dataType = definition.dataType.toUpperCase();

    switch (dataType) {
      case "STRING": {
        if (typeof rawVal === "boolean") {
          throw new BadRequestError(
            `Thông số "${definition.label}" yêu cầu kiểu chuỗi, không chấp nhận boolean.`,
            ASSET_ERROR_CODES.INVALID_SPECIFICATION_VALUE
          );
        }
        const str = String(rawVal).trim();
        if (str.length === 0) {
          throw new BadRequestError(
            `Thông số "${definition.label}" không được là chuỗi rỗng.`,
            ASSET_ERROR_CODES.INVALID_SPECIFICATION_VALUE
          );
        }
        return str;
      }

      case "NUMBER": {
        // Prevent boolean from being converted to 1 or 0
        if (typeof rawVal === "boolean") {
          throw new BadRequestError(
            `Thông số "${definition.label}" yêu cầu kiểu số, không chấp nhận boolean.`,
            ASSET_ERROR_CODES.INVALID_SPECIFICATION_VALUE
          );
        }

        // Prevent empty string or whitespace from becoming 0
        if (typeof rawVal === "string") {
          const trimmed = rawVal.trim();
          if (trimmed.length === 0) {
            throw new BadRequestError(
              `Thông số "${definition.label}" không được là chuỗi rỗng.`,
              ASSET_ERROR_CODES.INVALID_SPECIFICATION_VALUE
            );
          }
          if (!/^-?\d+(\.\d+)?$/.test(trimmed)) {
            throw new BadRequestError(
              `Thông số "${definition.label}" không phải định dạng số hợp lệ.`,
              ASSET_ERROR_CODES.INVALID_SPECIFICATION_VALUE
            );
          }
          const num = Number(trimmed);
          if (!Number.isFinite(num) || Number.isNaN(num)) {
            throw new BadRequestError(
              `Thông số "${definition.label}" không phải là số hợp lệ.`,
              ASSET_ERROR_CODES.INVALID_SPECIFICATION_VALUE
            );
          }
          // Canonical string representation
          return String(num);
        }

        if (typeof rawVal === "number") {
          if (!Number.isFinite(rawVal) || Number.isNaN(rawVal)) {
            throw new BadRequestError(
              `Thông số "${definition.label}" không phải là số hữu hạn hợp lệ.`,
              ASSET_ERROR_CODES.INVALID_SPECIFICATION_VALUE
            );
          }
          return String(rawVal);
        }

        throw new BadRequestError(
          `Thông số "${definition.label}" không phải kiểu số hợp lệ.`,
          ASSET_ERROR_CODES.INVALID_SPECIFICATION_VALUE
        );
      }

      case "BOOLEAN": {
        if (typeof rawVal === "boolean") {
          return rawVal ? "true" : "false";
        }
        if (typeof rawVal === "string") {
          const lower = rawVal.trim().toLowerCase();
          if (lower === "true") return "true";
          if (lower === "false") return "false";
        }
        // Disallow 1, 0, "yes", "no", empty string, etc.
        throw new BadRequestError(
          `Thông số "${definition.label}" chỉ chấp nhận true hoặc false.`,
          ASSET_ERROR_CODES.INVALID_SPECIFICATION_VALUE
        );
      }

      case "DATE": {
        if (typeof rawVal !== "string") {
          throw new BadRequestError(
            `Thông số "${definition.label}" phải là chuỗi ngày định dạng YYYY-MM-DD.`,
            ASSET_ERROR_CODES.INVALID_SPECIFICATION_VALUE
          );
        }
        const trimmed = rawVal.trim();
        if (!isValidCalendarDate(trimmed)) {
          throw new BadRequestError(
            `Thông số "${definition.label}" không phải là ngày hợp lệ trên lịch (định dạng YYYY-MM-DD).`,
            ASSET_ERROR_CODES.INVALID_SPECIFICATION_VALUE
          );
        }
        return trimmed;
      }

      default:
        return String(rawVal).trim();
    }
  }

  /**
   * Main business flow for creating a new Asset profile.
   */
  async createAsset(
    dto: ValidatedCreateAssetDto,
    userId: bigint
  ): Promise<AssetResponseDto> {
    const modelId = BigInt(dto.modelId);

    // 1. Query Model, Category, and Specification Definitions
    const model = await this.repository.findModelWithCategoryAndDefinitions(
      modelId
    );

    if (!model) {
      throw new NotFoundError(
        `Model với ID ${dto.modelId} không tồn tại trong hệ thống.`,
        ASSET_ERROR_CODES.MODEL_NOT_FOUND
      );
    }

    if (!model.isActive) {
      throw new BadRequestError(
        `Model "${model.modelName}" đang bị vô hiệu hóa.`,
        ASSET_ERROR_CODES.MODEL_INACTIVE
      );
    }

    if (!model.category || !model.category.isActive) {
      throw new BadRequestError(
        `Danh mục của Model đang bị vô hiệu hóa.`,
        ASSET_ERROR_CODES.CATEGORY_INACTIVE
      );
    }

    // 2. Validate Specifications against Category Definitions
    const categoryDefinitions = model.category.specDefinitions || [];
    const definitionMap = new Map<string, (typeof categoryDefinitions)[0]>();
    for (const def of categoryDefinitions) {
      definitionMap.set(def.id.toString(), def);
    }

    const seenDefinitionIds = new Set<string>();
    const normalizedSpecs: NormalizedSpecification[] = [];

    for (const specItem of dto.specifications) {
      const defIdStr = specItem.definitionId;

      // Check duplicate definition IDs in request
      if (seenDefinitionIds.has(defIdStr)) {
        throw new BadRequestError(
          `Trùng lặp definitionId "${defIdStr}" trong danh sách specifications.`,
          ASSET_ERROR_CODES.DUPLICATE_SPECIFICATION_DEFINITION
        );
      }
      seenDefinitionIds.add(defIdStr);

      // Check category membership
      const definition = definitionMap.get(defIdStr);
      if (!definition) {
        throw new BadRequestError(
          `Thông số kỹ thuật ID ${defIdStr} không thuộc danh mục "${model.category.categoryName}".`,
          ASSET_ERROR_CODES.SPECIFICATION_NOT_IN_CATEGORY
        );
      }

      // Validate & normalize value
      const normalizedValue = this.normalizeSpecificationValue(
        specItem,
        definition
      );

      normalizedSpecs.push({
        definitionId: definition.id,
        normalizedValueText: normalizedValue,
      });
    }

    // Check that all required definitions for this category are provided
    for (const def of categoryDefinitions) {
      if (def.isRequired && !seenDefinitionIds.has(def.id.toString())) {
        throw new BadRequestError(
          `Thiếu thông số kỹ thuật bắt buộc: "${def.label}".`,
          ASSET_ERROR_CODES.REQUIRED_SPECIFICATION_MISSING
        );
      }
    }

    // 3. Pre-check Uniqueness (Fail-Fast outside transaction)
    const assetCodeExists = await this.repository.checkAssetCodeExists(
      dto.assetCode
    );
    if (assetCodeExists) {
      throw new ConflictError(
        `Mã tài sản "${dto.assetCode}" đã tồn tại trong hệ thống.`,
        ASSET_ERROR_CODES.ASSET_CODE_DUPLICATE
      );
    }

    if (dto.serialNumber) {
      const serialExists = await this.repository.checkSerialNumberExists(
        dto.serialNumber
      );
      if (serialExists) {
        throw new ConflictError(
          `Số serial number "${dto.serialNumber}" đã tồn tại trong hệ thống.`,
          ASSET_ERROR_CODES.SERIAL_NUMBER_DUPLICATE
        );
      }
    }

    // 4. Execute atomic transaction (Asset + Specs + History + Response Query)
    try {
      const completeAsset =
        await this.repository.createAssetWithSpecificationsAndHistory(
          dto,
          userId,
          normalizedSpecs
        );

      return mapAssetEntityToDto(completeAsset);
    } catch (error) {
      // Handle race condition on unique constraints
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        const target = String(error.meta?.target || error.message);
        if (target.includes("asset_code") || target.includes("assets_asset_code_key")) {
          throw new ConflictError(
            `Mã tài sản "${dto.assetCode}" đã tồn tại trong hệ thống.`,
            ASSET_ERROR_CODES.ASSET_CODE_DUPLICATE
          );
        }
        if (
          target.includes("serial_number") ||
          target.includes("assets_serial_number_key")
        ) {
          throw new ConflictError(
            `Số serial number "${dto.serialNumber}" đã tồn tại trong hệ thống.`,
            ASSET_ERROR_CODES.SERIAL_NUMBER_DUPLICATE
          );
        }
      }

      throw error;
    }
  }

  /**
   * Retrieves a list of all active assets mapped to response DTOs.
   */
  async getAssetsList(): Promise<AssetResponseDto[]> {
    const assets = await this.repository.findAssetsList();
    return assets.map(mapAssetEntityToDto);
  }

  /**
   * Retrieves a single asset by its ID string, validating BigInt safety.
   */
  async getAssetById(idStr: string): Promise<AssetResponseDto> {
    const trimmed = idStr ? idStr.trim() : "";
    if (!/^[1-9]\d*$/.test(trimmed)) {
      throw new BadRequestError(
        "ID tài sản không hợp lệ. Phải là số nguyên dương.",
        ASSET_ERROR_CODES.INVALID_ASSET_ID
      );
    }

    try {
      const idBigInt = BigInt(trimmed);
      if (idBigInt > POSTGRES_MAX_BIGINT) {
        throw new BadRequestError(
          "ID tài sản vượt quá giới hạn cho phép.",
          ASSET_ERROR_CODES.INVALID_ASSET_ID
        );
      }

      const asset = await this.repository.findAssetById(idBigInt);
      if (!asset) {
        throw new NotFoundError(
          `Không tìm thấy tài sản với ID "${trimmed}".`,
          ASSET_ERROR_CODES.ASSET_NOT_FOUND
        );
      }

      return mapAssetEntityToDto(asset);
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new BadRequestError(
        "ID tài sản không hợp lệ.",
        ASSET_ERROR_CODES.INVALID_ASSET_ID
      );
    }
  }

  /**
   * Retrieves a single asset by its assetCode (case-insensitive).
   */
  async getAssetByCode(assetCode: string): Promise<AssetResponseDto> {
    const trimmed = assetCode ? assetCode.trim() : "";
    if (!trimmed) {
      throw new NotFoundError(
        "Mã tài sản không được để trống.",
        ASSET_ERROR_CODES.ASSET_NOT_FOUND
      );
    }

    const asset = await this.repository.findAssetByCode(trimmed);
    if (!asset) {
      throw new NotFoundError(
        `Không tìm thấy tài sản với mã "${trimmed}".`,
        ASSET_ERROR_CODES.ASSET_NOT_FOUND
      );
    }

    return mapAssetEntityToDto(asset);
  }
}

export const assetService = new AssetService();

