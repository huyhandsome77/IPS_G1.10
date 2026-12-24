import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "../../app/api/_lib/prisma";
import { resolveAuthenticatedUserId } from "../../lib/auth";
import { applyProtectedApiHeaders, successResponse, paginatedResponse, errorResponse } from "../../lib/api-response";
import { readBoundedJsonBody } from "../../lib/http-body";
import { AppError, BadRequestError } from "../../lib/errors";
import { databaseUnavailableError } from "../../lib/prisma-errors";
import { MaintenancePlanService } from "./maintenance-plan.service";
import { MaintenanceLifecycleService } from "./maintenance-lifecycle.service";
import { MaintenanceQueryService } from "./maintenance-query.service";
import { MaintenanceQueryBudgetError, pagination } from "./maintenance-query.types";
import { MaintenanceId, PlanListQuery, PlanDetailQuery, PeriodListQuery, PeriodDetailQuery, AssetMaintenanceQuery, ProgressQuery,
  EmptyQuery, CreatePlanSchema, UpdatePlanSchema, LifecycleSchema, MAINTENANCE_BODY_BYTES } from "./maintenance.schema";

type Context = { params: Promise<{ id: string }> };
type PlanApi = Pick<MaintenancePlanService, "createPlan" | "listPlans" | "getPlanDetail" | "updatePlan">;
type LifecycleApi = Pick<MaintenanceLifecycleService, "pausePlan" | "resumePlan" | "endPlan">;
type QueryApi = Pick<MaintenanceQueryService, "listPeriods" | "periodDetail" | "listAssets" | "progress">;
export function protectMaintenanceResponse<T extends NextResponse>(response: T): T {
  applyProtectedApiHeaders(response); response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("X-Content-Type-Options", "nosniff"); return response;
}
function query(request: NextRequest) {
  const params = request.nextUrl.searchParams, seen = new Set<string>();
  for (const key of params.keys()) { if (seen.has(key)) throw new BadRequestError("Duplicate query parameter.", "VALIDATION_ERROR"); seen.add(key); }
  return Object.fromEntries(params);
}
function noBody(request: NextRequest) {
  const length = request.headers.get("content-length");
  if ((length !== null && !/^0+$/.test(length)) || request.headers.has("transfer-encoding") || request.bodyUsed || request.body !== null) {
    void request.body?.cancel().catch(() => undefined);
    throw new BadRequestError("This read API does not accept a body.", "VALIDATION_ERROR");
  }
}
function failure(error: unknown) {
  if (error instanceof z.ZodError) return errorResponse("Yêu cầu không hợp lệ.", "VALIDATION_ERROR", null, null, 400);
  if (error instanceof MaintenanceQueryBudgetError) return errorResponse(error.message, error.code, "filters", { budget: error.budget }, 400);
  const safe = error instanceof AppError ? error : databaseUnavailableError(error);
  return safe ? errorResponse(safe.statusCode >= 500 ? "Dịch vụ tạm thời không khả dụng." : safe.message, safe.code, null, null, safe.statusCode)
    : errorResponse("Đã xảy ra lỗi nội bộ.", "INTERNAL_SERVER_ERROR", null, null, 500);
}
// Explicit wire whitelist: the Lifecycle service's generation metrics and private
// state never become part of the public Plan DTO.
function writeDto(value: object) {
  const data = value as Record<string, unknown>;
  const keys = ["id", "assetId", "planCode", "name", "status", "version", "revisionNo", "anchorDate", "intervalValue", "intervalUnit",
    "checklist", "createdBy", "updatedBy", "createdAt", "updatedAt"];
  return { ...Object.fromEntries(keys.map(k => [k, data[k]])), endedAt: data.endedAt ?? null, endReason: data.endReason ?? null };
}
export function createMaintenanceController(plans: PlanApi = new MaintenancePlanService(prisma),
  lifecycle: LifecycleApi = new MaintenanceLifecycleService(prisma), reads: QueryApi = new MaintenanceQueryService(prisma),
  authenticate: (request: NextRequest) => Promise<bigint> = resolveAuthenticatedUserId) {
  const endpoint = (write: boolean, run: (id: bigint, r: NextRequest, c: Context) => Promise<NextResponse>) =>
    async (request: NextRequest, context: Context = { params: Promise.resolve({ id: "" }) }) => {
      try { const actor = await authenticate(request); if (!write) noBody(request); return protectMaintenanceResponse(await run(actor, request, context)); }
      catch (error) { return protectMaintenanceResponse(failure(error)); }
    };
  const id = async (c: Context) => BigInt(MaintenanceId.parse((await c.params).id));
  const body = (r: NextRequest) => readBoundedJsonBody(r, MAINTENANCE_BODY_BYTES, { requireObject: true });
  const mutation = (name: "pausePlan" | "resumePlan" | "endPlan") => endpoint(true, async (userId, r, c) => {
    EmptyQuery.parse(query(r)); const key = await id(c), input = LifecycleSchema.parse(await body(r));
    return successResponse(writeDto(await lifecycle[name]({ id: userId }, key, input)));
  });
  return {
    listPlans: endpoint(false, async (userId, r) => { const result = await plans.listPlans({ id: userId }, PlanListQuery.parse(query(r))); return paginatedResponse(result.data, result.pagination); }),
    createPlan: endpoint(true, async (userId, r) => { EmptyQuery.parse(query(r)); return successResponse(writeDto(await plans.createPlan({ id: userId }, CreatePlanSchema.parse(await body(r)))), "Tạo kế hoạch thành công.", 201); }),
    planDetail: endpoint(false, async (userId, r, c) => {
      const result = await plans.getPlanDetail({ id: userId }, await id(c), PlanDetailQuery.parse(query(r)));
      const history = <T>(h: { data: T[]; page: number; limit: number; total: number }) => ({ data: h.data, pagination: pagination(h.page, h.limit, h.total) });
      return successResponse({ ...result, revisions: history(result.revisions), audit: history(result.audit),
        pauses: history({ ...result.pauses, data: result.pauses.data.map(p => ({ ...p, effectiveTo: p.resumedAt ?? result.endedAt })) }) });
    }),
    updatePlan: endpoint(true, async (userId, r, c) => { EmptyQuery.parse(query(r)); const key = await id(c); return successResponse(writeDto(await plans.updatePlan({ id: userId }, key, UpdatePlanSchema.parse(await body(r))))); }),
    pause: mutation("pausePlan"), resume: mutation("resumePlan"), end: mutation("endPlan"),
    listPeriods: endpoint(false, async (userId, r) => { const q = query(r); PeriodListQuery.parse(q); const result = await reads.listPeriods({ id: userId }, q);
      const response = paginatedResponse(result.data, result.pagination); return NextResponse.json({ ...await response.json(), queryWindow: result.queryWindow }); }),
    periodDetail: endpoint(false, async (userId, r, c) => { const q = query(r); PeriodDetailQuery.parse(q); return successResponse(await reads.periodDetail({ id: userId }, await id(c), q)); }),
    listAssets: endpoint(false, async (userId, r) => { const q = query(r); AssetMaintenanceQuery.parse(q); const result = await reads.listAssets({ id: userId }, q); return paginatedResponse(result.data, result.pagination); }),
    progress: endpoint(false, async (userId, r) => { const q = query(r); ProgressQuery.parse(q); return successResponse(await reads.progress({ id: userId }, q)); }),
  };
}
export const maintenanceController = createMaintenanceController();
