import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { engine as e, cal, schedule, D, R, P, C, daily, verified } from './range-engine.fixture.mjs';
const file = 'docs/reports/evidence/MAINTENANCE-STEP-05.2/measurements.json', observations = [];
function measure(name, c, options = {}, start = 1n) {
  const begin = performance.now(), v = verified(c, options), prepared = performance.now(), proof = e.classifyVirtualSkipRange(v, start), end = performance.now();
  assert.ok(proof); const data = proof.data();
  const observation = { name, classifiedSlots: data.metrics.classifiedSlots.toString(), calendarSearchProbes: data.metrics.arithmeticProbes,
    metadataFacts: v.factCount, proofCount: 1, prepareMilliseconds: prepared - begin, classificationMilliseconds: end - prepared,
    peakMemory: 'NOT MEASURED', databaseQueries: 'NOT APPLICABLE: pure in-memory test' };
  observations.push(observation); return { v, data };
}
test('Pause365 and20years classify one proven gap without per-day scan', () => {
  for (const days of [365, 7305]) {
    const anchor = D('2000-01-01'), end = cal.addDays(anchor, days);
    const { data } = measure('DAY/' + days, C({ revisions: [daily(anchor)], pauses: [{ from: anchor, through: end }] }), { request: { last: cal.MAX_COORDINATE } });
    assert.equal(data.last, BigInt(days)); assert.ok(data.metrics.arithmeticProbes <= 23);
  }
});
test('Near entire Gregorian calendar DAY range uses bounded binary probes', () => {
  const { data } = measure('DAY/0001-9999', C({ revisions: [daily('0001-01-01')], pauses: [{ from: D('0001-01-01'), through: D('9999-12-30') }] }), { request: { last: cal.MAX_COORDINATE } });
  assert.equal(data.last, 3652057n); assert.ok(data.metrics.arithmeticProbes <= 23);
});
test('Long MONTH/YEAR searches keep direct-anchor clamp and bounded probe counts', () => {
  for (const unit of ['MONTH', 'YEAR']) {
    const r = R({ anchorDate: D('0001-01-31'), effectiveFrom: D('0001-01-31'), interval: { unit, value: 1 } });
    const { data } = measure(unit + '/0001-9999', C({ revisions: [r], pauses: [{ from: D('0001-01-31'), through: D('9999-12-30') }] }), { request: { last: cal.MAX_COORDINATE } });
    assert.ok(data.last > 9000n); assert.ok(data.metrics.arithmeticProbes <= 23);
  }
});
test('Many revision boundaries, dense inherited tombstones and sparse exceptions account physical metadata separately', () => {
  const r = daily('2026-01-01'), tombs = Array.from({ length: 1000 }, (_, i) => P(r, BigInt(i + 3), BigInt(i + 3), { status: 'NOT_APPLICABLE' }));
  let c = C({ revisions: [r], periods: tombs });
  c = schedule.proposeRevision(c, D('2026-01-01'), { id: 2n, anchorDate: D('2026-01-01'), interval: { unit: 'DAY', value: 2 } }).context;
  c = { ...c, pauses: [{ from: D('2026-01-01'), through: D('2035-01-01') }] };
  const { data } = measure('inherited1000-before-hole', c, { request: { last: 4000n } }); assert.equal(data.last, 2n);
  const next = measure('inherited1000-after-hole', c, { request: { last: 4000n } }, 1003n); assert.equal(next.data.inheritedRankBefore, 1000n);
  const revisions = Array.from({ length: 128 }, (_, i) => R({ id: BigInt(i + 1), revisionNo: i + 1,
    effectiveSequenceNo: BigInt(i + 1), firstOccurrenceIndex: BigInt(i + 1), anchorDate: D('2026-01-01'), effectiveFrom: D('2026-01-01'), interval: { unit: 'DAY', value: 1 } }));
  const many = measure('128-segments', C({ revisions, pauses: [{ from: D('2026-01-01'), through: D('2027-01-01') }] }), { request: { last: 200n } });
  assert.equal(many.data.last, 1n);
  const sparse = measure('sparse-exception', C({ revisions: [r], periods: [P(r, 1000n, 1000n)], pauses: [{ from: D('2026-01-01'), through: D('2035-01-01') }] }), { request: { last: 2000n } });
  assert.equal(sparse.data.last, 999n);
});
test('Four timezone child processes produce identical UTC+7 boundary/range/preparation outputs', () => {
  const zones = ['UTC', 'Asia/Ho_Chi_Minh', 'America/New_York', 'Asia/Tokyo'], values = [];
  for (const TZ of zones) {
    const r = spawnSync(process.execPath, ['tests/maintenance/range-engine-timezone.mjs'], { env: { ...process.env, TZ }, encoding: 'utf8', windowsHide: true, timeout: 15000 });
    assert.equal(r.status, 0, r.stderr); values.push(JSON.parse(r.stdout));
  }
  for (const value of values) assert.deepEqual(value, values[0]);
  const old = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  writeFileSync(file, JSON.stringify({ ...old, performance: observations, timezone: { zones, equivalent: true, childExitCodes: [0, 0, 0, 0], output: values[0] } }, null, 2) + '\n');
});
