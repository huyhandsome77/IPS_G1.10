import { authorizeCatalog } from "../../../../lib/security/catalog-authorization";
import { NextRequest } from "next/server";
import { AppError } from "../../../../lib/errors";
import { errorResponse, successResponse } from "../../../../lib/api-response";
import { databaseUnavailableError } from "../../../../lib/prisma-errors";
import { MODEL_ERROR_CODES } from "../../../../modules/models/model.constants";
import { modelService } from "../../../../modules/models/model.service";

type RouteContext = { params: Promise<{ id: string }> };

/**
 * GET /api/models/[id]
 * Retrieves model details including its category and the category's specification definitions.
 */
export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const authorization = await authorizeCatalog(request, "model.read");
    const { id } = await context.params;

    const data = await modelService.getModelById(id, authorization);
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
        error.statusCode === 400 || error.statusCode === 404 ? "id" : null,
        null,
        error.statusCode
      );
    }

    const unavailable = databaseUnavailableError(error);
    if (unavailable) {
      return errorResponse(unavailable.message, unavailable.code, null, null, unavailable.statusCode);
    }

    console.error("Unhandled error in GET /api/models/[id]:", error instanceof Error ? error.name : "UnknownError");
    return errorResponse(
      "Đã xảy ra lỗi nội bộ khi lấy chi tiết mẫu tài sản.",
      MODEL_ERROR_CODES.INTERNAL_SERVER_ERROR,
      null,
      null,
      500
    );
  }
}
