import { Prisma } from "@prisma/client";
import { AppError, NotFoundError } from "../../lib/errors";
import { databaseGrantSource } from "../../lib/security/database-grants";
import { loadScopes, compileScopes, resolveCanonicalRoleCode, type Permission } from "../../lib/security/grants";
import type { MaintenanceTx } from "./maintenance-plan.types";
import { entityId } from "./maintenance-plan.types";
import type { WorkActor } from "./maintenance-work.identity";

export const missingWork = () => new NotFoundError("Maintenance resource not found.", "MAINTENANCE_NOT_FOUND");
export type WorkReaderRole = "NVKT" | "NVQLTS" | "NQL" | "NPT";
export class MaintenanceWorkPolicy {
  async identity(tx: MaintenanceTx, actor: WorkActor) {
    entityId(actor?.id);
    if (typeof actor.subject !== "string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(actor.subject))
      throw new AppError("Authenticated subject is required.", 401, "AUTH_REQUIRED");
    const [user] = await tx.$queryRaw<{ id: bigint }[]>`SELECT id FROM public.users WHERE id=${actor.id}
      AND is_active AND auth_user_id=${actor.subject}::uuid FOR SHARE`;
    if (!user) throw new AppError("Active authenticated user mapping is required.", 401, "AUTH_REQUIRED");
  }
  async scope(tx: MaintenanceTx, actor: WorkActor, permission: Permission) {
    await this.identity(tx, actor);
    return compileScopes(actor.id, await loadScopes(tx, databaseGrantSource, actor.id, permission)).assets;
  }
  async visible(tx: MaintenanceTx, actor: WorkActor, issuingRole?: WorkReaderRole):
  Promise<{ work: Prisma.MaintenanceWorkWhereInput; inspection: Prisma.MaintenanceInspectionWhereInput }> {
    await this.identity(tx, actor);
    const grants = await databaseGrantSource.load(tx, actor.id, "maintenance.work.read");
    if (!grants.length) throw new AppError("Permission is not granted.", 403, "FORBIDDEN");
    const works: Prisma.MaintenanceWorkWhereInput[] = [], inspections: Prisma.MaintenanceInspectionWhereInput[] = [];
    // Scope and visibility compose per issuing role. A narrow NVQLTS edge must
    // never broaden the user's independent NVKT edge on other assets.
    for (const role of ["NVKT", "NVQLTS", "NQL", "NPT"] as const) {
      if (issuingRole && issuingRole !== role) continue;
      const rows = grants.filter(g => resolveCanonicalRoleCode(g.roleCode ?? "") === role);
      if (!rows.length) continue;
      const scope = compileScopes(actor.id, await loadScopes(tx, { async load() { return rows; } }, actor.id, "maintenance.work.read")).assets;
      const personal = { OR: [{ assignedTo: actor.id }, { source: "CONDITION", createdBy: actor.id }] };
      works.push({ asset: { AND: [scope, { deletedAt: null }] }, ...(role === "NVKT" ? personal : {}) });
      inspections.push({ asset: { AND: [scope, { deletedAt: null }] }, ...(role === "NVKT" ? {
        OR: [{ createdBy: actor.id }, { works: { some: personal } }],
      } : {}) });
    }
    if (!works.length) throw new AppError("Permission is not granted.", 403, "FORBIDDEN");
    return { work: { OR: works }, inspection: { OR: inspections } };
  }
  async asset(tx: MaintenanceTx, id: bigint, scope: Prisma.AssetWhereInput) {
    const asset = await tx.asset.findFirst({ where: { id, deletedAt: null, AND: [scope] } });
    if (!asset) throw missingWork();
    return asset;
  }
  async assignee(tx: MaintenanceTx, id: bigint, assetId: bigint) {
    const [target] = await tx.$queryRaw<{ id: bigint }[]>`SELECT id FROM public.users
      WHERE id=${id} AND is_active AND auth_user_id IS NOT NULL FOR SHARE`;
    if (!target) throw new AppError("Assignee is not eligible.", 409, "ASSIGNEE_INELIGIBLE");
    try {
      // Ceiling filtering in the grant loader proves an effective NVKT edge.
      const scope = compileScopes(id, await loadScopes(tx, databaseGrantSource, id, "maintenance.work.execute")).assets;
      if (!await tx.asset.findFirst({ where: { id: assetId, deletedAt: null, AND: [scope] }, select: { id: true } }))
        throw new AppError("Assignee is not eligible.", 409, "ASSIGNEE_INELIGIBLE");
    } catch (e) {
      if (e instanceof AppError && e.code === "FORBIDDEN") throw new AppError("Assignee is not eligible.", 409, "ASSIGNEE_INELIGIBLE");
      throw e;
    }
  }
}
