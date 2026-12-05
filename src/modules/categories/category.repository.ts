import { Prisma, PrismaClient } from "@prisma/client";
import { prisma as defaultPrisma } from "../../app/api/_lib/prisma";
import type { CategoryQueryFilter, CreateCategoryDto } from "./category.types";

export class CategoryRepository {
  constructor(private readonly prisma: Pick<PrismaClient, "assetCategory"> = defaultPrisma) {}

  async findAll(filter: CategoryQueryFilter) {
    const where: Prisma.AssetCategoryWhereInput = {};
    if (typeof filter.isActive === "boolean") {
      where.isActive = filter.isActive;
    }

    return this.prisma.assetCategory.findMany({
      where,
      include: {
        specDefinitions: filter.includeSpecs ?? false,
        models: filter.includeModels
          ? {
              where: { isActive: true },
              select: {
                id: true,
                modelCode: true,
                modelName: true,
                isActive: true,
              },
            }
          : false,
      },
      orderBy: { id: "asc" },
    });
  }

  async findById(id: bigint) {
    return this.prisma.assetCategory.findUnique({
      where: { id },
      include: {
        specDefinitions: {
          orderBy: { id: "asc" },
        },
        models: {
          where: { isActive: true },
          select: {
            id: true,
            modelCode: true,
            modelName: true,
            isActive: true,
          },
          orderBy: { modelName: "asc" },
        },
      },
    });
  }

  async findByCode(categoryCode: string) {
    return this.prisma.assetCategory.findUnique({
      where: { categoryCode },
    });
  }

  async create(dto: CreateCategoryDto) {
    return this.prisma.assetCategory.create({
      data: {
        categoryCode: dto.categoryCode,
        categoryName: dto.categoryName,
        parentId: dto.parentId ? BigInt(dto.parentId) : null,
        isActive: dto.isActive ?? true,
        specDefinitions: dto.specDefinitions && dto.specDefinitions.length > 0
          ? {
              create: dto.specDefinitions.map((spec) => ({
                key: spec.key,
                label: spec.label,
                dataType: spec.dataType,
                unit: spec.unit || null,
                isRequired: spec.isRequired ?? false,
              })),
            }
          : undefined,
      },
      include: {
        specDefinitions: true,
        models: true,
      },
    });
  }
}

export const categoryRepository = new CategoryRepository();
