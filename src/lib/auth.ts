import type { NextRequest } from "next/server";
import type { PrismaClient } from "@prisma/client";
import { prisma } from "../app/api/_lib/prisma";
import { AppError, UnauthorizedError } from "./errors";
import { databaseUnavailableError } from "./prisma-errors";
import { createSupabaseIdentityProvider, type IdentityProvider } from "./security/supabase";

export function bearerToken(request: NextRequest): string {
  const token = request.headers.get("authorization")?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i)?.[1];
  if (!token) throw new UnauthorizedError("A Bearer access token is required.", "AUTH_REQUIRED");
  return token;
}

// Constructor injection is server/test-owned. No HTTP header or environment flag
// enables a test actor; every environment uses the same Bearer-token resolver.
export function createAuthenticatedUserResolver(db: Pick<PrismaClient, "user"> = prisma,
  identity: IdentityProvider = createSupabaseIdentityProvider()) {
  return async (request: NextRequest): Promise<bigint> => {
    const token = bearerToken(request);
    const verified = await identity.verify(token);
    let user;
    try {
      user = await db.user.findUnique({ where: { authUserId: verified.subject }, select: { id: true, isActive: true } });
    } catch (error) {
      const unavailable = databaseUnavailableError(error);
      if (unavailable) throw unavailable;
      throw new AppError("User identity lookup failed.", 500, "INTERNAL_SERVER_ERROR");
    }
    if (!user || !user.isActive) throw new UnauthorizedError("Active internal user mapping is required.", "AUTH_REQUIRED");
    return user.id;
  };
}
export const resolveAuthenticatedUserId = createAuthenticatedUserResolver();
