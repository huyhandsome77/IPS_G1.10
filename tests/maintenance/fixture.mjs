// Disposable local cluster owned by this suite. No .env or dev database fallback.
import { PrismaClient, Prisma } from '@prisma/client';
import { mkdtempSync, realpathSync, readFileSync, writeFileSync, cpSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { stageSource } from '../notifications/helpers.mjs';
import { MAINTENANCE_MIGRATION } from '../../prisma/maintenance-deployment-safety.mjs';

const require = createRequire(import.meta.url);
export const root = realpathSync('.');
export const evidence = join(root, 'docs/reports/evidence/MAINTENANCE-STEP-02');
const bin = join(root, 'archive/qr-postgres/pgsql/bin');

export function psql(h, database, sql, role = 'maintenance_local_admin') {
  if (!h.databases.has(database) || realpathSync(h.directory) !== h.directory) throw Error('Unowned local SQL target');
  const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.toUpperCase().startsWith('PG')));
  const r = spawnSync(join(bin, 'psql.exe'), ['-X', '-w', '-q', '-v', 'ON_ERROR_STOP=1'], {
    input: sql, windowsHide: true, encoding: 'utf8', timeout: 90000,
    env: { ...cleanEnv, PGHOST: '127.0.0.1', PGPORT: '54329', PGDATABASE: database, PGUSER: role }
  });
  if (r.status !== 0) throw Error('Isolated SQL failed: ' + r.stderr);
  return r.stdout;
}

export async function startCluster() {
  if (!existsSync(join(bin, 'pg_ctl.exe'))) throw Error('Existing reviewed PostgreSQL binaries required.');
  await new Promise((ok, bad) => {
    const server = createServer(); server.once('error', () => bad(Error('Dedicated test port 54329 is occupied; no process was stopped.')));
    server.listen(54329, '127.0.0.1', () => server.close(ok));
  });
  const base = mkdtempSync(join(root, 'archive/maintenance-step02-')), directory = join(base, 'data');
  const cmd = (exe, args) => {
    // A detached PostgreSQL child must not inherit a capture pipe on Windows.
    const r = spawnSync(join(bin, exe + '.exe'), args, { encoding: 'utf8', windowsHide: true, timeout: 60000,
      ...(exe === 'pg_ctl' && args.includes('start') ? { stdio: 'ignore' } : {}) });
    if (r.status !== 0) throw Error('Isolated PostgreSQL ' + exe + ' failed: ' + (r.stderr ?? ''));
    return r.stdout;
  };
  cmd('initdb', ['-D', directory, '-U', 'maintenance_local_admin', '-A', 'trust', '--no-locale', '-E', 'UTF8']);
  writeFileSync(join(directory, 'postgresql.auto.conf'), "listen_addresses='127.0.0.1'\nport=54329\nmax_connections=35\ntimezone='UTC'\n");
  cmd('pg_ctl', ['-D', directory, '-l', join(base, 'postgres.log'), '-w', 'start']);
  const url = new URL('postgresql://maintenance_local_admin@127.0.0.1:54329/postgres');
  const admin = new PrismaClient({ datasourceUrl: url.toString(), log: [] });
  const h = { base, directory: realpathSync(directory), url, admin, databases: new Set(),
    async close() {
      const rows = await admin.$queryRaw`SELECT datname FROM pg_database WHERE datname LIKE 'ips_maintenance_%' ORDER BY datname`;
      for (const { datname } of rows) {
        if (!this.databases.has(datname)) throw Error('Unowned database found; cleanup stopped for review.');
        await admin.$executeRawUnsafe(`DROP DATABASE "${datname}" WITH (FORCE)`);
      }
      const clients = await admin.$queryRaw`SELECT count(*)::int AS count FROM pg_stat_activity WHERE datname LIKE 'ips_maintenance_%'`;
      await admin.$disconnect();
      cmd('pg_ctl', ['-D', directory, '-m', 'fast', '-w', 'stop']);
      const status = spawnSync(join(bin, 'pg_ctl.exe'), ['-D', directory, 'status'], { windowsHide: true });
      writeFileSync(join(evidence, 'cleanup.json'), JSON.stringify({ stopped: status.status === 3,
        testClientsRemaining: clients[0].count, disposableDatabasesRemaining: 0,
        databasesDropped: rows.map(r => r.datname), archivedStoppedCluster: base,
        userProcessesStopped: false }, null, 2) + '\n');
    }
  };
  for (const role of ['anon', 'authenticated', 'service_role']) await admin.$executeRawUnsafe(`CREATE ROLE ${role} NOLOGIN`);
  return h;
}

export async function database(h, suffix) {
  if (!/^[a-z0-9_]+$/.test(suffix)) throw Error('Invalid isolated suffix');
  const name = 'ips_maintenance_' + suffix;
  await h.admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`); h.databases.add(name);
  const url = new URL(h.url); url.pathname = '/' + name;
  const db = new PrismaClient({ datasourceUrl: url.toString(), log: [] });
  await db.$executeRawUnsafe('CREATE SCHEMA auth');
  await db.$executeRawUnsafe('CREATE TABLE auth.users(id UUID PRIMARY KEY)');
  return { name, url, db, role(role) { const u = new URL(url); u.username = role;
    return new PrismaClient({ datasourceUrl: u.toString(), log: [] }); } };
}

export function migrate(target, count) {
  const staged = stageSource(Math.min(count, 10));
  try {
    if (count === 11) cpSync(join(root, 'prisma/migrations', MAINTENANCE_MIGRATION),
      join(staged.directory, 'prisma/migrations', MAINTENANCE_MIGRATION), { recursive: true });
    const r = spawnSync(process.execPath, [require.resolve('prisma/build/index.js'), 'migrate', 'deploy', '--schema', join(staged.directory, 'prisma/schema.prisma')], {
      cwd: tmpdir(), encoding: 'utf8', timeout: 90000, windowsHide: true,
      env: { ...process.env, DATABASE_URL: target.url.toString(), DIRECT_URL: target.url.toString() }
    });
    if (r.status !== 0) throw Error('Isolated migration failed: ' + r.stderr);
    return r.stdout;
  } finally { staged.close(); }
}

export async function snapshot(db, tables) {
  const result = {};
  for (const table of tables) {
    const rows = await db.$queryRaw(Prisma.sql`SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY id),'[]'::jsonb)::text AS data FROM public.${Prisma.raw(table)} t`);
    const sequence = await db.$queryRaw(Prisma.sql`SELECT last_value::text,is_called FROM public.${Prisma.raw(table + '_id_seq')}`);
    result[table] = { rows: rows[0].data, sequence };
  }
  return result;
}

export async function seed(db) {
  const [user] = await db.$queryRaw`INSERT INTO public.users(full_name,email,username)
    VALUES('Maintenance fixture','maintenance@example.invalid','maintenance-fixture') RETURNING id`;
  const [category] = await db.$queryRaw`INSERT INTO public.asset_categories(category_code,category_name)
    VALUES('MAINT','Maintenance fixture') RETURNING id`;
  const model = await db.assetModel.create({ data: { categoryId: category.id, modelName: 'Maintenance fixture' } });
  const assets = [];
  for (let i = 0; i < 5; i++) {
    const asset = await db.asset.create({ data: { assetCode: `MAINT-${i}`, assetName: 'Maintenance fixture', modelId: model.id, createdBy: user.id } });
    assets.push(asset.id);
  }
  return { user: user.id, assets };
}

export const nativeStates = {};
export const state = code => e => {
  const actual = String(e.meta?.code);
  nativeStates[actual] = (nativeStates[actual] ?? 0) + 1;
  return e.code === 'P2010' && actual === code;
};
export function manifestWrite(value) { writeFileSync(join(root, 'prisma/maintenance-catalog-manifest-v1.json'), JSON.stringify(value, null, 2) + '\n'); }
export function readManifest() { return JSON.parse(readFileSync(join(root, 'prisma/maintenance-catalog-manifest-v1.json'), 'utf8')); }
