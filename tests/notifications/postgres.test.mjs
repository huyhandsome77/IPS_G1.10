import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient, Prisma } from '@prisma/client';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { connectCluster, createDatabase, migrate, executeProfile, stageSource, root } from './helpers.mjs';
import { loadNotificationMigrationPlan, inspectNotificationHistory } from '../../prisma/notification-deployment-safety.mjs';
import { readSecurityProfile, APPLICATION_TABLES } from '../../scripts/inspect-database-security-profile.mjs';
import { renderQrRuntimeProfile } from '../../scripts/prepare-qr-runtime-profile.mjs';
import { renderNotificationRuntimeProfile } from '../../scripts/prepare-notification-runtime-profile.mjs';
import { verifyNotificationLocal } from '../../scripts/verify-notification-local.mjs';

const sqlState = (run, code) => assert.rejects(run, error => error.code === 'P2010' && String(error.meta?.code) === code);
const occurrences = new Map();
function referenceId(label) {
  if (!occurrences.has(label)) occurrences.set(label, BigInt(100 + occurrences.size));
  return occurrences.get(label);
}
async function insert(db, recipient, suffix, extra = {}) {
  const reference = extra.reference ?? 'ALLOCATION', event = extra.event ?? 'ALLOCATION_RECEIVED', id = referenceId(suffix);
  const key = `${reference}:${id}:${event}:V1`;
  return db.$queryRaw`INSERT INTO public.notifications(recipient_id,actor_id,event_type,event_key,title,message,reference_type,reference_id)
    VALUES(${recipient},${extra.actor ?? null},${event},${key},
      'Đã tiếp nhận tài sản','Phiếu bàn giao đã được xác nhận tiếp nhận.',${reference},${id})
    ON CONFLICT(recipient_id,event_key) DO NOTHING RETURNING id,created_at,read_at`;
}
async function users(db) {
  return db.$queryRaw`INSERT INTO public.users(full_name,email,username) VALUES
    ('Notification A','notification-a@example.invalid','notification-a'),
    ('Notification B','notification-b@example.invalid','notification-b') RETURNING id`;
}
const profileArgs = (h, target) => ({ database: target.name, port: Number(h.url.port), adminRole: 'notification_local_admin' });
async function baseSnapshot(db) {
  const data = {};
  for (const table of APPLICATION_TABLES) {
    const [rows] = await db.$queryRaw(Prisma.sql`SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY id),'[]'::jsonb)::text AS data FROM public.${Prisma.raw(table)} t`);
    const [sequence] = await db.$queryRaw(Prisma.sql`SELECT last_value::text,is_called FROM public.${Prisma.raw(table + '_id_seq')}`);
    data[table] = { rows: rows.data, sequence };
  }
  return { data, security: await readSecurityProfile(db) };
}

test('Notification database: exact fresh/upgrade chain, real non-owner runtime and fail-closed catalog/security gates', {
  skip: !process.env.NOTIFICATION_TEST_CLUSTER_URL && 'Requires explicit isolated Notification PostgreSQL cluster', timeout: 300000
}, async t => {
  const h = await connectCluster(), plan = loadNotificationMigrationPlan(root);
  let fresh, upgrade, runtime;
  const history = (db, profile = false) => inspectNotificationHistory(db, plan, { runtimeProfile: profile });
  try {
    fresh = await createDatabase(h, 'fresh');
    await t.test('Fresh Prisma #1-#10 deploys with empty notifications, RLS, exact catalog and complete checksums', async () => {
      migrate(fresh, 10);
      assert.deepEqual(await history(fresh.db), { stage: 10, pending: [] });
      const [n] = await fresh.db.$queryRaw`SELECT count(*)::int AS count FROM public.notifications`;
      assert.equal(n.count, 0);
      const columns = await fresh.db.$queryRaw`SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='notifications'`;
      assert.equal(columns.length, 11);
    });
    const [a, b] = await users(fresh.db);
    await t.test('Generated Prisma Notification mapping, nullable actor, default timestamps and composite unique selector interoperate with SQL', async () => {
      const row = await fresh.db.notification.create({ data: { recipientId: a.id, eventType: 'ALLOCATION_RECEIVED',
        eventKey: 'ALLOCATION:25:ALLOCATION_RECEIVED:V1', title: 'Đã tiếp nhận tài sản',
        message: 'Phiếu bàn giao đã được xác nhận tiếp nhận.', referenceType: 'ALLOCATION', referenceId: 25n } });
      assert.equal(typeof row.id, 'bigint'); assert.equal(row.actorId, null); assert.equal(row.readAt, null);
      assert.ok(row.createdAt instanceof Date);
      assert.deepEqual(await fresh.db.notification.findUnique({ where: { recipientId_eventKey: {
        recipientId: a.id, eventKey: row.eventKey } } }), row);
      assert.equal(Object.keys(row).length, 11);
    });
    await t.test('All nine schema event values require matching reference types; unsupported business events remain schema-only', async () => {
      for (const type of ['ALLOCATION', 'TRANSFER', 'RECOVERY'])
        for (const phase of ['HANDOVER_PENDING', 'RECEIVED', 'NOT_RECEIVED'])
          assert.equal((await insert(fresh.db, a.id, type + phase, { event: type + '_' + phase, reference: type })).length, 1);
      await sqlState(() => insert(fresh.db, a.id, 'mismatch', { event: 'TRANSFER_RECEIVED' }), '23514');
      await sqlState(() => insert(fresh.db, a.id, 'unknown', { event: 'SYSTEM' }), '23514');
    });
    await t.test('Exact conflict target preserves existing ID/read_at/created_at and permits a separate recipient', async () => {
      const [first] = await insert(fresh.db, a.id, 'dedupe');
      await fresh.db.$executeRaw`UPDATE public.notifications SET read_at=GREATEST(created_at,statement_timestamp()) WHERE id=${first.id}`;
      const before = await fresh.db.$queryRaw`SELECT * FROM public.notifications WHERE id=${first.id}`;
      assert.deepEqual(await insert(fresh.db, a.id, 'dedupe'), []);
      assert.deepEqual(await fresh.db.$queryRaw`SELECT * FROM public.notifications WHERE id=${first.id}`, before);
      assert.equal((await insert(fresh.db, b.id, 'dedupe')).length, 1);
    });
    await t.test('Parallel duplicate insertion stores one row per recipient/key', async () => {
      const results = await Promise.all(Array.from({ length: 8 }, () => insert(fresh.db, a.id, 'concurrent')));
      assert.equal(results.reduce((n, rows) => n + rows.length, 0), 1);
    });
    await t.test('FK, CHECK, length and BIGINT validation errors are not swallowed by ON CONFLICT', async () => {
      await sqlState(() => insert(fresh.db, 9223372036854775807n, 'fk'), '23503');
      await sqlState(() => insert(fresh.db, a.id, 'actor-fk', { actor: 9223372036854775807n }), '23503');
      await sqlState(() => fresh.db.$executeRaw`UPDATE public.notifications SET read_at=created_at-interval '1 second'`, '23514');
      await sqlState(() => fresh.db.$executeRaw`UPDATE public.notifications SET title=${'x'.repeat(201)}`, '22001');
      await sqlState(() => fresh.db.$executeRaw`UPDATE public.notifications SET reference_id=0`, '23514');
      await sqlState(() => fresh.db.$executeRaw`DELETE FROM public.users WHERE id=${a.id}`, '23503');
    });
    await t.test('BIGINT values above Number.MAX_SAFE_INTEGER return exact native bigint and decimal strings', async () => {
      const [row] = await fresh.db.$queryRaw`INSERT INTO public.notifications(id,recipient_id,event_type,event_key,title,message,reference_type,reference_id)
        VALUES(9007199254740993,${a.id},'ALLOCATION_RECEIVED','ALLOCATION:9007199254740995:ALLOCATION_RECEIVED:V1','Title','Message','ALLOCATION',9007199254740995) RETURNING id,reference_id`;
      assert.equal(row.id.toString(), '9007199254740993'); assert.equal(row.reference_id.toString(), '9007199254740995');
    });
    upgrade = await createDatabase(h, 'upgrade');
    await t.test('Historical stage #8 canonical and dedicated runtime profile remain verifiable (48 policies)', async () => {
      migrate(upgrade, 8); assert.equal((await history(upgrade.db)).stage, 8);
      const staged = stageSource(9);
      try {
        const { sql, binding } = renderQrRuntimeProfile({ count: 8, root: staged.directory,
          target: { host: '127.0.0.1', port: h.url.port, database: upgrade.name, username: 'notification_local_admin' }, adminRole: 'notification_local_admin' });
        executeProfile(h, upgrade, sql, { PGOPTIONS: '-c ips.qr_profile_target=' + binding });
      } finally { staged.close(); }
      assert.equal((await history(upgrade.db, true)).profile.policyCount, 48);
    });
    await t.test('Historical stage #9 dedicated runtime profile remains exact (52 policies)', async () => {
      migrate(upgrade, 9);
      const staged = stageSource(9);
      try {
        const { sql, binding } = renderQrRuntimeProfile({ count: 9, root: staged.directory,
          target: { host: '127.0.0.1', port: h.url.port, database: upgrade.name, username: 'notification_local_admin' }, adminRole: 'notification_local_admin' });
        executeProfile(h, upgrade, sql, { PGOPTIONS: '-c ips.qr_profile_target=' + binding });
      } finally { staged.close(); }
      assert.equal((await history(upgrade.db, true)).profile.policyCount, 52);
      await users(upgrade.db);
      await upgrade.db.$executeRaw`INSERT INTO public.asset_categories(category_code,category_name) VALUES('NOTIFY-BASE','Existing category')`;
      await upgrade.db.$executeRaw`INSERT INTO public.asset_models(category_id,model_name) SELECT id,'Existing model' FROM public.asset_categories`;
      await upgrade.db.$executeRaw`INSERT INTO public.assets(model_id,created_by,asset_code,asset_name) SELECT m.id,u.id,'NOTIFY-BASE','Existing asset' FROM public.asset_models m CROSS JOIN public.users u LIMIT 1`;
      await upgrade.db.$executeRaw`INSERT INTO public.asset_qr_codes(asset_id,token) SELECT id,'11111111-1111-4111-8111-111111111111'::uuid FROM public.assets`;
      await upgrade.db.$executeRaw`INSERT INTO public.asset_histories(asset_id,changed_by,event_type,new_value)
        SELECT a.id,u.id,'CREATED','Existing business history' FROM public.assets a CROSS JOIN public.users u LIMIT 1`;
      await upgrade.db.$executeRaw`INSERT INTO public.asset_transactions(transaction_code,transaction_type,status,created_by)
        SELECT 'NOTIFY-BASE-TICKET','ALLOCATION','DRAFT',id FROM public.users ORDER BY id LIMIT 1`;
      await upgrade.db.$executeRaw`INSERT INTO public.asset_transaction_items(transaction_id,asset_id)
        SELECT t.id,a.id FROM public.asset_transactions t CROSS JOIN public.assets a`;
      await upgrade.db.$executeRaw`INSERT INTO public.asset_spec_definitions(category_id,key,label,data_type)
        SELECT id,'baseline-spec','Existing specification','STRING' FROM public.asset_categories`;
      await upgrade.db.$executeRaw`INSERT INTO public.asset_specifications(asset_id,definition_id,value_text)
        SELECT a.id,d.id,'Existing value' FROM public.assets a CROSS JOIN public.asset_spec_definitions d`;
    });
    await t.test('Upgrade #9 -> #10 plus local profile preserves all 18 existing tables, data, QR UUIDs, sequences and security', async () => {
      const before = await baseSnapshot(upgrade.db);
      migrate(upgrade, 10);
      const sql = renderNotificationRuntimeProfile(profileArgs(h, upgrade));
      executeProfile(h, upgrade, sql);
      assert.equal(await upgrade.db.notification.count(), 0, 'No historical notification backfill');
      assert.deepEqual(await baseSnapshot(upgrade.db), before);
      const result = await history(upgrade.db, true);
      assert.equal(result.profile.pass, true); assert.equal(result.profile.policyCount, 55);
      assert.equal(result.profile.sharedDeploymentApproved, false);
      if (process.env.NOTIFICATION_EVIDENCE_DIR) writeFileSync(join(process.env.NOTIFICATION_EVIDENCE_DIR, 'stage10-profile.json'), JSON.stringify(result, null, 2));
      // Login is enabled only in this owned local cluster to exercise real credentials.
      await h.cluster.$executeRawUnsafe('ALTER ROLE ips_app_runtime_v1 LOGIN');
      const url = new URL(upgrade.url); url.username = 'ips_app_runtime_v1';
      runtime = new PrismaClient({ datasourceUrl: url.toString(), log: [] });
    });
    await t.test('Runtime is a real non-owner/NOSUPERUSER/NOBYPASSRLS connection without owner membership', async () => {
      const [identity] = await runtime.$queryRaw`SELECT current_user AS name,r.rolsuper,r.rolbypassrls,
        pg_has_role(current_user,'ips_migration_owner_v1','MEMBER') AS owner_member,
        c.relowner=(SELECT oid FROM pg_roles WHERE rolname=current_user) AS owns_table
        FROM pg_roles r CROSS JOIN pg_class c WHERE r.rolname=current_user AND c.oid='public.notifications'::regclass`;
      assert.deepEqual(identity, { name: 'ips_app_runtime_v1', rolsuper: false, rolbypassrls: false, owner_member: false, owns_table: false });
      const [u] = await upgrade.db.$queryRaw`SELECT id FROM public.users ORDER BY id LIMIT 1`;
      assert.equal((await insert(runtime, u.id, 'runtime')).length, 1);
      await runtime.$executeRaw`UPDATE public.notifications SET read_at=GREATEST(created_at,statement_timestamp()) WHERE read_at IS NULL`;
    });
    await t.test('Local preflight uses READ ONLY, verifies the actual data directory and reports no shared approval', async () => {
      const output = [];
      const env = { NOTIFICATION_REVIEW_DATABASE_URL: upgrade.url.toString(), NOTIFICATION_REVIEW_DATA_DIR: process.env.NOTIFICATION_TEST_DATA_DIR };
      assert.equal(await verifyNotificationLocal({ env, args: ['--profile'], log: value => output.push(JSON.parse(value)) }), 0);
      assert.equal(output[0].readOnly, true); assert.equal(output[0].stage, 10);
      assert.equal(output[0].profile.sharedDeploymentApproved, false);
      await assert.rejects(verifyNotificationLocal({ env: { ...env, NOTIFICATION_REVIEW_DATA_DIR: root }, args: ['--profile'] }), { code: 'LOCAL_TARGET_MISMATCH' });
    });
    await t.test('Runtime cannot mutate protected columns, delete, truncate, change policies or grant permissions', async () => {
      for (const column of ['id', 'recipient_id', 'actor_id', 'event_type', 'event_key', 'title', 'message', 'reference_type', 'reference_id', 'created_at'])
        await sqlState(() => runtime.$executeRawUnsafe(`UPDATE public.notifications SET ${column}=${column}`), '42501');
      for (const sql of ['DELETE FROM public.notifications', 'TRUNCATE public.notifications', 'ALTER TABLE public.notifications DISABLE ROW LEVEL SECURITY',
        'CREATE TABLE public.unreviewed_runtime(id bigint)'])
        await sqlState(() => runtime.$executeRawUnsafe(sql), '42501');
      // PostgreSQL may emit a warning rather than raise when no grant option is
      // available. Verify the security outcome, not a particular error surface.
      await runtime.$executeRawUnsafe('GRANT SELECT ON public.notifications TO anon');
      const [acl] = await upgrade.db.$queryRaw`SELECT has_table_privilege('anon','public.notifications','SELECT') AS granted`;
      assert.equal(acl.granted, false);
    });
    await t.test('PUBLIC, anon, authenticated, service_role, QR backfill and RBAC provisioner have no Notification privileges', async () => {
      for (const role of ['anon', 'authenticated', 'service_role', 'ips_qr_backfill_v1', 'ips_security_provisioner_v1']) {
        const [acl] = await upgrade.db.$queryRaw`SELECT has_table_privilege(${role},'public.notifications','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS any_table,
          has_any_column_privilege(${role},'public.notifications','SELECT,INSERT,UPDATE,REFERENCES') AS any_column,
          has_sequence_privilege(${role},'public.notifications_id_seq','USAGE,SELECT,UPDATE') AS any_sequence`;
        assert.equal(acl.any_table, false, role); assert.equal(acl.any_column, false, role); assert.equal(acl.any_sequence, false, role);
      }
      await upgrade.db.$executeRawUnsafe('ALTER ROLE anon LOGIN');
      const url = new URL(upgrade.url); url.username = 'anon';
      const anon = new PrismaClient({ datasourceUrl: url.toString(), log: [] });
      try { await sqlState(() => anon.$queryRaw`SELECT * FROM public.notifications`, '42501'); }
      finally { await anon.$disconnect(); }
    });
    await t.test('RLS denies rows and insert without policies even if anon table privileges are temporarily granted inside a rolled-back negative test', async () => {
      const [user] = await upgrade.db.$queryRaw`SELECT id FROM public.users ORDER BY id LIMIT 1`;
      await assert.rejects(upgrade.db.$transaction(async tx => {
        await tx.$executeRawUnsafe('GRANT SELECT,INSERT ON public.notifications TO anon');
        await tx.$executeRawUnsafe('SET LOCAL ROLE anon');
        assert.deepEqual(await tx.$queryRaw`SELECT * FROM public.notifications`, []);
        await tx.$executeRaw`INSERT INTO public.notifications(id,recipient_id,event_type,event_key,title,message,reference_type,reference_id)
          VALUES(99999,${user.id},'ALLOCATION_RECEIVED','ALLOCATION:25:ALLOCATION_RECEIVED:V1','Title','Message','ALLOCATION',25)`;
      }), error => error.code === 'P2010' && error.meta?.code === '42501' && /row-level security/i.test(error.meta?.message));
      assert.equal((await history(upgrade.db, true)).profile.pass, true);
    });
    const mutations = [
      ['history checksum', `UPDATE public._prisma_migrations SET checksum='changed' WHERE migration_name='${plan.names[0]}'`, 'HISTORY_CONFLICT'],
      ['unknown migration', `UPDATE public._prisma_migrations SET migration_name='unreviewed' WHERE migration_name='${plan.names[0]}'`, 'HISTORY_CONFLICT'],
      ['extra relation', 'CREATE TABLE public.unreviewed(id bigint)', 'CATALOG_DRIFT'],
      ['extra sequence', 'CREATE SEQUENCE public.unreviewed_sequence', 'CATALOG_DRIFT'],
      ['extra function', 'CREATE FUNCTION public.unreviewed() RETURNS int LANGUAGE sql AS $$ SELECT 1 $$', 'CATALOG_DRIFT'],
      ['constraint', 'ALTER TABLE public.notifications DROP CONSTRAINT notifications_read_at_check', 'NOTIFICATION_SECURITY_DRIFT'],
      ['index', 'DROP INDEX public.notifications_recipient_unread_idx', 'NOTIFICATION_SECURITY_DRIFT'],
      ['RLS', 'ALTER TABLE public.notifications DISABLE ROW LEVEL SECURITY', 'NOTIFICATION_SECURITY_DRIFT'],
      ['owner', 'ALTER TABLE public.notifications OWNER TO ips_app_runtime_v1', 'NOTIFICATION_SECURITY_DRIFT'],
      ['runtime BYPASSRLS', 'ALTER ROLE ips_app_runtime_v1 BYPASSRLS', 'NOTIFICATION_SECURITY_DRIFT'],
      ['policy', 'ALTER POLICY ips_notification_v1_runtime_update ON public.notifications WITH CHECK(false)', 'NOTIFICATION_SECURITY_DRIFT'],
      ['table ACL', 'GRANT SELECT ON public.notifications TO service_role', 'NOTIFICATION_SECURITY_DRIFT'],
      ['PUBLIC ACL', 'GRANT SELECT ON public.notifications TO PUBLIC', 'NOTIFICATION_SECURITY_DRIFT'],
      ['column ACL', 'GRANT UPDATE(title) ON public.notifications TO ips_app_runtime_v1', 'NOTIFICATION_SECURITY_DRIFT'],
      ['sequence ACL', 'GRANT USAGE ON SEQUENCE public.notifications_id_seq TO service_role', 'NOTIFICATION_SECURITY_DRIFT'],
      ['missing sequence USAGE', 'REVOKE USAGE ON SEQUENCE public.notifications_id_seq FROM ips_app_runtime_v1', 'NOTIFICATION_SECURITY_DRIFT'],
      ['function security', 'ALTER FUNCTION public.insert_asset_qr_code(bigint,uuid) SECURITY DEFINER', 'NOTIFICATION_SECURITY_DRIFT'],
      ['grant option', 'GRANT SELECT ON public.notifications TO ips_app_runtime_v1 WITH GRANT OPTION', 'NOTIFICATION_SECURITY_DRIFT'],
      ['default ACL', 'ALTER DEFAULT PRIVILEGES FOR ROLE ips_migration_owner_v1 IN SCHEMA public GRANT SELECT ON TABLES TO service_role', 'NOTIFICATION_SECURITY_DRIFT'],
      ['membership', 'GRANT ips_migration_owner_v1 TO ips_app_runtime_v1', 'NOTIFICATION_SECURITY_DRIFT']
    ];
    for (const [name, sql, code] of mutations) await t.test(`Fail closed on ${name} drift, without accepting a new baseline`, async () => {
      await assert.rejects(upgrade.db.$transaction(async tx => { await tx.$executeRawUnsafe(sql); await history(tx, true); }), { code });
      assert.equal((await history(upgrade.db, true)).profile.pass, true, 'Mutation must roll back');
    });
    await t.test('Local profile rerun is idempotent, does not rotate QR UUIDs or create notification backfill', async () => {
      const before = await baseSnapshot(upgrade.db);
      const rows = await upgrade.db.$queryRaw`SELECT * FROM public.notifications ORDER BY id`;
      executeProfile(h, upgrade, renderNotificationRuntimeProfile(profileArgs(h, upgrade)));
      assert.deepEqual(await baseSnapshot(upgrade.db), before);
      assert.deepEqual(await upgrade.db.$queryRaw`SELECT * FROM public.notifications ORDER BY id`, rows);
      assert.equal((await history(upgrade.db, true)).profile.pass, true);
    });
  } finally {
    if (runtime) await runtime.$disconnect();
    if (upgrade) await upgrade.close(); if (fresh) await fresh.close();
    await h.cluster.$disconnect();
  }
});
