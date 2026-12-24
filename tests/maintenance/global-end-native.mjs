// TEST-ONLY read prototypes; no End mutation or production database producer.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { createRequire } from 'node:module';
import { fixture, cal, checklist, waitForBlock, deferred } from './plan-core.fixture.mjs';
import { C, R, P, schedule } from './schedule-fixture.mjs';
import { inspectMaintenanceHistory, loadMaintenanceMigrationPlan } from '../../prisma/maintenance-deployment-safety.mjs';
import { assessNarrowMemory } from './global-end.design.mjs';
const require = createRequire(import.meta.url);
const { MaintenanceAuthorization } = require('../../src/modules/maintenance/maintenance-authorization.ts');
const { MaintenancePlanRepository } = require('../../src/modules/maintenance/maintenance-plan.repository.ts');
const rep = new MaintenancePlanRepository(), auth = new MaintenanceAuthorization(undefined, rep);
const output = 'docs/reports/evidence/MAINTENANCE-STEP-05.2.1/native-results.json';
const evidence = { cases: [], queryPlans: {}, versions: { node: process.version, prisma: require('@prisma/client/package.json').version },
  limitations: ['Narrow pages collected in complete test memory; not bounded production loader', 'No durable operation or final End implemented', 'Synthetic assessment dates are explicit test inputs'] };
const f = await fixture();
const stringify = v => JSON.stringify(v, (_, x) => typeof x === 'bigint' ? String(x) : x);
let number = 0;
async function seedPlan(n = 0, options = {}) {
  const asset = await f.asset(), tag = ++number, anchor = options.anchor ?? '1990-01-01';
  const born = new Date(cal.addDays(cal.businessDate(anchor), -7) + 'T00:00:00Z');
  const completed = new Date(cal.addDays(cal.businessDate(anchor), n + 1) + 'T00:00:00Z');
  const plan = await f.owner.maintenancePlan.create({ data: { assetId: asset.id, planCode: 'END-' + tag, name: 'Global End synthetic',
    createdBy: f.actor.id, updatedBy: f.actor.id, createdAt: born, updatedAt: born, status: options.paused ? 'PAUSED' : 'ACTIVE' } });
  const r = await f.owner.maintenancePlanRevision.create({ data: { planId: plan.id, revisionNo: 1, effectiveSequenceNo: 1, firstOccurrenceIndex: 1,
    anchorDate: new Date(anchor + 'T00:00:00Z'), effectiveFrom: new Date(anchor + 'T00:00:00Z'), intervalValue: 1, intervalUnit: 'DAY', checklist,
    reason: 'Synthetic historical fixture', createdBy: f.actor.id, createdAt: born } });
  if (n) await f.owner.$executeRaw`INSERT INTO public.maintenance_periods(plan_id,asset_id,revision_id,occurrence_index,period_code,sequence_no,due_date,status,checklist,completed_at,created_at,updated_at)
    SELECT ${plan.id},${asset.id},${r.id},s,${'END-P-' + tag + '-'}||s,s,${anchor}::date+s,'COMPLETED',${JSON.stringify(checklist)}::jsonb,
      ${completed}::timestamptz,${born}::timestamptz,${completed}::timestamptz FROM generate_series(1,${n}::int) s`;
  if (n) await f.owner.$executeRaw`INSERT INTO public.maintenance_works(asset_id,work_code,source,period_id,due_date,checklist,status,assigned_to,assigned_by,assigned_at,started_at,completed_at,created_at,updated_at)
    SELECT asset_id,${'END-W-' + tag + '-'}||sequence_no,'PERIODIC',id,due_date,checklist,'COMPLETED',${f.actor.id},${f.actor.id},
      ${born}::timestamptz,${born}::timestamptz,${completed}::timestamptz,${born}::timestamptz,${completed}::timestamptz
      FROM public.maintenance_periods WHERE plan_id=${plan.id}`;
  if (options.paused) await f.owner.maintenancePause.create({ data: { planId: plan.id, pausedBy: f.actor.id, pausedAt: new Date(anchor + 'T00:00:00+07:00'), reason: 'Synthetic pause' } });
  return { plan, asset, r, anchor, today: cal.addDays(cal.businessDate(anchor), n || 1) };
}
async function assess(tx, seeded, today) {
  const start = performance.now(); let queries = 0, bytes = 0, transferredRows = 0, maxPage = 0;
  const q = async sql => { queries++; const rows = await tx.$queryRaw(sql); bytes += Buffer.byteLength(stringify(rows)); transferredRows += rows.length; maxPage = Math.max(maxPage, rows.length); return rows; };
  const { Prisma } = require('@prisma/client'), id = seeded.plan.id;
  const [progress] = await q(Prisma.sql`SELECT EXISTS(SELECT 1 FROM public.maintenance_works w JOIN public.maintenance_periods p ON p.id=w.period_id
    WHERE p.plan_id=${id} AND w.source='PERIODIC' AND w.status='IN_PROGRESS') AS found`);
  if (progress.found) return { kind: 'BLOCKER_FOUND', reason: 'IN_PROGRESS', queries, bytes, transferredRows, maxPage, ms: performance.now() - start };
  const [open] = await q(Prisma.sql`SELECT EXISTS(SELECT 1 FROM public.maintenance_periods p WHERE p.plan_id=${id} AND p.status='OPEN' AND p.due_date<=${today}::date
    AND NOT EXISTS(SELECT 1 FROM public.maintenance_pauses z WHERE z.plan_id=p.plan_id AND p.due_date>(z.paused_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
      AND p.due_date<=coalesce((z.resumed_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,${today}::date))) AS found`);
  if (open.found) return { kind: 'BLOCKER_FOUND', reason: 'OUTSTANDING_OBLIGATION', queries, bytes, transferredRows, maxPage, ms: performance.now() - start };
  const [bad] = await q(Prisma.sql`SELECT EXISTS(SELECT 1 FROM public.maintenance_works w JOIN public.maintenance_periods p ON p.id=w.period_id
    WHERE p.plan_id=${id} AND (w.asset_id<>p.asset_id OR w.source<>'PERIODIC' OR (w.status<>'CANCELLED' AND (w.due_date<>p.due_date OR w.checklist<>p.checklist)))) AS found`);
  if (bad.found) return { kind: 'UNKNOWN', reason: 'INCONSISTENT_FACTS' };
  const revisions = []; let no = 0;
  for (;;) {
    const page = await q(Prisma.sql`SELECT id,plan_id,revision_no,effective_sequence_no,first_occurrence_index,anchor_date::text,interval_value,interval_unit,effective_from::text
      FROM public.maintenance_plan_revisions WHERE plan_id=${id} AND revision_no>${no} ORDER BY revision_no LIMIT 512`);
    for (const r of page) revisions.push({ id: r.id, planId: r.plan_id, revisionNo: r.revision_no, effectiveSequenceNo: BigInt(r.effective_sequence_no),
      firstOccurrenceIndex: BigInt(r.first_occurrence_index), anchorDate: r.anchor_date, interval: { unit: r.interval_unit, value: r.interval_value }, effectiveFrom: r.effective_from });
    if (!page.length) break; no = page.at(-1).revision_no;
  }
  const periods = []; let sequence = 0;
  for (;;) {
    // No full work objects, cancellation notes, checklist or audit payloads.
    const page = await q(Prisma.sql`SELECT p.id,p.plan_id,p.revision_id,p.sequence_no,p.occurrence_index,p.due_date::text,p.status
      FROM public.maintenance_periods p WHERE p.plan_id=${id} AND p.sequence_no>${sequence} ORDER BY p.sequence_no LIMIT 512`);
    for (const p of page) periods.push({ id: p.id, planId: p.plan_id, revisionId: p.revision_id, sequenceNo: BigInt(p.sequence_no), occurrenceIndex: BigInt(p.occurrence_index), dueDate: p.due_date, status: p.status, works: [] });
    if (!page.length) break; sequence = page.at(-1).sequence_no;
  }
  const pauses = []; let lastDate = null, lastId = 0n;
  for (;;) {
    const key = lastDate === null ? Prisma.sql`true` : Prisma.sql`(paused_at,id)>(${lastDate}::timestamptz,${lastId})`;
    const page = await q(Prisma.sql`SELECT id,paused_at,resumed_at,paused_at::text AS cursor_at FROM public.maintenance_pauses WHERE plan_id=${id}
      AND ${key} ORDER BY paused_at,id LIMIT 512`);
    for (const p of page) pauses.push({ from: cal.businessDateFromInstant(p.paused_at.toISOString()), through: p.resumed_at ? cal.businessDateFromInstant(p.resumed_at.toISOString()) : null });
    if (!page.length) break; lastDate = page.at(-1).cursor_at; lastId = page.at(-1).id;
  }
  const context = { planId: id, lifecycle: seeded.plan.status, endedOn: null, assetEligible: true, metadataComplete: true, revisions, periods, pauses };
  // works:[] is only an adapter to THIS test model, after separate exact global
  // IN_PROGRESS/consistency probes in the same snapshot. Never a legacy context
  // and never supplied to production prepareSchedule/loadComplete/range engine.
  const answer = assessNarrowMemory(context, today);
  return { ...answer, queries, bytes, transferredRows, maxPage, narrowMemoryRows: revisions.length + periods.length + pauses.length,
    ms: performance.now() - start, workObjectsTransferred: 0, contextCompleteness: 'NARROW_TEST_MODEL_ONLY' };
}
async function locked(seeded, callback) {
  return f.db.$transaction(async tx => {
    await rep.assertRuntime(tx); await auth.authorize(tx, f.actor, 'maintenance.plan.manage');
    await rep.lockAsset(tx, seeded.asset.id); await rep.lockPlan(tx, seeded.plan.id);
    const scope = await auth.authorize(tx, f.actor, 'maintenance.plan.manage'); await auth.assertAsset(tx, seeded.asset.id, scope);
    return callback(tx);
  }, { isolationLevel: 'ReadCommitted', timeout: 30000, maxWait: 15000 });
}
async function record(name, action) {
  const item = { name, pass: false }; evidence.cases.push(item);
  item.result = await action(); item.pass = true;
  console.log(name + ': PASS');
}
try {
  for (const n of [2500, 5000, 10000]) await record(`complete history ${2 * n + 1} physical facts`, async () => {
    const s = await seedPlan(n);
    const a = await locked(s, tx => assess(tx, s, s.today)); assert.equal(a.kind, 'NO_BLOCKER_IN_COMPLETE_CONTEXT'); assert.ok(a.maxPage <= 512);
    return { ...a, actualPhysicalFacts: 2 * n + 1, expected: 'NO_BLOCKER_IN_COMPLETE_CONTEXT' };
  });
  await record('10001 cancelled work rows: positive early exit without loading history', async () => {
    const s = await seedPlan();
    const p = await f.owner.maintenancePeriod.create({ data: { planId: s.plan.id, assetId: s.asset.id, revisionId: s.r.id, sequenceNo: 1, occurrenceIndex: 1,
      periodCode: 'END-CANCELLED-P', dueDate: new Date(s.today + 'T00:00:00Z'), checklist } });
    await f.owner.$executeRaw`INSERT INTO public.maintenance_works(asset_id,work_code,source,period_id,due_date,checklist,status,cancelled_by,cancelled_at,cancel_reason,created_at,updated_at)
      SELECT ${s.asset.id},'END-CANCEL-'||x,'PERIODIC',${p.id},${s.today}::date,${JSON.stringify(checklist)}::jsonb,'CANCELLED',${f.actor.id},
        '2000-01-01'::timestamptz,'Synthetic cancelled history','2000-01-01'::timestamptz,'2000-01-01'::timestamptz FROM generate_series(1,10001) x`;
    const a = await locked(s, tx => assess(tx, s, s.today)); assert.equal(a.reason, 'OUTSTANDING_OBLIGATION'); assert.equal(a.queries, 2); return a;
  });
  await record('virtual applicable debt with no OPEN row', async () => {
    const s = await seedPlan(); const a = await locked(s, tx => assess(tx, s, s.today)); assert.equal(a.reason, 'OUTSTANDING_OBLIGATION'); return a;
  });
  await record('long open pause: arithmetic global negative proof', async () => {
    const s = await seedPlan(0, { paused: true, anchor: '1000-01-01' });
    const a = await locked(s, tx => assess(tx, s, '9999-12-31')); assert.equal(a.kind, 'NO_BLOCKER_IN_COMPLETE_CONTEXT'); assert.equal(a.metrics.virtualGaps, 1); return a;
  });
  await record('persisted same-S revisions, K>1 and two inherited tombstones: exact negative proof', async () => {
    const s = await seedPlan(), r = R({ anchorDate: s.anchor, effectiveFrom: s.anchor, interval: { unit: 'DAY', value: 1 } });
    let c = C({ revisions: [r], periods: [P(r, 1n, 1n, { status: 'COMPLETED' }), P(r, 5n, 5n, { status: 'NOT_APPLICABLE' }), P(r, 6n, 6n, { status: 'NOT_APPLICABLE' })] });
    c = schedule.proposeRevision(c, s.today, { id: 2n, anchorDate: s.today, interval: { unit: 'DAY', value: 2 } }).context;
    c = schedule.proposeRevision(c, s.today, { id: 3n, anchorDate: '1989-12-01', interval: { unit: 'DAY', value: 1 } }).context;
    for (const r of c.revisions.slice(1)) await f.owner.maintenancePlanRevision.create({ data: { planId: s.plan.id, revisionNo: r.revisionNo,
      effectiveSequenceNo: Number(r.effectiveSequenceNo), firstOccurrenceIndex: Number(r.firstOccurrenceIndex), anchorDate: new Date(r.anchorDate + 'T00:00:00Z'),
      effectiveFrom: new Date(r.effectiveFrom + 'T00:00:00Z'), intervalUnit: r.interval.unit, intervalValue: r.interval.value, checklist, reason: 'Synthetic same-S history', createdBy: f.actor.id } });
    for (const p of c.periods) await f.owner.maintenancePeriod.create({ data: { planId: s.plan.id, assetId: s.asset.id, revisionId: s.r.id,
      sequenceNo: Number(p.sequenceNo), occurrenceIndex: Number(p.occurrenceIndex), dueDate: new Date(p.dueDate + 'T00:00:00Z'), status: p.status,
      completedAt: p.status === 'COMPLETED' ? new Date() : null, createdAt: new Date('1989-01-01Z'), updatedAt: new Date('1989-01-01Z'), checklist, periodCode: 'END-MULTI-' + p.sequenceNo } });
    await f.owner.maintenancePlan.update({ where: { id: s.plan.id }, data: { status: 'PAUSED' } }); s.plan.status = 'PAUSED';
    await f.owner.maintenancePause.create({ data: { planId: s.plan.id, pausedBy: f.actor.id, pausedAt: new Date(s.today + 'T00:00:00+07:00'), reason: 'Synthetic skip' } });
    const a = await locked(s, tx => assess(tx, s, '1990-01-20')); assert.equal(a.kind, 'NO_BLOCKER_IN_COMPLETE_CONTEXT'); return a;
  });
  await record('513 pause facts: exact microsecond keyset across page boundary', async () => {
    const s = await seedPlan();
    await f.owner.$executeRaw`INSERT INTO public.maintenance_pauses(plan_id,paused_at,resumed_at,paused_by,resumed_by,reason)
      SELECT ${s.plan.id},'1990-01-01T00:00:00Z'::timestamptz+x*interval '1 microsecond',
      '1990-01-01T00:00:00Z'::timestamptz+x*interval '1 microsecond',${f.actor.id},${f.actor.id},'Synthetic timestamp boundary'
      FROM generate_series(1,513) x`;
    const a = await locked(s, tx => assess(tx, s, s.today));
    assert.equal(a.reason, 'OUTSTANDING_OBLIGATION'); assert.equal(a.narrowMemoryRows, 514); assert.equal(a.maxPage, 512); return a;
  });
  await record('all-plan IN_PROGRESS exists even with future due (owner only seeds synthetic state)', async () => {
    const s = await seedPlan(), date = cal.addDays(s.today, 20);
    const p = await f.owner.maintenancePeriod.create({ data: { planId: s.plan.id, assetId: s.asset.id, revisionId: s.r.id, sequenceNo: 21, occurrenceIndex: 21,
      dueDate: new Date(date + 'T00:00:00Z'), checklist, periodCode: 'END-PROGRESS-P' } });
    await f.owner.maintenanceWork.create({ data: { assetId: s.asset.id, periodId: p.id, dueDate: p.dueDate, checklist, source: 'PERIODIC', workCode: 'END-PROGRESS-W',
      status: 'IN_PROGRESS', assignedTo: f.actor.id, assignedBy: f.actor.id, assignedAt: new Date(), startedAt: new Date(), createdAt: new Date('1989-01-01Z') } });
    const a = await locked(s, tx => assess(tx, s, s.today)); assert.equal(a.reason, 'IN_PROGRESS'); assert.equal(a.queries, 1); return a;
  });
  await record('asset-plan lock protocol serializes a real unversioned runtime writer', async () => {
    const s = await seedPlan(), entered = deferred(), release = deferred(), writerPid = deferred(), other = f.runtime();
    const first = locked(s, async tx => { const [pid] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid`; entered.resolve(pid.pid); await release.promise; });
    await entered.promise;
    const second = other.$transaction(async tx => {
      const [pid] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid`; writerPid.resolve(pid.pid);
      await rep.lockAsset(tx, s.asset.id); await rep.lockPlan(tx, s.plan.id);
      await tx.$executeRaw`UPDATE public.maintenance_plans SET generation_cursor_sequence_no=1 WHERE id=${s.plan.id}`;
    }, { timeout: 30000 });
    let observed;
    try { observed = await waitForBlock(f.owner, await writerPid.promise); } finally { release.resolve(); }
    await Promise.all([first, second]);
    const plan = await f.db.maintenancePlan.findUniqueOrThrow({ where: { id: s.plan.id } });
    assert.equal(plan.lockVersion, 1n); assert.equal(plan.generationCursorSequenceNo, 1);
    return { observed, finalVersion: plan.lockVersion, cursor: plan.generationCursorSequenceNo, note: 'Test-only cursor write; no completion claim' };
  });
  await record('real runtime cross-page drift; lockVersion unchanged; repeatable read is stale across newer commit', async () => {
    const s = await seedPlan();
    const p = await f.owner.maintenancePeriod.create({ data: { planId: s.plan.id, assetId: s.asset.id, revisionId: s.r.id, sequenceNo: 1, occurrenceIndex: 1,
      periodCode: 'END-DRIFT-P', dueDate: new Date(s.today + 'T00:00:00Z'), checklist } });
    await f.owner.maintenanceWork.create({ data: { assetId: s.asset.id, periodId: p.id, workCode: 'END-DRIFT-W', source: 'PERIODIC', dueDate: p.dueDate, checklist } });
    const other = f.runtime();
    const read = tx => tx.$queryRaw`SELECT w.id,w.status,z.lock_version FROM public.maintenance_works w JOIN public.maintenance_periods p ON p.id=w.period_id
      JOIN public.maintenance_plans z ON z.id=p.plan_id WHERE p.plan_id=${s.plan.id}`;
    let before, repeat, fresh;
    await f.db.$transaction(async tx => {
      before = await read(tx);
      await other.$transaction(async writer => {
        await rep.lockAsset(writer, s.asset.id); await rep.lockPlan(writer, s.plan.id);
        await writer.$executeRaw`UPDATE public.maintenance_works SET status='CANCELLED',cancelled_by=${f.actor.id},cancelled_at=clock_timestamp(),cancel_reason='Synthetic drift',updated_at=clock_timestamp()
          WHERE period_id=${p.id} AND status='UNASSIGNED'`;
      });
      repeat = await read(tx);
    }, { isolationLevel: 'RepeatableRead', timeout: 30000 });
    fresh = await read(f.db);
    assert.equal(before[0].status, 'UNASSIGNED'); assert.equal(repeat[0].status, 'UNASSIGNED'); assert.equal(fresh[0].status, 'CANCELLED');
    assert.equal(before[0].lock_version, fresh[0].lock_version);
    return { before, repeat, fresh, conclusion: 'Different snapshots can change Q5-relevant facts without plan version change; this cancellation alone does not flip Q5' };
  });
  const { Prisma } = require('@prisma/client');
  const sample = await f.owner.maintenancePlan.findFirstOrThrow({ where: { planCode: 'END-3' } });
  for (const [name, sql] of [
    ['period_keyset', Prisma.sql`SELECT id,revision_id,sequence_no,occurrence_index,due_date,status FROM public.maintenance_periods WHERE plan_id=${sample.id} AND sequence_no>5000 ORDER BY sequence_no LIMIT 512`],
    ['in_progress_exists', Prisma.sql`SELECT EXISTS(SELECT 1 FROM public.maintenance_works w JOIN public.maintenance_periods p ON p.id=w.period_id WHERE p.plan_id=${sample.id} AND w.source='PERIODIC' AND w.status='IN_PROGRESS')`],
    ['open_exists', Prisma.sql`SELECT EXISTS(SELECT 1 FROM public.maintenance_periods WHERE plan_id=${sample.id} AND status='OPEN' AND due_date<=DATE '2030-01-01')`],
    ['work_inconsistency', Prisma.sql`SELECT EXISTS(SELECT 1 FROM public.maintenance_works w JOIN public.maintenance_periods p ON p.id=w.period_id WHERE p.plan_id=${sample.id} AND w.status<>'CANCELLED' AND (w.due_date<>p.due_date OR w.checklist<>p.checklist))`]
  ]) evidence.queryPlans[name] = await f.db.$queryRaw(Prisma.sql`EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) ${sql}`);
  const [clock] = await f.db.$queryRaw`SELECT clock_timestamp() AS instant,current_user AS role,version() AS postgres`;
  evidence.clock = clock; evidence.productionAcceptance = false;
  evidence.finalProfile = await inspectMaintenanceHistory(f.owner, loadMaintenanceMigrationPlan(process.cwd()), { runtimeProfile: true });
} finally {
  await f.close();
  writeFileSync(output, stringify(evidence) + '\n');
}
