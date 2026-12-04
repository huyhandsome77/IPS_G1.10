import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "../../app/api/_lib/prisma";
import { resolveAuthenticatedUserId } from "../../lib/auth";
import { errorResponse, successResponse } from "../../lib/api-response";
import { AppError, BadRequestError } from "../../lib/errors";
import { databaseUnavailableError } from "../../lib/prisma-errors";
import { allocationService, type AllocationService } from "./allocation.service";
import type { Permission, PolicyClient } from "./allocation.policy";
import { AllocationQuerySchema, AssetSearchSchema, CreateAllocationSchema, EligibleQuerySchema, HandoverSchema,
  HistoryQuerySchema, IdSchema, PatchAllocationSchema, ReceiptSchema } from "./allocation.schema";

type Context = { params: Promise<{ id: string }> };
function query(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  if ([...params.keys()].some((key) => params.getAll(key).length !== 1))
    throw new BadRequestError("Duplicate query parameters are not allowed.", "VALIDATION_ERROR");
  return Object.fromEntries(params);
}
async function body(request: NextRequest) {
  try { return await request.json(); }
  catch { throw new BadRequestError("Request body must be valid JSON.", "MALFORMED_JSON"); }
}
function failure(error: unknown) {
  if (error instanceof z.ZodError) {
    const note = error.issues.some((i) => i.message === "RECEIPT_NOTE_REQUIRED");
    return errorResponse(note ? "A reason is required when refusing receipt." : "Invalid request.",
      note ? "RECEIPT_NOTE_REQUIRED" : "VALIDATION_ERROR", error.issues[0]?.path.join(".") ?? null,
      error.issues.map(({ path, message }) => ({ path, message })), 400);
  }
  if (error instanceof AppError) return errorResponse(error.message, error.code, null, null, error.statusCode);
  const unavailable = databaseUnavailableError(error);
  if (unavailable) return errorResponse(unavailable.message, unavailable.code, null, null, unavailable.statusCode);
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (["P2002", "P2034", "P2025"].includes(error.code))
      return errorResponse("Transaction conflicted. Reload its current state.", "TRANSACTION_CONFLICT", null, null, 409);
  }
  return errorResponse("An internal error occurred.", "INTERNAL_SERVER_ERROR", null, null, 500);
}
function paginated(result: { data: unknown; pagination: unknown }) {
  return NextResponse.json({ success: true, data: result.data, pagination: result.pagination });
}

// Server-side constructor injection supports tests without a header-based permission bypass.
export function createAllocationController(service: AllocationService = allocationService,
  authenticate: (request: NextRequest) => Promise<bigint> = resolveAuthenticatedUserId,
  db: PolicyClient = prisma) {
  const endpoint = (permission: Permission, run: (actorId: bigint, request: NextRequest, ctx: Context) => Promise<NextResponse>) =>
    async (request: NextRequest, ctx: Context = { params: Promise.resolve({ id: "" }) }) => {
      try {
        const actorId = await authenticate(request);
        await service.authorize(db, actorId, permission);
        return await run(actorId, request, ctx);
      } catch (error) { return failure(error); }
    };
  return {
    assetSearch: endpoint("asset.read", async (actor, req) => paginated(await service.searchAssets(actor, AssetSearchSchema.parse(query(req))))),
    eligible: endpoint("asset.allocation.read", async (actor, req) => paginated(await service.eligible(actor, EligibleQuerySchema.parse(query(req))))),
    create: endpoint("asset.allocation.create", async (actor, req) => successResponse(await service.create(actor, CreateAllocationSchema.parse(await body(req))), "Allocation created.", 201)),
    list: endpoint("asset.allocation.read", async (actor, req) => paginated(await service.list(actor, AllocationQuerySchema.parse(query(req))))),
    detail: endpoint("asset.allocation.read", async (actor, _req, ctx) => successResponse(await service.detail(actor, BigInt(IdSchema.parse((await ctx.params).id))))),
    patch: endpoint("asset.allocation.update", async (actor, req, ctx) => successResponse(await service.patch(actor, BigInt(IdSchema.parse((await ctx.params).id)), PatchAllocationSchema.parse(await body(req))))),
    handoverCreate: endpoint("asset.handover.create", async (actor, req) => successResponse(await service.submit(actor, HandoverSchema.parse(await body(req))))),
    handoverList: endpoint("asset.handover.read", async (actor, req) => paginated(await service.list(actor, AllocationQuerySchema.parse(query(req)), true))),
    handoverDetail: endpoint("asset.handover.read", async (actor, _req, ctx) => successResponse(await service.detail(actor, BigInt(IdSchema.parse((await ctx.params).id)), true))),
    receipt: endpoint("asset.handover.receive", async (actor, req, ctx) => successResponse(await service.receipt(actor, BigInt(IdSchema.parse((await ctx.params).id)), ReceiptSchema.parse(await body(req))))),
    // [id] is the existing Next.js segment name; its value here is the public assetCode.
    history: endpoint("asset.allocation.history.read", async (actor, req, ctx) => paginated(await service.history(actor,
      z.string().trim().min(1).max(50).parse((await ctx.params).id), HistoryQuerySchema.parse(query(req))))),
  };
}
export const allocationController = createAllocationController();
