// Test-only owned resources. Root/generated historical Prisma client is untouched.
import '../allocation/register.mjs';
import { Prisma, PrismaClient } from '@prisma/client';
import { createRequire } from 'node:module';
import { mkdtempSync, cpSync, readFileSync, writeFileSync, realpathSync, existsSync, rmSync, symlinkSync, unlinkSync } from 'node:fs';
import { join, resolve, dirname, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { startCluster, database, migrate, seed, psql, snapshot } from './fixture.mjs';
import { stageSource } from '../notifications/helpers.mjs';
import { renderQrRuntimeProfile } from '../../scripts/prepare-qr-runtime-profile.mjs';
import { notificationProfileExpectations } from '../../prisma/notification-deployment-safety.mjs';
import { renderMaintenanceRuntimeProfile } from '../../scripts/prepare-maintenance-runtime-profile.mjs';
import { loadMaintenanceMigrationPlan, inspectMaintenanceHistory, verifyHistoricalRuntime } from '../../prisma/maintenance-deployment-safety.mjs';
import { RESUME_MIGRATION } from '../../prisma/maintenance-resume-deployment-safety.mjs';

export const root = realpathSync('.'), evidence = join(root, 'docs/reports/evidence/MAINTENANCE-STEP-05.3');
export const require = createRequire(import.meta.url);
export const stringify = x => JSON.stringify(x, (_, v) => typeof v === 'bigint' ? String(v) : v);
export const hash = x => createHash('sha256').update(typeof x === 'string' ? x : stringify(x)).digest('hex');
export const cleanEnv = () => ({ ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(?:PG|DATABASE_URL$|DIRECT_URL$|MAINTENANCE_|SUPABASE_|ASSET_QR_)/i.test(k))), CHECKPOINT_DISABLE:'1', PRISMA_HIDE_UPDATE_MESSAGE:'1' });
export function restoreStage11Schema(text) {
  return text.replace(/  resumeOperationsInitiated[^\r\n]*\r?\n/, '').replace(/  resumeOperationsCancelled[^\r\n]*\r?\n/, '')
    .replace(/  resumeOperations MaintenanceResumeOperation\[\]\r?\n/g, '')
    .replace(/  @@unique\(\[id, planId\], map: "maintenance_pauses_id_plan_key"\)\r?\n/, '')
    .replace(/\/\/ STEP05\.3 foundation only[^\r\n]*\r?\nmodel MaintenanceResumeOperation \{[\s\S]*?\r?\n\}\r?\n\r?\n/, '');
}
export function ownTemporary(prefix) { return mkdtempSync(join(root, 'archive', prefix)); }
export function removeOwned(directory, prefix, archive = join(root, 'archive')) {
  if (dirname(resolve(directory)) !== resolve(archive) || !basename(directory).startsWith(prefix)) throw Error('Unowned cleanup target');
  rmSync(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
}
export function stage11Source() {
  const directory = ownTemporary('maintenance-step053-stage11-');
  cpSync(join(root, 'prisma'), join(directory, 'prisma'), { recursive: true });
  const extra = join(directory, 'prisma/migrations', RESUME_MIGRATION);
  // Exact task-owned copied child, not a user file or workspace migration.
  if (dirname(extra) !== join(directory, 'prisma/migrations')) throw Error('Unsafe copied migration path');
  rmSync(extra, { recursive: true });
  const schema = restoreStage11Schema(readFileSync(join(root, 'prisma/schema.prisma'), 'utf8'));
  const b = JSON.parse(readFileSync(join(evidence, 'preservation-before.json'), 'utf8'));
  if (hash(schema) !== b.files.find(x => x.path === 'prisma/schema.prisma').sha256) throw Error('Stage11 schema is not exact approved bytes');
  writeFileSync(join(directory, 'prisma/schema.prisma'), schema);
  return { directory, close() { removeOwned(directory, 'maintenance-step053-stage11-'); } };
}
export function generateClient() {
  const directory = ownTemporary('maintenance-step053-prisma-'), link = join(directory, 'node_modules');
  symlinkSync(join(root, 'node_modules'), link, 'junction');
  const schema = readFileSync(join(root, 'prisma/schema.prisma'), 'utf8').replace('provider = "prisma-client-js"', 'provider = "prisma-client-js"\n  output = "./client"');
  writeFileSync(join(directory, 'schema.prisma'), schema); writeFileSync(join(directory, 'package.json'), '{"private":true}\n');
  const commands = [], env = { ...cleanEnv(), DATABASE_URL: 'postgresql://unused@127.0.0.1:1/unused' };
  try {
    for (const mode of ['validate', 'generate']) {
      const args = [require.resolve('prisma/build/index.js'), mode, '--schema', join(directory, 'schema.prisma')];
      const r = spawnSync(process.execPath, args, { cwd: directory, env, encoding: 'utf8', windowsHide: true, timeout: 90000 });
      commands.push({ command: 'node prisma/build/index.js ' + mode + ' --schema <owned-schema>', exit: r.status, stdout: r.stdout, stderr: r.stderr });
      if (r.status !== 0) throw Error('Native Prisma ' + mode + ' failed');
    }
    writeFileSync(join(evidence, 'prisma-checks.json'), stringify({ commands, isolatedOutput: true, historicalGeneratedClientOverwritten: false }) + '\n');
    const generated = require(join(directory, 'client'));
    // Windows keeps the loaded native engine DLL mapped until process exit.
    // The parent test controller removes this exact owned directory afterwards.
    return { ...generated, directory, close() { unlinkSync(link); return directory; } };
  } catch (error) {
    writeFileSync(join(evidence, 'prisma-checks.json'), stringify({ commands, failed: true }) + '\n');
    unlinkSync(link); removeOwned(directory, 'maintenance-step053-prisma-'); throw error;
  }
}
export function migrate12(target) {
  const directory = mkdtempSync(join(tmpdir(), 'ips-resume-migrate-'));
  try {
    cpSync(join(root, 'prisma/migrations'), join(directory, 'migrations'), { recursive: true });
    cpSync(join(root, 'prisma/schema.prisma'), join(directory, 'schema.prisma'));
    writeFileSync(join(directory, 'package.json'), '{"private":true}\n');
    const args = [require.resolve('prisma/build/index.js'), 'migrate', 'deploy', '--schema', join(directory, 'schema.prisma')];
    const r = spawnSync(process.execPath, args, { cwd: directory, env: { ...cleanEnv(), DATABASE_URL: target.url.toString() }, encoding: 'utf8', windowsHide: true, timeout: 90000 });
    if (r.status !== 0) throw Error('Isolated stage12 migration failed: ' + r.stderr);
    return { command: 'node prisma/build/index.js migrate deploy --schema <owned-schema>', exit: r.status, stdout: r.stdout, stderr: r.stderr };
  } finally { removeOwned(directory, 'ips-resume-migrate-', tmpdir()); }
}
export async function foundationFixture() {
  const generated = generateClient(), staged = stage11Source(); let h;
  const clients = [], cleanup = { databasesDropped: [], userProcessesStopped: false };
  async function close() {
    await Promise.allSettled(clients.map(c => c.$disconnect()));
    if (h) {
      const rows = await h.admin.$queryRaw`SELECT datname FROM pg_database WHERE datname LIKE 'ips_maintenance_%'`;
      for (const { datname } of rows) { if (!h.databases.has(datname)) throw Error('Unowned test database'); await h.admin.$executeRawUnsafe(`DROP DATABASE "${datname}" WITH (FORCE)`); cleanup.databasesDropped.push(datname); }
      const [active] = await h.admin.$queryRaw`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname LIKE 'ips_maintenance_%'`;
      cleanup.testClientsRemaining = active.n; await h.admin.$disconnect();
      const bin = join(root, 'archive/qr-postgres/pgsql/bin/pg_ctl.exe');
      const r = spawnSync(bin, ['-D', h.directory, '-m', 'fast', '-w', 'stop'], { windowsHide: true, encoding: 'utf8', timeout: 60000 });
      cleanup.stopped = r.status === 0 && spawnSync(bin, ['-D', h.directory, 'status'], { windowsHide: true }).status === 3;
      if (!cleanup.stopped || dirname(h.directory) !== h.base || realpathSync(h.base) !== h.base) throw Error('Owned cluster did not stop');
      removeOwned(h.base, 'maintenance-step02-'); cleanup.clusterFilesRemoved = !existsSync(h.base); cleanup.remainingDatabases = 0;
    }
    staged.close(); cleanup.generatedClientPendingParentCleanup = generated.close();
    cleanup.temporaryArtifactsRemoved = cleanup.generatedClientPendingParentCleanup === null;
    writeFileSync(join(evidence, 'cleanup.json'), stringify(cleanup) + '\n');
  }
  try {
    h = await startCluster();
    async function target(suffix) { const t = await database(h, suffix); clients.push(t.db); return t; }
    const fresh = await target('resume_fresh'), upgrade = await target('resume_upgrade');
    const freshMigration = migrate12(fresh);
    migrate(upgrade, 9);
    const qr = stageSource(9);
    try { const { sql, binding } = renderQrRuntimeProfile({ count: 9, root: qr.directory, adminRole: 'maintenance_local_admin', target: { host: '127.0.0.1', port: '54329', database: upgrade.name, username: 'maintenance_local_admin' } });
      psql(h, upgrade.name, `SET ips.qr_profile_target='${binding}';\n` + sql);
    } finally { qr.close(); }
    migrate(upgrade, 10); const { spec } = notificationProfileExpectations();
    psql(h, upgrade.name, `BEGIN; ALTER TABLE public.notifications OWNER TO ${spec.owner}; GRANT SELECT,INSERT ON public.notifications TO ${spec.runtime}; GRANT UPDATE(read_at) ON public.notifications TO ${spec.runtime}; GRANT USAGE ON SEQUENCE public.notifications_id_seq TO ${spec.runtime};
      ${spec.policies.map(p => `CREATE POLICY ${p.name} ON public.notifications FOR ${p.command} TO ${spec.runtime}${p.using === null ? '' : ` USING (${p.using})`}${p.withCheck === null ? '' : ` WITH CHECK (${p.withCheck})`};`).join('\n')} COMMIT;`);
    await verifyHistoricalRuntime(upgrade.db);
    for (const r of ['ips_app_runtime_v1', 'anon', 'authenticated', 'service_role', 'ips_qr_backfill_v1', 'ips_security_provisioner_v1']) await h.admin.$executeRawUnsafe(`ALTER ROLE ${r} LOGIN`);
    migrate(upgrade, 11);
    psql(h, upgrade.name, renderMaintenanceRuntimeProfile({ database: upgrade.name, port: 54329, dataDirectory: h.directory, adminRole: 'maintenance_local_admin', root: staged.directory }));
    const oldPlan = loadMaintenanceMigrationPlan(staged.directory), oldProfile = await inspectMaintenanceHistory(upgrade.db, oldPlan, { runtimeProfile: true });
    const f = await seed(upgrade.db);
    function connect(target, role = 'ips_app_runtime_v1', native = false) { const url = new URL(target.url); url.username = role; url.searchParams.set('connection_limit', '1');
      // SQL helpers import the installed Prisma.sql constructor. Keep that
      // constructor paired with its client; use the isolated client for ORM mapping.
      const Client = native ? generated.PrismaClient : PrismaClient;
      const c = new Client({ datasourceUrl: url.toString(), log: [] }); clients.push(c); return c; }
    const owner = connect(upgrade, 'maintenance_local_admin'), runtime = connect(upgrade), freshOwner = connect(fresh, 'maintenance_local_admin');
    const [server] = await h.admin.$queryRaw`SELECT system_identifier::text AS id FROM pg_control_system()`;
    const marker = { database: upgrade.name, directory: h.directory, port: 54329, systemIdentifier: server.id };
    writeFileSync(join(h.directory, 'resume-review-owned.json'), stringify(marker));
    const url = new URL(upgrade.url); url.username = 'ips_app_runtime_v1';
    const env = { MAINTENANCE_RESUME_REVIEW_DATABASE_URL: upgrade.url.toString(), MAINTENANCE_RESUME_REVIEW_RUNTIME_URL: url.toString(), MAINTENANCE_RESUME_REVIEW_DATA_DIR: h.directory };
    return { h, fresh, upgrade, owner, runtime, freshOwner, ormOwner:connect(upgrade,'maintenance_local_admin',true), ormRuntime:connect(upgrade,'ips_app_runtime_v1',true), connect, oldPlan, oldProfile, f, generated, freshMigration, env, close, target, psql: sql => psql(h, upgrade.name, sql), snapshot };
  } catch (error) { await close(); throw error; }
}
export async function insert(db, values) {
  return (await db.$queryRaw(Prisma.sql`INSERT INTO public.maintenance_resume_operations (${Prisma.join(Object.keys(values).map(k => Prisma.raw(k)))})
    VALUES (${Prisma.join(Object.entries(values).map(([k, v]) => ['verification_cursor','context_certificate'].includes(k) && v !== null ? Prisma.sql`${v}::jsonb` : v))}) RETURNING *`))[0];
}
