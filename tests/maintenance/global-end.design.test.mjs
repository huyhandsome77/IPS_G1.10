// Design evidence only, not acceptance of an End service.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calendar as cal, schedule, revision, D, R, P, C, referenceDate } from './schedule-fixture.mjs';
import { assessNarrowMemory as assess, enumerateOracle, firstUncovered } from './global-end.design.mjs';
const daily = (anchor = '2026-01-01') => R({ anchorDate: D(anchor), effectiveFrom: D(anchor), interval: { unit: 'DAY', value: 1 } });
const result = r => r.reason ?? r.kind;
const done = (r, s) => P(r, BigInt(s), BigInt(s), { status: 'COMPLETED' });

test('CE01/02/03: absent OPEN rows, cancelled-only history and classified cursor never prove completion', () => {
  const r = daily(), today = D('2026-01-03');
  const a = C({ revisions: [r] });
  assert.equal(result(assess(a, today)), 'OUTSTANDING_OBLIGATION');
  const b = C({ revisions: [r], generationCursor: 900n, periods: [P(r, 1n, 1n, { works: [{ id: 5n, status: 'CANCELLED', dueDate: D('2026-01-02') }] })] });
  assert.equal(result(assess(b, today)), 'OUTSTANDING_OBLIGATION');
  assert.equal(b.periods[0].status, 'OPEN');
});
test('CE04/05: same counts with wrong identity membership; overlapping exemption union is not additive', () => {
  const r = daily();
  assert.equal(result(assess(C({ revisions: [r], periods: [done(r, 2), done(r, 3)] }), D('2026-01-03'))), 'OUTSTANDING_OBLIGATION');
  assert.equal(firstUncovered(1n, 4n, [[1n, 2n], [2n, 3n]]), 4n);
  assert.equal(firstUncovered(1n, 3n, [[1n, 2n], [2n, 3n]]), null);
});
test('CE06/07: same-S shadowing, K>1, inherited tombstone coordinate and preserved identities', () => {
  const r = daily(), cut = D('2026-01-02');
  let c = C({ revisions: [r], periods: [done(r, 1), P(r, 5n, 5n, { status: 'NOT_APPLICABLE' })] });
  c = schedule.proposeRevision(c, cut, { id: 2n, anchorDate: cut, interval: { unit: 'DAY', value: 2 } }).context;
  c = schedule.proposeRevision(c, cut, { id: 3n, anchorDate: D('2025-12-01'), interval: { unit: 'DAY', value: 1 } }).context;
  assert.equal(c.revisions[1].effectiveSequenceNo, c.revisions[2].effectiveSequenceNo);
  assert.ok(c.revisions[2].firstOccurrenceIndex > 1n);
  const p = revision.prepareSchedule(c), owner = revision.ownerOf(p, 6n);
  assert.equal(revision.occurrenceForGlobal(owner, p.inherited.get(owner.id), 6n), owner.firstOccurrenceIndex + 3n);
  assert.equal(result(assess(c, D('2026-01-10'))), 'OUTSTANDING_OBLIGATION');
});
test('CE08: disconnected historical pauses leave applicable gaps, Q3 retains due at pause start', () => {
  const r = daily();
  const c = C({ revisions: [r], pauses: [{ from: D('2026-01-01'), through: D('2026-01-03') }, { from: D('2026-01-05'), through: D('2026-01-08') }] });
  assert.equal(result(assess(c, D('2026-01-08'))), 'OUTSTANDING_OBLIGATION');
  assert.equal(result(assess(C({ revisions: [r], lifecycle: 'PAUSED', pauses: [{ from: D('2026-01-02'), through: null }] }), D('2026-01-08'))), 'OUTSTANDING_OBLIGATION');
});
test('CE09/10: drift invalidates proof; new future IN_PROGRESS blocks regardless of due horizon', () => {
  const r = daily(), c = C({ revisions: [r], periods: [done(r, 1)] });
  assert.equal(result(assess(c, D('2026-01-02'), { drift: true })), 'SNAPSHOT_DRIFT');
  c.periods.push(P(r, 20n, 20n, { works: [{ id: 8n, status: 'IN_PROGRESS', dueDate: D('2026-01-21') }] }));
  assert.equal(result(assess(c, D('2026-01-02'))), 'IN_PROGRESS');
});
test('CE11: fresh business date must extend coverage before successful End', () => {
  const r = daily(), c = C({ revisions: [r], periods: [done(r, 1)] });
  assert.equal(result(assess(c, D('2026-01-02'))), 'NO_BLOCKER_IN_COMPLETE_CONTEXT');
  assert.equal(result(assess(c, D('2026-01-03'))), 'OUTSTANDING_OBLIGATION');
});
test('CE12: independent partial uniqueness does not coordinate Resume/End tables (protocol model)', () => {
  const tables = { resume: [], end: [] };
  tables.resume.push({ plan: 1, live: true });
  assert.ok(tables.end.every(x => x.plan !== 1)); // naive per-table precheck
  const beginEndUnderPlanLock = () => ![...tables.resume, ...tables.end].some(x => x.plan === 1 && x.live);
  assert.equal(beginEndUnderPlanLock(), false);
});
test('CE13: 5001 and 10001 complete physical facts without blockers; legacy cap unchanged', () => {
  for (const n of [5000, 10000]) {
    const r = daily('2000-01-01'), c = C({ revisions: [r], periods: Array.from({ length: n }, (_, i) => done(r, i + 1)) });
    const today = cal.occurrenceDate(r.anchorDate, r.interval, BigInt(n));
    const actual = assess(c, today);
    assert.equal(result(actual), 'NO_BLOCKER_IN_COMPLETE_CONTEXT'); assert.equal(actual.metrics.physicalFacts, n + 1);
    assert.throws(() => schedule.assessEndObligations(c, today), e => e.code === 'PROJECTION_LIMIT');
    assert.equal(result(assess(c, today, { maxFacts: 5000 })), 'SEARCH_BUDGET');
  }
});
test('CE14: calendar exhaustion never erases historical debt', () => {
  const r = daily('9999-12-29'), c = C({ revisions: [r], periods: [done(r, 2)] });
  assert.equal(result(assess(c, D('9999-12-31'))), 'OUTSTANDING_OBLIGATION');
});
test('CE15: complete proof does not authorize partial future cancellation above write budget', () => {
  const r = daily(), c = C({ revisions: [r], periods: [done(r, 1), ...Array.from({ length: 1200 }, (_, i) => P(r, BigInt(i + 2), BigInt(i + 2)))] });
  assert.equal(result(assess(c, D('2026-01-02'))), 'NO_BLOCKER_IN_COMPLETE_CONTEXT');
  const impact = c.periods.filter(p => p.status === 'OPEN').length;
  assert.equal(impact, 1200); assert.ok(impact > 1000); assert.equal(c.lifecycle, 'ACTIVE');
});
test('large cancelled-only history stays unresolved; long virtual pause is arithmetic', () => {
  const r = daily(), date = D('2026-01-02');
  const c = C({ revisions: [r], periods: [P(r, 1n, 1n, { works: Array.from({ length: 10001 }, (_, i) => ({ id: BigInt(i + 1), status: 'CANCELLED', dueDate: date })) })] });
  assert.equal(result(assess(c, date)), 'OUTSTANDING_OBLIGATION');
  const old = daily('0001-01-01'), paused = C({ revisions: [old], lifecycle: 'PAUSED', pauses: [{ from: old.anchorDate, through: null }] });
  const a = assess(paused, D('9999-12-31'));
  assert.equal(result(a), 'NO_BLOCKER_IN_COMPLETE_CONTEXT'); assert.equal(a.metrics.virtualGaps, 1);
  assert.equal(a.metrics.virtualSlotsCovered, 3652058n);
});
test('invalid/missing/contradictory facts fail closed, not a fabricated complete certificate', () => {
  const r = daily();
  assert.equal(result(assess(C({ metadataComplete: false }), D('2026-01-02'))), 'INCOMPLETE_CONTEXT');
  assert.equal(result(assess(C({ revisions: [r], periods: [P(r, 2n, 2n, { occurrenceIndex: 1n })] }), D('2026-01-02'))), 'INCONSISTENT_FACTS');
  assert.equal(result(assess(C({ revisions: [r], periods: [P(r, 2n, 2n)], pauses: [{ from: r.anchorDate, through: D('2026-01-10') }] }), D('2026-01-10'))), 'INCONSISTENT_FACTS');
});
test('four current calendar units, month clamp, leap centuries, early/same-day pause and completed boundaries', () => {
  for (const [anchor, unit] of [['1899-12-31', 'MONTH'], ['1999-02-28', 'YEAR'], ['2099-12-31', 'MONTH'], ['2028-02-29', 'YEAR'], ['0099-01-01', 'DAY'], ['0001-01-01', 'WEEK']]) {
    const r = R({ anchorDate: anchor, effectiveFrom: anchor, interval: { unit, value: 1 } });
    const first = cal.occurrenceDate(anchor, r.interval, 1n), second = cal.occurrenceDate(anchor, r.interval, 2n);
    const c = C({ revisions: [r], periods: [P(r, 1n, 1n, { status: 'COMPLETED' })], pauses: [{ from: first, through: first }] });
    assert.equal(result(assess(c, first)), 'NO_BLOCKER_IN_COMPLETE_CONTEXT');
    assert.equal(result(assess(c, second)), 'OUTSTANDING_OBLIGATION');
    c.lifecycle = 'PAUSED'; c.pauses = [{ from: first, through: null }];
    assert.equal(result(assess(c, second)), 'NO_BLOCKER_IN_COMPLETE_CONTEXT');
  }
});
test('1000 deterministic distinct contexts differential vs unchanged legacy and independent bounded enumeration', () => {
  const seed = 0x05210001; let state = seed;
  const random = n => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state % n; };
  const counts = { seed, contexts: 0, discarded: 0, active: 0, paused: 0, negative: 0, blocked: 0, units: {} }, keys = new Set();
  for (let i = 0; i < 1000; i++) {
    let c;
    try {
      const anchor = cal.addDays(D('1000-01-01'), i * 37), unit = ['DAY', 'WEEK', 'MONTH', 'YEAR'][i % 4];
      const r = R({ anchorDate: anchor, effectiveFrom: anchor, interval: { unit, value: 1 + random(3) } });
      c = C({ revisions: [r], periods: [P(r, 1n, 1n, { status: 'COMPLETED' }), P(r, 5n, 5n, { status: 'NOT_APPLICABLE' }), P(r, 6n, 6n, { status: 'NOT_APPLICABLE' })] });
      const cut = c.periods[0].dueDate;
      c = schedule.proposeRevision(c, cut, { id: 2n, anchorDate: cut, interval: { unit, value: 2 } }).context;
      c = schedule.proposeRevision(c, cut, { id: 3n, anchorDate: cal.addDays(cut, -35), interval: { unit: 'DAY', value: 2 } }).context;
      const prepared = revision.prepareSchedule(c), owner = revision.ownerOf(prepared, 14n);
      const getDate = s => cal.occurrenceDate(owner.anchorDate, owner.interval, revision.occurrenceForGlobal(owner, prepared.inherited.get(owner.id), s));
      const today = getDate(14n), from = getDate(7n), through = getDate(9n);
      c.pauses = [{ from, through }];
      if (i % 2) { c.lifecycle = 'PAUSED'; c.pauses.push({ from: getDate(12n), through: null }); }
      for (let s = 2n; s <= 18n; s++) {
        if (s === 5n || s === 6n) continue;
        const d = getDate(s), skipped = c.pauses.some(p => p.from < d && d <= (p.through ?? today));
        if (skipped) continue;
        const choice = i % 5 === 0 ? 0 : random(4), status = choice < 2 ? 'COMPLETED' : choice === 2 ? 'NOT_APPLICABLE' : 'OPEN';
        // All negative examples materialize/complete each applicable past slot;
        // other examples preserve OPEN/cancelled and virtual debt deliberately.
        if (choice === 3 && i % 3 === 0) continue;
        const p = P(owner, s, revision.occurrenceForGlobal(owner, prepared.inherited.get(owner.id), s), { status, dueDate: d });
        if (status === 'OPEN') p.works = [{ id: 1000n + s, status: 'CANCELLED', dueDate: d }];
        c.periods.push(p);
      }
      revision.prepareSchedule(c);
      const key = JSON.stringify(c, (_, v) => typeof v === 'bigint' ? String(v) : v);
      assert.equal(keys.has(key), false); keys.add(key);
      const legacy = schedule.assessEndObligations(c, today), actual = assess(c, today);
      assert.equal(result(actual), legacy.reason ?? legacy.status);
      assert.equal(result(actual), enumerateOracle(c, today, referenceDate, 40));
      counts.contexts++; counts[c.lifecycle === 'ACTIVE' ? 'active' : 'paused']++;
      counts[result(actual) === 'NO_BLOCKER_IN_COMPLETE_CONTEXT' ? 'negative' : 'blocked']++;
      counts.units[unit] = (counts.units[unit] ?? 0) + 1;
    } catch (e) { e.message += '\nseed=' + seed + ' sample=' + i + ' input=' + JSON.stringify(c, (_, v) => typeof v === 'bigint' ? String(v) : v); throw e; }
  }
  assert.equal(counts.contexts, 1000); assert.ok(counts.negative > 0); assert.ok(counts.blocked > 0);
  console.log('GENERATED_EVIDENCE ' + JSON.stringify(counts));
});
