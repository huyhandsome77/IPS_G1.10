import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';

export function isolatedQrUrls(env = process.env) {
  if (env.SPRINT5_ALLOW_DB_WRITES !== 'isolated-local-test') throw new Error('Set SPRINT5_ALLOW_DB_WRITES=isolated-local-test.');
  const urls = [env.SPRINT5_TEST_DATABASE_URL, env.SPRINT5_RUNTIME_DATABASE_URL, env.SPRINT5_NOPOLICY_DATABASE_URL];
  for (const value of urls) {
    const url = new URL(value);
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
      || url.pathname !== '/ips_sprint3_test' || url.hash || [...url.searchParams].some(([key]) => key !== 'schema'))
      throw new Error('QR tests require a dedicated localhost /ips_sprint3_test database.');
    if (env.DATABASE_URL) {
      const app = new URL(env.DATABASE_URL);
      if (app.hostname === url.hostname && (app.port || '5432') === (url.port || '5432') && app.pathname === url.pathname)
        throw new Error('QR test database must not alias application DATABASE_URL.');
    }
  }
  return { admin: urls[0], runtime: urls[1], noPolicy: urls[2] };
}

export async function grant(db, actor, permission, scopeType = 'ALL', targets = {}, roleCode = 'NVQLTS') {
  const role = await db.role.upsert({ where: { roleCode }, update: {}, create: { roleCode, roleName: roleCode } });
  const p = await db.permission.upsert({ where: { permissionCode: permission }, update: {}, create: { permissionCode: permission, permissionName: permission } });
  const ur = await db.userRole.findFirst({ where: { userId: actor.id, roleId: role.id, revokedAt: null } })
    ?? await db.userRole.create({ data: { userId: actor.id, roleId: role.id } });
  const rp = await db.rolePermission.findFirst({ where: { roleId: role.id, permissionId: p.id, revokedAt: null } })
    ?? await db.rolePermission.create({ data: { roleId: role.id, permissionId: p.id } });
  return db.permissionScopeGrant.create({ data: { userRoleId: ur.id, rolePermissionId: rp.id, roleId: role.id, scopeType, ...targets } });
}

export async function qrFixture(urls) {
  const db = new PrismaClient({ datasourceUrl: urls.admin, log: [] });
  const runtime = new PrismaClient({ datasourceUrl: urls.runtime, log: [] });
  const marker = `QR-${randomUUID().slice(0, 8)}`;
  const department = await db.department.create({ data: { departmentCode: `${marker}-D`, departmentName: marker } });
  const room = await db.location.create({ data: { locationCode: `${marker}-R`, locationName: marker, locationType: 'ROOM', departmentId: department.id } });
  const warehouse = await db.location.create({ data: { locationCode: `${marker}-W`, locationName: marker, locationType: 'WAREHOUSE' } });
  const category = await db.assetCategory.create({ data: { categoryCode: marker, categoryName: marker } });
  const model = await db.assetModel.create({ data: { categoryId: category.id, modelName: marker } });
  const actor = async (tag, permissionList = [], role = 'NVQLTS', scope = 'ALL', targets = {}) => {
    const authUserId = randomUUID();
    await db.$executeRaw`INSERT INTO auth.users(id) VALUES (${authUserId}::uuid)`;
    const user = await db.user.create({ data: { authUserId, username: `${marker}-${tag}`, fullName: tag,
      email: `${marker}-${tag}@example.test`, departmentId: department.id } });
    for (const permission of permissionList) await grant(db, user, permission, scope, targets, role);
    return user;
  };
  const manager = await actor('manager', ['asset.create', 'asset.read', 'asset.update', 'asset.qr.read']);
  const asset = async (tag, extra = {}) => db.asset.create({ data: { assetCode: `${marker}-${tag}`, assetName: tag,
    modelId: model.id, createdBy: manager.id, ...extra } });
  return { db, runtime, marker, department, room, warehouse, category, model, actor, manager, asset,
    close: async () => { await runtime.$disconnect(); await db.$disconnect(); } };
}
