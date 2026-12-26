import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engine as e, cal, schedule, D, R, P, C, freeze, daily, binding, verified, code, compareAll } from './range-engine.fixture.mjs';

test('Full-context producer creates immutable distinct VERIFIED handle with in-memory-only provenance', () => {
  const c = C({ revisions: [daily()], pauses: [{ from: D('2026-01-01'), through: D('2026-01-10') }] });
  const v = verified(freeze(c)), facts = v.factsAt(1n);
  assert.equal(facts.provenance, 'COMPLETE_IN_MEMORY_CONTEXT_ONLY'); assert.equal(facts.databaseCompleteness, 'NOT_ESTABLISHED');
  assert.equal(v.metadataComplete, undefined); assert.equal(e.VerifiedRangeContext, undefined);
  assert.throws(() => { facts.owner.interval.value = 7; }, TypeError);
  assert.throws(() => { v.binding.planId = 99n; }, TypeError);
  assert.throws(() => Reflect.construct(v.constructor, []), code('INVALID_HANDLE'));
  assert.throws(() => v.inherited(999n), code('MISSING_RANK'));
});
test('Caller mutation after verification cannot alter private cloned context or proof binding', () => {
  const c = C({ revisions: [daily()], pauses: [{ from: D('2026-01-01'), through: D('2026-01-10') }] }), v = verified(c);
  const before = e.classifyVirtualSkipRange(v, 1n).data(); c.revisions[0].interval.value = 9; c.pauses[0].through = D('2026-01-02');
  assert.deepEqual(e.classifyVirtualSkipRange(v, 1n).data(), before);
});
test('PARTIAL/UNKNOWN contexts do not acquire verified brand; complete-context cap5000 remains', () => {
  const c = C({ revisions: [daily()] }), b = binding(c), q = { first: 1n, last: 30n, asOfDate: D('2026-01-10'), horizon: D('2026-01-17') };
  assert.equal(e.deriveVerifiedRange({ ...c, metadataComplete: false }, b, q).state, 'PARTIAL');
  for (const x of [{ ...c, revisions: [] }, { ...c, periods: [{ ...P(c.revisions[0], 1n, 1n), works: undefined }] }, { ...c, revisions: Array(5001).fill(c.revisions[0]) }])
    assert.equal(e.deriveVerifiedRange(x, b, q).state, 'UNKNOWN');
});
test('Missing owner/boundary/rank/hole/materialized/pause sentinels reject partial or contradictory facts', () => {
  const c = C({ revisions: [daily()], pauses: [{ from: D('2026-01-01'), through: D('2026-01-10') }] }), v = verified(c), good = v.factsAt(1n);
  for (const field of ['snapshot', 'owner', 'nextRevision', 'inheritedRankBefore', 'nextInheritedHole', 'nextMaterialized', 'sentinels', 'pauseUnion']) {
    const bad = { ...good }; delete bad[field];
    assert.equal(e.deriveVerifiedRange(c, v.binding, v.request, bad).state, 'PARTIAL');
  }
  for (const bad of [{ ...good, inheritedRankBefore: 9n }, { ...good, nextRevision: { kind: 'NEXT', sequenceNo: 7n } },
    { ...good, pauseUnion: [] }, { ...good, sentinels: { ...good.sentinels, workHistoryComplete: false } }])
    assert.equal(e.deriveVerifiedRange(c, v.binding, v.request, bad).state, 'UNKNOWN');
  assert.equal(e.deriveVerifiedRange(c, v.binding, v.request, good).state, 'VERIFIED');
  assert.equal(e.deriveVerifiedRange(c, { ...v.binding, baseLockVersion: 2n }, v.request, good).state, 'UNKNOWN');
});
test('Forged runtime handles/proofs and missing private fields cannot mark facts complete', () => {
  const v = verified(C({ revisions: [daily()], pauses: [{ from: D('2026-01-01'), through: D('2026-01-10') }] }));
  const p = e.classifyVirtualSkipRange(v, 1n);
  for (const fake of [null, {}, { ...v }, Object.create(Object.getPrototypeOf(v))]) assert.throws(() => e.classifyVirtualSkipRange(fake, 1n), code('INVALID_HANDLE'));
  for (const fake of [{ ...p.data() }, Object.create(Object.getPrototypeOf(p)), { first: 1n, last: 2n }]) assert.throws(() => e.validateSkipRangeProof(v, fake), code('INVALID_PROOF'));
  assert.throws(() => Reflect.construct(p.constructor, []), code('INVALID_HANDLE'));
  assert.throws(() => p.constructor.create({ ...v }, 1n, v.request.horizon), code('INVALID_HANDLE'));
  assert.throws(() => { Object.getPrototypeOf(p).data = () => ({ first: 1n, last: 99n }); }, TypeError);
  assert.throws(() => e.assessClassifiedPrefix(v, 0n, 5n, null), code('INVALID_PROOF'));
  assert.throws(() => e.estimateRangeResources(v, null), code('INVALID_PROOF'));
});
test('Invalid/reversed/Int-overflow ranges, stale revision and unsafe entity bindings fail closed', () => {
  const c = C({ revisions: [daily()] }), b = binding(c), q = { first: 1n, last: 30n, asOfDate: D('2026-01-10'), horizon: D('2026-01-17') };
  for (const query of [{ ...q, first: 0n }, { ...q, last: cal.MAX_COORDINATE + 1n }, { ...q, first: 31n }, { ...q, horizon: D('2026-01-18') }])
    assert.equal(e.deriveVerifiedRange(c, b, query).state, 'UNKNOWN');
  for (const bad of [{ ...b, planId: 2n }, { ...b, revisionId: 9n }, { ...b, baseLockVersion: 9007199254740992 }, { ...b, originalCursor: -1n }])
    assert.equal(e.deriveVerifiedRange(c, bad, q).state, 'UNKNOWN');
});
test('All four units and month-end/leap centuries match legacy per-slot classification', () => {
  for (const unit of ['DAY', 'WEEK', 'MONTH', 'YEAR']) for (const anchor of ['1899-01-31', '1999-01-31', '2099-01-31', '2028-02-29']) {
    const r = R({ anchorDate: D(anchor), effectiveFrom: D(anchor), interval: { unit, value: 1 } });
    const from = cal.occurrenceDate(r.anchorDate, r.interval, 2n), through = cal.occurrenceDate(r.anchorDate, r.interval, 15n);
    compareAll(C({ revisions: [r], pauses: [{ from, through }] }), { asOfDate: through, request: { last: 30n }, compareThrough: 25n });
  }
});
test('Years0001/0099 and year9999 calendar exhaustion keep boundaries exact', () => {
  for (const anchor of ['0001-01-01', '0099-12-20', '9999-12-29']) {
    const r = daily(anchor), through = anchor.startsWith('9999') ? D('9999-12-31') : cal.addDays(D(anchor), 20);
    const v = verified(C({ revisions: [r], pauses: [{ from: D(anchor), through }] }), { asOfDate: through, request: { last: 40n } });
    const p = e.classifyVirtualSkipRange(v, 1n); assert.ok(p);
    assert.equal(p.data().last, BigInt(cal.dayDifference(D(anchor), through)));
    assert.equal(e.classifyVirtualSkipRange(v, p.data().last + 1n), null);
  }
});
test('Pause P retained, R inclusive, after R not skipped; same-day interval empty', () => {
  const r = daily(), c = C({ revisions: [r], pauses: [{ from: D('2026-01-03'), through: D('2026-01-05') }] }), v = verified(c);
  assert.equal(e.classifyVirtualSkipRange(v, 2n), null); assert.equal(e.classifyVirtualSkipRange(v, 3n).data().last, 4n);
  assert.equal(e.classifyVirtualSkipRange(v, 5n), null);
  const same = verified(C({ revisions: [r], pauses: [{ from: D('2026-01-03'), through: D('2026-01-03') }] }));
  assert.equal(e.classifyVirtualSkipRange(same, 2n), null);
});
test('Disconnected pauses preserve retained gap; overlapping/connected intervals union without adding dates', () => {
  const r = daily(), c = C({ revisions: [r], pauses: [{ from: D('2026-01-01'), through: D('2026-01-04') },
    { from: D('2026-01-03'), through: D('2026-01-06') }, { from: D('2026-01-10'), through: D('2026-01-15') }] }), v = verified(c);
  assert.equal(e.classifyVirtualSkipRange(v, 1n).data().last, 5n); assert.equal(e.classifyVirtualSkipRange(v, 6n), null);
  assert.equal(e.classifyVirtualSkipRange(v, 10n).data().last, 14n); compareAll(c, { compareThrough: 25n });
});
test('Requested lower/upper and explicit horizon act as complete bounded-range sentinels', () => {
  const c = C({ revisions: [daily()], pauses: [{ from: D('2026-01-01'), through: D('2026-02-01') }] });
  const v = verified(c, { request: { first: 5n, last: 8n } });
  assert.throws(() => e.classifyVirtualSkipRange(v, 4n), code('UNPROVEN_RANGE'));
  assert.equal(e.classifyVirtualSkipRange(v, 5n).data().last, 8n);
  assert.throws(() => e.classifyVirtualSkipRange(v, 5n, D('2026-02-09')), code('INVALID_HORIZON'));
});
test('Materialized OPEN/COMPLETED/live/CANCELLED-history exceptions stop arithmetic proof', () => {
  const r = daily();
  for (const extra of [{}, { status: 'COMPLETED' }, { works: [{ id: 9n, status: 'ASSIGNED', dueDate: D('2026-01-05') }] },
    { works: [{ id: 9n, status: 'CANCELLED', dueDate: D('2026-01-05') }] }]) {
    const c = C({ revisions: [r], periods: [P(r, 4n, 4n, extra)], pauses: [{ from: D('2026-01-01'), through: D('2026-01-10') }] }), v = verified(c);
    assert.equal(e.classifyVirtualSkipRange(v, 1n).data().last, 3n); assert.equal(e.classifyVirtualSkipRange(v, 4n), null);
    assert.deepEqual(c.periods[0].works, extra.works ?? []);
  }
});
test('Same-S revisions, K>1 and inherited consecutive holes retain old NA identities/rank', () => {
  const r = daily(), tombs = [P(r, 5n, 5n, { status: 'NOT_APPLICABLE' }), P(r, 6n, 6n, { status: 'NOT_APPLICABLE' })];
  let c = C({ revisions: [r], periods: tombs });
  c = schedule.proposeRevision(c, D('2026-01-03'), { id: 2n, anchorDate: D('2025-12-20'), interval: { unit: 'DAY', value: 2 } }).context;
  c = schedule.proposeRevision(c, D('2026-01-03'), { id: 3n, anchorDate: D('2025-12-20'), interval: { unit: 'DAY', value: 3 } }).context;
  c = { ...c, pauses: [{ from: D('2026-01-03'), through: D('2026-06-01') }] }; const v = verified(c);
  assert.equal(v.owner(3n).id, 3n); assert.ok(v.owner(3n).firstOccurrenceIndex > 1n);
  assert.equal(e.classifyVirtualSkipRange(v, 3n).data().last, 4n);
  assert.equal(e.classifyStoredSequence(v, 5n).data().kind, 'NOT_APPLICABLE');
  assert.equal(e.classifyVirtualSkipRange(v, 7n).data().inheritedRankBefore, 2n);
  compareAll(c, { request: { last: 80n }, compareThrough: 65n }); assert.deepEqual(c.periods, tombs);
});
test('Adjacent virtual/NA/work-history/terminal/materialized proofs compose exact prefix without resolving OPEN debt', () => {
  const r = daily(), c = C({ revisions: [r], periods: [P(r, 3n, 3n, { status: 'NOT_APPLICABLE' }),
    P(r, 4n, 4n, { works: [{ id: 20n, status: 'CANCELLED', dueDate: D('2026-01-05') }] }),
    P(r, 6n, 6n, { status: 'COMPLETED' }), P(r, 7n, 7n, { works: [{ id: 21n, status: 'UNASSIGNED', dueDate: D('2026-01-08') }] })],
    pauses: [{ from: D('2026-01-01'), through: D('2026-01-06') }] }), v = verified(c);
  const proofs = [e.classifyVirtualSkipRange(v, 1n), e.classifyStoredSequence(v, 3n), e.classifyStoredSequence(v, 4n),
    e.classifyVirtualSkipRange(v, 5n), e.classifyStoredSequence(v, 6n), e.classifyStoredSequence(v, 7n)];
  assert.ok(proofs.every(Boolean)); const composed = e.composeAdjacentRangeProofs(v, proofs);
  assert.equal(composed.classifiedSlots, 7n); assert.equal(composed.segments[2].obligationResolved, false);
  assert.equal(composed.segments[4].obligationResolved, true); assert.equal(composed.segments[5].kind, 'MATERIALIZED_APPLICABLE');
  assert.equal(e.assessClassifiedPrefix(v, 0n, 7n, proofs).complete, true);
  assert.equal(e.assessClassifiedPrefix(v, 0n, 8n, proofs).complete, false);
  assert.equal(e.assessClassifiedPrefix(v, 0n, 7n, []).cursor, 0n);
});
test('Prefix composition rejects gaps/overlap/reordering/raw reversed proof and changed snapshots', () => {
  const c = C({ revisions: [daily()], pauses: [{ from: D('2026-01-01'), through: D('2026-01-10') }] });
  const full = verified(c), a = verified(c, { request: { last: 3n } }), p1 = e.classifyVirtualSkipRange(a, 1n), p2 = e.classifyVirtualSkipRange(full, 4n);
  assert.equal(e.composeAdjacentRangeProofs(full, [p1, p2]).last, 9n);
  for (const parts of [[p2, p1], [p1, p1], [p1, e.classifyVirtualSkipRange(full, 5n)]]) assert.throws(() => e.composeAdjacentRangeProofs(full, parts), code('UNCLASSIFIED_GAP_OR_OVERLAP'));
  assert.throws(() => e.composeAdjacentRangeProofs(full, [{ ...p1.data(), first: 8n, last: 2n }]), code('INVALID_PROOF'));
  for (const change of [{ baseLockVersion: 2n }, { operationId: 3n }, { originalCursor: 1n }]) {
    const other = verified(c, { binding: change }); assert.throws(() => e.validateSkipRangeProof(other, p1), code('STALE_BINDING'));
  }
  const otherPlan = verified({ ...c, planId: 2n, revisions: [{ ...c.revisions[0], planId: 2n }] });
  assert.throws(() => e.validateSkipRangeProof(otherPlan, p1), code('STALE_BINDING'));
});
test('Changed owner/rank facts and a materialized exception cannot be smuggled into composed proofs', () => {
  const r = daily(), c = C({ revisions: [r], pauses: [{ from: D('2026-01-01'), through: D('2026-01-10') }] }), v = verified(c), proof = e.classifyVirtualSkipRange(v, 1n);
  for (const corrupt of [{ ...proof.data(), inheritedRankBefore: 1n }, { ...proof.data(), revisionId: 99n }]) assert.throws(() => e.validateSkipRangeProof(v, corrupt), code('INVALID_PROOF'));
  const changed = verified({ ...c, periods: [P(r, 4n, 4n)] }); assert.throws(() => e.validateSkipRangeProof(changed, proof), code('STALE_BINDING'));
});
test('RESUME_PREPARATION permits only PAUSED retained obligations with shape-consistent operation/pause binding', () => {
  const r = daily(), c = C({ revisions: [r], lifecycle: 'PAUSED', pauses: [{ from: D('2026-01-05'), through: null }] }), v = verified(c, { asOfDate: '2026-01-10' });
  const prep = { operationId: 6n, pauseId: 5n, originalPauseDate: D('2026-01-05'), phase: 'PREPARING' };
  for (const sequence of [1n, 4n]) { const x = e.classifyGenerationPurpose(v, sequence, 'RESUME_PREPARATION', prep); assert.equal(x.eligible, true); assert.equal(x.authorization, 'NOT_ASSESSED'); }
  assert.equal(e.classifyGenerationPurpose(v, 5n, 'RESUME_PREPARATION', prep).eligible, false);
  assert.equal(e.classifyGenerationPurpose(v, 11n, 'RESUME_PREPARATION', prep).reason, 'NOT_RETAINED');
  for (const bad of [undefined, { ...prep, operationId: 8n }, { ...prep, originalPauseDate: D('2026-01-04') }, { ...prep, phase: 'READY' }])
    assert.equal(e.classifyGenerationPurpose(v, 1n, 'RESUME_PREPARATION', bad).reason, 'INVALID_PREPARATION_BINDING');
  assert.equal(e.classifyGenerationPurpose(v, 1n, 'ACTIVE_GENERATION').reason, 'PLAN_INACTIVE');
});
test('Preparation never revives NA/CANCELLED/live/completed history; earlier historical skips remain skipped', () => {
  const r = daily(), prep = { operationId: 6n, pauseId: 5n, originalPauseDate: D('2026-01-10'), phase: 'PREPARING' };
  for (const extra of [{ status: 'NOT_APPLICABLE' }, { status: 'COMPLETED' }, { works: [{ id: 8n, status: 'CANCELLED', dueDate: D('2026-01-03') }] },
    { works: [{ id: 8n, status: 'ASSIGNED', dueDate: D('2026-01-03') }] }]) {
    const c = C({ revisions: [r], lifecycle: 'PAUSED', periods: [P(r, 2n, 2n, extra)], pauses: [{ from: D('2026-01-10'), through: null }] });
    assert.equal(e.classifyGenerationPurpose(verified(c, { asOfDate: '2026-01-12' }), 2n, 'RESUME_PREPARATION', prep).eligible, false);
  }
  const c = C({ revisions: [r], lifecycle: 'PAUSED', pauses: [{ from: D('2026-01-02'), through: D('2026-01-04') }, { from: D('2026-01-10'), through: null }] });
  assert.equal(e.classifyGenerationPurpose(verified(c, { asOfDate: '2026-01-12' }), 2n, 'RESUME_PREPARATION', prep).reason, 'PAUSE_SKIPPED');
});
test('Ended purposes remain ineligible; active delegation preserves explicit catch-up and legacy return behavior', () => {
  const r = daily(), ended = C({ revisions: [r], lifecycle: 'ENDED', endedOn: D('2026-01-10') }), v = verified(ended, { asOfDate: '2026-01-12' });
  assert.equal(e.classifyGenerationPurpose(v, 1n, 'ACTIVE_GENERATION').eligible, false);
  assert.equal(e.classifyGenerationPurpose(v, 1n, 'RESUME_PREPARATION').reason, 'PLAN_NOT_PAUSED');
  const active = verified(C({ revisions: [r] }), { asOfDate: '2026-01-12' });
  assert.equal(e.classifyGenerationPurpose(active, 1n, 'ACTIVE_GENERATION').reason, 'CATCH_UP_REQUIRED');
  assert.equal(e.classifyGenerationPurpose(active, 1n, 'ACTIVE_GENERATION', undefined, true).eligible, true);
});
test('Resource metrics separate huge classified slot counts from planned pairs and input-validation cost', () => {
  const c = C({ revisions: [daily('0001-01-01')], pauses: [{ from: D('0001-01-01'), through: D('9999-12-30') }] });
  const v = verified(c, { request: { last: cal.MAX_COORDINATE } }), p = e.classifyVirtualSkipRange(v, 1n), m = e.estimateRangeResources(v, [p], 0);
  assert.equal(m.classifiedSlots, 3652057n); assert.equal(m.plannedPairs, 0); assert.equal(m.rangeProofs, 1); assert.ok(m.arithmeticProbes <= 23);
  assert.ok(m.examinedFacts < 20); assert.throws(() => e.estimateRangeResources(v, [p], -1), code('INVALID_BUDGET'));
});
