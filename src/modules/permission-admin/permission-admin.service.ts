import { Prisma, type PrismaClient } from "@prisma/client";
import { prisma } from "@/app/api/_lib/prisma";
import { AppError } from "@/lib/errors";
import { permissionLabel } from "@/lib/permission-labels";
import { ENABLED_RUNTIME_PERMISSIONS, isPermissionEnabled, isRoleGrantAllowed, PERMISSION_CONTRACT, resolveCanonicalRoleCode, type ScopeType } from "@/lib/security/grants";
import type { AdminPermissionsOverview, ManagedUser } from "@/types/permissions";
import type { AdminPermissionQuery, GrantInput } from "./permission-admin.schema";

type Db = Prisma.TransactionClient;
const PAGE_SIZE = 20;
const userSelect = { id: true, fullName: true, email: true, isActive: true, authUserId: true } as const;
const membershipInclude = { role: true } as const;
const grantInclude = { rolePermission: { include: { permission: true } }, userRole: { include: { role: true, user: { select: userSelect } } } } as const;
const active = (row: { isActive: boolean; revokedAt: Date | null; expiresAt: Date | null }, now: Date) => row.isActive && !row.revokedAt && (!row.expiresAt || row.expiresAt > now);
const mapUser = (user: Prisma.UserGetPayload<{ select: typeof userSelect }>): ManagedUser => ({
  id: user.id.toString(), fullName: user.fullName, email: user.email, isActive: user.isActive, hasLogin: Boolean(user.authUserId),
});

/** Administration capability only: never substitutes for any business permission. */
export async function requirePermissionAdministrator(db: Pick<Db, "$queryRaw">, actorId: bigint, lock = false) {
  const suffix = lock ? Prisma.sql`FOR SHARE OF u, ur, r` : Prisma.empty;
  const rows = await db.$queryRaw<{ id: bigint }[]>(Prisma.sql`
    SELECT ur.id FROM public.users u JOIN public.user_roles ur ON ur.user_id=u.id JOIN public.roles r ON r.id=ur.role_id
    WHERE u.id=${actorId} AND u.is_active AND u.auth_user_id IS NOT NULL AND r.role_code='ADMIN' AND r.is_active
      AND ur.is_active AND ur.revoked_at IS NULL AND (ur.expires_at IS NULL OR ur.expires_at>statement_timestamp()) ${suffix}`);
  if (!rows.length) throw new AppError("Chỉ quản trị viên đang hoạt động được quản lý phân quyền.", 403, "ADMIN_REQUIRED");
}

export class PermissionAdminService {
  constructor(private readonly db: PrismaClient = prisma) {}

  async authorize(actorId: bigint) { await requirePermissionAdministrator(this.db, actorId); }

  async overview(actorId: bigint, query: AdminPermissionQuery): Promise<AdminPermissionsOverview> {
    return this.db.$transaction(async tx => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      await requirePermissionAdministrator(tx, actorId);
      const [{ now }] = await tx.$queryRaw<{ now: Date }[]>`SELECT statement_timestamp() AS now`;
      const where: Prisma.UserWhereInput = query.search ? { OR: [
        { fullName: { contains: query.search, mode: "insensitive" } }, { email: { contains: query.search, mode: "insensitive" } },
      ] } : {};
      const [users, usersTotal] = await Promise.all([
        tx.user.findMany({ where, select: userSelect, orderBy: [{ fullName: "asc" }, { id: "asc" }], skip: (query.userPage - 1) * PAGE_SIZE, take: PAGE_SIZE }),
        tx.user.count({ where }),
      ]);
      const selected = query.userId ? await tx.user.findUnique({ where: { id: BigInt(query.userId) }, select: userSelect }) : users[0] ?? null;
      if (query.userId && !selected) throw new AppError("Không tìm thấy tài khoản.", 404, "USER_NOT_FOUND");
      const [memberships, grants, grantsTotal, departments, locations] = await Promise.all([
        selected ? tx.userRole.findMany({ where: { userId: selected.id, revokedAt: null }, include: membershipInclude, orderBy: { id: "asc" } }) : [],
        selected ? tx.permissionScopeGrant.findMany({ where: { userRole: { userId: selected.id }, revokedAt: null }, include: grantInclude,
          orderBy: { id: "desc" }, skip: (query.grantPage - 1) * PAGE_SIZE, take: PAGE_SIZE }) : [],
        selected ? tx.permissionScopeGrant.count({ where: { userRole: { userId: selected.id }, revokedAt: null } }) : 0,
        tx.department.findMany({ where: { isActive: true }, select: { id: true, departmentName: true }, orderBy: { departmentName: "asc" }, take: 500 }),
        tx.location.findMany({ where: { isActive: true }, select: { id: true, locationName: true }, orderBy: { locationName: "asc" }, take: 500 }),
      ]);
      return {
        actorId: actorId.toString(), users: users.map(mapUser), usersTotal, userPage: query.userPage, selectedUser: selected ? mapUser(selected) : null,
        memberships: memberships.map(membership => ({
          id: membership.id.toString(), roleCode: membership.role.roleCode, roleName: membership.role.roleName,
          active: active(membership, now) && membership.role.isActive, expiresAt: membership.expiresAt?.toISOString() ?? null,
          permissions: ENABLED_RUNTIME_PERMISSIONS.flatMap(code => {
            const canonical = resolveCanonicalRoleCode(membership.role.roleCode);
            const allowed = canonical ? PERMISSION_CONTRACT.roles[canonical].allowedPermissions as Record<string, string[]> : {};
            const scopes = allowed[code] as ScopeType[] | undefined;
            return scopes?.length ? [{ code, name: permissionLabel(code), scopes }] : [];
          }),
        })),
        grants: grants.map(grant => ({
          id: grant.id.toString(), permission: grant.rolePermission.permission.permissionCode,
          name: permissionLabel(grant.rolePermission.permission.permissionCode), roleCode: grant.userRole.role.roleCode,
          scope: grant.scopeType as ScopeType, departmentId: grant.departmentId?.toString() ?? null, locationId: grant.locationId?.toString() ?? null,
          expiresAt: grant.expiresAt?.toISOString() ?? null,
          effective: active(grant, now) && active(grant.userRole, now) && active(grant.rolePermission, now)
            && grant.userRole.user.isActive && Boolean(grant.userRole.user.authUserId) && grant.userRole.role.isActive && grant.rolePermission.permission.isActive
            && isPermissionEnabled(grant.rolePermission.permission.permissionCode)
            && isRoleGrantAllowed(grant.userRole.role.roleCode, grant.rolePermission.permission.permissionCode, grant.scopeType as ScopeType),
        })), grantsTotal, grantPage: query.grantPage, pageSize: PAGE_SIZE,
        departments: departments.map(row => ({ id: row.id.toString(), name: row.departmentName })),
        locations: locations.map(row => ({ id: row.id.toString(), name: row.locationName })),
      };
    }, { isolationLevel: "RepeatableRead", timeout: 20000 });
  }

  async grant(actorId: bigint, input: GrantInput) {
    const result = await this.db.$transaction(async tx => {
      await tx.$executeRaw`SET LOCAL lock_timeout='5s'`;
      await requirePermissionAdministrator(tx, actorId, true);
      const locked = await tx.$queryRaw<{ id: bigint }[]>`SELECT id FROM public.user_roles WHERE id=${BigInt(input.userRoleId)} FOR UPDATE`;
      if (!locked.length) throw new AppError("Không tìm thấy vai trò của tài khoản.", 404, "MEMBERSHIP_NOT_FOUND");
      const membership = await tx.userRole.findUniqueOrThrow({ where: { id: locked[0].id }, include: { role: true, user: { select: userSelect } } });
      const targets = await tx.$queryRaw<{ id: bigint }[]>`SELECT u.id FROM public.users u JOIN public.roles r ON r.id=${membership.roleId}
        WHERE u.id=${membership.userId} AND u.is_active AND u.auth_user_id IS NOT NULL AND r.is_active FOR SHARE OF u,r`;
      const [{ now }] = await tx.$queryRaw<{ now: Date }[]>`SELECT statement_timestamp() AS now`;
      if (!targets.length || !active(membership, now) || !membership.role.isActive || !membership.user.isActive || !membership.user.authUserId)
        throw new AppError("Tài khoản hoặc vai trò chưa hoạt động. Không thể cấp quyền.", 409, "MEMBERSHIP_INACTIVE");
      if (!isPermissionEnabled(input.permission) || !isRoleGrantAllowed(membership.role.roleCode, input.permission, input.scope))
        throw new AppError("Quyền hoặc phạm vi vượt trần của vai trò đã chọn.", 403, "GRANT_EXCEEDS_ROLE");
      const expiresAt = input.expiresAt ? new Date(input.expiresAt) : null;
      if (expiresAt && expiresAt <= now) throw new AppError("Thời hạn phải ở tương lai.", 400, "INVALID_EXPIRY");
      if (input.departmentId) {
        const rows = await tx.$queryRaw`SELECT id FROM public.departments WHERE id=${BigInt(input.departmentId)} AND is_active FOR SHARE`;
        if (!(rows as unknown[]).length) throw new AppError("Đơn vị không tồn tại hoặc đã ngừng hoạt động.", 400, "INVALID_SCOPE_TARGET");
      }
      if (input.locationId) {
        const rows = await tx.$queryRaw`SELECT id FROM public.locations WHERE id=${BigInt(input.locationId)} AND is_active FOR SHARE`;
        if (!(rows as unknown[]).length) throw new AppError("Vị trí không tồn tại hoặc đã ngừng hoạt động.", 400, "INVALID_SCOPE_TARGET");
      }
      const permission = await tx.permission.upsert({ where: { permissionCode: input.permission }, update: {}, create: {
        permissionCode: input.permission, permissionName: permissionLabel(input.permission),
      } });
      if (!permission.isActive) throw new AppError("Quyền đã ngừng hoạt động, không tự kích hoạt lại.", 409, "PERMISSION_INACTIVE");
      const livePermission = await tx.$queryRaw<{ id: bigint }[]>`SELECT id FROM public.permissions WHERE id=${permission.id} AND is_active FOR SHARE`;
      if (!livePermission.length) throw new AppError("Quyền vừa ngừng hoạt động.", 409, "PERMISSION_INACTIVE");
      const edge = await tx.rolePermission.findFirst({ where: { roleId: membership.roleId, permissionId: permission.id, revokedAt: null } })
        ?? await tx.rolePermission.create({ data: { roleId: membership.roleId, permissionId: permission.id } });
      if (!active(edge, now)) throw new AppError("Liên kết quyền của vai trò đã ngừng hoạt động hoặc hết hạn.", 409, "ROLE_PERMISSION_INACTIVE");
      // Lock the selected edge before checking again; no stale edge can be revived by this API.
      await tx.$queryRaw`SELECT id FROM public.role_permissions WHERE id=${edge.id} FOR SHARE`;
      const checkedEdge = await tx.rolePermission.findUniqueOrThrow({ where: { id: edge.id } });
      if (!active(checkedEdge, now)) throw new AppError("Quyền của vai trò vừa thay đổi. Vui lòng tải lại.", 409, "ROLE_PERMISSION_INACTIVE");
      const departmentId = input.departmentId ? BigInt(input.departmentId) : null, locationId = input.locationId ? BigInt(input.locationId) : null;
      const old = await tx.$queryRaw<{ id: bigint }[]>`SELECT id FROM public.permission_scope_grants
        WHERE user_role_id=${membership.id} AND role_permission_id=${edge.id} AND scope_type=${input.scope}
          AND department_id IS NOT DISTINCT FROM ${departmentId}::bigint AND location_id IS NOT DISTINCT FROM ${locationId}::bigint
          AND revoked_at IS NULL FOR UPDATE`;
      const existing = old[0] ? await tx.permissionScopeGrant.findUniqueOrThrow({ where: { id: old[0].id } }) : null;
      await requirePermissionAdministrator(tx, actorId, true);
      const [{ now: writeTime }] = await tx.$queryRaw<{ now: Date }[]>`SELECT statement_timestamp() AS now`;
      if (!active(membership, writeTime) || !active(checkedEdge, writeTime) || (expiresAt && expiresAt <= writeTime))
        throw new AppError("Vai trò hoặc thời hạn vừa hết hiệu lực. Vui lòng tải lại.", 409, "GRANT_EXPIRED");
      if (existing) {
        if (!active(existing, writeTime) || (existing.expiresAt?.getTime() ?? null) !== (expiresAt?.getTime() ?? null))
          throw new AppError("Quyền này đã tồn tại với trạng thái hoặc thời hạn khác. Thu hồi trước khi cấp lại.", 409, "GRANT_ALREADY_EXISTS");
        return { id: existing.id.toString(), created: false, userId: membership.userId.toString() };
      }
      const grant = await tx.permissionScopeGrant.create({ data: { userRoleId: membership.id, rolePermissionId: edge.id, roleId: membership.roleId,
        scopeType: input.scope, departmentId, locationId, expiresAt } });
      return { id: grant.id.toString(), created: true, userId: membership.userId.toString() };
    }, { isolationLevel: "ReadCommitted", timeout: 20000 });
    if (result.created) console.info("[permission-admin]", { action: "grant", actorId: actorId.toString(), grantId: result.id, userId: result.userId, permission: input.permission, scope: input.scope });
    return result;
  }

  async revoke(actorId: bigint, grantId: bigint) {
    const result = await this.db.$transaction(async tx => {
      await tx.$executeRaw`SET LOCAL lock_timeout='5s'`;
      await requirePermissionAdministrator(tx, actorId, true);
      const rows = await tx.$queryRaw<{ id: bigint }[]>`SELECT id FROM public.permission_scope_grants WHERE id=${grantId} FOR UPDATE`;
      if (!rows.length) throw new AppError("Không tìm thấy quyền được cấp.", 404, "GRANT_NOT_FOUND");
      const grant = await tx.permissionScopeGrant.findUniqueOrThrow({ where: { id: grantId }, select: { revokedAt: true, userRole: { select: { userId: true } } } });
      if (grant.revokedAt) return { id: grantId.toString(), revoked: false, userId: grant.userRole.userId.toString() };
      await tx.$executeRaw`UPDATE public.permission_scope_grants SET is_active=false,revoked_at=statement_timestamp(),updated_at=statement_timestamp() WHERE id=${grantId} AND revoked_at IS NULL`;
      return { id: grantId.toString(), revoked: true, userId: grant.userRole.userId.toString() };
    }, { isolationLevel: "ReadCommitted", timeout: 20000 });
    if (result.revoked) console.info("[permission-admin]", { action: "revoke", actorId: actorId.toString(), grantId: result.id, userId: result.userId });
    return result;
  }
}

export const permissionAdminService = new PermissionAdminService();
