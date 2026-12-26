// STEP05.4 stop-gate reproduction only. No repository implementation or DB IO.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { engine, revision, D, C, P, daily, binding, verified, code } from './range-engine.fixture.mjs';

const observations = [];
const request = { first: 1n, last: 2n, asOfDate: D('2026-02-01'), horizon: D('2026-02-08') };
const domainError = expected => error => error.name === 'ScheduleDomainError' && error.code === expected;
function cancelledHistory(facts, lifecycle) {
  const r = daily(), pauses = lifecycle === 'PAUSED' ? [{ from: D('2026-01-05'), through: null }] : [];
  const works = Array.from({ length: facts - 2 - pauses.length }, (_, i) => ({ id: 1000n + BigInt(i), status: 'CANCELLED', dueDate: D('2026-01-02') }));
  return C({ revisions: [r], periods: [P(r, 1n, 1n, { works })], pauses, lifecycle });
}

test('BM-GATE-01: valid cancelled-inclusive contexts at5000 work; at5001 the required range producer remains capped', () => {
  for (const lifecycle of ['ACTIVE', 'PAUSED']) {
    const small = cancelledHistory(5000, lifecycle), large = cancelledHistory(5001, lifecycle);
    assert.equal(revision.prepareSchedule(small).context.lifecycle, lifecycle);
    assert.equal(engine.deriveVerifiedRange(small, binding(small), request).state, 'VERIFIED');
    assert.throws(() => revision.prepareSchedule(large), domainError('PROJECTION_LIMIT'));
    const result = engine.deriveVerifiedRange(large, binding(large), request);
    assert.deepEqual(result, { state: 'UNKNOWN', reason: 'PROJECTION_LIMIT' });
    observations.push({ case: 'BM-GATE-01', lifecycle, controlFacts: 5000, control: 'VERIFIED', requiredFacts: 5001, actual: result, cancelledHistoryComplete: true });
  }
});

test('BM-GATE-02: existing verified facts explicitly exclude database completeness; relabelled provenance is rejected', () => {
  const c = C({ revisions: [daily()] }), v = verified(c, { asOfDate: '2026-02-01', request });
  const facts = v.factsAt(1n);
  assert.equal(facts.provenance, 'COMPLETE_IN_MEMORY_CONTEXT_ONLY');
  assert.equal(facts.databaseCompleteness, 'NOT_ESTABLISHED');
  const claimed = { ...facts, provenance: 'VERIFIED_DATABASE_RANGE', databaseCompleteness: 'ESTABLISHED' };
  const result = engine.deriveVerifiedRange(c, v.binding, v.request, claimed);
  assert.deepEqual(result, { state: 'UNKNOWN', reason: 'CONTRADICTORY_FACTS' });
  observations.push({ case: 'BM-GATE-02', provenance: facts.provenance, databaseCompleteness: facts.databaseCompleteness, relabelled: result });
});

test('BM-GATE-03: an inherited tombstone before an empty requested page changes exact forward/inverse rank', () => {
  const boundary = { effectiveSequenceNo: 2n, firstOccurrenceIndex: 2n }, allHoles = [2n], pageHoles = [];
  // Independent bounded free-slot enumeration, used only as this reproduction's oracle.
  let expected = 2n;
  for (let s = 2n; s < 3n; s++) if (!allHoles.includes(s)) expected++;
  assert.equal(expected, 2n);
  assert.equal(revision.occurrenceForGlobal(boundary, allHoles, 3n), expected);
  assert.equal(revision.occurrenceForGlobal(boundary, pageHoles, 3n), 3n);
  assert.equal(revision.globalForOccurrence(boundary, allHoles, 2n), 3n);
  assert.equal(revision.globalForOccurrence(boundary, pageHoles, 2n), 2n);
  observations.push({ case: 'BM-GATE-03', requestedRange: ['3','3'], inheritedOutsideRange: ['2'], rankBefore: '1', correctK: '2', pageOnlyK: '3', correctGlobalForK2: '3', pageOnlyGlobalForK2: '2' });
});

test('BM-GATE-04: standalone rank helpers also require complete hole arrays and reject5001, even for one free slot', () => {
  const boundary = { effectiveSequenceNo: 2n, firstOccurrenceIndex: 2n };
  const holes = Array.from({ length: 5001 }, (_, i) => 2n + BigInt(i));
  const control = holes.slice(0, 5000);
  assert.equal(revision.occurrenceForGlobal(boundary, control, 5002n), 2n);
  assert.equal(revision.globalForOccurrence(boundary, control, 2n), 5002n);
  assert.throws(() => revision.occurrenceForGlobal(boundary, holes, 5003n), domainError('PROJECTION_LIMIT'));
  assert.throws(() => revision.globalForOccurrence(boundary, holes, 2n), domainError('PROJECTION_LIMIT'));
  const firstFree = (() => { const used = new Set(holes); for (let s = 2n; s <= 5003n; s++) if (!used.has(s)) return s; throw Error('Missing free slot'); })();
  assert.equal(firstFree, 5003n);
  observations.push({ case: 'BM-GATE-04', exactHoleCount: holes.length, controlHoleCount: control.length, oracleFirstFree: firstFree.toString(), expectedK: '2', forward: 'PROJECTION_LIMIT', inverse: 'PROJECTION_LIMIT' });
});

test('BM-GATE-05: partial pages and plain objects cannot acquire the existing opaque range handle', () => {
  const c = C({ revisions: [daily()], metadataComplete: false });
  assert.deepEqual(engine.deriveVerifiedRange(c, binding(c), request), { state: 'PARTIAL', reason: 'INCOMPLETE_CONTEXT' });
  const v = verified(C({ revisions: [daily()] }), { asOfDate: '2026-02-01', request });
  assert.equal(engine.VerifiedRangeContext, undefined);
  for (const value of [{ ...v }, Object.create(Object.getPrototypeOf(v)), { binding: v.binding, request, facts: v.factsAt(1n) }])
    assert.throws(() => engine.classifyVirtualSkipRange(value, 1n), code('INVALID_HANDLE'));
  assert.throws(() => Reflect.construct(v.constructor, []), code('INVALID_HANDLE'));
  observations.push({ case: 'BM-GATE-05', partial: 'INCOMPLETE_CONTEXT', forged: 'INVALID_HANDLE', publicRawConstructor: false });
});

after(() => writeFileSync('docs/reports/evidence/MAINTENANCE-STEP-05.4/contract-counterexamples.json', JSON.stringify({
  purpose: 'Expected legacy limitations reproduced; not STEP05.4 implementation acceptance',
  databaseQueries: 0, writes: 0, observations
}, null, 2) + '\n'));
