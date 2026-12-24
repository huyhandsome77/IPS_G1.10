import type { Prisma } from "@prisma/client";
import { AppError, NotFoundError } from "../../lib/errors";
import { databaseGrantSource } from "../../lib/security/database-grants";
import { RbacAllocationPolicy, type AllocationPolicy } from "../asset-allocation/allocation.policy";
import type { MaintenanceTx, Actor } from "./maintenance-plan.types";
import { entityId } from "./maintenance-plan.types";
import { MaintenancePlanRepository } from "./maintenance-plan.repository";

export class MaintenanceAuthorization {
  constructor(private readonly policy: AllocationPolicy = new RbacAllocationPolicy(databaseGrantSource), private readonly repository = new MaintenancePlanRepository()) {}
  async authorize(tx: MaintenanceTx, actor: Actor, permission: "maintenance.read" | "maintenance.plan.manage" | "maintenance.progress.read" | "asset.read"): Promise<Prisma.AssetWhereInput> {
    if (typeof actor?.id !== "bigint" || actor.id < BigInt(1) || actor.id > BigInt("9223372036854775807"))
      throw new AppError("Active authenticated user required.", 401, "AUTH_REQUIRED");
    entityId(actor.id);
    const user = await this.repository.activeActor(tx, actor.id);
    if (!user) throw new AppError("Active authenticated user required.", 401, "AUTH_REQUIRED");
    return (await this.policy.authorize(tx, actor.id, permission)).assets;
  }
  async assertAsset(tx: MaintenanceTx, assetId: bigint, scope: Prisma.AssetWhereInput) {
    const asset = await this.repository.scopedAsset(tx, assetId, scope);
    if (!asset) throw new NotFoundError("Maintenance resource not found.", "MAINTENANCE_NOT_FOUND");
    return asset;
  }
  async readableAssets(tx: MaintenanceTx, actor: Actor, ids: bigint[], include: boolean) {
    if (!include || !ids.length) return new Map<string, { id: string; assetCode: string; assetName: string }>();
    let scope: Prisma.AssetWhereInput;
    try { scope = await this.authorize(tx, actor, "asset.read"); }
    catch (e) { if (e instanceof AppError && e.code === "FORBIDDEN") return new Map(); throw e; }
    const assets = await this.repository.assetProjection(tx, ids, scope);
    return new Map(assets.map(a => [a.id.toString(), { ...a, id: a.id.toString() }]));
  }
}
