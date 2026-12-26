import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calendar as cal, revision as rev, schedule as s, D, C, P, R, budget, error, freeze } from './schedule-fixture.mjs';

test('S/K mapping excludes only inherited holes; inverse preserves global identity and bigint precision', () => {
  const boundary = { effectiveSequenceNo: 2n, firstOccurrenceIndex: 1n };
  assert.equal(rev.occurrenceForGlobal(boundary, [3n], 2n), 1n);
  assert.equal(rev.occurrenceForGlobal(boundary, [3n], 3n), null);
  assert.equal(rev.globalForOccurrence(boundary, [3n], 2n), 4n);
  const large = { effectiveSequenceNo: 2147483640n, firstOccurrenceIndex: 1n };
  assert.equal(rev.globalForOccurrence(large, [2147483641n], 2n), 2147483642n);
  assert.throws(() => rev.globalForOccurrence(large, [], 100n), error('INDEX_OUT_OF_RANGE'));
  assert.throws(() => rev.occurrenceForGlobal(boundary, [3n, 3n], 4n), error('INCONSISTENT_CONTEXT'));
});

test('Q1 MONTH 1 -> MONTH 2 chooses k1 while retaining completed prefix and materialized future IDs', () => {
  const r = R(), old = C({ periods: [P(r, 1n, 1n, { status: 'COMPLETED' }), P(r, 2n, 2n)] }); freeze(old);
  const next = s.proposeRevision(old, D('2027-03-25'), { id: 2n, anchorDate: D('2027-01-31'), interval: { unit: 'MONTH', value: 2 } });
  assert.equal(next.revision.effectiveSequenceNo, 2n); assert.equal(next.revision.firstOccurrenceIndex, 1n);
  assert.equal(next.revision.effectiveFrom, '2027-03-26');
  assert.equal(next.remappedPeriods[0].id, 102n); assert.equal(next.remappedPeriods[0].dueDate, '2027-03-31');
  assert.equal(next.context.periods[0], old.periods[0]);
});

test('Anchor/unit changes and successive revisions sharing S select latest revision deterministically', () => {
  let context = C({ periods: [P(R(), 1n, 1n, { status: 'COMPLETED' }), P(R(), 2n, 2n)] });
  for (const [id, date, anchor, unit, value, due] of [
    [2n, '2027-03-25', '2027-03-10', 'MONTH', 1, '2027-04-10'],
    [3n, '2027-03-26', '2027-03-10', 'MONTH', 2, '2027-05-10'],
    [4n, '2027-03-27', '2027-03-01', 'WEEK', 5, '2027-04-05']]) {
    const result = s.proposeRevision(context, D(date), { id, anchorDate: D(anchor), interval: { unit, value } });
    assert.equal(result.remappedPeriods[0].id, 102n); assert.equal(result.remappedPeriods[0].dueDate, due);
    assert.equal(result.revision.effectiveSequenceNo, 2n); context = result.context;
  }
  assert.equal(rev.ownerOf(rev.prepareSchedule(context), 2n).id, 4n);
  assert.equal(context.revisions.length, 4);
});

test('New anchor can require K>1 independently of global S', () => {
  const context = C({ periods: [P(R(), 1n, 1n)] });
  const result = s.proposeRevision(context, D('2027-03-25'), { id: 2n, anchorDate: D('2027-01-01'), interval: { unit: 'MONTH', value: 1 } });
  assert.equal(result.revision.effectiveSequenceNo, 2n); assert.equal(result.revision.firstOccurrenceIndex, 3n);
});

test('Unstarted work is remapped with period; cancelled work snapshots remain untouched', () => {
  const oldDue = D('2027-03-31');
  const context = C({ periods: [P(R(), 2n, 2n, { works: [{ id: 1n, status: 'UNASSIGNED', dueDate: oldDue }, { id: 2n, status: 'CANCELLED', dueDate: oldDue }] })] });
  const result = s.proposeRevision(freeze(context), D('2027-03-25'), { id: 2n, anchorDate: D('2027-03-10'), interval: { unit: 'MONTH', value: 1 } });
  const p = result.remappedPeriods[0]; assert.equal(p.dueDate, '2027-04-10'); assert.equal(p.works[0].dueDate, p.dueDate);
  assert.equal(p.works[1], context.periods[0].works[1]);
});

test('Due/overdue prefix remains frozen; future started/completed history rejects whole revision', () => {
  const r = R(), context = C({ periods: [P(r, 1n, 1n), P(r, 2n, 2n)] });
  const result = s.proposeRevision(context, D('2027-03-31'), { id: 2n, anchorDate: D('2027-03-10'), interval: { unit: 'MONTH', value: 1 } });
  assert.equal(result.revision.effectiveSequenceNo, 3n); assert.deepEqual(result.context.periods, context.periods);
  for (const status of ['COMPLETED', 'IN_PROGRESS']) {
    const p = P(r, 2n, 2n, status === 'COMPLETED' ? { status } : { works: [{ id: 1n, status, dueDate: D('2027-03-31') }] });
    assert.throws(() => s.proposeRevision(C({ periods: [p] }), D('2027-03-25'), { id: 2n, anchorDate: D('2027-03-10'), interval: { unit: 'MONTH', value: 1 } }), error('REVISION_CONFLICT'));
  }
});

test('Inherited NA slot retains ID/revision/due and does not consume a new revision occurrence', () => {
  const r1 = R(), tomb = P(r1, 3n, 3n, { status: 'NOT_APPLICABLE' });
  const result = s.proposeRevision(C({ periods: [tomb] }), D('2027-03-25'), { id: 2n, anchorDate: D('2027-03-01'), interval: { unit: 'MONTH', value: 1 } });
  assert.equal(result.context.periods[0], tomb);
  const items = s.projectSchedule(result.context, { from: D('2027-04-01'), through: D('2027-06-30') }, D('2027-03-25'), budget).items;
  assert.deepEqual(items.map(p => [p.sequenceNo, p.dueDate]), [[2n, '2027-04-01'], [3n, '2027-04-30'], [4n, '2027-05-01'], [5n, '2027-06-01']]);
});

test('A tombstone in its own revision consumes its coordinate until a later revision inherits it', () => {
  const r = R(), context = C({ periods: [P(r, 2n, 2n, { status: 'NOT_APPLICABLE' })] });
  const items = s.projectSchedule(context, { from: D('2027-03-01'), through: D('2027-05-31') }, D('2027-03-01'), budget).items;
  assert.deepEqual(items.map(p => [p.sequenceNo, p.dueDate]), [[2n, '2027-03-31'], [3n, '2027-04-30'], [4n, '2027-05-31']]);
});

test('Duplicate/reordered cutover dates reject rather than renumbering or changing terminal history', () => {
  for (const anchor of ['2027-01-28', '2026-12-31']) {
    const context = C({ revisions: [R(), R({ id: 2n, revisionNo: 2, effectiveSequenceNo: 3n, firstOccurrenceIndex: 1n,
      anchorDate: D(anchor), effectiveFrom: D('2027-01-01') })] });
    assert.throws(() => rev.prepareSchedule(context), error('REVISION_CONFLICT'));
  }
});

test('Pure transient unique dependency plan orders moving blocker first (no temporary dates/statuses)', () => {
  const r = R({ anchorDate: D('2027-01-30') });
  const result = s.proposeRevision(C({ revisions: [r], periods: [P(r, 2n, 2n), P(r, 3n, 3n)] }), D('2027-03-25'),
    { id: 2n, anchorDate: D('2027-01-30'), interval: { unit: 'MONTH', value: 3 } });
  assert.deepEqual(result.updateOrder, [103n, 102n]);
  assert.deepEqual(result.remappedPeriods.map(p => p.dueDate), ['2027-04-30', '2027-07-30']);
});

test('Q3/Q4 inclusive pause respects preserved due/overdue and same-day boundaries', () => {
  const pause = { from: D('2027-03-24'), through: D('2027-03-31') };
  for (const due of ['2027-03-20', '2027-03-24']) assert.equal(s.pauseDisposition(D(due), 'OPEN', pause), 'PRESERVE_OBLIGATION');
  assert.equal(s.pauseDisposition(D('2027-03-31'), 'OPEN', pause), 'SKIP_FUTURE');
  assert.equal(s.pauseDisposition(D('2027-04-01'), 'OPEN', pause), 'OUTSIDE_PAUSE');
  assert.equal(s.pauseDisposition(D('2027-03-24'), 'OPEN', { from: pause.from, through: pause.from }), 'PRESERVE_OBLIGATION');
});

test('Q2 early resume and same-day resume never revive NA or cancelled work history', () => {
  const p = P(R(), 2n, 2n, { status: 'NOT_APPLICABLE', works: [{ id: 1n, status: 'CANCELLED', dueDate: D('2027-03-31') }] });
  for (const through of ['2027-03-24', '2027-03-25']) {
    const context = C({ periods: [p], pauses: [{ from: D('2027-03-24'), through: D(through) }] });
    const next = s.nextApplicableOccurrence(context, D(through), true);
    assert.equal(next.occurrence.dueDate, '2027-04-30'); assert.equal(context.periods[0], p);
  }
});

test('Virtual pause-skipped occurrences reserve sequence without materializing or compressing k', () => {
  const context = C({ pauses: [{ from: D('2027-02-10'), through: D('2027-04-02') }] });
  const next = s.nextApplicableOccurrence(context, D('2027-04-02'), true).occurrence;
  assert.equal(next.sequenceNo, 3n); assert.equal(next.occurrenceIndex, 3n); assert.equal(next.dueDate, '2027-04-30');
  const changed = s.proposeRevision(context, D('2027-04-03'), { id: 2n, anchorDate: D('2027-04-01'), interval: { unit: 'MONTH', value: 1 } });
  assert.equal(changed.revision.effectiveSequenceNo, 3n);
});

test('Q5 detects non-materialized debt and OPEN debt with all work cancelled; missing context is UNKNOWN', () => {
  const context = C({ periods: [P(R(), 1n, 1n, { works: [{ id: 1n, status: 'CANCELLED', dueDate: D('2027-02-28') }] })],
    lifecycle: 'PAUSED', pauses: [{ from: D('2027-03-24'), through: null }] });
  assert.equal(s.assessEndObligations(context, D('2027-03-25')).reason, 'OUTSTANDING_OBLIGATION');
  assert.equal(s.assessEndObligations(C(), D('2027-03-25')).occurrence.periodId, null);
  assert.equal(s.assessEndObligations(C({ metadataComplete: false }), D('2027-03-25')).status, 'UNKNOWN');
  assert.equal(s.assessEndObligations(C({ periods: [P(R(), 1n, 1n, { status: 'COMPLETED' })] }), D('2027-03-25')).status, 'NO_BLOCKER_IN_COMPLETE_CONTEXT');
});

test('Q5 does not approve an exhausted inspection budget and blocks any IN_PROGRESS work', () => {
  const completed = C({ periods: [P(R(), 1n, 1n, { status: 'COMPLETED' }), P(R(), 2n, 2n, { status: 'COMPLETED' })] });
  assert.equal(s.assessEndObligations(completed, D('2027-04-01'), 1).status, 'UNKNOWN');
  const started = C({ periods: [P(R(), 2n, 2n, { works: [{ id: 1n, status: 'IN_PROGRESS', dueDate: D('2027-03-31') }] })] });
  assert.equal(s.assessEndObligations(started, D('2027-03-01')).reason, 'IN_PROGRESS');
});

test('Q7 generation window, catch-up, work history and explicit eligibility fail closed', () => {
  const context = C(); const item = s.nextApplicableOccurrence(context, D('2027-03-01'), false).occurrence;
  for (const [today, expected] of [['2027-03-23', 'OUTSIDE_WINDOW'], ['2027-03-24', 'IMMEDIATE_WINDOW'], ['2027-03-31', 'IMMEDIATE_WINDOW'], ['2027-04-01', 'CATCH_UP_REQUIRED']])
    assert.equal(s.generationEligibility(context, item, D(today), false).reason, expected);
  assert.equal(s.generationEligibility(context, item, D('2027-04-01'), true).reason, 'OPERATIONAL_CATCH_UP');
  assert.equal(s.generationEligibility(C({ assetEligible: false }), item, D('2027-03-25'), false).eligible, false);
  assert.throws(() => s.generationEligibility(C({ assetEligible: undefined }), item, D('2027-03-25'), false), error('INCOMPLETE_CONTEXT'));
  const p = P(R(), 2n, 2n, { works: [{ id: 1n, status: 'CANCELLED', dueDate: item.dueDate }] });
  assert.equal(s.generationEligibility(C({ periods: [p] }), item, D('2027-03-25'), false).reason, 'WORK_HISTORY');
  assert.equal(s.generationEligibility(C({ lifecycle: 'PAUSED', pauses: [{ from: D('2027-03-24'), through: null }] }), item, D('2027-03-25'), false).reason, 'PLAN_INACTIVE');
  assert.equal(s.generationEligibility(C({ lifecycle: 'ENDED', endedOn: D('2027-03-20') }), item, D('2027-03-25'), false).reason, 'PLAN_INACTIVE');
});

test('Projection -> materialized preserves plan/global/local coordinate and replaces only nullable identity', () => {
  const window = { from: D('2027-03-01'), through: D('2027-03-31') };
  const [projected] = s.projectSchedule(C(), window, D('2027-03-01'), budget).items;
  const [materialized] = s.projectSchedule(C({ periods: [P(R(), 2n, 2n)] }), window, D('2027-03-01'), budget).items;
  assert.equal(projected.periodId, null); assert.equal(materialized.periodId, 102n);
  for (const key of ['planId', 'revisionId', 'revisionNo', 'sequenceNo', 'occurrenceIndex', 'dueDate']) assert.equal(projected[key], materialized[key]);
});

test('Bounded daily projection continuation is complete without duplicates, omissions or out-of-range rows', () => {
  const r = R({ anchorDate: D('2027-01-01'), effectiveFrom: D('2027-01-02'), interval: { unit: 'DAY', value: 1 } });
  const context = freeze(C({ revisions: [r] })), window = { from: D('2027-01-02'), through: D('2027-12-31') };
  const expected = Array.from({ length: 364 }, (_, i) => cal.addDays(D('2027-01-02'), i));
  let continuation = null; const dates = [];
  do { const page = s.projectSchedule(context, window, D('2027-01-01'), { maxResults: 3, maxExamined: 2 }, continuation);
    assert.ok(page.items.length <= 2); dates.push(...page.items.map(p => p.dueDate)); continuation = page.continuation; } while (continuation);
  assert.deepEqual(dates, expected); assert.equal(new Set(dates).size, 364);
});

test('Continuation rejects changed revision, period metadata, day or window; limits remain bounded', () => {
  const window = { from: D('2027-02-01'), through: D('2027-06-30') }, context = C();
  const page = s.projectSchedule(context, window, D('2027-02-01'), { maxResults: 1, maxExamined: 1 });
  for (const changed of [C({ periods: [P(R(), 2n, 2n)] }), C({ assetEligible: false })])
    assert.throws(() => s.projectSchedule(changed, window, D('2027-02-01'), budget, page.continuation), error('STALE_CONTINUATION'));
  assert.throws(() => s.projectSchedule(context, window, D('2027-02-02'), budget, page.continuation), error('STALE_CONTINUATION'));
  assert.throws(() => s.projectSchedule(context, { from: D('2027-01-01'), through: D('2028-01-02') }, D('2027-01-01'), budget), error('PROJECTION_LIMIT'));
  assert.throws(() => s.projectSchedule(context, window, D('2027-01-01'), { maxResults: 0, maxExamined: 1 }), error('PROJECTION_LIMIT'));
});

test('Exhausted calendar range is distinct from a truncated page', () => {
  const r = R({ anchorDate: D('9998-12-31'), effectiveFrom: D('9999-01-01'), interval: { unit: 'YEAR', value: 1 } });
  const result = s.projectSchedule(C({ revisions: [r] }), { from: D('9999-01-01'), through: D('9999-12-31') }, D('9999-01-01'), budget);
  assert.equal(result.complete, true); assert.equal(result.calendarExhausted, true); assert.equal(result.items.length, 1); assert.equal(result.continuation, null);
  assert.equal(s.nextApplicableOccurrence(C({ revisions: [r] }), D('9999-12-31'), true).occurrence, null);
});

test('Work history counts toward metadata budget; missing history and duplicate identities fail closed', () => {
  const p = P(R(), 1n, 1n);
  assert.throws(() => rev.prepareSchedule(C({ periods: [{ ...p, works: undefined }] })), error('INCOMPLETE_CONTEXT'));
  assert.throws(() => rev.prepareSchedule(C({ periods: [p, p] })), error('INCONSISTENT_CONTEXT'));
  const works = Array.from({ length: 5000 }, (_, i) => ({ id: BigInt(i + 1), status: 'CANCELLED', dueDate: p.dueDate }));
  assert.throws(() => rev.prepareSchedule(C({ periods: [{ ...p, works }] })), error('PROJECTION_LIMIT'));
});

test('An entirely NA middle segment cannot hide a duplicate due in an unmaterialized prefix', () => {
  const first = R({ anchorDate: D('2027-01-01'), interval: { unit: 'DAY', value: 1 }, effectiveFrom: D('2027-01-02') });
  const middle = R({ id: 2n, revisionNo: 2, effectiveSequenceNo: 2n, anchorDate: D('2027-01-01'),
    interval: { unit: 'DAY', value: 3 }, effectiveFrom: D('2027-01-03') });
  const last = R({ id: 3n, revisionNo: 3, effectiveSequenceNo: 3n, anchorDate: D('2027-01-01'),
    interval: { unit: 'DAY', value: 1 }, effectiveFrom: D('2027-01-02') });
  assert.throws(() => rev.prepareSchedule(C({ revisions: [first, middle, last],
    periods: [P(middle, 2n, 1n, { status: 'NOT_APPLICABLE' })] })), error('REVISION_CONFLICT'));
});
