import { NextRequest } from "next/server";
import { z } from "zod";
import { AppError, TooManyRequestsError } from "../../lib/errors";
import { applyProtectedApiHeaders, errorResponse, successResponse } from "../../lib/api-response";
import { BODY_LIMITS, readBoundedJsonBody } from "../../lib/http-body";
import { databaseUnavailableError } from "../../lib/prisma-errors";
import { extractClientIp } from "../../lib/security/rate-limiter";
import { AuthService, authService } from "./auth.service";
import {
  ChangePasswordSchema,
  ForgotPasswordSchema,
  LoginSchema,
  RefreshSchema,
  RegisterSchema,
  ResetPasswordSchema,
} from "./auth.schema";

async function body(request: NextRequest) {
  return readBoundedJsonBody(request, BODY_LIMITS.AUTH_JSON_BYTES, {
    tooLargeMessage: "Authentication payload too large.",
  });
}

export function createAuthController(service: AuthService = authService) {
  const endpoint =
    (run: (request: NextRequest) => Promise<unknown>, successStatus = 200) =>
    async (request: NextRequest) => {
      let response;
      let retryAfterSeconds: number | null = null;
      try {
        response = successResponse(await run(request), "Thao tác thành công", successStatus);
      } catch (error) {
        if (error instanceof TooManyRequestsError) {
          retryAfterSeconds = error.retryAfterSeconds;
        }
        const safe = error instanceof AppError ? error : databaseUnavailableError(error);
        const field = (safe as (AppError & { field?: string | null }) | undefined)?.field ?? null;
        const details = (safe as (AppError & { details?: unknown }) | undefined)?.details ?? null;
        response =
          error instanceof z.ZodError
            ? errorResponse("Invalid authentication request.", "VALIDATION_ERROR", null, null, 400)
            : errorResponse(
                safe?.message ?? "Authentication service unavailable.",
                safe?.code ?? "AUTH_PROVIDER_UNAVAILABLE",
                field,
                details,
                safe?.statusCode ?? 503
              );
      }
      applyProtectedApiHeaders(response);
      if (response.status === 429) {
        response.headers.set("Retry-After", String(retryAfterSeconds ?? 60));
      }
      return response;
    };

  return {
    register: endpoint(async (req) => service.register(RegisterSchema.parse(await body(req)), extractClientIp(req)), 201),
    login: endpoint(async (req) => service.login(LoginSchema.parse(await body(req)), extractClientIp(req))),
    forgotPassword: endpoint(async (req) =>
      service.forgotPassword(ForgotPasswordSchema.parse(await body(req)), extractClientIp(req))
    ),
    resetPassword: endpoint(async (req) =>
      service.resetPassword(ResetPasswordSchema.parse(await body(req)), extractClientIp(req))
    ),
    changePassword: endpoint(async (req) =>
      service.changePassword(req, ChangePasswordSchema.parse(await body(req)), extractClientIp(req))
    ),
    refresh: endpoint(async (req) => service.refresh(RefreshSchema.parse(await body(req)), extractClientIp(req))),
    logout: endpoint((req) => service.logout(req)),
    me: endpoint((req) => service.me(req)),
  };
}

export const authController = createAuthController();
