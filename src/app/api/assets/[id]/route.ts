import { NextRequest } from "next/server";
import { AppError } from "../../../../lib/errors";
import { errorResponse, successResponse } from "../../../../lib/api-response";
import { ASSET_ERROR_CODES } from "../../../../modules/assets/asset.constants";
import { assetService } from "../../../../modules/assets/asset.service";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const { id } = await context.params;

    const data = await assetService.getAssetById(id);
    return successResponse(
      data,
      "Lấy thông tin chi tiết tài sản thành công",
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

    return errorResponse(
      "Đã xảy ra lỗi nội bộ khi lấy chi tiết tài sản.",
      ASSET_ERROR_CODES.INTERNAL_SERVER_ERROR,
      null,
      process.env.NODE_ENV === "development" ? String(error) : null,
      500
    );
  }
}
