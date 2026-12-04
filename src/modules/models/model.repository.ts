import { Prisma, PrismaClient } from "@prisma/client";
import { prisma as defaultPrisma } from "../../app/api/_lib/prisma";
import type { CreateModelDto, ModelQueryFilter } from "./model.types";

export class ModelRepository {
  constructor(private readonly prisma: Pick<PrismaClient, "assetModel"> = defaultPrisma) {}

  async findAll(filter: ModelQueryFilter) {
    const where: Prisma.AssetModelWhereInput = {};

    if (filter.categoryId !== undefined) {
      where.categoryId = filter.categoryId;
    }

    if (typeof filter.isActive === "boolean") {
      where.isActive = filter.isActive;
    }

    if (filter.search) {
      where.OR = [
        { modelName: { contains: filter.search, mode: "insensitive" } },
        { modelCode: { contains: filter.search, mode: "insensitive" } },
      ];
    }

    return this.prisma.assetModel.findMany({
      where,
      include: {
        category: true,
        manufacturer: true,
      },
      orderBy: { id: "asc" },
    });
  }

  async findById(id: bigint) {
    return this.prisma.assetModel.findUnique({
      where: { id },
      include: {
        category: {
          include: {
            specDefinitions: {
              orderBy: { id: "asc" },
            },
          },
        },
        manufacturer: true,
      },
    });
  }

  async findByCodeAndManufacturer(modelCode: string, manufacturerId: bigint | null) {
    return this.prisma.assetModel.findFirst({
      where: {
        modelCode: { equals: modelCode, mode: "insensitive" },
        manufacturerId,
      },
    });
  }

  async create(dto: CreateModelDto) {
    return this.prisma.assetModel.create({
      data: {
        categoryId: BigInt(dto.categoryId),
        manufacturerId: dto.manufacturerId ? BigInt(dto.manufacturerId) : null,
        modelCode: dto.modelCode || null,
        modelName: dto.modelName,
        isActive: dto.isActive ?? true,
      },
      include: {
        category: {
          include: {
            specDefinitions: true,
          },
        },
        manufacturer: true,
      },
    });
  }
}

export const modelRepository = new ModelRepository();
