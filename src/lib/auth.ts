import type { NextRequest } from "next/server";
import { prisma as defaultPrisma } from "../app/api/_lib/prisma";
import {
  AppError,
  BadRequestError,
  NotFoundError,
  UnauthorizedError,
} from "./errors";

// Maximum signed 64-bit integer supported by PostgreSQL BIGINT
const POSTGRES_MAX_BIGINT = BigInt("9223372036854775807");

/**
 * Resolves the authenticated user ID for the current request.
 * In Development/Test, supports the test-only header `x-user-id`.
 * In Production, fails closed immediately to protect system integrity.
 *
 * @param request NextRequest
 * @param prismaClient Optional Prisma client for testing / dependency injection
 * @returns Promise<bigint> The validated internal user ID
 */
export async function resolveAuthenticatedUserId(
  request: NextRequest,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  prismaClient: any = defaultPrisma
): Promise<bigint> {
  const isProduction = process.env.NODE_ENV === "production";

  // 1. Environment Protection (Fail-Closed)
  // Production must strictly use official authentication. Never read x-user-id in production.
  if (isProduction) {
    throw new UnauthorizedError(
      "Official authentication is required in production.",
      "AUTH_REQUIRED"
    );
  }

  // 2. Header Extraction
  const headerUserId = request.headers.get("x-user-id");
  if (!headerUserId || !headerUserId.trim()) {
    throw new UnauthorizedError(
      "Missing required x-user-id header for development/test authentication.",
      "AUTH_REQUIRED"
    );
  }

  const trimmed = headerUserId.trim();

  // 3. Format Validation (Positive integer, no leading zeros or non-digits)
  if (!/^[1-9]\d*$/.test(trimmed)) {
    throw new BadRequestError(
      "Invalid x-user-id header: must be a positive integer greater than zero.",
      "INVALID_USER_ID"
    );
  }

  let userIdBigInt: bigint;
  try {
    userIdBigInt = BigInt(trimmed);
  } catch {
    throw new BadRequestError(
      "Failed to parse x-user-id as BigInt.",
      "INVALID_USER_ID"
    );
  }

  // Range Check: Must not exceed PostgreSQL BIGINT max
  if (userIdBigInt > POSTGRES_MAX_BIGINT) {
    throw new BadRequestError(
      "x-user-id exceeds maximum 64-bit signed integer range.",
      "INVALID_USER_ID"
    );
  }

  // 4. User Validation in PostgreSQL
  let user;
  try {
    user = await prismaClient.user.findUnique({
      where: { id: userIdBigInt },
      select: { id: true, isActive: true },
    });
  } catch (error) {
    // Preserve database operational errors as 500, do not misclassify as USER_NOT_FOUND
    if (error instanceof AppError) throw error;
    throw new AppError(
      "Database error occurred while verifying user identification.",
      500,
      "INTERNAL_SERVER_ERROR"
    );
  }

  if (!user) {
    throw new NotFoundError(
      `User with ID ${trimmed} does not exist in the database.`,
      "USER_NOT_FOUND"
    );
  }

  if (!user.isActive) {
    throw new BadRequestError(
      `User with ID ${trimmed} is inactive.`,
      "USER_INACTIVE"
    );
  }

  return user.id;
}
