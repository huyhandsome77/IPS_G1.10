import { test } from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { writeFileSync } from 'node:fs';
import { calendar as c, revision as r, schedule as s, D, C, P, R, budget, error, freeze, referenceDate } from './schedule-fixture.mjs';

const SEED = 0x6d61696e;
function random(seed) { let state = seed >>> 0; return max => { state ^= state << 13; state ^= state >>> 17; state ^= state << 5; return (state >>> 0) % max; }; }
function refAdd(date, days) { return referenceDate(date, { value: Math.abs(days) || 1, unit: 'DAY' }, days < 0 ? -1 : days === 0 ? 0 : 1); }
const cmp = (a, b) => a.dueDate.localeCompare(b.dueDate) || (a.sequenceNo < b.sequenceNo ? -1 : a.sequenceNo > b.sequenceNo ? 1 : 0);
const shape = p => [p.periodId, p.revisionId, p.sequenceNo, p.occurrenceIndex, p.dueDate, p.status];

// Bounded independent reference enumerates free global slots, rather than using
// the production rank/binary-search inverse or stream implementation.
function referenceProjection(context, window) {
  const max = Number(context.revisions.at(-1).effectiveSequenceNo) + 100;
  const result = [], byId = new Map(context.revisions.map(r => [r.id, r]));
  for (let seq = 1; seq <= max; seq++) {
    const sequenceNo = BigInt(seq), stored = context.periods.find(p => p.sequenceNo === sequenceNo);
    if (stored) {
      if (stored.dueDate >= window.from && stored.dueDate <= window.through) result.push({ ...stored, periodId: stored.id });
      continue;
    }
    const owner = context.revisions.filter(r => r.effectiveSequenceNo <= sequenceNo).at(-1);
    const holes = new Set(context.periods.filter(p => p.status === 'NOT_APPLICABLE' && byId.get(p.revisionId).revisionNo < owner.revisionNo).map(p => p.sequenceNo));
    if (holes.has(sequenceNo)) continue;
    let k = owner.firstOccurrenceIndex;
    for (let v = owner.effectiveSequenceNo; v < sequenceNo; v++) if (!holes.has(v)) k++;
    const dueDate = referenceDate(owner.anchorDate, owner.interval, k);
    if (!dueDate || dueDate < window.from || dueDate > window.through) continue;
    if (context.pauses.some(p => dueDate > p.from && (p.through === null || dueDate <= p.through))) continue;
    result.push({ periodId: null, revisionId: owner.id, sequenceNo, occurrenceIndex: k, dueDate, status: 'OPEN' });
  }
  return result.sort(cmp).map(shape);
}

test('10,000 valid deterministic Gregorian samples: independent UTC oracle, monotonicity, anchor and search bounds', () => {
  const rand = random(SEED), started = performance.now(); let maxProbes = 0;
  for (let sample = 0; sample < 10000; sample++) {
    const year = sample < 99 ? sample + 1 : 1 + rand(8000), month = 1 + rand(12);
    const end = new Date(0); end.setUTCFullYear(year, month, 0);
    const anchor = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(1 + rand(end.getUTCDate())).padStart(2, '0')}`;
    const interval = { unit: ['DAY', 'WEEK', 'MONTH', 'YEAR'][rand(4)], value: 1 + rand(100) }, k = 1n + BigInt(rand(12));
    const input = { seed: SEED, sample, anchor, interval, k: String(k) }, message = JSON.stringify(input);
    const expected = referenceDate(anchor, interval, k); assert.notEqual(expected, null, message);
    const actual = c.occurrenceDate(D(anchor), interval, k); assert.equal(actual, expected, message);
    assert.equal(c.dateFromDay(c.dayNumber(D(actual))), actual, message);
    assert.ok(c.occurrenceDate(D(anchor), interval, k + 1n) > actual, message);
    const bound = refAdd(actual, rand(3) - 1);
    const expectedFirst = Array.from({ length: Number(k) + 1 }, (_, i) => BigInt(i + 1)).find(i => referenceDate(anchor, interval, i) >= bound);
    const found = c.searchOccurrence(D(anchor), interval, D(bound), 'AT_OR_AFTER');
    assert.equal(found.occurrence.occurrenceIndex, expectedFirst, message); maxProbes = Math.max(maxProbes, found.probes);
    assert.equal(c.firstOccurrenceAfter(D(anchor), interval, D(actual)).occurrenceIndex, k + 1n, message);
    assert.equal(c.lastOccurrenceOnOrBefore(D(anchor), interval, D(actual)).occurrenceIndex, k, message);
  }
  assert.ok(maxProbes <= 22);
  // Timing is observation only, never a production SLA or a timeout oracle.
  console.log(JSON.stringify({ sampleKind: 'calendar', seed: SEED, samples: 10000, invalidSamplesDiscarded: 0, maxProbes, milliseconds: performance.now() - started }));
});

test('1,000 valid generated revision histories: stable identity, tombstones, frozen prefix, independent mapping/projection and continuation', () => {
  const rand = random(SEED ^ 0x12345678), started = performance.now();
  for (let sample = 0; sample < 1000; sample++) {
    const base = R({ anchorDate: D('2020-01-31'), effectiveFrom: D('2020-02-01') }), cut = 3 + rand(7);
    const first = referenceDate(base.anchorDate, base.interval, BigInt(cut));
    let today = D(refAdd(first, -1));
    const periods = [];
    for (let seq = 1; seq < cut; seq++) periods.push(P(base, BigInt(seq), BigInt(seq), { status: seq % 2 ? 'COMPLETED' : 'OPEN' }));
    for (const offset of [0, 1, 2, 3]) {
      const seq = BigInt(cut + offset), dueDate = D(referenceDate(base.anchorDate, base.interval, seq));
      periods.push(P(base, seq, seq, { dueDate, status: offset === 1 ? 'NOT_APPLICABLE' : 'OPEN',
        works: offset === 0 ? [{ id: 1000n + seq, status: 'UNASSIGNED', dueDate }, { id: 2000n + seq, status: 'CANCELLED', dueDate }] : [] }));
    }
    const original = freeze(C({ revisions: [base], periods }));
    const oldSnapshot = JSON.stringify(original, (_, v) => typeof v === 'bigint' ? v.toString() : v);
    let context = original;
    try {
      for (const no of [2, 3]) {
        if (no === 3 && sample % 2) {
          const atCut = context.periods.find(p => p.sequenceNo === BigInt(cut)); today = atCut.dueDate;
          context = { ...context, periods: context.periods.map(p => p.id === atCut.id ? { ...p, status: 'COMPLETED', works: p.works.map(w => w.status === 'CANCELLED' ? w : { ...w, status: 'COMPLETED' }) } : p) };
        }
        const unit = ['DAY', 'WEEK', 'MONTH', 'YEAR'][rand(4)], value = 1 + rand(3);
        const anchor = D(`${today.slice(0, 7)}-01`);
        const result = s.proposeRevision(freeze(context), today, { id: BigInt(no), anchorDate: anchor, interval: { unit, value } });
        const lower = refAdd(today, 1); let expectedK = 1n;
        while (referenceDate(anchor, { unit, value }, expectedK) < lower) { expectedK++; assert.ok(expectedK <= 40n); }
        assert.equal(result.revision.firstOccurrenceIndex, expectedK);
        assert.equal(result.revision.effectiveSequenceNo, BigInt(cut + (no === 3 && sample % 2 ? 2 : 0)));
        for (const p of context.periods) {
          const next = result.context.periods.find(n => n.id === p.id); assert.equal(next.sequenceNo, p.sequenceNo);
          if (p.dueDate <= today || p.status === 'NOT_APPLICABLE' || p.status === 'COMPLETED') assert.equal(next, p);
          for (const w of p.works.filter(w => w.status === 'CANCELLED')) assert.equal(next.works.find(n => n.id === w.id), w);
        }
        context = result.context;
      }
      if (sample % 3 === 0) {
        const pause = { from: D(refAdd(today, 3)), through: D(refAdd(today, 9)) };
        context = { ...context, pauses: [pause], periods: context.periods.map(p => p.status === 'OPEN' && p.dueDate > pause.from
          ? { ...p, status: 'NOT_APPLICABLE', works: p.works.map(w => ({ ...w, status: 'CANCELLED' })) } : p) };
      }
      const window = { from: today, through: D(refAdd(today, 60)) };
      const expected = referenceProjection(context, window), actual = [];
      let continuation = null, pages = 0;
      do {
        const page = s.projectSchedule(freeze(context), window, today, { maxExamined: 1 + rand(5), maxResults: 1 + rand(7) }, continuation);
        actual.push(...page.items.map(shape)); continuation = page.continuation; assert.ok(++pages <= 100);
      } while (continuation);
      assert.deepEqual(actual, expected);
      assert.equal(new Set(actual.map(p => String(p[2]))).size, actual.length);
      // Independent slot enumeration verifies rank/inverse for each active revision.
      for (const rr of context.revisions) {
        const inherited = context.periods.filter(p => p.status === 'NOT_APPLICABLE' && context.revisions.find(x => x.id === p.revisionId).revisionNo < rr.revisionNo && p.sequenceNo >= rr.effectiveSequenceNo).map(p => p.sequenceNo);
        let slot = rr.effectiveSequenceNo;
        for (let offset = 0n; offset < 8n; offset++) {
          while (inherited.includes(slot)) slot++;
          const k = rr.firstOccurrenceIndex + offset;
          assert.equal(r.globalForOccurrence(rr, inherited, k), slot); assert.equal(r.occurrenceForGlobal(rr, inherited, slot), k); slot++;
        }
      }
      assert.equal(JSON.stringify(original, (_, v) => typeof v === 'bigint' ? v.toString() : v), oldSnapshot);
    } catch (error) {
      error.message += `\nREPRO ${JSON.stringify({ seed: SEED ^ 0x12345678, sample, cut, today, persisted: context }, (_, v) => typeof v === 'bigint' ? v.toString() : v)}`;
      throw error;
    }
  }
  console.log(JSON.stringify({ sampleKind: 'revision', seed: SEED ^ 0x12345678, scenarios: 1000, invalidScenariosDiscarded: 0, milliseconds: performance.now() - started }));
});

test('Performance observations: far anchor, year9999 search, many segments/holes and bounded bigint projection', () => {
  const observations = [];
  let start = performance.now();
  const far = c.searchOccurrence(D('0001-01-01'), { unit: 'DAY', value: 1 }, D('9999-12-01'), 'AT_OR_AFTER');
  observations.push({ case: 'far-anchor-search', milliseconds: performance.now() - start, probes: far.probes }); assert.ok(far.probes <= 22);
  const daily = R({ anchorDate: D('0001-01-01'), effectiveFrom: D('0001-01-02'), interval: { unit: 'DAY', value: 1 } });
  start = performance.now();
  const farPage = s.projectSchedule(C({ revisions: [daily] }), { from: D('9999-12-01'), through: D('9999-12-31') }, D('9999-12-01'), { maxResults: 2, maxExamined: 2 });
  observations.push({ case: 'far-anchor-projection', milliseconds: performance.now() - start, examined: farPage.examined, items: farPage.items.length });
  assert.equal(farPage.items[0].dueDate, '9999-12-01'); assert.equal(farPage.complete, false);
  const segments = Array.from({ length: 128 }, (_, i) => {
    const k = BigInt(i * 10 + 1), anchor = D('2027-01-01');
    return R({ id: BigInt(i + 1), revisionNo: i + 1, anchorDate: anchor, interval: { unit: 'DAY', value: 1 },
      effectiveFrom: D(referenceDate(anchor, { unit: 'DAY', value: 1 }, k)), effectiveSequenceNo: k, firstOccurrenceIndex: k });
  });
  start = performance.now();
  const multi = s.projectSchedule(C({ revisions: segments }), { from: D('2030-01-01'), through: D('2030-03-01') }, D('2030-01-01'), { maxResults: 2, maxExamined: 2 });
  observations.push({ case: '128-segments', milliseconds: performance.now() - start, examined: multi.examined }); assert.equal(multi.items.length, 2);
  const base = R(), next = R({ id: 2n, revisionNo: 2, anchorDate: D('2027-03-01'), effectiveFrom: D('2027-03-26'), effectiveSequenceNo: 2n });
  const tombstones = Array.from({ length: 4990 }, (_, i) => P(base, BigInt(i + 3), BigInt(i + 3), { status: 'NOT_APPLICABLE' }));
  start = performance.now();
  const holes = s.projectSchedule(C({ revisions: [base, next], periods: tombstones }), { from: D('2027-04-01'), through: D('2027-05-31') }, D('2027-03-25'), budget);
  observations.push({ case: '4990-inherited-holes', milliseconds: performance.now() - start, examined: holes.examined, items: holes.items.length });
  assert.deepEqual(holes.items.filter(p => p.status === 'OPEN').map(p => p.sequenceNo), [2n, 4993n]);
  assert.throws(() => r.globalForOccurrence({ effectiveSequenceNo: 9007199254740993n, firstOccurrenceIndex: 1n }, [], 1n), error('INDEX_OUT_OF_RANGE'));
  writeFileSync('docs/reports/evidence/MAINTENANCE-STEP-03/performance.json', JSON.stringify({ seed: SEED, calendarSamples: 10000, revisionScenarios: 1000,
    generatorConstraints: 'Calendar years 1–8000, intervals 1–100, k 1–12; revision base2020, cut3–9, 2 edits, units DAY/WEEK/MONTH/YEAR, optional completed prefix and pause; 60-day bounded reference.',
    observations, productionSlaClaimed: false }, null, 2) + '\n');
});
