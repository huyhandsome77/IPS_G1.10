import { test } from 'node:test';
import assert from 'node:assert/strict';
import { revision as r, engine as e, cal, daily, C, P, verified, D, schedule } from './range-engine.fixture.mjs';
const gap = (v={}) => ({ effectiveSequenceNo:2n,firstOccurrenceIndex:2n,first:3n,last:6n,inheritedRankBefore:1n,...v });
test('Ranked gap original S/K, large inherited prefix and bounded inverse',()=>{
  for(const g of [gap(),gap({first:5003n,last:5010n,inheritedRankBefore:5001n}),gap({effectiveSequenceNo:1n,firstOccurrenceIndex:1n,first:1n,last:1n,inheritedRankBefore:0n})])
    for(let s=g.first;s<=g.last;s++){const k=r.occurrenceForRankedGap(g,s);assert.equal(r.globalForRankedGap(g,k),s);}
  assert.equal(r.occurrenceForRankedGap(gap(),3n),2n);assert.equal(r.globalForRankedGap(gap(),2n),3n);
  assert.equal(r.occurrenceForRankedGap(gap({first:5003n,last:5003n,inheritedRankBefore:5001n}),5003n),2n);
});
test('Ranked gap rejects invalid bounds, rank, outside coordinates, unsafe values and local overflow',()=>{
  for(const change of [{effectiveSequenceNo:0n},{firstOccurrenceIndex:0n},{first:1n},{last:2n},{inheritedRankBefore:-1n},{inheritedRankBefore:2n},{inheritedRankBefore:1},{first:cal.MAX_COORDINATE+1n},{firstOccurrenceIndex:cal.MAX_COORDINATE},{last:cal.MAX_COORDINATE+1n}])
    assert.throws(()=>r.occurrenceForRankedGap(gap(change),3n),x=>x.name==='ScheduleDomainError');
  for(const s of [2n,7n])assert.throws(()=>r.occurrenceForRankedGap(gap(),s),{code:'INDEX_OUT_OF_RANGE'});
  for(const k of [1n,6n])assert.throws(()=>r.globalForRankedGap(gap(),k),{code:'INDEX_OUT_OF_RANGE'});
  const max=gap({effectiveSequenceNo:cal.MAX_COORDINATE,firstOccurrenceIndex:cal.MAX_COORDINATE,first:cal.MAX_COORDINATE,last:cal.MAX_COORDINATE,inheritedRankBefore:0n});
  assert.equal(r.occurrenceForRankedGap(max,cal.MAX_COORDINATE),cal.MAX_COORDINATE);
});
test('Legacy validation/error precedence and 5000 limit remain on original entrypoints',()=>{
  assert.throws(()=>r.occurrenceForGlobal({effectiveSequenceNo:0n,firstOccurrenceIndex:0n},null,0n),{code:'INDEX_OUT_OF_RANGE'});
  assert.throws(()=>r.occurrenceForGlobal({effectiveSequenceNo:1n,firstOccurrenceIndex:1n},Array(5001).fill(1n),0n),{code:'PROJECTION_LIMIT'});
  assert.throws(()=>r.globalForOccurrence({effectiveSequenceNo:1n,firstOccurrenceIndex:1n},[2n,2n],0n),{code:'INCONSISTENT_CONTEXT'});
});
test('Shared skip math matches legacy proof across units, date bounds, cutoff and long ranges',()=>{
  for(const unit of ['DAY','WEEK','MONTH','YEAR'])for(const anchor of ['0001-01-31','0099-01-31','1899-01-31','1999-01-31','2028-02-29']){
    const rev=daily(anchor);rev.interval={unit,value:1};const through=cal.occurrenceDate(D(anchor),rev.interval,20n);
    const v=verified(C({revisions:[rev],pauses:[{from:D(anchor),through}]}),{asOfDate:through,request:{last:30n}});
    const p=e.classifyVirtualSkipRange(v,1n);assert.ok(p);const raw=e.calculateSkipFromGap({revision:rev,gap:{effectiveSequenceNo:1n,firstOccurrenceIndex:1n,first:1n,last:30n,inheritedRankBefore:0n},pause:{from:D(anchor),through},asOfDate:through,horizon:through,endedOn:null});
    assert.equal(raw.last,p.data().last);assert.equal(raw.firstK,p.data().firstK);assert.equal(raw.lastK,p.data().lastK);assert.equal(raw.trust,'UNVERIFIED_CALCULATION');
  }
  const rev=daily('0001-01-01'),through=D('9999-12-31'),input={revision:rev,gap:{effectiveSequenceNo:1n,firstOccurrenceIndex:1n,first:1n,last:cal.MAX_COORDINATE,inheritedRankBefore:0n},pause:{from:rev.anchorDate,through},asOfDate:through,horizon:through,endedOn:null};
  const raw=e.calculateSkipFromGap(input);assert.equal(raw.last,3652058n);assert.ok(raw.arithmeticProbes<=23);
  assert.equal(e.calculateSkipFromGap({...input,revision:daily('9999-12-31')}),null);
});
test('Gap endpoints stop at materialized/current-NA/inherited-hole and same-S owner boundaries',()=>{
  const rev=daily();let c=C({revisions:[rev],periods:[P(rev,5n,5n,{status:'NOT_APPLICABLE'}),P(rev,6n,6n,{status:'NOT_APPLICABLE'})]});
  c=schedule.proposeRevision(c,D('2026-01-03'),{id:2n,anchorDate:D('2025-12-20'),interval:{unit:'DAY',value:2}}).context;
  c=schedule.proposeRevision(c,D('2026-01-03'),{id:3n,anchorDate:D('2025-12-20'),interval:{unit:'DAY',value:3}}).context;
  const through=D('2026-06-01'),v=verified({...c,pauses:[{from:D('2026-01-03'),through}]},{asOfDate:through});
  for(const s of [3n,7n]){const proof=e.classifyVirtualSkipRange(v,s).data(),owner=v.owner(s),facts=v.factsAt(s);const raw=e.calculateSkipFromGap({revision:owner,gap:{effectiveSequenceNo:owner.effectiveSequenceNo,firstOccurrenceIndex:owner.firstOccurrenceIndex,first:s,last:proof.last,inheritedRankBefore:facts.inheritedRankBefore},pause:{from:proof.pauseFrom,through:proof.pauseThrough},asOfDate:through,horizon:through,endedOn:null});assert.equal(raw.last,proof.last);assert.equal(raw.firstK,proof.firstK);}
  const current=verified(C({revisions:[rev],periods:[P(rev,2n,2n,{status:'NOT_APPLICABLE'})],pauses:[{from:rev.anchorDate,through}]}),{asOfDate:through});
  assert.equal(current.factsAt(3n).inheritedRankBefore,0n);assert.equal(e.classifyVirtualSkipRange(current,1n).data().last,1n);
});
test('Retained/same-day/horizon and raw inputs never issue an opaque proof',()=>{
  const rev=daily(),from=D('2026-01-02'),through=D('2026-01-02'),input={revision:rev,gap:{effectiveSequenceNo:1n,firstOccurrenceIndex:1n,first:1n,last:1n,inheritedRankBefore:0n},pause:{from,through},asOfDate:through,horizon:through,endedOn:null};
  assert.equal(e.calculateSkipFromGap(input),null);
  const good={...input,pause:{from:D('2026-01-01'),through}};const raw=e.calculateSkipFromGap(good);assert.ok(raw);
  assert.throws(()=>e.classifyVirtualSkipRange(raw,1n),{code:'INVALID_HANDLE'});
  const v=verified(C({revisions:[rev]}));assert.throws(()=>e.validateSkipRangeProof(v,raw),{code:'INVALID_PROOF'});
  for(const fake of [{...raw},JSON.parse(JSON.stringify(raw,(_,v)=>typeof v==='bigint'?String(v):v)),Object.create(Object.getPrototypeOf(v))])assert.throws(()=>e.classifyVirtualSkipRange(fake,1n),{code:'INVALID_HANDLE'});
  assert.throws(()=>e.calculateSkipFromGap({...good,gap:gap()}),{code:'INVALID_FACTS'});
});
