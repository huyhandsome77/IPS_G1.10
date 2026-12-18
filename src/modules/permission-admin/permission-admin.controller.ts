import { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { resolveAuthenticatedUserId } from "@/lib/auth";
import { errorResponse, successResponse } from "@/lib/api-response";
import { AppError } from "@/lib/errors";
import { readBoundedJsonBody } from "@/lib/http-body";
import { databaseUnavailableError } from "@/lib/prisma-errors";
import { AdminIdSchema, AdminPermissionQuerySchema, CreateGrantSchema } from "./permission-admin.schema";
import { PermissionAdminService, permissionAdminService } from "./permission-admin.service";

type Context = { params: Promise<{ id?: string }> };
function failure(error: unknown) {
  if (error instanceof z.ZodError) return errorResponse("Thông tin phân quyền chưa hợp lệ. Kiểm tra các trường đã nhập.", "VALIDATION_ERROR", error.issues[0]?.path.join(".") ?? null, null, 400);
  if (error instanceof AppError) return errorResponse(error.message, error.code, null, null, error.statusCode);
  const unavailable = databaseUnavailableError(error);
  if (unavailable) return errorResponse("Dịch vụ tạm thời không khả dụng. Vui lòng thử lại.", unavailable.code, null, null, 503);
  if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034", "P2025"].includes(error.code))
    return errorResponse("Dữ liệu vừa thay đổi. Vui lòng tải lại và thử lại.", "TRANSACTION_CONFLICT", null, null, 409);
  return errorResponse("Không thể thực hiện quản lý quyền lúc này.", "INTERNAL_SERVER_ERROR", null, null, 500);
}

export function createPermissionAdminController(service: PermissionAdminService = permissionAdminService,
  authenticate: (request: NextRequest) => Promise<bigint> = resolveAuthenticatedUserId) {
  const endpoint = (run: (actor: bigint, request: NextRequest, context: Context) => Promise<ReturnType<typeof successResponse>>) =>
    async (request: NextRequest, context: Context = { params: Promise.resolve({ id: "" }) }) => {
      try {
        const actor = await authenticate(request);
        await service.authorize(actor); // Before body/query parsing or exposing management data.
        return await run(actor, request, context);
      } catch (error) { return failure(error); }
    };
  return {
    overview: endpoint(async (actor, request) => {
      const params = request.nextUrl.searchParams;
      if ([...params.keys()].some(key => params.getAll(key).length !== 1)) throw new AppError("Tham số bị lặp.", 400, "VALIDATION_ERROR");
      return successResponse(await service.overview(actor, AdminPermissionQuerySchema.parse(Object.fromEntries(params))));
    }),
    grant: endpoint(async (actor, request) => {
      const input = CreateGrantSchema.parse(await readBoundedJsonBody(request, 4096));
      const result = await service.grant(actor, input);
      return successResponse(result, result.created ? "Đã cấp quyền." : "Quyền đã được cấp trước đó.", result.created ? 201 : 200);
    }),
    revoke: endpoint(async (actor, _request, context) => successResponse(await service.revoke(actor, BigInt(AdminIdSchema.parse((await context.params).id))), "Đã thu hồi quyền.")),
  };
}
export const permissionAdminController = createPermissionAdminController();
