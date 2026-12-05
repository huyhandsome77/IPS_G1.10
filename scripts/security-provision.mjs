import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { resolveDeploymentTarget, safeFailureMessage } from '../prisma/deployment-safety.mjs';

// Reviewed permission catalog, never role-name based authorization.
export const CODES = ['asset.read', 'asset.create', 'asset.update', 'asset.delete', 'category.read', 'category.create',
  'model.read', 'model.create', 'asset.allocation.read', 'asset.allocation.create', 'asset.allocation.update',
  'asset.allocation.represent', 'asset.handover.read', 'asset.handover.create', 'asset.handover.deliver',
  'asset.handover.receive', 'asset.allocation.history.read'];
export function validateProvision(input) {
  if (!input || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.authUserId ?? '') ||
      !/^[A-Z][A-Z0-9_]{0,49}$/.test(input.roleCode ?? '') || typeof input.roleName !== 'string' || !input.roleName.trim() || input.roleName.length > 150 ||
      !Array.isArray(input.grants) || !input.grants.length || input.grants.length > 100)
    throw new Error('Invalid provisioning identity/role/grants.');
  if (Object.keys(input).some(key => !['userId','authUserId','roleCode','roleName','grants'].includes(key))) throw new Error('Unknown provisioning field.');
  if (input.userId !== undefined && (typeof input.userId !== 'string' || !/^[1-9]\d{0,18}$/.test(input.userId) || BigInt(input.userId) > 9223372036854775807n))
    throw new Error('Invalid internal user ID.');
  input.authUserId = input.authUserId.toLowerCase();
  const seen = new Set();
  for (const grant of input.grants) {
    if (!grant || Object.keys(grant).some(key => !['permission','scope','departmentId','expiresAt'].includes(key))) throw new Error('Unknown grant field.');
    if (grant.expiresAt !== undefined && (!z.iso.datetime({ offset: true }).safeParse(grant.expiresAt).success || Date.parse(grant.expiresAt) <= Date.now()))
      throw new Error('Grant expiry must be a future timestamp with timezone.');
    const departmental = ['DEPARTMENT', 'DEPARTMENT_TREE'].includes(grant.scope);
    if (!CODES.includes(grant.permission) || !['ALL', 'SELF', 'DEPARTMENT', 'DEPARTMENT_TREE'].includes(grant.scope) ||
        (departmental ? (typeof grant.departmentId !== 'string' || !/^[1-9]\d{0,18}$/.test(grant.departmentId) || BigInt(grant.departmentId) > 9223372036854775807n) : grant.departmentId != null) ||
        (['asset.create', 'category.read', 'category.create', 'model.read', 'model.create'].includes(grant.permission) && grant.scope !== 'ALL'))
      throw new Error('Invalid permission/scope combination.');
    const key = JSON.stringify([grant.permission, grant.scope, grant.departmentId ?? null]);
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
    const permission = await tx.permission.upsert({ where: { permissionCode: grant.permission }, update: {},
      create: { permissionCode: grant.permission, permissionName: grant.permission } });
    if (!permission.isActive) throw new Error('Permission is disabled; no automatic reactivation.');
    const edge = await tx.rolePermission.findFirst({ where: { roleId: role.id, permissionId: permission.id, revokedAt: null } }) ??
      await tx.rolePermission.create({ data: { roleId: role.id, permissionId: permission.id } });
    if (!active(edge)) throw new Error('Permission edge is suspended/expired.');
    const departmentId = grant.departmentId ? BigInt(grant.departmentId) : null;
    const existing = await tx.permissionScopeGrant.findFirst({ where: { userRoleId: membership.id,
      rolePermissionId: edge.id, scopeType: grant.scope, departmentId, revokedAt: null } });
    if (existing && !active(existing)) throw new Error('Grant is suspended/expired; no automatic resurrection.');
    const expiresAt = grant.expiresAt ? new Date(grant.expiresAt) : null;
    if (existing && (existing.expiresAt?.getTime() ?? null) !== (expiresAt?.getTime() ?? null))
      throw new Error('Existing grant expiry differs; review revoke/regrant rather than extending implicitly.');
    if (!existing) await tx.permissionScopeGrant.create({ data: { userRoleId: membership.id, rolePermissionId: edge.id,
      roleId: role.id, scopeType: grant.scope, departmentId, expiresAt } });
  }
}
async function main() {
  const args = process.argv.slice(2);
  if (args.length < 1 || args.length > 2 || (args[1] && args[1] !== '--apply')) throw new Error('Usage: security-provision.mjs plan.json [--apply]');
  const input = validateProvision(JSON.parse(readFileSync(resolve(args[0]), 'utf8').replace(/^\uFEFF/, '')));
  if (!args.includes('--apply')) { console.log(JSON.stringify({ mode: 'DRY_RUN', userId: input.userId ?? null, authUserId: input.authUserId, roleCode: input.roleCode, grants: input.grants }, null, 2)); return; }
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
  'Unknown grant field.',
  'Grant expiry must be a future timestamp with timezone.',
  'Invalid permission/scope combination.',
  'Duplicate grant.',
  'Active internal user mapping is required.',
  'Create/review the active internal user mapping before granting permissions.',
  'Existing identity mapping cannot be overwritten.',
  'Identity mapping changed concurrently.',
  'Role is inactive; no automatic reactivation.',
  'Existing membership is suspended/expired; review revocation before regrant.',
  'Department is inactive or missing.',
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
