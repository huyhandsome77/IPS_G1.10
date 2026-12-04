import { NextRequest } from "next/server";
import { z } from "zod";
import { AppError } from "../../lib/errors";
import { applyProtectedApiHeaders, errorResponse, successResponse } from "../../lib/api-response";
import { BODY_LIMITS, readBoundedJsonBody } from "../../lib/http-body";
import { databaseUnavailableError } from "../../lib/prisma-errors";
import { AuthService, authService } from "./auth.service";
import { LoginSchema, RefreshSchema } from "./auth.schema";

async function body(request: NextRequest) {
  return readBoundedJsonBody(request, BODY_LIMITS.AUTH_JSON_BYTES, {
    tooLargeMessage: "Authentication payload too large.",
  });
}
export function createAuthController(service: AuthService = authService) {
  const endpoint = (run: (request: NextRequest) => Promise<unknown>) => async (request: NextRequest) => {
    let response;
    try { response = successResponse(await run(request)); }
    catch (error) {
      const safe = error instanceof AppError ? error : databaseUnavailableError(error);
      response = error instanceof z.ZodError
        ? errorResponse("Invalid authentication request.", "VALIDATION_ERROR", null, null, 400)
        : errorResponse(safe?.message ?? "Authentication service unavailable.", safe?.code ?? "AUTH_PROVIDER_UNAVAILABLE", null, null, safe?.statusCode ?? 503);
    }
    applyProtectedApiHeaders(response);
    if (response.status === 429) response.headers.set("Retry-After", "60");
    return response;
  };
  return { login: endpoint(async req => service.login(LoginSchema.parse(await body(req)))),
    refresh: endpoint(async req => service.refresh(RefreshSchema.parse(await body(req)))),
    logout: endpoint(req => service.logout(req)), me: endpoint(req => service.me(req)) };
}
export const authController = createAuthController();
