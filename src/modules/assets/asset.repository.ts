import { Prisma, PrismaClient } from "@prisma/client";
import { prisma as defaultPrisma } from "../../app/api/_lib/prisma";
import {
  DEFAULT_LIFECYCLE_STATUS,
  DEFAULT_CONDITION_STATUS,
  HISTORY_EVENT_CREATED,
  HISTORY_EVENT_UPDATED,
  HISTORY_EVENT_RETIRED,
  HISTORY_REFERENCE_ASSET,
} from "./asset.constants";
import type {
  NormalizedSpecification,
  ValidatedCreateAssetDto,
  ValidatedUpdateAssetDto,
} from "./asset.types";
import type { CompleteAssetEntity } from "./asset.mapper";
import { AppError, BadRequestError, NotFoundError } from "../../lib/errors";
import { createAssetQr } from "../asset-qr/qr.repository";
import { mapQrMetadata } from "../asset-qr/qr.mapper";
import { assertQrReadAuthorization, requireQrReadAuthorization, type QrReadAuthorization } from "../asset-qr/qr.policy";
import {
  assertAssetReadAuthorization,
  assertAssetScopeAuthorization,
  assertProfileWriteAuthorization,
  type AssetReadAuthorization,
  type ProfileWriteAuthorization,
} from "./asset-write-authorization";

export const ASSET_INCLUDE_RELATIONS = {
  model: {
    include: {
      manufacturer: {
        select: {
          id: true,
          manufacturerName: true,
        },
      },
      category: {
        select: {
          id: true,
          categoryCode: true,
          categoryName: true,
          parentId: true,
          parent: {
            select: {
              id: true,
              categoryName: true,
            },
          },
        },
      },
    },
  },
  department: {
    select: {
      id: true,
      departmentName: true,
    },
  },
  location: {
    select: {
      id: true,
      locationName: true,
    },
  },
  custodian: {
    select: {
      id: true,
      fullName: true,
    },
  },
  creator: {
    select: {
      id: true,
      fullName: true,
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
   * Checks whether an asset code already exists in the database (case-insensitive per FR-04 / A-02).
   */
  async checkAssetCodeExists(assetCode: string): Promise<boolean> {
    const existing = await this.prisma.asset.findFirst({
      where: {
        assetCode: {
          equals: assetCode.trim(),
          mode: "insensitive",
        },
      },
      select: { id: true },
    });
    return existing !== null;
  }

  /**
   * Checks whether an active location exists by ID.
   */
  async checkActiveLocationExists(locationId: bigint): Promise<boolean> {
    const loc = await this.prisma.location.findFirst({
      where: {
        id: locationId,
        isActive: true,
      },
      select: { id: true },
    });
    return loc !== null;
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
   * Checks whether a serial number already exists in the database, excluding a specific asset ID.
   */
  async checkSerialNumberExistsExcludingAsset(
    serialNumber: string,
    excludeAssetId: bigint
  ): Promise<boolean> {
    const existing = await this.prisma.asset.findFirst({
      where: {
        serialNumber,
        id: { not: excludeAssetId },
        deletedAt: null,
      },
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
    normalizedSpecs: NormalizedSpecification[],
    authorization: ProfileWriteAuthorization,
    qrReadAuthorization?: QrReadAuthorization,
    qrBaseOrigin?: string
  ): Promise<CompleteAssetEntity> {
    assertProfileWriteAuthorization(authorization, "asset.create", userId);
    const modelId = BigInt(dto.modelId);

    const completeAsset = await this.prisma.$transaction(
      async (tx) => {
        await authorization.revalidate(tx);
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
            conditionStatus: dto.conditionStatus || DEFAULT_CONDITION_STATUS,
            departmentId: null,
            locationId: dto.locationId ? BigInt(dto.locationId) : null,
            custodianId: null,
          },
        });

        const qr = await createAssetQr(tx, newAsset.id);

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

        // 3. Create AssetHistory record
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

        // Creation does not grant either label permission. Return metadata only
        // when both independently revalidated scopes cover the new asset.
        if (qrReadAuthorization) {
          assertQrReadAuthorization(qrReadAuthorization, userId);
          try {
            const read = await requireQrReadAuthorization(qrReadAuthorization.actorId, tx);
            const readable = await tx.asset.findFirst({ where: { AND: [
              { id: newAsset.id, deletedAt: null }, read.assets,
            ] }, select: { id: true } });
            // Complete the QR response mapping before commit so any mapping or
            // configuration failure rolls back creation, rather than failing a
            // response after the asset has already committed.
            if (readable) return { ...fullAsset, qrMetadata: mapQrMetadata(qr, fullAsset.assetCode, qrBaseOrigin) } as unknown as CompleteAssetEntity;
          } catch (error) {
            if (!(error instanceof AppError && error.statusCode === 403)) throw error;
          }
        }
        return fullAsset as unknown as CompleteAssetEntity;
      },
      {
        maxWait: 15000,
        timeout: 30000,
      }
    );

    return completeAsset;
  }

  /**
   * Atomically updates an Asset, upserts its specifications if provided, and records AssetHistory.
   */
  async updateAssetWithSpecificationsAndHistory(
    assetId: bigint,
    dto: ValidatedUpdateAssetDto,
    userId: bigint,
    normalizedSpecs: NormalizedSpecification[] | undefined,
    previousSnapshot: Record<string, unknown> | undefined,
    authorization: ProfileWriteAuthorization
  ): Promise<CompleteAssetEntity> {
    assertProfileWriteAuthorization(authorization, "asset.update", userId);
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM public.assets WHERE id = ${assetId} FOR UPDATE`;
        await authorization.revalidate(tx, assetId);
        const current = await tx.asset.findFirst({ where: { id: assetId, deletedAt: null } });
        if (!current) throw new NotFoundError("Asset not found.", "ASSET_NOT_FOUND");
        // Audit must reflect the state after acquiring the same lock as receipt.
        previousSnapshot = { assetName: current.assetName, serialNumber: current.serialNumber,
          conditionStatus: current.conditionStatus, receivedDate: current.receivedDate,
          warrantyExpiryDate: current.warrantyExpiryDate };
        // 1. Prepare update data
        const updateData: Prisma.AssetUpdateInput = {
          updatedAt: new Date(),
        };

        if (dto.assetName !== undefined) updateData.assetName = dto.assetName;
        if (dto.serialNumber !== undefined) updateData.serialNumber = dto.serialNumber;
        if (dto.description !== undefined) updateData.description = dto.description;
        if (dto.receivedDate !== undefined) {
          updateData.receivedDate = dto.receivedDate
            ? new Date(dto.receivedDate + "T00:00:00.000Z")
            : null;
        }
        if (dto.warrantyExpiryDate !== undefined) {
          updateData.warrantyExpiryDate = dto.warrantyExpiryDate
            ? new Date(dto.warrantyExpiryDate + "T00:00:00.000Z")
            : null;
        }
        if (dto.conditionStatus !== undefined) updateData.conditionStatus = dto.conditionStatus;

        // 2. Update asset record
        const updatedAsset = await tx.asset.update({
          where: { id: assetId },
          data: updateData,
        });

        // 3. Upsert specifications if provided
        if (normalizedSpecs && normalizedSpecs.length > 0) {
          for (const spec of normalizedSpecs) {
            await tx.assetSpecification.upsert({
              where: {
                assetId_definitionId: {
                  assetId,
                  definitionId: spec.definitionId,
                },
              },
              update: {
                valueText: spec.normalizedValueText,
                updatedAt: new Date(),
              },
              create: {
                assetId,
                definitionId: spec.definitionId,
                valueText: spec.normalizedValueText,
              },
            });
          }
        }

        // 4. Create history record (UPDATED)
        const newSnapshot = {
          assetName: updatedAsset.assetName,
          serialNumber: updatedAsset.serialNumber,
          conditionStatus: updatedAsset.conditionStatus,
          receivedDate: updatedAsset.receivedDate,
          warrantyExpiryDate: updatedAsset.warrantyExpiryDate,
        };

        await tx.assetHistory.create({
          data: {
            assetId,
            changedBy: userId,
            eventType: HISTORY_EVENT_UPDATED,
            fieldName: null,
            oldValue: previousSnapshot ? JSON.stringify(previousSnapshot) : null,
            newValue: JSON.stringify(newSnapshot),
            referenceType: HISTORY_REFERENCE_ASSET,
            referenceId: assetId,
          },
        });

        // 5. Query and return complete updated entity
        const fullAsset = await tx.asset.findUniqueOrThrow({
          where: { id: assetId },
          include: ASSET_INCLUDE_RELATIONS,
        });

        return fullAsset as unknown as CompleteAssetEntity;
      },
      {
        maxWait: 15000,
        timeout: 30000,
      }
    );
  }

  /**
   * Atomically soft-deletes an Asset (deletedAt = now) and records AssetHistory (RETIRED).
   */
  async softDeleteAssetWithHistory(
    assetId: bigint,
    userId: bigint,
    authorization: ProfileWriteAuthorization
  ): Promise<{ id: string; deletedAt: string }> {
    assertProfileWriteAuthorization(authorization, "asset.delete", userId);
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM public.assets WHERE id = ${assetId} FOR UPDATE`;
        await authorization.revalidate(tx, assetId);
        const current = await tx.asset.findFirst({ where: { id: assetId, deletedAt: null } });
        if (!current) throw new NotFoundError("Asset not found.", "ASSET_NOT_FOUND");
        if (current.lifecycleStatus === "IN_USE" || current.custodianId !== null || current.departmentId !== null)
          throw new BadRequestError("Cannot delete an assigned asset.", "ASSET_IN_USE");
        const pending = await tx.assetTransactionItem.findFirst({ where: { assetId,
          transaction: { status: "PENDING" } }, select: { id: true } });
        if (pending) throw new BadRequestError("Cannot delete an asset with a pending transaction.", "ASSET_IN_USE");
        const now = new Date();

        const deletedAsset = await tx.asset.update({
          where: { id: assetId },
          data: {
            deletedAt: now,
            updatedAt: now,
          },
        });

        await tx.assetHistory.create({
          data: {
            assetId,
            changedBy: userId,
            eventType: HISTORY_EVENT_RETIRED,
            fieldName: "deleted_at",
            oldValue: null,
            newValue: now.toISOString(),
            referenceType: HISTORY_REFERENCE_ASSET,
            referenceId: assetId,
          },
        });

        return {
          id: deletedAsset.id.toString(),
          deletedAt: now.toISOString(),
        };
      },
      {
        maxWait: 15000,
        timeout: 30000,
      }
    );
  }

  /**
   * Retrieves all non-deleted assets ordered by createdAt desc with full relations.
   */
  async findAssetsList(authorization: AssetReadAuthorization): Promise<CompleteAssetEntity[]> {
    assertAssetReadAuthorization(authorization);
    const assets = await this.prisma.asset.findMany({
      where: { AND: [{ deletedAt: null }, authorization.assets] },
      orderBy: { createdAt: "desc" },
      include: ASSET_INCLUDE_RELATIONS,
    });
    return assets as unknown as CompleteAssetEntity[];
  }

  /**
   * Retrieves a single non-deleted asset by ID with full relations.
   */
  async findAssetById(
    id: bigint,
    authorization: AssetReadAuthorization | ProfileWriteAuthorization
  ): Promise<CompleteAssetEntity | null> {
    assertAssetScopeAuthorization(authorization);
    const asset = await this.prisma.asset.findFirst({
      where: {
        AND: [{ id, deletedAt: null }, authorization.assets],
      },
      include: ASSET_INCLUDE_RELATIONS,
    });
    return asset ? (asset as unknown as CompleteAssetEntity) : null;
  }

  /**
   * Retrieves a single non-deleted asset by assetCode (case-insensitive) with full relations.
   */
  async findAssetByCode(
    assetCode: string,
    authorization: AssetReadAuthorization
  ): Promise<CompleteAssetEntity | null> {
    assertAssetReadAuthorization(authorization);
    const asset = await this.prisma.asset.findFirst({
      where: {
        AND: [{ assetCode: {
          equals: assetCode,
          mode: "insensitive",
        }, deletedAt: null }, authorization.assets],
      },
      include: ASSET_INCLUDE_RELATIONS,
    });
    return asset ? (asset as unknown as CompleteAssetEntity) : null;
  }
}

export const assetRepository = new AssetRepository();
