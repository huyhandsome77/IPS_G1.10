// STEP05 §9.8 reproduction only. Execute through lifecycle-resume-gate-runner:
// the unchanged STEP04 fixture writes fixed historical paths in its cwd.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, basename, dirname } from 'node:path';
import { Prisma } from '@prisma/client';
import { fixture, MaintenancePlanRepository, MaintenanceAuditRepository, MaintenanceGenerationService,
  mapper, cal, checklist } from './plan-core.fixture.mjs';
const require = createRequire(import.meta.url);
const { assessEndObligations } = require('../../src/modules/maintenance/maintenance.schedule.ts');
const { MaintenanceAuthorization } = require('../../src/modules/maintenance/maintenance-authorization.ts');
const tables = ['maintenance_plans', 'maintenance_plan_revisions', 'maintenance_periods', 'maintenance_pauses',
  'maintenance_works', 'maintenance_audit_logs', 'maintenance_inspections'];
const json = value => JSON.stringify(value, (_, v) => typeof v === 'bigint' ? v.toString() : v, 2) + '\n';

test('STEP05 gate: unchanged generation on isolated non-owner runtime; experiments always roll back', { timeout: 180000 }, async t => {
  assert.equal(process.env.MAINTENANCE_STEP05_GATE_SNAPSHOT, process.cwd());
  assert.equal(basename(dirname(process.cwd())), 'archive');
  assert.ok(basename(process.cwd()).startsWith('maintenance-step05-gate-'));
  const directory = join(process.cwd(), 'docs/reports/evidence/MAINTENANCE-STEP-05'), f = await fixture();
  const repo = new MaintenancePlanRepository(), audit = new MaintenanceAuditRepository(), auth = new MaintenanceAuthorization(undefined, repo);
  const results = { purpose: 'Decision gate reproduction, not implemented Resume service', cases: [], localOnly: true };
  async function snapshot() {
    const result = {};
    for (const table of tables) result[table] = (await f.owner.$queryRaw(Prisma.sql`SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY id),'[]'::jsonb)::text AS data FROM public.${Prisma.raw(table)} t`))[0].data;
    return result;
  }
  async function seed(anchorAgo, pauseAgo, revisionCount = 1) {
    const [clock] = await f.owner.$queryRaw`SELECT clock_timestamp() AS instant`;
    const today = cal.businessDateFromInstant(clock.instant.toISOString()), anchor = cal.addDays(today, -anchorAgo), pauseDate = cal.addDays(today, -pauseAgo);
    // First due is creation+8 days: this historical plan does not require any
    // immediate create work. Subsequent scheduler downtime explains virtual rows.
    const createdAt = mapper.dateValue(cal.addDays(anchor, -7));
    const asset = await f.asset(), plan = await f.owner.maintenancePlan.create({ data: { assetId: asset.id, planCode: 'GATE-' + asset.id,
      name: 'STEP05 synthetic existing plan', status: 'PAUSED', createdBy: f.actor.id, updatedBy: f.actor.id,
      createdAt, updatedAt: mapper.dateValue(pauseDate) } });
    const revision = await f.owner.maintenancePlanRevision.create({ data: { planId: plan.id, revisionNo: 1, effectiveSequenceNo: 1,
      firstOccurrenceIndex: 1, anchorDate: mapper.dateValue(anchor), intervalValue: 1, intervalUnit: 'DAY', effectiveFrom: mapper.dateValue(anchor),
      checklist, reason: 'Synthetic history for bounded generation probe', createdBy: f.actor.id, createdAt } });
    if (revisionCount > 1) await f.owner.$executeRaw`INSERT INTO public.maintenance_plan_revisions(plan_id,revision_no,effective_sequence_no,
      first_occurrence_index,anchor_date,interval_value,interval_unit,effective_from,checklist,reason,created_by,created_at)
      SELECT plan_id,n,1,1,anchor_date,interval_value,interval_unit,effective_from,
        jsonb_set(checklist,'{0,label}',to_jsonb('Synthetic revision '||n::text)),reason,created_by,created_at
      FROM public.maintenance_plan_revisions CROSS JOIN generate_series(2,${revisionCount}::integer) n WHERE id=${revision.id}`;
    const pause = await f.owner.maintenancePause.create({ data: { planId: plan.id, pausedAt: mapper.dateValue(pauseDate), pausedBy: f.actor.id, reason: 'Synthetic paused interval' } });
    return { today, anchor, pauseDate, createdAt, plan, pause, revisionCount };
  }
  async function probe(name, seeded) {
    const x = seeded, before = await snapshot(), rolledBack = new Error('Intentional diagnostic rollback'); let observed;
    await assert.rejects(f.db.$transaction(async tx => {
      await repo.assertRuntime(tx); const scope = await auth.authorize(tx, f.actor, 'maintenance.plan.manage');
      assert.ok(await repo.find(tx, x.plan.id, scope)); await repo.lockAsset(tx, x.plan.assetId); await repo.lockPlan(tx, x.plan.id);
      await auth.assertAsset(tx, x.plan.assetId, await auth.authorize(tx, f.actor, 'maintenance.plan.manage'));
      const now = await repo.now(tx), today = cal.businessDateFromInstant(now.toISOString()); assert.equal(today, x.today);
      const initial = (await repo.loadComplete(tx, [await repo.readPlan(tx, x.plan.id)])).get(x.plan.id);
      const assessment = assessEndObligations(mapper.scheduleContext(initial, true), today);
      // Test-only candidate post-transition state. This is deliberately not a
      // production lifecycle service and supplies no approval to commit Resume.
      assert.equal(await tx.$executeRaw`UPDATE public.maintenance_pauses SET resumed_at=${now},resumed_by=${f.actor.id}
        WHERE id=${x.pause.id} AND resumed_at IS NULL`, 1);
      assert.equal(await tx.$executeRaw`UPDATE public.maintenance_plans SET status='ACTIVE',lock_version=lock_version+1,
        updated_by=${f.actor.id},updated_at=GREATEST(created_at,updated_at,${now}::timestamptz)
        WHERE id=${x.plan.id} AND status='PAUSED' AND lock_version=1`, 1);
      const active = await repo.readPlan(tx, x.plan.id), rows = (await repo.loadComplete(tx, [active])).get(active.id);
      observed = { name, today, anchor: x.anchor, pauseDate: x.pauseDate, historicalCreation: x.createdAt.toISOString(), initialMetadataRows: x.revisionCount + 1,
        assessmentBeforeResume: assessment, runtime: (await tx.$queryRaw`SELECT current_user AS name,pg_backend_pid()::integer AS pid`)[0] };
      try { observed.generation = await new MaintenanceGenerationService(repo, audit).run(tx, rows, true, now, cal.addDays(today, 7),
        { catchUp: true, maxSlots: 100, initiator: f.actor }); }
      catch (error) { if (error.code !== 'VALIDATION_ERROR') throw error; observed.generationError = { code: error.code, message: error.message }; }
      const staged = await repo.readPlan(tx, active.id);
      observed.insideTransaction = { status: staged.status, version: staged.lockVersion, cursor: staged.generationCursorSequenceNo,
        periods: await tx.maintenancePeriod.count({ where: { planId: active.id } }),
        works: await tx.maintenanceWork.count({ where: { period: { planId: active.id } } }),
        audits: await tx.maintenanceAuditLog.count({ where: { planId: active.id } }) };
      throw rolledBack;
    }, { timeout: 60000 }), e => e === rolledBack);
    assert.deepEqual(await snapshot(), before);
    const final = await f.owner.maintenancePlan.findUniqueOrThrow({ where: { id: x.plan.id } });
    assert.equal(final.status, 'PAUSED'); assert.equal(final.lockVersion, 1n); assert.equal(final.generationCursorSequenceNo, 0);
    assert.equal((await f.owner.maintenancePause.findUniqueOrThrow({ where: { id: x.pause.id } })).resumedAt, null);
    observed.rollback = { exactSevenTablesUnchanged: true, planStatus: final.status, version: final.lockVersion, cursor: final.generationCursorSequenceNo };
    results.cases.push(observed); return observed;
  }
  try {
    await t.test('Short pause control completes Q7 window within budget without backfilling skipped days', async () => {
      const r = await probe('short-pause-control', await seed(2, 2));
      assert.equal(r.generation.complete, true); assert.equal(r.generation.processed, 9); assert.equal(r.generation.insertedWorks, 7);
      assert.equal(r.assessmentBeforeResume.status, 'NO_BLOCKER_IN_COMPLETE_CONTEXT');
    });
    await t.test('150 retained logical obligations cannot finish in 100 slots', async () => {
      const r = await probe('retained-debt-over-100', await seed(200, 50));
      assert.equal(r.assessmentBeforeResume.status, 'BLOCKED'); assert.equal(r.assessmentBeforeResume.reason, 'OUTSTANDING_OBLIGATION');
      assert.equal(r.generation.complete, false); assert.equal(r.generation.processed, 100); assert.equal(r.generation.insertedWorks, 100); assert.equal(r.generation.cursor, 100n);
    });
    await t.test('365 virtual skipped days consume budget even when no work is inserted', async () => {
      const r = await probe('long-pause-over-100', await seed(365, 365));
      assert.equal(r.generation.complete, false); assert.equal(r.generation.processed, 100); assert.equal(r.generation.insertedWorks, 0); assert.equal(r.generation.cursor, 100n);
    });
    await t.test('Metadata4998 permits one work then rejects next period/work pair; full TX rollback', async () => {
      const r = await probe('metadata-near-5000', await seed(0, 0, 4997));
      assert.equal(r.initialMetadataRows, 4998); assert.equal(r.generationError.code, 'VALIDATION_ERROR');
      assert.equal(r.insideTransaction.periods, 1); assert.equal(r.insideTransaction.works, 1); assert.equal(r.insideTransaction.cursor, 0);
    });
  } finally {
    results.runtimePreflight = JSON.parse(readFileSync(join(process.cwd(), 'docs/reports/evidence/MAINTENANCE-STEP-04/runtime-preflight.json'), 'utf8'));
    await f.close();
    results.cleanup = JSON.parse(readFileSync(join(process.cwd(), 'docs/reports/evidence/MAINTENANCE-STEP-04/cleanup.json'), 'utf8'));
    writeFileSync(join(directory, 'gate-results.json'), json(results));
  }
});
