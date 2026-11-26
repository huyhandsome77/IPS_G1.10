import { NextRequest } from "next/server";
import { resolveAuthenticatedUserId } from "../../../lib/auth";
import { AppError } from "../../../lib/errors";
import { errorResponse, successResponse } from "../../../lib/api-response";
import { ASSET_ERROR_CODES } from "../../../modules/assets/asset.constants";
import { CreateAssetSchema } from "../../../modules/assets/asset.schema";
import { assetService } from "../../../modules/assets/asset.service";
import type { ValidatedCreateAssetDto } from "../../../modules/assets/asset.types";

/**
 * GET /api/assets
 * Retrieves assets list (ordered by createdAt DESC) or single asset by query parameter ?assetCode=...
 */
export async function GET(request: NextRequest) {
  try {
    const assetCode = request.nextUrl.searchParams.get("assetCode");

    if (assetCode !== null) {
      const data = await assetService.getAssetByCode(assetCode);
      return successResponse(data, "Lấy thông tin tài sản thành công", 200);
    }

    const data = await assetService.getAssetsList();
    return successResponse(data, "Lấy danh sách hồ sơ tài sản thành công", 200);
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

    return errorResponse(
      "Đã xảy ra lỗi nội bộ khi lấy dữ liệu tài sản.",
      ASSET_ERROR_CODES.INTERNAL_SERVER_ERROR,
      null,
      process.env.NODE_ENV === "development" ? String(error) : null,
      500
    );
  }
}

/**
 * POST /api/assets
 * Creates a new Asset profile with specifications and history in an atomic transaction.
 */
export async function POST(request: NextRequest) {
  try {
    // 1. Authenticate user (test-only header resolver in Dev/Test, fail-closed in Prod)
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

    // 3. Validate request schema with Zod
    const parseResult = CreateAssetSchema.safeParse(body);

    if (!parseResult.success) {
      const issues = parseResult.error.issues;
      const unrecognizedIssue = issues.find(
        (issue) => issue.code === "unrecognized_keys"
      );

      if (unrecognizedIssue && "keys" in unrecognizedIssue) {
        const disallowedKeys = (unrecognizedIssue.keys as string[]) || [];
        return errorResponse(
          `Không được phép gửi các trường ngoài hợp đồng: ${disallowedKeys.join(", ")}`,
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

    // 4. Execute Service logic (Model check, Specs check, Uniqueness, Transaction)
    const createdAsset = await assetService.createAsset(
      parseResult.data as ValidatedCreateAssetDto,
      userId
    );

    // 5. Return HTTP 201 Created with structured DTO
    return successResponse(
      createdAsset,
      "Tạo hồ sơ tài sản thành công",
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

    console.error("Unhandled error in POST /api/assets:", error);

    return errorResponse(
      "Đã xảy ra lỗi hệ thống nội bộ.",
      ASSET_ERROR_CODES.INTERNAL_SERVER_ERROR,
      null,
      null,
      500
    );
  }
}
