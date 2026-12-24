import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { Prisma } from '@prisma/client';
import { foundationFixture, insert, migrate12, evidence, root, stringify, cleanEnv } from './resume-foundation.fixture.mjs';
import { migrate, psql, seed } from './fixture.mjs';
import { MAINTENANCE_TABLES, maintenanceManifest, inspectMaintenanceHistory } from '../../prisma/maintenance-deployment-safety.mjs';
import { readQrCatalog } from '../../prisma/qr-catalog.mjs';
import { readSecurityProfile } from '../../scripts/inspect-database-security-profile.mjs';
import { RESUME_TABLE, RESUME_MIGRATION, loadResumeMigrationPlan, readResumeSnapshot, inspectResumeHistory, resumeManifest, resumeProfile } from '../../prisma/maintenance-resume-deployment-safety.mjs';
import { prepareResumeRuntimeProfile } from '../../scripts/prepare-maintenance-resume-runtime-profile.mjs';
import { verifyResumeLocal } from '../../scripts/verify-maintenance-resume-local.mjs';

const states = [], drift = [], races = [], checks = [];
let nativeUniqueConstraintVerified = false;
const save = (name, value) => writeFileSync(join(evidence, name), stringify(value) + '\n');
const state = (code, constraint) => e => {
  states.push({ expected: code, actual: e.meta?.code, expectedConstraint: constraint ?? null, message: e.meta?.message ?? e.message });
  return e.code === 'P2010' && e.meta?.code === code && (!constraint || String(e.meta?.message).includes(constraint)
    || code === '23505' && constraint === 'maintenance_resume_one_live_operation' && nativeUniqueConstraintVerified && String(e.meta?.message).includes('Key (plan_id)='));
};
const rawInsert = async (db, table, v) => (await db.$queryRaw(Prisma.sql`INSERT INTO public.${Prisma.raw(table)} (${Prisma.join(Object.keys(v).map(Prisma.raw))})
 VALUES (${Prisma.join(Object.entries(v).map(([k, x]) => ['checklist','before_data','after_data'].includes(k) ? Prisma.sql`${x}::jsonb` : x))}) RETURNING *`))[0];
const live = ['VERIFYING','PREPARING','CLASSIFYING','READY'];
const now = new Date('2026-12-23T00:00:00Z');

test('Resume foundation: native stage12 representation, preservation, security and database primitives', { timeout: 600000 }, async t => {
  const f = await foundationFixture(); let sequence = 0;
  const { owner, runtime, freshOwner } = f;
  const base = b => ({ plan_id: b.plan.id, pause_id: b.pause.id, revision_id: b.revision.id, initiated_by: f.f.user,
    base_lock_version: 1n, row_version: 1n, revision_no: 1, original_generation_cursor: 0, classified_through_sequence_no: 0,
    phase: 'VERIFYING', pause_business_date: now, verification_cursor: '{}', created_at: now, updated_at: now });
  async function binding(extra = {}) {
    const asset = await owner.asset.create({ data: { assetCode: 'RS-' + (++sequence), assetName: 'Synthetic Resume fixture', modelId: (await owner.asset.findUnique({ where: { id: f.f.assets[0] } })).modelId, createdBy: f.f.user } });
    const plan = await rawInsert(owner, 'maintenance_plans', { asset_id: asset.id, plan_code: 'RS-' + sequence, name: 'Synthetic plan', status: 'PAUSED', created_by: f.f.user, updated_by: f.f.user, ...extra });
    const revision = await rawInsert(owner, 'maintenance_plan_revisions', { plan_id: plan.id, revision_no: 1, effective_sequence_no: 1, first_occurrence_index: 1,
      anchor_date: now, interval_value: 1, interval_unit: 'MONTH', effective_from: now, checklist: '[{"key":"inspect"}]', reason: 'Synthetic', created_by: f.f.user });
    const pause = await rawInsert(owner, 'maintenance_pauses', { plan_id: plan.id, paused_by: f.f.user, reason: 'Synthetic' });
    return { plan, revision, pause };
  }
  const advanced = (phase, extra = {}) => ({ phase, debt_frontier_sequence_no: 0,
    ...(['READY','COMPLETED'].includes(phase) ? { classification_as_of_date: now, context_certificate: '{}' } : {}),
    ...(['COMPLETED','CANCELLED'].includes(phase) ? { finished_at: now } : {}),
    ...(phase === 'COMPLETED' ? { final_cursor_sequence_no: 0 } : {}),
    ...(phase === 'CANCELLED' ? { cancelled_by: f.f.user, cancel_reason: 'Synthetic cancellation' } : {}), ...extra });
  async function rolledInsert(values, db = owner) {
    await assert.rejects(db.$transaction(async tx => { await insert(tx, values); throw Error('ROLLBACK_PROBE'); }), /ROLLBACK_PROBE/);
  }
  const audit = (db, b, action = 'ADVANCE_RESUME_PREPARATION', actor = f.f.user, entity = 'PLAN') => rawInsert(db, 'maintenance_audit_logs', {
    asset_id: b.plan.asset_id, plan_id: b.plan.id, entity_type: entity, entity_id: b.plan.id, action, actor_id: actor });
  try {
    const representative = await binding();
    const period = await rawInsert(owner, 'maintenance_periods', { plan_id: representative.plan.id, asset_id: representative.plan.asset_id, revision_id: representative.revision.id,
      sequence_no: 1, occurrence_index: 1, period_code: 'RS-PERIOD', due_date: now, checklist: '[{"key":"inspect"}]' });
    await rawInsert(owner, 'maintenance_works', { asset_id: period.asset_id, period_id: period.id, work_code: 'RS-WORK', source: 'PERIODIC', due_date: now, checklist: '[{"key":"inspect"}]' });
    await audit(owner, representative, 'CREATE_PLAN');
    const auth = randomUUID(); await owner.$executeRaw`INSERT INTO auth.users(id) VALUES(${auth}::uuid)`;
    await owner.$executeRaw`UPDATE public.users SET auth_user_id=${auth}::uuid WHERE id=${f.f.user}`;
    await owner.$queryRaw`SELECT * FROM public.insert_asset_qr_code(${f.f.assets[0]},${randomUUID()}::uuid)`;
    const header = await owner.assetTransaction.create({ data: { transactionCode: 'RS-ALLOCATION', transactionType: 'ALLOCATION', status: 'DRAFT', createdBy: f.f.user, allocationType: 'INDIVIDUAL' } });
    await owner.notification.create({ data: { recipientId: f.f.user, actorId: f.f.user, eventType: 'ALLOCATION_RECEIVED', eventKey: `ALLOCATION:${header.id}:ALLOCATION_RECEIVED:V1`, title: 'Synthetic', message: 'Synthetic', referenceType: 'ALLOCATION', referenceId: header.id } });
    const before = { rows: await f.snapshot(owner, MAINTENANCE_TABLES), catalog: await readQrCatalog(owner, MAINTENANCE_TABLES),
      security: await readSecurityProfile(owner, MAINTENANCE_TABLES), history: await owner.$queryRaw`SELECT * FROM public._prisma_migrations ORDER BY migration_name` };
    let freshSnapshot, afterCatalog;
    await t.test('A: fresh exact #1-#12, physical column inventory, five RESTRICT FKs and default-deny', async () => {
      freshSnapshot = await readResumeSnapshot(freshOwner);
      const c = freshSnapshot.catalog, cols = c.columns.filter(x => x.relname === RESUME_TABLE), constraints = c.constraints.filter(x => x.relname === RESUME_TABLE);
      assert.equal(cols.length, 23); assert.equal(constraints.filter(x => x.definition.startsWith('FOREIGN KEY')).length, 5);
      assert.equal(constraints.filter(x => x.definition.startsWith('CHECK')).length, 11);
      for (const fk of constraints.filter(x => x.definition.startsWith('FOREIGN KEY'))) assert.match(fk.definition, /ON UPDATE RESTRICT ON DELETE RESTRICT/);
      assert.equal(cols.find(x => x.attname === 'id').attidentity, 'd');
      assert.deepEqual(cols.filter(x=>!x.attnotnull).map(x=>x.attname),['cancel_reason','cancelled_by','classification_as_of_date','context_certificate','debt_frontier_sequence_no','final_cursor_sequence_no','finished_at']);
      const defaults = cols.filter(x => x.default_value !== null); assert.deepEqual(defaults.map(x => [x.attname, x.default_value]), [['prepared_pair_count','0']]);
      const expectedTypes = { id:'bigint', plan_id:'bigint', pause_id:'bigint', revision_id:'bigint', initiated_by:'bigint', base_lock_version:'bigint', row_version:'bigint', revision_no:'integer', original_generation_cursor:'integer', debt_frontier_sequence_no:'integer', classified_through_sequence_no:'integer', phase:'character varying(24)', pause_business_date:'date', classification_as_of_date:'date', verification_cursor:'jsonb', context_certificate:'jsonb', prepared_pair_count:'bigint', created_at:'timestamp(6) with time zone', updated_at:'timestamp(6) with time zone', finished_at:'timestamp(6) with time zone', cancelled_by:'bigint', cancel_reason:'text', final_cursor_sequence_no:'integer' };
      assert.deepEqual(Object.fromEntries(cols.map(x => [x.attname,x.type])), Object.fromEntries(Object.entries(expectedTypes).sort()));
      assert.equal(c.tables.find(x => x.relname === RESUME_TABLE).relrowsecurity, true);
      assert.deepEqual(c.triggers,before.catalog.triggers);assert.deepEqual(c.functions,before.catalog.functions);
      const oldExtra=maintenanceManifest().extraCatalog;
      assert.deepEqual(freshSnapshot.extra.functions,oldExtra.functions);
      assert.deepEqual(freshSnapshot.extra.sequences.filter(x=>x.relname!==RESUME_TABLE+'_id_seq'),oldExtra.sequences);
      assert.deepEqual(freshSnapshot.extra.relations.filter(x=>![RESUME_TABLE,RESUME_TABLE+'_id_seq'].includes(x.relname)),oldExtra.relations);
      assert.deepEqual(c.indexes.filter(x=>x.tablename===RESUME_TABLE).map(x=>x.indexname),['maintenance_resume_one_live_operation','maintenance_resume_operations_pkey','maintenance_resume_plan_created_id_idx']);
      assert.match(c.indexes.find(x=>x.indexname==='maintenance_resume_plan_created_id_idx').indexdef,/\(plan_id, created_at, id\)/);
      const client = f.connect(f.fresh); await assert.rejects(client.$queryRawUnsafe(`SELECT * FROM public.${RESUME_TABLE}`), state('42501'));
      await assert.rejects(client.$queryRaw`SELECT nextval('public.maintenance_resume_operations_id_seq')`, state('42501'));
      const [history] = await freshOwner.$queryRaw`SELECT count(*)::int AS n FROM public._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`;
      assert.equal(history.n, 12); assert.equal(c.tables.length, 27);
    });
    await t.test('B: #11->#12 preserves every old row, sequence, migration record and inherited security; exact additive catalog delta', async () => {
      const command = migrate12(f.upgrade);
      const rowsAfter = await f.snapshot(owner, MAINTENANCE_TABLES), securityAfter = await readSecurityProfile(owner, MAINTENANCE_TABLES);
      afterCatalog = await readQrCatalog(owner, MAINTENANCE_TABLES);
      assert.deepEqual(rowsAfter, before.rows); assert.deepEqual(securityAfter, before.security);
      assert.deepEqual((await owner.$queryRaw`SELECT * FROM public._prisma_migrations ORDER BY migration_name`).slice(0,11), before.history);
      assert.equal(await f.ormOwner.maintenanceResumeOperation.count(), 0);
      const clean = c => ({ ...c, constraints: c.constraints.filter(x => x.conname !== 'maintenance_pauses_id_plan_key' && x.conname !== 'maintenance_audit_logs_action_check'), indexes: c.indexes.filter(x => x.indexname !== 'maintenance_pauses_id_plan_key') });
      assert.deepEqual(clean(afterCatalog), clean(before.catalog));
      const oldAction = before.catalog.constraints.find(x => x.conname === 'maintenance_audit_logs_action_check').definition;
      const newAction = afterCatalog.constraints.find(x => x.conname === 'maintenance_audit_logs_action_check').definition;
      const literals = s => [...s.matchAll(/'([^']+)'/g)].map(x => x[1]);
      assert.deepEqual(literals(newAction).filter(x => !literals(oldAction).includes(x)), ['BEGIN_RESUME_PREPARATION','ADVANCE_RESUME_PREPARATION','CANCEL_RESUME_PREPARATION']);
      for (const action of literals(oldAction)) assert.ok(literals(newAction).includes(action));
      assert.equal(afterCatalog.constraints.length, before.catalog.constraints.length + 1);
      assert.equal(afterCatalog.indexes.length, before.catalog.indexes.length + 1);
      save('upgrade-preservation.json', { command, tables: 26, before, after: { rows: rowsAfter, catalog: afterCatalog, security: securityAfter }, oldDataUnchanged: true, noBackfill: true });
    });
    await t.test('Stage12 independently reviewed native manifest capture and actual non-owner profile', async () => {
      // Pin only after assertions above verified old objects and independent physical blueprint.
      const m = resumeManifest(); m.baselines = { 12: freshSnapshot.fingerprint }; m.extraCatalog = freshSnapshot.extra;
      const pre = await readResumeSnapshot(owner); m.preProfileBaseline = pre.fingerprint; m.preProfileSecurity = pre.security;
      writeFileSync(join(root, 'prisma/maintenance-resume-catalog-manifest-v1.json'), JSON.stringify(m, null, 2) + '\n');
      f.psql(await prepareResumeRuntimeProfile({ database: f.upgrade.name, port: 54329, dataDirectory: f.h.directory, adminRole: 'maintenance_local_admin' }));
      const actual = await readResumeSnapshot(owner);
      assert.deepEqual(actual.extra, freshSnapshot.extra);
      m.runtimeBaseline = actual.fingerprint; m.runtimeSecurity = actual.security;
      m.runtimePolicies = actual.security.policies.filter(p => p.tablename === RESUME_TABLE);
      assert.equal(m.runtimePolicies.length, 3); m.status = 'ISOLATED_NATIVE_CAPTURE_REVIEWED_BY_FOUNDATION_TESTS';
      writeFileSync(join(root, 'prisma/maintenance-resume-catalog-manifest-v1.json'), JSON.stringify(m, null, 2) + '\n');
      const plan = loadResumeMigrationPlan(root);
      assert.equal((await inspectResumeHistory(freshOwner, plan)).pass, true);
      assert.equal((await inspectResumeHistory(owner, plan, { runtimeProfile: true })).pass, true);
      const verified = await verifyResumeLocal({ env: f.env }); assert.equal(verified.runtime.role, 'ips_app_runtime_v1');
      save('catalog-verification.json', { versions: { node: process.version, prisma: Prisma.prismaVersion.client, postgres: (await owner.$queryRaw`SELECT version() AS v`)[0].v },
        freshMigration: f.freshMigration, verified, fresh: freshSnapshot, runtime: actual, noSharedDeployment: true });
      await assert.rejects(inspectMaintenanceHistory(owner, f.oldPlan), e => e.code === 'HISTORY_CONFLICT');
    });
    const b = await binding(), b2 = await binding();
    await t.test('C: generated Prisma round-trip preserves large BIGINT, shared relations, JSONB, DATE and timestamp microseconds', async () => {
      const high = 9007199254740993n;
      // Owner seeds exact high identities; runtime creates the operation through real FK bindings.
      await owner.$executeRaw`UPDATE public.maintenance_plan_revisions SET id=${high} WHERE id=${b.revision.id}`; b.revision.id = high;
      await owner.$executeRaw`UPDATE public.maintenance_pauses SET id=${high} WHERE id=${b.pause.id}`; b.pause.id = high;
      const v = base(b), row = await f.ormRuntime.maintenanceResumeOperation.create({ data: {
        planId: v.plan_id, pauseId: v.pause_id, revisionId: v.revision_id, initiatedBy: v.initiated_by,
        baseLockVersion: high, rowVersion: 1n, revisionNo: 1, originalGenerationCursor: 0, classifiedThroughSequenceNo: 0,
        phase: 'VERIFYING', pauseBusinessDate: now, verificationCursor: { schemaVersion: 1, key: high.toString() }, createdAt: now, updatedAt: now
      }, include: { plan: true, pause: true, revision: true, initiator: true, canceller: true } });
      assert.equal(row.baseLockVersion, high); assert.equal(row.pause.id, high); assert.equal(row.revision.id, high);
      assert.equal(row.plan.id, b.plan.id); assert.equal(row.initiator.id, f.f.user); assert.equal(row.canceller, null);
      assert.equal(row.pauseBusinessDate.toISOString(), now.toISOString()); assert.deepEqual(row.verificationCursor, { schemaVersion: 1, key: high.toString() });
      assert.equal(row.contextCertificate, null);
      await runtime.$executeRaw`UPDATE public.maintenance_resume_operations SET phase='CANCELLED',cancelled_by=${f.f.user},cancel_reason='Synthetic',finished_at=TIMESTAMPTZ '2026-12-23 00:00:00.123456+00',updated_at=TIMESTAMPTZ '2026-12-23 00:00:00.123456+00' WHERE id=${row.id}`;
      const read = await f.ormRuntime.maintenanceResumeOperation.findUnique({ where: { id: row.id }, include: { canceller: true } });
      assert.equal(read.canceller.id, f.f.user);
      assert.equal((await runtime.$queryRaw`SELECT to_char(finished_at AT TIME ZONE 'UTC','YYYY-MM-DD HH24:MI:SS.US') AS t FROM public.maintenance_resume_operations WHERE id=${row.id}`)[0].t, '2026-12-23 00:00:00.123456');
      assert.equal(read.finishedAt.toISOString(), '2026-12-23T00:00:00.123Z'); // JS Date precision is milliseconds; database retains six digits.
      const again = await insert(runtime, base(b)); assert.ok(again.id > 0n);
    });
    await t.test('D: exact native FK names, cross-plan binding and RESTRICT parent identity', async () => {
      const free = base(b2), absent = 9223372036854775807n;
      for (const [change, constraint] of [
        [{ plan_id: absent },'maintenance_resume_plan_fkey'], [{ pause_id: absent },'maintenance_resume_pause_plan_fkey'],
        [{ revision_id: absent },'maintenance_resume_revision_plan_fkey'], [{ initiated_by: absent },'maintenance_resume_initiator_fkey'],
        [{ ...advanced('CANCELLED'), cancelled_by: absent },'maintenance_resume_canceller_fkey'],
        [{ pause_id: b.pause.id },'maintenance_resume_pause_plan_fkey'], [{ revision_id: b.revision.id },'maintenance_resume_revision_plan_fkey']
      ]) await assert.rejects(insert(owner, { ...free, ...change }), state('23503', constraint));
      const ref = await insert(runtime, free);
      for (const [table, id, constraint] of [['maintenance_plans',b2.plan.id,'maintenance_resume_plan_fkey'],['maintenance_pauses',b2.pause.id,'maintenance_resume_pause_plan_fkey'],['maintenance_plan_revisions',b2.revision.id,'maintenance_resume_revision_plan_fkey']]) {
        // The pre-existing revision FK is checked first for plan deletion;
        // its exact native name is expected, never an arbitrary 23503 fallback.
        if (table === 'maintenance_plans') {
          await assert.rejects(owner.$executeRaw`DELETE FROM public.maintenance_plans WHERE id=${id}`,state('23503','maintenance_plan_revisions_plan_id_fkey'));
          await assert.rejects(owner.$executeRaw`UPDATE public.maintenance_plans SET id=id+100000 WHERE id=${id}`,state('23503','maintenance_plan_revisions_plan_id_fkey'));
          continue;
        }
        await assert.rejects(owner.$executeRaw(Prisma.sql`DELETE FROM public.${Prisma.raw(table)} WHERE id=${id}`), state('23503', constraint));
        await assert.rejects(owner.$executeRaw(Prisma.sql`UPDATE public.${Prisma.raw(table)} SET id=id+100000 WHERE id=${id}`), state('23503', constraint));
      }
      assert.ok(ref.id > 0n);
      // Dedicated initiator/canceller isolates the two new user constraints from old user FKs.
      const u = await owner.user.create({ data: { fullName:'Synthetic actor',email:'resume-actor@example.invalid',username:'resume-actor' } });
      const terminal = await insert(owner, { ...base(await binding()), ...advanced('CANCELLED'), initiated_by:u.id, cancelled_by:u.id });
      await assert.rejects(owner.$executeRaw`DELETE FROM public.users WHERE id=${u.id}`, state('23503','maintenance_resume_initiator_fkey'));
      await owner.$executeRaw`UPDATE public.maintenance_resume_operations SET initiated_by=${f.f.user} WHERE id=${terminal.id}`;
      await assert.rejects(owner.$executeRaw`DELETE FROM public.users WHERE id=${u.id}`, state('23503','maintenance_resume_canceller_fkey'));
      await assert.rejects(owner.$executeRaw`UPDATE public.users SET id=id+100000 WHERE id=${u.id}`,state('23503','maintenance_resume_canceller_fkey'));
    });
    const testBinding = await binding(), plain = base(testBinding);
    await t.test('E: phase, numeric, NULL-sensitive terminal metadata, Gregorian dates and timestamp boundaries', async () => {
      const cases = [
        [{ phase:'OTHER',debt_frontier_sequence_no:0 },'phase'], [{ id:0n },'numbers'],[{ plan_id:0n },'numbers'],[{ pause_id:-1n },'numbers'],[{ revision_id:0n },'numbers'],[{ initiated_by:0n },'numbers'],
        [{ base_lock_version:0n },'numbers'],[{ row_version:-1n },'numbers'],[{ revision_no:0 },'numbers'],[{ original_generation_cursor:-1 },'numbers'],
        [{ original_generation_cursor:1 },'numbers'],[{ debt_frontier_sequence_no:-1 },'numbers'],[{ prepared_pair_count:-1n },'numbers'],
        [{ phase:'PREPARING' },'frontier'],[{ ...advanced('READY'),classification_as_of_date:null },'classification'],[{ ...advanced('READY'),context_certificate:null },'classification'],
        [{ ...advanced('COMPLETED'),finished_at:null },'finished'],[{ ...advanced('COMPLETED'),final_cursor_sequence_no:null },'final_cursor'],
        [{ ...advanced('COMPLETED'),final_cursor_sequence_no:-1 },'numbers'],[{ ...advanced('COMPLETED'),context_certificate:null },'classification'],[{ ...advanced('COMPLETED'),classification_as_of_date:null },'classification'],
        [{ ...advanced('CANCELLED'),finished_at:null },'finished'],[{ ...advanced('CANCELLED'),cancelled_by:0n },'numbers'],
        [{ ...advanced('CANCELLED'),cancelled_by:null },'cancellation'],[{ ...advanced('CANCELLED'),cancel_reason:null },'cancellation'],
        [{ ...advanced('CANCELLED'),cancel_reason:'   ' },'cancellation'],[{ ...advanced('CANCELLED'),cancel_reason:'x'.repeat(2001) },'cancellation'],
        [{ finished_at:now },'finished'],[{ cancelled_by:f.f.user },'cancellation'],[{ cancel_reason:'reason' },'cancellation'],[{ final_cursor_sequence_no:0 },'final_cursor'],
        [{ updated_at:new Date('2026-12-22Z') },'time'],[{ ...advanced('CANCELLED'),finished_at:new Date('2026-12-22Z') },'finished']
      ];
      for (const [v, name] of cases) { await assert.rejects(insert(owner,{...plain,...v}), state('23514','maintenance_resume_'+name+'_check')); checks.push({ v, constraint:name }); }
      for (const phase of [...live,'COMPLETED','CANCELLED']) await rolledInsert({ ...plain,...advanced(phase),...(phase==='VERIFYING'?{debt_frontier_sequence_no:null}:{}) });
      for (const field of ['pause_business_date','classification_as_of_date']) for (const literal of ["DATE '0001-01-01'-interval '1 year'","DATE '10000-01-01'"]) {
        await assert.rejects(owner.$transaction(async tx => { const r = await insert(tx,plain); await tx.$executeRaw(Prisma.sql`UPDATE public.maintenance_resume_operations SET ${Prisma.raw(field)}=${Prisma.raw(literal)} WHERE id=${r.id}`); }), state('23514','maintenance_resume_dates_check'));
      }
      await assert.rejects(insert(owner,{...plain,revision_no:2147483648}), state('22003'));
      await rolledInsert({...plain,...advanced('CANCELLED'),debt_frontier_sequence_no:null,context_certificate:null,classification_as_of_date:null});
    });
    await t.test('F: JSONB object/NULL and exact serialized UTF8 byte limits for both fields', async () => {
      for (const field of ['verification_cursor','context_certificate']) {
        for (const v of ['[]','"text"','1','true','null']) await assert.rejects(insert(owner,{...plain,[field]:v}),state('23514',field==='verification_cursor'?'maintenance_resume_cursor_json_check':'maintenance_resume_certificate_json_check'));
        for (const n of [16384,16385]) {
          const value = JSON.stringify({v:'ắ'.repeat(5458)+'x'.repeat(n-8-5458*3)});
          const [actual] = await owner.$queryRaw`SELECT octet_length(${value}::jsonb::text) AS bytes`;
          // jsonb canonical adds one space after colon: overhead is 9, corrected using native measured size.
          const adjusted = JSON.stringify({v:'ắ'.repeat(5458)+'x'.repeat(n-9-5458*3)});
          assert.equal((await owner.$queryRaw`SELECT octet_length(${adjusted}::jsonb::text) AS bytes`)[0].bytes,n);
          if (n===16384) await rolledInsert({...plain,[field]:adjusted});
          else await assert.rejects(insert(owner,{...plain,[field]:adjusted}),state('23514',field==='verification_cursor'?'maintenance_resume_cursor_json_check':'maintenance_resume_certificate_json_check'));
          checks.push({field,n,measuredUnadjusted:actual.bytes,canonicalBytes:n});
        }
      }
      await assert.rejects(insert(owner,{...plain,verification_cursor:null}),state('23502'));
      await rolledInsert({...plain,context_certificate:null});
    });
    await t.test('G/H: all live predicates, terminal reuse and real runtime INSERT initial-state restrictions', async () => {
      const probe = await insert(runtime,base(await binding()));
      const columns = Object.keys(base(b)).join(',');
      try { psql(f.h,f.upgrade.name,`\\set VERBOSITY verbose\nINSERT INTO public.maintenance_resume_operations(${columns}) SELECT ${columns} FROM public.maintenance_resume_operations WHERE id=${probe.id};`,'ips_app_runtime_v1');assert.fail('Native duplicate must fail'); }
      catch(error){assert.match(error.message,/23505/);assert.match(error.message,/maintenance_resume_one_live_operation/);nativeUniqueConstraintVerified=true;states.push({expected:'23505',actual:'23505',expectedConstraint:'maintenance_resume_one_live_operation',nativeConstraint:'maintenance_resume_one_live_operation',nativeVerbose:error.message,prismaDriverOmitsUniqueConstraintName:true});}
      for (const phase of live) await assert.rejects(owner.$transaction(async tx => { await insert(tx,{...plain,...advanced(phase)}); await assert.rejects(insert(tx,plain),state('23505','maintenance_resume_one_live_operation')); throw Error('ROLLBACK_PROBE'); }), /ROLLBACK_PROBE/);
      await owner.$transaction(async tx => { await insert(tx,{...plain,...advanced('CANCELLED')}); await insert(tx,{...plain,...advanced('COMPLETED')}); await insert(tx,plain); throw Error('ROLLBACK_PROBE'); }).catch(e=>assert.match(e.message,/ROLLBACK_PROBE/));
      for (const v of [{row_version:2n},{classified_through_sequence_no:1},{prepared_pair_count:1n},{debt_frontier_sequence_no:0},{classification_as_of_date:now},{context_certificate:'{}'},...['PREPARING','CLASSIFYING','READY','COMPLETED','CANCELLED'].map(advanced)])
        await assert.rejects(insert(runtime,{...plain,...v}),state('42501'));
    });
    let operation;
    await t.test('H/I: actual runtime 13-column progress ACL, immutable denies, terminal isolation and unrelated-role access', async () => {
      operation = await insert(runtime,plain);
      await runtime.$executeRaw`UPDATE public.maintenance_resume_operations SET row_version=2,debt_frontier_sequence_no=0,classified_through_sequence_no=0,phase='READY',classification_as_of_date=${now},verification_cursor='{}',context_certificate='{}',prepared_pair_count=1,updated_at=${now} WHERE id=${operation.id}`;
      const spec = resumeProfile(), allCols = freshSnapshot.catalog.columns.filter(x=>x.relname===RESUME_TABLE).map(x=>x.attname);
      for (const c of allCols.filter(x=>!spec.updateColumns.includes(x))) await assert.rejects(runtime.$executeRawUnsafe(`UPDATE public.maintenance_resume_operations SET ${c}=${c}`),state('42501'));
      const [priv] = await owner.$queryRaw`SELECT has_table_privilege('ips_app_runtime_v1','public.maintenance_resume_operations','UPDATE') AS table_update,
        has_sequence_privilege('ips_app_runtime_v1','public.maintenance_resume_operations_id_seq','USAGE') AS seq_usage,
        has_sequence_privilege('ips_app_runtime_v1','public.maintenance_resume_operations_id_seq','SELECT,UPDATE') AS seq_other`;
      assert.deepEqual(priv,{table_update:false,seq_usage:true,seq_other:false});
      for (const sql of ['DELETE FROM public.maintenance_resume_operations','TRUNCATE public.maintenance_resume_operations','ALTER TABLE public.maintenance_resume_operations ADD COLUMN intrusion int','DROP TABLE public.maintenance_resume_operations','CREATE TABLE public.resume_intrusion(id int)',"SELECT setval('public.maintenance_resume_operations_id_seq',1)",'ALTER SEQUENCE public.maintenance_resume_operations_id_seq RESTART','UPDATE public.maintenance_audit_logs SET action=action','UPDATE public.maintenance_plan_revisions SET reason=reason','SELECT * FROM public.maintenance_inspections','ALTER ROLE ips_app_runtime_v1 BYPASSRLS','GRANT ips_migration_owner_v1 TO ips_app_runtime_v1'])
        await assert.rejects(runtime.$queryRawUnsafe(sql),state('42501'));
      await runtime.$queryRaw`SELECT nextval('public.maintenance_resume_operations_id_seq')`;
      await runtime.$executeRawUnsafe('GRANT SELECT ON public.maintenance_resume_operations TO anon');
      const denied=[];
      for(const role of ['anon','authenticated','service_role','ips_qr_backfill_v1','ips_security_provisioner_v1']) {
        const client=f.connect(f.upgrade,role);
        await assert.rejects(client.$queryRawUnsafe(`SELECT * FROM public.${RESUME_TABLE}`),state('42501'));
        await assert.rejects(client.$queryRaw`SELECT nextval('public.maintenance_resume_operations_id_seq')`,state('42501'));
        const [p]=await owner.$queryRaw`SELECT has_any_column_privilege(${role},'public.maintenance_resume_operations','SELECT,INSERT,UPDATE,REFERENCES') AS columns,has_table_privilege(${role},'public.maintenance_resume_operations','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS tables,has_sequence_privilege(${role},'public.maintenance_resume_operations_id_seq','USAGE,SELECT,UPDATE') AS sequence`;
        assert.deepEqual(p,{columns:false,tables:false,sequence:false}); denied.push({role,...p});
      }
      await runtime.$executeRaw`UPDATE public.maintenance_resume_operations SET phase='CANCELLED',finished_at=${now},cancelled_by=${f.f.user},cancel_reason='Synthetic' WHERE id=${operation.id}`;
      const beforeTerminal=await f.ormOwner.maintenanceResumeOperation.findUnique({where:{id:operation.id}});
      for(const phase of ['VERIFYING','CANCELLED']) assert.equal(await runtime.$executeRaw`UPDATE public.maintenance_resume_operations SET phase=${phase},row_version=row_version+1 WHERE id=${operation.id}`,0);
      assert.deepEqual(await f.ormOwner.maintenanceResumeOperation.findUnique({where:{id:operation.id}}),beforeTerminal);
      const completed=await insert(owner,{...base(await binding()),...advanced('COMPLETED')});
      assert.equal(await runtime.$executeRaw`UPDATE public.maintenance_resume_operations SET row_version=row_version+1 WHERE id=${completed.id}`,0);
      save('privilege-matrix.json',{runtime:priv,denied,updateColumns:spec.updateColumns,terminalAffected:0,sqlStates:states});
    });
    async function contention(name,first,second) {
      const a=f.connect(f.upgrade),c=f.connect(f.upgrade); let release,ready,winnerPid,loserPid;
      const held=new Promise(r=>release=r),started=new Promise(r=>ready=r);
      const winner=a.$transaction(async tx=>{winnerPid=(await tx.$queryRaw`SELECT pg_backend_pid() AS pid`)[0].pid;const r=await first(tx);ready();await held;return r;},{timeout:15000});
      await started;
      const losing=c.$transaction(async tx=>{loserPid=(await tx.$queryRaw`SELECT pg_backend_pid() AS pid`)[0].pid;return second(tx);},{timeout:15000}).then(value=>({value}),error=>({error}));
      let observed;
      try{const deadline=Date.now()+8000;while(Date.now()<deadline){if(loserPid){const [r]=await owner.$queryRaw`SELECT pid,wait_event_type,pg_blocking_pids(pid) AS blockers FROM pg_stat_activity WHERE pid=${loserPid}`;if(r?.wait_event_type==='Lock'&&r.blockers.includes(winnerPid)){observed=r;break;}}await new Promise(r=>setTimeout(r,10));}assert.ok(observed,'real lock overlap required');assert.notEqual(winnerPid,loserPid);}finally{release();}
      const won=await winner,lost=await losing;races.push({name,winnerPid,loserPid,...observed});return{won,lost};
    }
    await t.test('G: concurrent actual non-owner INSERT waits on distinct backend and loses exact partial unique constraint',async()=>{
      const v=base(await binding());
      // psql preserves PostgreSQL's structured constraint diagnostic, which the
      // installed Prisma driver drops for the contended unique-error path.
      const start=()=>{
        const child=spawn(join(root,'archive/qr-postgres/pgsql/bin/psql.exe'),['-X','-w','-qAt','-v','ON_ERROR_STOP=1'],{windowsHide:true,env:{...cleanEnv(),PGHOST:'127.0.0.1',PGPORT:'54329',PGDATABASE:f.upgrade.name,PGUSER:'ips_app_runtime_v1'}});
        const output={stdout:'',stderr:'',child};child.stdout.on('data',x=>output.stdout+=x);child.stderr.on('data',x=>output.stderr+=x);
        output.done=new Promise((resolve,reject)=>{child.on('error',reject);child.on('exit',code=>resolve(code));});return output;
      };
      const a=start(),c=start(),sql=`INSERT INTO public.maintenance_resume_operations(plan_id,pause_id,revision_id,initiated_by,base_lock_version,row_version,revision_no,original_generation_cursor,classified_through_sequence_no,phase,pause_business_date,verification_cursor,created_at,updated_at) VALUES(${v.plan_id},${v.pause_id},${v.revision_id},${v.initiated_by},1,1,1,0,0,'VERIFYING',DATE '2026-12-23','{}',TIMESTAMPTZ '2026-12-23Z',TIMESTAMPTZ '2026-12-23Z');\n`;
      const wait=async predicate=>{const end=Date.now()+8000;while(Date.now()<end){if(await predicate())return;await new Promise(r=>setTimeout(r,10));}throw Error('Native contention deadline');};
      let observed,winnerPid,loserPid;
      try{
        a.child.stdin.write("\\set VERBOSITY verbose\nBEGIN; SELECT 'PID='||pg_backend_pid();\n"+sql+"SELECT 'HELD';\n");
        await wait(()=>a.stdout.includes('HELD'));winnerPid=Number(a.stdout.match(/PID=(\d+)/)[1]);
        c.child.stdin.end("\\set VERBOSITY verbose\nBEGIN; SELECT 'PID='||pg_backend_pid();\n"+sql+'COMMIT;\n');
        await wait(async()=>{const match=c.stdout.match(/PID=(\d+)/);if(!match)return false;loserPid=Number(match[1]);const [r]=await owner.$queryRaw`SELECT pid,wait_event_type,pg_blocking_pids(pid) AS blockers FROM pg_stat_activity WHERE pid=${loserPid}`;if(r?.wait_event_type==='Lock'&&r.blockers.includes(winnerPid)){observed=r;return true;}return false;});
        assert.notEqual(winnerPid,loserPid);a.child.stdin.end('COMMIT;\n');assert.equal(await a.done,0);assert.notEqual(await c.done,0);
        assert.match(c.stderr,/23505/);assert.match(c.stderr,/CONSTRAINT NAME:  maintenance_resume_one_live_operation/);
        races.push({name:'INSERT',winnerPid,loserPid,...observed,loserSqlState:'23505',constraint:'maintenance_resume_one_live_operation',nativeStderr:c.stderr});
      }finally{for(const x of [a,c]){if(!x.child.stdin.destroyed)x.child.stdin.end('ROLLBACK;\n');if(x.child.exitCode===null)x.child.kill();}}
      assert.equal(await f.ormRuntime.maintenanceResumeOperation.count({where:{planId:v.plan_id,phase:{in:live}}}),1);
    });
    await t.test('J: parameterized CAS expected/stale/concurrent/terminal and transaction rollback primitive',async()=>{
      const r=await insert(runtime,base(await binding()));const cas=(db,version)=>db.$executeRaw`UPDATE public.maintenance_resume_operations SET row_version=row_version+1,verification_cursor='{"probe":1}' WHERE id=${r.id} AND row_version=${version} AND phase IN ('VERIFYING','PREPARING','CLASSIFYING','READY')`;
      assert.equal(await cas(runtime,1n),1);assert.equal(await cas(runtime,1n),0);
      const result=await contention('CAS',tx=>cas(tx,2n),tx=>cas(tx,2n));assert.equal(result.won,1);assert.equal(result.lost.value,0);
      assert.equal((await f.ormRuntime.maintenanceResumeOperation.findUnique({where:{id:r.id}})).rowVersion,3n);
      await assert.rejects(runtime.$transaction(async tx=>{assert.equal(await cas(tx,3n),1);throw Error('CAS_FAULT');}),/CAS_FAULT/);
      assert.equal((await f.ormRuntime.maintenanceResumeOperation.findUnique({where:{id:r.id}})).rowVersion,3n);
      await runtime.$executeRaw`UPDATE public.maintenance_resume_operations SET phase='CANCELLED',finished_at=${now},cancelled_by=${f.f.user},cancel_reason='Synthetic' WHERE id=${r.id}`;
      assert.equal(await cas(runtime,3n),0);save('concurrency.json',{races,casFinalVersion:'3',casRollback:true});
    });
    await t.test('K/L: operation insert/progress/cancel plus audit roll back at every fault boundary and preserve unrelated rows',async()=>{
      const b=await binding(),r=await insert(runtime,base(b));
      const rowsOnly=async()=>Object.fromEntries(Object.entries(await f.snapshot(owner,[...MAINTENANCE_TABLES,RESUME_TABLE])).map(([k,v])=>[k,v.rows]));
      for(const mode of ['insert','progress','cancel'])for(const boundary of ['operation','audit','commit','actor','action','constraint']){
        const insertionBinding=mode==='insert'?await binding():null;
        const before=await rowsOnly();
        await assert.rejects(runtime.$transaction(async tx=>{
          if(mode==='insert')await insert(tx,base(insertionBinding));
          else if(mode==='progress')await tx.$executeRaw`UPDATE public.maintenance_resume_operations SET row_version=row_version+1,verification_cursor='{"progress":1}' WHERE id=${r.id}`;
          else await tx.$executeRaw`UPDATE public.maintenance_resume_operations SET phase='CANCELLED',finished_at=${now},cancelled_by=${f.f.user},cancel_reason='Synthetic' WHERE id=${r.id}`;
          if(boundary==='operation')throw Error('FAULT');
          await audit(tx,b,boundary==='action'?'UNKNOWN':'ADVANCE_RESUME_PREPARATION',boundary==='actor'?null:f.f.user);
          if(boundary==='constraint')await audit(tx,b,'UNKNOWN_AFTER_AUDIT');
          throw Error('FAULT');
        }),e=>boundary==='actor'||boundary==='action'||boundary==='constraint'?state('23514')(e):/FAULT/.test(e.message));
        assert.deepEqual(await rowsOnly(),before);
      }
      for(const action of ['BEGIN_RESUME_PREPARATION','ADVANCE_RESUME_PREPARATION','CANCEL_RESUME_PREPARATION']){
        await audit(runtime,b,action);await assert.rejects(audit(runtime,b,action,null),state('23514','maintenance_audit_logs_actor_check'));
      }
      for(const [action,entity]of [['MATERIALIZE_PERIOD','PERIOD'],['GENERATE_WORK','WORK'],['ADVANCE_CURSOR','PLAN']])await audit(runtime,b,action,null,entity);
      await assert.rejects(audit(runtime,b,'CREATE_PLAN',null),state('23514','maintenance_audit_logs_actor_check'));
      await assert.rejects(audit(runtime,b,'BEGIN_RESUME_PREPARATION',f.f.user,'WORK'),state('23514','maintenance_audit_logs_action_check'));
    });
    await t.test('M: exact stage12 source/history/catalog/ACL/RLS drift rejection, clean before and after',async()=>{
      const plan=loadResumeMigrationPlan(root),good=()=>inspectResumeHistory(owner,plan,{runtimeProfile:true});assert.equal((await good()).pass,true);
      const mutations=[
        ['missing history',`DELETE FROM public._prisma_migrations WHERE migration_name='${RESUME_MIGRATION}'`],
        ['checksum',`UPDATE public._prisma_migrations SET checksum='bad' WHERE migration_name='${RESUME_MIGRATION}'`],
        ['unknown history',"INSERT INTO public._prisma_migrations(id,checksum,migration_name,finished_at) VALUES('unknown','bad','20261225000000_unknown',now())"],
        ['failed history',`UPDATE public._prisma_migrations SET finished_at=NULL WHERE migration_name='${RESUME_MIGRATION}'`],
        ['missing table','DROP TABLE public.maintenance_resume_operations'],['missing column','ALTER TABLE public.maintenance_resume_operations DROP COLUMN verification_cursor CASCADE'],
        ['column type','ALTER TABLE public.maintenance_resume_operations ALTER COLUMN created_at TYPE timestamptz(3)'],['default','ALTER TABLE public.maintenance_resume_operations ALTER COLUMN prepared_pair_count SET DEFAULT 1'],
        ['missing FK','ALTER TABLE public.maintenance_resume_operations DROP CONSTRAINT maintenance_resume_pause_plan_fkey'],
        ['wrong FK','ALTER TABLE public.maintenance_resume_operations DROP CONSTRAINT maintenance_resume_plan_fkey; ALTER TABLE public.maintenance_resume_operations ADD CONSTRAINT maintenance_resume_plan_fkey FOREIGN KEY(plan_id) REFERENCES public.assets(id) NOT VALID'],
        ['missing partial','DROP INDEX public.maintenance_resume_one_live_operation'],
        ['wrong predicate',"DROP INDEX public.maintenance_resume_one_live_operation; CREATE UNIQUE INDEX maintenance_resume_one_live_operation ON public.maintenance_resume_operations(plan_id) WHERE phase='VERIFYING'"],
        ['missing CHECK','ALTER TABLE public.maintenance_resume_operations DROP CONSTRAINT maintenance_resume_phase_check'],
        ['JSON limit','ALTER TABLE public.maintenance_resume_operations DROP CONSTRAINT maintenance_resume_cursor_json_check; ALTER TABLE public.maintenance_resume_operations ADD CONSTRAINT maintenance_resume_cursor_json_check CHECK(octet_length(verification_cursor::text)<=16385)'],
        ['RLS','ALTER TABLE public.maintenance_resume_operations DISABLE ROW LEVEL SECURITY'],['owner','ALTER TABLE public.maintenance_resume_operations OWNER TO maintenance_local_admin'],
        ['BYPASSRLS','ALTER ROLE ips_app_runtime_v1 BYPASSRLS'],['membership','GRANT ips_migration_owner_v1 TO ips_app_runtime_v1'],
        ['broad UPDATE','GRANT UPDATE ON public.maintenance_resume_operations TO ips_app_runtime_v1'],['immutable UPDATE','GRANT UPDATE(initiated_by) ON public.maintenance_resume_operations TO ips_app_runtime_v1'],
        ['sequence UPDATE','GRANT UPDATE ON SEQUENCE public.maintenance_resume_operations_id_seq TO ips_app_runtime_v1'],['client grant','GRANT SELECT ON public.maintenance_resume_operations TO anon'],
        ['policy','CREATE POLICY intrusion ON public.maintenance_resume_operations FOR SELECT TO anon USING(true)'],
        ['default ACL','ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO anon'],['old object','ALTER TABLE public.assets ADD COLUMN intrusion int']
      ];
      for(const [name,sql]of mutations){let code;await assert.rejects(owner.$transaction(async tx=>{
        // Controlled statements are separated; Prisma prepared statements reject multiple commands.
        for(const statement of sql.split(';').map(x=>x.trim()).filter(Boolean))await tx.$executeRawUnsafe(statement);
        await assert.rejects(inspectResumeHistory(tx,plan,{runtimeProfile:true}),e=>{code=e.code;return ['HISTORY_CONFLICT','CATALOG_DRIFT','RESUME_SECURITY_DRIFT'].includes(code);});throw Error('ROLLBACK_DRIFT');
      },{timeout:30000}),/ROLLBACK_DRIFT/);drift.push({name,rejected:code});}
      assert.equal((await good()).pass,true);save('drift-results.json',{cleanBefore:true,cases:drift,cleanAfter:true});
    });
    await t.test('N: prerequisite/schema-conflict failure rolls back additive migration with stage11 data intact',async()=>{
      const target=await f.target('resume_atomicity');migrate(target,11);
      const seeded=await seed(target.db);
      await rawInsert(target.db,'maintenance_plans',{asset_id:seeded.assets[0],plan_code:'ATOMICITY',name:'Synthetic preservation',created_by:seeded.user,updated_by:seeded.user});
      const rowsBefore=await f.snapshot(target.db,MAINTENANCE_TABLES);
      await target.db.$executeRaw`CREATE TABLE public.maintenance_resume_operations(id bigint)`;
      const before=await readQrCatalog(target.db,MAINTENANCE_TABLES);
      let message;try{psql(f.h,target.name,readFileSync(join(root,'prisma/migrations',RESUME_MIGRATION,'migration.sql'),'utf8'));assert.fail('Must fail');}catch(e){message=e.message;assert.match(message,/already exists/);}
      assert.deepEqual(await readQrCatalog(target.db,MAINTENANCE_TABLES),before);
      assert.deepEqual(await f.snapshot(target.db,MAINTENANCE_TABLES),rowsBefore);
      assert.equal((await target.db.$queryRaw`SELECT count(*)::int AS n FROM public._prisma_migrations`)[0].n,11);
      await target.db.$executeRaw`DROP TABLE public.maintenance_resume_operations`;
      await target.db.$executeRaw`UPDATE public._prisma_migrations SET checksum='bad' WHERE migration_name='20261222173120_add_maintenance_foundation'`;
      assert.throws(()=>psql(f.h,target.name,readFileSync(join(root,'prisma/migrations',RESUME_MIGRATION,'migration.sql'),'utf8')),/prerequisite/i);
      assert.deepEqual(await readQrCatalog(target.db,MAINTENANCE_TABLES),before);
      assert.deepEqual(await f.snapshot(target.db,MAINTENANCE_TABLES),rowsBefore);
      save('migration-atomicity.json',{schemaConflictFailed:true,prerequisiteFailed:true,oldCatalogUnchanged:true,oldRowsAndSequencesUnchanged:true,syntheticRows:rowsBefore,successfulStage12:false,message});
    });
  } finally {
    let previous={};try{previous=JSON.parse(readFileSync(join(evidence,'source-checks.json'),'utf8'));}catch{/* First isolated execution. */}
    save('source-checks.json',{...previous,nativeSqlStates:states,checks,driftCases:drift.length,concurrency:races});
    await f.close();
  }
});
