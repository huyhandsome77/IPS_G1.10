import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fixture,budget,save,cal,checklist} from './bounded-metadata.fixture.mjs';
import {referenceDate} from './schedule-fixture.mjs';
import {verified,engine} from './range-engine.fixture.mjs';
const require=createRequire(import.meta.url),schedule=require('../../src/modules/maintenance/maintenance.schedule.ts');
const seed=0x054db001;let state=seed;
const random=n=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state%n;};
// Independent coordinate enumeration uses original revision identity and a local
// counter; it never calls production mapping/rank/coverage helpers.
function enumerate(c,today,pauseDate,original){
  let debt=0n,firstDebt=null,skipped=0n,prefix=BigInt(original),blocked=false,guards=0,blocker=null;
  for(let s=1n;s<=2000n;s++){
    const p=c.periods.find(x=>x.sequenceNo===s),r=c.revisions.filter(x=>x.effectiveSequenceNo<=s).at(-1);
    let k=r.firstOccurrenceIndex;
    for(let x=r.effectiveSequenceNo;x<s;x++)if(!c.periods.some(p=>p.sequenceNo===x&&p.status==='NOT_APPLICABLE'&&c.revisions.find(z=>z.id===p.revisionId).revisionNo<r.revisionNo))k++;
    const due=p?.dueDate??referenceDate(r.anchorDate,r.interval,k),excluded=p?.status==='NOT_APPLICABLE',paused=c.pauses.some(z=>z.from<due&&due<=(z.through??today));
    assert.ok(due);if(s>6n&&due>cal.addDays(today,7))return{debt,firstDebt,skipped,prefix,guards,blocker};
    if(p?.works.some(w=>w.status==='IN_PROGRESS'))blocker='IN_PROGRESS';
    const unresolved=!excluded&&p?.status!=='COMPLETED'&&!(!p&&paused);
    if(unresolved&&due<=today&&blocker!=='IN_PROGRESS')blocker='OUTSTANDING_OBLIGATION';
    if(pauseDate&&unresolved&&due<=pauseDate){debt++;if(firstDebt===null)firstDebt=s;}
    if(!p&&paused&&due<=today)skipped++;
    if(p?.works.length)guards++;
    const classified=excluded||p&&due<=cal.addDays(today,7)&&(p.status==='COMPLETED'||p.works.length>0)||!p&&paused&&due<=today;
    if(s===prefix+1n&&!blocked){if(classified)prefix=s;else blocked=true;}
  }
  throw Error('Independent enumeration failed to exhaust chosen small domain');
}
test('1000 separate native implementation contexts versus legacy/range and independent enumeration',{timeout:600000},async()=>{
  const f=await fixture(),coverage={ACTIVE:0,PAUSED:0,DAY:0,WEEK:0,MONTH:0,YEAR:0,multipleRevisions:0,sameS:0,inherited:0,cancelled:0,completeNegative:0,blocker:0,rangeSlots:0},results={seed,contexts:0,discarded:0,coverage,counterexamples:[]};
  try{
    for(let i=0;i<1000;i++){
      try{
        const unit=['DAY','WEEK','MONTH','YEAR'][i%4],paused=Math.floor(i/4)%2===0,lifecycle=paused?'PAUSED':'ACTIVE';
        const anchor=i%5===0?cal.addDays(f.today,10):unit==='MONTH'?(i%3?'2024-01-31':'2026-01-31'):unit==='YEAR'?'2024-02-29':cal.addDays(f.today,-(unit==='WEEK'?7:1)*(1+random(16)));
        let b=await f.plan({unit,anchor,state:lifecycle,cursor:i%11===0?6:0});
        const revisions=[{id:b.revision.id,planId:b.plan.id,revisionNo:1,anchorDate:anchor,interval:{unit,value:1},effectiveSequenceNo:1n,firstOccurrenceIndex:1n,effectiveFrom:anchor}],periods=[],pauses=[];
        async function put(r,s,k,status,history=false){const due=referenceDate(r.anchorDate,r.interval,k),row=await f.period({...b,revision:{...b.revision,id:r.id}},Number(s),status,{revisionId:r.id,occurrenceIndex:Number(k),dueDate:new Date(due+'T00:00:00Z')});const works=[];if(history){const w=await f.work(row);works.push({id:w.id,status:w.status,dueDate:due});coverage.cancelled++;}periods.push({id:row.id,planId:b.plan.id,revisionId:r.id,sequenceNo:s,occurrenceIndex:k,dueDate:due,status,works});}
        if(i%3===0){
          await put(revisions[0],2n,2n,'NOT_APPLICABLE');coverage.inherited++;coverage.multipleRevisions++;
          for(let n=2;n<=(i%2===0?3:2);n++){
            const r=await f.owner.maintenancePlanRevision.create({data:{planId:b.plan.id,revisionNo:n,effectiveSequenceNo:2,firstOccurrenceIndex:2,anchorDate:b.revision.anchorDate,effectiveFrom:new Date(referenceDate(anchor,{unit,value:1},2n)+'T00:00:00Z'),intervalUnit:unit,intervalValue:1,checklist,reason:'Generated same-S',createdBy:f.actor.id}});
            revisions.push({...revisions[0],id:r.id,revisionNo:n,effectiveSequenceNo:2n,firstOccurrenceIndex:2n,effectiveFrom:referenceDate(anchor,{unit,value:1},2n)});b={...b,revision:r};if(n===3)coverage.sameS++;
          }
        }
        for(const [from,through]of i%4===0?[[cal.addDays(f.today,-12),cal.addDays(f.today,-8)],[cal.addDays(f.today,-10),cal.addDays(f.today,-6)]]:[]){await f.pause(b,from,through);pauses.push({from,through});}
        let open=null,pauseDate=null;
        if(paused){pauseDate=cal.addDays(f.today,-random(6));open=await f.pause(b,pauseDate);pauses.push({from:pauseDate,through:null});}
        for(let s=1n;s<=6n;s++){
          if(periods.some(p=>p.sequenceNo===s)||random(3)===0)continue;
          const r=revisions.filter(r=>r.effectiveSequenceNo<=s).at(-1);let k=r.firstOccurrenceIndex;for(let x=r.effectiveSequenceNo;x<s;x++)if(!periods.some(p=>p.sequenceNo===x&&p.status==='NOT_APPLICABLE'&&revisions.find(z=>z.id===p.revisionId).revisionNo<r.revisionNo))k++;
          const due=referenceDate(anchor,{unit,value:1},k);let status=['OPEN','COMPLETED','NOT_APPLICABLE'][random(3)];if(status==='OPEN'&&pauses.some(z=>z.from<due&&due<=(z.through??f.today)))status='NOT_APPLICABLE';
          await put(r,s,k,status,status==='OPEN'&&random(2)===0);
        }
        const c={planId:b.plan.id,lifecycle,endedOn:null,assetEligible:true,metadataComplete:true,revisions,periods,pauses},expected=enumerate(c,f.today,pauseDate,b.plan.generationCursorSequenceNo),legacy=schedule.assessEndObligations(c,f.today),actual=(await f.assess(b,{limits:{...budget,pageSize:1+random(5)}})).result;
        assert.notEqual(legacy.status,'UNKNOWN');assert.equal(legacy.reason??null,expected.blocker);
        assert.equal(actual.kind,expected.blocker?'BLOCKER_FOUND':'NO_BLOCKER_IN_COMPLETE_CONTEXT');if(expected.blocker)assert.equal(actual.reason,expected.blocker);
        coverage[expected.blocker?'blocker':'completeNegative']++;
        // Independent full-slot enumeration is additionally compared with the
        // unchanged opaque legacy range classifier on these complete contexts.
        const v=verified(c,{asOfDate:f.today,binding:{originalCursor:BigInt(b.plan.generationCursorSequenceNo)},request:{last:60n}});let prefix=BigInt(b.plan.generationCursorSequenceNo);const proofs=[];
        for(let s=prefix+1n;s<=60n;){const skip=engine.classifyVirtualSkipRange(v,s),p=skip??engine.classifyStoredSequence(v,s);if(!p)break;proofs.push(p);s=skip?engine.validateSkipRangeProof(v,skip).last+1n:s+1n;coverage.rangeSlots++;}
        if(proofs.length)prefix=engine.assessClassifiedPrefix(v,prefix,60n,proofs).cursor;
        assert.equal(prefix,expected.prefix);
        if(paused){const op=await f.operation(b,open),answer=(await f.assess(b,{purpose:'RESUME',op,limits:{...budget,pageSize:1+random(5)}})).result;assert.equal(answer.kind,'VERIFIED_RESUME_CONTEXT');assert.deepEqual(answer.proof.summary,{retainedDebt:expected.debt,firstDebt:expected.firstDebt,classifiedThrough:expected.prefix,skipped:expected.skipped,historyGuards:expected.guards});}
        coverage[lifecycle]++;coverage[unit]++;results.contexts++;
      }catch(error){results.counterexamples.push({sample:i,state,message:error.message});throw error;}
    }
    assert.equal(results.contexts,1000);assert.equal(results.discarded,0);
  }finally{save('generated-results.json',results);await f.close();}
});
