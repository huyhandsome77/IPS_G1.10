import { NextRequest } from "next/server";
import { resolveAuthenticatedUserId } from "../../../lib/auth";
import { AppError } from "../../../lib/errors";
import { errorResponse, successResponse } from "../../../lib/api-response";
import { BODY_LIMITS, readBoundedJsonBody } from "../../../lib/http-body";
import { databaseUnavailableError } from "../../../lib/prisma-errors";
import { ASSET_ERROR_CODES } from "../../../modules/assets/asset.constants";
import { CreateAssetSchema } from "../../../modules/assets/asset.schema";
import { assetService } from "../../../modules/assets/asset.service";
import type { ValidatedCreateAssetDto } from "../../../modules/assets/asset.types";
import { assetReadController } from "../../../modules/assets/asset-read.controller";
import { allocationController } from "../../../modules/asset-allocation/allocation.controller";
import { isFilteredAssetSearch } from "../../../modules/asset-allocation/allocation.schema";
import { requireAssetProfileWriteAuthorization } from "../../../modules/assets/asset-write-authorization";
import { requireQrReadAuthorization } from "../../../modules/asset-qr/qr.policy";

/**
 * GET /api/assets
 * Retrieves assets list (ordered by createdAt DESC) or single asset by query parameter ?assetCode=...
 */
export async function GET(request: NextRequest) {
  return isFilteredAssetSearch(request.nextUrl.searchParams)
    ? allocationController.assetSearch(request) : assetReadController.collection(request);
}

/**
 * POST /api/assets
 * Creates a new Asset profile with specifications and history in an atomic transaction.
 */
async function createAssetResponse(request: NextRequest) {
  try {
    // Explicit profile permission; revalidated inside the business transaction.
    const userId = await resolveAuthenticatedUserId(request);
    const authorization = await requireAssetProfileWriteAuthorization(userId, "asset.create");

    // 2. Parse bounded JSON body
    const body = await readBoundedJsonBody(request, BODY_LIMITS.ASSET_JSON_BYTES, {
      requireObject: true,
    });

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
    let qrReadAuthorization;
    try { qrReadAuthorization = await requireQrReadAuthorization(userId); }
    catch (error) {
      if (!(error instanceof AppError && error.statusCode === 403)) throw error;
    }
    const createdAsset = await assetService.createAsset(
      parseResult.data as ValidatedCreateAssetDto,
      userId,
      authorization,
      qrReadAuthorization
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
        error.code === ASSET_ERROR_CODES.MALFORMED_JSON ? "body" : null,
        null,
        error.statusCode
      );
    }

    const unavailable = databaseUnavailableError(error);
    if (unavailable) {
      return errorResponse(unavailable.message, unavailable.code, null, null, unavailable.statusCode);
    }

    console.error("Unhandled error in POST /api/assets:", error instanceof Error ? error.name : "UnknownError");

    return errorResponse(
      "Đã xảy ra lỗi hệ thống nội bộ.",
      ASSET_ERROR_CODES.INTERNAL_SERVER_ERROR,
      null,
      null,
      500
    );
  }
}

export async function POST(request: NextRequest) {
  const response = await createAssetResponse(request);
  response.headers.set("X-Content-Type-Options", "nosniff");
  return response;
}
