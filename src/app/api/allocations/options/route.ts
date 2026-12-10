import { NextRequest } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { resolveAuthenticatedUserId } from "../../../../lib/auth";
import { AppError } from "../../../../lib/errors";
import { errorResponse } from "../../../../lib/api-response";
import { databaseUnavailableError } from "../../../../lib/prisma-errors";

/**
 * GET /api/allocations/options
 * Fail-closed until scoped directory/location authorization contract is confirmed (Blocker B05).
 * Never exposes organization-wide users, emails, departments, or locations via ticket-read grants.
 */
export async function GET(request: NextRequest) {
  try {
    await resolveAuthenticatedUserId(request);
    throw new AppError(
      "Allocation directory options are disabled until scoped directory and location permissions are approved.",
      403,
      "AUTHORIZATION_NOT_CONFIGURED"
    );
  } catch (error) {
    unstable_rethrow(error);

    if (error instanceof AppError) {
      return errorResponse(error.message, error.code, null, null, error.statusCode);
    }

    const unavailable = databaseUnavailableError(error);
    if (unavailable) {
      return errorResponse(
        unavailable.message,
        unavailable.code,
        null,
        null,
        unavailable.statusCode
      );
    }

    console.error(
      "Unhandled error in GET /api/allocations/options:",
      error instanceof Error ? error.name : "UnknownError"
    );

    return errorResponse(
      "Đã xảy ra lỗi nội bộ khi tải danh mục phân bổ.",
      "INTERNAL_SERVER_ERROR",
      null,
      null,
      500
    );
  }
}
