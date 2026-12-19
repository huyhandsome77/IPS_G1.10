import type { Prisma } from "@prisma/client";
import { prisma } from "../../app/api/_lib/prisma";
import { AppError, NotFoundError } from "../../lib/errors";
import { isPermissionEnabled, type SecurityDb } from "../../lib/security/grants";
import { allocationPolicy, type AllocationPolicy } from "../asset-allocation/allocation.policy";

export type ProfilePermission = "asset.create" | "asset.update" | "asset.delete";
const ASSET_WRITE_AUTH_BRAND = Symbol("AssetProfileWriteAuthorization");
const ASSET_READ_AUTH_BRAND = Symbol("AssetReadAuthorization");

export interface ProfileWriteAuthorization {
  readonly [ASSET_WRITE_AUTH_BRAND]: true;
  readonly actorId: bigint;
  readonly permission: ProfilePermission;
  readonly assets: Prisma.AssetWhereInput;
  revalidate(db: SecurityDb, assetId?: bigint): Promise<Prisma.AssetWhereInput>;
}

export interface AssetReadAuthorization {
  readonly [ASSET_READ_AUTH_BRAND]: true;
  readonly actorId: bigint;
  readonly permission: "asset.read";
  readonly scopeMode: "ALL" | "SCOPED";
  readonly assets: Prisma.AssetWhereInput;
}

function isPlainScopeObject(value: unknown): value is Prisma.AssetWhereInput {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function deepFreezeScope<T>(value: T): T {
  if (value === null || typeof value !== "object" || value instanceof Date) return value;
  if (Array.isArray(value)) {
    return Object.freeze(value.map((item) => deepFreezeScope(item))) as unknown as T;
  }
  const clone: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    clone[key] = deepFreezeScope(entry);
  }
  return Object.freeze(clone) as T;
}

export async function requireAssetReadAuthorization(
  actorId: bigint,
  db: SecurityDb = prisma,
  policy: AllocationPolicy = allocationPolicy
): Promise<AssetReadAuthorization> {
  if (typeof actorId !== "bigint" || actorId <= BigInt(0)) {
    throw new AppError("An explicit authenticated actor is required.", 403, "AUTHORIZATION_NOT_CONFIGURED");
  }
  const access = await policy.authorize(db, actorId, "asset.read");
  if (!access || !isPlainScopeObject(access.assets)) {
    throw new AppError("Asset data scope is required.", 403, "AUTHORIZATION_NOT_CONFIGURED");
  }
  const frozenAssets = deepFreezeScope(access.assets);
  const scopeMode = Object.keys(frozenAssets).length === 0 ? "ALL" : "SCOPED";
  return Object.freeze({
    [ASSET_READ_AUTH_BRAND]: true as const,
    actorId,
    permission: "asset.read" as const,
    scopeMode,
    assets: frozenAssets,
  });
}

export function assertAssetReadAuthorization(
  authorization: unknown
): asserts authorization is AssetReadAuthorization {
  const candidate = authorization as Partial<AssetReadAuthorization> & Record<symbol, unknown> | null | undefined;
  if (
    !candidate ||
    typeof candidate !== "object" ||
    candidate[ASSET_READ_AUTH_BRAND] !== true ||
    candidate.permission !== "asset.read" ||
    (candidate.scopeMode !== "ALL" && candidate.scopeMode !== "SCOPED") ||
    typeof candidate.actorId !== "bigint" ||
    candidate.actorId <= BigInt(0) ||
    !isPlainScopeObject(candidate.assets) ||
    !Object.isFrozen(candidate.assets) ||
    (candidate.scopeMode === "SCOPED" && Object.keys(candidate.assets).length === 0)
  ) {
    throw new AppError("Valid asset read authorization context is required.", 403, "AUTHORIZATION_NOT_CONFIGURED");
  }
}

// Narrow a verified asset.read context with AND; this cannot issue a new grant.
export function restrictAssetReadAuthorization(
  authorization: AssetReadAuthorization,
  additionalScope: Prisma.AssetWhereInput
): AssetReadAuthorization {
  assertAssetReadAuthorization(authorization);
  if (!isPlainScopeObject(additionalScope))
    throw new AppError("Asset data scope is required.", 403, "AUTHORIZATION_NOT_CONFIGURED");
  return Object.freeze({ ...authorization, scopeMode: "SCOPED" as const,
    assets: deepFreezeScope({ AND: [authorization.assets, additionalScope] }) });
}

export function assertProfileWriteAuthorization(
  authorization: unknown,
  expectedPermission?: ProfilePermission,
  expectedActorId?: bigint
): asserts authorization is ProfileWriteAuthorization {
  const candidate = authorization as Partial<ProfileWriteAuthorization> & Record<symbol, unknown> | null | undefined;
  if (
    !candidate ||
    typeof candidate !== "object" ||
    candidate[ASSET_WRITE_AUTH_BRAND] !== true ||
    typeof candidate.actorId !== "bigint" ||
    candidate.actorId <= BigInt(0) ||
    (expectedActorId !== undefined && candidate.actorId !== expectedActorId) ||
    !["asset.create", "asset.update", "asset.delete"].includes(String(candidate.permission)) ||
    (expectedPermission !== undefined && candidate.permission !== expectedPermission) ||
    !isPlainScopeObject(candidate.assets) ||
    !Object.isFrozen(candidate.assets) ||
    typeof candidate.revalidate !== "function"
  ) {
    throw new AppError("Valid asset write authorization context is required.", 403, "AUTHORIZATION_NOT_CONFIGURED");
  }
}

export function assertAssetScopeAuthorization(
  authorization: unknown
): asserts authorization is AssetReadAuthorization | ProfileWriteAuthorization {
  const candidate = authorization as (Partial<ProfileWriteAuthorization> & Record<symbol, unknown>) | null | undefined;
  if (candidate && typeof candidate === "object" && candidate[ASSET_READ_AUTH_BRAND] === true) {
    assertAssetReadAuthorization(authorization);
    return;
  }
  if (candidate && typeof candidate === "object" && candidate[ASSET_WRITE_AUTH_BRAND] === true) {
    assertProfileWriteAuthorization(authorization);
    if (candidate.permission === "asset.create") {
      throw new AppError("Asset create authorization cannot read existing records.", 403, "AUTHORIZATION_NOT_CONFIGURED");
    }
    return;
  }
  throw new AppError("Valid asset authorization context is required.", 403, "AUTHORIZATION_NOT_CONFIGURED");
}

export async function requireAssetProfileWriteAuthorization(actorId?: bigint, permission?: ProfilePermission,
  db: SecurityDb = prisma, policy: AllocationPolicy = allocationPolicy): Promise<ProfileWriteAuthorization> {
  if (actorId === undefined || typeof actorId !== "bigint" || actorId <= BigInt(0) || permission === undefined)
    throw new AppError("An explicit actor and profile permission are required.", 403, "AUTHORIZATION_NOT_CONFIGURED");
  if (policy === allocationPolicy && !isPermissionEnabled(permission)) {
    throw new AppError("Permission is disabled by authorization policy.", 403, "FORBIDDEN");
  }
  const revalidate = async (client: SecurityDb, assetId?: bigint) => {
    if (policy === allocationPolicy && !isPermissionEnabled(permission)) {
      throw new AppError("Permission is disabled by authorization policy.", 403, "FORBIDDEN");
    }
    const access = await policy.authorize(client, actorId, permission);
    if (!access || !isPlainScopeObject(access.assets))
      throw new AppError("Asset data scope is required.", 403, "AUTHORIZATION_NOT_CONFIGURED");
    if (permission === "asset.create" && Object.keys(access.assets).length !== 0)
      throw new AppError("Creating an unassigned asset requires ALL scope.", 403, "FORBIDDEN");
    if (assetId !== undefined) {
      const asset = await client.asset.findFirst({ where: { AND: [{ id: assetId, deletedAt: null }, access.assets] }, select: { id: true } });
      if (!asset) throw new NotFoundError("Asset not found in your scope.", "ASSET_NOT_FOUND");
    }
    return deepFreezeScope(access.assets);
  };
  return Object.freeze({
    [ASSET_WRITE_AUTH_BRAND]: true as const,
    actorId,
    permission,
    assets: await revalidate(db),
    revalidate,
  });
}
