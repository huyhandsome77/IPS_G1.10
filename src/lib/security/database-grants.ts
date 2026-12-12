import { Prisma } from "@prisma/client";
import { AppError } from "../errors";
import { databaseUnavailableError } from "../prisma-errors";
import {
  isPermissionEnabled,
  isRoleGrantAllowed,
  type Permission,
  type PermissionGrantSource,
  type ScopeGrant,
} from "./grants";

function handleGrantStorageError(error: unknown): never {
  const unavailable = databaseUnavailableError(error);
  if (unavailable) throw unavailable;
  if (error instanceof Prisma.PrismaClientKnownRequestError &&
      (error.code === "P2021" || (error.code === "P2010" && ["42P01", "42703"].includes(String(error.meta?.code)))))
    throw new AppError("RBAC database migration is required.", 503, "AUTHORIZATION_NOT_CONFIGURED");
  throw new AppError("Permission storage is unavailable.", 503, "AUTHORIZATION_UNAVAILABLE");
}

// Parameterized statements using THIS client and database clock.
// No cross-request cache: revoke/expiry is re-read on the next authorization.
// Role-contract filtering drops invalid/stale grants at the issuing role edge.
export const databaseGrantSource: PermissionGrantSource = {
  async load(db, userId, permission) {
    if (!isPermissionEnabled(permission)) return [];
    try {
      const rows = await db.$queryRaw<{ roleCode: string; scope: ScopeGrant["scope"]; departmentId: bigint | null; locationId?: bigint | null }[]>`
        SELECT r.role_code AS "roleCode", g.scope_type AS scope, g.department_id AS "departmentId", g.location_id AS "locationId"
        FROM public.permission_scope_grants g
        JOIN public.user_roles ur ON ur.id = g.user_role_id AND ur.role_id = g.role_id
        JOIN public.role_permissions rp ON rp.id = g.role_permission_id AND rp.role_id = g.role_id
        JOIN public.roles r ON r.id = g.role_id
        JOIN public.permissions p ON p.id = rp.permission_id
        JOIN public.users u ON u.id = ur.user_id
        WHERE u.id = ${userId} AND u.is_active AND p.permission_code = ${permission}
          AND r.is_active AND p.is_active
          AND ur.is_active AND ur.revoked_at IS NULL AND (ur.expires_at IS NULL OR ur.expires_at > statement_timestamp())
          AND rp.is_active AND rp.revoked_at IS NULL AND (rp.expires_at IS NULL OR rp.expires_at > statement_timestamp())
          AND g.is_active AND g.revoked_at IS NULL AND (g.expires_at IS NULL OR g.expires_at > statement_timestamp())
        FOR SHARE OF g, ur, rp, r, p, u`;
      const result: ScopeGrant[] = [];
      for (const row of rows) {
        if (typeof row.roleCode !== "string" || !isRoleGrantAllowed(row.roleCode, permission, row.scope)) {
          continue;
        }
        result.push({
          permission,
          scope: row.scope,
          roleCode: row.roleCode,
          ...(row.departmentId !== null && row.departmentId !== undefined ? { departmentId: row.departmentId } : {}),
          ...(row.locationId !== null && row.locationId !== undefined ? { locationId: row.locationId } : {}),
        });
      }
      return result;
    } catch (error) {
      handleGrantStorageError(error);
    }
  },
  // Read-only batch query for /api/auth/me display only; never used in place of
  // locked per-permission authorization inside business transactions.
  async loadAll(db, userId, permissions) {
    const codes = permissions.filter((code) => isPermissionEnabled(code));
    if (!codes.length) return [];
    try {
      const rows = await db.$queryRaw<{ roleCode: string; permission: Permission; scope: ScopeGrant["scope"]; departmentId: bigint | null; locationId?: bigint | null }[]>`
        SELECT r.role_code AS "roleCode", p.permission_code AS permission, g.scope_type AS scope, g.department_id AS "departmentId", g.location_id AS "locationId"
        FROM public.permission_scope_grants g
        JOIN public.user_roles ur ON ur.id = g.user_role_id AND ur.role_id = g.role_id
        JOIN public.role_permissions rp ON rp.id = g.role_permission_id AND rp.role_id = g.role_id
        JOIN public.roles r ON r.id = g.role_id
        JOIN public.permissions p ON p.id = rp.permission_id
        JOIN public.users u ON u.id = ur.user_id
        WHERE u.id = ${userId} AND u.is_active AND p.permission_code = ANY(${codes}::text[])
          AND r.is_active AND p.is_active
          AND ur.is_active AND ur.revoked_at IS NULL AND (ur.expires_at IS NULL OR ur.expires_at > statement_timestamp())
          AND rp.is_active AND rp.revoked_at IS NULL AND (rp.expires_at IS NULL OR rp.expires_at > statement_timestamp())
          AND g.is_active AND g.revoked_at IS NULL AND (g.expires_at IS NULL OR g.expires_at > statement_timestamp())`;
      const result: ScopeGrant[] = [];
      for (const row of rows) {
        if (typeof row.roleCode !== "string" || !isRoleGrantAllowed(row.roleCode, row.permission, row.scope)) {
          continue;
        }
        result.push({
          permission: row.permission,
          scope: row.scope,
          roleCode: row.roleCode,
          ...(row.departmentId !== null && row.departmentId !== undefined ? { departmentId: row.departmentId } : {}),
          ...(row.locationId !== null && row.locationId !== undefined ? { locationId: row.locationId } : {}),
        });
      }
      return result;
    } catch (error) {
      handleGrantStorageError(error);
    }
  },
};
