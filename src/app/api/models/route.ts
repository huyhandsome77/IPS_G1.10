import { NextRequest } from "next/server";
import { AppError } from "../../../lib/errors";
import { errorResponse, successResponse } from "../../../lib/api-response";
import { MODEL_ERROR_CODES } from "../../../modules/models/model.constants";
import { CreateModelSchema } from "../../../modules/models/model.schema";
import { modelService } from "../../../modules/models/model.service";
import type { CreateModelDto } from "../../../modules/models/model.types";

/**
 * GET /api/models
 * Returns list of asset models. Supports query parameters:
 *  - categoryId: string BigInt (filters models belonging to this category)
 *  - isActive: 'true' | 'false' (filters active status, defaults to all if omitted)
 *  - search: string (filters modelName or modelCode)
 */
export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const categoryId = searchParams.get("categoryId") || undefined;
    const isActiveParam = searchParams.get("isActive");
    const search = searchParams.get("search") || undefined;

    const query: { categoryId?: string; isActive?: boolean; search?: string } = {
      categoryId,
      search,
    };

    if (isActiveParam !== null) {
      query.isActive = isActiveParam === "true";
    }

    const data = await modelService.getModels(query);
    return successResponse(data, "Lấy danh sách mẫu tài sản thành công", 200);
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

    console.error("Unhandled error in GET /api/models:", error);
    return errorResponse(
      "Đã xảy ra lỗi nội bộ khi lấy danh sách mẫu tài sản.",
      MODEL_ERROR_CODES.INTERNAL_SERVER_ERROR,
      null,
      process.env.NODE_ENV === "development" ? String(error) : null,
      500
    );
  }
}

/**
 * POST /api/models
 * Creates a new Asset Model associated with an active Category.
 */
export async function POST(request: NextRequest) {
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return errorResponse(
        "Request body must be valid JSON.",
        MODEL_ERROR_CODES.MALFORMED_JSON,
        "body",
        null,
        400
      );
    }

    if (!body || typeof body !== "object") {
      return errorResponse(
        "Request body must be a JSON object.",
        MODEL_ERROR_CODES.MALFORMED_JSON,
        "body",
        null,
        400
      );
    }

    const parseResult = CreateModelSchema.safeParse(body);
    if (!parseResult.success) {
      const issues = parseResult.error.issues;
      const firstIssue = issues[0];
      return errorResponse(
        firstIssue?.message || "Dữ liệu yêu cầu không hợp lệ.",
        MODEL_ERROR_CODES.VALIDATION_ERROR,
        firstIssue?.path.join(".") || "body",
        issues,
        400
      );
    }

    const createdModel = await modelService.createModel(
      parseResult.data as CreateModelDto
    );

    return successResponse(
      createdModel,
      "Tạo mới mẫu tài sản thành công",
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

    console.error("Unhandled error in POST /api/models:", error);
    return errorResponse(
      "Đã xảy ra lỗi nội bộ khi tạo mẫu tài sản.",
      MODEL_ERROR_CODES.INTERNAL_SERVER_ERROR,
      null,
      process.env.NODE_ENV === "development" ? String(error) : null,
      500
    );
  }
}
