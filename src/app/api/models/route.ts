import { authorizeCatalog, catalogWrite } from "../../../lib/security/catalog-authorization";
import { ModelService } from "../../../modules/models/model.service";
import { ModelRepository } from "../../../modules/models/model.repository";
import { CategoryRepository } from "../../../modules/categories/category.repository";
import { NextRequest } from "next/server";
import { AppError } from "../../../lib/errors";
import { errorResponse, successResponse } from "../../../lib/api-response";
import { BODY_LIMITS, readBoundedJsonBody } from "../../../lib/http-body";
import { databaseUnavailableError } from "../../../lib/prisma-errors";
import { MODEL_ERROR_CODES } from "../../../modules/models/model.constants";
import { CreateModelSchema } from "../../../modules/models/model.schema";
import { modelService } from "../../../modules/models/model.service";
import type { CreateModelDto } from "../../../modules/models/model.types";

/**
 * GET /api/models
 * Returns list of asset models. Supports query parameters:
 *  - categoryId: string BigInt (filters models belonging to this category)
 *  - isActive: 'true' | 'false' (filters active status, defaults to all if omitted)
 *  - search: string (filters modelName or modelCode)
 */
export async function GET(request: NextRequest) {
  try {
    const authorization = await authorizeCatalog(request, "model.read");
    const searchParams = request.nextUrl.searchParams;
    const categoryId = searchParams.get("categoryId") || undefined;
    const isActiveParam = searchParams.get("isActive");
    const search = searchParams.get("search") || undefined;

    const query: { categoryId?: string; isActive?: boolean; search?: string } = {
      categoryId,
      search,
    };

    if (isActiveParam !== null) {
      query.isActive = isActiveParam === "true";
    }

    const data = await modelService.getModels(query, authorization);
    return successResponse(data, "Lấy danh sách mẫu tài sản thành công", 200);
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(
        error.message,
        error.code,
        null,
        null,
        error.statusCode
      );
    }

    const unavailable = databaseUnavailableError(error);
    if (unavailable) {
      return errorResponse(unavailable.message, unavailable.code, null, null, unavailable.statusCode);
    }

    console.error("Unhandled error in GET /api/models:", error instanceof Error ? error.name : "UnknownError");
    return errorResponse(
      "Đã xảy ra lỗi nội bộ khi lấy danh sách mẫu tài sản.",
      MODEL_ERROR_CODES.INTERNAL_SERVER_ERROR,
      null,
      null,
      500
    );
  }
}

/**
 * POST /api/models
 * Creates a new Asset Model associated with an active Category.
 */
export async function POST(request: NextRequest) {
  try {
    const authorization = await authorizeCatalog(request, "model.create");
    const body = await readBoundedJsonBody(request, BODY_LIMITS.MODEL_JSON_BYTES, {
      requireObject: true,
    });

    const parseResult = CreateModelSchema.safeParse(body);
    if (!parseResult.success) {
      const issues = parseResult.error.issues;
      const firstIssue = issues[0];
      return errorResponse(
        firstIssue?.message || "Dữ liệu yêu cầu không hợp lệ.",
        MODEL_ERROR_CODES.VALIDATION_ERROR,
        firstIssue?.path.join(".") || "body",
        issues,
        400
      );
    }

    const createdModel = await catalogWrite(authorization, "model.create", (tx, verifiedAuth) =>
      new ModelService(new ModelRepository(tx), new CategoryRepository(tx)).createModel(
        parseResult.data as CreateModelDto,
        verifiedAuth
      ));

    return successResponse(
      createdModel,
      "Tạo mới mẫu tài sản thành công",
      201
    );
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(
        error.message,
        error.code,
        error.code === MODEL_ERROR_CODES.MALFORMED_JSON ? "body" : null,
        null,
        error.statusCode
      );
    }

    const unavailable = databaseUnavailableError(error);
    if (unavailable) {
      return errorResponse(unavailable.message, unavailable.code, null, null, unavailable.statusCode);
    }

    console.error("Unhandled error in POST /api/models:", error instanceof Error ? error.name : "UnknownError");
    return errorResponse(
      "Đã xảy ra lỗi nội bộ khi tạo mẫu tài sản.",
      MODEL_ERROR_CODES.INTERNAL_SERVER_ERROR,
      null,
      null,
      500
    );
  }
}
