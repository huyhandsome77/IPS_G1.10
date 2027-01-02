import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "../../app/api/_lib/prisma";
import { AppError, BadRequestError } from "../../lib/errors";
import { successResponse, paginatedResponse, errorResponse } from "../../lib/api-response";
import { readBoundedJsonBody } from "../../lib/http-body";
import { databaseUnavailableError } from "../../lib/prisma-errors";
import { MaintenanceId, EmptyQuery, MAINTENANCE_BODY_BYTES } from "./maintenance.schema";
import { protectMaintenanceResponse } from "./maintenance.controller";
import { resolveWorkActor, type WorkActor } from "./maintenance-work.identity";
import {
  createPrismaMaintenanceRepairSource,
  unavailableMaintenanceRepair,
} from "./maintenance-repair";
import { MaintenanceWorkService } from "./maintenance-work.service";

type Context = { params: Promise<{ id: string }> };
export function createMaintenanceWorkController(service = new MaintenanceWorkService(prisma),
  authenticate: (request: NextRequest) => Promise<WorkActor> = resolveWorkActor) {
  const query = (r: NextRequest) => {
    const pairs = r.nextUrl.searchParams, keys = [...pairs.keys()];
    if (new Set(keys).size !== keys.length) throw new BadRequestError("Duplicate query parameter.", "VALIDATION_ERROR");
    return Object.fromEntries(pairs);
  };
  const key = async (context: Context) => BigInt(MaintenanceId.parse((await context.params).id));
  const body = (r: NextRequest) => readBoundedJsonBody(r, MAINTENANCE_BODY_BYTES, { requireObject: true });
  const endpoint = (write: boolean, action: (actor: WorkActor, r: NextRequest, c: Context) => Promise<NextResponse>) =>
    async (r: NextRequest, c: Context = { params: Promise.resolve({ id: "" }) }) => {
      try {
        const actor = await authenticate(r);
        if (!write && (r.body !== null || r.bodyUsed || r.headers.has("transfer-encoding")
          || r.headers.has("content-length") && !/^0+$/.test(r.headers.get("content-length")!))) {
          void r.body?.cancel().catch(() => undefined);
          throw new BadRequestError("This read API does not accept a body.", "VALIDATION_ERROR");
        }
        return protectMaintenanceResponse(await action(actor, r, c));
      } catch (e) {
        const safe = e instanceof AppError ? e : databaseUnavailableError(e);
        return protectMaintenanceResponse(e instanceof z.ZodError ? errorResponse("Yêu cầu không hợp lệ.", "VALIDATION_ERROR", null, null, 400)
          : safe ? errorResponse(safe.statusCode >= 500 ? "Dịch vụ tạm thời không khả dụng." : safe.message, safe.code, null, null, safe.statusCode)
            : errorResponse("Đã xảy ra lỗi nội bộ.", "INTERNAL_SERVER_ERROR", null, null, 500));
      }
    };
  const created = (result: { data: object; replayed: boolean }) => successResponse(result.data,
    result.replayed ? "Yêu cầu đã được xử lý trước đó." : "Thao tác thành công.", result.replayed ? 200 : 201);
  const history = (parent: "work" | "asset") => endpoint(false, async (actor, request, context) => {
    const id = await key(context);
    const result = await service.listResultHistory(actor, parent === "work" ? { workId: id } : { assetId: id }, query(request));
    return paginatedResponse(result.data, result.pagination);
  });
  return {
    listInspections: endpoint(false, async (a, r) => { const v = await service.listInspections(a, query(r)); return paginatedResponse(v.data, v.pagination); }),
    createInspection: endpoint(true, async (a, r) => { EmptyQuery.parse(query(r)); return created(await service.createInspection(a, await body(r))); }),
    inspectionDetail: endpoint(false, async (a, r, c) => { EmptyQuery.parse(query(r)); return successResponse(await service.inspectionDetail(a, await key(c))); }),
    listWorks: endpoint(false, async (a, r) => { const v = await service.listWorks(a, query(r)); return paginatedResponse(v.data, v.pagination); }),
    createWork: endpoint(true, async (a, r) => { EmptyQuery.parse(query(r)); return created(await service.createConditionWork(a, await body(r))); }),
    workDetail: endpoint(false, async (a, r, c) => successResponse(await service.workDetail(a, await key(c), query(r)))),
    assignment: endpoint(true, async (a, r, c) => { EmptyQuery.parse(query(r)); return successResponse(await service.assignWork(a, await key(c), await body(r))); }),
    cancel: endpoint(true, async (a, r, c) => { EmptyQuery.parse(query(r)); return successResponse(await service.cancelWork(a, await key(c), await body(r))); }),
    replacement: endpoint(true, async (a, r, c) => { EmptyQuery.parse(query(r)); return created(await service.replacementWork(a, await key(c), await body(r))); }),
    start: endpoint(true, async (a, r, c) => { EmptyQuery.parse(query(r)); return successResponse(await service.startWork(a, await key(c), await body(r))); }),
    continue: endpoint(true, async (a, r, c) => { EmptyQuery.parse(query(r)); return successResponse(await service.continueWork(a, await key(c), await body(r))); }),
    recordResult: endpoint(true, async (a, r, c) => { EmptyQuery.parse(query(r)); return created(await service.recordResult(a, await key(c), r.headers.get("idempotency-key"), await body(r))); }),
    listResults: endpoint(false, async (a, r) => { const v = await service.listResults(a, query(r)); return paginatedResponse(v.data, v.pagination); }),
    workResults: history("work"),
    assetResultHistory: history("asset"),
    resultDetail: endpoint(false, async (a, r, c) => { EmptyQuery.parse(query(r)); return successResponse(await service.resultDetail(a, await key(c))); }),
  };
}
const defaultMaintenanceRepairSource =
  process.env.MAINTENANCE_REPAIR_INTEGRATION_ENABLED === "true"
    ? createPrismaMaintenanceRepairSource()
    : unavailableMaintenanceRepair;

export const maintenanceWorkController = createMaintenanceWorkController(
  new MaintenanceWorkService(prisma, defaultMaintenanceRepairSource)
);
