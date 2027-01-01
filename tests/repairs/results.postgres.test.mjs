import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { repairFixture, RepairService } from './fixture.mjs';

const require = createRequire(import.meta.url);
const { NextRequest } = require('next/server');
const { createRepairController } = require('../../src/modules/repairs/repair.controller.ts');
const appError = expected => error => error?.code === expected;
const sqlState = expected => error => error?.meta?.code === expected;

test('Repair result and technical history on an owned PostgreSQL cluster', { timeout: 240000 }, async t => {
  const f = await repairFixture();
  const { owner, runtime, tech, manager, otherTech, outside, npt } = f;
  let seq = 0;
  const key = label => 'result-' + label + '-' + (++seq);

  try {
    // The stand-in has transaction-local persistence and is never selected by a production route.
    f.psql(`CREATE SCHEMA repair_assessment_fixture;
      CREATE TABLE repair_assessment_fixture.snapshots (asset_id bigint PRIMARY KEY, version bigint NOT NULL, assessed_at timestamptz);
      GRANT USAGE ON SCHEMA repair_assessment_fixture TO ips_app_runtime_v1;
      GRANT SELECT, UPDATE(version,assessed_at) ON repair_assessment_fixture.snapshots TO ips_app_runtime_v1;`);
    const provider = {
      async read(tx, id) {
        return (await tx.$queryRaw`SELECT s.version AS "assetVersion", a.condition_status AS "effectiveCondition",
          to_char(s.assessed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "effectiveAssessedAt"
          FROM repair_assessment_fixture.snapshots s JOIN public.assets a ON a.id=s.asset_id WHERE s.asset_id=${id}`)[0] ?? null;
      },
      async prepareNew(_tx, assessment, before) {
        return { assetVersion: before.assetVersion + 1n, effectiveCondition: assessment.conditionAfter, effectiveAssessedAt: assessment.assessedAt };
      },
      async applyNew(tx, { assetId, before, after, actorId, resultId }) {
        assert.equal(await tx.$executeRaw`UPDATE repair_assessment_fixture.snapshots
          SET version=${after.assetVersion},assessed_at=${after.effectiveAssessedAt}::timestamptz
          WHERE asset_id=${assetId} AND version=${before.assetVersion}`, 1);
        assert.equal(await tx.$executeRaw`UPDATE public.assets SET condition_status=${after.effectiveCondition}
          WHERE id=${assetId} AND condition_status=${before.effectiveCondition}`, 1);
        await tx.assetHistory.create({ data: {
          assetId, changedBy: actorId, eventType: 'REPAIRED', referenceType: 'REPAIR_RESULT', referenceId: resultId,
          fieldName: 'condition_status', oldValue: before.effectiveCondition, newValue: after.effectiveCondition,
        } });
        return after;
      },
    };
    const repair = new RepairService(runtime, undefined, undefined, provider);
    async function fixture({ assetFields = {}, mode = 'START', actor = tech, latest = null } = {}) {
      const asset = await f.asset({ conditionStatus: 'DEGRADED', ...assetFields });
      await owner.$executeRaw`INSERT INTO repair_assessment_fixture.snapshots(asset_id,version,assessed_at)
        VALUES(${asset.id},7,${latest}::timestamptz)`;
      const { data } = await repair.create(actor.actor, key('create'), { assetId: String(asset.id), mode, description: 'Camera mất tín hiệu' });
      const id = BigInt(data.id);
      const detail = await repair.detail(actor.actor, id, {});
      const observationId = detail.observations[0].id;
      const input = {
        expectedVersion: data.version, expectedAssetVersion: '7', content: 'Đã phục hồi đầu nối, kiểm tra hình ảnh ổn định',
        outcome: 'REPAIRED', hasRepairActivity: true, functionalCheckPassed: true,
        observationDispositions: [{ observationId, disposition: 'RESOLVED', evidence: 'Tín hiệu đạt' }],
        assessment: { mode: 'NEW', conditionAfter: 'GOOD', assessedAt: new Date(Date.now() - 5000).toISOString(), evidence: 'Kiểm hình ảnh tại chỗ' },
      };
      return { asset, id, data, observationId, input };
    }
    const confirm = (x, input = x.input, actor = tech, requestKey = key('confirm')) => repair.confirmResult(actor.actor, x.id, requestKey, input);
    const submit = (x, input, actor, requestKey = key('http')) => {
      const request = new NextRequest('http://localhost/api/repairs/' + x.id + '/results', {
        method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': requestKey }, body: JSON.stringify(input),
      });
      return createRepairController(repair, async () => actor.actor).confirmResult(request, { params: Promise.resolve({ id: String(x.id) }) });
    };
    const assertError = async (response, status, code) => {
      assert.equal(response.status, status);
      const body = await response.json();
      assert.equal(body.success, false);
      assert.equal(body.error.code, code);
      assert.equal(Object.hasOwn(body, 'data'), false);
    };
    const at = (x, assessedAt) => ({ ...x.input, assessment: { ...x.input.assessment, assessedAt } });
    const assessmentGrant = async actor => {
      const [grant] = await owner.$queryRaw`SELECT g.id FROM public.permission_scope_grants g
        JOIN public.user_roles ur ON ur.id=g.user_role_id AND ur.role_id=g.role_id
        JOIN public.role_permissions rp ON rp.id=g.role_permission_id AND rp.role_id=g.role_id
        JOIN public.permissions p ON p.id=rp.permission_id
        WHERE ur.user_id=${actor.id} AND p.permission_code='repair.assessment.update' AND g.is_active`;
      return grant.id;
    };
    const counts = async x => ({
      result: await owner.repairResult.count({ where: { repairId: x.id } }),
      revision: await owner.repairResultRevision.count({ where: { repairId: x.id } }),
      dispositions: await owner.repairRevisionObservation.count({ where: { repairId: x.id } }),
      audit: await owner.repairAuditLog.count({ where: { repairId: x.id, action: 'CONFIRM_RESULT' } }),
      receipt: await owner.repairRequest.count({ where: { repairId: x.id, operation: 'CONFIRM_RESULT' } }),
      history: await owner.assetHistory.count({ where: { assetId: x.asset.id, referenceType: 'REPAIR_RESULT' } }),
    });
    const noResult = { result: 0, revision: 0, dispositions: 0, audit: 0, receipt: 0, history: 0 };

    await t.test('TC-F01 different microseconds under the same key return 409 without duplicate writes', async () => {
      const x = await fixture(), requestKey = key('micros');
      const first = await submit(x, at(x, '2025-04-15T12:30:00.123001Z'), tech, requestKey);
      assert.equal(first.status, 201);
      assert.equal((await first.json()).data.result.assessedAt, '2025-04-15T12:30:00.123001Z');
      const before = await counts(x);
      await assertError(await submit(x, at(x, '2025-04-15T12:30:00.123999Z'), tech, requestKey), 409, 'IDEMPOTENCY_CONFLICT');
      assert.deepEqual(before, { result: 1, revision: 1, dispositions: 1, audit: 1, receipt: 1, history: 1 });
      assert.deepEqual(await counts(x), before);
    });

    await t.test('TC-F02 different offsets for the same microsecond replay the original receipt', async () => {
      const x = await fixture(), requestKey = key('offset');
      const first = await submit(x, at(x, '2025-04-15T00:30:00.001Z'), tech, requestKey);
      const replay = await submit(x, at(x, '2025-04-14T20:30:00.001000-04:00'), tech, requestKey);
      assert.equal(first.status, 201);
      assert.equal(replay.status, 200);
      const original = (await first.json()).data;
      assert.equal(original.result.assessedAt, '2025-04-15T00:30:00.001000Z');
      assert.deepEqual((await replay.json()).data, original);
      assert.deepEqual(await counts(x), { result: 1, revision: 1, dispositions: 1, audit: 1, receipt: 1, history: 1 });
    });

    await t.test('TC-F03 compares and persists microseconds against the authoritative effective snapshot', async () => {
      const latest = '2025-04-15T12:30:00.123500Z';
      const x = await fixture({ latest });
      assert.equal((await repair.detail(tech.actor, x.id, {})).assessmentContext.effectiveAssessedAt, latest);
      for (const stale of ['2025-04-15T12:30:00.123499Z', latest])
        await assertError(await submit(x, at(x, stale), tech), 409, 'STALE_ASSESSMENT');
      assert.deepEqual(await counts(x), noResult);
      assert.equal((await provider.read(runtime, x.asset.id)).effectiveAssessedAt, latest);
      assert.deepEqual(await owner.asset.findUniqueOrThrow({ where: { id: x.asset.id } }), x.asset);

      const newer = '2025-04-15T12:30:00.123501Z';
      const response = await submit(x, at(x, newer), tech);
      assert.equal(response.status, 201);
      assert.equal((await response.json()).data.result.assessedAt, newer);
      const [stored] = await owner.$queryRaw`SELECT
        to_char(r.assessed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "assessedAt",
        r.confirmed_at=rr.closed_at AND r.confirmed_at=rv.created_at AS "sameClosureTime"
        FROM public.repair_results r JOIN public.repairs rr ON rr.id=r.repair_id
        JOIN public.repair_result_revisions rv ON rv.result_id=r.id WHERE r.repair_id=${x.id}`;
      assert.deepEqual(stored, { assessedAt: newer, sameClosureTime: true });
      assert.equal((await provider.read(runtime, x.asset.id)).effectiveAssessedAt, newer);
      assert.equal((await repair.detail(tech.actor, x.id, {})).result.assessedAt, newer);
      assert.equal((await repair.assetHistory(tech.actor, x.asset.id, {})).data[0].result.assessedAt, newer);
    });

    await t.test('TC-F04 unassigned WAITING or CANCELLED returns 409 to a fully authorized technician', async () => {
      const x = await fixture({ mode: 'WAIT' });
      assert.equal(x.data.assigneeId, null);
      await assertError(await submit(x, x.input, tech), 409, 'INVALID_STATE');
      const { data: cancelled } = await repair.change(manager.actor, x.id, key('cancel-unassigned'), 'CANCEL',
        { expectedVersion: x.data.version, reason: 'Test unassigned cancellation' });
      await assertError(await submit(x, { ...x.input, expectedVersion: cancelled.version }, tech), 409, 'INVALID_STATE');
      assert.deepEqual(await counts(x), noResult);
    });

    await t.test('TC-F05 IN_PROGRESS requires the appointed technician', async () => {
      const x = await fixture();
      await assertError(await submit(x, x.input, otherTech), 403, 'FORBIDDEN');
      assert.deepEqual(await counts(x), noResult);
    });

    await t.test('TC-F06 authorization precedes the state check even for unassigned WAITING', async () => {
      const x = await fixture({ mode: 'WAIT' });
      await assertError(await submit(x, x.input, outside), 404, 'REPAIR_NOT_FOUND');
      await assertError(await submit(x, x.input, manager), 403, 'FORBIDDEN');
      assert.deepEqual(await counts(x), noResult);
    });

    await t.test('TC-F07 CLOSED replay after revocation returns 403 without exposing the receipt', async () => {
      const x = await fixture(), requestKey = key('revoked');
      assert.equal((await submit(x, x.input, tech, requestKey)).status, 201);
      const before = await counts(x);
      const grantId = await assessmentGrant(tech);
      await owner.permissionScopeGrant.update({ where: { id: grantId }, data: { isActive: false } });
      try {
        await assertError(await submit(x, x.input, tech, requestKey), 403, 'FORBIDDEN');
        await assertError(await submit(x, { ...x.input, notes: 'Changed' }, tech, requestKey), 403, 'FORBIDDEN');
      } finally {
        await owner.permissionScopeGrant.update({ where: { id: grantId }, data: { isActive: true } });
      }
      assert.equal((await submit(x, x.input, tech, requestKey)).status, 200);
      assert.deepEqual(await counts(x), before);
    });
    let completed;

    await t.test('TC01 and TC11 NEW closes a repaired case and preserves ownership, location and lifecycle', async () => {
      const x = await fixture({ assetFields: { lifecycleStatus: 'IN_USE', custodianId: npt.id } });
      assert.ok((await repair.detail(tech.actor, x.id, {})).allowedActions.includes('CONFIRM_RESULT'));
      const response = await confirm(x);
      assert.equal(response.replayed, false);
      assert.equal(response.data.repair.status, 'CLOSED');
      assert.equal(response.data.repair.finalOutcome, 'REPAIRED');
      assert.equal(response.data.repair.version, String(BigInt(x.data.version) + 1n));
      assert.equal(response.data.repair.closedAt, response.data.result.confirmedAt);
      assert.equal(response.data.result.assetVersionAfter, '8');
      assert.deepEqual(await counts(x), { result: 1, revision: 1, dispositions: 1, audit: 1, receipt: 1, history: 1 });
      const last = await owner.asset.findUniqueOrThrow({ where: { id: x.asset.id } });
      assert.deepEqual(last, { ...x.asset, conditionStatus: 'GOOD' });
      const history = await owner.assetHistory.findFirstOrThrow({ where: { assetId: last.id, referenceType: 'REPAIR_RESULT' } });
      assert.deepEqual([history.eventType, history.fieldName, history.referenceId, history.oldValue, history.newValue, history.changedBy],
        ['REPAIRED', 'condition_status', BigInt(response.data.result.id), 'DEGRADED', 'GOOD', tech.id]);
      completed = { ...x, result: response.data.result };
    });

    await t.test('TC02 counts NO_FAULT_FOUND independently from repaired cases', async () => {
      const x = await fixture();
      await assert.rejects(confirm(x, { ...x.input, hasRepairActivity: false }), appError('INVALID_OUTCOME'));
      await assert.rejects(confirm(x, { ...x.input, outcome: 'NO_FAULT_FOUND', hasRepairActivity: false }), appError('INVALID_OUTCOME'));
      await assert.rejects(confirm(x, { ...x.input, assessment: { mode: 'KEEP', reason: 'Thử trạng thái không được phép' } }), appError('INVALID_OUTCOME'));
      const response = await confirm(x, { ...x.input, outcome: 'NO_FAULT_FOUND', hasRepairActivity: false,
        observationDispositions: [{ observationId: x.observationId, disposition: 'NOT_CONFIRMED', evidence: 'Quan sát đủ phạm vi' }] });
      assert.equal(response.data.result.effectiveOutcome, 'NO_FAULT_FOUND');
      const filtered = await repair.list(tech.actor, { outcome: 'NO_FAULT_FOUND' });
      assert.deepEqual(filtered.summary, { open: 0, closed: 1, cancelled: 0, repaired: 0, noFaultFound: 1, unresolved: 0 });
      assert.equal(filtered.data[0].id, String(x.id));
    });

    await t.test('TC03 UNRESOLVED NEW and KEEP preserve the required assessment snapshots', async () => {
      for (const mode of ['NEW', 'KEEP']) {
        const x = await fixture();
        const response = await confirm(x, { ...x.input, outcome: 'UNRESOLVED', functionalCheckPassed: false,
          content: 'Tồn tại lỗi phần cứng, kết thúc đợt vì không có phương án, đề xuất thay thiết bị.',
          observationDispositions: [{ observationId: x.observationId, disposition: 'UNRESOLVED', evidence: 'Lỗi phần cứng vẫn còn' }],
          assessment: mode === 'NEW' ? { ...x.input.assessment, conditionAfter: 'BROKEN' } : { mode, reason: 'Chưa có đủ căn cứ để đổi tình trạng' },
        });
        assert.equal(response.data.repair.status, 'CLOSED');
        assert.equal(response.data.result.conditionAfter, mode === 'NEW' ? 'BROKEN' : 'DEGRADED');
        assert.equal(response.data.result.assetVersionAfter, mode === 'NEW' ? '8' : '7');
        assert.equal((await counts(x)).history, mode === 'NEW' ? 1 : 0);
        if (mode === 'KEEP') {
          assert.equal(response.data.result.assessedAt, null);
          assert.deepEqual(await owner.asset.findUnique({ where: { id: x.asset.id } }), x.asset);
        }
      }
    });

    await t.test('TC04 rejects every non-executing state with a new request key', async () => {
      const a = await fixture({ mode: 'WAIT' });
      const assigned = (await repair.change(manager.actor, a.id, key('assign'), 'ASSIGN',
        { expectedVersion: a.data.version, assigneeId: String(tech.id) })).data;
      await assert.rejects(confirm(a, { ...a.input, expectedVersion: assigned.version }), appError('INVALID_STATE'));
      const cancelled = (await repair.change(manager.actor, a.id, key('cancel'), 'CANCEL',
        { expectedVersion: assigned.version, reason: 'Hủy bản test' })).data;
      await assert.rejects(confirm(a, { ...a.input, expectedVersion: cancelled.version }), appError('INVALID_STATE'));
      const b = await fixture();
      const paused = (await repair.change(tech.actor, b.id, key('pause'), 'PAUSE',
        { expectedVersion: b.data.version, reason: 'Dừng', remainingWork: 'Kiểm tra lại' })).data;
      await assert.rejects(confirm(b, { ...b.input, expectedVersion: paused.version }), appError('INVALID_STATE'));
      await assert.rejects(confirm(completed), appError('INVALID_STATE'));
      assert.deepEqual(await counts(a), noResult);
      assert.deepEqual(await counts(b), noResult);
    });

    await t.test('TC05 and TC06 enforce actor, assignee, permissions and data scope', async () => {
      const x = await fixture();
      for (const actor of [otherTech, manager, f.admin]) await assert.rejects(confirm(x, x.input, actor), appError('FORBIDDEN'));
      await assert.rejects(confirm(x, x.input, outside), appError('REPAIR_NOT_FOUND'));
      await assert.rejects(repair.confirmResult({ id: tech.id, subject: 'invalid' }, x.id, key('invalid'), x.input), appError('AUTH_REQUIRED'));
      assert.deepEqual(await counts(x), noResult);
    });

    await t.test('TC07 rejects stale Repair version, Asset version and equal or older assessedAt', async () => {
      const latest = new Date(Date.now() - 30000);
      const x = await fixture({ latest });
      await assert.rejects(confirm(x, { ...x.input, expectedVersion: '9' }), appError('VERSION_CONFLICT'));
      await assert.rejects(confirm(x, { ...x.input, expectedAssetVersion: '6' }), appError('ASSET_VERSION_CONFLICT'));
      for (const assessedAt of [latest.toISOString(), new Date(latest.valueOf() - 1000).toISOString()]) {
        await assert.rejects(confirm(x, { ...x.input, assessment: { ...x.input.assessment, assessedAt } }), appError('STALE_ASSESSMENT'));
      }
      assert.deepEqual(await counts(x), noResult);
    });

    await t.test('TC08 replays the same receipt, rejects changed payload and serializes simultaneous closes', async () => {
      const x = await fixture(), first = key('first'), second = key('second');
      const race = await Promise.allSettled([confirm(x, x.input, tech, first), confirm(x, x.input, tech, second)]);
      const winner = race.findIndex(item => item.status === 'fulfilled');
      assert.ok(winner >= 0);
      assert.equal(race[1 - winner].reason.code, 'INVALID_STATE');
      const committedKey = [first, second][winner];
      const replay = await confirm(x, x.input, tech, committedKey);
      assert.equal(replay.replayed, true);
      assert.deepEqual(replay.data, race[winner].value.data);
      await assert.rejects(confirm(x, { ...x.input, notes: 'Khác nội dung' }, tech, committedKey), appError('IDEMPOTENCY_CONFLICT'));

      const grantId = await assessmentGrant(tech);
      await owner.permissionScopeGrant.update({ where: { id: grantId }, data: { isActive: false } });
      try { await assert.rejects(confirm(x, x.input, tech, committedKey), appError('FORBIDDEN')); }
      finally { await owner.permissionScopeGrant.update({ where: { id: grantId }, data: { isActive: true } }); }
      assert.deepEqual(await counts(x), { result: 1, revision: 1, dispositions: 1, audit: 1, receipt: 1, history: 1 });
    });

    await t.test('TC09 AssetHistory or Repair audit failure rolls back the entire result', async () => {
      for (const [table, condition] of [['asset_histories', "reference_type IS DISTINCT FROM 'REPAIR_RESULT'"],
        ['repair_audit_logs', "action<>'CONFIRM_RESULT'"]]) {
        const x = await fixture();
        await owner.$executeRawUnsafe('ALTER TABLE public.' + table + ' ADD CONSTRAINT repair_test_fault CHECK (' + condition + ') NOT VALID');
        try { await assert.rejects(confirm(x)); }
        finally { await owner.$executeRawUnsafe('ALTER TABLE public.' + table + ' DROP CONSTRAINT repair_test_fault'); }
        assert.deepEqual(await counts(x), noResult);
        assert.deepEqual(await owner.asset.findUnique({ where: { id: x.asset.id } }), x.asset);
        assert.equal((await owner.repair.findUnique({ where: { id: x.id } })).status, 'IN_PROGRESS');
        assert.equal((await provider.read(runtime, x.asset.id)).assetVersion, 7n);
      }
    });

    await t.test('TC10 detail and asset history preserve the final snapshot and enforce scope', async () => {
      const detail = await repair.detail(npt.actor, completed.id, {});
      assert.equal(detail.finalOutcome, 'REPAIRED');
      assert.equal(detail.result.conditionBefore, 'DEGRADED');
      assert.equal(detail.result.observationDispositions[0].observationId, completed.observationId);
      assert.deepEqual(detail.allowedActions, []);
      const history = await repair.assetHistory(tech.actor, completed.asset.id, { status: 'CLOSED', page: '1', limit: '1' });
      assert.equal(history.pagination.total, 1);
      assert.equal(history.data[0].result.resultId, completed.result.id);
      assert.equal(history.data[0].repairId, String(completed.id));
      assert.deepEqual((await repair.assetHistory(tech.actor, completed.asset.id, { page: '2', limit: '1' })).data, []);
      await assert.rejects(repair.assetHistory(outside.actor, completed.asset.id, {}), appError('REPAIR_NOT_FOUND'));
      const assets = await repair.assetHistory(tech.actor, (await f.asset()).id, {});
      assert.deepEqual(assets.data, []);
      assert.equal(assets.pagination.total, 0);
      const recurrent = await repair.create(tech.actor, key('recurrent'), {
        assetId: String(completed.asset.id), previousRepairId: String(completed.id), description: 'Tái diễn',
      });
      assert.equal(recurrent.data.previousRepairId, String(completed.id));
    });

    await t.test('TC12 the production assessment port fails closed with no writes', async () => {
      const x = await fixture();
      await assert.rejects(f.service.confirmResult(tech.actor, x.id, key('no-provider'), x.input), appError('ASSESSMENT_UNAVAILABLE'));
      const detail = await f.service.detail(tech.actor, x.id, {});
      assert.equal(detail.assessmentContext, null);
      assert.ok(detail.blockReasons.includes('ASSESSMENT_UNAVAILABLE'));
      assert.ok(!detail.allowedActions.includes('CONFIRM_RESULT'));
      assert.deepEqual(await counts(x), noResult);
    });

    await t.test('Exact observation set and the expected version prevent omission, foreign rows and concurrent additions', async () => {
      const x = await fixture(), foreign = await fixture();
      const disposition = x.input.observationDispositions[0];
      for (const observationDispositions of [[], [disposition, disposition], [{ ...disposition, observationId: foreign.observationId }]]) {
        await assert.rejects(confirm(x, { ...x.input, observationDispositions }), appError('OBSERVATION_CONFLICT'));
      }
      const added = await repair.change(tech.actor, x.id, key('add'), 'OBSERVE', { expectedVersion: x.input.expectedVersion, description: 'Bổ sung' });
      const excluded = await repair.change(tech.actor, x.id, key('exclude'), 'EXCLUDE',
        { expectedVersion: added.data.version, reason: 'Trùng' }, BigInt(added.data.observationId));
      await assert.rejects(confirm(x, { ...x.input, expectedVersion: excluded.data.version, observationDispositions: [
        disposition, { ...disposition, observationId: added.data.observationId },
      ] }), appError('OBSERVATION_CONFLICT'));

      const y = await fixture();
      const race = await Promise.allSettled([confirm(y), repair.change(tech.actor, y.id, key('race-observe'), 'OBSERVE',
        { expectedVersion: y.input.expectedVersion, description: 'Bổ sung đồng thời' })]);
      assert.equal(race.filter(item => item.status === 'fulfilled').length, 1);
      assert.equal(race.find(item => item.status === 'rejected').reason.code, 'VERSION_CONFLICT');
    });

    await t.test('Native integrity, append-only security and stage #17 RLS under the runtime role', async () => {
      const x = await fixture();
      // Prisma hides SQLSTATE on errors raised while COMMIT runs deferred triggers.
      assert.throws(() => f.psql(`\\set VERBOSITY verbose
        BEGIN;
        UPDATE public.repairs
        SET status='CLOSED',closed_at=statement_timestamp(),updated_at=statement_timestamp(),
          technical_activity_declared=true,lock_version=lock_version+1 WHERE id=${x.id};
        COMMIT;`), /23514: A closed repair requires its final result/);
      assert.throws(() => f.psql(`\\set VERBOSITY verbose
        BEGIN;
        INSERT INTO public.repair_results(repair_id,asset_id,content,has_repair_activity,
          functional_check_passed,assessment_mode,condition_before,condition_after,assessment_evidence,asset_version_before,asset_version_after,confirmed_by)
          VALUES(${x.id},${x.asset.id},'Test',false,false,'KEEP','GOOD','GOOD','Reason',1,1,${tech.id});
        COMMIT;`), /23514: A result requires a closed repair/);
      assert.equal((await owner.repair.findUnique({ where: { id: x.id } })).status, 'IN_PROGRESS');
      assert.deepEqual(await counts(x), noResult);
      await assert.rejects(owner.$executeRaw`UPDATE public.repair_observations SET description='Không được sửa' WHERE repair_id=${completed.id}`, sqlState('23514'));
      await assert.rejects(owner.$executeRaw`UPDATE public.repair_results SET content='Không được sửa' WHERE repair_id=${completed.id}`, sqlState('23514'));
      await assert.rejects(owner.$executeRaw`INSERT INTO public.repair_results(repair_id,asset_id,content,has_repair_activity,
        functional_check_passed,assessment_mode,condition_before,condition_after,assessment_evidence,asset_version_before,asset_version_after,confirmed_by)
        VALUES(${x.id},${completed.asset.id},'Kết quả',false,false,'KEEP','GOOD','GOOD','Lý do',1,1,${tech.id})`, sqlState('23503'));
      for (const table of ['repair_results', 'repair_result_revisions', 'repair_revision_observations']) {
        for (const role of ['anon', 'authenticated', 'service_role']) {
          const db = f.connect(role);
          try { await assert.rejects(db.$queryRawUnsafe('SELECT 1 FROM public.' + table), sqlState('42501')); }
          finally { await db.$disconnect(); }
        }
        await assert.rejects(runtime.$executeRawUnsafe('DELETE FROM public.' + table + ' WHERE FALSE'), sqlState('42501'));
        assert.equal((await runtime.$queryRawUnsafe("SELECT row_security_active('public." + table + "'::regclass) AS active"))[0].active, true);
      }
    });
  } finally {
    const cleanup = await f.close();
    assert.equal(cleanup.stopped && cleanup.clusterRemoved, true);
  }
});
