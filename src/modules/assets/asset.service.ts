import { Prisma } from "@prisma/client";
import { assertQrReadAuthorization, type QrReadAuthorization } from "../asset-qr/qr.policy";
import { mapQrDatabaseError } from "../asset-qr/qr.repository";
import {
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
import {
  assertAssetReadAuthorization,
  assertProfileWriteAuthorization,
  type AssetReadAuthorization,
  type ProfileWriteAuthorization,
} from "./asset-write-authorization";
import type {
  AssetResponseDto,
  DeleteAssetResponseDto,
  NormalizedSpecification,
  ValidatedCreateAssetDto,
  ValidatedSpecificationItem,
  ValidatedUpdateAssetDto,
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
          return trimmed;
        }

        if (typeof rawVal === "number") {
          if (!Number.isFinite(rawVal) || Number.isNaN(rawVal)) {
            throw new BadRequestError(
              `Thông số "${definition.label}" không phải là số hợp lệ.`,
              ASSET_ERROR_CODES.INVALID_SPECIFICATION_VALUE
            );
          }
          return String(rawVal);
        }

        throw new BadRequestError(
          `Thông số "${definition.label}" yêu cầu giá trị kiểu số.`,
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
        throw new BadRequestError(
          `Thông số "${definition.label}" yêu cầu giá trị boolean (true/false).`,
          ASSET_ERROR_CODES.INVALID_SPECIFICATION_VALUE
        );
      }

      case "DATE": {
        if (typeof rawVal === "boolean" || typeof rawVal === "number") {
          throw new BadRequestError(
            `Thông số "${definition.label}" yêu cầu định dạng ngày (YYYY-MM-DD).`,
            ASSET_ERROR_CODES.INVALID_SPECIFICATION_VALUE
          );
        }
        const str = String(rawVal).trim();
        if (!isValidCalendarDate(str)) {
          throw new BadRequestError(
            `Thông số "${definition.label}" phải là ngày hợp lệ theo định dạng YYYY-MM-DD.`,
            ASSET_ERROR_CODES.INVALID_SPECIFICATION_VALUE
          );
        }
        return str;
      }

      default:
        return String(rawVal).trim();
    }
  }

  /**
   * Helper to validate that an ID string represents a valid PostgreSQL positive BigInt.
   */
  private parseAndValidateId(idStr: string): bigint {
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
      return idBigInt;
    } catch {
      throw new BadRequestError(
        "ID tài sản không hợp lệ.",
        ASSET_ERROR_CODES.INVALID_ASSET_ID
      );
    }
  }

  /**
   * Creates a new Asset profile with specifications and history in an atomic transaction.
   */
  async createAsset(
    dto: ValidatedCreateAssetDto,
    userId: bigint,
    authorization: ProfileWriteAuthorization,
    qrReadAuthorization?: QrReadAuthorization
  ): Promise<AssetResponseDto> {
    assertProfileWriteAuthorization(authorization, "asset.create", userId);
    // Metadata mapping/configuration stays inside the creation transaction and
    // runs only when both current permissions/scopes cover the new asset.
    if (qrReadAuthorization) assertQrReadAuthorization(qrReadAuthorization, userId);
    const modelId = BigInt(dto.modelId);

    // 1. Verify Model, Category, and Spec Definitions exist and are active
    const model = await this.repository.findModelWithCategoryAndDefinitions(
      modelId
    );

    if (!model) {
      throw new NotFoundError(
        `Không tìm thấy mẫu tài sản với ID "${dto.modelId}".`,
        ASSET_ERROR_CODES.MODEL_NOT_FOUND
      );
    }

    if (!model.isActive) {
      throw new BadRequestError(
        `Mẫu tài sản "${model.modelName}" hiện đang bị vô hiệu hóa.`,
        ASSET_ERROR_CODES.MODEL_INACTIVE
      );
    }

    if (!model.category.isActive) {
      throw new BadRequestError(
        `Danh mục "${model.category.categoryName}" của mẫu tài sản đang bị vô hiệu hóa.`,
        ASSET_ERROR_CODES.CATEGORY_INACTIVE
      );
    }

    // 2. Validate Specifications against Category Definitions
    const categoryDefinitions = model.category.specDefinitions;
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

    if (dto.locationId) {
      const locExists = await this.repository.checkActiveLocationExists(
        BigInt(dto.locationId)
      );
      if (!locExists) {
        throw new BadRequestError(
          `Vị trí lưu giữ ban đầu với ID "${dto.locationId}" không tồn tại hoặc đang bị khóa.`,
          ASSET_ERROR_CODES.VALIDATION_ERROR
        );
      }
    }

    // 4. Execute atomic transaction (Asset + Specs + History + Response Query)
    try {
      const completeAsset =
        await this.repository.createAssetWithSpecificationsAndHistory(
          dto,
          userId,
          normalizedSpecs,
          authorization,
          qrReadAuthorization
        );

      const result = mapAssetEntityToDto(completeAsset);
      if (completeAsset.qrMetadata) result.qr = completeAsset.qrMetadata;
      return result;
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

      throw mapQrDatabaseError(error);
    }
  }

  /**
   * Updates an existing Asset profile and specifications atomically.
   */
  async updateAsset(
    idStr: string,
    dto: ValidatedUpdateAssetDto,
    userId: bigint,
    authorization: ProfileWriteAuthorization
  ): Promise<AssetResponseDto> {
    assertProfileWriteAuthorization(authorization, "asset.update", userId);
    const idBigInt = this.parseAndValidateId(idStr);

    // 1. Check existing active asset
    const existingAsset = await this.repository.findAssetById(idBigInt, authorization);
    if (!existingAsset) {
      throw new NotFoundError(
        `Không tìm thấy tài sản với ID "${idStr}".`,
        ASSET_ERROR_CODES.ASSET_NOT_FOUND
      );
    }

    // 2. Check if at least one field is provided
    const hasAnyField =
      dto.assetName !== undefined ||
      dto.serialNumber !== undefined ||
      dto.description !== undefined ||
      dto.receivedDate !== undefined ||
      dto.warrantyExpiryDate !== undefined ||
      dto.conditionStatus !== undefined ||
      (dto.specifications !== undefined && dto.specifications.length > 0);

    if (!hasAnyField) {
      throw new BadRequestError(
        "Payload cập nhật không có trường dữ liệu nào cần thay đổi.",
        ASSET_ERROR_CODES.NO_FIELDS_TO_UPDATE
      );
    }

    // 3. Check serialNumber uniqueness if changed
    if (
      dto.serialNumber !== undefined &&
      dto.serialNumber !== null &&
      dto.serialNumber !== existingAsset.serialNumber
    ) {
      const serialDuplicate =
        await this.repository.checkSerialNumberExistsExcludingAsset(
          dto.serialNumber,
          idBigInt
        );
      if (serialDuplicate) {
        throw new ConflictError(
          `Số serial number "${dto.serialNumber}" đã tồn tại trên một tài sản khác.`,
          ASSET_ERROR_CODES.SERIAL_NUMBER_DUPLICATE
        );
      }
    }

    // 4. Validate specifications if provided
    let normalizedSpecs: NormalizedSpecification[] | undefined;
    if (dto.specifications !== undefined && dto.specifications.length > 0) {
      const modelWithDefs =
        await this.repository.findModelWithCategoryAndDefinitions(
          existingAsset.model.id
        );

      if (!modelWithDefs) {
        throw new NotFoundError(
          "Không tìm thấy thông tin danh mục của mẫu tài sản.",
          ASSET_ERROR_CODES.MODEL_NOT_FOUND
        );
      }

      const categoryDefinitions = modelWithDefs.category.specDefinitions;
      const defMap = new Map<string, (typeof categoryDefinitions)[0]>();
      for (const def of categoryDefinitions) {
        defMap.set(def.id.toString(), def);
      }

      const seenDefIds = new Set<string>();
      normalizedSpecs = [];

      for (const specItem of dto.specifications) {
        const defIdStr = specItem.definitionId;

        if (seenDefIds.has(defIdStr)) {
          throw new BadRequestError(
            `Trùng lặp definitionId "${defIdStr}" trong danh sách specifications.`,
            ASSET_ERROR_CODES.DUPLICATE_SPECIFICATION_DEFINITION
          );
        }
        seenDefIds.add(defIdStr);

        const definition = defMap.get(defIdStr);
        if (!definition) {
          throw new BadRequestError(
            `Thông số kỹ thuật ID ${defIdStr} không thuộc danh mục "${existingAsset.model.category.categoryName}".`,
            ASSET_ERROR_CODES.SPECIFICATION_NOT_IN_CATEGORY
          );
        }

        const normalizedVal = this.normalizeSpecificationValue(
          specItem,
          definition
        );

        normalizedSpecs.push({
          definitionId: definition.id,
          normalizedValueText: normalizedVal,
        });
      }
    }

    // 5. Take previous snapshot for audit trail
    const previousSnapshot = {
      assetName: existingAsset.assetName,
      serialNumber: existingAsset.serialNumber,
      conditionStatus: existingAsset.conditionStatus,
      receivedDate: existingAsset.receivedDate,
      warrantyExpiryDate: existingAsset.warrantyExpiryDate,
    };

    // 6. Execute atomic update transaction
    try {
      const updatedAsset =
        await this.repository.updateAssetWithSpecificationsAndHistory(
          idBigInt,
          dto,
          userId,
          normalizedSpecs,
          previousSnapshot,
          authorization
        );

      return mapAssetEntityToDto(updatedAsset);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        const target = String(error.meta?.target || error.message);
        if (
          target.includes("serial_number") ||
          target.includes("assets_serial_number_key")
        ) {
          throw new ConflictError(
            `Số serial number "${dto.serialNumber}" đã tồn tại trên một tài sản khác.`,
            ASSET_ERROR_CODES.SERIAL_NUMBER_DUPLICATE
          );
        }
      }
      throw error;
    }
  }

  /**
   * Soft-deletes an active Asset if not currently in use.
   */
  async deleteAsset(
    idStr: string,
    userId: bigint,
    authorization: ProfileWriteAuthorization
  ): Promise<DeleteAssetResponseDto> {
    assertProfileWriteAuthorization(authorization, "asset.delete", userId);
    const idBigInt = this.parseAndValidateId(idStr);

    // 1. Verify existence and active status
    const existingAsset = await this.repository.findAssetById(idBigInt, authorization);
    if (!existingAsset) {
      throw new NotFoundError(
        `Không tìm thấy tài sản với ID "${idStr}".`,
        ASSET_ERROR_CODES.ASSET_NOT_FOUND
      );
    }

    // 2. Business Constraint: Prevent deleting assigned/in-use assets
    if (
      existingAsset.lifecycleStatus === "IN_USE" ||
      existingAsset.custodianId !== null ||
      existingAsset.departmentId !== null
    ) {
      throw new BadRequestError(
        "Không thể xóa tài sản đang trong trạng thái cấp phát sử dụng. Vui lòng thu hồi tài sản về kho trước khi xóa.",
        ASSET_ERROR_CODES.ASSET_IN_USE
      );
    }

    // 3. Execute soft delete transaction
    return this.repository.softDeleteAssetWithHistory(idBigInt, userId, authorization);
  }

  /**
   * Retrieves a list of all active assets within verified authorization scope.
   */
  async getAssetsList(authorization: AssetReadAuthorization): Promise<AssetResponseDto[]> {
    assertAssetReadAuthorization(authorization);
    const assets = await this.repository.findAssetsList(authorization);
    return assets.map(mapAssetEntityToDto);
  }

  /**
   * Retrieves a single asset by its ID string within verified authorization scope.
   */
  async getAssetById(idStr: string, authorization: AssetReadAuthorization): Promise<AssetResponseDto> {
    assertAssetReadAuthorization(authorization);
    const idBigInt = this.parseAndValidateId(idStr);

    const asset = await this.repository.findAssetById(idBigInt, authorization);
    if (!asset) {
      throw new NotFoundError(
        `Không tìm thấy tài sản với ID "${idStr}".`,
        ASSET_ERROR_CODES.ASSET_NOT_FOUND
      );
    }

    return mapAssetEntityToDto(asset);
  }

  /**
   * Retrieves a single asset by its assetCode (case-insensitive) within verified authorization scope.
   */
  async getAssetByCode(assetCode: string, authorization: AssetReadAuthorization): Promise<AssetResponseDto> {
    assertAssetReadAuthorization(authorization);
    const trimmed = assetCode ? assetCode.trim() : "";
    if (!trimmed) {
      throw new NotFoundError(
        "Mã tài sản không được để trống.",
        ASSET_ERROR_CODES.ASSET_NOT_FOUND
      );
    }

    const asset = await this.repository.findAssetByCode(trimmed, authorization);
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
