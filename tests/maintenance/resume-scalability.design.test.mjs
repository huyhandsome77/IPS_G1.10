// Review-only full-context prototype. Not a database loader, continuation worker
// or production generation implementation. Every proof stops at stored rows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { calendar as cal, revision as rev, schedule as schedule, D, R, P, C, error } from './schedule-fixture.mjs';
const output = 'docs/reports/evidence/MAINTENANCE-STEP-05.1/examples.json';
const measured = { seed: 0x051b1001, generatedContexts: 0, certifiedRanges: 0, oracleSlots: 0 };

function skipProof(context, cursor, horizon) {
  const prepared = rev.prepareSchedule(context), first = cursor + 1n;
  if (first > cal.MAX_COORDINATE) return null;
  const stored = prepared.periods.get(first);
  if (stored?.status === 'NOT_APPLICABLE') return { first, last: first, kind: 'TOMBSTONE' };
  if (stored) return null;
  const owner = rev.ownerOf(prepared, first), segment = prepared.segments.find(s => s.revision.id === owner.id);
  const inherited = prepared.inherited.get(owner.id), k = rev.occurrenceForGlobal(owner, inherited, first);
  if (k === null) throw Error('Missing stored inherited tombstone');
  if (k > cal.maxOccurrence(owner.anchorDate, owner.interval)) return null;
  const due = cal.occurrenceDate(owner.anchorDate, owner.interval, k);
  let end = context.pauses.filter(p => p.through !== null && p.from < due && due <= p.through).map(p => p.through).sort().at(-1);
  if (!end || due > horizon) return null;
  // Union only genuinely connected date intervals, never divide day counts by
  // MONTH/YEAR intervals or combine unrelated ranges across a retained gap.
  let changed;
  do {
    changed = false;
    for (const p of context.pauses) if (p.through !== null && p.from <= end && p.through > end) { end = p.through; changed = true; }
  } while (changed);
  if (end > horizon) end = horizon;
  const lastK = cal.lastOccurrenceOnOrBefore(owner.anchorDate, owner.interval, end)?.occurrenceIndex;
  if (lastK === undefined || lastK < k) return null;
  let last = rev.globalForOccurrence(owner, inherited, lastK);
  if (last > segment.through) last = segment.through;
  const exception = context.periods.filter(p => p.sequenceNo >= first && p.sequenceNo <= last).sort((a, b) => a.sequenceNo < b.sequenceNo ? -1 : 1)[0];
  if (exception) last = exception.sequenceNo - 1n;
  return last < first ? null : { first, last, kind: 'VIRTUAL_SKIP', revisionId: owner.id };
}
function oracleSkip(context, sequence, horizon) {
  const prepared = rev.prepareSchedule(context), p = prepared.periods.get(sequence);
  if (p?.status === 'NOT_APPLICABLE') return true;
  if (p) return false; // Stored exceptions require their own validation path.
  const r = rev.ownerOf(prepared, sequence), k = rev.occurrenceForGlobal(r, prepared.inherited.get(r.id), sequence);
  const dueDate = cal.occurrenceDate(r.anchorDate, r.interval, k);
  if (dueDate > horizon) return false;
  const item = { planId: context.planId, revisionId: r.id, revisionNo: r.revisionNo, sequenceNo: sequence,
    occurrenceIndex: k, dueDate, periodId: null, status: 'OPEN', works: [] };
  return schedule.generationEligibility(context, item, horizon, true).reason === 'PAUSE_SKIPPED';
}
function differential(context, horizon, maximum = 120n) {
  for (let cursor = 0n; cursor < maximum;) {
    const proof = skipProof(context, cursor, horizon);
    if (proof) {
      measured.certifiedRanges++;
      for (let s = proof.first; s <= proof.last; s++) { assert.equal(oracleSkip(context, s, horizon), true); measured.oracleSlots++; }
      if (proof.kind === 'VIRTUAL_SKIP') {
        const next = proof.last + 1n;
        // Maximal only within this revision segment and before stored exceptions.
        const prepared = rev.prepareSchedule(context), r = rev.ownerOf(prepared, proof.first);
        if (next <= cal.MAX_COORDINATE && rev.ownerOf(prepared, next).id === r.id && !prepared.periods.has(next))
          assert.equal(oracleSkip(context, next, horizon), false);
      }
      cursor = proof.last;
    } else {
      assert.equal(oracleSkip(context, cursor + 1n, horizon), false); cursor++;
    }
  }
}
const daily = (anchor = '2026-01-01') => R({ anchorDate: D(anchor), effectiveFrom: D(anchor), interval: { unit: 'DAY', value: 1 } });

test('Existing native gate results remain four distinct confirmed cases', () => {
  const gate = JSON.parse(readFileSync('docs/reports/evidence/MAINTENANCE-STEP-05/gate-results.json', 'utf8'));
  assert.equal(gate.execution.exit, 0); assert.equal(gate.cases.length, 4);
  assert.equal(gate.cases[0].generation.processed, 9); assert.equal(gate.cases[0].generation.insertedWorks, 7);
  assert.equal(gate.cases[1].generation.complete, false); assert.equal(gate.cases[2].generation.insertedWorks, 0);
  assert.equal(gate.cases[3].initialMetadataRows, 4998); assert.equal(gate.cases[3].generationError.code, 'VALIDATION_ERROR');
});
test('DAY/WEEK/MONTH/YEAR range proofs agree with per-slot classification including clamp/leap arithmetic', () => {
  for (const unit of ['DAY', 'WEEK', 'MONTH', 'YEAR']) {
    const r = R({ anchorDate: D('2024-01-31'), effectiveFrom: D('2024-01-31'), interval: { unit, value: 1 } });
    differential(C({ revisions: [r], pauses: [{ from: D('2024-03-15'), through: D('2030-07-31') }] }), D('2030-08-07'), 90n);
  }
  const leap = R({ anchorDate: D('2028-02-29'), effectiveFrom: D('2028-02-29'), interval: { unit: 'YEAR', value: 1 } });
  assert.equal(cal.occurrenceDate(leap.anchorDate, leap.interval, 4n), '2032-02-29');
  assert.equal(skipProof(C({ revisions: [leap], pauses: [{ from: D('2029-02-27'), through: D('2032-02-29') }] }), 0n, D('2032-03-07')).last, 4n);
});
test('Pause start is retained; resume date inclusive; same-day pause excludes no virtual due', () => {
  const r = daily(), context = C({ revisions: [r], pauses: [{ from: D('2026-01-03'), through: D('2026-01-05') }] });
  assert.equal(skipProof(context, 1n, D('2026-01-12')), null);
  assert.deepEqual(skipProof(context, 2n, D('2026-01-12')), { first: 3n, last: 4n, kind: 'VIRTUAL_SKIP', revisionId: 1n });
  assert.deepEqual(skipProof(context, 3n, D('2026-01-12')), { first: 4n, last: 4n, kind: 'VIRTUAL_SKIP', revisionId: 1n });
  assert.equal(skipProof(C({ revisions: [r], pauses: [{ from: D('2026-01-03'), through: D('2026-01-03') }] }), 2n, D('2026-01-12')), null);
  const disjoint = C({ revisions: [r], pauses: [{ from: D('2026-01-01'), through: D('2026-01-04') }, { from: D('2026-01-10'), through: D('2026-01-12') }] });
  assert.equal(skipProof(disjoint, 0n, D('2026-01-19')).last, 3n);
  assert.equal(skipProof(disjoint, 3n, D('2026-01-19')), null);
  assert.equal(skipProof(disjoint, 9n, D('2026-01-19')).last, 11n);
});
test('Multiple/same-S revisions and inherited tombstones keep identities and split proof boundaries', () => {
  const r = daily(), tomb = P(r, 5n, 5n, { status: 'NOT_APPLICABLE' });
  let context = C({ revisions: [r], periods: [tomb] });
  context = schedule.proposeRevision(context, D('2026-01-03'), { id: 2n, anchorDate: D('2026-01-03'), interval: { unit: 'DAY', value: 2 } }).context;
  context = schedule.proposeRevision(context, D('2026-01-03'), { id: 3n, anchorDate: D('2026-01-03'), interval: { unit: 'DAY', value: 3 } }).context;
  context = { ...context, pauses: [{ from: D('2026-01-04'), through: D('2026-08-01') }] };
  differential(context, D('2026-08-08'), 80n); assert.deepEqual(context.periods[0], tomb);
});
test('Materialized OPEN/COMPLETED/CANCELLED-history rows stop virtual proofs instead of being hidden', () => {
  const r = daily(), base = C({ revisions: [r], pauses: [{ from: D('2026-01-01'), through: D('2026-01-20') }] });
  for (const extra of [{}, { status: 'COMPLETED' }, { works: [{ id: 800n, status: 'CANCELLED', dueDate: D('2026-01-06') }] }]) {
    const context = { ...base, periods: [P(r, 5n, 5n, extra)] };
    assert.equal(skipProof(context, 0n, D('2026-01-27')).last, 4n);
    assert.equal(skipProof(context, 4n, D('2026-01-27')), null);
  }
});
test('500 generated complete contexts compare certificates to the unchanged per-slot oracle with no discarded inputs', () => {
  let seed = measured.seed; const next = n => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed % n; };
  for (let i = 0; i < 500; i++) {
    const unit = ['DAY', 'WEEK', 'MONTH', 'YEAR'][next(4)], r = R({ anchorDate: D('2020-01-31'), effectiveFrom: D('2020-01-31'), interval: { unit, value: next(3) + 1 } });
    const from = cal.occurrenceDate(r.anchorDate, r.interval, BigInt(next(5) + 1));
    const end = cal.occurrenceDate(r.anchorDate, r.interval, 15n), secondEnd = cal.occurrenceDate(r.anchorDate, r.interval, 20n);
    const periods = [P(r, 7n, 7n, { status: 'NOT_APPLICABLE' })];
    differential(C({ revisions: [r], periods, pauses: [{ from, through: end }, { from: end, through: secondEnd }] }), secondEnd, 25n);
    measured.generatedContexts++;
  }
});
test('Multi-year DAY pause uses one arithmetic virtual proof instead of iterating calendar days', () => {
  const r = daily('0001-01-01'), context = C({ revisions: [r], pauses: [{ from: D('0001-01-01'), through: D('9999-12-30') }] });
  const start = performance.now(), proof = skipProof(context, 0n, D('9999-12-31'));
  assert.equal(proof.first, 1n); assert.equal(proof.last, BigInt(cal.dayDifference(D('0001-01-01'), D('9999-12-30'))));
  measured.largeRange = { slots: proof.last.toString(), proofs: 1, milliseconds: performance.now() - start };
});
test('Calendar/coordinate exhaustion and incomplete inputs fail closed without fake complete context', () => {
  const r = daily('9999-12-29'), context = C({ revisions: [r], pauses: [{ from: D('9999-12-29'), through: D('9999-12-30') }] });
  assert.equal(skipProof(context, 0n, D('9999-12-31')).last, 1n); assert.equal(skipProof(context, 2n, D('9999-12-31')), null);
  assert.equal(skipProof(context, cal.MAX_COORDINATE, D('9999-12-31')), null);
  assert.throws(() => skipProof({ ...context, metadataComplete: false }, 0n, D('9999-12-31')), error('INCOMPLETE_CONTEXT'));
});
test('Worked budget arithmetic separates debt, skipped ranges, DB writes, durable batches and final commit', () => {
  const cases = [
    { example: 1, name: 'pause2', debt: 0, skipped: 2, future: 7, preparationWriteBatches: 0, finalCursor: 9 },
    { example: 2, name: 'pause365', debt: 0, skipped: 365, future: 7, preparationWriteBatches: 0, finalCursor: 372 },
    { example: 3, name: 'pause20years', debt: 0, skipped: cal.dayDifference(D('2006-12-23'), D('2026-12-23')), future: 7, preparationWriteBatches: 0 },
    { example: 4, name: 'debt150', debt: 150, skipped: 50, future: 7, preparationWriteBatches: 2, finalCursor: 207 },
    { example: 5, name: 'debt1000', debt: 1000, skipped: 50, future: 7, preparationWriteBatches: 10, finalCursor: 1057 },
    { example: 6, name: 'debt150-pause365', debt: 150, skipped: 365, future: 7, preparationWriteBatches: 2, finalCursor: 522 },
    { example: 7, name: 'metadata4998', debt: 0, skipped: 0, future: 7, preparationWriteBatches: 0, finalCursor: 7, boundedLoaderRequired: true },
    { example: 8, name: 'metadata6000', debt: 0, skipped: 365, future: 7, preparationWriteBatches: 0, boundedLoaderRequired: true }
  ];
  for (const c of cases) {
    assert.equal(c.preparationWriteBatches, Math.ceil(c.debt / 100));
    if (c.finalCursor !== undefined) assert.equal(c.finalCursor, c.debt + c.skipped + c.future);
    c.newPeriodWorkPairs = c.debt + c.future;
  }
  assert.equal(cases[2].skipped, 7305);
  writeFileSync(output, JSON.stringify({ status: 'TEST_ONLY_DESIGN_PROTOTYPE_NOT_PRODUCTION_ACCEPTANCE', measured, arithmeticExamples: cases,
    fullWorkedExamples: 'See report section13 for all15 including exceptional/concurrency cases', noDatabaseOpened: true }, null, 2) + '\n');
});
