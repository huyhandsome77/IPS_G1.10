import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { resolveDeploymentTarget, safeFailureMessage } from '../prisma/deployment-safety.mjs';

const contract = JSON.parse(
  readFileSync(new URL('../src/lib/security/permission-contract.json', import.meta.url), 'utf8')
);

const ROLE_ALIAS_MAP = new Map();
for (const [canonicalRole, spec] of Object.entries(contract.roles)) {
  ROLE_ALIAS_MAP.set(canonicalRole, canonicalRole);
  for (const alias of spec.aliases ?? []) {
    ROLE_ALIAS_MAP.set(alias, canonicalRole);
  }
}

export function resolveContractRole(roleCode) {
  return ROLE_ALIAS_MAP.get(roleCode) ?? null;
}

// Reviewed active permission catalog from permission-contract.json.
// Includes asset.qr.read only as a provisionable code. Each identity/scope still
// needs an explicit plan; no role membership or asset.read grant is copied.
// Excludes blocked actions (asset.update, asset.delete, category.create, model.create,
// asset.allocation.cancel) and all RESERVED_NOT_ENABLED FR-03 permissions.
export const CODES = Object.entries(contract.permissions)
  .filter(([, meta]) => meta.status === 'ENABLED')
  .map(([code]) => code);

export function validateProvision(input) {
  if (!input || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.authUserId ?? '') ||
      !/^[A-Z][A-Z0-9_]{0,49}$/.test(input.roleCode ?? '') || typeof input.roleName !== 'string' || !input.roleName.trim() || input.roleName.length > 150 ||
      !Array.isArray(input.grants) || !input.grants.length || input.grants.length > 100)
    throw new Error('Invalid provisioning identity/role/grants.');
  if (Object.keys(input).some(key => !['userId','authUserId','roleCode','roleName','grants'].includes(key))) throw new Error('Unknown provisioning field.');
  if (input.userId !== undefined && (typeof input.userId !== 'string' || !/^[1-9]\d{0,18}$/.test(input.userId) || BigInt(input.userId) > 9223372036854775807n))
    throw new Error('Invalid internal user ID.');
  const canonicalRole = resolveContractRole(input.roleCode);
  if (!canonicalRole) {
    throw new Error('Role code is not allowed by permission contract.');
  }
  const rolePolicy = contract.roles[canonicalRole];
  if (!rolePolicy?.businessRole) {
    throw new Error('Role cannot be provisioned with business permissions.');
  }
  input.authUserId = input.authUserId.toLowerCase();
  const seen = new Set();
  for (const grant of input.grants) {
    if (!grant || Object.keys(grant).some(key => !['permission','scope','departmentId','locationId','expiresAt'].includes(key))) throw new Error('Unknown grant field.');
    if (grant.expiresAt !== undefined && (!z.iso.datetime({ offset: true }).safeParse(grant.expiresAt).success || Date.parse(grant.expiresAt) <= Date.now()))
      throw new Error('Grant expiry must be a future timestamp with timezone.');
    if (grant.departmentId != null && grant.locationId != null)
      throw new Error('Scope grant cannot combine departmentId and locationId.');
    const validId = value => typeof value === 'string' && /^[1-9]\d{0,18}$/.test(value) && BigInt(value) <= 9223372036854775807n;
    const departmental = ['DEPARTMENT', 'DEPARTMENT_TREE'].includes(grant.scope);
    const locational = ['LOCATION', 'LOCATION_TREE'].includes(grant.scope);
    if (!CODES.includes(grant.permission) || !['ALL', 'SELF', 'DEPARTMENT', 'DEPARTMENT_TREE', 'LOCATION', 'LOCATION_TREE'].includes(grant.scope) ||
        (departmental ? (!validId(grant.departmentId) || grant.locationId != null) : grant.departmentId != null) ||
        (locational ? (!validId(grant.locationId) || grant.departmentId != null) : grant.locationId != null))
      throw new Error('Invalid permission/scope combination.');
    const allowedScopes = rolePolicy.allowedPermissions?.[grant.permission];
    if (!Array.isArray(allowedScopes) || !allowedScopes.includes(grant.scope)) {
      throw new Error('Grant exceeds role permission contract ceiling.');
    }
    const key = JSON.stringify([grant.permission, grant.scope, grant.departmentId ?? null, grant.locationId ?? null]);
    if (seen.has(key)) throw new Error('Duplicate grant.');
    seen.add(key);
  }
  return input;
}
export async function provision(tx, input) {
  validateProvision(input);
  const user = await tx.user.findUnique({ where: input.userId ? { id: BigInt(input.userId) } : { authUserId: input.authUserId }, select: { id: true, isActive: true, authUserId: true } });
  if (!user?.isActive) throw new Error('Create/review the active internal user mapping before granting permissions.');
  if (input.userId) {
    if (user.authUserId !== null && user.authUserId.toLowerCase() !== input.authUserId) throw new Error('Existing identity mapping cannot be overwritten.');
    if (user.authUserId === null) {
      const linked = await tx.user.updateMany({ where: { id: user.id, isActive: true, authUserId: null }, data: { authUserId: input.authUserId } });
      if (linked.count !== 1) throw new Error('Identity mapping changed concurrently.');
    }
  }
  const role = await tx.role.upsert({ where: { roleCode: input.roleCode }, update: {}, create: { roleCode: input.roleCode, roleName: input.roleName } });
  if (!role.isActive) throw new Error('Role is inactive; no automatic reactivation.');
  const active = row => row.isActive && row.revokedAt === null && (row.expiresAt === null || row.expiresAt > new Date());
  const membership = await tx.userRole.findFirst({ where: { userId: user.id, roleId: role.id, revokedAt: null } }) ??
    await tx.userRole.create({ data: { userId: user.id, roleId: role.id } });
  if (!active(membership)) throw new Error('Existing membership is suspended/expired; review revocation before regrant.');
  for (const grant of input.grants) {
    if (grant.departmentId) {
      const department = await tx.department.findFirst({ where: { id: BigInt(grant.departmentId), isActive: true }, select: { id: true } });
      if (!department) throw new Error('Department is inactive or missing.');
    }
    if (grant.locationId) {
      const location = await tx.location.findFirst({ where: { id: BigInt(grant.locationId), isActive: true }, select: { id: true } });
      if (!location) throw new Error('Location is inactive or missing.');
    }
    const permission = await tx.permission.upsert({ where: { permissionCode: grant.permission }, update: {},
      create: { permissionCode: grant.permission, permissionName: grant.permission } });
    if (!permission.isActive) throw new Error('Permission is disabled; no automatic reactivation.');
    const edge = await tx.rolePermission.findFirst({ where: { roleId: role.id, permissionId: permission.id, revokedAt: null } }) ??
      await tx.rolePermission.create({ data: { roleId: role.id, permissionId: permission.id } });
    if (!active(edge)) throw new Error('Permission edge is suspended/expired.');
    const departmentId = grant.departmentId ? BigInt(grant.departmentId) : null;
    const locationId = grant.locationId ? BigInt(grant.locationId) : null;
    const existing = await tx.permissionScopeGrant.findFirst({ where: { userRoleId: membership.id,
      rolePermissionId: edge.id, scopeType: grant.scope, departmentId, locationId, revokedAt: null } });
    if (existing && !active(existing)) throw new Error('Grant is suspended/expired; no automatic resurrection.');
    const expiresAt = grant.expiresAt ? new Date(grant.expiresAt) : null;
    if (existing && (existing.expiresAt?.getTime() ?? null) !== (expiresAt?.getTime() ?? null))
      throw new Error('Existing grant expiry differs; review revoke/regrant rather than extending implicitly.');
    if (!existing) await tx.permissionScopeGrant.create({ data: { userRoleId: membership.id, rolePermissionId: edge.id,
      roleId: role.id, scopeType: grant.scope, departmentId, locationId, expiresAt } });
  }
}
async function main() {
  const args = process.argv.slice(2);
  if (args.length < 1 || args.length > 2 || (args[1] && args[1] !== '--apply')) throw new Error('Usage: security-provision.mjs plan.json [--apply]');
  const input = validateProvision(JSON.parse(readFileSync(resolve(args[0]), 'utf8').replace(/^\uFEFF/, '')));
  if (!args.includes('--apply')) { console.log(JSON.stringify({ mode: 'DRY_RUN', userId: input.userId ?? null, authUserId: input.authUserId, roleCode: input.roleCode, canonicalRole: resolveContractRole(input.roleCode), grants: input.grants }, null, 2)); return; }
  const target = resolveDeploymentTarget(process.env);
  const db = new PrismaClient({ datasourceUrl: target.connectionString, log: [] });
  try {
    await db.$transaction(async tx => {
      // Serialize provisioning of this account across roles; errors roll back all new edges.
      const users = input.userId
        ? await tx.$queryRaw`SELECT id FROM public.users WHERE id = ${BigInt(input.userId)} AND is_active FOR UPDATE`
        : await tx.$queryRaw`SELECT id FROM public.users WHERE auth_user_id = ${input.authUserId}::uuid AND is_active FOR UPDATE`;
      if (!users.length) throw new Error('Active internal user mapping is required.');
      await provision(tx, input);
    }, { maxWait: 10000, timeout: 60000 });
    console.log('Explicit grants provisioned. Existing revoked grants were not resurrected.');
  } finally { await db.$disconnect(); }
}
const SAFE_PROVISION_ERRORS = new Set([
  'Usage: security-provision.mjs plan.json [--apply]',
  'Invalid provisioning identity/role/grants.',
  'Unknown provisioning field.',
  'Invalid internal user ID.',
  'Role code is not allowed by permission contract.',
  'Role cannot be provisioned with business permissions.',
  'Unknown grant field.',
  'Grant expiry must be a future timestamp with timezone.',
  'Scope grant cannot combine departmentId and locationId.',
  'Invalid permission/scope combination.',
  'Grant exceeds role permission contract ceiling.',
  'Duplicate grant.',
  'Active internal user mapping is required.',
  'Create/review the active internal user mapping before granting permissions.',
  'Existing identity mapping cannot be overwritten.',
  'Identity mapping changed concurrently.',
  'Role is inactive; no automatic reactivation.',
  'Existing membership is suspended/expired; review revocation before regrant.',
  'Department is inactive or missing.',
  'Location is inactive or missing.',
  'Permission is disabled; no automatic reactivation.',
  'Permission edge is suspended/expired.',
  'Grant is suspended/expired; no automatic resurrection.',
  'Existing grant expiry differs; review revoke/regrant rather than extending implicitly.',
]);
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch(error => {
  // Neither DB credentials nor raw SQL/provider messages are printed.
  const code = typeof error?.code === 'string' && /^P\d{4}$/.test(error.code) ? ` [${error.code}]` : '';
  const safeDetail = SAFE_PROVISION_ERRORS.has(error?.message) ? ` (${error.message})` : '';
  console.error(error?.name === 'DeploymentSafetyError'
    ? safeFailureMessage(error)
    : `Provisioning failed${code}${safeDetail}; inspect the reviewed plan and database state.`);
  process.exitCode = 1;
});
