import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { Prisma } from '@prisma/client';
import { fixture, checklist, expectCode, deferred, waitForBlock, MaintenancePlanService, MaintenancePlanRepository,
  MaintenanceAuditRepository, MaintenanceGenerationService, cal, mapper, evidence } from './plan-core.fixture.mjs';

test('Maintenance plan core: approved non-owner profile smoke', { timeout: 180000 }, async () => {
  const f = await fixture();
  try {
    const asset = await f.asset();
    const plan = await f.service.createPlan(f.actor, await f.input(asset.id));
    assert.equal(plan.version, '1');
    assert.equal(await f.owner.maintenancePeriod.count({ where: { planId: BigInt(plan.id) } }), 8);
    assert.equal(await f.owner.maintenanceWork.count({ where: { period: { planId: BigInt(plan.id) } } }), 8);
    const listed = await f.service.listPlans(f.actor, {}); assert.equal(listed.pagination.total, 1);
    const detail = await f.service.getPlanDetail(f.actor, BigInt(plan.id), { include: 'asset' });
    assert.equal(detail.asset.id, asset.id.toString()); assert.deepEqual(detail.checklist, checklist);
    const renamed = await f.service.updatePlan(f.actor, BigInt(plan.id), { name: 'Đổi tên', reason: 'Fixture', expectedVersion: '1', expectedRevisionNo: 1 });
    assert.equal(renamed.version, '2');
    const changed = await f.service.updatePlan(f.actor, BigInt(plan.id), { intervalValue: 2, reason: 'Fixture', expectedVersion: '2', expectedRevisionNo: 1 });
    assert.equal(changed.version, '3'); assert.equal(changed.revisionNo, 2);
  } finally { await f.close(); }
});

const tables = ['maintenance_plans', 'maintenance_plan_revisions', 'maintenance_periods', 'maintenance_works', 'maintenance_pauses', 'maintenance_audit_logs', 'maintenance_inspections'];
async function snapshot(db) {
  const out = {};
  for (const table of tables) out[table] = (await db.$queryRaw(Prisma.sql`SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY id),'[]'::jsonb)::text AS value FROM public.${Prisma.raw(table)} t`))[0].value;
  return out;
}
const patch = (extra, version = '1', revisionNo = 1) => ({ reason: 'Fixture', expectedVersion: version, expectedRevisionNo: revisionNo, ...extra });

test('Maintenance core native matrix', { timeout: 300000 }, async t => {
  const f = await fixture(), owner = f.owner, repo = new MaintenancePlanRepository(), audit = new MaintenanceAuditRepository(), races = [];
  const run = async (name, fn) => { let failed; await t.test(name, async () => { try { await fn(); } catch (e) { failed = e; throw e; } }); if (failed) throw failed; };
  async function create(distance = 8, actor = f.actor, assetData = {}, payload = {}) {
    const asset = await f.asset(assetData), input = { ...await f.input(asset.id, distance), ...payload };
    return { asset, input, plan: await f.service.createPlan(actor, input) };
  }
  async function generate(db, id, options = {}, repository = repo) {
    return db.$transaction(async tx => {
      const plan = await tx.maintenancePlan.findUniqueOrThrow({ where: { id } });
      await repository.lockAsset(tx, plan.assetId); await repository.lockPlan(tx, id);
      const rows = (await repository.loadComplete(tx, [await tx.maintenancePlan.findUniqueOrThrow({ where: { id } })])).get(id);
      const now = await repository.now(tx), today = cal.businessDateFromInstant(now.toISOString());
      return new MaintenanceGenerationService(repository, audit).run(tx, rows, true, now, cal.addDays(today, 7), { catchUp: true, maxSlots: 100, initiator: null, ...options });
    }, { timeout: 30000 });
  }
  async function seeded() {
    const asset = await f.asset(), input = await f.input(asset.id);
    const plan = await owner.maintenancePlan.create({ data: { assetId: asset.id, planCode: 'FIX-' + asset.id, name: 'Fixture', createdBy: f.actor.id, updatedBy: f.actor.id } });
    const revision = await owner.maintenancePlanRevision.create({ data: { planId: plan.id, revisionNo: 1, anchorDate: mapper.dateValue(input.anchorDate), intervalValue: 1, intervalUnit: 'DAY',
      effectiveFrom: mapper.dateValue(input.anchorDate), effectiveSequenceNo: 1, firstOccurrenceIndex: 1, checklist, reason: 'Fixture', createdBy: f.actor.id } });
    const due = cal.occurrenceDate(cal.businessDate(input.anchorDate), { unit: 'DAY', value: 1 }, 1n);
    const period = await owner.maintenancePeriod.create({ data: { planId: plan.id, assetId: asset.id, revisionId: revision.id, periodCode: 'FIX-' + plan.id, sequenceNo: 1, occurrenceIndex: 1,
      dueDate: mapper.dateValue(due), checklist } });
    return { asset, input, plan, revision, period };
  }
  try {
    await run('All four interval units create persisted identity and R1/S1/K1/version1 metadata', async () => {
      for (const unit of ['DAY', 'WEEK', 'MONTH', 'YEAR']) {
        const asset = await f.asset(), response = await f.service.createPlan(f.actor, await f.input(asset.id, 8, unit));
        const p = await owner.maintenancePlan.findUniqueOrThrow({ where: { id: BigInt(response.id) } });
        const r = await owner.maintenancePlanRevision.findFirstOrThrow({ where: { planId: p.id } });
        assert.equal(p.lockVersion, 1n); assert.equal(p.status, 'ACTIVE'); assert.equal(p.createdBy, f.actor.id); assert.equal(p.endedAt, null);
        assert.equal(p.createdAt.getTime(), p.updatedAt.getTime()); assert.equal(r.revisionNo, 1); assert.equal(r.effectiveSequenceNo, 1); assert.equal(r.firstOccurrenceIndex, 1);
      }
    });
    await run('Q6 past anchor/k1-today succeeds; yesterday and calendar overflow reject with no business writes', async () => {
      const asset = await f.asset(), before = await snapshot(owner);
      await assert.rejects(f.service.createPlan(f.actor, await f.input(asset.id, -1)), expectCode('VALIDATION_ERROR'));
      await assert.rejects(f.service.createPlan(f.actor, { ...await f.input(asset.id), anchorDate: '9999-12-31', intervalUnit: 'YEAR' }), expectCode('VALIDATION_ERROR'));
      assert.deepEqual(await snapshot(owner), before); assert.ok((await f.service.createPlan(f.actor, await f.input(asset.id))).id);
    });
    await run('Q7 D0/D+1/D+7/D+8 and daily immediate window persist exact source/status/snapshot/cursor', async () => {
      for (const [distance, count] of [[0, 8], [1, 7], [7, 1], [8, 0]]) {
        const x = await create(distance), id = BigInt(x.plan.id);
        const ps = await owner.maintenancePeriod.findMany({ where: { planId: id } }); assert.equal(ps.length, count);
        assert.equal(await owner.maintenanceWork.count({ where: { period: { planId: id } } }), count);
        const p = await owner.maintenancePlan.findUniqueOrThrow({ where: { id } }); assert.equal(p.generationCursorSequenceNo, count); assert.equal(p.lockVersion, 1n);
        for (const period of ps) {
          const w = await owner.maintenanceWork.findFirstOrThrow({ where: { periodId: period.id } });
          assert.deepEqual(period.checklist, checklist); assert.equal(period.status, 'OPEN'); assert.equal(w.source, 'PERIODIC'); assert.equal(w.status, 'UNASSIGNED');
          for (const key of ['createdBy', 'inspectionId', 'assignedTo', 'assignedBy', 'assignedAt', 'startedAt', 'completedAt', 'cancelledAt']) assert.equal(w[key], null);
          assert.equal(w.dueDate.getTime(), period.dueDate.getTime()); assert.deepEqual(w.checklist, period.checklist);
        }
      }
    });
    await run('Create missing/deleted/retired and active/paused conflicts; create after historical ENDED', async () => {
      await assert.rejects(f.service.createPlan(f.actor, await f.input(9223372036854775807n)), expectCode('MAINTENANCE_NOT_FOUND'));
      for (const [extra, error] of [[{ deletedAt: new Date() }, 'MAINTENANCE_NOT_FOUND'], [{ lifecycleStatus: 'RETIRED' }, 'INVALID_STATE']]) {
        const a = await f.asset(extra); await assert.rejects(f.service.createPlan(f.actor, await f.input(a.id)), expectCode(error));
      }
      const x = await create(); await assert.rejects(f.service.createPlan(f.actor, x.input), expectCode('ACTIVE_PLAN_EXISTS'));
      await owner.maintenancePlan.update({ where: { id: BigInt(x.plan.id) }, data: { status: 'PAUSED' } });
      await owner.maintenancePause.create({ data: { planId: BigInt(x.plan.id), pausedBy: f.actor.id, reason: 'Fixture' } });
      await assert.rejects(f.service.createPlan(f.actor, x.input), expectCode('ACTIVE_PLAN_EXISTS'));
      await owner.maintenancePlan.update({ where: { id: BigInt(x.plan.id) }, data: { status: 'ENDED', endedAt: new Date(), endReason: 'Fixture' } });
      assert.notEqual((await f.service.createPlan(f.actor, x.input)).id, x.plan.id);
    });
    await run('Actual role ceilings and independent manage/read/progress; inactive user has no access', async () => {
      const asset = await f.asset(), input = await f.input(asset.id, 8);
      for (const role of ['NVQLTS', 'NQL', 'NPT', 'ADMIN']) await assert.rejects(f.service.createPlan(await f.user(role, ['maintenance.plan.manage']), input), expectCode('FORBIDDEN'));
      await assert.rejects(f.service.createPlan(await f.user('NVKT', []), input), expectCode('FORBIDDEN'));
      const manage = await f.user('NVKT', ['maintenance.plan.manage']), plan = await f.service.createPlan(manage, input);
      await assert.rejects(f.service.getPlanDetail(manage, BigInt(plan.id)), expectCode('FORBIDDEN'));
      await assert.rejects(f.service.listPlans(await f.user('NVKT', ['maintenance.progress.read'])), expectCode('FORBIDDEN'));
      const inactive = await f.user('NVKT', ['maintenance.read']); await owner.user.update({ where: { id: inactive.id }, data: { isActive: false } });
      await assert.rejects(f.service.listPlans(inactive), expectCode('AUTH_REQUIRED'));
    });
    await run('Inactive/revoked/expired memberships, role-permission edges and grants fail closed on each call', async () => {
      const a = await f.user('NVKT', ['maintenance.read']), edge = a.edges[0];
      for (const [model, id] of [['permissionScopeGrant', edge.grant.id], ['userRole', a.ur.id], ['rolePermission', edge.rp.id]]) for (const field of ['isActive', 'revokedAt', 'expiresAt']) {
        await owner[model].update({ where: { id }, data: { [field]: field === 'isActive' ? false : new Date('2001-01-01T00:00:00Z') } });
        await assert.rejects(f.service.listPlans(a), expectCode('FORBIDDEN'));
        await owner[model].update({ where: { id }, data: { [field]: field === 'isActive' ? true : null } });
      }
      for (const [model, id] of [['role', a.role.id], ['permission', edge.permission.id]]) {
        await owner[model].update({ where: { id }, data: { isActive: false } }); await assert.rejects(f.service.listPlans(a), expectCode('FORBIDDEN'));
        await owner[model].update({ where: { id }, data: { isActive: true } });
      }
    });
    await run('SQL scopes ALL/DEPARTMENT/TREE/LOCATION/TREE/SELF isolate list/count/detail and writes', async () => {
      const personal = await f.user('NPT', ['maintenance.read'], 'SELF');
      const cases = [await create(8, f.actor, { custodianId: personal.id }, { name: 'SCOPE-fixture-root' }),
        await create(8, f.actor, { departmentId: f.child.id, locationId: f.locationChild.id }, { name: 'SCOPE-fixture-child' }),
        await create(8, f.actor, { departmentId: f.outside.id, locationId: null }, { name: 'SCOPE-fixture-outside' })];
      for (const [scope, targets, expected] of [['ALL', {}, 3], ['DEPARTMENT', { departmentId: f.dep.id }, 1],
        ['DEPARTMENT_TREE', { departmentId: f.dep.id }, 2], ['LOCATION', { locationId: f.location.id }, 1],
        ['LOCATION_TREE', { locationId: f.location.id }, 2]]) {
        const a = await f.user('NVKT', ['maintenance.read', 'maintenance.plan.manage'], scope, targets);
        assert.equal((await f.service.listPlans(a, { q: 'SCOPE-fixture-' })).pagination.total, expected);
        if (scope !== 'ALL') {
          await assert.rejects(f.service.getPlanDetail(a, BigInt(cases[2].plan.id)), expectCode('MAINTENANCE_NOT_FOUND'));
          await assert.rejects(f.service.updatePlan(a, BigInt(cases[2].plan.id), patch({ name: 'Denied' })), expectCode('MAINTENANCE_NOT_FOUND'));
        }
      }
      assert.equal((await f.service.listPlans(personal, { q: 'SCOPE-fixture-' })).pagination.total, 1);
      await owner.asset.update({ where: { id: cases[0].asset.id }, data: { custodianId: null } });
      await assert.rejects(f.service.getPlanDetail(personal, BigInt(cases[0].plan.id)), expectCode('MAINTENANCE_NOT_FOUND'));
    });
    await run('List filters/page/count, independently authorized asset include and bounded detail histories', async () => {
      const x = await create(), id = BigInt(x.plan.id), readOnly = await f.user('NVKT', ['maintenance.read']);
      const q = { assetId: x.asset.id.toString(), include: 'asset', limit: 1 };
      const page = await f.service.listPlans(readOnly, q);
      assert.equal(page.pagination.total, 1); assert.equal(page.data[0].asset, null); assert.equal(page.data[0].id, id.toString());
      assert.equal(page.data[0].nextDueDate, cal.addDays(cal.businessDate(x.input.anchorDate), 1));
      assert.equal((await f.service.listPlans(readOnly, { ...q, page: 2 })).data.length, 0);
      assert.equal((await f.service.listPlans(readOnly, { ...q, departmentId: f.outside.id.toString() })).pagination.total, 0);
      const detail = await f.service.getPlanDetail(f.actor, id, { include: 'asset', revisionLimit: 1, auditLimit: 1 });
      assert.equal(detail.asset.id, x.asset.id.toString()); assert.equal(detail.revisions.data.length, 1); assert.equal(detail.audit.data.length, 1);
      assert.equal(detail.audit.total, 2); assert.equal(detail.pauses.total, 0); assert.equal(detail.generationCursorSequenceNo, undefined);
      assert.equal(detail.asset.deletedAt, undefined); assert.equal(detail.asset.value, undefined);
      await owner.asset.update({ where: { id: x.asset.id }, data: { lifecycleStatus: 'RETIRED' } });
      assert.equal((await f.service.getPlanDetail(readOnly, id)).id, id.toString());
      await owner.asset.update({ where: { id: x.asset.id }, data: { deletedAt: new Date() } });
      await assert.rejects(f.service.getPlanDetail(readOnly, id), expectCode('MAINTENANCE_NOT_FOUND'));
    });
    await run('Name-only/no-op/version and state precedence preserve schedule and audit semantics', async () => {
      const x = await create(), id = BigInt(x.plan.id), before = await snapshot(owner);
      const noop = await f.service.updatePlan(f.actor, id, patch({ name: x.input.name }));
      assert.equal(noop.version, '1'); assert.deepEqual(await snapshot(owner), before);
      const renamed = await f.service.updatePlan(f.actor, id, patch({ name: 'New name' }));
      assert.equal(renamed.version, '2'); assert.equal(renamed.revisionNo, 1);
      assert.equal(await owner.maintenancePlanRevision.count({ where: { planId: id } }), 1);
      assert.equal(await owner.maintenanceAuditLog.count({ where: { planId: id, action: 'RENAME_PLAN' } }), 1);
      await assert.rejects(f.service.updatePlan(f.actor, id, patch({ name: 'Stale' })), expectCode('REVISION_CONFLICT'));
      await assert.rejects(f.service.updatePlan(f.actor, id, patch({ name: 'Stale revision' }, '2', 2)), expectCode('REVISION_CONFLICT'));
      await owner.maintenancePlan.update({ where: { id }, data: { status: 'PAUSED' } });
      await assert.rejects(f.service.updatePlan(f.actor, id, patch({ name: 'State first' })), expectCode('INVALID_STATE'));
    });
    await run('Calendar/checklist edit keeps due prefix, stable IDs, assignments and cancelled snapshots; resets cursor without generation', async () => {
      const x = await create(0), id = BigInt(x.plan.id), periods = await owner.maintenancePeriod.findMany({ where: { planId: id }, orderBy: { sequenceNo: 'asc' } });
      const firstWork = await owner.maintenanceWork.findFirstOrThrow({ where: { periodId: periods[0].id } });
      const assigned = await owner.maintenanceWork.findFirstOrThrow({ where: { periodId: periods[1].id } });
      const cancelled = await owner.maintenanceWork.findFirstOrThrow({ where: { periodId: periods[2].id } });
      await owner.maintenanceWork.update({ where: { id: assigned.id }, data: { status: 'ASSIGNED', assignedTo: f.actor.id, assignedBy: f.actor.id, assignedAt: new Date() } });
      const savedAssigned = await owner.maintenanceWork.findUniqueOrThrow({ where: { id: assigned.id } });
      await owner.maintenanceWork.update({ where: { id: cancelled.id }, data: { status: 'CANCELLED', cancelledBy: f.actor.id, cancelledAt: new Date(), cancelReason: 'Fixture' } });
      const frozenCancelled = await owner.maintenanceWork.findUniqueOrThrow({ where: { id: cancelled.id } });
      const nextChecklist = [{ ...checklist[0], label: 'Updated checklist' }];
      const result = await f.service.updatePlan(f.actor, id, patch({ name: 'New calendar', intervalValue: 2, checklist: nextChecklist }));
      assert.equal(result.version, '2'); assert.equal(result.revisionNo, 2);
      const after = await owner.maintenancePeriod.findMany({ where: { planId: id }, orderBy: { sequenceNo: 'asc' } });
      assert.deepEqual(after.map(p => p.id), periods.map(p => p.id)); assert.deepEqual(after[0], periods[0]);
      assert.deepEqual(await owner.maintenanceWork.findUniqueOrThrow({ where: { id: firstWork.id } }), firstWork);
      assert.deepEqual(await owner.maintenanceWork.findUniqueOrThrow({ where: { id: cancelled.id } }), frozenCancelled);
      const newAssigned = await owner.maintenanceWork.findUniqueOrThrow({ where: { id: assigned.id } });
      for (const key of ['id', 'assignedTo', 'assignedBy', 'assignedAt', 'status']) assert.deepEqual(newAssigned[key], savedAssigned[key]);
      assert.deepEqual(newAssigned.checklist, nextChecklist); assert.deepEqual(after[1].checklist, nextChecklist);
      const p = await owner.maintenancePlan.findUniqueOrThrow({ where: { id } }); assert.equal(p.generationCursorSequenceNo, 1); assert.equal(p.lockVersion, 2n);
      assert.equal(await owner.maintenanceWork.count({ where: { period: { planId: id } } }), 8);
    });
    await run('Anchor/unit/checklist revisions allow same-S ownership and use distinct sequence identities', async () => {
      const x = await create(), id = BigInt(x.plan.id); let result = x.plan;
      for (const change of [{ intervalUnit: 'WEEK' }, { anchorDate: cal.addDays(cal.businessDate(x.input.anchorDate), 1) }, { checklist: [{ ...checklist[0], required: false }] }])
        result = await f.service.updatePlan(f.actor, id, patch(change, result.version, result.revisionNo));
      const revisions = await owner.maintenancePlanRevision.findMany({ where: { planId: id }, orderBy: { revisionNo: 'asc' } });
      assert.equal(result.revisionNo, 4); assert.equal(new Set(revisions.map(r => r.id)).size, 4); assert.deepEqual(revisions.map(r => r.effectiveSequenceNo), [1, 1, 1, 1]);
    });
    await run('Future started or completed work blocks schedule mutation atomically', async () => {
      for (const status of ['IN_PROGRESS', 'COMPLETED']) {
        const x = await create(1), id = BigInt(x.plan.id), w = await owner.maintenanceWork.findFirstOrThrow({ where: { period: { planId: id } } });
        await owner.maintenanceWork.update({ where: { id: w.id }, data: { status, assignedTo: f.actor.id, assignedBy: f.actor.id, assignedAt: new Date(), startedAt: new Date(), ...(status === 'COMPLETED' ? { completedAt: new Date() } : {}) } });
        if (status === 'COMPLETED') await owner.maintenancePeriod.update({ where: { id: w.periodId }, data: { status, completedAt: new Date() } });
        const before = await snapshot(owner); await assert.rejects(f.service.updatePlan(f.actor, id, patch({ intervalValue: 3 })), expectCode('INVALID_STATE'));
        assert.deepEqual(await snapshot(owner), before);
      }
    });
    await run('Native transient due collision follows pure update order; inherited NA preserves its row', async () => {
      const [clock] = await owner.$queryRaw`SELECT clock_timestamp() AS instant`;
      const today = cal.businessDateFromInstant(clock.instant.toISOString());
      const first = cal.addDays(today, 8), anchor = cal.addDays(first, -1);
      const x = await create(8, f.actor, {}, { anchorDate: anchor }), id = BigInt(x.plan.id);
      const revision = await owner.maintenancePlanRevision.findFirstOrThrow({ where: { planId: id } });
      const periods = [];
      for (let k = 1; k <= 3; k++) periods.push(await owner.maintenancePeriod.create({ data: { planId: id, assetId: x.asset.id, revisionId: revision.id,
        sequenceNo: k, occurrenceIndex: k, periodCode: `COLLISION-${id}-${k}`, dueDate: mapper.dateValue(cal.addDays(anchor, k)), checklist } }));
      const result = await f.service.updatePlan(f.actor, id, patch({ intervalValue: 3 }));
      assert.equal(result.revisionNo, 2);
      const remapped = await owner.maintenancePeriod.findMany({ where: { planId: id }, orderBy: { sequenceNo: 'asc' } });
      assert.equal(mapper.sqlDate(remapped[0].dueDate), mapper.sqlDate(periods[2].dueDate));
      assert.deepEqual(remapped.map(p => p.id), periods.map(p => p.id));
      const tomb = await owner.maintenancePeriod.update({ where: { id: remapped[1].id }, data: { status: 'NOT_APPLICABLE' } });
      await f.service.updatePlan(f.actor, id, patch({ intervalValue: 4 }, '2', 2));
      assert.deepEqual(await owner.maintenancePeriod.findUniqueOrThrow({ where: { id: tomb.id } }), tomb);
      assert.equal(await owner.maintenancePeriod.count({ where: { planId: id } }), 3);
    });
    await run('Generation reuses an OPEN row once; repeat keeps version/time and avoids duplicate audit', async () => {
      const x = await seeded(), before = await owner.maintenancePlan.findUniqueOrThrow({ where: { id: x.plan.id } });
      const first = await generate(f.db, x.plan.id); assert.equal(first.insertedPeriods, 7); assert.equal(first.insertedWorks, 8);
      const saved = await snapshot(owner), repeat = await generate(f.db, x.plan.id);
      assert.equal(repeat.insertedWorks, 0); assert.equal(repeat.insertedPeriods, 0); assert.deepEqual(await snapshot(owner), saved);
      const after = await owner.maintenancePlan.findUniqueOrThrow({ where: { id: x.plan.id } });
      assert.equal(after.lockVersion, before.lockVersion); assert.equal(after.updatedAt.getTime(), before.updatedAt.getTime()); assert.equal(after.updatedBy, before.updatedBy);
    });
    await run('Cancelled history never regenerates; partial budget remains incomplete; inconsistent snapshot fails atomically', async () => {
      const x = await seeded();
      await owner.maintenanceWork.create({ data: { assetId: x.asset.id, periodId: x.period.id, workCode: 'CANCEL-' + x.plan.id,
        source: 'PERIODIC', dueDate: x.period.dueDate, checklist, status: 'CANCELLED', cancelledBy: f.actor.id, cancelledAt: new Date(), cancelReason: 'Fixture', createdAt: new Date('2000-01-01Z') } });
      const r = await generate(f.db, x.plan.id, { maxSlots: 1 }); assert.equal(r.complete, false); assert.equal(r.insertedWorks, 0); assert.equal(r.cursor, 1n);
      assert.equal((await owner.maintenancePeriod.findUniqueOrThrow({ where: { id: x.period.id } })).status, 'OPEN');
      assert.equal(await owner.maintenanceWork.count({ where: { periodId: x.period.id } }), 1);
      const y = await seeded(); await owner.maintenancePeriod.update({ where: { id: y.period.id }, data: { checklist: [{ ...checklist[0], label: 'Different persisted snapshot' }] } });
      const before = await snapshot(owner); await assert.rejects(generate(f.db, y.plan.id), expectCode('INVALID_STATE')); assert.deepEqual(await snapshot(owner), before);
    });
    await run('PostgreSQL DATE is stable across session timezones for years 0001/0099/leap/month-end', async () => {
      for (const zone of ['UTC', 'Asia/Ho_Chi_Minh', 'America/New_York', 'Asia/Tokyo']) await f.db.$transaction(async tx => {
        await tx.$queryRaw`SELECT set_config('TimeZone',${zone},true)`;
        for (const value of ['0001-01-01', '0099-12-31', '2000-02-29', '2028-01-31']) {
          const [r] = await tx.$queryRaw`SELECT ${value}::date AS d`; assert.equal(mapper.sqlDate(r.d), value);
        }
      });
    });
    await run('Runtime rejects immutable/append-only/inspection/assignment/delete/truncate/DDL writes and owner fallback', async () => {
      const x = await create(0), id = BigInt(x.plan.id), p = await owner.maintenancePeriod.findFirstOrThrow({ where: { planId: id } }),
        w = await owner.maintenanceWork.findFirstOrThrow({ where: { periodId: p.id } });
      const before = await snapshot(owner);
      const denied = [Prisma.sql`UPDATE public.maintenance_plans SET id=id WHERE id=${id}`,
        Prisma.sql`UPDATE public.maintenance_plan_revisions SET reason=reason WHERE plan_id=${id}`,
        Prisma.sql`UPDATE public.maintenance_audit_logs SET reason=reason WHERE plan_id=${id}`,
        Prisma.sql`UPDATE public.maintenance_works SET assigned_to=${f.actor.id} WHERE id=${w.id}`,
        Prisma.sql`SELECT * FROM public.maintenance_inspections`, Prisma.sql`SELECT nextval('public.maintenance_inspections_id_seq')`,
        Prisma.sql`DELETE FROM public.maintenance_periods WHERE id=${p.id}`, Prisma.sql`TRUNCATE public.maintenance_works`,
        Prisma.sql`CREATE TABLE public.unapproved_maintenance_test(id integer)`];
      for (const sql of denied) await assert.rejects(f.db.$executeRaw(sql), e => e.meta?.code === '42501');
      await assert.rejects(new MaintenancePlanService(owner).listPlans(f.actor), expectCode('AUTHORIZATION_NOT_CONFIGURED'));
      assert.deepEqual(await snapshot(owner), before);
    });
    await run('Audits have exact approved action/entity vocabulary and server-owned actor semantics', async () => {
      const logs = await owner.maintenanceAuditLog.findMany(), automatic = ['MATERIALIZE_PERIOD', 'GENERATE_WORK', 'ADVANCE_CURSOR'];
      const actions = [...automatic, 'CREATE_PLAN', 'CREATE_REVISION', 'RENAME_PLAN', 'CHANGE_SCHEDULE', 'RESCHEDULE_PERIOD', 'RESCHEDULE_WORK'];
      assert.ok(logs.length > 50);
      for (const log of logs) {
        assert.ok(actions.includes(log.action)); assert.ok(['PLAN', 'REVISION', 'PERIOD', 'WORK'].includes(log.entityType));
        assert.equal(log.actorId === null, automatic.includes(log.action)); assert.equal(typeof log.entityId, 'bigint');
        assert.doesNotThrow(() => JSON.stringify(log.afterData));
      }
    });
    await run('Paused plan retains due debt separately from next future; independent history pages retain current revision', async () => {
      const x = await seeded();
      await owner.maintenancePlan.update({ where: { id: x.plan.id }, data: { status: 'PAUSED' } });
      await owner.maintenancePause.create({ data: { planId: x.plan.id, pausedBy: f.actor.id, reason: 'Fixture' } });
      const detail = await f.service.getPlanDetail(f.actor, x.plan.id, { pauseLimit: 1 });
      assert.equal(detail.dueStatus, 'DUE'); assert.equal(detail.hasOutstandingObligations, true); assert.equal(detail.nextFutureDueDate, null);
      assert.equal(detail.pauses.total, 1); assert.equal(detail.pauses.data.length, 1);
      const y = await create(), id = BigInt(y.plan.id);
      await f.service.updatePlan(f.actor, id, patch({ intervalValue: 2 }));
      const page2 = await f.service.getPlanDetail(f.actor, id, { revisionPage: 2, revisionLimit: 1, auditPage: 2, auditLimit: 1 });
      assert.equal(page2.revisionNo, 2); assert.equal(page2.revisions.data[0].revisionNo, 1); assert.equal(page2.revisions.total, 2); assert.equal(page2.audit.data.length, 1);
    });
    await run('Repeatable-read list/count use one snapshot across a concurrent committed create', async () => {
      const asset = await f.asset(), input = { ...await f.input(asset.id, 8), name: 'REPEATABLE-fixture' }, other = new MaintenancePlanService(f.runtime());
      class SnapshotRepository extends MaintenancePlanRepository {
        async list(tx, scope, q) {
          const where = this.where(scope, q), total = await tx.maintenancePlan.count({ where });
          await other.createPlan(f.actor, input);
          const plans = await tx.maintenancePlan.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: q.limit });
          return [total, plans];
        }
      }
      const result = await new MaintenancePlanService(f.db, new SnapshotRepository()).listPlans(f.actor, { q: 'REPEATABLE-fixture' });
      assert.equal(result.pagination.total, 0); assert.deepEqual(result.data, []);
      assert.equal((await f.service.listPlans(f.actor, { q: 'REPEATABLE-fixture' })).pagination.total, 1);
      const pages = await f.service.listPlans(f.actor, { q: 'SCOPE-fixture-', limit: 2 });
      const all = await f.service.listPlans(f.actor, { q: 'SCOPE-fixture-' });
      assert.deepEqual(pages.data.map(p => p.id), all.data.slice(0, 2).map(p => p.id));
    });
    await run('Corrupt/reversed due collision context rejects atomically before appending a revision', async () => {
      const x = await create(), id = BigInt(x.plan.id), r = await owner.maintenancePlanRevision.findFirstOrThrow({ where: { planId: id } });
      for (let k = 1; k <= 2; k++) await owner.maintenancePeriod.create({ data: { planId: id, assetId: x.asset.id, revisionId: r.id,
        sequenceNo: k, occurrenceIndex: k, periodCode: `INVALID-${id}-${k}`, dueDate: mapper.dateValue(cal.addDays(cal.businessDate(x.input.anchorDate), 3 - k)), checklist } });
      const before = await snapshot(owner); await assert.rejects(f.service.updatePlan(f.actor, id, patch({ intervalValue: 2 })), expectCode('INVALID_STATE'));
      assert.deepEqual(await snapshot(owner), before);
    });
    await run('Native complete-context metadata overflow fails closed for list/detail/schedule edit without truncation', async () => {
      const x = await create(), id = BigInt(x.plan.id);
      await owner.$executeRaw`INSERT INTO public.maintenance_plan_revisions(plan_id,revision_no,effective_sequence_no,first_occurrence_index,
        anchor_date,interval_value,interval_unit,effective_from,checklist,reason,created_by)
        SELECT plan_id,n,1,1,anchor_date,interval_value,interval_unit,effective_from,checklist,'Fixture metadata budget',created_by
        FROM public.maintenance_plan_revisions CROSS JOIN generate_series(2,5001) AS n WHERE plan_id=${id} AND revision_no=1`;
      const before = await snapshot(owner);
      await assert.rejects(f.service.getPlanDetail(f.actor, id), expectCode('VALIDATION_ERROR'));
      await assert.rejects(f.service.listPlans(f.actor, { assetId: x.asset.id.toString() }), expectCode('VALIDATION_ERROR'));
      await assert.rejects(f.service.updatePlan(f.actor, id, patch({ intervalValue: 2 }, '1', 5001)), expectCode('VALIDATION_ERROR'));
      assert.deepEqual(await snapshot(owner), before);
    });
    await run('Create rollback after plan/revision/period/work/audit/cursor writes leaves all business/audit rows unchanged', async () => {
      for (const method of ['insertPlan', 'insertRevision', 'insertPeriod', 'insertWork', 'advanceCursor', 'append']) {
        const repository = new MaintenancePlanRepository(), journal = new MaintenanceAuditRepository();
        const object = method === 'append' ? journal : repository, original = object[method].bind(object);
        object[method] = async (...args) => { await original(...args); throw Error('Injected rollback boundary: ' + method); };
        const asset = await f.asset(), input = await f.input(asset.id), before = await snapshot(owner);
        await assert.rejects(new MaintenancePlanService(f.db, repository, undefined, journal).createPlan(f.actor, input), expectCode('INTERNAL_SERVER_ERROR'));
        assert.deepEqual(await snapshot(owner), before);
      }
    });
    await run('Revision rollback between remaps, period/work boundary and final version update restores all snapshots and audits', async () => {
      for (const [method, nth] of [['remapPeriod', 2], ['remapWork', 1], ['applyUpdate', 1]]) {
        const x = await create(1), id = BigInt(x.plan.id), repository = new MaintenancePlanRepository(), original = repository[method].bind(repository); let calls = 0;
        repository[method] = async (...args) => { const result = await original(...args); if (++calls === nth) throw Error('Injected revision rollback'); return result; };
        const before = await snapshot(owner);
        await assert.rejects(new MaintenancePlanService(f.db, repository).updatePlan(f.actor, id, patch({ intervalValue: 2 })), expectCode('INTERNAL_SERVER_ERROR'));
        assert.equal(calls, nth); assert.deepEqual(await snapshot(owner), before);
      }
    });
    async function contend(label, assetId, aAction, bAction) {
      const a = f.runtime(), b = f.runtime(), reached = deferred(), release = deferred();
      const [pa] = await a.$queryRaw`SELECT pg_backend_pid()::int AS pid`, [pb] = await b.$queryRaw`SELECT pg_backend_pid()::int AS pid`;
      assert.notEqual(pa.pid, pb.pid);
      class HoldingRepository extends MaintenancePlanRepository {
        async lockAsset(tx, id) { await super.lockAsset(tx, id); if (id === assetId) { reached.resolve(); await release.promise; } }
      }
      const first = aAction(a, new HoldingRepository()); first.catch(() => {});
      let second;
      try {
        await Promise.race([reached.promise, first.then(() => { throw Error('Barrier not reached'); })]);
        second = bAction(b, new MaintenancePlanRepository()); second.catch(() => {});
        const blocked = await waitForBlock(owner, pb.pid); assert.ok(blocked.blockers.includes(pa.pid)); release.resolve();
        const results = await Promise.allSettled([first, second]);
        races.push({ label, pids: [pa.pid, pb.pid], wait: blocked, outcomes: results.map(r => r.status === 'fulfilled' ? 'success' : r.reason.code ?? 'technical-error') });
        return results;
      } finally { release.resolve(); await Promise.allSettled([first, ...(second ? [second] : [])]); }
    }
    await run('Two actual backend connections serialize duplicate create with one ACTIVE_PLAN_EXISTS', async () => {
      const asset = await f.asset(), input = await f.input(asset.id);
      const result = await contend('duplicate-create', asset.id, (db, r) => new MaintenancePlanService(db, r).createPlan(f.actor, input),
        (db, r) => new MaintenancePlanService(db, r).createPlan(f.actor, input));
      assert.equal(result[0].status, 'fulfilled'); assert.equal(result[1].reason.code, 'ACTIVE_PLAN_EXISTS');
      assert.equal(await owner.maintenancePlan.count({ where: { assetId: asset.id } }), 1);
      assert.equal(await owner.maintenanceWork.count({ where: { assetId: asset.id } }), 8);
    });
    await run('Concurrent same-version names and name-versus-calendar reject the stale loser without lost update', async () => {
      for (const secondChange of [{ name: 'Loser' }, { intervalValue: 2 }]) {
        const x = await create(), id = BigInt(x.plan.id);
        const result = await contend('optimistic-' + Object.keys(secondChange)[0], x.asset.id,
          (db, r) => new MaintenancePlanService(db, r).updatePlan(f.actor, id, patch({ name: 'Winner' })),
          (db, r) => new MaintenancePlanService(db, r).updatePlan(f.actor, id, patch(secondChange)));
        assert.equal(result[0].status, 'fulfilled'); assert.equal(result[1].reason.code, 'REVISION_CONFLICT');
        const p = await owner.maintenancePlan.findUniqueOrThrow({ where: { id } }); assert.equal(p.name, 'Winner'); assert.equal(p.lockVersion, 2n);
        assert.equal(await owner.maintenancePlanRevision.count({ where: { planId: id } }), 1);
      }
    });
    await run('Concurrent private generation is idempotent under observed asset lock contention', async () => {
      const x = await seeded(), results = await contend('private-generation', x.asset.id,
        (db, r) => generate(db, x.plan.id, {}, r), (db, r) => generate(db, x.plan.id, {}, r));
      assert.ok(results.every(r => r.status === 'fulfilled')); assert.equal(results.reduce((n, r) => n + r.value.insertedWorks, 0), 8);
      assert.equal(await owner.maintenanceWork.count({ where: { assetId: x.asset.id } }), 8);
      assert.equal(await owner.maintenanceAuditLog.count({ where: { planId: x.plan.id, action: 'GENERATE_WORK' } }), 8);
    });
    await run('Asset scope changed while mutation waits is rechecked after lock and returns non-disclosing 404', async () => {
      const x = await create(), id = BigInt(x.plan.id), actor = await f.user('NVKT', ['maintenance.plan.manage'], 'DEPARTMENT', { departmentId: f.dep.id });
      const reached = deferred(), release = deferred(), b = f.runtime();
      const [pb] = await b.$queryRaw`SELECT pg_backend_pid()::int AS pid`; let ownerPid;
      const change = owner.$transaction(async tx => { [ownerPid] = await tx.$queryRaw`SELECT pg_backend_pid()::int AS pid`;
        await tx.$queryRaw`SELECT id FROM public.assets WHERE id=${x.asset.id} FOR UPDATE`; reached.resolve(); await release.promise;
        await tx.asset.update({ where: { id: x.asset.id }, data: { departmentId: f.outside.id } }); }, { timeout: 30000 });
      change.catch(() => {}); await reached.promise;
      const mutate = new MaintenancePlanService(b).updatePlan(actor, id, patch({ name: 'Must not persist' })); mutate.catch(() => {});
      try {
        const blocked = await waitForBlock(owner, pb.pid); assert.ok(blocked.blockers.includes(ownerPid.pid)); release.resolve(); await change;
        await assert.rejects(mutate, expectCode('MAINTENANCE_NOT_FOUND'));
        assert.equal((await owner.maintenancePlan.findUniqueOrThrow({ where: { id } })).lockVersion, 1n);
        races.push({ label: 'asset-scope-change', pids: [ownerPid.pid, pb.pid], wait: blocked, outcomes: ['scope-moved', 'MAINTENANCE_NOT_FOUND'] });
      } finally { release.resolve(); await Promise.allSettled([change, mutate]); }
    });
    await run('BIGINT identities above MAX_SAFE_INTEGER remain exact in DTOs, foreign keys and audit JSON', async () => {
      await owner.$queryRaw`SELECT setval('public.maintenance_plans_id_seq',9007199254740993,false),setval('public.maintenance_plan_revisions_id_seq',9007199254740993,false)`;
      const x = await create(), id = BigInt(x.plan.id); assert.equal(x.plan.id, '9007199254740993');
      const result = await f.service.updatePlan(f.actor, id, patch({ intervalValue: 2 })); assert.equal(result.id, id.toString());
      const detail = await f.service.getPlanDetail(f.actor, id); assert.equal(detail.id, id.toString());
      assert.deepEqual(detail.revisions.data.map(r => r.id), ['9007199254740994', '9007199254740993']);
      const event = await owner.maintenanceAuditLog.findFirstOrThrow({ where: { planId: id, action: 'CREATE_PLAN' } });
      assert.equal(event.entityId, id); assert.equal(event.afterData.revisionId, '9007199254740993');
    });
    const artifact = join(evidence, 'regression.json'), prior = existsSync(artifact) ? JSON.parse(readFileSync(artifact, 'utf8')) : {};
    writeFileSync(artifact, JSON.stringify({ ...prior, nativeConcurrency: races, ownerUsedForBusinessOperations: false, sourceProfileChanged: false }, null, 2) + '\n');
  } finally { await f.close(); }
});
