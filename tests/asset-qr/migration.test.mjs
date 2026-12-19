import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { stageSprint4Baseline, stageQrBaseline } from '../movement/sprint4-baseline.mjs';
import { isolatedQrUrls } from './fixture.mjs';
import { loadQrMigrationPlan, inspectQrHistory } from '../../prisma/qr-deployment-safety.mjs';
import { deployQr } from '../../prisma/migrate-qr.mjs';
import { readQrCatalog, fingerprintQrCatalog } from '../../prisma/qr-catalog.mjs';

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL('../../', import.meta.url));
test('QR Migration #9 upgrades the exact #8 baseline, preserves data, enforces security, and reruns safely', {
  skip: !process.env.SPRINT5_TEST_DATABASE_URL && 'Requires explicit isolated PostgreSQL configuration',
}, async t => {
  const urls = isolatedQrUrls();
  const database = `ips_qr_migration_${Date.now()}`;
  assert.match(database, /^ips_qr_migration_\d+$/);
  const adminUrl = new URL(urls.admin); adminUrl.pathname = '/postgres';
  const cluster = new PrismaClient({ datasourceUrl: adminUrl.toString() });
  const targetUrl = new URL(urls.admin); targetUrl.pathname = `/${database}`;
  const db = new PrismaClient({ datasourceUrl: targetUrl.toString() });
  const staged = stageSprint4Baseline(root);
  const qrStaged = stageQrBaseline(root);
  const migrate = schema => spawnSync(process.execPath, [require.resolve('prisma/build/index.js'), 'migrate', 'deploy', '--schema', schema], {
    cwd: root, env: { ...process.env, DATABASE_URL: targetUrl.toString(), DIRECT_URL: targetUrl.toString() }, encoding: 'utf8',
  });
  try {
    await cluster.$executeRawUnsafe(`CREATE DATABASE ${database}`);
    for (const role of ['anon', 'authenticated']) {
      const rows = await cluster.$queryRaw`SELECT rolname FROM pg_roles WHERE rolname = ${role}`;
      if (!rows.length) await cluster.$executeRawUnsafe(`CREATE ROLE ${role} NOLOGIN`);
    }
    await db.$executeRawUnsafe('CREATE SCHEMA auth'); await db.$executeRawUnsafe('CREATE TABLE auth.users(id UUID PRIMARY KEY)');
    const baseline = migrate(join(staged, 'prisma/schema.prisma')); assert.equal(baseline.status, 0, baseline.stdout + baseline.stderr);
    const user = await db.user.create({ data: { username: 'qr-migration', email: 'qr-migration@example.test', fullName: 'Migration fixture' } });
    const category = await db.assetCategory.create({ data: { categoryCode: 'QRM', categoryName: 'Migration' } });
    const model = await db.assetModel.create({ data: { categoryId: category.id, modelName: 'Migration' } });
    await db.asset.create({ data: { assetCode: 'QRM', assetName: 'Existing', modelId: model.id, createdBy: user.id } });
    const before = await db.$queryRaw`SELECT to_jsonb(a) AS row FROM public.assets a ORDER BY id`;
    const plan = loadQrMigrationPlan(qrStaged);
    await t.test('legacy QR runner stops safely on Notification source before any migration spawn', async () => {
      let spawned = false;
      await assert.rejects(deployQr({ env: { DB_MIGRATION_TARGET: 'development', DB_MIGRATION_ALLOWED_HOST: targetUrl.hostname,
        DB_MIGRATION_ALLOWED_PORT: targetUrl.port, DB_MIGRATION_ALLOWED_DB_NAME: database, DB_MIGRATION_ALLOWED_DB_USER: 'qr_admin',
        DIRECT_URL: targetUrl.toString() }, args: [], spawn: () => { spawned = true; }, log: () => {} }), { code: 'QR_STAGE_UNSUPPORTED' });
      assert.equal(spawned, false);
      assert.deepEqual((await inspectQrHistory(db, plan)).pending, ['20261216000000_add_asset_qr_codes']);
    });
    await t.test('SQL guard rejects incomplete #8 and atomically leaves no QR table', async () => {
      const migration = readFileSync(join(root, 'prisma/migrations/20261216000000_add_asset_qr_codes/migration.sql'), 'utf8');
      // Same transaction gets rolled back, including the temporary test history edit.
      await assert.rejects(db.$transaction(async tx => {
        await tx.$executeRaw`UPDATE public._prisma_migrations SET rolled_back_at = now()
          WHERE migration_name = '20261212000000_extend_movement_audit_and_location_scope'`;
        const guard = migration.slice(migration.indexOf('DO $$ BEGIN'), migration.indexOf('CREATE TABLE')).trim();
        await tx.$executeRawUnsafe(guard);
      }), error => error.code === 'P2010' && error.meta?.code === 'P0001');
      const [row] = await db.$queryRaw`SELECT to_regclass('public.asset_qr_codes')::text AS name`;
      assert.equal(row.name, null);
    });
    await t.test('all nine migrations deploy; assets unchanged; QR backfill remains separate', async () => {
      const result = migrate(join(qrStaged, 'prisma/schema.prisma')); assert.equal(result.status, 0, result.stdout + result.stderr);
      assert.deepEqual(await db.$queryRaw`SELECT to_jsonb(a) AS row FROM public.assets a ORDER BY id`, before);
      assert.equal(await db.assetQrCode.count(), 0);
      assert.deepEqual(await inspectQrHistory(db, plan, true), { pending: [] });
    });
    await t.test('catalog has identity PK, unique/FK/CHECK, RLS, immutable trigger and invoker function', async () => {
      const [table] = await db.$queryRaw`SELECT c.relrowsecurity AS rls, a.attidentity::text AS identity
        FROM pg_class c JOIN pg_attribute a ON a.attrelid=c.oid AND a.attname='id'
        WHERE c.oid='public.asset_qr_codes'::regclass`;
      assert.deepEqual(table, { rls: true, identity: 'd' });
      const constraints = await db.$queryRaw`SELECT contype::text AS type FROM pg_constraint WHERE conrelid='public.asset_qr_codes'::regclass`;
      for (const type of ['p', 'u', 'f', 'c']) assert.ok(constraints.some(c => c.type === type));
      const [fn] = await db.$queryRaw`SELECT prosecdef AS definer FROM pg_proc WHERE oid='public.insert_asset_qr_code(bigint,uuid)'::regprocedure`;
      assert.equal(fn.definer, false);
      const trigger = await db.$queryRaw`SELECT tgname FROM pg_trigger WHERE tgrelid='public.asset_qr_codes'::regclass AND NOT tgisinternal`;
      assert.ok(trigger.some(t => t.tgname === 'asset_qr_codes_immutable'));
    });
    await t.test('PUBLIC, anon and authenticated cannot read/write QR or invoke the insert helper', async () => {
      for (const role of ['anon', 'authenticated']) {
        const [permissions] = await db.$queryRaw`SELECT has_table_privilege(${role}, 'public.asset_qr_codes', 'SELECT') AS reads,
          has_table_privilege(${role}, 'public.asset_qr_codes', 'INSERT') AS inserts,
          has_function_privilege(${role}, 'public.insert_asset_qr_code(bigint,uuid)', 'EXECUTE') AS executes`;
        assert.deepEqual(permissions, { reads: false, inserts: false, executes: false });
      }
    });
    await t.test('rerun has no pending migrations and checksum drift is rejected', async () => {
      const rerun = migrate(join(qrStaged, 'prisma/schema.prisma')); assert.equal(rerun.status, 0); assert.match(rerun.stdout, /No pending migrations/);
      await assert.rejects(inspectQrHistory(db, { ...plan, checksums: { ...plan.checksums, [plan.names[8]]: 'changed' } }), { code: 'HISTORY_CONFLICT' });
    });
    await t.test('preflight rejects catalog drift while history/checksums remain unchanged', async () => {
      for (const ddl of [
        'ALTER TABLE public.asset_qr_codes DISABLE ROW LEVEL SECURITY',
        'ALTER TABLE public.asset_qr_codes DROP CONSTRAINT asset_qr_codes_token_key',
        'ALTER TABLE public.asset_qr_codes DISABLE TRIGGER asset_qr_codes_immutable',
        'ALTER FUNCTION public.insert_asset_qr_code(BIGINT,UUID) SECURITY DEFINER',
        'ALTER TABLE public.assets ALTER COLUMN asset_name DROP NOT NULL',
      ]) {
        // Each mutation is deliberately rolled back after verifying rejection.
        await assert.rejects(db.$transaction(async tx => {
          await tx.$executeRawUnsafe(ddl);
          await assert.rejects(inspectQrHistory(tx, plan, true), { code: 'CATALOG_DRIFT' });
          throw new Error('ROLLBACK_TEST_DRIFT');
        }), /ROLLBACK_TEST_DRIFT/);
      }
      await inspectQrHistory(db, plan, true);
    });
    await t.test('fresh 1-9 deployment matches the upgraded catalog exactly', async () => {
      const freshName = `${database}_fresh`; assert.match(freshName, /^ips_qr_migration_\d+_fresh$/);
      const freshUrl = new URL(targetUrl); freshUrl.pathname = `/${freshName}`;
      const fresh = new PrismaClient({ datasourceUrl: freshUrl.toString() });
      await cluster.$executeRawUnsafe(`CREATE DATABASE ${freshName}`);
      try {
        await fresh.$executeRawUnsafe('CREATE SCHEMA auth'); await fresh.$executeRawUnsafe('CREATE TABLE auth.users(id UUID PRIMARY KEY)');
        const result = spawnSync(process.execPath, [require.resolve('prisma/build/index.js'), 'migrate', 'deploy', '--schema', join(qrStaged, 'prisma/schema.prisma')], {
          cwd: root, env: { ...process.env, DATABASE_URL: freshUrl.toString(), DIRECT_URL: freshUrl.toString() }, encoding: 'utf8',
        });
        assert.equal(result.status, 0, result.stdout + result.stderr);
        assert.deepEqual(fingerprintQrCatalog(await readQrCatalog(fresh)), fingerprintQrCatalog(await readQrCatalog(db)));
        await inspectQrHistory(fresh, plan, true);
      } finally {
        await fresh.$disconnect();
        await cluster.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${freshName} WITH (FORCE)`);
      }
    });
  } finally {
    await db.$disconnect();
    // This test created the fixed-prefix local database above; no shared target.
    assert.equal(targetUrl.hostname, new URL(urls.admin).hostname); assert.match(database, /^ips_qr_migration_\d+$/);
    await cluster.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
    await cluster.$disconnect();
  }
});
