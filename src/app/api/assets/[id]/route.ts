import { NextRequest } from "next/server";
import { resolveAuthenticatedUserId } from "../../../../lib/auth";
import { AppError } from "../../../../lib/errors";
import { errorResponse, successResponse } from "../../../../lib/api-response";
import { ASSET_ERROR_CODES } from "../../../../modules/assets/asset.constants";
import { UpdateAssetSchema } from "../../../../modules/assets/asset.schema";
import { assetService } from "../../../../modules/assets/asset.service";
import type { ValidatedUpdateAssetDto } from "../../../../modules/assets/asset.types";

type RouteContext = { params: Promise<{ id: string }> };

/**
 * GET /api/assets/[id]
 * Retrieves single asset details by ID.
 */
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

/**
 * PATCH /api/assets/[id]
 * Partially updates an active asset profile, dynamic specifications, and creates an audit history entry.
 */
export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const { id } = await context.params;

    // 1. Authenticate user
    const userId = await resolveAuthenticatedUserId(request);

    // 2. Parse JSON body
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return errorResponse(
        "Request body must be valid JSON.",
        ASSET_ERROR_CODES.MALFORMED_JSON,
        "body",
        null,
        400
      );
    }

    if (!body || typeof body !== "object") {
      return errorResponse(
        "Request body must be a JSON object.",
        ASSET_ERROR_CODES.MALFORMED_JSON,
        "body",
        null,
        400
      );
    }

    // 3. Validate request schema with Zod (strict validation against disallowed fields)
    const parseResult = UpdateAssetSchema.safeParse(body);

    if (!parseResult.success) {
      const issues = parseResult.error.issues;
      const unrecognizedIssue = issues.find(
        (issue) => issue.code === "unrecognized_keys"
      );

      if (unrecognizedIssue && "keys" in unrecognizedIssue) {
        const disallowedKeys = (unrecognizedIssue.keys as string[]) || [];
        return errorResponse(
          `Không được phép cập nhật các trường ngoài hợp đồng hoặc bất biến: ${disallowedKeys.join(", ")}`,
          ASSET_ERROR_CODES.DISALLOWED_FIELD,
          disallowedKeys[0] || "body",
          issues,
          400
        );
      }

      const firstIssue = issues[0];
      return errorResponse(
        firstIssue?.message || "Dữ liệu yêu cầu không hợp lệ.",
        ASSET_ERROR_CODES.VALIDATION_ERROR,
        firstIssue?.path.join(".") || "body",
        issues,
        400
      );
    }

    // 4. Execute Service logic
    const updatedAsset = await assetService.updateAsset(
      id,
      parseResult.data as ValidatedUpdateAssetDto,
      userId
    );

    // 5. Return HTTP 200 OK
    return successResponse(
      updatedAsset,
      "Cập nhật hồ sơ tài sản thành công",
      200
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

    console.error("Unhandled error in PATCH /api/assets/[id]:", error);

    return errorResponse(
      "Đã xảy ra lỗi nội bộ khi cập nhật hồ sơ tài sản.",
      ASSET_ERROR_CODES.INTERNAL_SERVER_ERROR,
      null,
      process.env.NODE_ENV === "development" ? String(error) : null,
      500
    );
  }
}

/**
 * DELETE /api/assets/[id]
 * Soft-deletes an active asset if it is not currently assigned or in use.
 */
export async function DELETE(request: NextRequest, context: RouteContext) {
  try {
    const { id } = await context.params;

    // 1. Authenticate user
    const userId = await resolveAuthenticatedUserId(request);

    // 2. Execute soft delete via service
    const result = await assetService.deleteAsset(id, userId);

    // 3. Return HTTP 200 OK
    return successResponse(result, "Xóa hồ sơ tài sản thành công", 200);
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

    console.error("Unhandled error in DELETE /api/assets/[id]:", error);

    return errorResponse(
      "Đã xảy ra lỗi nội bộ khi xóa hồ sơ tài sản.",
      ASSET_ERROR_CODES.INTERNAL_SERVER_ERROR,
      null,
      process.env.NODE_ENV === "development" ? String(error) : null,
      500
    );
  }
}
