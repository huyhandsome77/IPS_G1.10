import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "../../app/api/_lib/prisma";
import { applyProtectedApiHeaders, errorResponse, paginatedResponse, successResponse } from "../../lib/api-response";
import { resolveAuthenticatedUserId } from "../../lib/auth";
import { AppError, BadRequestError } from "../../lib/errors";
import { databaseUnavailableError } from "../../lib/prisma-errors";
import { NotificationIdSchema, NotificationListQuerySchema } from "./notification.schema";
import { NotificationService } from "./notification.service";

type InboxService = Pick<NotificationService, "list" | "unreadCount" | "markRead" | "markAllRead">;
type Context = { params: Promise<{ id: string }> };

export function protectNotificationResponse<T extends NextResponse>(response: T): T {
  applyProtectedApiHeaders(response); // Merge Vary and retain the existing 401 challenge.
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("X-Content-Type-Options", "nosniff");
  return response;
}

function query(request: NextRequest, list: boolean) {
  const params = request.nextUrl.searchParams;
  if ([...params.keys()].some(key => params.getAll(key).length !== 1))
    throw new BadRequestError("Không chấp nhận tham số truy vấn trùng lặp.", "VALIDATION_ERROR");
  if (!list && params.size !== 0)
    throw new BadRequestError("API này không nhận tham số truy vấn.", "VALIDATION_ERROR");
  return Object.fromEntries(params);
}

async function requireNoBody(request: NextRequest): Promise<void> {
  const invalid = () => new BadRequestError("API này không nhận nội dung yêu cầu.", "VALIDATION_ERROR");
  // Also reject body framing when a transport hides GET bodies from the Web Request.
  const length = request.headers.get("content-length");
  if ((length !== null && !/^0+$/.test(length)) || request.headers.has("transfer-encoding")) throw invalid();
  if (request.bodyUsed) throw invalid();
  const reader = request.body?.getReader();
  if (!reader) return;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) return;
      if (chunk.value.byteLength !== 0) {
        // Cancellation is cleanup, not a business write. Do not wait for a hostile
        // stream's cancel hook or buffer its remaining payload before rejecting.
        void reader.cancel().catch(() => undefined);
        throw invalid();
      }
    }
  } finally { reader.releaseLock(); }
}

function failure(error: unknown): NextResponse {
  if (error instanceof z.ZodError)
    return errorResponse("Yêu cầu không hợp lệ.", "VALIDATION_ERROR", null, null, 400);
  const safe = error instanceof AppError ? error : databaseUnavailableError(error);
  if (safe) return errorResponse(safe.statusCode >= 500
    ? (safe.statusCode === 503 ? "Dịch vụ tạm thời không khả dụng." : "Đã xảy ra lỗi nội bộ.")
    : safe.message, safe.code, null, null, safe.statusCode);
  return errorResponse("Đã xảy ra lỗi nội bộ.", "INTERNAL_SERVER_ERROR", null, null, 500);
}

export function createNotificationController(service: InboxService = new NotificationService(prisma),
  authenticate: (request: NextRequest) => Promise<bigint> = resolveAuthenticatedUserId) {
  const endpoint = (run: (recipient: bigint, request: NextRequest, context: Context) => Promise<NextResponse>) =>
    async (request: NextRequest, context: Context = { params: Promise.resolve({ id: "" }) }) => {
      try {
        const recipient = await authenticate(request);
        await requireNoBody(request);
        return protectNotificationResponse(await run(recipient, request, context));
      } catch (error) { return protectNotificationResponse(failure(error)); }
    };
  return {
    list: endpoint(async (recipient, request) => {
      const result = await service.list(recipient, NotificationListQuerySchema.parse(query(request, true)));
      return paginatedResponse(result.data, result.pagination);
    }),
    unreadCount: endpoint(async (recipient, request) => {
      query(request, false);
      return successResponse(await service.unreadCount(recipient), "Lấy số thông báo chưa đọc thành công.");
    }),
    markRead: endpoint(async (recipient, request, context) => {
      query(request, false);
      const id = BigInt(NotificationIdSchema.parse((await context.params).id));
      return successResponse(await service.markRead(recipient, id), "Đánh dấu thông báo đã đọc thành công.");
    }),
    markAllRead: endpoint(async (recipient, request) => {
      query(request, false);
      return successResponse(await service.markAllRead(recipient), "Đánh dấu tất cả thông báo đã đọc thành công.");
    }),
  };
}
export const notificationController = createNotificationController();
