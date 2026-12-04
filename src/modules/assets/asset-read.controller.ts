import type { NextRequest } from "next/server";
import { prisma } from "../../app/api/_lib/prisma";
import { resolveAuthenticatedUserId } from "../../lib/auth";
import { AppError } from "../../lib/errors";
import { databaseUnavailableError } from "../../lib/prisma-errors";
import { errorResponse, successResponse } from "../../lib/api-response";
import { allocationPolicy, type AllocationPolicy, type PolicyClient } from "../asset-allocation/allocation.policy";
import { assetService } from "./asset.service";

export function createAssetReadController(service = assetService, policy: AllocationPolicy = allocationPolicy,
  db: PolicyClient = prisma, authenticate = resolveAuthenticatedUserId) {
  const failure = (error: unknown) => {
    const safe = error instanceof AppError ? error : databaseUnavailableError(error);
    return errorResponse(safe?.message ?? "Asset lookup failed.", safe?.code ?? "INTERNAL_SERVER_ERROR", null, null, safe?.statusCode ?? 500);
  };
  return {
    async collection(request: NextRequest) {
      try {
        const actor = await authenticate(request);
        const access = await policy.authorize(db, actor, "asset.read");
        if (!access?.assets) throw new AppError("Asset data scope is required.", 403, "AUTHORIZATION_NOT_CONFIGURED");
        const code = request.nextUrl.searchParams.get("assetCode");
        return code !== null
          ? successResponse(await service.getAssetByCode(code, access.assets), "Lấy thông tin tài sản thành công", 200)
          : successResponse(await service.getAssetsList(access.assets), "Lấy danh sách hồ sơ tài sản thành công", 200);
      } catch (error) { return failure(error); }
    },
    async detail(request: NextRequest, context: { params: Promise<{ id: string }> }) {
      try {
        const actor = await authenticate(request);
        const access = await policy.authorize(db, actor, "asset.read");
        if (!access?.assets) throw new AppError("Asset data scope is required.", 403, "AUTHORIZATION_NOT_CONFIGURED");
        return successResponse(await service.getAssetById((await context.params).id, access.assets), "Lấy thông tin chi tiết tài sản thành công", 200);
      } catch (error) { return failure(error); }
    },
  };
}
export const assetReadController = createAssetReadController();
