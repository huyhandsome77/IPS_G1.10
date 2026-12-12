import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "../../app/api/_lib/prisma";
import { errorResponse, paginatedResponse, successResponse } from "../../lib/api-response";
import { resolveAuthenticatedUserId } from "../../lib/auth";
import { AppError, BadRequestError } from "../../lib/errors";
import { BODY_LIMITS, readBoundedJsonBody } from "../../lib/http-body";
import type { Permission, SecurityDb } from "../../lib/security/grants";
import { mapMovementPrismaError } from "./movement.rules";
import {
  AssetCodeParamSchema,
  CancelMovementSchema,
  CreateRecoverySchema,
  CreateTransferSchema,
  DeliverRecoverySchema,
  DeliverTransferSchema,
  IdSchema,
  LocationChangeSchema,
  MovementEligibleQuerySchema,
  MovementHistoryQuerySchema,
  MovementListQuerySchema,
  MovementOptionsQuerySchema,
  PatchRecoverySchema,
  PatchTransferSchema,
  ReceiptSchema,
  ReconcileMovementSchema,
  UnifiedMovementHistoryQuerySchema,
} from "./movement.schema";
import { movementService, type MovementService } from "./movement.service";

type Context = { params: Promise<{ id?: string }> };

function parseQuery(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  if ([...params.keys()].some((key) => params.getAll(key).length !== 1)) {
    throw new BadRequestError("Duplicate query parameters are not allowed.", "VALIDATION_ERROR");
  }
  return Object.fromEntries(params);
}

async function parseBody(request: NextRequest) {
  return readBoundedJsonBody(request, BODY_LIMITS.ALLOCATION_JSON_BYTES);
}

function handleFailure(error: unknown) {
  if (error instanceof z.ZodError) {
    const isReceiptNote = error.issues.some((i) => i.message === "RECEIPT_NOTE_REQUIRED");
    return errorResponse(
      isReceiptNote ? "A reason is required when refusing receipt." : "Invalid request.",
      isReceiptNote ? "RECEIPT_NOTE_REQUIRED" : "VALIDATION_ERROR",
      error.issues[0]?.path.join(".") ?? null,
      error.issues.map(({ path, message }) => ({ path, message })),
      400
    );
  }
  if (error instanceof AppError) {
    return errorResponse(error.message, error.code, null, null, error.statusCode);
  }
  const mapped = mapMovementPrismaError(error);
  if (mapped) {
    return errorResponse(mapped.message, mapped.code, null, null, mapped.statusCode);
  }
  return errorResponse("An internal error occurred.", "INTERNAL_SERVER_ERROR", null, null, 500);
}

function paginated(result: { data: unknown; pagination: unknown }) {
  return paginatedResponse(result.data, result.pagination);
}

export function createMovementController(
  service: MovementService = movementService,
  authenticate: (request: NextRequest) => Promise<bigint> = resolveAuthenticatedUserId,
  db: SecurityDb = prisma
) {
  const guarded = (
    permission: Permission | null,
    run: (actorId: bigint, request: NextRequest, ctx: Context) => Promise<NextResponse>
  ) => {
    return async (request: NextRequest, ctx: Context = { params: Promise.resolve({ id: "" }) }) => {
      try {
        const actorId = await authenticate(request);
        if (permission !== null) {
          await service.authorize(db, actorId, permission);
        }
        return await run(actorId, request, ctx);
      } catch (error) {
        return handleFailure(error);
      }
    };
  };

  return {
    // G1GO-49: Transfers (8 APIs)
    eligibleForTransfer: guarded("asset.transfer.create", async (actor, req) =>
      paginated(await service.eligibleForTransfer(actor, MovementEligibleQuerySchema.parse(parseQuery(req))))
    ),
    createTransfer: guarded("asset.transfer.create", async (actor, req) =>
      successResponse(
        await service.createTransfer(actor, CreateTransferSchema.parse(await parseBody(req))),
        "Tạo phiếu điều chuyển nháp thành công.",
        201
      )
    ),
    listTransfers: guarded("asset.transfer.read", async (actor, req) =>
      paginated(await service.listTransfers(actor, MovementListQuerySchema.parse(parseQuery(req))))
    ),
    detailTransfer: guarded("asset.transfer.read", async (actor, _req, ctx) =>
      successResponse(await service.detailTransfer(actor, BigInt(IdSchema.parse((await ctx.params).id))))
    ),
    patchTransfer: guarded("asset.transfer.update", async (actor, req, ctx) =>
      successResponse(
        await service.patchTransfer(
          actor,
          BigInt(IdSchema.parse((await ctx.params).id)),
          PatchTransferSchema.parse(await parseBody(req))
        ),
        "Cập nhật phiếu điều chuyển thành công."
      )
    ),
    deliverTransfer: guarded("asset.transfer.deliver", async (actor, req, ctx) =>
      successResponse(
        await service.deliverTransfer(
          actor,
          BigInt(IdSchema.parse((await ctx.params).id)),
          DeliverTransferSchema.parse(await parseBody(req))
        ),
        "Ghi nhận bàn giao điều chuyển thành công."
      )
    ),
    cancelTransfer: guarded("asset.transfer.cancel", async (actor, req, ctx) => {
      const { transaction, isExceptional } = await service.cancelTransfer(
        actor,
        BigInt(IdSchema.parse((await ctx.params).id)),
        CancelMovementSchema.parse(await parseBody(req))
      );
      return successResponse(
        transaction,
        isExceptional ? "Hủy ngoại lệ phiếu điều chuyển thành công." : "Hủy phiếu điều chuyển thành công."
      );
    }),
    receiptTransfer: guarded("asset.transfer.receive", async (actor, req, ctx) => {
      const dto = ReceiptSchema.parse(await parseBody(req));
      const data = await service.receiptTransfer(actor, BigInt(IdSchema.parse((await ctx.params).id)), dto);
      return successResponse(
        data,
        dto.result === "RECEIVED"
          ? "Xác nhận tiếp nhận điều chuyển thành công."
          : "Đã ghi nhận từ chối tiếp nhận; phiếu chuyển sang trạng thái chờ đối chiếu."
      );
    }),

    // G1GO-50: Recoveries (8 APIs)
    eligibleForRecovery: guarded("asset.recovery.create", async (actor, req) =>
      paginated(await service.eligibleForRecovery(actor, MovementEligibleQuerySchema.parse(parseQuery(req))))
    ),
    createRecovery: guarded("asset.recovery.create", async (actor, req) =>
      successResponse(
        await service.createRecovery(actor, CreateRecoverySchema.parse(await parseBody(req))),
        "Tạo phiếu thu hồi nháp thành công.",
        201
      )
    ),
    listRecoveries: guarded("asset.recovery.read", async (actor, req) =>
      paginated(await service.listRecoveries(actor, MovementListQuerySchema.parse(parseQuery(req))))
    ),
    detailRecovery: guarded("asset.recovery.read", async (actor, _req, ctx) =>
      successResponse(await service.detailRecovery(actor, BigInt(IdSchema.parse((await ctx.params).id))))
    ),
    patchRecovery: guarded("asset.recovery.update", async (actor, req, ctx) =>
      successResponse(
        await service.patchRecovery(
          actor,
          BigInt(IdSchema.parse((await ctx.params).id)),
          PatchRecoverySchema.parse(await parseBody(req))
        ),
        "Cập nhật phiếu thu hồi thành công."
      )
    ),
    deliverRecovery: guarded("asset.recovery.deliver", async (actor, req, ctx) =>
      successResponse(
        await service.deliverRecovery(
          actor,
          BigInt(IdSchema.parse((await ctx.params).id)),
          DeliverRecoverySchema.parse(await parseBody(req))
        ),
        "Ghi nhận bàn giao thu hồi thành công."
      )
    ),
    cancelRecovery: guarded("asset.recovery.cancel", async (actor, req, ctx) => {
      const { transaction, isExceptional } = await service.cancelRecovery(
        actor,
        BigInt(IdSchema.parse((await ctx.params).id)),
        CancelMovementSchema.parse(await parseBody(req))
      );
      return successResponse(
        transaction,
        isExceptional ? "Hủy ngoại lệ phiếu thu hồi thành công." : "Hủy phiếu thu hồi thành công."
      );
    }),
    receiptRecovery: guarded("asset.recovery.receive", async (actor, req, ctx) => {
      const dto = ReceiptSchema.parse(await parseBody(req));
      const data = await service.receiptRecovery(actor, BigInt(IdSchema.parse((await ctx.params).id)), dto);
      return successResponse(
        data,
        dto.result === "RECEIVED"
          ? "Xác nhận tiếp nhận thu hồi thành công."
          : "Đã ghi nhận từ chối tiếp nhận; phiếu chuyển sang trạng thái chờ đối chiếu."
      );
    }),

    // G1GO-74: Location Change (1 API — [id] carries assetCode)
    changeLocation: guarded("asset.relocation.create", async (actor, req, ctx) =>
      successResponse(
        await service.changeLocation(
          actor,
          AssetCodeParamSchema.parse((await ctx.params).id),
          LocationChangeSchema.parse(await parseBody(req))
        ),
        "Thay đổi vị trí tài sản thành công.",
        201
      )
    ),

    // G1GO-75: Histories (3 APIs — [id] carries assetCode)
    transferHistory: guarded("asset.movement.history.read", async (actor, req, ctx) =>
      paginated(
        await service.transferHistory(
          actor,
          AssetCodeParamSchema.parse((await ctx.params).id),
          MovementHistoryQuerySchema.parse(parseQuery(req))
        )
      )
    ),
    recoveryHistory: guarded("asset.movement.history.read", async (actor, req, ctx) =>
      paginated(
        await service.recoveryHistory(
          actor,
          AssetCodeParamSchema.parse((await ctx.params).id),
          MovementHistoryQuerySchema.parse(parseQuery(req))
        )
      )
    ),
    movementHistory: guarded("asset.movement.history.read", async (actor, req, ctx) =>
      paginated(
        await service.movementHistory(
          actor,
          AssetCodeParamSchema.parse((await ctx.params).id),
          UnifiedMovementHistoryQuerySchema.parse(parseQuery(req))
        )
      )
    ),

    // Shared APIs: Reconcile (API-21) & Scoped Options (API-22)
    reconcile: guarded("asset.movement.reconcile", async (actor, req, ctx) =>
      successResponse(
        await service.reconcile(
          actor,
          BigInt(IdSchema.parse((await ctx.params).id)),
          ReconcileMovementSchema.parse(await parseBody(req))
        ),
        "Hoàn tất đối chiếu; phiếu đã kết thúc và tài sản được mở khóa để lập phiếu mới."
      )
    ),
    // Operation-specific permission check is executed immediately inside service.options().
    options: guarded(null, async (actor, req) =>
      paginated(await service.options(actor, MovementOptionsQuerySchema.parse(parseQuery(req))))
    ),
  };
}

export const movementController = createMovementController();
