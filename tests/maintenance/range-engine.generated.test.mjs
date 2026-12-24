import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { cal, revision, schedule, D, R, P, C, compareAll } from './range-engine.fixture.mjs';
const file = 'docs/reports/evidence/MAINTENANCE-STEP-05.2/measurements.json';
const seed = 0x0520b13a;
let state = seed;
function random(n) { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state % n; }
const results = { seed, singleRevisionContexts: 0, multiRevisionContexts: 0, overlap: 0, invalidDiscarded: 0, certifiedRanges: 0, enumeratedSlots: 0 };
function compare(context, asOfDate, count, sample) {
  try {
    const result = compareAll(context, { asOfDate, request: { last: count }, compareThrough: count });
    results.certifiedRanges += result.ranges; results.enumeratedSlots += result.slots;
  } catch (error) {
    error.message += '\nReproduce seed=' + seed + ' sample=' + sample + ' context=' + JSON.stringify(context, (_, v) => typeof v === 'bigint' ? v.toString() : v);
    throw error;
  }
}
test('10000 distinct valid range contexts: enumerate every certified slot against legacy policy and independent coordinate/date oracle', () => {
  const unique = new Set();
  for (let i = 0; i < 10000; i++) {
    const anchor = cal.dateFromDay(cal.dayNumber(D('1000-01-01')) + i * 173);
    const r = R({ anchorDate: anchor, effectiveFrom: anchor, interval: { unit: ['DAY', 'WEEK', 'MONTH', 'YEAR'][random(4)], value: random(5) + 1 } });
    const k = random(6) + 1, endK = k + random(5) + 2, secondK = endK + random(3);
    const pauses = [{ from: cal.occurrenceDate(anchor, r.interval, BigInt(k)), through: cal.occurrenceDate(anchor, r.interval, BigInt(endK)) },
      { from: cal.occurrenceDate(anchor, r.interval, BigInt(secondK)), through: cal.occurrenceDate(anchor, r.interval, BigInt(secondK + 3)) }];
    const sequence = BigInt(random(20) + 2), choice = random(4);
    const periods = choice === 0 ? [] : [P(r, sequence, sequence, choice === 1 ? { status: 'NOT_APPLICABLE' } : choice === 2 ? { status: 'COMPLETED' }
      : { works: [{ id: 99n, status: 'CANCELLED', dueDate: cal.occurrenceDate(anchor, r.interval, sequence) }] })];
    const context = C({ revisions: [r], pauses, periods });
    const key = JSON.stringify(context, (_, v) => typeof v === 'bigint' ? String(v) : v); assert.equal(unique.has(key), false); unique.add(key);
    compare(context, pauses[1].through, 32n, i); results.singleRevisionContexts++;
  }
  assert.equal(unique.size, 10000);
});
test('1000 additional multi-revision/same-S/tombstone scenarios: independent full-slot identity, stopping boundary and contiguous prefix oracle', () => {
  const unique = new Set();
  for (let i = 0; i < 1000; i++) {
    const anchor = cal.dateFromDay(cal.dayNumber(D('2000-01-01')) + i * 29);
    const r = R({ anchorDate: anchor, effectiveFrom: anchor, interval: { unit: ['DAY', 'WEEK', 'MONTH', 'YEAR'][random(4)], value: random(3) + 1 } });
    const cut = cal.occurrenceDate(anchor, r.interval, 1n);
    let context = C({ revisions: [r], periods: [P(r, 1n, 1n, { status: 'COMPLETED' }), P(r, 5n, 5n, { status: 'NOT_APPLICABLE' }),
      P(r, 6n, 6n, { status: 'NOT_APPLICABLE' }), P(r, 4n, 4n, { works: [{ id: 77n, status: 'CANCELLED', dueDate: cal.occurrenceDate(anchor, r.interval, 4n) }] })] });
    context = schedule.proposeRevision(context, cut, { id: 2n, anchorDate: cut, interval: { unit: ['DAY', 'WEEK', 'MONTH'][random(3)], value: random(3) + 1 } }).context;
    context = schedule.proposeRevision(context, cut, { id: 3n, anchorDate: cal.addDays(cut, -40), interval: { unit: 'DAY', value: random(3) + 1 } }).context;
    const prepared = revision.prepareSchedule(context), owner = revision.ownerOf(prepared, 12n);
    const k = revision.occurrenceForGlobal(owner, prepared.inherited.get(owner.id), 12n), end = cal.occurrenceDate(owner.anchorDate, owner.interval, k);
    context = { ...context, pauses: [{ from: cut, through: end }] };
    const key = JSON.stringify(context, (_, v) => typeof v === 'bigint' ? String(v) : v); assert.equal(unique.has(key), false); unique.add(key);
    compare(context, end, 30n, 10000 + i); results.multiRevisionContexts++;
  }
  assert.equal(unique.size, 1000); assert.equal(results.singleRevisionContexts + results.multiRevisionContexts, 11000);
  const old = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  writeFileSync(file, JSON.stringify({ ...old, generated: results }, null, 2) + '\n');
});
