import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { revision as r, engine as e, referenceDate, D } from './range-engine.fixture.mjs';
const seed=0x0540c01;let state=seed;const rand=n=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state%n;};
test('1000 deterministic valid ranked gaps match legacy and independent free-slot/calendar enumeration',()=>{
  const coverage={DAY:0,WEEK:0,MONTH:0,YEAR:0};
  for(let sample=0;sample<1000;sample++){
    const S=BigInt(1+rand(25)),K=BigInt(1+rand(15)),first=S+BigInt(rand(40)),last=first+BigInt(rand(20));
    const holes=[];for(let s=S;s<first;s++)if(rand(3)===0)holes.push(s);
    const g={effectiveSequenceNo:S,firstOccurrenceIndex:K,first,last,inheritedRankBefore:BigInt(holes.length)},unit=['DAY','WEEK','MONTH','YEAR'][sample%4];coverage[unit]++;
    const anchor=D(String(1+rand(7000)).padStart(4,'0')+'-01-31'),interval={unit,value:1},rev={...g,id:1n,planId:1n,revisionNo:1,anchorDate:anchor,interval,effectiveFrom:anchor};
    let oracleK=K;for(let s=S;s<first;s++)if(!holes.includes(s))oracleK++;
    const firstK=oracleK;
    for(let s=first;s<=last;s++,oracleK++){
      assert.equal(r.occurrenceForRankedGap(g,s),oracleK,`seed=${seed} sample=${sample}`);assert.equal(r.occurrenceForGlobal(g,holes,s),oracleK);
      assert.equal(r.globalForRankedGap(g,oracleK),s);assert.equal(r.globalForOccurrence(g,holes,oracleK),s);
    }
    const endK=oracleK-1n,through=D(referenceDate(anchor,interval,endK)),from=D(referenceDate(anchor,interval,firstK-1n));
    const raw=e.calculateSkipFromGap({revision:rev,gap:g,pause:{from,through},asOfDate:through,horizon:through,endedOn:null});
    assert.ok(raw);assert.equal(raw.first,first);assert.equal(raw.last,last);assert.equal(raw.firstK,firstK);assert.equal(raw.lastK,endK);
    for(let s=raw.first,k=firstK;s<=raw.last;s++,k++){const due=referenceDate(anchor,interval,k);assert.ok(from<due&&due<=through);}
  }
  writeFileSync('docs/reports/evidence/MAINTENANCE-STEP-05.4-CONTINUATION/patch-generated-results.json',JSON.stringify({seed,samples:1000,discarded:0,coverage,oracle:'Independent free-slot enumeration and native UTC direct-anchor calendar; legacy mapping comparison',notImplementationContexts:true},null,2)+'\n');
});
