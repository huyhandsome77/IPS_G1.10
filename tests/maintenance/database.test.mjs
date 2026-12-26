import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Prisma } from '@prisma/client';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import '../allocation/register.mjs';
import { createRequire } from 'node:module';
import { startCluster, database, migrate, seed, snapshot, state, nativeStates, psql, root, evidence, readManifest, manifestWrite } from './fixture.mjs';
import { stageSource } from '../notifications/helpers.mjs';
import { renderQrRuntimeProfile } from '../../scripts/prepare-qr-runtime-profile.mjs';
import { notificationProfileExpectations, NOTIFICATION_TABLES } from '../../prisma/notification-deployment-safety.mjs';
import { readSecurityProfile } from '../../scripts/inspect-database-security-profile.mjs';
import { readQrCatalog, fingerprintQrCatalog } from '../../prisma/qr-catalog.mjs';
import { MAINTENANCE_TABLES, MAINTENANCE_NEW_TABLES, loadMaintenanceMigrationPlan,
  readMaintenanceExtraCatalog, inspectMaintenanceHistory, verifyHistoricalRuntime } from '../../prisma/maintenance-deployment-safety.mjs';
import { renderMaintenanceRuntimeProfile } from '../../scripts/prepare-maintenance-runtime-profile.mjs';
import { verifyMaintenanceLocal } from '../../scripts/verify-maintenance-local.mjs';

// Identifiers come only from this test, values always use bound parameters.
const insert = async (db, table, values) => (await db.$queryRaw(Prisma.sql`INSERT INTO public.${Prisma.raw(table)}
 (${Prisma.join(Object.keys(values).map(k => Prisma.raw(k)))}) VALUES (${Prisma.join(Object.entries(values).map(([k, v]) =>
   ['checklist', 'measurements', 'before_data', 'after_data'].includes(k) ? Prisma.sql`${v}::jsonb` : v))}) RETURNING *`))[0];
const text = value => JSON.stringify(value, (_, v) => typeof v === 'bigint' ? v.toString() : v);
const digest = value => fingerprintQrCatalog({ snapshot: [text(value)] }).snapshot.sha256;
const capture = process.env.MAINTENANCE_CAPTURE_REVIEW === 'isolated-catalog-capture';
const require = createRequire(import.meta.url);
const { databaseGrantSource } = require('../../src/lib/security/database-grants.ts');
let counter = 0;

test('Maintenance foundation: native PostgreSQL fresh/upgrade, constraints, concurrency and non-owner security', { timeout: 300000 }, async t => {
  const h = await startCluster(), clients = [], evidenceRows = [], plan = loadMaintenanceMigrationPlan(root);
  let fresh, upgrade;
  const record = (name, detail) => evidenceRows.push({ name, ...detail });
  try {
    fresh = await database(h, 'fresh'); clients.push(fresh.db);
    await t.test('Fresh #1-#11 migration: seven empty tables, identity, DATE, RLS and native Prisma mapping', async () => {
      const output = migrate(fresh, 11);
      assert.match(output, /20261222173120_add_maintenance_foundation/);
      const catalog = await readQrCatalog(fresh.db, MAINTENANCE_TABLES);
      const extra = await readMaintenanceExtraCatalog(fresh.db);
      assert.equal(catalog.tables.length, 26);
      for (const table of MAINTENANCE_NEW_TABLES) {
        assert.equal(catalog.tables.find(r => r.relname === table).relrowsecurity, true);
        assert.equal(catalog.columns.find(r => r.relname === table && r.attname === 'id').attidentity, 'd');
        assert.equal(extra.sequences.find(r => r.table_name === table).deptype, 'i');
        assert.equal((await fresh.db.$queryRawUnsafe(`SELECT count(*)::int AS n FROM public.${table}`))[0].n, 0);
      }
      assert.equal(catalog.columns.find(r => r.relname === 'maintenance_periods' && r.attname === 'due_date').type, 'date');
      if (capture) { const manifest = readManifest(); manifest.baselines = { 11: fingerprintQrCatalog(catalog) };
        manifest.extraCatalog = extra; manifestWrite(manifest); }
      record('fresh', { migrations: 11, tableCount: catalog.tables.length, structural: fingerprintQrCatalog(catalog), output });
    });
    await t.test('Maintenance inspector retains exact native historical stages #8/#9/#10 without weakening old runners', async () => {
      const historical = await database(h, 'historical'); clients.push(historical.db);
      for (const stage of [8, 9, 10]) {
        migrate(historical, stage);
        const result = await inspectMaintenanceHistory(historical.db, plan);
        assert.equal(result.stage, stage); assert.equal(result.pending.length, 11 - stage);
        record('historical-stage-' + stage, { stage, pending: result.pending });
      }
    });
    upgrade = await database(h, 'upgrade'); clients.push(upgrade.db);
    migrate(upgrade, 9);
    const staged = stageSource(9);
    try {
      const { sql, binding } = renderQrRuntimeProfile({ count: 9, root: staged.directory, adminRole: 'maintenance_local_admin',
        target: { host: '127.0.0.1', port: '54329', database: upgrade.name, username: 'maintenance_local_admin' } });
      psql(h, upgrade.name, `SET ips.qr_profile_target='${binding}';\n` + sql);
    } finally { staged.close(); }
    migrate(upgrade, 10);
    // Test-only setup of the unchanged pinned #10 delta on the independently
    // fingerprinted Maintenance cluster. Old Notification target guards are intact.
    const { spec } = notificationProfileExpectations();
    psql(h, upgrade.name, `BEGIN; ALTER TABLE public.notifications OWNER TO ${spec.owner};
      GRANT SELECT,INSERT ON public.notifications TO ${spec.runtime};
      GRANT UPDATE(read_at) ON public.notifications TO ${spec.runtime};
      GRANT USAGE ON SEQUENCE public.notifications_id_seq TO ${spec.runtime};
      ${spec.policies.map(p => `CREATE POLICY ${p.name} ON public.notifications FOR ${p.command} TO ${spec.runtime}${p.using === null ? '' : ` USING (${p.using})`}${p.withCheck === null ? '' : ` WITH CHECK (${p.withCheck})`};`).join('\n')}
      COMMIT;`);
    await verifyHistoricalRuntime(upgrade.db);
    await h.admin.$executeRawUnsafe('ALTER ROLE ips_app_runtime_v1 LOGIN');
    for (const role of ['anon', 'authenticated', 'service_role', 'ips_qr_backfill_v1', 'ips_security_provisioner_v1'])
      await h.admin.$executeRawUnsafe(`ALTER ROLE ${role} LOGIN`);
    const f = await seed(upgrade.db), authId = randomUUID();
    await upgrade.db.$executeRaw`INSERT INTO auth.users(id) VALUES(${authId}::uuid)`;
    await upgrade.db.$executeRaw`UPDATE public.users SET auth_user_id=${authId}::uuid WHERE id=${f.user}`;
    await upgrade.db.$queryRaw`SELECT * FROM public.insert_asset_qr_code(${f.assets[0]},${randomUUID()}::uuid)`;
    const role = await upgrade.db.role.create({ data: { roleCode: 'NVKT', roleName: 'Fixture NVKT' } });
    const permission = await upgrade.db.permission.create({ data: { permissionCode: 'asset.read', permissionName: 'Fixture read' } });
    const membership = await upgrade.db.userRole.create({ data: { userId: f.user, roleId: role.id } });
    const rp = await upgrade.db.rolePermission.create({ data: { roleId: role.id, permissionId: permission.id } });
    await upgrade.db.permissionScopeGrant.create({ data: { userRoleId: membership.id, rolePermissionId: rp.id, roleId: role.id, scopeType: 'ALL' } });
    for (const type of ['ALLOCATION', 'TRANSFER', 'RECOVERY']) {
      const header = await upgrade.db.assetTransaction.create({ data: { transactionCode: 'MAINT-' + type,
        transactionType: type, status: 'DRAFT', createdBy: f.user, allocationType: type === 'ALLOCATION' ? 'INDIVIDUAL' : null,
        items: { create: { assetId: f.assets[0] } } } });
      await upgrade.db.notification.create({ data: { recipientId: f.user, actorId: f.user, eventType: type + '_RECEIVED',
        eventKey: `${type}:${header.id}:${type}_RECEIVED:V1`, title: 'Fixture notification', message: 'Fixture', referenceType: type, referenceId: header.id } });
    }
    await upgrade.db.assetHistory.create({ data: { assetId: f.assets[0], eventType: 'CREATED', changedBy: f.user } });
    const before = await snapshot(upgrade.db, NOTIFICATION_TABLES), securityBefore = await readSecurityProfile(upgrade.db, NOTIFICATION_TABLES);
    const catalogBefore = await readQrCatalog(upgrade.db, NOTIFICATION_TABLES);
    const historyBefore = await upgrade.db.$queryRaw`SELECT * FROM public._prisma_migrations ORDER BY migration_name`;
    await t.test('Upgrade #10->#11 preserves all old rows, PK/FK, QR UUID, Auth mapping, RBAC, business/Notification history, sequences and security', async () => {
      migrate(upgrade, 11);
      assert.deepEqual(await snapshot(upgrade.db, NOTIFICATION_TABLES), before);
      assert.deepEqual(await readSecurityProfile(upgrade.db, NOTIFICATION_TABLES), securityBefore);
      assert.deepEqual(await readQrCatalog(upgrade.db, NOTIFICATION_TABLES), catalogBefore);
      const historyAfter = await upgrade.db.$queryRaw`SELECT * FROM public._prisma_migrations ORDER BY migration_name`;
      assert.deepEqual(historyAfter.slice(0, 10), historyBefore);
      record('upgrade', { from: 10, to: 11, tablesCompared: NOTIFICATION_TABLES.length,
        rowsAndSequenceHashBefore: digest(before), rowsAndSequenceHashAfter: digest(await snapshot(upgrade.db, NOTIFICATION_TABLES)),
        historicalSecurityPreserved: true, historicalStructurePreserved: true, migrationRowsPreserved: true });
    });
    await verifyHistoricalRuntime(upgrade.db);
    psql(h, upgrade.name, renderMaintenanceRuntimeProfile({ database: upgrade.name, port: 54329, dataDirectory: h.directory, adminRole: 'maintenance_local_admin' }));
    const runtime = upgrade.role('ips_app_runtime_v1'); clients.push(runtime);
    await t.test('Fresh structural stage is deny-by-default before applying any runtime profile', async () => {
      const freshRuntime = fresh.role('ips_app_runtime_v1'); clients.push(freshRuntime);
      for (const table of MAINTENANCE_NEW_TABLES) {
        await assert.rejects(freshRuntime.$queryRawUnsafe(`SELECT * FROM public.${table}`), state('42501'));
        await assert.rejects(freshRuntime.$queryRawUnsafe(`SELECT nextval('public.${table}_id_seq')`), state('42501'));
      }
    });
    const security = await readSecurityProfile(upgrade.db, MAINTENANCE_TABLES);
    if (capture) {
      const manifest = readManifest(); manifest.runtimePolicies = security.policies.filter(p => p.tablename.startsWith('maintenance_'));
      assert.equal(manifest.runtimePolicies.length, 16);
      const pinned = { ...security }; delete pinned.session; manifest.runtimeSecurity = pinned;
      manifest.status = 'ISOLATED_CAPTURE_REVIEWED_BY_NATIVE_TESTS'; manifestWrite(manifest);
    }
    const addPlan = (db, asset = f.assets[0], extra = {}) => insert(db, 'maintenance_plans', {
      asset_id: asset, plan_code: 'BT-' + (++counter), name: 'Maintenance fixture', created_by: f.user, updated_by: f.user, ...extra });
    const addRevision = (db, p, extra = {}) => insert(db, 'maintenance_plan_revisions', {
      plan_id: p.id, revision_no: 1, effective_sequence_no: 1, first_occurrence_index: 1,
      anchor_date: new Date('2027-01-01Z'), interval_value: 1, interval_unit: 'MONTH', effective_from: new Date('2027-01-02Z'),
      checklist: '[{"key":"inspect","label":"Inspect","required":true}]', reason: 'Fixture', created_by: f.user, ...extra });
    const addPeriod = (db, p, r, extra = {}) => insert(db, 'maintenance_periods', {
      plan_id: p.id, asset_id: p.asset_id, revision_id: r.id, occurrence_index: 1, sequence_no: 1,
      period_code: 'KY-' + (++counter), due_date: new Date('2027-02-01Z'), checklist: '[{"key":"inspect"}]', ...extra });
    const addWork = (db, p, extra = {}) => insert(db, 'maintenance_works', {
      asset_id: p.asset_id, work_code: 'CV-' + (++counter), source: 'PERIODIC', period_id: p.id,
      due_date: p.due_date, checklist: '[{"key":"inspect"}]', ...extra });
    const addPause = (db, p, extra = {}) => insert(db, 'maintenance_pauses', { plan_id: p.id, paused_by: f.user, reason: 'Fixture pause', ...extra });
    const p = await addPlan(runtime), r = await addRevision(runtime, p), period = await addPeriod(runtime, p, r);
    await t.test('Non-owner Prisma create/read mapping and native composite FK work with overlapping scalar fields', async () => {
      assert.equal((await runtime.maintenancePeriod.findUnique({ where: { id: period.id }, include: { plan: true, revision: true } })).plan.assetId, p.asset_id);
      const mapped = await runtime.maintenanceAuditLog.create({ data: { assetId: p.asset_id, planId: p.id,
        entityType: 'PLAN', entityId: p.id, action: 'CREATE_PLAN', actorId: f.user } });
      assert.equal(typeof mapped.id, 'bigint');
      assert.equal((await runtime.maintenancePlan.findUnique({ where: { id: p.id } })).lockVersion, 1n);
    });
    await t.test('Duplicate open plan rejected; an ENDED plan permits a new plan without deleting history', async () => {
      await assert.rejects(addPlan(runtime), state('23505'));
      const old = await addPlan(upgrade.db, f.assets[1], { status: 'ENDED', ended_at: new Date('2028-01-01Z'), end_reason: 'Fixture' });
      const newer = await addPlan(runtime, f.assets[1]);
      assert.notEqual(old.id, newer.id); assert.equal((await runtime.maintenancePlan.findUnique({ where: { id: old.id } })).status, 'ENDED');
    });
    const other = await runtime.maintenancePlan.findFirst({ where: { assetId: f.assets[1], status: 'ACTIVE' } });
    const otherPlan = { id: other.id, asset_id: other.assetId }, otherRevision = await addRevision(runtime, otherPlan);
    await t.test('Revision number, global sequence, local occurrence and applicable due date are native unique constraints', async () => {
      await assert.rejects(addRevision(runtime, p), state('23505'));
      await assert.rejects(addPeriod(runtime, p, r, { occurrence_index: 2 }), state('23505'));
      await assert.rejects(addPeriod(runtime, p, r, { sequence_no: 2, due_date: new Date('2027-03-01Z') }), state('23505'));
      await assert.rejects(addPeriod(runtime, p, r, { sequence_no: 2, occurrence_index: 2 }), state('23505'));
    });
    await t.test('Cross-plan revision and cross-asset plan/period/inspection references return native 23503', async () => {
      await assert.rejects(addPeriod(runtime, p, otherRevision, { sequence_no: 3, occurrence_index: 3, due_date: new Date('2027-04-01Z') }), state('23503'));
      await assert.rejects(addPeriod(runtime, p, r, { asset_id: f.assets[2], sequence_no: 3, occurrence_index: 3, due_date: new Date('2027-04-01Z') }), state('23503'));
      await assert.rejects(addWork(upgrade.db, period, { asset_id: f.assets[2] }), state('23503'));
      const inspection = await insert(upgrade.db, 'maintenance_inspections', { asset_id: f.assets[2], observed_at: new Date('2026-12-23Z'), observation: 'Fixture', finding: 'MAINTENANCE_NEEDED', created_by: f.user });
      await assert.rejects(addWork(upgrade.db, period, { period_id: null, source: 'CONDITION', inspection_id: inspection.id }), state('23503'));
      assert.ok((await addWork(upgrade.db, period, { asset_id: inspection.asset_id, period_id: null, source: 'CONDITION', inspection_id: inspection.id })).id > 0n);
    });
    await t.test('State/source/interval/positive-ID/JSON/date constraints reject invalid rows with native 23514', async () => {
      for (const extra of [{ interval_value: 0 }, { interval_value: 1001 }, { interval_unit: 'HOUR' }, { revision_no: 0 }, { checklist: '{}' }])
        await assert.rejects(addRevision(upgrade.db, p, { revision_no: 4, ...extra }), state('23514'), text(extra));
      // Native literals avoid the legacy JS parser interpreting '0000-01-01Z'
      // as year 2000. This verifies the physical DATE domain, not API parsing.
      await assert.rejects(upgrade.db.$executeRaw`UPDATE public.maintenance_plan_revisions SET anchor_date=DATE '0001-01-01'-INTERVAL '1 year' WHERE id=${r.id}`, state('23514'));
      await assert.rejects(upgrade.db.$executeRaw`UPDATE public.maintenance_plan_revisions SET anchor_date=DATE '10000-01-01' WHERE id=${r.id}`, state('23514'));
      for (const extra of [{ source: 'CONDITION' }, { source: 'OTHER' }, { source: 'PERIODIC', period_id: null }, { status: 'COMPLETED' }, { status: 'CANCELLED' }, { assigned_to: f.user }, { asset_id: 0n }])
        await assert.rejects(addWork(upgrade.db, period, extra), state('23514'));
      await assert.rejects(addPlan(upgrade.db, f.assets[4], { status: 'ENDED' }), state('23514'));
      await assert.rejects(addPeriod(upgrade.db, p, r, { status: 'COMPLETED', sequence_no: 20, occurrence_index: 20, due_date: new Date('2028-01-01Z') }), state('23514'));
    });
    await t.test('Open pause uniqueness and resume metadata constraints preserve real history', async () => {
      const pause = await addPause(runtime, p);
      await assert.rejects(addPause(runtime, p), state('23505'));
      await assert.rejects(upgrade.db.$executeRaw`UPDATE public.maintenance_pauses SET resumed_by=${f.user} WHERE id=${pause.id}`, state('23514'));
      await assert.rejects(upgrade.db.$executeRaw`UPDATE public.maintenance_pauses SET resumed_by=${f.user},resumed_at=paused_at-interval '1 second' WHERE id=${pause.id}`, state('23514'));
      await runtime.$executeRaw`UPDATE public.maintenance_pauses SET resumed_by=${f.user},resumed_at=GREATEST(paused_at,statement_timestamp()) WHERE id=${pause.id}`;
      assert.equal(await runtime.$executeRaw`UPDATE public.maintenance_pauses SET resumed_at=statement_timestamp() WHERE id=${pause.id}`, 0);
    });
    let work;
    await t.test('Only one live work; cancellation retains history; FK restrict prevents parent deletion', async () => {
      work = await addWork(runtime, period);
      await assert.rejects(addWork(runtime, period), state('23505'));
      await runtime.$executeRaw`UPDATE public.maintenance_works SET status='CANCELLED',cancelled_by=${f.user},cancelled_at=statement_timestamp(),cancel_reason='Fixture',updated_at=statement_timestamp() WHERE id=${work.id}`;
      assert.equal((await runtime.maintenanceWork.findUnique({ where: { id: work.id } })).status, 'CANCELLED');
      assert.equal((await runtime.maintenancePeriod.findUnique({ where: { id: period.id } })).status, 'OPEN');
      // Owner-only fixture demonstrates the unique constraint allows an explicitly
      // created replacement; no automatic replacement workflow is implemented.
      await addWork(upgrade.db, period);
      await assert.rejects(upgrade.db.$executeRaw`DELETE FROM public.maintenance_periods WHERE id=${period.id}`, state('23503'));
      assert.equal(await runtime.$executeRaw`UPDATE public.maintenance_works SET due_date=due_date+1 WHERE id=${work.id}`, 0);
    });
    await t.test('All new tables enforce ACL/RLS: immutable columns/history, DELETE/TRUNCATE/DDL and inspection access denied', async () => {
      const [identity] = await runtime.$queryRaw`SELECT current_user AS role,r.rolsuper,r.rolbypassrls,
        pg_has_role(current_user,'ips_migration_owner_v1','MEMBER') AS owner_member FROM pg_roles r WHERE r.rolname=current_user`;
      assert.deepEqual(identity, { role: 'ips_app_runtime_v1', rolsuper: false, rolbypassrls: false, owner_member: false });
      const previous = await snapshot(upgrade.db, MAINTENANCE_NEW_TABLES);
      for (const sql of [
        'UPDATE public.maintenance_plan_revisions SET reason=reason', 'UPDATE public.maintenance_audit_logs SET action=action',
        'UPDATE public.maintenance_plans SET id=id', 'UPDATE public.maintenance_periods SET sequence_no=sequence_no',
        'UPDATE public.maintenance_works SET asset_id=asset_id', 'UPDATE public.maintenance_works SET assigned_to=assigned_to',
        'DELETE FROM public.maintenance_plans', 'TRUNCATE public.maintenance_works',
        'CREATE TABLE public.maintenance_intrusion(id bigint)', 'ALTER TABLE public.maintenance_plans ADD COLUMN intrusion int',
        'DROP TABLE public.maintenance_inspections', 'SELECT * FROM public.maintenance_inspections',
        "SELECT nextval('public.maintenance_inspections_id_seq')"
      ]) await assert.rejects(runtime.$queryRawUnsafe(sql), state('42501'), sql);
      // PostgreSQL may warn/no-op rather than error on GRANT without grant option.
      // Prove no privilege is conveyed and the catalog/data remains unchanged.
      await runtime.$executeRawUnsafe('GRANT SELECT ON public.maintenance_plans TO anon');
      const [granted] = await upgrade.db.$queryRaw`SELECT has_table_privilege('anon','public.maintenance_plans','SELECT') AS allowed`;
      assert.equal(granted.allowed, false);
      // History rows deliberately have no lock-only UPDATE grant.
      await assert.rejects(runtime.$queryRaw`SELECT * FROM public.maintenance_plan_revisions FOR UPDATE`, state('42501'));
      for (const table of MAINTENANCE_NEW_TABLES) {
        await assert.rejects(runtime.$executeRawUnsafe(`DELETE FROM public.${table}`), state('42501'));
        await assert.rejects(runtime.$executeRawUnsafe(`TRUNCATE public.${table}`), state('42501'));
        await assert.rejects(runtime.$executeRawUnsafe(`UPDATE public.${table} SET id=id`), state('42501'));
      }
      assert.deepEqual(await snapshot(upgrade.db, MAINTENANCE_NEW_TABLES), previous);
      record('runtimeIdentity', identity);
    });
    await t.test('Client, service, QR backfill and provisioner roles have no Maintenance/sequence access', async () => {
      for (const roleName of ['anon', 'authenticated', 'service_role', 'ips_qr_backfill_v1', 'ips_security_provisioner_v1']) {
        const client = upgrade.role(roleName); clients.push(client);
        await assert.rejects(client.$queryRaw`SELECT * FROM public.maintenance_plans`, state('42501'));
        await assert.rejects(client.$queryRaw`SELECT nextval('public.maintenance_plans_id_seq')`, state('42501'));
        const [effective] = await upgrade.db.$queryRaw`SELECT has_table_privilege(${roleName},'public.maintenance_plans','SELECT,INSERT,UPDATE,DELETE,TRUNCATE') AS allowed`;
        assert.equal(effective.allowed, false);
      }
    });
    await t.test('Terminal period/plan policies deny rewrites and insertion of unsupported states', async () => {
      const terminal = await addPeriod(upgrade.db, p, r, { sequence_no: 7, occurrence_index: 7, due_date: new Date('2027-08-01Z'), status: 'NOT_APPLICABLE' });
      assert.equal(await runtime.$executeRaw`UPDATE public.maintenance_periods SET due_date=due_date+1 WHERE id=${terminal.id}`, 0);
      const ended = await upgrade.db.maintenancePlan.findFirst({ where: { status: 'ENDED' } });
      assert.equal(await runtime.$executeRaw`UPDATE public.maintenance_plans SET name='Changed' WHERE id=${ended.id}`, 0);
      await assert.rejects(addWork(runtime, period, { source: 'CONDITION', period_id: null, inspection_id: 1n }), state('42501'));
      await assert.rejects(addPeriod(runtime, p, r, { status: 'NOT_APPLICABLE', sequence_no: 8, occurrence_index: 8, due_date: new Date('2027-09-01Z') }), state('42501'));
    });
    await t.test('Three Maintenance permissions use real locked grant chain; inactive/revoked/expired edges fail closed', async () => {
      const now = new Date('2000-01-01Z');
      const auth = randomUUID(); await upgrade.db.$executeRaw`INSERT INTO auth.users(id) VALUES(${auth}::uuid)`;
      const user = await upgrade.db.user.create({ data: { fullName: 'Grant fixture', email: 'grant@example.invalid', username: 'grant-fixture', authUserId: auth } });
      const ur = await upgrade.db.userRole.create({ data: { userId: user.id, roleId: role.id, createdAt: now } });
      for (const code of ['maintenance.read', 'maintenance.plan.manage', 'maintenance.progress.read']) {
        const permissionRow = await upgrade.db.permission.create({ data: { permissionCode: code, permissionName: code } });
        const edge = await upgrade.db.rolePermission.create({ data: { roleId: role.id, permissionId: permissionRow.id, createdAt: now } });
        const grant = await upgrade.db.permissionScopeGrant.create({ data: { roleId: role.id, userRoleId: ur.id, rolePermissionId: edge.id, scopeType: 'ALL', createdAt: now } });
        assert.equal((await databaseGrantSource.load(runtime, user.id, code)).length, 1);
        for (const [table, id] of [['permission_scope_grants', grant.id], ['user_roles', ur.id], ['role_permissions', edge.id]]) {
          for (const column of ['is_active', 'revoked_at', 'expires_at']) {
            const bad = column === 'is_active' ? false : new Date('2001-01-01Z');
            await upgrade.db.$executeRaw(Prisma.sql`UPDATE public.${Prisma.raw(table)} SET ${Prisma.raw(column)}=${bad} WHERE id=${id}`);
            assert.equal((await databaseGrantSource.load(runtime, user.id, code)).length, 0, `${code}:${table}:${column}`);
            await upgrade.db.$executeRaw(Prisma.sql`UPDATE public.${Prisma.raw(table)} SET ${Prisma.raw(column)}=${column === 'is_active' ? true : null} WHERE id=${id}`);
          }
        }
        for (const [table, id] of [['users', user.id], ['roles', role.id], ['permissions', permissionRow.id]]) {
          await upgrade.db.$executeRaw(Prisma.sql`UPDATE public.${Prisma.raw(table)} SET is_active=false WHERE id=${id}`);
          assert.equal((await databaseGrantSource.load(runtime, user.id, code)).length, 0);
          await upgrade.db.$executeRaw(Prisma.sql`UPDATE public.${Prisma.raw(table)} SET is_active=true WHERE id=${id}`);
        }
        assert.equal((await databaseGrantSource.load(runtime, user.id, code)).length, 1);
      }
    });
    // A held successful insert and a distinct blocked backend establish real
    // overlap. Commit is released only after pg_blocking_pids proves contention.
    async function race(name, create) {
      const a = upgrade.role('ips_app_runtime_v1'), b = upgrade.role('ips_app_runtime_v1'); clients.push(a, b);
      let release, ready;
      const held = new Promise(resolve => { release = resolve; }), started = new Promise(resolve => { ready = resolve; });
      const winner = a.$transaction(async tx => { const row = await create(tx); ready(); await held; return row; }, { timeout: 15000 });
      await started;
      let pid;
      const loser = b.$transaction(async tx => { [pid] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid`; return create(tx); }, { timeout: 15000 });
      const result = loser.then(() => ({ pass: false }), e => ({ pass: state('23505')(e), code: e.meta?.code }));
      let observed;
      try {
        const deadline = Date.now() + 8000;
        while (Date.now() < deadline) {
          if (pid) { const [row] = await upgrade.db.$queryRaw`SELECT pg_backend_pid() AS observer,pid,wait_event_type,pg_blocking_pids(pid) AS blockers FROM pg_stat_activity WHERE pid=${pid.pid}`;
            if (row?.wait_event_type === 'Lock' && row.blockers.length) { observed = row; break; } }
          await new Promise(resolve => setTimeout(resolve, 10));
        }
        assert.ok(observed, 'Separate backend lock contention must be observed');
      } finally { release(); }
      await winner; const failure = await result; assert.equal(failure.pass, true);
      record(name, { ...observed, losingSqlState: failure.code, overlapProven: true });
    }
    await t.test('Concurrent plan insert: distinct blocked backend, one row, loser 23505', async () => {
      await race('race-plan', db => addPlan(db, f.assets[2]));
      assert.equal(await runtime.maintenancePlan.count({ where: { assetId: f.assets[2], status: 'ACTIVE' } }), 1);
    });
    await t.test('Concurrent period insert: distinct blocked backend, one global coordinate', async () => {
      await race('race-period', db => addPeriod(db, p, r, { sequence_no: 11, occurrence_index: 11, due_date: new Date('2027-12-01Z') }));
      assert.equal(await runtime.maintenancePeriod.count({ where: { planId: p.id, sequenceNo: 11 } }), 1);
    });
    await t.test('Concurrent work insert: distinct blocked backend, one non-cancelled work', async () => {
      const racePeriod = await addPeriod(runtime, p, r, { sequence_no: 12, occurrence_index: 12, due_date: new Date('2028-01-01Z') });
      await race('race-work', db => addWork(db, racePeriod));
      assert.equal(await runtime.maintenanceWork.count({ where: { periodId: racePeriod.id } }), 1);
    });
    await t.test('Concurrent pause insert: distinct blocked backend, one open record', async () => {
      await race('race-pause', db => addPause(db, p));
      assert.equal(await runtime.maintenancePause.count({ where: { planId: p.id, resumedAt: null } }), 1);
    });
    await t.test('Technical failure rolls back local plan/revision/audit transaction (not workflow acceptance)', async () => {
      const old = await runtime.maintenancePlan.count();
      await assert.rejects(runtime.$transaction(async tx => { const pp = await addPlan(tx, f.assets[4]); await addRevision(tx, pp); throw Error('Injected fixture failure'); }), /Injected fixture failure/);
      assert.equal(await runtime.maintenancePlan.count(), old);
    });
    await t.test('Exact stage #11 structural/runtime verification succeeds; read-only CLI equivalent matches', async () => {
      assert.equal((await inspectMaintenanceHistory(fresh.db, plan)).stage, 11);
      const result = await verifyMaintenanceLocal({ env: { MAINTENANCE_REVIEW_DATABASE_URL: upgrade.url.toString(), MAINTENANCE_REVIEW_DATA_DIR: h.directory } });
      assert.deepEqual(result, { stage: 11, pending: [], pass: true, sharedDeploymentApproved: false, policies: 71 });
      record('verified', result);
    });
    await t.test('Unknown history, checksum, catalog and extra permissive policy drift fail closed', async () => {
      for (const mutation of [
        async tx => { await tx.$executeRaw`UPDATE public._prisma_migrations SET checksum='invalid' WHERE migration_name='20261219080000_add_notifications'`; },
        async tx => { await tx.$executeRaw`INSERT INTO public._prisma_migrations(id,checksum,migration_name,finished_at) VALUES('unknown','unknown','20261224000000_unknown',now())`; },
        async tx => { await tx.$executeRawUnsafe('CREATE TABLE public.maintenance_intrusion(id bigint)'); },
        async tx => { await tx.$executeRawUnsafe('ALTER TABLE public.maintenance_plans ADD COLUMN intrusion int'); },
        async tx => { await tx.$executeRawUnsafe('CREATE POLICY intrusion ON public.maintenance_inspections FOR SELECT TO ips_app_runtime_v1 USING(true)'); }
      ]) {
        await assert.rejects(upgrade.db.$transaction(async tx => { await mutation(tx);
          await assert.rejects(inspectMaintenanceHistory(tx, plan, { runtimeProfile: true }), e => ['HISTORY_CONFLICT', 'CATALOG_DRIFT', 'MAINTENANCE_SECURITY_DRIFT'].includes(e.code));
          throw Error('Rollback diagnostic'); }), /Rollback diagnostic/);
      }
      assert.equal((await inspectMaintenanceHistory(upgrade.db, plan, { runtimeProfile: true })).pass, true);
    });
    const [version] = await h.admin.$queryRaw`SELECT version() AS postgres,current_setting('data_directory') AS data_directory`;
    writeFileSync(join(evidence, 'catalog-verification.json'), text({ at: new Date().toISOString(), node: process.version,
      prisma: Prisma.prismaVersion.client, ...version, host: '127.0.0.1', port: 54329,
      migrationIdentity: 'maintenance_local_admin', runtimeIdentity: 'ips_app_runtime_v1', results: evidenceRows,
      runtimeSecurity: security, observedSqlStateCounts: nativeStates }) + '\n');
  } finally {
    await Promise.allSettled(clients.map(db => db.$disconnect()));
    await h.close();
  }
});
