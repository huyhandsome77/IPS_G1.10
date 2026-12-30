import type { Prisma } from "@prisma/client";
import { AppError, ConflictError, NotFoundError, UnauthorizedError } from "../../lib/errors";
import { compileScopes, loadScopes, resolveCanonicalRoleCode, type CanonicalRole, type Permission } from "../../lib/security/grants";
import { databaseGrantSource } from "../../lib/security/database-grants";

export type RepairActor = { id: bigint; subject: string };
export type RepairTx = Prisma.TransactionClient;

export const forbidden = () => new AppError("Bạn không có quyền thực hiện thao tác này.", 403, "FORBIDDEN");
export const notFound = () => new NotFoundError("Không tìm thấy tài nguyên sửa chữa.", "REPAIR_NOT_FOUND");
export const stateConflict = () => new ConflictError("Trạng thái phiếu không cho phép thao tác.", "INVALID_STATE");

export class RepairPolicy {
  async identity(tx: RepairTx, actor: RepairActor) {
    if (actor.id <= BigInt(0) || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(actor.subject))
      throw new UnauthorizedError("Không xác định được tài khoản.", "AUTH_REQUIRED");
    const users = await tx.$queryRaw<{ id: bigint }[]>`SELECT id FROM public.users
      WHERE id=${actor.id} AND is_active AND auth_user_id=${actor.subject}::uuid FOR SHARE`;
    if (!users.length) throw new UnauthorizedError("Không tìm thấy tài khoản đang hoạt động.", "AUTH_REQUIRED");
  }

  async scope(tx: RepairTx, id: bigint, permission: Permission, role?: CanonicalRole) {
    const source = role ? {
      async load() {
        const grants = await databaseGrantSource.load(tx, id, permission);
        return grants.filter(grant => resolveCanonicalRoleCode(grant.roleCode ?? "") === role);
      },
    } : databaseGrantSource;
    return compileScopes(id, await loadScopes(tx, source, id, permission)).assets;
  }

  async optionalScope(tx: RepairTx, id: bigint, permission: Permission, role?: CanonicalRole) {
    try { return await this.scope(tx, id, permission, role); }
    catch (error) {
      if (error instanceof AppError && error.code === "FORBIDDEN") return null;
      throw error;
    }
  }

  async asset(tx: RepairTx, id: bigint, scope: Prisma.AssetWhereInput) {
    const asset = await tx.asset.findFirst({ where: { id, deletedAt: null, AND: [scope] } });
    if (!asset) throw notFound();
    return asset;
  }

  async technicianScope(tx: RepairTx, id: bigint) {
    const active = await tx.$queryRaw<{ id: bigint }[]>`SELECT id FROM public.users
      WHERE id=${id} AND is_active AND auth_user_id IS NOT NULL FOR SHARE`;
    if (!active.length) return null;
    const execute = await this.optionalScope(tx, id, "repair.execute", "NVKT");
    const read = execute && await this.optionalScope(tx, id, "repair.read", "NVKT");
    return execute && read ? { AND: [execute, read] } : null;
  }

  async isEligibleAssignee(tx: RepairTx, id: bigint, assetId: bigint) {
    const scope = await this.technicianScope(tx, id);
    return !!scope && !!await tx.asset.findFirst({ where: { id: assetId, deletedAt: null, AND: [scope] }, select: { id: true } });
  }
}
