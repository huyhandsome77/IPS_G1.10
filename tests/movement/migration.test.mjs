import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, mkdirSync, cpSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { PrismaClient } from '@prisma/client';
import { stageSprint4Baseline } from './sprint4-baseline.mjs';
import { CURRENT_MIGRATIONS, SPRINT4_MIGRATIONS } from '../../prisma/deployment-safety.mjs';

const require = createRequire(import.meta.url);
const projectRoot = fileURLToPath(new URL('../../', import.meta.url));
const root = stageSprint4Baseline(projectRoot);
const url = process.env.SPRINT4_TEST_DATABASE_URL;
const runtimeUrl = process.env.SPRINT4_RUNTIME_DATABASE_URL;
const configured = Boolean(url || runtimeUrl || process.env.SPRINT4_ALLOW_DB_WRITES);

// Fresh local database only. Never load .env or fall back to DATABASE_URL.
test('Sprint 4: real PostgreSQL migration, preservation, constraints and contention', {
  skip: !configured && 'Requires fresh isolated PostgreSQL and explicit SPRINT4 test configuration',
}, async (t) => {
  assert.equal(process.env.SPRINT4_ALLOW_DB_WRITES, 'isolated-local-test');
  for (const value of [url, runtimeUrl]) {
    const target = new URL(value);
    assert.ok(['postgres:', 'postgresql:'].includes(target.protocol));
    assert.equal(target.hostname, '127.0.0.1');
    assert.equal(target.port, '54324');
    assert.equal(target.pathname, '/ips_sprint3_test');
    assert.equal(target.hash, '');
    assert.ok([...target.searchParams].every(([k, v]) => k === 'schema' && v === 'public'));
    assert.ok(target.searchParams.getAll('schema').length <= 1);
  }
  const admin = new PrismaClient({ datasourceUrl: url });
  const db = new PrismaClient({ datasourceUrl: runtimeUrl });
  const db2 = new PrismaClient({ datasourceUrl: runtimeUrl });
  const observer = new PrismaClient({ datasourceUrl: runtimeUrl });
  const stage = mkdtempSync(join(tmpdir(), 'ips-sprint4-migration-'));
  const migrationDir = join(stage, 'migrations');
  const deploy = (schema) => {
    const result = spawnSync(process.execPath, [require.resolve('prisma/build/index.js'), 'migrate', 'deploy', '--schema', schema], {
      cwd: projectRoot, env: { ...process.env, DATABASE_URL: url, DIRECT_URL: url }, encoding: 'utf8',
    });
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  };
  const snapshot = async () => {
    const excluded = {
      locations: `ARRAY['department_id']`,
      asset_transactions: `ARRAY['expected_receiver_id','reconciled_by','reconciled_at','reconcile_note','cancelled_by','cancelled_at','cancel_reason','exception_category']`,
      asset_transaction_items: `ARRAY['inspected_by','inspected_at','inspection_result','inspection_note']`,
    };
    const result = {};
    for (const table of ['assets', 'asset_transactions', 'asset_transaction_items', 'asset_histories', 'users', 'departments', 'locations']) {
      // Fixed internal table names only; no user interpolation.
      const strip = excluded[table] ? ` - ${excluded[table]}` : '';
      result[table] = await admin.$queryRawUnsafe(`SELECT to_jsonb(t)${strip} AS row FROM public.${table} t ORDER BY id`);
    }
    return result;
  };
  let actor, expected, actual, department, location, destination, model, asset, n = 0;
  const header = (type, status = 'DRAFT', extra = {}) => db.assetTransaction.create({ data: {
    transactionCode: `S4-${++n}`, transactionType: type, status, createdBy: actor.id,
    ...(type === 'TRANSFER' || type === 'RECOVERY' ? {
      handoverBy: actor.id, expectedReceiverId: expected.id, expectedHandoverAt: new Date(),
    } : {}), ...extra,
  } });
  const item = (tx, transactionId, assetId = asset.id) => tx.assetTransactionItem.create({ data: {
    transactionId, assetId, fromDepartmentId: department.id, toDepartmentId: department.id,
    fromLocationId: location.id, toLocationId: destination.id,
    fromCustodianId: actor.id, toCustodianId: expected.id, conditionAfter: 'BROKEN',
  } });
  const rawFailure = async (run, code, constraint) => assert.rejects(run(), (error) => {
    assert.equal(error.meta?.code, code);
    if (constraint) assert.ok(error.meta?.message?.includes(constraint), error.message);
    return true;
  });
  try {
    const existing = await admin.$queryRaw`SELECT tablename FROM pg_tables WHERE schemaname = 'public'`;
    assert.ok(existing.every(r => r.tablename === '_prisma_migrations'),
      'Requires an EMPTY dedicated test database; never resets an existing database');
    if (existing.length) {
      const attempts = await admin.$queryRaw`SELECT finished_at, rolled_back_at FROM public._prisma_migrations`;
      assert.ok(attempts.every(r => r.finished_at === null && r.rolled_back_at !== null),
        'Only manually reviewed rolled-back bootstrap attempts may exist');
    }
    mkdirSync(migrationDir);
    cpSync(join(root, 'prisma/schema.prisma'), join(stage, 'schema.prisma'));
    cpSync(join(root, 'prisma/migrations/migration_lock.toml'), join(migrationDir, 'migration_lock.toml'));
    for (const name of CURRENT_MIGRATIONS) cpSync(join(root, 'prisma/migrations', name), join(migrationDir, name), { recursive: true });
    deploy(join(stage, 'schema.prisma'));
    await admin.$executeRawUnsafe('GRANT USAGE ON SCHEMA public TO ips_runtime');
    await admin.$executeRawUnsafe('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ips_runtime');
    await admin.$executeRawUnsafe('GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ips_runtime');
    for (const table of ['roles', 'permissions', 'user_roles', 'role_permissions', 'permission_scope_grants']) {
      await admin.$executeRawUnsafe(`CREATE POLICY sprint4_test_runtime ON public.${table} FOR ALL TO ips_runtime USING (true) WITH CHECK (true)`);
    }
    department = await db.department.create({ data: { departmentCode: 'S4', departmentName: 'S4' } });
    // Raw SQL for tables gaining columns in Migrations #7/#8 while running on the 6-migration baseline.
    [location] = await db.$queryRaw`INSERT INTO public.locations (location_code, location_name) VALUES ('S4-FROM', 'Source') RETURNING id`;
    [destination] = await db.$queryRaw`INSERT INTO public.locations (location_code, location_name) VALUES ('S4-TO', 'Destination') RETURNING id`;
    const user = name => db.user.create({ data: { fullName: name, username: name, email: `${name}@example.invalid` } });
    actor = await user('s4-actor'); expected = await user('s4-expected'); actual = await user('s4-actual');
    const category = await db.assetCategory.create({ data: { categoryCode: 'S4', categoryName: 'S4' } });
    model = await db.assetModel.create({ data: { categoryId: category.id, modelName: 'S4' } });
    asset = await db.asset.create({ data: { assetCode: 'S4', assetName: 'Baseline asset', modelId: model.id,
      createdBy: actor.id, locationId: location.id, departmentId: department.id, custodianId: actor.id,
      lifecycleStatus: 'IN_USE', conditionStatus: 'GOOD' } });
    await db.$executeRaw`INSERT INTO public.asset_transactions
      (transaction_code, transaction_type, status, created_by, handover_by, expected_handover_at, allocation_type,
       receipt_result, responded_by, responded_at, received_by, received_at, completed_by, completed_at)
      VALUES ('S3-BASELINE', 'ALLOCATION', 'COMPLETED', ${actor.id}, ${actor.id}, now(), 'INDIVIDUAL',
       'RECEIVED', ${actor.id}, now(), ${actor.id}, now(), ${actor.id}, now())`;
    const [baseline] = await db.$queryRaw`SELECT id FROM public.asset_transactions WHERE transaction_code = 'S3-BASELINE'`;
    await db.$executeRaw`INSERT INTO public.asset_transaction_items
      (transaction_id, asset_id, from_department_id, to_department_id, from_location_id, to_location_id,
       from_custodian_id, to_custodian_id, condition_after)
      VALUES (${baseline.id}, ${asset.id}, ${department.id}, ${department.id}, ${location.id}, ${destination.id},
       ${actor.id}, ${expected.id}, 'BROKEN')`;
    await db.assetHistory.create({ data: { assetId: asset.id, changedBy: actor.id, eventType: 'ALLOCATED',
      referenceType: 'ASSET_TRANSACTION', referenceId: baseline.id, oldValue: '{"lifecycleStatus":"IN_STOCK"}', newValue: '{"lifecycleStatus":"IN_USE"}' } });
    const before = await snapshot();
    await t.test('full 6-migration baseline upgrades through Sprint 4; all Sprint 3 rows remain identical', async () => {
      deploy(join(root, 'prisma/schema.prisma'));
      assert.deepEqual(await snapshot(), before);
      const rows = await admin.$queryRaw`SELECT migration_name FROM public._prisma_migrations WHERE finished_at IS NOT NULL ORDER BY migration_name`;
      assert.deepEqual(rows.map(r => r.migration_name), [...SPRINT4_MIGRATIONS]);
      assert.equal((await db.assetTransaction.findUniqueOrThrow({ where: { id: baseline.id } })).expectedReceiverId, null);
      deploy(join(root, 'prisma/schema.prisma')); // already applied: no-op, not raw SQL replay
    });
    await t.test('catalog: nullable BIGINT, FK actions, index, validated CHECKs, triggers and restricted runtime', async () => {
      const [column] = await db.$queryRaw`SELECT data_type, is_nullable FROM information_schema.columns
        WHERE table_schema='public' AND table_name='asset_transactions' AND column_name='expected_receiver_id'`;
      assert.deepEqual(column, { data_type: 'bigint', is_nullable: 'YES' });
      const [fk] = await db.$queryRaw`SELECT confdeltype::text AS delete_action, confupdtype::text AS update_action,
        confrelid::regclass::text AS target FROM pg_constraint WHERE conname='asset_transactions_expected_receiver_id_fkey'`;
      assert.deepEqual(fk, { delete_action: 'r', update_action: 'c', target: 'users' });
      const [index] = await db.$queryRaw`SELECT indexdef FROM pg_indexes WHERE schemaname='public' AND indexname='asset_transactions_expected_receiver_id_idx'`;
      assert.match(index.indexdef, /\(expected_receiver_id\)/);
      const checks = await db.$queryRaw`SELECT conname, convalidated FROM pg_constraint WHERE conrelid IN
        ('public.asset_transactions'::regclass, 'public.asset_histories'::regclass, 'public.asset_transaction_items'::regclass) AND contype='c'`;
      for (const name of ['asset_transactions_transaction_type_check', 'asset_transactions_status_check',
        'asset_transactions_receipt_result_check', 'asset_transactions_movement_handover_check',
        'asset_transactions_movement_completed_check', 'asset_histories_event_type_check']) {
        assert.ok(checks.some(c => c.conname === name));
      }
      assert.ok(checks.every(c => c.convalidated));
      const triggers = await db.$queryRaw`SELECT tgname FROM pg_trigger WHERE tgname IN ('asset_movement_pending_header','asset_movement_pending_item')`;
      assert.equal(triggers.length, 2);
      const [role] = await db.$queryRaw`SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname=current_user`;
      assert.deepEqual(role, { rolsuper: false, rolbypassrls: false });
    });
    await t.test('TRANSFER / RECOVERY / LOCATION_CHANGE roundtrip repeatedly on one asset with immutable history', async () => {
      for (const [type, event] of [['TRANSFER', 'TRANSFERRED'], ['RECOVERY', 'RECOVERED'], ['LOCATION_CHANGE', 'LOCATION_CHANGED'], ['TRANSFER', 'TRANSFERRED']]) {
        const old = await db.asset.findUniqueOrThrow({ where: { id: asset.id } });
        const now = new Date();
        await db.$transaction(async tx => {
          await tx.$queryRaw`SELECT id FROM public.assets WHERE id=${asset.id} FOR UPDATE`;
          const data = { transactionCode: `S4-ROUND-${++n}`, transactionType: type, status: 'COMPLETED', createdBy: actor.id,
            completedBy: actual.id, completedAt: now,
            ...(type !== 'LOCATION_CHANGE' ? { handoverBy: actor.id, expectedReceiverId: expected.id, expectedHandoverAt: now,
              receivedBy: actual.id, receivedAt: now, receiptResult: 'RECEIVED', respondedBy: actual.id, respondedAt: now } : {}) };
          const h = await tx.assetTransaction.create({ data });
          const next = await tx.asset.update({ where: { id: asset.id }, data: { locationId: old.locationId === location.id ? destination.id : location.id,
            ...(type === 'RECOVERY' ? { lifecycleStatus: 'IN_STOCK', custodianId: null } : type === 'TRANSFER' ? { lifecycleStatus: 'IN_USE', custodianId: expected.id } : {}) } });
          await tx.assetTransactionItem.create({ data: { transactionId: h.id, assetId: asset.id,
            fromDepartmentId: old.departmentId, toDepartmentId: next.departmentId,
            fromLocationId: old.locationId, toLocationId: next.locationId,
            fromCustodianId: old.custodianId, toCustodianId: next.custodianId, conditionAfter: 'BROKEN' } });
          const values = a => JSON.stringify({ departmentId: String(a.departmentId), locationId: String(a.locationId),
            custodianId: a.custodianId === null ? null : String(a.custodianId), lifecycleStatus: a.lifecycleStatus });
          await tx.assetHistory.create({ data: { assetId: asset.id, changedBy: actual.id, eventType: event,
            referenceType: 'ASSET_TRANSACTION', referenceId: h.id, oldValue: values(old), newValue: values(next) } });
          assert.equal(next.conditionStatus, 'GOOD');
          if (type === 'LOCATION_CHANGE') for (const k of ['departmentId', 'custodianId', 'lifecycleStatus']) assert.equal(next[k], old[k]);
          if (type === 'RECOVERY') { assert.equal(next.lifecycleStatus, 'IN_STOCK'); assert.equal(next.custodianId, null); }
        });
      }
      const histories = await db.assetHistory.findMany({ where: { assetId: asset.id }, orderBy: { id: 'asc' } });
      assert.deepEqual(histories.map(h => h.eventType), ['ALLOCATED', 'TRANSFERRED', 'RECOVERED', 'LOCATION_CHANGED', 'TRANSFERRED']);
      assert.deepEqual((await snapshot()).asset_histories[0], before.asset_histories[0]);
      const transfers = await db.assetTransaction.findMany({ where: { transactionType: 'TRANSFER' }, include: { expectedReceiver: true, receiver: true, items: true } });
      assert.equal(transfers.length, 2);
      assert.ok(transfers.every(h => h.expectedReceiver.id === expected.id && h.receiver.id === actual.id && h.items.length === 1));
    });
    await t.test('reject invalid vocabulary, missing movement metadata, invalid FK and failed receipt metadata', async () => {
      await rawFailure(() => db.$executeRaw`INSERT INTO public.asset_transactions (transaction_code,transaction_type,created_by) VALUES ('BAD-TYPE','INVALID',${actor.id})`, '23514');
      await rawFailure(() => db.$executeRaw`INSERT INTO public.asset_transactions (transaction_code,transaction_type,status,created_by) VALUES ('BAD-STATUS','LOCATION_CHANGE','INVALID',${actor.id})`, '23514');
      await rawFailure(() => db.$executeRaw`INSERT INTO public.asset_transactions (transaction_code,transaction_type,status,created_by) VALUES ('NO-HANDOVER','TRANSFER','PENDING',${actor.id})`, '23514', 'movement_handover');
      await rawFailure(() => db.$executeRaw`INSERT INTO public.asset_transactions (transaction_code,transaction_type,status,created_by) VALUES ('NO-COMPLETER','LOCATION_CHANGE','COMPLETED',${actor.id})`, '23514', 'movement_completed');
      await rawFailure(() => db.$executeRaw`INSERT INTO public.asset_transactions (transaction_code,transaction_type,created_by,expected_receiver_id) VALUES ('BAD-FK','RECOVERY',${actor.id},9223372036854775807)`, '23503');
      await rawFailure(() => db.$executeRaw`INSERT INTO public.asset_transactions (transaction_code,transaction_type,created_by,receipt_result) VALUES ('BAD-RECEIPT','RECOVERY',${actor.id},'INVALID')`, '23514');
      await rawFailure(() => db.$executeRaw`INSERT INTO public.asset_transactions (transaction_code,transaction_type,created_by,receipt_result,responded_by,responded_at) VALUES ('NO-NOTE','RECOVERY',${actor.id},'NOT_RECEIVED',${actor.id},now())`, '23514', 'not_received_note');
      await rawFailure(() => db.$executeRaw`INSERT INTO public.asset_histories (asset_id,event_type) VALUES (${asset.id},'INVALID')`, '23514');
    });
    await t.test('pending overlap: header transition, item insert/update, all types; cancellation releases; drafts allowed', async () => {
      const a = await header('TRANSFER', 'PENDING'); await item(db, a.id);
      const b = await header('LOCATION_CHANGE'); await item(db, b.id);
      await rawFailure(() => db.$executeRaw`UPDATE public.asset_transactions SET status='PENDING' WHERE id=${b.id}`, '23505');
      const c = await header('RECOVERY', 'PENDING');
      await assert.rejects(item(db, c.id));
      const otherAsset = await db.asset.create({ data: { assetCode: 'S4-OTHER', assetName: 'Other', modelId: model.id, createdBy: actor.id } });
      const cItem = await item(db, c.id, otherAsset.id);
      await rawFailure(() => db.$executeRaw`UPDATE public.asset_transaction_items SET asset_id=${asset.id} WHERE id=${cItem.id}`, '23505');
      await db.assetTransaction.update({ where: { id: a.id }, data: { status: 'CANCELLED' } });
      await db.assetTransaction.update({ where: { id: b.id }, data: { status: 'PENDING' } });
      const draft = await header('RECOVERY'); await item(db, draft.id);
      await db.assetTransaction.update({ where: { id: b.id }, data: { status: 'CANCELLED' } });
      await db.assetTransaction.update({ where: { id: c.id }, data: { status: 'CANCELLED' } });
    });
    await t.test('concurrent raw writers: actual PostgreSQL wait graph then one winner without application locks', async () => {
      const a = await header('TRANSFER', 'PENDING'); const b = await header('LOCATION_CHANGE', 'PENDING');
      const acquired = Promise.withResolvers(); const release = Promise.withResolvers(); const attempted = Promise.withResolvers();
      let ownerPid, waiterPid;
      const first = db.$transaction(async tx => {
        [{ pid: ownerPid }] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid`;
        await item(tx, a.id); acquired.resolve(); await release.promise;
      }, { timeout: 15000 });
      let second;
      try {
        await Promise.race([acquired.promise, first.then(() => { throw new Error('Writer finished before locking'); })]);
        second = db2.$transaction(async tx => {
          [{ pid: waiterPid }] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid`;
          attempted.resolve(); await item(tx, b.id);
        }, { timeout: 15000 });
        const outcomes = Promise.allSettled([first, second]);
        await attempted.promise;
        let blocked = false;
        for (let i = 0; i < 200; i++) {
          const [{ blockers }] = await observer.$queryRaw`SELECT pg_blocking_pids(${waiterPid}::int) AS blockers`;
          if (blockers.includes(ownerPid)) { blocked = true; break; }
          await new Promise(r => setTimeout(r, 10));
        }
        assert.ok(blocked, 'Must observe database row-lock contention');
        release.resolve();
        const results = await outcomes;
        assert.equal(results[0].status, 'fulfilled'); assert.equal(results[1].status, 'rejected');
        assert.equal(await db.assetTransactionItem.count({ where: { transactionId: { in: [a.id, b.id] } } }), 1);
      } finally { release.resolve(); await Promise.allSettled([first, ...(second ? [second] : [])]); }
    });
  } finally {
    await Promise.all([admin, db, db2, observer].map(client => client.$disconnect()));
    assert.equal(dirname(resolve(stage)), resolve(tmpdir()));
    assert.ok(stage.includes('ips-sprint4-migration-'));
    rmSync(stage, { recursive: true, force: true });
    // Persist database fixtures for inspection; no database cleanup/reset.
  }
});
