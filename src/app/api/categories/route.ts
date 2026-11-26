import { NextRequest } from "next/server";
import { AppError } from "../../../lib/errors";
import { errorResponse, successResponse } from "../../../lib/api-response";
import { CATEGORY_ERROR_CODES } from "../../../modules/categories/category.constants";
import { CreateCategorySchema } from "../../../modules/categories/category.schema";
import { categoryService } from "../../../modules/categories/category.service";
import type { CategoryQueryFilter, CreateCategoryDto } from "../../../modules/categories/category.types";

/**
 * GET /api/categories
 * Returns list of categories. Supports query parameters:
 *  - isActive: 'true' | 'false' (filters active status, defaults to all if omitted)
 *  - includeSpecs: 'true' | 'false' (includes specDefinitions)
 *  - includeModels: 'true' | 'false' (includes associated active models)
 */
export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const isActiveParam = searchParams.get("isActive");
    const includeSpecsParam = searchParams.get("includeSpecs");
    const includeModelsParam = searchParams.get("includeModels");

    const filter: CategoryQueryFilter = {};

    if (isActiveParam !== null) {
      filter.isActive = isActiveParam === "true";
    }

    if (includeSpecsParam === "true") {
      filter.includeSpecs = true;
    }

    if (includeModelsParam === "true") {
      filter.includeModels = true;
    }

    const data = await categoryService.getCategories(filter);
    return successResponse(data, "Lấy danh sách danh mục thành công", 200);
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

    console.error("Unhandled error in GET /api/categories:", error);
    return errorResponse(
      "Đã xảy ra lỗi nội bộ khi lấy danh sách danh mục.",
      CATEGORY_ERROR_CODES.INTERNAL_SERVER_ERROR,
      null,
      process.env.NODE_ENV === "development" ? String(error) : null,
      500
    );
  }
}

/**
 * POST /api/categories
 * Creates a new Category with optional initial specification definitions.
 */
export async function POST(request: NextRequest) {
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return errorResponse(
        "Request body must be valid JSON.",
        CATEGORY_ERROR_CODES.MALFORMED_JSON,
        "body",
        null,
        400
      );
    }

    if (!body || typeof body !== "object") {
      return errorResponse(
        "Request body must be a JSON object.",
        CATEGORY_ERROR_CODES.MALFORMED_JSON,
        "body",
        null,
        400
      );
    }

    const parseResult = CreateCategorySchema.safeParse(body);
    if (!parseResult.success) {
      const issues = parseResult.error.issues;
      const firstIssue = issues[0];
      return errorResponse(
        firstIssue?.message || "Dữ liệu yêu cầu không hợp lệ.",
        CATEGORY_ERROR_CODES.VALIDATION_ERROR,
        firstIssue?.path.join(".") || "body",
        issues,
        400
      );
    }

    const createdCategory = await categoryService.createCategory(
      parseResult.data as CreateCategoryDto
    );

    return successResponse(
      createdCategory,
      "Tạo mới danh mục thành công",
      201
    );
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

    console.error("Unhandled error in POST /api/categories:", error);
    return errorResponse(
      "Đã xảy ra lỗi nội bộ khi tạo danh mục.",
      CATEGORY_ERROR_CODES.INTERNAL_SERVER_ERROR,
      null,
      process.env.NODE_ENV === "development" ? String(error) : null,
      500
    );
  }
}
