import { authorizeCatalog } from "../../../../lib/security/catalog-authorization";
import { NextRequest } from "next/server";
import { AppError } from "../../../../lib/errors";
import { errorResponse, successResponse } from "../../../../lib/api-response";
import { databaseUnavailableError } from "../../../../lib/prisma-errors";
import { CATEGORY_ERROR_CODES } from "../../../../modules/categories/category.constants";
import { categoryService } from "../../../../modules/categories/category.service";

type RouteContext = { params: Promise<{ id: string }> };

/**
 * GET /api/categories/[id]
 * Retrieves category details including all specification definitions and active models.
 */
export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const authorization = await authorizeCatalog(request, "category.read");
    const { id } = await context.params;

    const data = await categoryService.getCategoryById(id, authorization);
    return successResponse(
      data,
      "Lấy thông tin chi tiết danh mục thành công",
      200
    );
  } catch (error) {
    if (error instanceof AppError) {
      return errorResponse(
        error.message,
        error.code,
        error.statusCode === 400 || error.statusCode === 404 ? "id" : null,
        null,
        error.statusCode
      );
    }

    const unavailable = databaseUnavailableError(error);
    if (unavailable) {
      return errorResponse(unavailable.message, unavailable.code, null, null, unavailable.statusCode);
    }

    console.error("Unhandled error in GET /api/categories/[id]:", error instanceof Error ? error.name : "UnknownError");
    return errorResponse(
      "Đã xảy ra lỗi nội bộ khi lấy chi tiết danh mục.",
      CATEGORY_ERROR_CODES.INTERNAL_SERVER_ERROR,
      null,
      null,
      500
    );
  }
}
