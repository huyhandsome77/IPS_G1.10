import type { NextRequest } from "next/server";
import type { PrismaClient } from "@prisma/client";
import { prisma } from "../../app/api/_lib/prisma";
import { createAuthenticatedUserResolver } from "../../lib/auth";
import { createSupabaseIdentityProvider, type IdentityProvider } from "../../lib/security/supabase";
import { UnauthorizedError } from "../../lib/errors";

export type WorkActor = { readonly id: bigint; readonly subject: string };
export function createWorkActorResolver(db: Pick<PrismaClient, "user"> = prisma, identity: IdentityProvider = createSupabaseIdentityProvider()) {
  return async (request: NextRequest): Promise<WorkActor> => {
    // Per-request closure retains only the SDK-verified subject. Reuse the normal
    // Bearer/account/internal-mapping resolver without changing global Auth.
    let subject: string | undefined;
    const resolve = createAuthenticatedUserResolver(db, { async verify(token) {
      const verified = await identity.verify(token); subject = verified.subject; return verified;
    } });
    const id = await resolve(request);
    if (!subject) throw new UnauthorizedError("Active internal user mapping is required.", "AUTH_REQUIRED");
    return { id, subject };
  };
}
export const resolveWorkActor = createWorkActorResolver();
