import { NextRequest } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { prisma } from "@/app/api/_lib/prisma";
import { resolveAuthenticatedUserId } from "@/lib/auth";
import { AppError } from "@/lib/errors";
import { errorResponse, successResponse } from "@/lib/api-response";
import { databaseUnavailableError } from "@/lib/prisma-errors";
import { allocationService } from "@/modules/asset-allocation/allocation.service";

/**
 * GET /api/allocations/options
 * Trả về danh mục đơn vị, vị trí và người dùng đang hoạt động phục vụ form phân bổ / bàn giao (Sprint 3).
 * Yêu cầu Bearer JWT hợp lệ và quyền asset.allocation.read (fail-closed RBAC).
 */
export async function GET(request: NextRequest) {
  try {
    const actorId = await resolveAuthenticatedUserId(request);
    await allocationService.authorize(prisma, actorId, "asset.allocation.read");

    const [departments, locations, users] = await Promise.all([
      prisma.department.findMany({
        where: { isActive: true },
        select: {
          id: true,
          departmentCode: true,
          departmentName: true,
        },
        orderBy: { departmentName: "asc" },
      }),
      prisma.location.findMany({
        where: { isActive: true },
        select: {
          id: true,
          locationCode: true,
          locationName: true,
          locationType: true,
        },
        orderBy: { locationName: "asc" },
      }),
      prisma.user.findMany({
        where: { isActive: true },
        select: {
          id: true,
          username: true,
          fullName: true,
          email: true,
          departmentId: true,
          department: {
            select: {
              id: true,
              departmentName: true,
            },
          },
        },
        orderBy: { fullName: "asc" },
      }),
    ]);

    return successResponse(
      {
        departments: departments.map((dept) => ({
          id: dept.id.toString(),
          departmentCode: dept.departmentCode,
          departmentName: dept.departmentName,
        })),
        locations: locations.map((loc) => ({
          id: loc.id.toString(),
          locationCode: loc.locationCode,
          locationName: loc.locationName,
          locationType: loc.locationType,
        })),
        users: users.map((user) => ({
          id: user.id.toString(),
          username: user.username,
          fullName: user.fullName,
          email: user.email,
          departmentId: user.departmentId ? user.departmentId.toString() : null,
          departmentName: user.department?.departmentName ?? null,
        })),
      },
      "Lấy danh mục phân bổ thành công",
      200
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
