import type { Prisma } from "@prisma/client";
import { prisma } from "../../app/api/_lib/prisma";
import { AppError } from "../../lib/errors";
import type { SecurityDb } from "../../lib/security/grants";
import { allocationPolicy, type AllocationPolicy } from "../asset-allocation/allocation.policy";
import { assertAssetReadAuthorization, requireAssetReadAuthorization, restrictAssetReadAuthorization,
  type AssetReadAuthorization } from "../assets/asset-write-authorization";

const QR_READ_BRAND = Symbol("QrReadAuthorization");
export interface QrReadAuthorization {
  readonly [QR_READ_BRAND]: true;
  readonly actorId: bigint;
  readonly permission: "asset.qr.read";
  readonly assets: Prisma.AssetWhereInput;
  readonly assetRead: AssetReadAuthorization;
}

export async function requireQrReadAuthorization(actorId: bigint, db: SecurityDb = prisma,
  policy: AllocationPolicy = allocationPolicy): Promise<QrReadAuthorization> {
  const read = await requireAssetReadAuthorization(actorId, db, policy);
  // Independent grant lookup and scope compilation; never copy asset.read grants.
  const qr = await policy.authorize(db, actorId, "asset.qr.read");
  if (!qr || !qr.assets || typeof qr.assets !== "object" || Array.isArray(qr.assets))
    throw new AppError("Asset data scope is required.", 403, "AUTHORIZATION_NOT_CONFIGURED");
  const assetRead = restrictAssetReadAuthorization(read, qr.assets);
  return Object.freeze({ [QR_READ_BRAND]: true as const, actorId, permission: "asset.qr.read" as const,
    assets: assetRead.assets, assetRead });
}

export function assertQrReadAuthorization(value: unknown, expectedActorId?: bigint): asserts value is QrReadAuthorization {
  const context = value as Partial<QrReadAuthorization> | null | undefined;
  if (!context || context[QR_READ_BRAND] !== true || context.permission !== "asset.qr.read"
    || typeof context.actorId !== "bigint" || context.actorId <= BigInt(0)
    || (expectedActorId !== undefined && context.actorId !== expectedActorId)
    || !context.assetRead || context.assetRead.actorId !== context.actorId
    || context.assets !== context.assetRead.assets || !Object.isFrozen(context))
    throw new AppError("Valid QR authorization context is required.", 403, "AUTHORIZATION_NOT_CONFIGURED");
  assertAssetReadAuthorization(context.assetRead);
}
