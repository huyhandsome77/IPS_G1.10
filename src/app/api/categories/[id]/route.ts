import { NextRequest } from "next/server";
import { AppError } from "../../../../lib/errors";
import { errorResponse, successResponse } from "../../../../lib/api-response";
import { CATEGORY_ERROR_CODES } from "../../../../modules/categories/category.constants";
import { categoryService } from "../../../../modules/categories/category.service";

type RouteContext = { params: Promise<{ id: string }> };

/**
 * GET /api/categories/[id]
 * Retrieves category details including all specification definitions and active models.
 */
export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const { id } = await context.params;

    const data = await categoryService.getCategoryById(id);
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
        "id",
        null,
        error.statusCode
      );
    }

    console.error("Unhandled error in GET /api/categories/[id]:", error);
    return errorResponse(
      "Đã xảy ra lỗi nội bộ khi lấy chi tiết danh mục.",
      CATEGORY_ERROR_CODES.INTERNAL_SERVER_ERROR,
      null,
      process.env.NODE_ENV === "development" ? String(error) : null,
      500
    );
  }
}
