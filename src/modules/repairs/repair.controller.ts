import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "../../app/api/_lib/prisma";
import { createAuthenticatedUserResolver } from "../../lib/auth";
import { applyProtectedApiHeaders, errorResponse, successResponse } from "../../lib/api-response";
import { AppError, BadRequestError, UnauthorizedError } from "../../lib/errors";
import { readBoundedJsonBody } from "../../lib/http-body";
import { createSupabaseIdentityProvider, type IdentityProvider } from "../../lib/security/supabase";
import { RepairId, Empty, RequestKey } from "./repair.schema";
import { type RepairActor } from "./repair.policy";
import { createPrismaRepairAssessment } from "./repair-assessment";
import { RepairService, type RepairAction } from "./repair.service";

type Context = { params: Promise<{ id?: string; oid?: string }> };
type Route = (request: NextRequest, context: Context) => Promise<NextResponse>;
const bodyLimit = 16 * 1024;

export function createRepairActorResolver(identity: IdentityProvider = createSupabaseIdentityProvider()) {
  return async (request: NextRequest): Promise<RepairActor> => {
    let subject: string | undefined;
    const id = await createAuthenticatedUserResolver(prisma, {
      async verify(token) { const value = await identity.verify(token); subject = value.subject; return value; },
    })(request);
    if (!subject) throw new UnauthorizedError("Không xác định được tài khoản.", "AUTH_REQUIRED");
    return { id, subject };
  };
}

function query(request: NextRequest) {
  const entries = request.nextUrl.searchParams;
  if (new Set(entries.keys()).size !== [...entries.keys()].length)
    throw new BadRequestError("Không được gửi tham số truy vấn lặp.", "VALIDATION_ERROR");
  return Object.fromEntries(entries);
}

export function createRepairController(service: RepairService, authenticate = createRepairActorResolver()) {
  const route = (write: boolean, handle: (request: NextRequest, actor: RepairActor, context: Context) => Promise<NextResponse>): Route =>
    async (request, context) => {
      let response: NextResponse;
      try {
        const actor = await authenticate(request);
        if (!write && (request.body !== null || request.headers.has("transfer-encoding") ||
          request.headers.has("content-length") && !/^0+$/.test(request.headers.get("content-length")!))) {
          void request.body?.cancel().catch(() => undefined);
          throw new BadRequestError("Yêu cầu đọc không nhận request body.", "VALIDATION_ERROR");
        }
        response = await handle(request, actor, context);
      } catch (error) {
        if (error instanceof z.ZodError) {
          const field = error.issues[0]?.path.at(-1)?.toString() ?? null;
          response = errorResponse("Dữ liệu không hợp lệ.", "VALIDATION_ERROR", field, null, 400);
        } else if (error instanceof AppError) {
          response = errorResponse(error.statusCode >= 500 ? "Dịch vụ tạm thời không khả dụng." : error.message, error.code, null, null, error.statusCode);
        } else {
          response = errorResponse("Đã xảy ra lỗi nội bộ.", "INTERNAL_SERVER_ERROR", null, null, 500);
        }
      }
      applyProtectedApiHeaders(response);
      response.headers.set("Cache-Control", "private, no-store");
      response.headers.set("X-Content-Type-Options", "nosniff");
      return response;
    };
  const change = (action: RepairAction) => route(true, async (request, actor, context) => {
    Empty.parse(query(request));
    const params = await context.params;
    const id = BigInt(RepairId.parse(params.id)), oid = action === "EXCLUDE" ? BigInt(RepairId.parse(params.oid)) : undefined;
    const key = RequestKey.parse(request.headers.get("idempotency-key"));
    const result = await service.change(actor, id, key, action, await readBoundedJsonBody(request, bodyLimit, { requireObject: true }), oid);
    return successResponse(result.data, result.replayed ? "Yêu cầu đã được xử lý." : "Thao tác thành công",
      action === "OBSERVE" && !result.replayed ? 201 : 200);
  });
  return {
    list: route(false, async (request, actor) => NextResponse.json({ success: true, ...await service.list(actor, query(request)) })),
    detail: route(false, async (request, actor, context) =>
      successResponse(await service.detail(actor, BigInt(RepairId.parse((await context.params).id)), query(request)))),
    assetHistory: route(false, async (request, actor, context) =>
      NextResponse.json({ success: true, ...await service.assetHistory(actor, BigInt(RepairId.parse((await context.params).id)), query(request)) })),
    confirmResult: route(true, async (request, actor, context) => {
      Empty.parse(query(request));
      const id = BigInt(RepairId.parse((await context.params).id));
      const key = RequestKey.parse(request.headers.get("idempotency-key"));
      const result = await service.confirmResult(actor, id, key, await readBoundedJsonBody(request, bodyLimit, { requireObject: true }));
      return successResponse(result.data, result.replayed ? "Yêu cầu đã được xử lý." : "Đã xác nhận kết quả sửa chữa",
        result.replayed ? 200 : 201);
    }),
    create: route(true, async (request, actor) => {
      Empty.parse(query(request));
      const key = RequestKey.parse(request.headers.get("idempotency-key"));
      const result = await service.create(actor, key, await readBoundedJsonBody(request, bodyLimit, { requireObject: true }));
      return successResponse(result.data, result.replayed ? "Yêu cầu đã được xử lý." : "Đã tạo phiếu sửa chữa", result.replayed ? 200 : 201);
    }),
    change,
  };
}

const defaultRepairAssessment =
  process.env.REPAIR_ASSESSMENT_ENABLED === "true"
    ? createPrismaRepairAssessment()
    : undefined;

export const repairController = createRepairController(
  new RepairService(prisma, undefined, undefined, defaultRepairAssessment)
);
