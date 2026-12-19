import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "../../app/api/_lib/prisma";
import { resolveAuthenticatedUserId } from "../../lib/auth";
import { AppError } from "../../lib/errors";
import { databaseUnavailableError } from "../../lib/prisma-errors";
import { errorResponse, successResponse } from "../../lib/api-response";
import { allocationPolicy, type AllocationPolicy, type PolicyClient } from "../asset-allocation/allocation.policy";
import { requireQrReadAuthorization } from "./qr.policy";
import { requireAssetReadAuthorization } from "../assets/asset-write-authorization";
import { QrService } from "./qr.service";
import { parseQrQuery } from "./qr.schema";
import { qrFilename } from "./qr.mapper";
import { mapQrDatabaseError } from "./qr.repository";

function protect<T extends NextResponse>(response: T): T {
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Vary", "Authorization");
  response.headers.set("X-Content-Type-Options", "nosniff");
  return response;
}

export function createQrController(service = new QrService(), policy: AllocationPolicy = allocationPolicy,
  db: PolicyClient = prisma, authenticate = resolveAuthenticatedUserId) {
  const failure = (error: unknown) => {
    const mapped = mapQrDatabaseError(error);
    const safe = mapped instanceof AppError ? mapped : databaseUnavailableError(mapped);
    return protect(errorResponse(safe?.message ?? "QR request failed.", safe?.code ?? "INTERNAL_SERVER_ERROR",
      null, null, safe?.statusCode ?? 500));
  };
  const authorize = async (request: NextRequest) => requireQrReadAuthorization(await authenticate(request), db, policy);
  return {
    async metadata(request: NextRequest, context: { params: Promise<{ id: string }> }) {
      try {
        const authorization = await authorize(request);
        parseQrQuery(request.nextUrl.searchParams);
        return protect(successResponse(await service.metadata((await context.params).id, authorization)));
      } catch (error) { return failure(error); }
    },
    async image(request: NextRequest, context: { params: Promise<{ id: string }> }) {
      try {
        const authorization = await authorize(request);
        const query = parseQrQuery(request.nextUrl.searchParams, true);
        const image = await service.image((await context.params).id, query.format, authorization);
        return protect(new NextResponse(image.body, { status: 200, headers: {
          "Content-Type": query.format === "svg" ? "image/svg+xml" : "image/png",
          "Content-Disposition": `${query.download ? "attachment" : "inline"}; filename="${qrFilename(image.assetCode, query.format)}"`,
          "Pragma": "no-cache",
        } }));
      } catch (error) { return failure(error); }
    },
    async resolve(request: NextRequest, context: { params: Promise<{ token: string }> }) {
      try {
        const authorization = await requireAssetReadAuthorization(await authenticate(request), db, policy);
        parseQrQuery(request.nextUrl.searchParams);
        return protect(successResponse(await service.resolve((await context.params).token, authorization)));
      } catch (error) { return failure(error); }
    },
  };
}
export const qrController = createQrController();
