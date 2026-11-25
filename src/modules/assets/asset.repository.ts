import { PrismaClient } from "@prisma/client";
import { prisma as defaultPrisma } from "../../app/api/_lib/prisma";
import {
  DEFAULT_LIFECYCLE_STATUS,
  DEFAULT_CONDITION_STATUS,
  HISTORY_EVENT_CREATED,
  HISTORY_REFERENCE_ASSET,
} from "./asset.constants";
import type {
  NormalizedSpecification,
  ValidatedCreateAssetDto,
} from "./asset.types";
import type { CompleteAssetEntity } from "./asset.mapper";

export const ASSET_INCLUDE_RELATIONS = {
  model: {
    include: {
      category: {
        select: {
          id: true,
          categoryCode: true,
          categoryName: true,
        },
      },
    },
  },
  specifications: {
    include: {
      definition: {
        select: {
          id: true,
          key: true,
          label: true,
          dataType: true,
          unit: true,
        },
      },
    },
  },
} as const;

export class AssetRepository {
  constructor(private readonly prisma: PrismaClient = defaultPrisma) {}

  /**
   * Retrieves a model along with its parent category and specification definitions.
   */
  async findModelWithCategoryAndDefinitions(modelId: bigint) {
    return this.prisma.assetModel.findUnique({
      where: { id: modelId },
      include: {
        category: {
          include: {
            specDefinitions: true,
          },
        },
      },
    });
  }

  /**
   * Checks whether an asset code already exists in the database.
   */
  async checkAssetCodeExists(assetCode: string): Promise<boolean> {
    const existing = await this.prisma.asset.findUnique({
      where: { assetCode },
      select: { id: true },
    });
    return existing !== null;
  }

  /**
   * Checks whether a serial number already exists in the database.
   */
  async checkSerialNumberExists(serialNumber: string): Promise<boolean> {
    const existing = await this.prisma.asset.findUnique({
      where: { serialNumber },
      select: { id: true },
    });
    return existing !== null;
  }

  /**
   * Atomically creates an Asset, its AssetSpecifications, and an AssetHistory record,
   * then queries and returns the complete entity inside the same transaction.
   */
  async createAssetWithSpecificationsAndHistory(
    dto: ValidatedCreateAssetDto,
    userId: bigint,
    normalizedSpecs: NormalizedSpecification[]
  ): Promise<CompleteAssetEntity> {
    const modelId = BigInt(dto.modelId);

    const completeAsset = await this.prisma.$transaction(
      async (tx) => {
        // 1. Create the Asset record
        const newAsset = await tx.asset.create({
          data: {
            modelId,
            createdBy: userId,
            assetCode: dto.assetCode,
            assetName: dto.assetName,
            serialNumber: dto.serialNumber,
            description: dto.description,
            receivedDate: dto.receivedDate ? new Date(dto.receivedDate) : null,
            warrantyExpiryDate: dto.warrantyExpiryDate
              ? new Date(dto.warrantyExpiryDate)
              : null,
            lifecycleStatus: DEFAULT_LIFECYCLE_STATUS,
            conditionStatus: DEFAULT_CONDITION_STATUS,
            departmentId: null,
            locationId: null,
            custodianId: null,
          },
        });

        // 2. Create AssetSpecifications records if any
        if (normalizedSpecs.length > 0) {
          await tx.assetSpecification.createMany({
            data: normalizedSpecs.map((spec) => ({
              assetId: newAsset.id,
              definitionId: spec.definitionId,
              valueText: spec.normalizedValueText,
            })),
          });
        }

        // 3. Create AssetHistory record (strictly matching schema fields, without notes)
        await tx.assetHistory.create({
          data: {
            assetId: newAsset.id,
            changedBy: userId,
            eventType: HISTORY_EVENT_CREATED,
            fieldName: null,
            oldValue: null,
            newValue: JSON.stringify({
              assetCode: newAsset.assetCode,
              lifecycleStatus: newAsset.lifecycleStatus,
              conditionStatus: newAsset.conditionStatus,
            }),
            referenceType: HISTORY_REFERENCE_ASSET,
            referenceId: newAsset.id,
          },
        });

        // 4. Query the complete Asset entity WITH all required relations INSIDE the transaction callback
        const fullAsset = await tx.asset.findUniqueOrThrow({
          where: { id: newAsset.id },
          include: ASSET_INCLUDE_RELATIONS,
        });

        return fullAsset as unknown as CompleteAssetEntity;
      },
      {
        timeout: 10000, // 10 seconds timeout for Supabase connection pooler
      }
    );

    return completeAsset;
  }

  /**
   * Retrieves all non-deleted assets ordered by createdAt desc with full relations.
   */
  async findAssetsList(): Promise<CompleteAssetEntity[]> {
    const assets = await this.prisma.asset.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: "desc" },
      include: ASSET_INCLUDE_RELATIONS,
    });
    return assets as unknown as CompleteAssetEntity[];
  }

  /**
   * Retrieves a single non-deleted asset by ID with full relations.
   */
  async findAssetById(id: bigint): Promise<CompleteAssetEntity | null> {
    const asset = await this.prisma.asset.findFirst({
      where: {
        id,
        deletedAt: null,
      },
      include: ASSET_INCLUDE_RELATIONS,
    });
    return asset ? (asset as unknown as CompleteAssetEntity) : null;
  }

  /**
   * Retrieves a single non-deleted asset by assetCode (case-insensitive) with full relations.
   */
  async findAssetByCode(assetCode: string): Promise<CompleteAssetEntity | null> {
    const asset = await this.prisma.asset.findFirst({
      where: {
        assetCode: {
          equals: assetCode,
          mode: "insensitive",
        },
        deletedAt: null,
      },
      include: ASSET_INCLUDE_RELATIONS,
    });
    return asset ? (asset as unknown as CompleteAssetEntity) : null;
  }
}

export const assetRepository = new AssetRepository();

