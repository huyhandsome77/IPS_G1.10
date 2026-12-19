import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, cpSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { PrismaClient } from '@prisma/client';
import { stageSprint4Baseline } from './sprint4-baseline.mjs';
import {
  DeploymentSafetyError,
  MOVEMENT_EXTENSION_MIGRATION,
  SPRINT4_BASELINE_MIGRATIONS,
  SPRINT4_MIGRATIONS,
  SPRINT4_EXTENSION_SQL,
  SQL,
  loadSprint4MigrationPlan,
  assertSprint4PlanUnchanged,
  inspectReadOnlySprint4Extension,
  readOnlySprint4ExtensionPreflight,
  resolveDeploymentTarget,
} from '../../prisma/deployment-safety.mjs';

const require = createRequire(import.meta.url);
const projectRoot = fileURLToPath(new URL('../../', import.meta.url));
const root = stageSprint4Baseline(projectRoot);
const url = process.env.SPRINT4_EXT_TEST_DATABASE_URL || process.env.SPRINT4_TEST_DATABASE_URL;
const runtimeUrl = process.env.SPRINT4_EXT_RUNTIME_DATABASE_URL || process.env.SPRINT4_RUNTIME_DATABASE_URL;
const configured = Boolean(url && runtimeUrl && process.env.SPRINT4_ALLOW_DB_WRITES === 'isolated-local-test');

function sha256File(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

function approvedDevEnv(database = 'ips_sprint3_test', port = '54324', host = '127.0.0.1', user = 'ips_migrator') {
  return {
    DB_MIGRATION_TARGET: 'development',
    DB_MIGRATION_ALLOWED_HOST: host,
    DB_MIGRATION_ALLOWED_PORT: port,
    DB_MIGRATION_ALLOWED_DB_NAME: database,
    DB_MIGRATION_ALLOWED_DB_USER: user,
    DIRECT_URL: `postgresql://${user}:test-only@${host}:${port}/${database}?schema=public`,
  };
}

// ============================================================================
// PART A: Offline Deployment Safety Tests for 8-Migration Sprint 4 Chain
// ============================================================================

test('Sprint 4 deployment safety: recognizes exact 8-migration chain and detects edits or drift', () => {
  const plan = loadSprint4MigrationPlan(root);
  assert.deepEqual(plan.names, [...SPRINT4_MIGRATIONS]);
  assert.equal(plan.names.length, 8);
  assert.doesNotThrow(() => assertSprint4PlanUnchanged(plan));

  // Verify tampered historical migration or extra directory is caught immediately.
  const copyDir = mkdtempSync(join(tmpdir(), 'ips-s4-plan-'));
  try {
    mkdirSync(join(copyDir, 'prisma', 'migrations'), { recursive: true });
    for (const file of ['package.json', 'package-lock.json', 'prisma/schema.prisma', 'prisma/migrations/migration_lock.toml']) {
      cpSync(join(root, file), join(copyDir, file));
    }
    for (const name of SPRINT4_MIGRATIONS) {
      cpSync(join(root, 'prisma/migrations', name), join(copyDir, 'prisma/migrations', name), { recursive: true });
    }
    const copiedPlan = loadSprint4MigrationPlan(copyDir);
    const mig7 = join(copyDir, 'prisma/migrations', SPRINT4_BASELINE_MIGRATIONS[6], 'migration.sql');
    writeFileSync(mig7, `${readFileSync(mig7, 'utf8')}\n-- tampered\n`);
    assert.throws(() => assertSprint4PlanUnchanged(copiedPlan), (e) => e instanceof DeploymentSafetyError && e.code === 'LOCAL_FILES_CHANGED');

    mkdirSync(join(copyDir, 'prisma/migrations/20261299000000_unreviewed'));
    assert.throws(() => loadSprint4MigrationPlan(copyDir), (e) => e instanceof DeploymentSafetyError && e.code === 'LOCAL_CHAIN_MISMATCH');
  } finally {
    assert.equal(dirname(resolve(copyDir)), resolve(tmpdir()));
    assert.ok(basename(copyDir).startsWith('ips-s4-plan-'));
    rmSync(copyDir, { recursive: true, force: true });
  }
});

test('Sprint 4 deployment safety: read-only preflight validates 7->8 pending, 8/8 applied, and rejects all unsafe states', async () => {
  const plan = loadSprint4MigrationPlan(root);
  const target = resolveDeploymentTarget(approvedDevEnv());
  const allTables = [
    '_prisma_migrations', 'users', 'departments', 'locations', 'assets',
    'asset_histories', 'asset_transactions', 'asset_transaction_items',
    'roles', 'permissions', 'user_roles', 'role_permissions', 'permission_scope_grants',
  ];
  const rbacTables = new Set(['roles', 'permissions', 'user_roles', 'role_permissions', 'permission_scope_grants']);

  const makeFixture = (appliedCount = 7) => ({
    identity: [{ database_name: target.database, read_only: 'on' }],
    version: [{ server_version_num: 170004 }],
    history: SPRINT4_MIGRATIONS.slice(0, appliedCount).map((migration_name) => ({
      migration_name, checksum: plan.checksums[migration_name], finished: true, rolled_back: false,
    })),
    relations: allTables.map((name) => ({
      name, kind: 'r', persistence: 'p', rls: rbacTables.has(name),
      force_rls: false, partitioned: false, can_alter: true,
    })),
    conflicts: [],
    invalidLocations: [{ invalid_location_type_count: 0, self_parent_count: 0 }],
    invalidGrants: [{ invalid_scope_type_count: 0, invalid_department_shape_count: 0 }],
    historicalCompatibility: [{ invalid_history_event_count: 0, invalid_condition_after_count: 0, invalid_transaction_state_count: 0 }],
    permissions: [{ public_usage: true, public_create: true, history_select: true, history_insert: true, history_update: true }],
  });

  const mockDb = (rows) => {
    const queries = { identity: SQL.identity, history: SQL.history, ...SPRINT4_EXTENSION_SQL };
    return {
      async query(sql) {
        const key = Object.keys(queries).find((k) => queries[k] === sql);
        assert.ok(key, `Unexpected preflight SQL: ${sql}`);
        return structuredClone(rows[key]);
      },
    };
  };

  // 7-migration baseline -> exactly Migration #8 pending
  const pendingRes = await inspectReadOnlySprint4Extension(mockDb(makeFixture(7)), target, plan);
  assert.deepEqual(pendingRes, { pending: [MOVEMENT_EXTENSION_MIGRATION], applied: 7, total: 8 });

  // 8-migration complete -> 0 pending
  const completeRes = await inspectReadOnlySprint4Extension(mockDb(makeFixture(8)), target, plan);
  assert.deepEqual(completeRes, { pending: [], applied: 8, total: 8 });

  // Fail-closed matrix
  const unsafeCases = [
    ['not read-only', 'CONNECTED_TARGET_MISMATCH', (f) => { f.identity[0].read_only = 'off'; }],
    ['PostgreSQL 14', 'PG15_REQUIRED', (f) => { f.version[0].server_version_num = 140012; }],
    ['failed migration', 'HISTORY_CONFLICT', (f) => { f.history[6].finished = false; }],
    ['checksum drift on Migration #7', 'HISTORY_CHECKSUM_MISMATCH', (f) => { f.history[6].checksum = 'f'.repeat(64); }],
    ['only 6 migrations applied', 'SPRINT4_HISTORY_MISMATCH', (f) => { f.history = f.history.slice(0, 6); }],
    ['RBAC RLS disabled', 'SPRINT4_RELATIONS_MISMATCH', (f) => { f.relations.find((r) => r.name === 'permission_scope_grants').rls = false; }],
    ['existing Migration #8 column conflict', 'SPRINT4_EXTENSION_OBJECTS_EXIST', (f) => { f.conflicts = [{ name: 'locations.department_id' }]; }],
    ['unrecognized location_type', 'SPRINT4_LOCATION_DATA_CONFLICT', (f) => { f.invalidLocations[0].invalid_location_type_count = 1; }],
    ['self-parent location cycle', 'SPRINT4_LOCATION_DATA_CONFLICT', (f) => { f.invalidLocations[0].self_parent_count = 1; }],
    ['invalid grant scope shape', 'SPRINT4_GRANT_DATA_CONFLICT', (f) => { f.invalidGrants[0].invalid_department_shape_count = 1; }],
    ['invalid historical event_type', 'SPRINT4_HISTORICAL_DATA_CONFLICT', (f) => { f.historicalCompatibility[0].invalid_history_event_count = 1; }],
    ['missing history_update privilege', 'PUBLIC_PRIVILEGES_MISSING', (f) => { f.permissions[0].history_update = false; }],
  ];
  for (const [label, expectedCode, mutate] of unsafeCases) {
    const f = makeFixture(7);
    mutate(f);
    await assert.rejects(
      inspectReadOnlySprint4Extension(mockDb(f), target, plan),
      (e) => e instanceof DeploymentSafetyError && e.code === expectedCode,
      `Expected ${expectedCode} for: ${label}`
    );
  }
});

// ============================================================================
// PART B & C: Isolated PostgreSQL 17 Migration #8 Verification
//   - Upgrade 7 -> 8 with rich Sprint 2/3/4 historical data preservation
//   - Fresh 8-migration deployment in a dedicated secondary database
//   - Preflight abort on unrecognized location_type without corrupting data
//   - Non-owner RLS (ips_runtime), all FKs, CHECKs, uniques, indexes, triggers
// ============================================================================

test('Sprint 4 Migration #8: real PostgreSQL 17 fresh 8-chain, 7->8 upgrade, constraints, triggers, RLS, and location scopes', {
  skip: !configured && 'Requires isolated local PostgreSQL 17 with SPRINT4_EXT_TEST_DATABASE_URL + SPRINT4_EXT_RUNTIME_DATABASE_URL + SPRINT4_ALLOW_DB_WRITES=isolated-local-test',
}, async (t) => {
  for (const value of [url, runtimeUrl]) {
    const parsed = new URL(value);
    assert.ok(['postgres:', 'postgresql:'].includes(parsed.protocol));
    assert.equal(parsed.hostname, '127.0.0.1');
    assert.equal(parsed.port, '54324');
    assert.equal(parsed.hash, '');
  }

  const admin = new PrismaClient({ datasourceUrl: url });
  const rt = new PrismaClient({ datasourceUrl: runtimeUrl });
  const stage7 = mkdtempSync(join(tmpdir(), 'ips-s4-ext7-'));
  const plan = loadSprint4MigrationPlan(root);

  const deploy = (schemaPath, targetUrl = url) => {
    const res = spawnSync(process.execPath, [require.resolve('prisma/build/index.js'), 'migrate', 'deploy', '--schema', schemaPath], {
      cwd: projectRoot, env: { ...process.env, DATABASE_URL: targetUrl, DIRECT_URL: targetUrl }, encoding: 'utf8',
    });
    return res;
  };
  const mustDeploy = (schemaPath, targetUrl = url) => {
    const res = deploy(schemaPath, targetUrl);
    assert.equal(res.status, 0, `${res.stdout}\n${res.stderr}`);
  };
  const rawFailure = async (run, pgCode, textMatch) => assert.rejects(run(), (error) => {
    assert.equal(error.meta?.code, pgCode, `Expected SQLSTATE ${pgCode}, got ${error.meta?.code} (${error.message})`);
    if (textMatch) assert.ok(String(error.meta?.message ?? error.message).includes(textMatch), error.message);
    return true;
  });

  const snapshotPre8 = async () => {
    const excluded = {
      locations: `ARRAY['department_id']`,
      permission_scope_grants: `ARRAY['location_id']`,
      asset_transactions: `ARRAY['reconciled_by','reconciled_at','reconcile_note','cancelled_by','cancelled_at','cancel_reason','exception_category']`,
      asset_transaction_items: `ARRAY['inspected_by','inspected_at','inspection_result','inspection_note']`,
    };
    const out = {};
    for (const table of ['departments', 'locations', 'users', 'assets', 'asset_transactions', 'asset_transaction_items', 'asset_histories', 'permission_scope_grants']) {
      const strip = excluded[table] ? ` - ${excluded[table]}` : '';
      out[table] = await admin.$queryRawUnsafe(`SELECT to_jsonb(t)${strip} AS row FROM public.${table} t ORDER BY id`);
    }
    return out;
  };

  try {
    // Ensure EMPTY isolated database before starting 7 -> 8 upgrade test
    const existing = await admin.$queryRaw`SELECT tablename FROM pg_tables WHERE schemaname = 'public'`;
    assert.equal(existing.length, 0, 'Migration #8 upgrade test requires an EMPTY dedicated isolated database');

    // Stage exact 7-migration baseline
    mkdirSync(join(stage7, 'migrations'));
    cpSync(join(root, 'prisma/schema.prisma'), join(stage7, 'schema.prisma'));
    cpSync(join(root, 'prisma/migrations/migration_lock.toml'), join(stage7, 'migrations/migration_lock.toml'));
    for (const name of SPRINT4_BASELINE_MIGRATIONS) {
      cpSync(join(root, 'prisma/migrations', name), join(stage7, 'migrations', name), { recursive: true });
    }
    mustDeploy(join(stage7, 'schema.prisma'));

    // Configure strict non-owner runtime privileges & RLS policies (SELECT + FOR SHARE allowed; UPDATE/DELETE denied!)
    await admin.$executeRawUnsafe('GRANT USAGE ON SCHEMA public TO ips_runtime');
    await admin.$executeRawUnsafe('GRANT USAGE ON SCHEMA auth TO ips_runtime');
    await admin.$executeRawUnsafe(
      'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.users, public.departments, public.locations, public.asset_categories, public.manufacturers, public.asset_models, public.assets, public.asset_spec_definitions, public.asset_specifications, public.asset_histories, public.asset_transactions, public.asset_transaction_items TO ips_runtime'
    );
    await admin.$executeRawUnsafe('GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ips_runtime');
    for (const table of ['roles', 'permissions', 'user_roles', 'role_permissions', 'permission_scope_grants']) {
      await admin.$executeRawUnsafe(`REVOKE ALL ON public.${table} FROM ips_runtime`);
      await admin.$executeRawUnsafe(`GRANT SELECT, UPDATE ON public.${table} TO ips_runtime`);
      await admin.$executeRawUnsafe(`CREATE POLICY ext_test_select ON public.${table} FOR SELECT TO ips_runtime USING (true)`);
      await admin.$executeRawUnsafe(`CREATE POLICY ext_test_lock_only ON public.${table} FOR UPDATE TO ips_runtime USING (true) WITH CHECK (false)`);
    }

    // Seed rich Sprint 2/3/4 historical fixtures on the 7-migration baseline (using raw SQL for tables gaining cols in #8)
    const [deptA] = await admin.$queryRaw`INSERT INTO public.departments (department_code, department_name) VALUES ('EXT-DA', 'Dept A') RETURNING id`;
    const [deptB] = await admin.$queryRaw`INSERT INTO public.departments (department_code, department_name) VALUES ('EXT-DB', 'Dept B') RETURNING id`;
    const [locCampus] = await admin.$queryRaw`INSERT INTO public.locations (location_code, location_name, location_type) VALUES ('EXT-CAMPUS', 'Campus', 'AREA') RETURNING id`;
    const [locWh] = await admin.$queryRaw`INSERT INTO public.locations (parent_id, location_code, location_name, location_type) VALUES (${locCampus.id}, 'EXT-WH', 'Main Warehouse', 'WAREHOUSE') RETURNING id`;
    const [locRoom] = await admin.$queryRaw`INSERT INTO public.locations (parent_id, location_code, location_name, location_type) VALUES (${locCampus.id}, 'EXT-RM1', 'Room 101', 'ROOM') RETURNING id`;
    const [locNullType] = await admin.$queryRaw`INSERT INTO public.locations (location_code, location_name, location_type) VALUES ('EXT-NULL', 'Legacy Unclassified', NULL) RETURNING id`;

    const [uMgr] = await admin.$queryRaw`INSERT INTO public.users (full_name, username, email, department_id) VALUES ('Manager', 'ext-mgr', 'ext-mgr@example.invalid', ${deptA.id}) RETURNING id`;
    const [uRecv] = await admin.$queryRaw`INSERT INTO public.users (full_name, username, email, department_id) VALUES ('Receiver', 'ext-recv', 'ext-recv@example.invalid', ${deptB.id}) RETURNING id`;
    const [uInsp] = await admin.$queryRaw`INSERT INTO public.users (full_name, username, email, department_id) VALUES ('Inspector', 'ext-insp', 'ext-insp@example.invalid', ${deptA.id}) RETURNING id`;

    const [cat] = await admin.$queryRaw`INSERT INTO public.asset_categories (category_code, category_name) VALUES ('EXT-CAT', 'Cat') RETURNING id`;
    const [mod] = await admin.$queryRaw`INSERT INTO public.asset_models (category_id, model_name) VALUES (${cat.id}, 'Model') RETURNING id`;
    const [assetInUse] = await admin.$queryRaw`INSERT INTO public.assets (asset_code, asset_name, model_id, created_by, department_id, location_id, custodian_id, lifecycle_status, condition_status)
      VALUES ('EXT-A1', 'InUse Camera', ${mod.id}, ${uMgr.id}, ${deptA.id}, ${locRoom.id}, ${uMgr.id}, 'IN_USE', 'DEGRADED') RETURNING id`;
    const [assetWh] = await admin.$queryRaw`INSERT INTO public.assets (asset_code, asset_name, model_id, created_by, department_id, location_id, custodian_id, lifecycle_status, condition_status)
      VALUES ('EXT-WH1', 'Warehouse Sensor', ${mod.id}, ${uMgr.id}, NULL, ${locWh.id}, NULL, 'IN_STOCK', 'GOOD') RETURNING id`;

    // 1. Historical Sprint 3 CANCELLED draft (no cancel_* metadata)
    const [histCancelDraft] = await admin.$queryRaw`INSERT INTO public.asset_transactions (transaction_code, transaction_type, status, created_by)
      VALUES ('EXT-HIST-DRAFT-CANCEL', 'ALLOCATION', 'CANCELLED', ${uMgr.id}) RETURNING id`;
    // 2. Historical Sprint 3 CANCELLED NOT_RECEIVED (no reconcile_* metadata)
    const [histCancelRefused] = await admin.$queryRaw`INSERT INTO public.asset_transactions
      (transaction_code, transaction_type, status, created_by, handover_by, expected_handover_at, allocation_type, receipt_result, receipt_note, responded_by, responded_at)
      VALUES ('EXT-HIST-REFUSED', 'ALLOCATION', 'CANCELLED', ${uMgr.id}, ${uMgr.id}, now(), 'INDIVIDUAL', 'NOT_RECEIVED', 'Damaged box', ${uRecv.id}, now()) RETURNING id`;
    // 3. Active PENDING + NOT_RECEIVED (Chờ đối chiếu) holding lock on assetInUse!
    const [pendingReconcile] = await admin.$queryRaw`INSERT INTO public.asset_transactions
      (transaction_code, transaction_type, status, created_by, handover_by, expected_receiver_id, expected_handover_at, receipt_result, receipt_note, responded_by, responded_at)
      VALUES ('EXT-PEND-RECONCILE', 'TRANSFER', 'PENDING', ${uMgr.id}, ${uMgr.id}, ${uRecv.id}, now(), 'NOT_RECEIVED', 'Missing cable', ${uRecv.id}, now()) RETURNING id`;
    await admin.$executeRaw`INSERT INTO public.asset_transaction_items (transaction_id, asset_id, from_department_id, to_department_id, from_location_id, to_location_id, from_custodian_id, to_custodian_id)
      VALUES (${pendingReconcile.id}, ${assetInUse.id}, ${deptA.id}, ${deptB.id}, ${locRoom.id}, ${locWh.id}, ${uMgr.id}, ${uRecv.id})`;

    // Existing RBAC role/perm/grant on 7-migration DB
    const [roleNvqlts] = await admin.$queryRaw`INSERT INTO public.roles (role_code, role_name) VALUES ('NVQLTS', 'QLTS') RETURNING id`;
    const [roleOther] = await admin.$queryRaw`INSERT INTO public.roles (role_code, role_name) VALUES ('NVKT', 'NVKT') RETURNING id`;
    const [permRead] = await admin.$queryRaw`INSERT INTO public.permissions (permission_code, permission_name) VALUES ('asset.read', 'Read') RETURNING id`;
    const [urMgr] = await admin.$queryRaw`INSERT INTO public.user_roles (user_id, role_id) VALUES (${uMgr.id}, ${roleNvqlts.id}) RETURNING id`;
    const [rpNvqlts] = await admin.$queryRaw`INSERT INTO public.role_permissions (role_id, permission_id) VALUES (${roleNvqlts.id}, ${permRead.id}) RETURNING id`;
    const [rpOther] = await admin.$queryRaw`INSERT INTO public.role_permissions (role_id, permission_id) VALUES (${roleOther.id}, ${permRead.id}) RETURNING id`;
    await admin.$executeRaw`INSERT INTO public.permission_scope_grants (user_role_id, role_permission_id, role_id, scope_type, department_id)
      VALUES (${urMgr.id}, ${rpNvqlts.id}, ${roleNvqlts.id}, 'DEPARTMENT', ${deptA.id})`;

    const beforeData = await snapshotPre8();
    const beforeChecksums = await admin.$queryRaw`SELECT migration_name, checksum FROM public._prisma_migrations WHERE finished_at IS NOT NULL ORDER BY migration_name`;
    assert.equal(beforeChecksums.length, 7);

    // Run real read-only preflight on 7-migration DB
    const parsedAdmin = new URL(url);
    const target = resolveDeploymentTarget({
      DB_MIGRATION_TARGET: 'development',
      DB_MIGRATION_ALLOWED_HOST: parsedAdmin.hostname,
      DB_MIGRATION_ALLOWED_PORT: parsedAdmin.port || '5432',
      DB_MIGRATION_ALLOWED_DB_NAME: parsedAdmin.pathname.slice(1),
      DB_MIGRATION_ALLOWED_DB_USER: decodeURIComponent(parsedAdmin.username),
      DIRECT_URL: url,
    });

    await t.test('7->8 upgrade: preflight passes, data & 7 historical checksums preserved, re-run is idempotent', async () => {
      const pre = await readOnlySprint4ExtensionPreflight(target, plan);
      assert.deepEqual(pre, { pending: [MOVEMENT_EXTENSION_MIGRATION], applied: 7, total: 8 });

      mustDeploy(join(root, 'prisma/schema.prisma'));

      // Re-run migrate deploy -> idempotent no-op
      const rerun = deploy(join(root, 'prisma/schema.prisma'));
      assert.equal(rerun.status, 0, rerun.stderr);
      assert.match(rerun.stdout, /No pending migrations to apply/);

      // Checksums of all 7 prior migrations are strictly unchanged + Migration #8 matches local SHA-256
      const afterChecksums = await admin.$queryRaw`SELECT migration_name, checksum FROM public._prisma_migrations WHERE finished_at IS NOT NULL ORDER BY migration_name`;
      assert.deepEqual(afterChecksums.slice(0, 7), beforeChecksums);
      assert.equal(afterChecksums.length, 8);
      assert.equal(afterChecksums[7].migration_name, MOVEMENT_EXTENSION_MIGRATION);
      assert.equal(afterChecksums[7].checksum, sha256File(join(root, 'prisma/migrations', MOVEMENT_EXTENSION_MIGRATION, 'migration.sql')));

      // All pre-existing data preserved verbatim, historical CANCELLED rows have all 7 audit columns NULL
      assert.deepEqual(await snapshotPre8(), beforeData);
      for (const id of [histCancelDraft.id, histCancelRefused.id]) {
        const row = await admin.assetTransaction.findUniqueOrThrow({ where: { id } });
        for (const field of ['reconciledBy', 'reconciledAt', 'reconcileNote', 'cancelledBy', 'cancelledAt', 'cancelReason', 'exceptionCategory']) {
          assert.equal(row[field], null, `Historical CANCELLED row must not backfill ${field}`);
        }
      }
      // Locations department_id was NOT backfilled
      const nullDeptLocs = await admin.location.findMany({ where: { id: { in: [locCampus.id, locWh.id, locRoom.id, locNullType.id] } } });
      assert.ok(nullDeptLocs.every((l) => l.departmentId === null));

      // Post-upgrade read-only preflight reports 0 pending
      const post = await readOnlySprint4ExtensionPreflight(target, plan);
      assert.deepEqual(post, { pending: [], applied: 8, total: 8 });
    });

    await t.test('catalog & RLS: FKs, CHECKs, unique NULLS NOT DISTINCT, indexes, non-owner FOR SHARE vs UPDATE/DELETE denial', async () => {
      const checks = await admin.$queryRaw`SELECT conname, convalidated FROM pg_constraint
        WHERE contype='c' AND conrelid IN (
          'public.asset_transaction_items'::regclass,
          'public.asset_transactions'::regclass,
          'public.asset_histories'::regclass,
          'public.locations'::regclass,
          'public.permission_scope_grants'::regclass
        )`;
      for (const expected of [
        'asset_transaction_items_inspection_result_check',
        'asset_transaction_items_inspection_metadata_check',
        'asset_transactions_exception_category_check',
        'asset_transactions_reconcile_metadata_check',
        'asset_transactions_cancel_metadata_check',
        'asset_transactions_exception_cancel_handover_check',
        'asset_transactions_cancel_reconcile_exclusive_check',
        'asset_histories_event_type_check',
        'locations_department_id_positive_check',
        'locations_parent_not_self_check',
        'locations_location_type_check',
        'permission_scope_grants_positive_ids_check',
        'psg_scope_type_check',
        'psg_scope_department_check',
        'psg_scope_location_check',
        'psg_scope_target_exclusive_check',
      ]) {
        const found = checks.find((c) => c.conname === expected);
        assert.ok(found, `Missing CHECK constraint ${expected}`);
        assert.equal(found.convalidated, true, `CHECK ${expected} must be validated`);
      }

      const [unqIdx] = await admin.$queryRaw`SELECT indexdef FROM pg_indexes WHERE schemaname='public' AND indexname='psg_unrevoked_scope_key'`;
      assert.match(unqIdx.indexdef, /NULLS NOT DISTINCT/i);
      assert.match(unqIdx.indexdef, /department_id, location_id/);

      for (const idxName of [
        'asset_transaction_items_inspected_by_idx',
        'asset_transactions_reconciled_by_idx',
        'asset_transactions_cancelled_by_idx',
        'asset_transactions_exception_category_idx',
        'locations_department_id_idx',
        'psg_location_id_idx',
        'psg_active_membership_idx',
      ]) {
        const found = await admin.$queryRaw`SELECT 1 FROM pg_indexes WHERE schemaname='public' AND indexname=${idxName}`;
        assert.equal(found.length, 1, `Missing index ${idxName}`);
      }

      // Non-owner runtime role check (NOSUPERUSER, NOBYPASSRLS, RLS active, FOR SHARE works, UPDATE/DELETE denied)
      const [roleInfo] = await rt.$queryRaw`SELECT current_user::text AS name, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`;
      assert.equal(roleInfo.rolsuper, false);
      assert.equal(roleInfo.rolbypassrls, false);
      const locked = await rt.$queryRaw`SELECT id, location_id FROM public.permission_scope_grants LIMIT 1 FOR SHARE`;
      assert.equal(locked.length, 1);
      await rawFailure(() => rt.$executeRaw`UPDATE public.permission_scope_grants SET is_active = is_active WHERE id = ${locked[0].id}`, '42501');
      await rawFailure(() => rt.$executeRaw`DELETE FROM public.permission_scope_grants WHERE id = ${locked[0].id}`, '42501');
    });

    await t.test('item-level physical inspection: supports multi-asset, preserves condition_status, rejects malformed rows', async () => {
      const tx = await rt.assetTransaction.create({
        data: { transactionCode: 'EXT-INSP-1', transactionType: 'TRANSFER', status: 'DRAFT', createdBy: uMgr.id },
      });
      const now = new Date();
      const item1 = await rt.assetTransactionItem.create({
        data: {
          transactionId: tx.id, assetId: assetInUse.id,
          inspectedBy: uInsp.id, inspectedAt: now, inspectionResult: 'ELIGIBLE_FOR_TRANSFER', inspectionNote: 'Lens cleaned and tested',
        },
      });
      const item2 = await rt.assetTransactionItem.create({
        data: {
          transactionId: tx.id, assetId: assetWh.id,
          inspectedBy: uInsp.id, inspectedAt: now, inspectionResult: 'NOT_ELIGIBLE', inspectionNote: null,
        },
      });
      assert.equal(item1.conditionAfter, null);
      assert.equal(item2.inspectionResult, 'NOT_ELIGIBLE');
      // assets.condition_status remains untouched ('DEGRADED')
      assert.equal((await rt.asset.findUniqueOrThrow({ where: { id: assetInUse.id } })).conditionStatus, 'DEGRADED');

      // Invalid inspection result
      await rawFailure(() => rt.$executeRaw`UPDATE public.asset_transaction_items SET inspection_result = 'GOOD' WHERE id = ${item1.id}`, '23514', 'inspection_result');
      // Partial inspection metadata (missing inspected_at)
      await rawFailure(() => rt.$executeRaw`UPDATE public.asset_transaction_items SET inspected_at = NULL WHERE id = ${item1.id}`, '23514', 'inspection_metadata');
      // Whitespace-only note
      await rawFailure(() => rt.$executeRaw`UPDATE public.asset_transaction_items SET inspection_note = '   ' WHERE id = ${item1.id}`, '23514', 'inspection_metadata');
      // Invalid FK inspected_by
      await rawFailure(() => rt.$executeRaw`UPDATE public.asset_transaction_items SET inspected_by = 999999999 WHERE id = ${item1.id}`, '23503');
    });

    await t.test('reconciliation & state machine: PENDING+NOT_RECEIVED locks asset, reconciliation unlocks + RECONCILED history', async () => {
      // Overlapping PENDING on assetInUse MUST still be blocked while pendingReconcile is PENDING + NOT_RECEIVED!
      const competing = await rt.assetTransaction.create({
        data: {
          transactionCode: 'EXT-COMPETE', transactionType: 'RECOVERY', status: 'PENDING',
          createdBy: uMgr.id, handoverBy: uMgr.id, expectedReceiverId: uMgr.id, expectedHandoverAt: new Date(),
        },
      });
      await rawFailure(
        () => rt.$executeRaw`INSERT INTO public.asset_transaction_items (transaction_id, asset_id) VALUES (${competing.id}, ${assetInUse.id})`,
        '23505'
      );

      // Cannot set reconciled_* while still PENDING
      await rawFailure(
        () => rt.$executeRaw`UPDATE public.asset_transactions SET reconciled_by = ${uMgr.id}, reconciled_at = now(), reconcile_note = 'Early' WHERE id = ${pendingReconcile.id}`,
        '23514', 'reconcile_metadata'
      );
      // Cannot set blank reconcile_note
      await rawFailure(
        () => rt.$executeRaw`UPDATE public.asset_transactions SET status = 'CANCELLED', reconciled_by = ${uMgr.id}, reconciled_at = now(), reconcile_note = '   ' WHERE id = ${pendingReconcile.id}`,
        '23514', 'reconcile_metadata'
      );
      // Cannot set cancelled_* on a NOT_RECEIVED row (must reconcile instead)
      await rawFailure(
        () => rt.$executeRaw`UPDATE public.asset_transactions SET status = 'CANCELLED', cancelled_by = ${uMgr.id}, cancelled_at = now(), cancel_reason = 'Wrong path' WHERE id = ${pendingReconcile.id}`,
        '23514', 'cancel_metadata'
      );

      // Valid reconciliation closes ticket -> CANCELLED + preserves NOT_RECEIVED + allows RECONCILED history + releases lock!
      const now = new Date();
      const closed = await rt.assetTransaction.update({
        where: { id: pendingReconcile.id },
        data: { status: 'CANCELLED', reconciledBy: uMgr.id, reconciledAt: now, reconcileNote: 'Verified asset physically returned to original custodian.' },
      });
      assert.equal(closed.receiptResult, 'NOT_RECEIVED');
      assert.equal(closed.receiptNote, 'Missing cable');
      assert.equal(closed.respondedBy, uRecv.id);

      const hist = await rt.assetHistory.create({
        data: {
          assetId: assetInUse.id, changedBy: uMgr.id, eventType: 'RECONCILED',
          referenceType: 'ASSET_TRANSACTION', referenceId: pendingReconcile.id,
          oldValue: null, newValue: JSON.stringify({ reconcileNote: closed.reconcileNote }),
        },
      });
      assert.equal(hist.eventType, 'RECONCILED');

      // Now assetInUse is released and competing PENDING recovery can attach!
      await rt.assetTransactionItem.create({ data: { transactionId: competing.id, assetId: assetInUse.id } });
      await rt.assetTransaction.update({ where: { id: competing.id }, data: { status: 'CANCELLED', cancelledBy: uMgr.id, cancelledAt: now, cancelReason: 'Receiver account suspended', exceptionCategory: 'RECEIVER_LOCKED' } });
    });

    await t.test('cancellation vs exceptional cancellation: enforces semantics & mutual exclusivity with reconciliation', async () => {
      const now = new Date();
      // Normal DRAFT cancel (exception_category = NULL)
      const draftTx = await rt.assetTransaction.create({
        data: { transactionCode: 'EXT-DRAFT-CAN', transactionType: 'TRANSFER', status: 'DRAFT', createdBy: uMgr.id },
      });
      // Reject exception_category without handover_by on pure DRAFT
      await rawFailure(
        () => rt.$executeRaw`UPDATE public.asset_transactions SET status = 'CANCELLED', cancelled_by = ${uMgr.id}, cancelled_at = now(), cancel_reason = 'Test', exception_category = 'RECEIVER_LOCKED' WHERE id = ${draftTx.id}`,
        '23514', 'exception_cancel_handover'
      );
      await rt.assetTransaction.update({
        where: { id: draftTx.id },
        data: { status: 'CANCELLED', cancelledBy: uMgr.id, cancelledAt: now, cancelReason: 'Created by mistake' },
      });

      // Exceptional PENDING cancel with all 3 valid enum values
      for (const catVal of ['RECEIVER_LOCKED', 'RECEIVER_PERMISSION_REVOKED', 'RECEIVER_INELIGIBLE']) {
        const ptx = await rt.assetTransaction.create({
          data: {
            transactionCode: `EXT-EXC-${catVal}`, transactionType: 'TRANSFER', status: 'PENDING',
            createdBy: uMgr.id, handoverBy: uMgr.id, expectedReceiverId: uRecv.id, expectedHandoverAt: now,
          },
        });
        const upd = await rt.assetTransaction.update({
          where: { id: ptx.id },
          data: { status: 'CANCELLED', cancelledBy: uMgr.id, cancelledAt: now, cancelReason: `Exception ${catVal}`, exceptionCategory: catVal },
        });
        assert.equal(upd.exceptionCategory, catVal);
      }

      // Reject invalid exception_category
      await rawFailure(
        () => rt.$executeRaw`INSERT INTO public.asset_transactions (transaction_code, transaction_type, status, created_by, handover_by, cancelled_by, cancelled_at, cancel_reason, exception_category)
          VALUES ('EXT-BAD-EXC', 'TRANSFER', 'CANCELLED', ${uMgr.id}, ${uMgr.id}, ${uMgr.id}, now(), 'Bad', 'UNKNOWN_EXC')`,
        '23514', 'exception_category'
      );
      // Reject simultaneous cancelled_by + reconciled_by
      await rawFailure(
        () => rt.$executeRaw`INSERT INTO public.asset_transactions (transaction_code, transaction_type, status, created_by, receipt_result, receipt_note, responded_by, responded_at, reconciled_by, reconciled_at, reconcile_note, cancelled_by, cancelled_at, cancel_reason)
          VALUES ('EXT-BOTH-AUD', 'TRANSFER', 'CANCELLED', ${uMgr.id}, 'NOT_RECEIVED', 'N', ${uRecv.id}, now(), ${uMgr.id}, now(), 'R', ${uMgr.id}, now(), 'C')`,
        '23514'
      );
    });

    await t.test('locations & permission_scope_grants: department_id FK, location_type CHECK, LOCATION/LOCATION_TREE grants & uniqueness', async () => {
      // Valid locations.department_id
      const roomOwned = await rt.location.create({
        data: { locationCode: 'EXT-RM2', locationName: 'Dept A Room', locationType: 'ROOM', departmentId: deptA.id, parentId: locCampus.id },
      });
      assert.equal(roomOwned.departmentId, deptA.id);
      // Reject invalid department_id FK
      await rawFailure(() => rt.$executeRaw`INSERT INTO public.locations (location_code, location_name, department_id) VALUES ('EXT-BAD-DEPT', 'Bad', 999999999)`, '23503');
      // Reject invalid location_type
      await rawFailure(() => rt.$executeRaw`INSERT INTO public.locations (location_code, location_name, location_type) VALUES ('EXT-BAD-TYPE', 'Bad', 'OFFICE')`, '23514', 'location_type');
      // Reject self-parent cycle
      await rawFailure(() => rt.$executeRaw`UPDATE public.locations SET parent_id = id WHERE id = ${roomOwned.id}`, '23514', 'parent_not_self');

      // Valid LOCATION and LOCATION_TREE grants
      const gLoc = await admin.permissionScopeGrant.create({
        data: { userRoleId: urMgr.id, rolePermissionId: rpNvqlts.id, roleId: roleNvqlts.id, scopeType: 'LOCATION', locationId: locWh.id },
      });
      const gTree = await admin.permissionScopeGrant.create({
        data: { userRoleId: urMgr.id, rolePermissionId: rpNvqlts.id, roleId: roleNvqlts.id, scopeType: 'LOCATION_TREE', locationId: locCampus.id },
      });
      assert.equal(gLoc.departmentId, null);
      assert.equal(gTree.locationId, locCampus.id);

      // Duplicate unrevoked LOCATION grant rejected via NULLS NOT DISTINCT unique index
      await assert.rejects(
        admin.permissionScopeGrant.create({
          data: { userRoleId: urMgr.id, rolePermissionId: rpNvqlts.id, roleId: roleNvqlts.id, scopeType: 'LOCATION', locationId: locWh.id },
        }),
        { code: 'P2002' }
      );
      // Distinct location_id on same (user_role_id, role_permission_id) is allowed
      await admin.permissionScopeGrant.create({
        data: { userRoleId: urMgr.id, rolePermissionId: rpNvqlts.id, roleId: roleNvqlts.id, scopeType: 'LOCATION', locationId: locRoom.id },
      });
      // Revoking gLoc allows re-granting the same location
      await admin.permissionScopeGrant.update({ where: { id: gLoc.id }, data: { revokedAt: new Date() } });
      await admin.permissionScopeGrant.create({
        data: { userRoleId: urMgr.id, rolePermissionId: rpNvqlts.id, roleId: roleNvqlts.id, scopeType: 'LOCATION', locationId: locWh.id },
      });

      // Reject simultaneous department_id + location_id
      await rawFailure(
        () => admin.$executeRaw`INSERT INTO public.permission_scope_grants (user_role_id, role_permission_id, role_id, scope_type, department_id, location_id)
          VALUES (${urMgr.id}, ${rpNvqlts.id}, ${roleNvqlts.id}, 'LOCATION', ${deptA.id}, ${locWh.id})`,
        '23514'
      );
      // Reject LOCATION without location_id
      await rawFailure(
        () => admin.$executeRaw`INSERT INTO public.permission_scope_grants (user_role_id, role_permission_id, role_id, scope_type)
          VALUES (${urMgr.id}, ${rpNvqlts.id}, ${roleNvqlts.id}, 'LOCATION')`,
        '23514', 'psg_scope_location_check'
      );
      // Reject ALL with location_id
      await rawFailure(
        () => admin.$executeRaw`INSERT INTO public.permission_scope_grants (user_role_id, role_permission_id, role_id, scope_type, location_id)
          VALUES (${urMgr.id}, ${rpNvqlts.id}, ${roleNvqlts.id}, 'ALL', ${locWh.id})`,
        '23514', 'psg_scope_location_check'
      );
      // Reject invalid location_id FK
      await rawFailure(
        () => admin.$executeRaw`INSERT INTO public.permission_scope_grants (user_role_id, role_permission_id, role_id, scope_type, location_id)
          VALUES (${urMgr.id}, ${rpNvqlts.id}, ${roleNvqlts.id}, 'LOCATION', 999999999)`,
        '23503'
      );
      // Composite role binding FK still blocks cross-role mismatch
      await assert.rejects(
        admin.permissionScopeGrant.create({
          data: { userRoleId: urMgr.id, rolePermissionId: rpOther.id, roleId: roleNvqlts.id, scopeType: 'LOCATION', locationId: locWh.id },
        }),
        { code: 'P2003' }
      );
    });

    await t.test('fresh 8-migration DB AND fail-closed abort on conflicting historical location_type', async (freshCase) => {
      const freshDbName = 'ips_sprint4_fresh_test';
      const badLocDbName = 'ips_sprint4_badloc_test';
      const baseAdmin = new URL(url);
      baseAdmin.pathname = '/postgres';
      const pgAdmin = new PrismaClient({ datasourceUrl: baseAdmin.toString() });
      try {
        for (const dbName of [freshDbName, badLocDbName]) {
          await pgAdmin.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${dbName}`);
          await pgAdmin.$executeRawUnsafe(`CREATE DATABASE ${dbName}`);
        }

        // 1. Fresh 8-migration DB from scratch
        const freshUrl = new URL(url);
        freshUrl.pathname = `/${freshDbName}`;
        const freshAdmin = new PrismaClient({ datasourceUrl: freshUrl.toString() });
        try {
          await freshAdmin.$executeRawUnsafe('CREATE SCHEMA IF NOT EXISTS auth');
          await freshAdmin.$executeRawUnsafe('CREATE TABLE IF NOT EXISTS auth.users (id UUID PRIMARY KEY)');
          mustDeploy(join(root, 'prisma/schema.prisma'), freshUrl.toString());
          const rows = await freshAdmin.$queryRaw`SELECT migration_name FROM public._prisma_migrations WHERE finished_at IS NOT NULL ORDER BY migration_name`;
          assert.deepEqual(rows.map((r) => r.migration_name), [...SPRINT4_MIGRATIONS]);
          // Re-run is a clean no-op
          const rerun = deploy(join(root, 'prisma/schema.prisma'), freshUrl.toString());
          assert.equal(rerun.status, 0);
          assert.match(rerun.stdout, /No pending migrations to apply/);
          await freshCase.test('fresh and upgraded catalogs match including SQL-only CHECKs, auth FK, indexes, triggers, functions and RLS flags', async () => {
            const catalog = async (client) => ({
              tables: await client.$queryRaw`SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
                FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
                WHERE n.nspname='public' AND c.relkind='r' ORDER BY c.relname`,
              columns: await client.$queryRaw`SELECT c.relname, a.attname, format_type(a.atttypid,a.atttypmod) AS type,
                  a.attnotnull, a.attidentity::text, pg_get_expr(d.adbin,d.adrelid) AS default_value
                FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace
                LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum
                WHERE n.nspname='public' AND c.relkind='r' AND a.attnum>0 AND NOT a.attisdropped
                ORDER BY c.relname,a.attname`,
              constraints: await client.$queryRaw`SELECT c.relname, k.conname, k.convalidated,
                  pg_get_constraintdef(k.oid,true) AS definition
                FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace
                WHERE n.nspname='public' ORDER BY c.relname,k.conname`,
              indexes: await client.$queryRaw`SELECT indexname, indexdef FROM pg_indexes
                WHERE schemaname='public' ORDER BY indexname`,
              triggers: await client.$queryRaw`SELECT c.relname,t.tgname,t.tgenabled::text,pg_get_triggerdef(t.oid,true) AS definition
                FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
                WHERE n.nspname='public' AND NOT t.tgisinternal ORDER BY c.relname,t.tgname`,
              functions: await client.$queryRaw`SELECT p.proname,pg_get_functiondef(p.oid) AS definition
                FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
                WHERE n.nspname='public' AND p.prokind='f' ORDER BY p.proname`,
            });
            const [freshCatalog, upgradedCatalog] = await Promise.all([catalog(freshAdmin), catalog(admin)]);
            assert.deepEqual(upgradedCatalog, freshCatalog);
            assert.ok(freshCatalog.constraints.some((row) => row.definition.includes('auth.users')));
            assert.ok(freshCatalog.triggers.length >= 2);
            // Runtime policies/ACLs are provisioned separately and checked by the
            // non-owner subtest; they intentionally differ from a fresh deployment.
          });
        } finally {
          await freshAdmin.$disconnect();
        }

        // 2. Conflicting historical location_type ('EXTERNAL_SITE') must abort Migration #8 without modifying data
        const badLocUrl = new URL(url);
        badLocUrl.pathname = `/${badLocDbName}`;
        const badLocAdmin = new PrismaClient({ datasourceUrl: badLocUrl.toString() });
        try {
          await badLocAdmin.$executeRawUnsafe('CREATE SCHEMA IF NOT EXISTS auth');
          await badLocAdmin.$executeRawUnsafe('CREATE TABLE IF NOT EXISTS auth.users (id UUID PRIMARY KEY)');
          mustDeploy(join(stage7, 'schema.prisma'), badLocUrl.toString());
          await badLocAdmin.$executeRaw`INSERT INTO public.locations (location_code, location_name, location_type) VALUES ('BAD-LOC', 'External', 'EXTERNAL_SITE')`;
          const badLocTarget = resolveDeploymentTarget({
            DB_MIGRATION_TARGET: 'development',
            DB_MIGRATION_ALLOWED_HOST: badLocUrl.hostname,
            DB_MIGRATION_ALLOWED_PORT: badLocUrl.port || '5432',
            DB_MIGRATION_ALLOWED_DB_NAME: badLocDbName,
            DB_MIGRATION_ALLOWED_DB_USER: decodeURIComponent(badLocUrl.username),
            DIRECT_URL: badLocUrl.toString(),
          });
          await assert.rejects(
            readOnlySprint4ExtensionPreflight(badLocTarget, plan),
            (e) => e instanceof DeploymentSafetyError && e.code === 'SPRINT4_LOCATION_DATA_CONFLICT'
          );
          const failedDeploy = deploy(join(root, 'prisma/schema.prisma'), badLocUrl.toString());
          assert.notEqual(failedDeploy.status, 0, 'Migration #8 must abort on unrecognized location_type');
          const appliedRows = await badLocAdmin.$queryRaw`SELECT migration_name FROM public._prisma_migrations WHERE finished_at IS NOT NULL ORDER BY migration_name`;
          assert.deepEqual(appliedRows.map((r) => r.migration_name), [...SPRINT4_BASELINE_MIGRATIONS]);
          // Historical row untouched (no automatic conversion or deletion)
          const [kept] = await badLocAdmin.$queryRaw`SELECT location_type FROM public.locations WHERE location_code = 'BAD-LOC'`;
          assert.equal(kept.location_type, 'EXTERNAL_SITE');
        } finally {
          await badLocAdmin.$disconnect();
        }
      } finally {
        for (const dbName of [freshDbName, badLocDbName]) {
          await pgAdmin.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${dbName}`).catch(() => {});
        }
        await pgAdmin.$disconnect();
      }
    });
  } finally {
    await Promise.all([admin.$disconnect(), rt.$disconnect()]);
    assert.equal(dirname(resolve(stage7)), resolve(tmpdir()));
    assert.ok(basename(stage7).startsWith('ips-s4-ext7-'));
    rmSync(stage7, { recursive: true, force: true });
  }
});
