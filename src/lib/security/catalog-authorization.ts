import type { NextRequest } from "next/server";
import { resolveAuthenticatedUserId } from "../auth";
import { AppError } from "../errors";
import { prisma } from "../../app/api/_lib/prisma";
import { allocationPolicy, type AllocationPolicy } from "../../modules/asset-allocation/allocation.policy";
import type { Prisma } from "@prisma/client";
import { isPermissionEnabled, type SecurityDb } from "./grants";

export type CatalogPermission = "category.read" | "category.create" | "model.read" | "model.create";
const CATALOG_AUTH_BRAND = Symbol("CatalogAuthorization");

export interface CatalogAuthorization<P extends CatalogPermission = CatalogPermission> {
  readonly [CATALOG_AUTH_BRAND]: true;
  readonly actorId: bigint;
  readonly permission: P;
}

export function assertCatalogAuthorization<P extends CatalogPermission>(
  authorization: unknown,
  expectedPermission: P
): asserts authorization is CatalogAuthorization<P> {
  const candidate = authorization as Partial<CatalogAuthorization<P>> & Record<symbol, unknown> | null | undefined;
  if (
    !candidate ||
    typeof candidate !== "object" ||
    candidate[CATALOG_AUTH_BRAND] !== true ||
    candidate.permission !== expectedPermission ||
    typeof candidate.actorId !== "bigint" ||
    candidate.actorId <= BigInt(0)
  ) {
    throw new AppError("Valid catalog authorization context is required.", 403, "AUTHORIZATION_NOT_CONFIGURED");
  }
}

export async function requireCatalogAuthorization<P extends CatalogPermission>(
  db: SecurityDb,
  actorId: bigint,
  permission: P,
  policy: AllocationPolicy = allocationPolicy
): Promise<CatalogAuthorization<P>> {
  if (policy === allocationPolicy && !isPermissionEnabled(permission)) {
    throw new AppError("Permission is disabled by authorization policy.", 403, "FORBIDDEN");
  }
  const access = await policy.authorize(db, actorId, permission);
  if (!access || !access.assets || typeof access.assets !== "object" || Object.keys(access.assets).length !== 0) {
    throw new AppError("Catalog access requires ALL scope.", 403, "FORBIDDEN");
  }
  return Object.freeze({
    [CATALOG_AUTH_BRAND]: true as const,
    actorId,
    permission,
  });
}

export async function authorizeCatalog<P extends CatalogPermission>(
  request: NextRequest,
  permission: P
): Promise<CatalogAuthorization<P>> {
  const actor = await resolveAuthenticatedUserId(request);
  return requireCatalogAuthorization(prisma, actor, permission);
}

export function catalogWrite<P extends "category.create" | "model.create", T>(
  authorization: CatalogAuthorization<P>,
  permission: P,
  run: (tx: Prisma.TransactionClient, verifiedAuthorization: CatalogAuthorization<P>) => Promise<T>
): Promise<T> {
  assertCatalogAuthorization(authorization, permission);
  return prisma.$transaction(async tx => {
    const verified = await requireCatalogAuthorization(tx, authorization.actorId, permission);
    return run(tx, verified);
  }, { timeout: 15000 });
}
