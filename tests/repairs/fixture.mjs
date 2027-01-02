import '../allocation/register.mjs';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { workResultFixture, cleanEnv, root } from '../maintenance/work-result-foundation.fixture.mjs';

const require = createRequire(import.meta.url);
export const { RepairService } = require('../../src/modules/repairs/repair.service.ts');
export const { RepairRepository } = require('../../src/modules/repairs/repair.repository.ts');
const { provision } = await import('../../scripts/security-provision.mjs');
const contract = JSON.parse(readFileSync('src/lib/security/permission-contract.json', 'utf8'));
const tables = ['repairs', 'repair_observations', 'repair_audit_logs', 'repair_requests'];

function migrate(target) {
  assert.equal(target.url.hostname, '127.0.0.1');
  assert.equal(target.url.port, '54329');
  assert.equal(target.url.username, 'maintenance_local_admin');
  assert.match(target.name, /^ips_maintenance_resume_work_result_[a-z0-9_]+$/);
  assert.equal(target.url.pathname, '/' + target.name);
  const args = [require.resolve('prisma/build/index.js'), 'migrate', 'deploy', '--schema', 'prisma/schema.prisma'];
  const result = spawnSync(process.execPath, args, {
    cwd: root, windowsHide: true, encoding: 'utf8', timeout: 90000,
    env: { ...cleanEnv(), DATABASE_URL: target.url.href, DIRECT_URL: target.url.href },
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
}

async function history(db) {
  const rows = await db.$queryRaw`SELECT migration_name,checksum,finished_at,rolled_back_at FROM public._prisma_migrations ORDER BY migration_name`;
  const names = readdirSync('prisma/migrations', { withFileTypes: true }).filter(row => row.isDirectory()).map(row => row.name).sort();
  assert.deepEqual(rows.map(row => row.migration_name), names);
  assert.equal(names.length, 16);
  for (const row of rows) {
    assert.ok(row.finished_at && !row.rolled_back_at);
    const sql = readFileSync('prisma/migrations/' + row.migration_name + '/migration.sql', 'utf8').replace(/\r\n/g, '\n');
    assert.equal(row.checksum, createHash('sha256').update(sql).digest('hex'));
  }
}

export async function repairFixture() {
  const f = await workResultFixture();
  try {
    f.migrate(15);
    migrate(f.upgrade);
    migrate(f.fresh);
    await history(f.owner);
    await history(f.fresh.db);
    const role = 'ips_app_runtime_v1';
    const setup = [
      ...tables.flatMap(table => [
        'GRANT SELECT, INSERT ON public.' + table + ' TO ' + role,
        'GRANT USAGE ON SEQUENCE public.' + table + '_id_seq TO ' + role,
        'CREATE POLICY repair_test_read ON public.' + table + ' FOR SELECT TO ' + role + ' USING (true)',
        'CREATE POLICY repair_test_insert ON public.' + table + ' FOR INSERT TO ' + role + ' WITH CHECK (true)',
      ]),
      "GRANT UPDATE(status,priority,detected_at,assignee_id,assigned_by,assigned_at,started_at,paused_at,review_date,cancelled_at,cancelled_by,cancel_reason,technical_activity_declared,lock_version,updated_at) ON public.repairs TO " + role,
      "CREATE POLICY repair_test_update ON public.repairs FOR UPDATE TO " + role + " USING (status IN ('WAITING','IN_PROGRESS','PAUSED')) WITH CHECK (true)",
      "GRANT UPDATE(description,detected_at,excluded_at,excluded_by,exclude_reason,duplicate_of_id) ON public.repair_observations TO " + role,
      "CREATE POLICY repair_test_update ON public.repair_observations FOR UPDATE TO " + role + " USING (excluded_at IS NULL) WITH CHECK (true)",
    ];
    const runtime = f.connect(), owner = f.owner;
    await assert.rejects(runtime.$queryRaw`SELECT id FROM public.repairs`, error => error.meta?.code === '42501');
    f.psql('BEGIN;\n' + setup.join(';\n') + ';\nCOMMIT;');

    let seq = 0;
    const locA = await owner.location.create({ data: { locationCode: 'REPAIR-A', locationName: 'A', locationType: 'WAREHOUSE' } });
    const locB = await owner.location.create({ data: { locationCode: 'REPAIR-B', locationName: 'B', locationType: 'WAREHOUSE' } });
    async function user(roleCode, scope = 'LOCATION', locationId = locA.id) {
      const authUserId = randomUUID();
      const label = 'repair-user-' + (++seq);
      await owner.$executeRaw`INSERT INTO auth.users(id) VALUES(${authUserId}::uuid)`;
      const internal = await owner.user.create({ data: { authUserId, username: label, email: label + '@example.invalid', fullName: label } });
      if (roleCode !== 'ADMIN') {
        const grants = Object.keys(contract.roles[roleCode].allowedPermissions)
          .filter(key => (key.startsWith('repair.') || key === 'asset.read') && contract.roles[roleCode].allowedPermissions[key].includes(scope))
          .map(permission => ({ permission, scope, ...(scope === 'LOCATION' ? { locationId: String(locationId) } : {}) }));
        await owner.$transaction(tx => provision(tx, { userId: String(internal.id), authUserId, roleCode, roleName: roleCode, grants }));
      } else {
        const role = await owner.role.upsert({ where: { roleCode }, create: { roleCode, roleName: roleCode }, update: {} });
        await owner.userRole.create({ data: { userId: internal.id, roleId: role.id } });
      }
      return { ...internal, actor: { id: internal.id, subject: authUserId } };
    }

    const tech = await user('NVKT'), otherTech = await user('NVKT'), manager = await user('NVQLTS');
    const outside = await user('NVKT', 'LOCATION', locB.id), npt = await user('NPT', 'SELF'), admin = await user('ADMIN');
    const base = await owner.asset.findUniqueOrThrow({ where: { id: f.f.assets[0] } });
    const asset = extra => owner.asset.create({ data: {
      assetCode: 'REPAIR-ASSET-' + (++seq), assetName: 'Thiết bị sửa chữa mẫu', modelId: base.modelId,
      locationId: locA.id, createdBy: tech.id, ...extra,
    } });
    return { ...f, runtime, tech, otherTech, manager, outside, admin, npt, locA, locB, asset, user, service: new RepairService(runtime),
      runtimeUrl: f.upgrade.url.href.replace('maintenance_local_admin@', 'ips_app_runtime_v1@') };
  } catch (error) {
    await f.close();
    throw error;
  }
}
