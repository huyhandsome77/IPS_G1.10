// STEP 05.2.1 TEST-ONLY feasibility model. Never import from production.
// Input is complete narrow in-memory facts, NOT certified database pages.
import { calendar as cal } from './schedule-fixture.mjs';

const MAX = 2147483647n;
const cmp = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const unknown = reason => ({ kind: 'UNKNOWN', reason });
const blocker = reason => ({ kind: 'BLOCKER_FOUND', reason });
function lower(values, target) {
  let a = 0, b = values.length;
  while (a < b) { const m = (a + b) >>> 1; if (values[m] < target) a = m + 1; else b = m; }
  return a;
}
function invariant(ok) { if (!ok) throw Error('INCONSISTENT_FACTS'); }

// Arithmetic coverage in local-k space; merge overlaps, never add counts twice.
export function firstUncovered(first, last, covered) {
  let next = first;
  for (const [a, b] of [...covered].sort((x, y) => cmp(x[0], y[0]))) {
    if (b < next) continue;
    if (a > next) return next;
    next = b + 1n;
    if (next > last) return null;
  }
  return next <= last ? next : null;
}

export function assessNarrowMemory(context, today, options = {}) {
  if (!context?.metadataComplete) return unknown('INCOMPLETE_CONTEXT');
  if (options.drift) return unknown('SNAPSHOT_DRIFT');
  const metrics = { physicalFacts: 0, virtualGaps: 0, arithmeticProbes: 0, virtualSlotsCovered: 0n };
  const charged = () => {
    if (++metrics.physicalFacts > (options.maxFacts ?? Infinity)) throw Error('SEARCH_BUDGET');
  };
  try {
    cal.businessDate(today);
    invariant(['ACTIVE', 'PAUSED', 'ENDED'].includes(context.lifecycle));
    invariant((context.lifecycle === 'ENDED') === (context.endedOn !== null));
    const revs = [...context.revisions].sort((a, b) => a.revisionNo - b.revisionNo), byId = new Map();
    invariant(revs.length > 0);
    for (const [i, r] of revs.entries()) {
      charged(); cal.coordinate(r.effectiveSequenceNo); cal.coordinate(r.firstOccurrenceIndex);
      invariant(r.id > 0n && !byId.has(r.id) && r.planId === context.planId && r.revisionNo === i + 1);
      invariant(i ? r.effectiveSequenceNo >= revs[i - 1].effectiveSequenceNo : r.effectiveSequenceNo === 1n && r.firstOccurrenceIndex === 1n);
      invariant(cal.occurrenceDate(r.anchorDate, r.interval, r.firstOccurrenceIndex) >= r.effectiveFrom);
      byId.set(r.id, r);
    }
    const pauses = context.pauses;
    for (const p of pauses) {
      charged(); cal.businessDate(p.from);
      if (p.through !== null) { cal.businessDate(p.through); invariant(p.through >= p.from); }
    }
    const opened = pauses.filter(p => p.through === null).length;
    invariant(opened <= 1 && (context.lifecycle !== 'ACTIVE' || opened === 0) && (context.lifecycle !== 'PAUSED' || opened === 1));
    const rows = [...context.periods].sort((a, b) => cmp(a.sequenceNo, b.sequenceNo));
    const holes = rows.filter(p => p.status === 'NOT_APPLICABLE');
    // This memory prototype may rescan physical NA facts per revision; this is
    // explicitly not the proposed bounded/persistent database producer.
    const inherited = new Map(revs.map(r => [r.id, holes.filter(p => p.sequenceNo >= r.effectiveSequenceNo
      && byId.get(p.revisionId)?.revisionNo < r.revisionNo).map(p => p.sequenceNo)]));
    const owners = [];
    for (const r of revs) { if (owners.at(-1)?.effectiveSequenceNo === r.effectiveSequenceNo) owners.pop(); owners.push(r); }
    const segments = owners.map((r, i) => ({ r, last: (owners[i + 1]?.effectiveSequenceNo ?? MAX + 1n) - 1n }));
    const owner = s => segments.find(x => x.r.effectiveSequenceNo <= s && s <= x.last)?.r;
    const kOf = (r, s) => r.firstOccurrenceIndex + s - r.effectiveSequenceNo - BigInt(lower(inherited.get(r.id), s));
    const periodIds = new Set(), workIds = new Set(), coordinates = new Set();
    let previousSequence = 0n, previousDate = null, inProgress = false;
    for (const p of rows) {
      charged(); cal.coordinate(p.sequenceNo); cal.coordinate(p.occurrenceIndex); cal.businessDate(p.dueDate);
      const r = byId.get(p.revisionId), coordinate = `${p.revisionId}:${p.occurrenceIndex}`;
      invariant(p.planId === context.planId && p.id > 0n && p.sequenceNo > previousSequence && !periodIds.has(p.id) && !coordinates.has(coordinate));
      invariant(r && p.sequenceNo >= r.effectiveSequenceNo && kOf(r, p.sequenceNo) === p.occurrenceIndex);
      invariant(cal.occurrenceDate(r.anchorDate, r.interval, p.occurrenceIndex) === p.dueDate);
      invariant(['OPEN', 'COMPLETED', 'NOT_APPLICABLE'].includes(p.status));
      if (p.status !== 'NOT_APPLICABLE') {
        invariant(owner(p.sequenceNo)?.id === r.id && (previousDate === null || previousDate < p.dueDate));
        previousDate = p.dueDate;
      }
      let live = 0;
      for (const w of p.works) {
        charged(); invariant(w.id > 0n && !workIds.has(w.id)); workIds.add(w.id);
        invariant(['CANCELLED', 'UNASSIGNED', 'ASSIGNED', 'IN_PROGRESS', 'COMPLETED'].includes(w.status));
        cal.businessDate(w.dueDate);
        if (w.status !== 'CANCELLED') { live++; invariant(w.dueDate === p.dueDate); }
        if (w.status === 'IN_PROGRESS') inProgress = true;
      }
      invariant(live <= 1); periodIds.add(p.id); coordinates.add(coordinate); previousSequence = p.sequenceNo;
    }
    if (inProgress) return { ...blocker('IN_PROGRESS'), metrics };
    const skipped = due => pauses.some(p => p.from < due && due <= (p.through ?? context.endedOn ?? today));
    // Validate cutover monotonicity across even entirely-NA owner segments.
    let lastApplicable = null;
    const stored = new Map(rows.map(p => [p.sequenceNo, p]));
    for (const segment of segments) {
      const r = segment.r;
      let first = r.effectiveSequenceNo, last = segment.last;
      while (first <= last && stored.get(first)?.status === 'NOT_APPLICABLE') first++;
      if (first > last) continue;
      const firstK = kOf(r, first);
      if (firstK > cal.maxOccurrence(r.anchorDate, r.interval)) continue;
      const firstDue = cal.occurrenceDate(r.anchorDate, r.interval, firstK);
      invariant(lastApplicable === null || firstDue > lastApplicable);
      if (segment !== segments.at(-1)) {
        while (last >= first && stored.get(last)?.status === 'NOT_APPLICABLE') last--;
        lastApplicable = cal.occurrenceDate(r.anchorDate, r.interval, kOf(r, last));
      }
    }
    for (const p of rows) if (p.status === 'OPEN' && p.dueDate <= today && !skipped(p.dueDate))
      return { ...blocker('OUTSTANDING_OBLIGATION'), metrics };
    // Persisted OPEN inside a skip is not safe to silently exempt. Current
    // generation primitive also rejects this inconsistent persisted state.
    if (rows.some(p => p.status === 'OPEN' && skipped(p.dueDate))) return unknown('INCONSISTENT_FACTS');
    for (const { r, last } of segments) {
      const search = cal.searchOccurrence(r.anchorDate, r.interval, today, 'AT_OR_BEFORE');
      metrics.arithmeticProbes += search.probes;
      const lastK = search.occurrence?.occurrenceIndex ?? 0n;
      const intervals = [];
      for (const p of pauses) {
        const a = cal.searchOccurrence(r.anchorDate, r.interval, p.from, 'AFTER');
        const b = cal.searchOccurrence(r.anchorDate, r.interval, p.through ?? context.endedOn ?? today, 'AT_OR_BEFORE');
        metrics.arithmeticProbes += a.probes + b.probes;
        if (a.occurrence && b.occurrence && a.occurrence.occurrenceIndex <= b.occurrence.occurrenceIndex)
          intervals.push([a.occurrence.occurrenceIndex, b.occurrence.occurrenceIndex]);
      }
      const gap = (a, b) => {
        if (a > b) return false;
        const k = kOf(r, a), end = k + b - a;
        if (k > lastK) return false;
        const upper = end < lastK ? end : lastK;
        metrics.virtualGaps++;
        const missing = firstUncovered(k, upper, intervals);
        if (missing !== null) return true;
        metrics.virtualSlotsCovered += upper - k + 1n; return false;
      };
      let next = r.effectiveSequenceNo;
      for (const p of rows) {
        if (p.sequenceNo < next || p.sequenceNo > last) continue;
        if (gap(next, p.sequenceNo - 1n)) return { ...blocker('OUTSTANDING_OBLIGATION'), metrics };
        next = p.sequenceNo + 1n;
      }
      if (gap(next, last)) return { ...blocker('OUTSTANDING_OBLIGATION'), metrics };
    }
    return { kind: 'NO_BLOCKER_IN_COMPLETE_CONTEXT', coverage: 'TEST_ONLY_COMPLETE_NARROW_MEMORY_FACTS',
      databaseConsistency: 'NOT_CERTIFIED_BY_PURE_PROTOTYPE', metrics };
  } catch (e) { return unknown(e.message === 'SEARCH_BUDGET' ? 'SEARCH_BUDGET' : 'INCONSISTENT_FACTS'); }
}

// Independent bounded enumeration: no rank/inverse, search or optimized gap
// classifier. Calendar reference is supplied by the test's native UTC oracle.
export function enumerateOracle(c, today, referenceDate, maxSequence = 200) {
  if (c.periods.some(p => p.works.some(w => w.status === 'IN_PROGRESS'))) return 'IN_PROGRESS';
  const revs = [...c.revisions].sort((a, b) => a.revisionNo - b.revisionNo), byId = new Map(revs.map(r => [r.id, r]));
  const skip = due => c.pauses.some(p => p.from < due && due <= (p.through ?? c.endedOn ?? today));
  for (const p of c.periods) if (p.status === 'OPEN' && p.dueDate <= today && !skip(p.dueDate)) return 'OUTSTANDING_OBLIGATION';
  for (let s = 1n; s <= BigInt(maxSequence); s++) {
    const r = revs.filter(r => r.effectiveSequenceNo <= s).at(-1);
    const row = c.periods.find(p => p.sequenceNo === s);
    if (row) continue;
    let k = r.firstOccurrenceIndex;
    for (let x = r.effectiveSequenceNo; x < s; x++) {
      const h = c.periods.find(p => p.sequenceNo === x && p.status === 'NOT_APPLICABLE' && byId.get(p.revisionId).revisionNo < r.revisionNo);
      if (!h) k++;
    }
    const due = referenceDate(r.anchorDate, r.interval, k);
    if (due !== null && due <= today && !skip(due)) return 'OUTSTANDING_OBLIGATION';
  }
  return 'NO_BLOCKER_IN_COMPLETE_CONTEXT';
}
