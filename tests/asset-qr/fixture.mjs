import { PrismaClient } from '@prisma/client';
import { randomUUID, createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { NOTIFICATION_MIGRATIONS } from '../../prisma/notification-deployment-safety.mjs';

function stage10QrTarget(env, urls) {
  if (env.SPRINT5_NOTIFICATION_STAGE !== 'notification-stage10') return null;
  const name = env.SPRINT5_STAGE10_DATABASE_NAME;
  if (!/^ips_notification_qr_step07_\d+$/.test(name ?? '') || !env.SPRINT5_STAGE10_DATA_DIR
    || !/^\d+$/.test(env.SPRINT5_STAGE10_PORT ?? '') || !env.PG_BIN)
    throw new Error('Explicit STEP 07 QR stage #10 fingerprint required.');
  for (const [index, value] of urls.entries()) {
    const url = new URL(value);
    if (url.hostname !== '127.0.0.1' || url.port !== env.SPRINT5_STAGE10_PORT || url.pathname !== '/' + name
      || decodeURIComponent(url.username) !== ['qr_admin', 'ips_app_runtime_v1', 'ips_no_policy'][index])
      throw new Error('STEP 07 QR role/target mismatch.');
  }
  const result = spawnSync(join(env.PG_BIN, 'psql.exe'), ['--no-psqlrc', '--tuples-only', '--no-align', '--set', 'ON_ERROR_STOP=1'], {
    input: `SELECT json_build_object('directory',current_setting('data_directory'),'host',host(inet_server_addr()),
      'port',inet_server_port(),'database',current_database(),'role',current_user,
      'runtime_safe',EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ips_app_runtime_v1' AND NOT rolsuper AND NOT rolbypassrls
        AND NOT pg_has_role(rolname,'ips_migration_owner_v1','MEMBER')),
      'history',(SELECT json_agg(json_build_object('name',migration_name,'checksum',checksum,'completed',finished_at IS NOT NULL AND rolled_back_at IS NULL)
        ORDER BY migration_name) FROM public._prisma_migrations));`,
    encoding: 'utf8', windowsHide: true, timeout: 15000,
    env: { ...env, PGHOST: '127.0.0.1', PGPORT: env.SPRINT5_STAGE10_PORT, PGDATABASE: name, PGUSER: 'qr_admin',
      PGPASSWORD: decodeURIComponent(new URL(urls[0]).password), PGOPTIONS: '' },
  });
  if (result.status !== 0) throw new Error('STEP 07 QR server fingerprint query failed.');
  const actual = JSON.parse(result.stdout.trim());
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const history = NOTIFICATION_MIGRATIONS.map(name => ({ name, checksum: createHash('sha256')
    .update(readFileSync(join(root, 'prisma/migrations', name, 'migration.sql'))).digest('hex'), completed: true }));
  if (realpathSync(actual.directory) !== realpathSync(env.SPRINT5_STAGE10_DATA_DIR) || actual.host !== '127.0.0.1'
    || actual.port !== Number(env.SPRINT5_STAGE10_PORT) || actual.database !== name || actual.role !== 'qr_admin'
    || actual.runtime_safe !== true || JSON.stringify(actual.history) !== JSON.stringify(history))
    throw new Error('STEP 07 QR fingerprint, stage #10 history or runtime identity mismatch.');
  return '/' + name;
}

export function isolatedQrUrls(env = process.env) {
  if (env.SPRINT5_ALLOW_DB_WRITES !== 'isolated-local-test') throw new Error('Set SPRINT5_ALLOW_DB_WRITES=isolated-local-test.');
  const urls = [env.SPRINT5_TEST_DATABASE_URL, env.SPRINT5_RUNTIME_DATABASE_URL, env.SPRINT5_NOPOLICY_DATABASE_URL];
  const stage10Path = stage10QrTarget(env, urls);
  for (const value of urls) {
    const url = new URL(value);
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
      || url.pathname !== (stage10Path ?? '/ips_sprint3_test') || url.hash || [...url.searchParams].some(([key]) => key !== 'schema'))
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
