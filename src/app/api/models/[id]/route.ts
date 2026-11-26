import { NextRequest } from "next/server";
import { AppError } from "../../../../lib/errors";
import { errorResponse, successResponse } from "../../../../lib/api-response";
import { MODEL_ERROR_CODES } from "../../../../modules/models/model.constants";
import { modelService } from "../../../../modules/models/model.service";

type RouteContext = { params: Promise<{ id: string }> };

/**
 * GET /api/models/[id]
 * Retrieves model details including its category and the category's specification definitions.
 */
export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const { id } = await context.params;

    const data = await modelService.getModelById(id);
    return successResponse(
      data,
      "Lấy thông tin chi tiết mẫu tài sản thành công",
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

    console.error("Unhandled error in GET /api/models/[id]:", error);
    return errorResponse(
      "Đã xảy ra lỗi nội bộ khi lấy chi tiết mẫu tài sản.",
      MODEL_ERROR_CODES.INTERNAL_SERVER_ERROR,
      null,
      process.env.NODE_ENV === "development" ? String(error) : null,
      500
    );
  }
}
