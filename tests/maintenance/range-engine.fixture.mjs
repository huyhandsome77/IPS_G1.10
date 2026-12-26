import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { calendar as cal, revision as revision, schedule as schedule, D, R, P, C, freeze, referenceDate } from './schedule-fixture.mjs';
const require = createRequire(import.meta.url);
export const engine = require('../../src/modules/maintenance/maintenance.range.ts');
export { cal, revision, schedule, D, R, P, C, freeze, referenceDate };
export const code = expected => error => error.name === 'RangeDomainError' && error.code === expected;
export const daily = (anchor = '2026-01-01') => R({ anchorDate: D(anchor), effectiveFrom: D(anchor), interval: { unit: 'DAY', value: 1 } });
export function binding(context, changes = {}) {
  const r = context.revisions.reduce((a, b) => a.revisionNo > b.revisionNo ? a : b);
  return { planId: context.planId, revisionId: r.id, revisionNo: r.revisionNo, baseLockVersion: 1n, originalCursor: 0n,
    pauseId: context.lifecycle === 'PAUSED' ? 5n : null, operationId: context.lifecycle === 'PAUSED' ? 6n : null, ...changes };
}
export function verified(context, options = {}) {
  const asOfDate = D(options.asOfDate ?? context.pauses.map(p => p.through ?? p.from).sort().at(-1) ?? '2026-12-23');
  const horizon = options.horizon ?? cal.addDays(asOfDate, Math.min(7, cal.dayDifference(asOfDate, cal.MAX_DATE)));
  const request = { first: 1n, last: 100n, asOfDate, horizon, ...options.request };
  const b = binding(context, options.binding), result = engine.deriveVerifiedRange(context, b, request, options.claimedFacts);
  assert.equal(result.state, 'VERIFIED', result.reason); return result.context;
}
// Independent bounded coordinate enumeration; no new classifier/rank/inverse.
export function oracle(prepared, context, sequence, asOfDate) {
  const p = context.periods.find(p => p.sequenceNo === sequence);
  const owner = revision.ownerOf(prepared, sequence);
  const holes = new Set(context.periods.filter(p => p.status === 'NOT_APPLICABLE' && p.sequenceNo >= owner.effectiveSequenceNo
    && context.revisions.find(r => r.id === p.revisionId).revisionNo < owner.revisionNo).map(p => p.sequenceNo));
  if (holes.has(sequence)) return { stored: p, owner, k: null, due: p.dueDate, skip: false };
  let k = owner.firstOccurrenceIndex;
  for (let s = owner.effectiveSequenceNo; s < sequence; s++) if (!holes.has(s)) k++;
  const due = referenceDate(owner.anchorDate, owner.interval, k);
  const skip = !p && context.pauses.some(pause => {
    const end = pause.through ?? context.endedOn ?? asOfDate;
    return pause.from < due && due <= end;
  });
  return { stored: p, owner, k, due, skip };
}
export function compareAll(context, options = {}) {
  const v = verified(context, options), prepared = revision.prepareSchedule(context), through = options.compareThrough ?? 40n;
  let ranges = 0, slots = 0, prefixOpen = true, expectedPrefix = 0n; const prefixProofs = [];
  for (let s = v.request.first; s <= through;) {
    const expected = oracle(prepared, context, s, v.request.asOfDate), proof = engine.classifyVirtualSkipRange(v, s);
    if (proof) {
      const d = engine.validateSkipRangeProof(v, proof); ranges++;
      if (prefixOpen) { prefixProofs.push(proof); expectedPrefix = d.last; }
      let pauseEnd = context.pauses.filter(p => p.from < expected.due && expected.due <= (p.through ?? context.endedOn ?? v.request.asOfDate))
        .map(p => p.through ?? context.endedOn ?? v.request.asOfDate).sort().at(-1);
      assert.ok(pauseEnd);
      let extended;
      do { extended = false; for (const p of context.pauses) { const end = p.through ?? context.endedOn ?? v.request.asOfDate;
        if (p.from <= pauseEnd && end > pauseEnd) { pauseEnd = end; extended = true; } } } while (extended);
      let expectedLast = s - 1n;
      for (let x = s; x <= v.request.last; x++) {
        const o = oracle(prepared, context, x, v.request.asOfDate);
        if (o.owner.id !== expected.owner.id || o.stored || !o.skip || o.due > pauseEnd || o.due > v.request.horizon) break;
        expectedLast = x;
      }
      assert.equal(d.last, expectedLast, 'exact independently enumerated first stopping boundary');
      for (let x = d.first; x <= d.last; x++) {
        const o = oracle(prepared, context, x, v.request.asOfDate);
        assert.equal(o.skip, true); assert.equal(o.owner.id, d.revisionId);
        assert.equal(o.k, d.firstK + x - d.first); assert.equal(o.due, cal.occurrenceDate(o.owner.anchorDate, o.owner.interval, o.k));
        const item = v.occurrence(x); assert.equal(item.dueDate, o.due); assert.equal(item.occurrenceIndex, o.k);
        if (context.lifecycle === 'ACTIVE') assert.equal(schedule.generationEligibility(context, item, v.request.asOfDate, true).reason, 'PAUSE_SKIPPED');
        slots++;
      }
      // First stopping boundary must be a genuine cutpoint or non-skipped slot.
      const next = d.last + 1n;
      if (next <= v.request.last) {
        const o = oracle(prepared, context, next, v.request.asOfDate), f = d.boundaries;
        assert.ok(next > f.ownerThrough || o.stored || next > v.request.last || !o.skip || o.due > v.request.horizon || o.due > d.pauseThrough);
      }
      s = next;
    } else {
      assert.equal(Boolean(expected.skip && expected.due <= v.request.horizon), false);
      const stored = engine.classifyStoredSequence(v, s);
      const p = expected.stored, historyClassified = p && (p.status === 'NOT_APPLICABLE'
        || p.dueDate <= v.request.horizon && (p.status === 'COMPLETED' || p.works.length > 0));
      assert.equal(stored !== null, Boolean(historyClassified));
      if (prefixOpen && historyClassified) { prefixProofs.push(stored); expectedPrefix = s; }
      else prefixOpen = false;
      s++;
    }
  }
  if (v.request.first === 1n) assert.equal(engine.assessClassifiedPrefix(v, 0n, v.request.last, prefixProofs).cursor, expectedPrefix);
  return { ranges, slots };
}
