import '../allocation/register.mjs';
import { PrismaClient } from '@prisma/client';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { resolve, join, dirname, basename } from 'node:path';
import { writeFileSync, realpathSync, rmSync, existsSync } from 'node:fs';
import { startCluster, database, migrate, seed, psql, root } from './fixture.mjs';
import { stageSource } from '../notifications/helpers.mjs';
import { renderQrRuntimeProfile } from '../../scripts/prepare-qr-runtime-profile.mjs';
import { notificationProfileExpectations } from '../../prisma/notification-deployment-safety.mjs';
import { verifyHistoricalRuntime, loadMaintenanceMigrationPlan, inspectMaintenanceHistory } from '../../prisma/maintenance-deployment-safety.mjs';
import { renderMaintenanceRuntimeProfile } from '../../scripts/prepare-maintenance-runtime-profile.mjs';
const require = createRequire(import.meta.url);
export const { MaintenancePlanService } = require('../../src/modules/maintenance/maintenance-plan.service.ts');
export const { MaintenancePlanRepository } = require('../../src/modules/maintenance/maintenance-plan.repository.ts');
export const { MaintenanceAuditRepository } = require('../../src/modules/maintenance/maintenance-audit.repository.ts');
export const { MaintenanceGenerationService } = require('../../src/modules/maintenance/maintenance-generation.service.ts');
export const mapper = require('../../src/modules/maintenance/maintenance-plan.mapper.ts');
export const cal = require('../../src/modules/maintenance/maintenance.calendar.ts');
export const schema = require('../../src/modules/maintenance/maintenance-plan.types.ts');
export const evidence = join(root, 'docs/reports/evidence/MAINTENANCE-STEP-04');
export const checklist = [{ key: 'inspect', label: 'Kiểm tra', required: true, measurementRequired: false }];
export const expectCode = code => e => e.code === code;
export const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { resolve, promise }; };
export async function waitForBlock(owner, pid) {
  const end = Date.now() + 8000;
  while (Date.now() < end) {
    const [row] = await owner.$queryRaw`SELECT pid,wait_event_type,pg_blocking_pids(pid) AS blockers FROM pg_stat_activity WHERE pid=${pid}`;
    if (row?.wait_event_type === 'Lock' && row.blockers.length) return row;
    await new Promise(done => setTimeout(done, 10));
  }
  throw Error('Separate backend lock contention not observed');
}

export async function fixture() {
  const h = await startCluster(), clients = [], outcome = { databasesDropped: [], stopped: false };
  let target;
  async function close() {
    await Promise.allSettled(clients.map(c => c.$disconnect()));
    if (target) { await target.db.$disconnect(); await h.admin.$executeRawUnsafe(`DROP DATABASE "${target.name}" WITH (FORCE)`); outcome.databasesDropped.push(target.name); }
    const remaining = await h.admin.$queryRaw`SELECT datname FROM pg_database WHERE datname LIKE 'ips_maintenance_%'`;
    const active = await h.admin.$queryRaw`SELECT count(*)::int AS count FROM pg_stat_activity WHERE datname LIKE 'ips_maintenance_%'`;
    await h.admin.$disconnect();
    const directory = realpathSync(h.directory), archive = realpathSync(join(root, 'archive'));
    if (!directory.startsWith(archive + '\\maintenance-step02-') && !directory.startsWith(archive + '/maintenance-step02-')) throw Error('Unowned cluster cleanup path');
    const ctl = resolve(root, 'archive/qr-postgres/pgsql/bin/pg_ctl.exe');
    const stopped = spawnSync(ctl, ['-D', directory, '-m', 'fast', '-w', 'stop'], { encoding: 'utf8', windowsHide: true, timeout: 60000 });
    outcome.stopped = stopped.status === 0 && spawnSync(ctl, ['-D', directory, 'status'], { windowsHide: true }).status === 3;
    const base = dirname(directory);
    if (outcome.stopped && dirname(base) === archive && basename(base).startsWith('maintenance-step02-') && basename(directory) === 'data') {
      rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      outcome.clusterFilesRemoved = !existsSync(base);
    }
    writeFileSync(join(evidence, 'cleanup.json'), JSON.stringify({ ...outcome, remainingDatabases: remaining.length, testClients: active[0].count,
      directory, historicalEvidenceModified: false, userProcessesStopped: false }, null, 2) + '\n');
  }
  try {
    target = await database(h, 'core'); const owner = target.db;
    migrate(target, 9);
    const staged = stageSource(9);
    try { const { sql, binding } = renderQrRuntimeProfile({ count: 9, root: staged.directory, adminRole: 'maintenance_local_admin',
      target: { host: '127.0.0.1', port: '54329', database: target.name, username: 'maintenance_local_admin' } });
      psql(h, target.name, `SET ips.qr_profile_target='${binding}';\n` + sql);
    } finally { staged.close(); }
    migrate(target, 10);
    const { spec } = notificationProfileExpectations();
    psql(h, target.name, `BEGIN; ALTER TABLE public.notifications OWNER TO ${spec.owner};
      GRANT SELECT,INSERT ON public.notifications TO ${spec.runtime}; GRANT UPDATE(read_at) ON public.notifications TO ${spec.runtime};
      GRANT USAGE ON SEQUENCE public.notifications_id_seq TO ${spec.runtime};
      ${spec.policies.map(p => `CREATE POLICY ${p.name} ON public.notifications FOR ${p.command} TO ${spec.runtime}${p.using === null ? '' : ` USING (${p.using})`}${p.withCheck === null ? '' : ` WITH CHECK (${p.withCheck})`};`).join('\n')} COMMIT;`);
    for (const role of ['ips_app_runtime_v1', 'anon', 'authenticated', 'service_role', 'ips_qr_backfill_v1', 'ips_security_provisioner_v1'])
      await h.admin.$executeRawUnsafe(`ALTER ROLE ${role} LOGIN`);
    await verifyHistoricalRuntime(owner); migrate(target, 11);
    psql(h, target.name, renderMaintenanceRuntimeProfile({ database: target.name, port: 54329, dataDirectory: h.directory, adminRole: 'maintenance_local_admin' }));
    const profile = await inspectMaintenanceHistory(owner, loadMaintenanceMigrationPlan(root), { runtimeProfile: true });
    const [binding] = await owner.$queryRaw`SELECT current_database() AS database,host(inet_server_addr()) AS host,
      inet_server_port() AS port,current_setting('data_directory') AS directory,version() AS postgres`;
    if (binding.host !== '127.0.0.1' || binding.port !== 54329 || binding.database !== target.name || realpathSync(binding.directory) !== h.directory) throw Error('Local target mismatch');
    function runtime() { const url = new URL(target.url); url.username = 'ips_app_runtime_v1'; url.searchParams.set('connection_limit', '1');
      const client = new PrismaClient({ datasourceUrl: url.toString(), log: [] }); clients.push(client); return client; }
    const db = runtime();
    const [role] = await db.$queryRaw`SELECT current_user AS role,rolsuper,rolbypassrls,
      pg_has_role(current_user,'ips_migration_owner_v1','MEMBER') AS owner_member FROM pg_roles WHERE rolname=current_user`;
    if (role.role !== 'ips_app_runtime_v1' || role.rolsuper || role.rolbypassrls || role.owner_member) throw Error('Unsafe runtime identity');
    writeFileSync(join(evidence, 'runtime-preflight.json'), JSON.stringify({ profile, binding, role, migrationChecksums: loadMaintenanceMigrationPlan(root).checksums }, null, 2) + '\n');
    const f = await seed(owner); let userNumber = 0, assetNumber = 0;
    const dep = await owner.department.create({ data: { departmentCode: 'CORE-A', departmentName: 'Core A' } });
    const child = await owner.department.create({ data: { departmentCode: 'CORE-CH', departmentName: 'Core child', parentId: dep.id } });
    const outside = await owner.department.create({ data: { departmentCode: 'CORE-B', departmentName: 'Core B' } });
    const location = await owner.location.create({ data: { locationCode: 'CORE-A', locationName: 'Core A', departmentId: dep.id, locationType: 'WAREHOUSE' } });
    const locationChild = await owner.location.create({ data: { locationCode: 'CORE-CH', locationName: 'Core child', parentId: location.id, departmentId: child.id, locationType: 'ROOM' } });
    async function user(roleCode = 'NVKT', permissions = ['maintenance.read', 'maintenance.plan.manage', 'asset.read'], scope = 'ALL', targets = {}) {
      const authUserId = randomUUID(); await owner.$executeRaw`INSERT INTO auth.users(id) VALUES(${authUserId}::uuid)`;
      const tag = 'core-' + (++userNumber);
      const user = await owner.user.create({ data: { authUserId, fullName: tag, username: tag, email: tag + '@example.invalid' } });
      const role = await owner.role.upsert({ where: { roleCode }, create: { roleCode, roleName: roleCode }, update: {} });
      const old = new Date('2000-01-01T00:00:00Z');
      const ur = await owner.userRole.create({ data: { userId: user.id, roleId: role.id, createdAt: old } });
      const edges = [];
      for (const permissionCode of permissions) {
        const p = await owner.permission.upsert({ where: { permissionCode }, create: { permissionCode, permissionName: permissionCode }, update: {} });
        const rp = await owner.rolePermission.findFirst({ where: { roleId: role.id, permissionId: p.id } })
          ?? await owner.rolePermission.create({ data: { roleId: role.id, permissionId: p.id, createdAt: old } });
        const grant = await owner.permissionScopeGrant.create({ data: { roleId: role.id, userRoleId: ur.id, rolePermissionId: rp.id,
          scopeType: scope, ...targets, createdAt: old } }); edges.push({ permission: p, rp, grant });
      }
      return { id: user.id, user, role, ur, edges };
    }
    const actor = await user();
    const modelId = (await owner.asset.findUniqueOrThrow({ where: { id: f.assets[0] } })).modelId;
    async function asset(extra = {}) { return owner.asset.create({ data: { assetCode: 'CORE-' + (++assetNumber), assetName: 'Core fixture', modelId,
      createdBy: actor.id, departmentId: dep.id, locationId: location.id, ...extra } }); }
    async function input(assetId, distance = 0, unit = 'DAY', value = 1) {
      const [clock] = await owner.$queryRaw`SELECT clock_timestamp() AS instant`;
      const today = cal.businessDateFromInstant(clock.instant.toISOString());
      const anchorDate = unit === 'DAY' ? cal.addDays(today, distance - value) : today;
      return { assetId: assetId.toString(), name: 'Kế hoạch kiểm thử', anchorDate, intervalValue: value, intervalUnit: unit, checklist };
    }
    return { ...f, h, target, owner, db, runtime, actor, user, asset, input, dep, child, outside, location, locationChild,
      service: new MaintenancePlanService(db), close };
  } catch (error) { await close(); throw error; }
}
